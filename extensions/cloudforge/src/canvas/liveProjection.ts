/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure Stage 14 request builder and response parser for live editor-buffer projection
// (M3 T06). Zero runtime `vscode`, filesystem, or DOM imports.

import type { BufferOmissionReason, CoherentBufferSnapshot, SourceBufferKind } from './bufferSnapshot.ts';
import { orientServiceEdgesForCanvas } from './layout.ts';
import type {
	CanvasDiagnosticSummary,
	CanvasEdgeSummary,
	CanvasGraphSnapshot,
	CanvasLiveBufferDiagnostic,
	CanvasLiveBufferFileState,
	CanvasLiveProjectionPayload,
	CanvasNodeSummary,
} from './protocol.ts';
import { parseDiagnosticSource } from './protocol.ts';

/** Leaves safe JSON envelope headroom under the 1.9 MiB Electron-main broker batch cap. */
export const MAX_EPHEMERAL_REQUEST_BYTES = 1_850_000;
const MAX_ARRAY_ITEMS = 256;
const HEX_64 = /^[0-9a-f]{64}$/;

export interface Stage14BufferOverlayParam {
	readonly relativePath: string;
	readonly kind: SourceBufferKind;
	readonly documentVersion: number;
	readonly dirty: boolean;
	readonly redacted: boolean;
	readonly text?: string;
}

export interface Stage14OmittedFileParam {
	readonly relativePath: string;
	readonly reason: BufferOmissionReason;
}

