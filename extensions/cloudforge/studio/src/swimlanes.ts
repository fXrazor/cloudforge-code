/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Swimlanes: a frame split into titled lanes. What lies in a lane moves with it.

import type { BoardItem, Position } from './model.ts';

export interface Swimlanes {
	/** Lanes under each other (rows) or side by side (columns). */
	readonly direction: 'rows' | 'columns';
	readonly lanes: readonly { readonly title: string; readonly size: number }[];
}
export const laneTitleSize = 36;
const smallest = 60; const most = 24;

export type LaneEdit =
	| { op: 'add' } | { op: 'remove'; at: number } | { op: 'move'; at: number; by: -1 | 1 }
	| { op: 'title'; at: number; title: string } | { op: 'size'; at: number; size: number };

export interface LaneBox { readonly index: number; readonly title: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** Each lane inside its frame, stretched along when the frame itself was resized. */
export function laneBoxes(item: Pick<BoardItem, 'lanes' | 'width' | 'height'>): LaneBox[] {
	const lanes = item.lanes; if (!lanes) { return []; }
	const rows = lanes.direction === 'rows'; const total = lanes.lanes.reduce((sum, lane) => sum + lane.size, 0) || 1; const scale = (rows ? item.height : item.width) / total;
	let at = 0;
	return lanes.lanes.map((lane, index) => {
		const size = lane.size * scale; const start = at; at += size;
		return { index, title: lane.title, x: rows ? 0 : start, y: rows ? start : 0, width: rows ? item.width : size, height: rows ? size : item.height };
	});
}

export function newSwimlanes(direction: Swimlanes['direction']): { lanes: Swimlanes; width: number; height: number } {
	const rows = direction === 'rows'; const size = rows ? 160 : 240;
	return { lanes: { direction, lanes: [1, 2, 3].map(at => ({ title: 'Lane ' + at, size })) }, width: rows ? 860 : size * 3, height: rows ? size * 3 : 520 };
}

/**
 * One change to the lanes. `shift` says how far something whose middle is at a point (measured from
 * the corner of the frame) moves, so the contents stay in their own lanes.
 */
export function editLanes(item: BoardItem, edit: LaneEdit): { item: BoardItem; shift: (at: Position) => Position } | undefined {
	const boxes = laneBoxes(item); const lanes = item.lanes; if (!lanes) { return undefined; }
	const rows = lanes.direction === 'rows'; const now = boxes.map(box => ({ title: box.title, size: rows ? box.height : box.width, start: rows ? box.y : box.x, from: box.index }));
	let next: { title: string; size: number; from?: number }[] = now.map(({ title, size, from }) => ({ title, size, from }));
	if (edit.op !== 'add' && !next[edit.at]) { return undefined; }
	switch (edit.op) {
		case 'add': if (next.length >= most) { return undefined; } next.push({ title: 'Lane ' + (next.length + 1), size: next.at(-1)?.size ?? 160 }); break;
		case 'remove': if (next.length < 2) { return undefined; } next.splice(edit.at, 1); break;
		case 'move': { const to = edit.at + edit.by; if (!next[to]) { return undefined; } const [lane] = next.splice(edit.at, 1); next.splice(to, 0, lane); break; }
		case 'title': next = next.map((lane, at) => at === edit.at ? { ...lane, title: edit.title.slice(0, 120) } : lane); break;
		case 'size': if (!Number.isFinite(edit.size)) { return undefined; } next = next.map((lane, at) => at === edit.at ? { ...lane, size: Math.min(4000, Math.max(smallest, edit.size)) } : lane); break;
	}
	const starts = new Map<number, number>(); let total = 0; for (const lane of next) { if (lane.from !== undefined) { starts.set(lane.from, total); } total += lane.size; }
	return {
		item: { ...item, lanes: { ...lanes, lanes: next.map(({ title, size }) => ({ title, size })) }, ...(rows ? { height: total } : { width: total }) },
		shift: at => {
			const along = rows ? at.y : at.x; const lane = now.find(entry => along >= entry.start && along < entry.start + entry.size);
			const to = lane && starts.get(lane.from); const by = lane && to !== undefined ? to - lane.start : 0;
			return rows ? { x: 0, y: by } : { x: by, y: 0 };
		},
	};
}

export function parseLanes(value: unknown): Swimlanes | undefined {
	const raw = value as { direction?: unknown; lanes?: unknown } | null | undefined;
	if (!raw || (raw.direction !== 'rows' && raw.direction !== 'columns') || !Array.isArray(raw.lanes)) { return undefined; }
	const lanes = raw.lanes.slice(0, most).flatMap((lane: { title?: unknown; size?: unknown } | null) => lane && typeof lane.title === 'string' && Number.isFinite(lane.size) && (lane.size as number) > 0 ? [{ title: lane.title, size: lane.size as number }] : []);
	return lanes.length ? { direction: raw.direction, lanes } : undefined;
}
