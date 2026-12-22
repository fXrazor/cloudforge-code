/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { DesignConnection } from './model.ts';

/** Line ends, drawn in a 10×10 box with the line arriving from the left. `hollow` heads are filled with the canvas colour. */
export const arrowHeads = [
	{ id: 'triangle', label: 'Arrow', d: 'M0 0L10 5L0 10Z', refX: 9, filled: true },
	{ id: 'open', label: 'Open arrow', d: 'M1.5 1L9 5L1.5 9', refX: 9 },
	{ id: 'triangle-hollow', label: 'Hollow arrow', d: 'M1 1L9 5L1 9Z', refX: 9, hollow: true },
	{ id: 'circle', label: 'Dot', d: 'M9 5A4 4 0 1 1 1 5A4 4 0 1 1 9 5Z', refX: 8.5, filled: true },
	{ id: 'circle-hollow', label: 'Circle', d: 'M9 5A4 4 0 1 1 1 5A4 4 0 1 1 9 5Z', refX: 9, hollow: true },
	{ id: 'diamond', label: 'Diamond', d: 'M0 5L5 1L10 5L5 9Z', refX: 9.5, filled: true },
	{ id: 'diamond-hollow', label: 'Hollow diamond', d: 'M1 5L5 1.5L9 5L5 8.5Z', refX: 9, hollow: true },
	{ id: 'bar', label: 'One', d: 'M6 1V9', refX: 9 },
	{ id: 'many', label: 'Many', d: 'M9 1L1 5L9 9', refX: 9 },
] as const;
export type ArrowHeadId = typeof arrowHeads[number]['id'];
type Head = { id: ArrowHeadId; label: string; d: string; refX: number; filled?: boolean; hollow?: boolean };

/** Solid-bodied heads hide the line end: the stroke stops at `stop`, so it never pokes past the `tip`. */
const inset: Partial<Record<ArrowHeadId, { stop: number; tip: number }>> = {
	triangle: { stop: 6, tip: 10 }, 'triangle-hollow': { stop: 1, tip: 9 }, circle: { stop: 5, tip: 9 }, 'circle-hollow': { stop: 1, tip: 9 }, diamond: { stop: 5, tip: 10 }, 'diamond-hollow': { stop: 1, tip: 9 },
};

export const arrowHead = (id?: ArrowHeadId): Head => arrowHeads.find(head => head.id === id) ?? arrowHeads[0];
export const isArrowHead = (value: unknown): value is ArrowHeadId => arrowHeads.some(head => head.id === value);

/** The head at one end of a line, or undefined when that end is plain. */
export function lineHead(connection: Pick<DesignConnection, 'startArrow' | 'endArrow' | 'startHead' | 'endHead'>, end: 'start' | 'end'): Head | undefined {
	if (!(end === 'start' ? connection.startArrow ?? false : connection.endArrow ?? true)) { return undefined; }
	return arrowHead(end === 'start' ? connection.startHead : connection.endHead);
}

/** Head size in line widths: thin lines get readable heads, thick lines do not get enormous ones. */
export const headScale = (width: number) => Math.max(3.4, 8.5 * Math.pow(1.5 / Math.max(1, width), 0.45));

/** Marker anchor for a head, and how far to shorten the line so its tip still lands on the end point. */
export function headFit(head: Head, width: number): { refX: number; trim: number } {
	const fit = inset[head.id];
	// The marker box is 12 units wide and `headScale` line widths across.
	return fit ? { refX: fit.stop, trim: (fit.tip - fit.stop) * headScale(width) * width / 12 } : { refX: head.refX, trim: 0 };
}

/** Pulls both ends of an SVG path back along their tangents. At most 45% of an end segment is removed. */
export function trimPath(path: string, start: number, end: number): string {
	if (!start && !end) { return path; }
	const parts = path.split(/(-?\d*\.?\d+(?:e[-+]?\d+)?)/i);
	const at = parts.flatMap((_, index) => index % 2 ? [index] : []);
	if (at.length < 4) { return path; }
	const pull = (x: number, y: number, towardsX: number, towardsY: number, by: number) => {
		const dx = Number(parts[towardsX]) - Number(parts[x]); const dy = Number(parts[towardsY]) - Number(parts[y]); const length = Math.hypot(dx, dy);
		if (!by || !length) { return; }
		const share = Math.min(by / length, 0.45);
		parts[x] = String(Number(parts[x]) + dx * share); parts[y] = String(Number(parts[y]) + dy * share);
	};
	// The neighbouring point is the next different one, so a doubled control point still gives a direction.
	const neighbour = (from: number, step: 2 | -2) => { let i = from + step; while (i + step >= 0 && i + step < at.length && parts[at[i]] === parts[at[from]] && parts[at[i + 1]] === parts[at[from + 1]]) { i += step; } return i; };
	const first = neighbour(0, 2); const last = neighbour(at.length - 2, -2);
	pull(at[0], at[1], at[first], at[first + 1], start);
	pull(at.at(-2)!, at.at(-1)!, at[last], at[last + 1], end);
	return parts.join('');
}
