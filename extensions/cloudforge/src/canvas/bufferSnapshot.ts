/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Coherent editor-buffer snapshot collector, dirty-target save guard, and debounce/cancellation
// coordinator (M3 Desktop T05 + client half of T06).
// Pure TypeScript with zero runtime `vscode`, filesystem, or process imports.

import { createHash } from 'node:crypto';

/** Matches Backend bounded source capture limits (Gate A #10). */
export const MAX_BUFFER_FILES = 256;
export const MAX_BUFFER_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_BUFFER_TOTAL_BYTES = 8 * 1024 * 1024;

export type SourceBufferKind = 'hcl' | 'tfvars' | 'lockfile';
export type BufferOmissionReason = 'oversized' | 'fileLimit' | 'totalByteLimit';

export interface OpenBufferInput {
	readonly scheme: string;
	readonly fsPath: string;
	readonly version: number;
	readonly dirty: boolean;
	readonly text: string;
}

export interface BufferSnapshotScope {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly diskSourceRevision: string;
	readonly rootFsPath: string;
}

export interface CapturedBufferEntry {
	readonly relativePath: string;
	readonly kind: SourceBufferKind;
	readonly documentVersion: number;
	readonly dirty: boolean;
	readonly byteLength: number;
	/** Undefined for redacted `.tfvars`/`.tfvars.json` entries (Gate A #7). */
	readonly text?: string;
	readonly redacted: boolean;
}

export interface OmittedBufferEntry {
	readonly relativePath: string;
	readonly reason: BufferOmissionReason;
}

export interface CoherentBufferSnapshot {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly diskSourceRevision: string;
	readonly generation: number;
	/** Deterministic composite identity distinct from disk `sourceRevision` (Gate A #5). */
	readonly snapshotKey: string;
	readonly entries: readonly CapturedBufferEntry[];
	readonly omittedFiles: readonly OmittedBufferEntry[];
	readonly dirtyCount: number;
	readonly totalBytes: number;
	readonly incomplete: boolean;
}

export type CoordinatorStatus = 'idle' | 'pending' | 'current' | 'superseded' | 'cancelled' | 'stale' | 'unavailable';

export type BufferTransportResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly reason: string; readonly stale?: boolean };

export type BufferSnapshotTransport<T> = (snapshot: CoherentBufferSnapshot, signal: AbortSignal) => Promise<BufferTransportResult<T>>;

export interface BufferCoordinatorOutcome<T> {
	readonly status: CoordinatorStatus;
	readonly snapshotKey?: string;
	readonly generation?: number;
	readonly value?: T;
	readonly reason?: string;
}

/** Classifies a relative path into a supported Terraform/OpenTofu buffer kind. */
export function classifySourceBufferKind(relativePath: string): SourceBufferKind | undefined {
	const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
	const baseName = normalized.slice(normalized.lastIndexOf('/') + 1);
	if (baseName === '.terraform.lock.hcl') {
		return 'lockfile';
	}
	if (baseName.endsWith('.tfvars') || baseName.endsWith('.tfvars.json')) {
		return 'tfvars';
	}
	if (baseName.endsWith('.tf') || baseName.endsWith('.tf.json') || baseName.endsWith('.tofu') || baseName.endsWith('.tofu.json')) {
		return 'hcl';
	}
	return undefined;
}

function normalizePathSegments(rawPath: string): { readonly rootPrefix: string; readonly segments: readonly string[] } | undefined {
	const cleaned = rawPath.replace(/\\/g, '/').trim();
	if (!cleaned) {
		return undefined;
	}
	const driveMatch = /^([A-Za-z]):\/(.*)$/.exec(cleaned);
	let rootPrefix = '';
	let rest = cleaned;
	if (driveMatch) {
		rootPrefix = driveMatch[1].toLowerCase() + ':';
		rest = driveMatch[2];
	} else if (cleaned.startsWith('/')) {
		rootPrefix = '/';
		rest = cleaned.slice(1);
	} else {
		return undefined;
	}
	const segments: string[] = [];
	for (const part of rest.split('/')) {
		if (!part || part === '.') {
			continue;
		}
		if (part === '..') {
			if (!segments.length) {
				return undefined;
			}
			segments.pop();
			continue;
		}
		segments.push(part);
	}
	return { rootPrefix, segments };
}

/**
 * Resolves `candidateFsPath` relative to `rootFsPath` with POSIX `/` separators.
 * Returns `undefined` when outside root, on a different drive, or traversing out via `..`.
 */
