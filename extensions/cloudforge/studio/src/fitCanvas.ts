/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { componentBounds } from './components.ts';
import type { Architecture } from './model.ts';

/** Fit inside the floating chrome: tool rail (left), View options (top) and zoom controls (bottom). */
export const canvasFitInsets = { top: 76, right: 28, bottom: 92, left: 84 };
export const canvasFitPadding = { top: `${canvasFitInsets.top}px`, right: `${canvasFitInsets.right}px`, bottom: `${canvasFitInsets.bottom}px`, left: `${canvasFitInsets.left}px` } as const;

/** Anything smaller than this is shown at this size, so a single resource does not fill the screen. */
const LEAST = { width: 1200, height: 750 };

/**
 * The area to show for a whole architecture. It comes from the drawing itself: React Flow's own fitView leaves out
 * what it has not measured yet, which is most of a drawing that has just arrived.
 */
export function boundsToFit(architecture: Architecture): { x: number; y: number; width: number; height: number } | undefined {
	if (!architecture.resources.length && !architecture.items.length) { return undefined; }
	const { x, y, width, height } = componentBounds(architecture);
	const wide = Math.max(width, LEAST.width); const tall = Math.max(height, LEAST.height);
	return { x: x - (wide - width) / 2, y: y - (tall - height) / 2, width: wide, height: tall };
}

/** Shows the whole of an architecture that was just put on the canvas. */
export function fitArchitecture(flow: { fitBounds(bounds: { x: number; y: number; width: number; height: number }, options: { padding: typeof canvasFitPadding }): Promise<boolean> } | undefined, architecture: Architecture): void {
	const bounds = boundsToFit(architecture);
	if (bounds) { requestAnimationFrame(() => requestAnimationFrame(() => { void flow?.fitBounds(bounds, { padding: canvasFitPadding }); })); }
}
