/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Persist Studio drawings and their membership across a hosted close and reopen.

import type { BoardItem, DesignMode, Position } from './model.ts';

const ITEM_KINDS = ['frame', 'note', 'text', 'shape', 'ink', 'icon'] as const;
const DESIGN_MODES: readonly DesignMode[] = ['visual', 'technical'];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isPosition(value: unknown): value is Position {
	return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
}

/** Serialize drawing items into the host view state's `frames` (kind `frame`) and `annotations` (rest). */
export function serializeDrawingItems(items: readonly BoardItem[] | undefined): { frames: unknown[]; annotations: unknown[] } {
	const frames: unknown[] = [];
	const annotations: unknown[] = [];
	for (const item of (items ?? []).slice(0, 4096)) {
		const clone = structuredClone(item);
		(clone.kind === 'frame' ? frames : annotations).push(clone);
	}
	return { frames, annotations };
}

function parseItem(value: unknown): BoardItem | undefined {
	if (!isRecord(value) || typeof value.id !== 'string' || !value.id || !ITEM_KINDS.includes(value.kind as typeof ITEM_KINDS[number]) || typeof value.text !== 'string') {
		return undefined;
	}
	if (!isRecord(value.positions) || !DESIGN_MODES.every(mode => isPosition((value.positions as Record<string, unknown>)[mode]))) {
		return undefined;
	}
	if (!Number.isFinite(value.width) || !Number.isFinite(value.height) || !Array.isArray(value.members)) {
		return undefined;
	}
	const positions = value.positions as Record<DesignMode, Position>;
	const item: Record<string, unknown> = {
		id: value.id,
		kind: value.kind as BoardItem['kind'],
		text: value.text,
		positions: { visual: { ...positions.visual }, technical: { ...positions.technical } },
		width: value.width as number,
		height: value.height as number,
		members: value.members.filter((id): id is string => typeof id === 'string'),
	};
	// Carry through the optional presentation fields when present and well-typed.
	for (const key of ['shape', 'icon', 'scope', 'path', 'strokeColor', 'strokeStyle', 'fill', 'fontFamily', 'textAlign', 'verticalAlign', 'textColor'] as const) {
		const field = value[key];
		if (typeof field === 'string') { item[key] = field; }
	}
	for (const key of ['fontSize', 'strokeWidth', 'rotation', 'opacity'] as const) {
		const field = value[key];
		if (Number.isFinite(field)) { item[key] = field; }
	}
	for (const key of ['bold', 'italic', 'underline', 'canvasLocked'] as const) {
		const field = value[key];
		if (typeof field === 'boolean') { item[key] = field; }
	}
	return item as unknown as BoardItem;
}

/**
 * Restore drawing items from a persisted host view state. `resolveMember` maps a saved member id to
 * its current resource id (via the saved addresses); members that cannot be resolved to a current
 * resource are dropped. Malformed items are skipped. Frames come first, then annotations.
 */
export function restoreDrawingItems(
	viewState: { readonly frames?: readonly unknown[]; readonly annotations?: readonly unknown[] } | undefined,
	resolveMember: (id: string) => string | undefined,
	validMembers: ReadonlySet<string>,
): BoardItem[] {
	if (!viewState) {
		return [];
	}
	const out: BoardItem[] = [];
	const seen = new Set<string>();
	for (const raw of [...(viewState.frames ?? []), ...(viewState.annotations ?? [])]) {
		const item = parseItem(raw);
		if (item && !seen.has(item.id) && !validMembers.has(item.id)) {
			seen.add(item.id);
			out.push(item);
		}
	}
	for (const item of out) {
		const members = new Set<string>();
		for (const saved of item.members) {
			if (seen.has(saved)) {
				if (saved !== item.id) { members.add(saved); }
			} else {
				const current = resolveMember(saved) ?? saved;
				if (validMembers.has(current)) { members.add(current); }
			}
		}
		item.members = [...members];
	}
	return out;
}