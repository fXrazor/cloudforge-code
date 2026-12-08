import type { Architecture } from './model.ts';
import { exportableArchitecture } from './variables.ts';

export const START_CANVAS_DRAFT_KEY = 'cloudforge.startCanvasDraft.v1';
export const MAX_START_CANVAS_DRAFT_BYTES = 2 * 1024 * 1024;

export interface StartCanvasDraftStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

interface StoredStartCanvasDraft {
	readonly version: 1;
	readonly savedAt: number;
	readonly architecture: Architecture;
}

export function hasStartCanvasContent(architecture: Architecture): boolean {
	return architecture.resources.length > 0
		|| architecture.items.length > 0
		|| architecture.connections.length > 0;
}

export function serializeStartCanvasDraft(architecture: Architecture, now = Date.now()): string | null {
	if (!hasStartCanvasContent(architecture)) {
		return null;
	}
	const payload: StoredStartCanvasDraft = {
		version: 1,
		savedAt: now,
		architecture: exportableArchitecture(architecture),
	};
	const encoded = JSON.stringify(payload);
	if (encoded.length > MAX_START_CANVAS_DRAFT_BYTES) {
		return null;
	}
	return encoded;
}

export function parseStartCanvasDraft(raw: string | null | undefined): Architecture | null {
	if (!raw || raw.length > MAX_START_CANVAS_DRAFT_BYTES) {
		return null;
	}
	try {
		const parsed = JSON.parse(raw) as Partial<StoredStartCanvasDraft>;
		if (
			!parsed
			|| typeof parsed !== 'object'
			|| parsed.version !== 1
			|| typeof parsed.savedAt !== 'number'
			|| !parsed.architecture
			|| typeof parsed.architecture !== 'object'
		) {
			return null;
		}
		const arch = parsed.architecture as Partial<Architecture>;
		if (
			typeof arch.name !== 'string'
			|| !Array.isArray(arch.resources)
			|| !Array.isArray(arch.items)
			|| !Array.isArray(arch.connections)
		) {
			return null;
		}
		const full = arch as Architecture;
		return hasStartCanvasContent(full) ? full : null;
	} catch {
		return null;
	}
}

export function saveStartCanvasDraft(architecture: Architecture, storage: StartCanvasDraftStorage | undefined = defaultStorage()): boolean {
	if (!storage) { return false; }
	try {
		const encoded = serializeStartCanvasDraft(architecture);
		if (!encoded) {
			storage.removeItem(START_CANVAS_DRAFT_KEY);
			return false;
		}
		storage.setItem(START_CANVAS_DRAFT_KEY, encoded);
		return true;
	} catch {
		return false;
	}
}

export function loadStartCanvasDraft(storage: StartCanvasDraftStorage | undefined = defaultStorage()): Architecture | null {
	if (!storage) { return null; }
	try {
		return parseStartCanvasDraft(storage.getItem(START_CANVAS_DRAFT_KEY));
	} catch {
		return null;
	}
}

export function clearStartCanvasDraft(storage: StartCanvasDraftStorage | undefined = defaultStorage()): void {
	if (!storage) { return; }
	try {
		storage.removeItem(START_CANVAS_DRAFT_KEY);
	} catch {
		// storage unavailable
	}
}

function defaultStorage(): StartCanvasDraftStorage | undefined {
	try {
		return typeof localStorage !== 'undefined' ? localStorage : undefined;
	} catch {
		return undefined;
	}
}

/** A quick sketch's canvas as the host sent it back; null when it is not a canvas model. Empty is allowed. */
export function parseSketchArchitecture(value: unknown): Architecture | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return null;
	}
	const arch = value as Partial<Architecture>;
	if (typeof arch.name !== 'string' || !Array.isArray(arch.resources) || !Array.isArray(arch.items) || !Array.isArray(arch.connections)) {
		return null;
	}
	return arch as Architecture;
}
