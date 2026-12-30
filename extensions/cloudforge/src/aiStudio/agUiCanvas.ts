/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// AG-UI (MIT) direct canvas bridge: runs `cloudforge_live_canvas` over CloudForge's authenticated
// loopback HTTP server (~10 ms, zero polling) and streams standard AG-UI events (RUN_STARTED,
// TOOL_CALL_*, STATE_SNAPSHOT, STATE_DELTA RFC 6902 patches, CUSTOM, RUN_FINISHED) over SSE.
// Pure module (no `vscode` import) so it is unit-tested directly with `node --test`.

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { AgentCanvasCall } from '../canvas/protocol.ts';

export const AGUI_PROTOCOL_VERSION = '1.0';
export const AGUI_CALL_PATH = '/ag-ui/canvas/call';
export const AGUI_EVENTS_PATH = '/ag-ui/canvas/events';
export const AGUI_STATE_PATH = '/ag-ui/canvas/state';

/** Standard AG-UI event types (https://docs.ag-ui.com). */
export type AgUiEventType =
	| 'RUN_STARTED'
	| 'RUN_FINISHED'
	| 'RUN_ERROR'
	| 'TOOL_CALL_START'
	| 'TOOL_CALL_ARGS'
	| 'TOOL_CALL_END'
	| 'TOOL_CALL_RESULT'
	| 'STATE_SNAPSHOT'
	| 'STATE_DELTA'
	| 'CUSTOM';

/** RFC 6902 JSON Patch operation emitted inside `STATE_DELTA`. */
export interface JsonPatchOperation {
	readonly op: 'add' | 'replace' | 'remove';
	readonly path: string;
	readonly value?: unknown;
}

export interface AgUiEvent {
	readonly type: AgUiEventType;
	readonly timestamp: number;
	readonly threadId?: string;
	readonly runId?: string;
	readonly protocolVersion?: string;
	readonly toolCallId?: string;
	readonly toolCallName?: string;
	readonly delta?: string | readonly JsonPatchOperation[];
	readonly content?: string;
	readonly snapshot?: AgUiCanvasState;
	readonly name?: string;
	readonly value?: unknown;
	readonly outcome?: string;
	readonly message?: string;
}

export interface AgUiNodeState {
	readonly name?: string;
	readonly kind?: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly in?: string;
	readonly inView?: boolean;
	readonly locked?: boolean;
}

export interface AgUiCanvasState {
	readonly design: string;
	readonly viewport?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly zoom: number };
	readonly selected: readonly string[];
	readonly hardToRead: number;
	readonly nodes: Readonly<Record<string, AgUiNodeState>>;
	readonly updatedAt: number;
}

export interface AgUiCanvasCallPayload {
	readonly folder?: string;
	readonly archKey?: string;
	readonly agent: string;
	readonly own: boolean;
	readonly live: boolean;
	readonly request: AgentCanvasCall['request'];
}

export interface AgUiDiscoveryEndpoint {
	readonly url: string;
	readonly eventsUrl: string;
	readonly stateUrl: string;
	readonly token: string;
	readonly pid: number;
	readonly folder?: string;
	readonly updatedAt: number;
}

interface AgUiDiscoveryFile {
	readonly version: 1;
	readonly endpoints: readonly AgUiDiscoveryEndpoint[];
}

const MAX_DISCOVERY_ENDPOINTS = 8;
const DISCOVERY_TTL_MS = 12 * 60 * 60 * 1000;

export function agUiDiscoveryFile(dataRoot: string): string {
	return path.join(dataRoot, 'agents-setup', 'agui-canvas.json');
}

/** Normalizes Windows and POSIX folder paths so Rust and Node match the same architecture reliably. */
export function normalizeFolderPath(folder: string | undefined): string {
	if (!folder) { return ''; }
	let cleaned = folder.trim();
	if (cleaned.startsWith('\\\\?\\')) { cleaned = cleaned.slice(4); }
	cleaned = cleaned.replace(/\\/g, '/').replace(/\/+$/, '');
	return process.platform === 'win32' || /^[a-zA-Z]:\//.test(cleaned) ? cleaned.toLowerCase() : cleaned;
}

export function sameFolderPath(a: string | undefined, b: string | undefined): boolean {
	const left = normalizeFolderPath(a);
	const right = normalizeFolderPath(b);
	return !!left && !!right && left === right;
}

