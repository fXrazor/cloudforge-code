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

export const arrowHead = (id?: ArrowHeadId): Head => arrowHeads.find(head => head.id === id) ?? arrowHeads[0];
export const isArrowHead = (value: unknown): value is ArrowHeadId => arrowHeads.some(head => head.id === value);

/** The head at one end of a line, or undefined when that end is plain. */
export function lineHead(connection: Pick<DesignConnection, 'startArrow' | 'endArrow' | 'startHead' | 'endHead'>, end: 'start' | 'end'): Head | undefined {
	if (!(end === 'start' ? connection.startArrow ?? false : connection.endArrow ?? true)) { return undefined; }
	return arrowHead(end === 'start' ? connection.startHead : connection.endHead);
}

/** Head size in line widths: thin lines get readable heads, thick lines do not get enormous ones. */
export const headScale = (width: number) => Math.max(3.4, 8.5 * Math.pow(1.5 / Math.max(1, width), 0.45));
