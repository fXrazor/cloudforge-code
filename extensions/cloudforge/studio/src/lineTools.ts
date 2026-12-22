/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { DesignConnection, Position } from './model.ts';

export type LineTool = 'line' | 'arrow' | 'elbow' | 'curve' | 'block-arrow';
export const lineTools: readonly { id: LineTool; label: string; d: string; filled?: boolean }[] = [
	{ id: 'line', label: 'Line', d: 'M4 16L16 4' },
	{ id: 'arrow', label: 'Arrow', d: 'M4 16L15 5M8.5 5H15V11.5' },
	{ id: 'elbow', label: 'Elbow arrow', d: 'M4 15V7H15M11.5 3.5L15 7L11.5 10.5' },
	{ id: 'curve', label: 'Curved arrow', d: 'M4 16C4 8 9 6 15 6M11.5 2.5L15 6L11.5 9.5' },
	{ id: 'block-arrow', label: 'Block arrow', d: 'M3 17L11.5 6L8.5 4.5L16.5 3L15.5 11.5L14 8.5Z', filled: true },
];
export const lineToolStyle: Record<Exclude<LineTool, 'block-arrow'>, Pick<DesignConnection, 'routing' | 'endArrow'>> = {
	line: { routing: 'straight', endArrow: false }, arrow: { routing: 'straight' }, elbow: { routing: 'elbow' }, curve: { routing: 'curve' },
};

/** A block arrow is a turned shape: its left end at `from`, its tip at `to`. */
export function blockArrowBox(from: Position, to: Position): { position: Position; width: number; height: number; rotation: number } {
	const length = Math.max(24, Math.hypot(to.x - from.x, to.y - from.y));
	const width = Math.round(length); const height = Math.round(Math.max(18, Math.min(180, length * 0.32)));
	return { position: { x: Math.round((from.x + to.x - width) / 2), y: Math.round((from.y + to.y - height) / 2) }, width, height, rotation: Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI };
}
