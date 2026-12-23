/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type TipSide = 'above' | 'below' | 'right';
type Box = { left: number; top: number; width: number; height: number };

const gap = 8; const margin = 8;

/** Where a tooltip goes: centred on its control, on the side asked for when it fits there, and never off the screen. */
export function placeTip(anchor: Box, tip: { width: number; height: number }, view: { width: number; height: number }, wanted: TipSide): { left: number; top: number; side: TipSide } {
	const clamp = (value: number, size: number, room: number) => Math.max(margin, Math.min(value, room - size - margin));
	const right = anchor.left + anchor.width;
	const bottom = anchor.top + anchor.height;
	if (wanted === 'right' && right + gap + tip.width + margin <= view.width) {
		return { left: right + gap, top: clamp(anchor.top + (anchor.height - tip.height) / 2, tip.height, view.height), side: 'right' };
	}
	const fitsAbove = anchor.top - gap - tip.height >= margin;
	const fitsBelow = bottom + gap + tip.height + margin <= view.height;
	const side = wanted === 'below' ? (fitsBelow || !fitsAbove ? 'below' : 'above') : (fitsAbove || !fitsBelow ? 'above' : 'below');
	return {
		left: clamp(anchor.left + (anchor.width - tip.width) / 2, tip.width, view.width),
		top: side === 'above' ? anchor.top - gap - tip.height : bottom + gap,
		side
	};
}