export function resolveArchitectureRelativePath(rootFsPath: string, candidateFsPath: string): string | undefined {
	const root = normalizePathSegments(rootFsPath);
	const candidate = normalizePathSegments(candidateFsPath);
	if (!root || !candidate || root.rootPrefix !== candidate.rootPrefix) {
		return undefined;
	}
	if (candidate.segments.length <= root.segments.length) {
		return undefined;
	}
	const caseInsensitive = root.rootPrefix.endsWith(':');
	for (let i = 0; i < root.segments.length; i++) {
		const a = caseInsensitive ? root.segments[i].toLowerCase() : root.segments[i];
		const b = caseInsensitive ? candidate.segments[i].toLowerCase() : candidate.segments[i];
		if (a !== b) {
			return undefined;
		}
	}
	return candidate.segments.slice(root.segments.length).join('/');
}

/**
 * Captures a deterministic, root-scoped, memory-only snapshot of open Terraform/OpenTofu buffers.
 * Never writes disk, never logs source text, and redacts `.tfvars`/`.tfvars.json` contents completely.
 */
export function captureBufferSnapshot(
	scope: BufferSnapshotScope,
	documents: readonly OpenBufferInput[],
	generation: number,
): CoherentBufferSnapshot {
	const scoped: Array<{ readonly relativePath: string; readonly kind: SourceBufferKind; readonly doc: OpenBufferInput }> = [];
	const seenPaths = new Set<string>();

	for (const doc of documents) {
		if (doc.scheme !== 'file') {
			continue;
		}
		const relativePath = resolveArchitectureRelativePath(scope.rootFsPath, doc.fsPath);
		if (!relativePath) {
			continue;
		}
		const kind = classifySourceBufferKind(relativePath);
		if (!kind) {
			continue;
		}
		const dedupeKey = relativePath.toLowerCase();
		if (seenPaths.has(dedupeKey)) {
			continue;
		}
		seenPaths.add(dedupeKey);
		scoped.push({ relativePath, kind, doc });
	}

	scoped.sort((a, b) => a.relativePath.toLowerCase().localeCompare(b.relativePath.toLowerCase()));

	const entries: CapturedBufferEntry[] = [];
	const omittedFiles: OmittedBufferEntry[] = [];
	let totalBytes = 0;

	for (const item of scoped) {
		const byteLength = Buffer.byteLength(item.doc.text, 'utf8');
		if (byteLength > MAX_BUFFER_FILE_BYTES) {
			omittedFiles.push({ relativePath: item.relativePath, reason: 'oversized' });
			continue;
		}
		if (entries.length >= MAX_BUFFER_FILES) {
			omittedFiles.push({ relativePath: item.relativePath, reason: 'fileLimit' });
			continue;
		}
		if (totalBytes + byteLength > MAX_BUFFER_TOTAL_BYTES) {
			omittedFiles.push({ relativePath: item.relativePath, reason: 'totalByteLimit' });
			continue;
		}
		totalBytes += byteLength;
		const redacted = item.kind === 'tfvars';
		entries.push({
			relativePath: item.relativePath,
			kind: item.kind,
			documentVersion: item.doc.version,
			dirty: item.doc.dirty,
			byteLength,
			...(redacted ? {} : { text: item.doc.text }),
			redacted,
		});
	}

	const hash = createHash('sha256');
	hash.update(`v1\0${scope.workspaceId}\0${scope.architectureId}\0${scope.diskSourceRevision}\0`);
	for (const entry of entries) {
		hash.update(`entry\0${entry.relativePath}\0${entry.kind}\0${entry.documentVersion}\0${entry.dirty ? '1' : '0'}\0${entry.byteLength}\0`);
	}
	for (const omitted of omittedFiles) {
		hash.update(`omit\0${omitted.relativePath}\0${omitted.reason}\0`);
	}

	return {
		workspaceId: scope.workspaceId,
		architectureId: scope.architectureId,
		diskSourceRevision: scope.diskSourceRevision,
		generation,
		snapshotKey: hash.digest('hex'),
		entries,
		omittedFiles,
		dirtyCount: entries.filter(entry => entry.dirty).length,
		totalBytes,
		incomplete: omittedFiles.length > 0,
	};
}

function normalizeTargetPath(fileName: string): string {
	return fileName.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
}

/**
 * Returns sorted relative paths of open dirty editor buffers that collide with `targetFiles`,
 * or all dirty HCL buffers in the architecture when `mode === 'allHcl'`.
 */
export function findDirtyTargetConflicts(
	snapshot: CoherentBufferSnapshot,
	targetFiles?: readonly string[],
	mode: 'targets' | 'allHcl' = 'targets',
): readonly string[] {
	const dirtyEntries = snapshot.entries.filter(entry => entry.dirty);
	if (!dirtyEntries.length) {
		return [];
	}
	if (mode === 'allHcl') {
		return dirtyEntries.filter(entry => entry.kind === 'hcl').map(entry => entry.relativePath);
	}
	if (!targetFiles?.length) {
		return [];
	}
	const targets = new Set(targetFiles.map(normalizeTargetPath).filter(Boolean));
	return dirtyEntries
		.filter(entry => targets.has(entry.relativePath.toLowerCase()))
		.map(entry => entry.relativePath);
}