export interface Stage14EphemeralSnapshotRequest {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly expectedDiskSourceRevision: string;
	readonly generation: number;
	readonly clientSnapshotKey: string;
	readonly incomplete: boolean;
	readonly omittedFiles: readonly Stage14OmittedFileParam[];
	readonly buffers: readonly Stage14BufferOverlayParam[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOpaqueId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isSafeText(value: unknown, limit = 1024): value is string {
	return typeof value === 'string' && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
}

function isSafeConfigSourceFile(value: unknown): value is string {
	if (typeof value !== 'string' || value.length < 4 || value.length > 255 || value.startsWith('.')) {
		return false;
	}
	if (/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(value)) {
		return false;
	}
	const lower = value.toLowerCase();
	return lower.endsWith('.tf') || lower.endsWith('.tf.json') || lower.endsWith('.tofu') || lower.endsWith('.tofu.json');
}

function isSafeRelativePath(value: unknown): value is string {
	return typeof value === 'string'
		&& value.length > 0
		&& value.length <= 512
		&& !value.startsWith('/')
		&& !value.endsWith('/')
		&& !value.includes('\\')
		&& !value.includes(':')
		&& !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * Builds Stage 14 `projectEphemeralSnapshot` params from a `CoherentBufferSnapshot`.
 * Sends dirty buffers plus `.tfvars` (redacted metadata only) and `.terraform.lock.hcl` entries
 * while keeping total buffer UTF-8 bytes under `MAX_EPHEMERAL_REQUEST_BYTES`.
 */
export function buildEphemeralSnapshotRequest(snapshot: CoherentBufferSnapshot): Stage14EphemeralSnapshotRequest {
	const omittedFiles: Stage14OmittedFileParam[] = snapshot.omittedFiles
		.slice(0, MAX_ARRAY_ITEMS)
		.map(entry => ({ relativePath: entry.relativePath, reason: entry.reason }));
	const buffers: Stage14BufferOverlayParam[] = [];
	let totalTextBytes = 0;
	let incomplete = snapshot.incomplete;

	for (const entry of snapshot.entries) {
		if (!entry.dirty && entry.kind !== 'tfvars' && entry.kind !== 'lockfile') {
			continue;
		}
		if (buffers.length >= MAX_ARRAY_ITEMS) {
			if (omittedFiles.length < MAX_ARRAY_ITEMS) {
				omittedFiles.push({ relativePath: entry.relativePath, reason: 'fileLimit' });
			}
			incomplete = true;
			continue;
		}
		const redacted = entry.redacted || entry.kind === 'tfvars';
		if (redacted) {
			buffers.push({
				relativePath: entry.relativePath,
				kind: entry.kind,
				documentVersion: entry.documentVersion,
				dirty: entry.dirty,
				redacted: true,
			});
			continue;
		}
		const text = entry.text;
		const textBytes = text === undefined ? 0 : Buffer.byteLength(text, 'utf8');
		if (totalTextBytes + textBytes > MAX_EPHEMERAL_REQUEST_BYTES) {
			if (omittedFiles.length < MAX_ARRAY_ITEMS) {
				omittedFiles.push({ relativePath: entry.relativePath, reason: 'totalByteLimit' });
			}
			incomplete = true;
			continue;
		}
		totalTextBytes += textBytes;
		buffers.push({
			relativePath: entry.relativePath,
			kind: entry.kind,
			documentVersion: entry.documentVersion,
			dirty: entry.dirty,
			redacted: false,
			...(text === undefined ? {} : { text }),
		});
	}

	return {
		workspaceId: snapshot.workspaceId,
		architectureId: snapshot.architectureId,
		expectedDiskSourceRevision: snapshot.diskSourceRevision,
		generation: snapshot.generation,
		clientSnapshotKey: snapshot.snapshotKey,
		incomplete,
		omittedFiles,
		buffers,
	};
}

function parseStage14Graph(
	value: unknown,
	workspaceId: string,
	architectureId: string,
	architectureName: string,
	diskSourceRevision: string,
): CanvasGraphSnapshot | undefined {
	if (!isRecord(value)
		|| (value.status !== 'complete' && value.status !== 'partial')
		|| !Array.isArray(value.nodes)
		|| value.nodes.length > 10000
		|| !Array.isArray(value.edges)
		|| value.edges.length > 40000
		|| !Array.isArray(value.diagnostics)
		|| value.diagnostics.length > 2000) {
		return undefined;
	}

	const nodes: CanvasNodeSummary[] = [];
	const nodeIds = new Set<string>();
	for (const node of value.nodes) {
		if (!isRecord(node)
			|| !isOpaqueId(node.id)
			|| !isSafeText(node.kind)
			|| (node.resourceType !== null && !isSafeText(node.resourceType))
			|| !isSafeText(node.name)
			|| !isSafeText(node.label)
			|| nodeIds.has(node.id)) {
			return undefined;
		}
		if (node.source !== undefined && node.source !== null && !isRecord(node.source)) {
			return undefined;
		}
		nodeIds.add(node.id);
		const sourceRecord = isRecord(node.source) ? node.source : undefined;
		const sourceFile = sourceRecord && isSafeConfigSourceFile(sourceRecord.file) ? sourceRecord.file : undefined;
		const sourceLine = sourceRecord && typeof sourceRecord.line === 'number' && Number.isSafeInteger(sourceRecord.line) && sourceRecord.line >= 1
			? sourceRecord.line
			: undefined;
		nodes.push({
			id: node.id,
			kind: node.kind,
			resourceType: node.resourceType,
			name: node.name,
			label: node.label,
			hasSource: Boolean(sourceRecord),
			...(sourceFile ? { sourceFile } : {}),
			...(sourceLine ? { sourceLine } : {}),
		});
	}

	const rawEdges: CanvasEdgeSummary[] = [];
	for (const edge of value.edges) {
		if (!isRecord(edge)) {
			return undefined;
		}
		const fromId = edge.fromId ?? edge.from ?? edge.sourceId ?? edge.source;
		const toId = edge.toId ?? edge.to ?? edge.targetId ?? edge.target;
		const kind = edge.kind ?? edge.referenceKind;
		if (!isOpaqueId(fromId) || !isOpaqueId(toId) || !nodeIds.has(fromId) || !nodeIds.has(toId) || !isSafeText(kind, 128)) {
			return undefined;
		}
		rawEdges.push({ fromId, toId, kind });
	}

	const diagnostics: CanvasDiagnosticSummary[] = [];
	for (const diag of value.diagnostics) {
		if (!isRecord(diag) || !isSafeText(diag.code, 128) || !isSafeText(diag.severity, 32) || !isSafeText(diag.message, 1024)) {
			return undefined;
		}
		const source = parseDiagnosticSource(diag.source);
		diagnostics.push({ code: diag.code, severity: diag.severity, message: diag.message, ...(source ? { source } : {}) });
	}

	return {
		workspaceId,
		architectureId,
		architectureName,
		sourceRevision: diskSourceRevision,
		status: value.status,
		nodes,
		edges: orientServiceEdgesForCanvas(rawEdges),
		diagnostics,
	};
}

/** Validates and normalizes a Stage 14 `projectEphemeralSnapshot` reply. Fails closed on `'invalid'`. */
export function parseEphemeralSnapshotResponse(raw: unknown, architectureName: string): CanvasLiveProjectionPayload | undefined {
	if (!isRecord(raw)
		|| !isOpaqueId(raw.workspaceId)
		|| !isOpaqueId(raw.architectureId)
		|| typeof raw.diskSourceRevision !== 'string'
		|| !HEX_64.test(raw.diskSourceRevision)
		|| typeof raw.ephemeralSnapshotKey !== 'string'
		|| !HEX_64.test(raw.ephemeralSnapshotKey)
		|| typeof raw.generation !== 'number'
		|| !Number.isSafeInteger(raw.generation)
		|| raw.generation < 1
		|| (raw.status !== 'complete' && raw.status !== 'partial' && raw.status !== 'invalid')
		|| typeof raw.incomplete !== 'boolean'
		|| typeof raw.hasDirtyBuffers !== 'boolean'
		|| !Array.isArray(raw.omittedFiles)
		|| !Array.isArray(raw.fileStates)
		|| !Array.isArray(raw.diagnostics)) {
		return undefined;
	}

	const omittedFiles: { readonly relativePath: string; readonly reason: string }[] = [];
	for (const item of raw.omittedFiles.slice(0, MAX_ARRAY_ITEMS)) {
		if (!isRecord(item) || !isSafeRelativePath(item.relativePath) || !isSafeText(item.reason, 64)) {
			return undefined;
		}
		omittedFiles.push({ relativePath: item.relativePath, reason: item.reason });
	}

	const fileStates: CanvasLiveBufferFileState[] = [];
	for (const entry of raw.fileStates.slice(0, MAX_ARRAY_ITEMS * 2)) {
		if (!isRecord(entry)
			|| !isSafeRelativePath(entry.relativePath)
			|| (entry.kind !== 'hcl' && entry.kind !== 'tfvars' && entry.kind !== 'lockfile')
			|| (entry.origin !== 'ephemeralBuffer' && entry.origin !== 'diskBaseline')
			|| typeof entry.dirty !== 'boolean'
			|| (entry.parseStatus !== 'valid' && entry.parseStatus !== 'invalid' && entry.parseStatus !== 'metadataOnly' && entry.parseStatus !== 'childModuleOnly')
			|| typeof entry.projectedInRootGraph !== 'boolean'
			|| typeof entry.redacted !== 'boolean') {
			return undefined;
		}
		const documentVersion = typeof entry.documentVersion === 'number' && Number.isSafeInteger(entry.documentVersion) && entry.documentVersion >= 1
			? entry.documentVersion
			: undefined;
		fileStates.push({
			relativePath: entry.relativePath,
			kind: entry.kind,
			origin: entry.origin,
			...(documentVersion !== undefined ? { documentVersion } : {}),
			dirty: entry.dirty,
			parseStatus: entry.parseStatus,
			projectedInRootGraph: entry.projectedInRootGraph,
			redacted: entry.redacted,
		});
	}

	const diagnostics: CanvasLiveBufferDiagnostic[] = [];
	for (const item of raw.diagnostics.slice(0, 200)) {
		if (!isRecord(item)
			|| !isSafeText(item.code, 128)
			|| !isSafeText(item.severity, 32)
			|| !isSafeText(item.message, 1024)
			|| (item.origin !== 'ephemeralBuffer' && item.origin !== 'diskBaseline')) {
			return undefined;
		}
		const documentVersion = typeof item.documentVersion === 'number' && Number.isSafeInteger(item.documentVersion) && item.documentVersion >= 1
			? item.documentVersion
			: undefined;
		const src = isRecord(item.source) ? item.source : undefined;
		const file = src && isSafeRelativePath(src.file) ? src.file : undefined;
		const line = src && typeof src.line === 'number' && Number.isSafeInteger(src.line) && src.line >= 1 ? src.line : undefined;
		diagnostics.push({
			code: item.code,
			severity: item.severity,
			message: item.message,
			origin: item.origin,
			...(documentVersion !== undefined ? { documentVersion } : {}),
			...(file ? { file } : {}),
			...(line !== undefined ? { line } : {}),
		});
	}

	const dirtyFiles = fileStates.filter(entry => entry.dirty).map(entry => entry.relativePath);
	const base: Omit<CanvasLiveProjectionPayload, 'status' | 'graph' | 'resourceValues'> = {
		workspaceId: raw.workspaceId,
		architectureId: raw.architectureId,
		diskSourceRevision: raw.diskSourceRevision,
		ephemeralSnapshotKey: raw.ephemeralSnapshotKey,
		generation: raw.generation,
		incomplete: raw.incomplete,
		hasDirtyBuffers: raw.hasDirtyBuffers,
		dirtyFiles,
		omittedFiles,
		fileStates,
		diagnostics,
	};

	if (raw.status === 'invalid') {
		return {
			...base,
			status: 'invalid',
			graph: undefined,
			resourceValues: undefined,
		};
	}

	const graph = parseStage14Graph(raw.graph, raw.workspaceId, raw.architectureId, architectureName, raw.diskSourceRevision);
	if (!graph) {
		return undefined;
	}
	const resourceValues = isRecord(raw.resourceValues)
		? { ...raw.resourceValues, sourceRevision: raw.diskSourceRevision }
		: undefined;

	return {
		...base,
		status: raw.status === 'complete' ? 'live' : 'partial',
		graph,
		resourceValues,
	};
}
