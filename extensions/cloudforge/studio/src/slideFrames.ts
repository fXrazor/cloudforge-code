/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, BoardItem } from './model.ts';

/** A new slide frame, in the 16:9 shape every slide keeps. */
export const slideFrameSize = { width: 960, height: 540 } as const;
export const SLIDE_RATIO = slideFrameSize.width / slideFrameSize.height;

/** The smallest 16:9 box around a box, about the same centre. */
export function slideBox(box: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
	const width = Math.round(Math.max(box.width, box.height * SLIDE_RATIO, 320)); const height = Math.round(width / SLIDE_RATIO);
	return { x: Math.round(box.x + (box.width - width) / 2), y: Math.round(box.y + (box.height - height) / 2), width, height };
}

/** Slides in presenting order: row by row from the top, left to right, so moving a frame reorders it. */
export function slideFrames(architecture: Pick<Architecture, 'items'>): BoardItem[] {
	const left = architecture.items.filter(item => item.kind === 'frame' && item.slide).sort((a, b) => a.positions.visual.y - b.positions.visual.y || a.positions.visual.x - b.positions.visual.x);
	const ordered: BoardItem[] = [];
	while (left.length) {
		const limit = left[0].positions.visual.y + left[0].height / 2;
		const row = left.filter(item => item.positions.visual.y < limit);
		ordered.push(...row.sort((a, b) => a.positions.visual.x - b.positions.visual.x));
		row.forEach(item => left.splice(left.indexOf(item), 1));
	}
	return ordered;
}