function escapePointerSegment(segment: string): string {
	return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

function shallowEqualNode(a: AgUiNodeState, b: AgUiNodeState): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
		&& a.name === b.name && a.kind === b.kind && a.in === b.in && a.inView === b.inView && a.locked === b.locked;
}

/** Computes a minimal RFC 6902 JSON Patch (`STATE_DELTA`) from `prev` to `next`. */
export function computeStateDelta(prev: AgUiCanvasState, next: AgUiCanvasState): JsonPatchOperation[] {
	const ops: JsonPatchOperation[] = [];
	if (prev.design !== next.design) { ops.push({ op: 'replace', path: '/design', value: next.design }); }
	if (prev.hardToRead !== next.hardToRead) { ops.push({ op: 'replace', path: '/hardToRead', value: next.hardToRead }); }
	if (JSON.stringify(prev.viewport) !== JSON.stringify(next.viewport)) {
		ops.push(next.viewport ? { op: prev.viewport ? 'replace' : 'add', path: '/viewport', value: next.viewport } : { op: 'remove', path: '/viewport' });
	}
	if (JSON.stringify(prev.selected) !== JSON.stringify(next.selected)) {
		ops.push({ op: 'replace', path: '/selected', value: next.selected });
	}
	for (const key of Object.keys(prev.nodes)) {
		if (!Object.hasOwn(next.nodes, key)) {
			ops.push({ op: 'remove', path: `/nodes/${escapePointerSegment(key)}` });
		}
	}
	for (const [key, node] of Object.entries(next.nodes)) {
		const before = prev.nodes[key];
		const pointer = `/nodes/${escapePointerSegment(key)}`;
		if (!before) {
			ops.push({ op: 'add', path: pointer, value: node });
		} else if (!shallowEqualNode(before, node)) {
			ops.push({ op: 'replace', path: pointer, value: node });
		}
	}
	if (ops.length > 0 && prev.updatedAt !== next.updatedAt) {
		ops.push({ op: 'replace', path: '/updatedAt', value: next.updatedAt });
	}
	return ops;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validates an incoming `POST /ag-ui/canvas/call` JSON body. */
export function parseAgUiCanvasCall(value: unknown): AgUiCanvasCallPayload | undefined {
	if (!isRecord(value) || !isRecord(value.request)) { return undefined; }
	const op = value.request.op;
	if (op !== 'look' && op !== 'how' && op !== 'edit') { return undefined; }
	const agent = typeof value.agent === 'string' && value.agent.trim() ? value.agent.trim().slice(0, 80) : 'Agent';
	return {
		...(typeof value.folder === 'string' && value.folder.trim() ? { folder: value.folder.trim().slice(0, 1024) } : {}),
		...(typeof value.archKey === 'string' && value.archKey.trim() ? { archKey: value.archKey.trim().slice(0, 256) } : {}),
		agent,
		own: value.own === true,
		live: value.live === true,
		request: value.request as AgentCanvasCall['request']
	};
}

/** Derives an updated `AgUiCanvasState` from a `look` or `edit` canvas answer. */
export function nextCanvasState(
	prev: AgUiCanvasState | undefined,
	op: unknown,
	answer: Readonly<Record<string, unknown>>,
	now = Date.now()
): AgUiCanvasState | undefined {
	if (op === 'look' && typeof answer.design === 'string' && Array.isArray(answer.elements)) {
		const nodes: Record<string, AgUiNodeState> = {};
		for (const raw of answer.elements) {
			if (!isRecord(raw) || typeof raw.on !== 'string') { continue; }
			if (typeof raw.x !== 'number' || typeof raw.y !== 'number' || typeof raw.width !== 'number' || typeof raw.height !== 'number') { continue; }
			nodes[raw.on] = {
				...(typeof raw.name === 'string' ? { name: raw.name } : {}),
				...(typeof raw.kind === 'string' ? { kind: raw.kind } : {}),
				x: raw.x, y: raw.y, width: raw.width, height: raw.height,
				...(typeof raw.in === 'string' ? { in: raw.in } : {}),
				...(raw.inView === true ? { inView: true } : {}),
				...(raw.locked === true ? { locked: true } : {})
			};
		}
		const vp = isRecord(answer.viewport)
			&& typeof answer.viewport.x === 'number' && typeof answer.viewport.y === 'number'
			&& typeof answer.viewport.width === 'number' && typeof answer.viewport.height === 'number'
			&& typeof answer.viewport.zoom === 'number'
			? { x: answer.viewport.x, y: answer.viewport.y, width: answer.viewport.width, height: answer.viewport.height, zoom: answer.viewport.zoom }
			: undefined;
		const layout = isRecord(answer.layout) ? answer.layout : undefined;
		const hardToRead = typeof layout?.hardToRead === 'number' ? layout.hardToRead : 0;
		const selected = Array.isArray(answer.selected) ? answer.selected.filter((entry): entry is string => typeof entry === 'string') : [];
		return { design: answer.design, ...(vp ? { viewport: vp } : {}), selected, hardToRead, nodes, updatedAt: now };
	}
	if (op === 'edit' && answer.applied === true && Array.isArray(answer.now)) {
		const baseNodes = { ...(prev?.nodes ?? {}) };
		let changed = false;
		for (const raw of answer.now) {
			if (!isRecord(raw) || typeof raw.on !== 'string') { continue; }
			if (typeof raw.x !== 'number' || typeof raw.y !== 'number' || typeof raw.width !== 'number' || typeof raw.height !== 'number') { continue; }
			const existing = baseNodes[raw.on];
			baseNodes[raw.on] = { ...(existing ?? {}), x: raw.x, y: raw.y, width: raw.width, height: raw.height };
			changed = true;
		}
		const hardToRead = typeof answer.remainingHardToRead === 'number' ? answer.remainingHardToRead : (prev?.hardToRead ?? 0);
		if (!changed && hardToRead === (prev?.hardToRead ?? 0)) { return prev; }
		return {
			design: prev?.design ?? '',
			...(prev?.viewport ? { viewport: prev.viewport } : {}),
			selected: prev?.selected ?? [],
			hardToRead,
			nodes: baseNodes,
			updatedAt: now
		};
	}
	return prev;
}

export function formatSseEvent(event: AgUiEvent): string {
	return `data: ${JSON.stringify(event)}\n\n`;
}

export class AgUiCanvasHub {
	private snapshot: AgUiCanvasState | undefined;
	private readonly listeners = new Set<(event: AgUiEvent) => void>();
	private turn: Promise<void> = Promise.resolve();

	state(): AgUiCanvasState | undefined {
		return this.snapshot;
	}

	/** Subscribes an SSE consumer, replaying the latest `STATE_SNAPSHOT` immediately when available. */
	subscribe(listener: (event: AgUiEvent) => void): () => void {
		this.listeners.add(listener);
		if (this.snapshot) {
			listener({ type: 'STATE_SNAPSHOT', timestamp: Date.now(), snapshot: this.snapshot });
		}
		return () => { this.listeners.delete(listener); };
	}

	emit(event: AgUiEvent): void {
		for (const listener of this.listeners) {
			try { listener(event); } catch { /* ignore broken client stream */ }
		}
	}

	/** Runs one `cloudforge_live_canvas` call sequentially, streaming AG-UI lifecycle, tool, and state delta events. */
	executeCall(
		payload: AgUiCanvasCallPayload,
		run: (call: AgentCanvasCall) => Promise<Readonly<Record<string, unknown>> | undefined>
	): Promise<Readonly<Record<string, unknown>>> {
		const op = payload.request.op;
		if (op === 'edit' && !payload.live && !payload.own) {
			return Promise.resolve({
				applied: false,
				reason: 'Live editing is off for this architecture. Ask the person to switch it on in CloudForge Agents.'
			});
		}
		const runId = `run_${randomBytes(6).toString('hex')}`;
		const toolCallId = `tc_${randomBytes(6).toString('hex')}`;
		const threadId = payload.archKey ?? 'canvas';
		let result: Readonly<Record<string, unknown>> = { applied: false, reason: 'The architecture is not open on the canvas. Ask the person to open it in CloudForge.' };
		const next = this.turn.then(async () => {
			this.emit({ type: 'RUN_STARTED', timestamp: Date.now(), threadId, runId, protocolVersion: AGUI_PROTOCOL_VERSION });
			this.emit({ type: 'TOOL_CALL_START', timestamp: Date.now(), threadId, runId, toolCallId, toolCallName: 'cloudforge_live_canvas' });
			this.emit({ type: 'TOOL_CALL_ARGS', timestamp: Date.now(), threadId, runId, toolCallId, delta: JSON.stringify(payload.request) });
			this.emit({ type: 'TOOL_CALL_END', timestamp: Date.now(), threadId, runId, toolCallId });
			try {
				const answer = await run({ agent: payload.agent, request: payload.request });
				result = answer ?? { applied: false, reason: 'The architecture is not open on the canvas. Ask the person to open it in CloudForge.' };
				// Keep SSE broadcasts lean: strip raw base64 screenshots while preserving them in the HTTP return value.
				const sseSummary = '_image' in result ? { ...result, _image: undefined, hasImage: true } : result;
				this.emit({ type: 'TOOL_CALL_RESULT', timestamp: Date.now(), threadId, runId, toolCallId, content: JSON.stringify(sseSummary) });
				const prev = this.snapshot;
				const updated = nextCanvasState(prev, op, result);
				if (updated && updated !== prev) {
					this.snapshot = updated;
					if (!prev || prev.design !== updated.design) {
						this.emit({ type: 'STATE_SNAPSHOT', timestamp: Date.now(), threadId, runId, snapshot: updated });
					} else {
						const delta = computeStateDelta(prev, updated);
						if (delta.length > 0) {
							this.emit({ type: 'STATE_DELTA', timestamp: Date.now(), threadId, runId, delta });
						}
					}
				}
				this.emit({ type: 'RUN_FINISHED', timestamp: Date.now(), threadId, runId, outcome: 'success' });
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Canvas bridge error.';
				result = { applied: false, reason: message };
				this.emit({ type: 'RUN_ERROR', timestamp: Date.now(), threadId, runId, message });
			}
		});
		this.turn = next.catch(() => undefined);
		return next.then(() => result);
	}
}

function isPidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) { return false; }
	try { process.kill(pid, 0); return true; }
	catch (error) { return (error as NodeJS.ErrnoException)?.code === 'EPERM'; }
}