/** Compact, secret-safe summary of dirty relative filenames for status bar tooltips. */
export function formatDirtyBufferSummary(snapshot: CoherentBufferSnapshot): string | undefined {
	const dirty = snapshot.entries.filter(entry => entry.dirty).map(entry => entry.relativePath);
	if (!dirty.length) {
		return undefined;
	}
	const preview = dirty.slice(0, 5).join(', ');
	const extra = dirty.length > 5 ? ` (+${dirty.length - 5} more)` : '';
	return `${dirty.length} unsaved ${dirty.length === 1 ? 'file' : 'files'}: ${preview}${extra}`;
}

/**
 * Debounces snapshot dispatch, cancels superseded in-flight work via AbortController,
 * and rejects late/out-of-order responses whose snapshotKey/generation no longer match.
 */
export class BufferSnapshotCoordinator<T> {
	private readonly debounceMs: number;
	private readonly transport: BufferSnapshotTransport<T>;
	private latestGeneration = 0;
	private latestSnapshotKey: string | undefined;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private pendingResolve: ((outcome: BufferCoordinatorOutcome<T>) => void) | undefined;
	private activeAbort: AbortController | undefined;
	private disposed = false;
	private currentState: BufferCoordinatorOutcome<T> = { status: 'idle' };

	constructor(options: { readonly debounceMs?: number; readonly transport: BufferSnapshotTransport<T> }) {
		this.debounceMs = Math.max(0, options.debounceMs ?? 250);
		this.transport = options.transport;
	}

	get state(): BufferCoordinatorOutcome<T> {
		return this.currentState;
	}

	schedule(snapshot: CoherentBufferSnapshot): Promise<BufferCoordinatorOutcome<T>> {
		if (this.disposed) {
			return Promise.resolve({ status: 'cancelled', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation });
		}
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
		if (this.pendingResolve) {
			const supersede = this.pendingResolve;
			this.pendingResolve = undefined;
			supersede({ status: 'superseded', snapshotKey: this.latestSnapshotKey, generation: this.latestGeneration });
		}
		if (this.activeAbort) {
			this.activeAbort.abort();
			this.activeAbort = undefined;
		}

		this.latestGeneration = snapshot.generation;
		this.latestSnapshotKey = snapshot.snapshotKey;
		this.currentState = { status: 'pending', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation };

		return new Promise<BufferCoordinatorOutcome<T>>(resolve => {
			this.pendingResolve = resolve;
			const run = () => {
				this.timer = undefined;
				this.pendingResolve = undefined;
				if (this.disposed) {
					resolve({ status: 'cancelled', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation });
					return;
				}
				const controller = new AbortController();
				this.activeAbort = controller;
				void this.transport(snapshot, controller.signal).then(result => {
					if (this.activeAbort === controller) {
						this.activeAbort = undefined;
					}
					if (this.disposed) {
						resolve({ status: 'cancelled', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation });
						return;
					}
					const isLatest = snapshot.generation === this.latestGeneration && snapshot.snapshotKey === this.latestSnapshotKey;
					if (!isLatest || controller.signal.aborted) {
						resolve({ status: 'superseded', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation });
						return;
					}
					const outcome: BufferCoordinatorOutcome<T> = result.ok
						? { status: 'current', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation, value: result.value }
						: { status: result.stale ? 'stale' : 'unavailable', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation, reason: result.reason };
					this.currentState = outcome;
					resolve(outcome);
				}).catch(() => {
					if (this.activeAbort === controller) {
						this.activeAbort = undefined;
					}
					const isLatest = !this.disposed && snapshot.generation === this.latestGeneration && snapshot.snapshotKey === this.latestSnapshotKey;
					const outcome: BufferCoordinatorOutcome<T> = isLatest
						? { status: 'unavailable', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation, reason: 'transport-error' }
						: { status: this.disposed ? 'cancelled' : 'superseded', snapshotKey: snapshot.snapshotKey, generation: snapshot.generation };
					if (isLatest) {
						this.currentState = outcome;
					}
					resolve(outcome);
				});
			};

			if (this.debounceMs === 0) {
				run();
			} else {
				this.timer = setTimeout(run, this.debounceMs);
			}
		});
	}

	cancel(): void {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
		if (this.pendingResolve) {
			const finish = this.pendingResolve;
			this.pendingResolve = undefined;
			finish({ status: 'cancelled', snapshotKey: this.latestSnapshotKey, generation: this.latestGeneration });
		}
		if (this.activeAbort) {
			this.activeAbort.abort();
			this.activeAbort = undefined;
		}
		if (!this.disposed) {
			this.currentState = { status: 'cancelled', snapshotKey: this.latestSnapshotKey, generation: this.latestGeneration };
		}
	}

	dispose(): void {
		this.disposed = true;
		this.cancel();
	}
}
