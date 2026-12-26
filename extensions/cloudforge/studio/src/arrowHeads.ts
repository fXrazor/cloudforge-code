/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { DesignConnection } from './model.ts';

/** How a line can be broken up, with its dashes and gaps in line widths. */
export const linePatterns = { solid: undefined, dashed: [4, 3], 'long-dash': [9, 4], dotted: [1, 3], 'dash-dot': [6, 3, 1, 3], 'dash-dot-dot': [6, 3, 1, 3, 1, 3] } as const;
export type LinePattern = keyof typeof linePatterns;
export const isLinePattern = (value: unknown): value is LinePattern => typeof value === 'string' && Object.hasOwn(linePatterns, value);
export const lineDash = (pattern: LinePattern | undefined, width: number) => linePatterns[pattern ?? 'solid']?.map(part => part * width).join(' ');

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
	{ id: 'stealth', label: 'Swept arrow', d: 'M0 .8L10 5L0 9.2L3 5Z', refX: 9.5, filled: true },
	{ id: 'stealth-hollow', label: 'Hollow swept arrow', d: 'M1 1.2L9 5L1 8.8L3.4 5Z', refX: 9, hollow: true },
	{ id: 'needle', label: 'Thin arrow', d: 'M0 2.6L10 5L0 7.4Z', refX: 9.5, filled: true },
	{ id: 'double', label: 'Double arrow', d: 'M0 .8L5 5L0 9.2ZM5 .8L10 5L5 9.2Z', refX: 9.5, filled: true },
	{ id: 'open-double', label: 'Double open arrow', d: 'M1 1.2L5 5L1 8.8M5 1.2L9 5L5 8.8', refX: 9 },
	{ id: 'half-top', label: 'Half arrow, upper side', d: 'M1.5 1L9 5', refX: 9 },
	{ id: 'half-bottom', label: 'Half arrow, lower side', d: 'M1.5 9L9 5', refX: 9 },
	{ id: 'tail', label: 'Arrow pointing back', d: 'M10 .8L1 5L10 9.2Z', refX: 9.5, filled: true },
	{ id: 'stop', label: 'Arrow to a bar', d: 'M0 1L8 5L0 9ZM8.4 .5H10V9.5H8.4Z', refX: 9.5, filled: true },
	{ id: 'square', label: 'Square', d: 'M1.5 1.5H8.5V8.5H1.5Z', refX: 8.5, filled: true },
	{ id: 'square-hollow', label: 'Hollow square', d: 'M1.5 1.5H8.5V8.5H1.5Z', refX: 8.5, hollow: true },
	{ id: 'target', label: 'Target', d: 'M9 5A4 4 0 1 1 1 5A4 4 0 1 1 9 5ZM5.8 5A.8 .8 0 1 1 4.2 5A.8 .8 0 1 1 5.8 5Z', refX: 9, hollow: true },
	{ id: 'socket', label: 'Socket', d: 'M9 1A4 4 0 0 0 9 9', refX: 9 },
	{ id: 'cross', label: 'Cross', d: 'M2.5 2L8.5 8M8.5 2L2.5 8', refX: 9 },
	{ id: 'slash', label: 'Slash', d: 'M4 9L7.5 1', refX: 9 },
	{ id: 'only-one', label: 'Exactly one', d: 'M4 1V9M6.8 1V9', refX: 9 },
	{ id: 'zero-one', label: 'Zero or one', d: 'M4.6 5A2 2 0 1 1 .6 5A2 2 0 1 1 4.6 5ZM7 1V9', refX: 9, hollow: true },
	{ id: 'one-many', label: 'One or many', d: 'M9 1L4.4 5L9 9M2.4 1V9', refX: 9 },
	{ id: 'zero-many', label: 'Zero or many', d: 'M4.6 5A2 2 0 1 1 .6 5A2 2 0 1 1 4.6 5ZM9 1L4.6 5L9 9M4.6 5H9', refX: 9, hollow: true },
] as const;
export type ArrowHeadId = typeof arrowHeads[number]['id'];
type Head = { id: ArrowHeadId; label: string; d: string; refX: number; filled?: boolean; hollow?: boolean };

/** The heads as the menu shows them. */
export const arrowHeadGroups: readonly { readonly label: string; readonly ids: readonly ArrowHeadId[] }[] = [
	{ label: 'Arrows', ids: ['triangle', 'triangle-hollow', 'open', 'stealth', 'stealth-hollow', 'needle', 'double', 'open-double', 'half-top', 'half-bottom', 'tail', 'stop'] },
	{ label: 'Shapes', ids: ['circle', 'circle-hollow', 'diamond', 'diamond-hollow', 'square', 'square-hollow', 'target', 'socket', 'cross', 'slash'] },
	{ label: 'Database relations', ids: ['bar', 'many', 'only-one', 'zero-one', 'one-many', 'zero-many'] },
];

/** Solid-bodied heads hide the line end: the stroke stops at `stop`, so it never pokes past the `tip`. */
const inset: Partial<Record<ArrowHeadId, { stop: number; tip: number }>> = {
	triangle: { stop: 6, tip: 10 }, 'triangle-hollow': { stop: 1, tip: 9 }, circle: { stop: 5, tip: 9 }, 'circle-hollow': { stop: 1, tip: 9 }, diamond: { stop: 5, tip: 10 }, 'diamond-hollow': { stop: 1, tip: 9 },
	stealth: { stop: 4, tip: 10 }, 'stealth-hollow': { stop: 3.4, tip: 9 }, needle: { stop: 5, tip: 10 }, double: { stop: 5.5, tip: 10 }, tail: { stop: 4, tip: 10 }, stop: { stop: 4, tip: 10 }, square: { stop: 5, tip: 8.5 }, 'square-hollow': { stop: 1.5, tip: 8.5 }, target: { stop: 1, tip: 9 }, socket: { stop: 5, tip: 9 },
};

export const arrowHead = (id?: ArrowHeadId): Head => arrowHeads.find(head => head.id === id) ?? arrowHeads[0];
export const isArrowHead = (value: unknown): value is ArrowHeadId => arrowHeads.some(head => head.id === value);

/** The head at one end of a line, or undefined when that end is plain. */
export function lineHead(connection: Pick<DesignConnection, 'startArrow' | 'endArrow' | 'startHead' | 'endHead'>, end: 'start' | 'end'): Head | undefined {
	if (!(end === 'start' ? connection.startArrow ?? false : connection.endArrow ?? true)) { return undefined; }
	return arrowHead(end === 'start' ? connection.startHead : connection.endHead);
}

/** Whether the head covers the end of the line, so that the line stops at its near side. */
export const coversLine = (head: Head) => !!inset[head.id];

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