async function readDiscovery(file: string): Promise<AgUiDiscoveryEndpoint[]> {
	try {
		const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
		if (!isRecord(raw) || !Array.isArray(raw.endpoints)) { return []; }
		const cutoff = Date.now() - DISCOVERY_TTL_MS;
		return raw.endpoints.filter((entry): entry is AgUiDiscoveryEndpoint =>
			isRecord(entry)
			&& typeof entry.url === 'string' && entry.url.startsWith('http://127.0.0.1:')
			&& typeof entry.token === 'string' && entry.token.length >= 16
			&& typeof entry.pid === 'number' && isPidAlive(entry.pid)
			&& typeof entry.updatedAt === 'number' && entry.updatedAt >= cutoff
		);
	} catch {
		return [];
	}
}

async function writeDiscovery(file: string, endpoints: readonly AgUiDiscoveryEndpoint[]): Promise<void> {
	await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
	const payload: AgUiDiscoveryFile = { version: 1, endpoints: endpoints.slice(0, MAX_DISCOVERY_ENDPOINTS) };
	await writeFile(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
	await rename(tmp, file).catch(async () => {
		await rm(tmp, { force: true }).catch(() => undefined);
		await writeFile(file, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
	});
}

/** Registers or refreshes this CloudForge window's loopback AG-UI canvas endpoint for Rust MCP processes. */
export async function registerAgUiEndpoint(file: string, endpoint: Omit<AgUiDiscoveryEndpoint, 'updatedAt'>): Promise<void> {
	const existing = (await readDiscovery(file)).filter(entry => entry.token !== endpoint.token && entry.pid !== endpoint.pid);
	await writeDiscovery(file, [{ ...endpoint, updatedAt: Date.now() }, ...existing]);
}

/** Removes this CloudForge window's endpoint on shutdown while leaving other windows untouched. */
export async function unregisterAgUiEndpoint(file: string, token: string): Promise<void> {
	const remaining = (await readDiscovery(file)).filter(entry => entry.token !== token);
	if (remaining.length === 0) {
		await rm(file, { force: true }).catch(() => undefined);
		return;
	}
	await writeDiscovery(file, remaining);
}
