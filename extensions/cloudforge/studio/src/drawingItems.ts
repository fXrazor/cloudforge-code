/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure persistence for Studio drawing items (frames, notes, text, shapes, ink, icons) across a
// close/reopen (Q20). `buildHostViewState` writes empty frames/annotations today, so a reopened
// architecture loses its drawings; the in-memory `previousArchitecture` path only survives a live
// refresh. These helpers serialize the items into the host view state and restore them — with
// member ids followed to their current resource ids — without touching the architecture model.
// Zero React/DOM imports; tested directly in Node.

import { parseKanban } from './kanban.ts';
import { parseTable } from './schema.ts';
import { isBlockId } from './blocks.ts';
import type { BoardItem, DesignMode, Position } from './model.ts';
import { parseMindNode } from './mindMap.ts';
import { parseDoc } from './elementDocs.ts';
import { parseLanes } from './swimlanes.ts';
import { parseNoteTags } from './noteTags.ts';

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

/**
 * Validate and normalize one persisted item. Returns undefined for anything that does not match the
 * documented BoardItem shape, so a corrupt entry is dropped rather than trusted. `resolveMember`
 * follows a saved member id to its current resource id; an unresolvable member is dropped, and a
 * member that resolves outside `validMembers` is dropped too.
 */
export function parseItem(value: unknown): BoardItem | undefined {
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
	if (typeof value.terraform === 'string') { item.terraform = value.terraform; }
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
	if (value.slide === true && value.kind === 'frame') { item.slide = true; }
	if (value.containerStyle === 'icon' && value.kind === 'frame') { item.containerStyle = 'icon'; }
	const doc = parseDoc(value.doc);
	if (doc) { item.doc = doc; if (value.card === true && value.kind === 'shape') { item.card = true; } }
	if (isBlockId(value.block) && (value.kind === 'shape' || value.kind === 'frame')) { item.block = value.block; }
	const lanes = value.kind === 'frame' ? parseLanes(value.lanes) : undefined;
	if (lanes) { item.lanes = lanes; }
	const kanban = value.kind === 'shape' ? parseKanban(value.kanban) : undefined;
	if (kanban) { item.kanban = kanban; }
	const table = value.kind === 'shape' && !kanban ? parseTable(value.table) : undefined;
	if (table) { item.table = table; }
	const mind = value.kind === 'text' ? parseMindNode(value.mind) : undefined;
	if (mind) { item.mind = mind; }
	const tags = parseNoteTags(value.tags);
	if (tags.length) { item.tags = tags; }
	return item as unknown as BoardItem;
}

/**
 * Restore drawing items from a persisted host view state. `resolveMember` maps a saved member id to
 * its current resource id (via the saved addresses); members that cannot be resolved to a current
 * resource or restored drawing item are dropped. Malformed items are skipped. Frames come first, then annotations.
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