/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { BoardItem } from './model.ts';

/** A coloured label on a sticky note. The same label keeps one colour across the board. */
export interface NoteTag { label: string; color: string }

export const noteTagLimits = { label: 40, perNote: 12 } as const;
export const noteTagColours = ['#c4b5fd', '#93c5fd', '#86efac', '#fca5a5', '#fdba74', '#67e8f9', '#f9a8d4', '#d4d4d8'] as const;
export const NOTE_TAG_TEXT = '#1d2233';
export const NOTE_TAG_FONT = 11;
const tagHeight = 18;
const tagGap = 4;
const noteInset = 12;

export function normaliseTagLabel(label: string): string { return label.replace(/\s+/g, ' ').trim().slice(0, noteTagLimits.label).trim(); }
export function sameTag(a: string, b: string): boolean { return a.toLowerCase() === b.toLowerCase(); }

/** Saved tags, with anything malformed or repeated dropped. */
export function parseNoteTags(value: unknown): NoteTag[] {
	const tags: NoteTag[] = [];
	for (const raw of Array.isArray(value) ? value : []) {
		if (tags.length >= noteTagLimits.perNote) { break; }
		if (typeof raw?.label !== 'string' || typeof raw.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.color)) { continue; }
		const label = normaliseTagLabel(raw.label);
		if (label && !tags.some(tag => sameTag(tag.label, label))) { tags.push({ label, color: raw.color }); }
	}
	return tags;
}

/** Every tag used on the board's notes, once each, in first-used order. */
export function boardTags(items: readonly BoardItem[]): NoteTag[] {
	const tags = new Map<string, NoteTag>();
	for (const item of items) {
		if (item.kind !== 'note') { continue; }
		for (const tag of item.tags ?? []) { const key = tag.label.toLowerCase(); if (!tags.has(key)) { tags.set(key, tag); } }
	}
	return [...tags.values()];
}

/** The board's existing tag of that name, or a new one in the least used colour. */
export function resolveTag(items: readonly BoardItem[], label: string): NoteTag {
	const tags = boardTags(items);
	const existing = tags.find(tag => sameTag(tag.label, label));
	if (existing) { return existing; }
	const uses = (color: string) => tags.filter(tag => tag.color === color).length;
	return { label, color: [...noteTagColours].sort((a, b) => uses(a) - uses(b))[0] };
}

export interface NoteTagChip { label: string; color?: string; x: number; y: number; width: number; height: number }

/**
 * Chips along the bottom of a note, `y` from the note's top. Shared by the canvas and the SVG export
 * so both reserve the same space. What does not fit in the rows is counted in a last "+N" chip.
 */
export function noteTagLayout(item: Pick<BoardItem, 'kind' | 'width' | 'height' | 'tags'>): { chips: NoteTagChip[]; reserved: number } {
	const tags = item.kind === 'note' ? item.tags ?? [] : [];
	if (!tags.length) { return { chips: [], reserved: 0 }; }
	const maxRows = item.height >= 120 ? 2 : 1;
	const available = Math.max(40, item.width - noteInset * 2);
	const chipWidth = (label: string) => Math.min(available, Math.ceil(label.length * 6.4) + 14);
	const moreWidth = 30;
	const placed: { tag: NoteTag; row: number; x: number; width: number }[] = [];
	let row = 0; let x = 0;
	for (const tag of tags) {
		const width = chipWidth(tag.label);
		if (x > 0 && x + width > available) {
			if (row + 1 >= maxRows) { break; }
			row++; x = 0;
		}
		placed.push({ tag, row, x, width });
		x += width + tagGap;
	}
	let more: { row: number; x: number } | undefined;
	if (placed.length < tags.length) {
		// Make room for the counter; the first chip always stays, narrowed when it fills the row.
		while (placed.length > 1 && placed.at(-1)!.row === row && x + moreWidth > available) { x = placed.pop()!.x; }
		const last = placed.at(-1)!;
		if (last.row === row && x + moreWidth > available) { last.width = available - last.x - moreWidth - tagGap; x = available - moreWidth; }
		more = { row, x };
	}
	const reserved = (row + 1) * tagHeight + row * tagGap + tagGap;
	const top = item.height - noteInset - (row + 1) * tagHeight - row * tagGap;
	const at = (chipRow: number, chipX: number, width: number) => ({ x: noteInset + chipX, y: top + chipRow * (tagHeight + tagGap), width, height: tagHeight });
	const chips: NoteTagChip[] = placed.map(({ tag, row: chipRow, x: chipX, width }) => ({ label: tag.label, color: tag.color, ...at(chipRow, chipX, width) }));
	if (more) { chips.push({ label: '+' + (tags.length - placed.length), ...at(more.row, more.x, moreWidth) }); }
	return { chips, reserved };
}

/** Labels are cut to the chip in the SVG, which has no text-overflow. */
export function chipText(chip: NoteTagChip): string {
	const fits = Math.floor((chip.width - 14) / 6.4 + 0.01);
	return chip.label.length <= fits || !chip.color ? chip.label : chip.label.slice(0, Math.max(1, fits - 1)) + '…';
}
