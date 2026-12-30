/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { componentBounds } from './components.ts';
import { isReducedMotion } from './blockAdded.ts';
import type { Architecture } from './model.ts';

/** Fit inside the floating chrome: tool rail (left), View options (top) and zoom controls (bottom). */
export const canvasFitInsets = { top: 76, right: 28, bottom: 92, left: 84 };

/** The pane moved sideways on screen. Shift the camera by the same amount so the drawing stays put. */
export function holdViewport<V extends { readonly x: number }>(view: V, shift: number): V {
	return shift ? { ...view, x: view.x - shift } : view;
}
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

interface Area { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** The smallest move that brings an area into view: none when it can be seen, a pan when it fits, else zooming out. */
export function viewToShow(area: Area, view: { readonly x: number; readonly y: number; readonly zoom: number }, pane: { readonly width: number; readonly height: number }): { x: number; y: number; zoom: number } | undefined {
	const { top, right, bottom, left } = canvasFitInsets;
	const wide = Math.max(1, pane.width - left - right); const tall = Math.max(1, pane.height - top - bottom);
	const zoom = Math.max(0.1, Math.min(view.zoom, wide / Math.max(1, area.width), tall / Math.max(1, area.height)));
	if (zoom < view.zoom) { return { x: left + (wide - area.width * zoom) / 2 - area.x * zoom, y: top + (tall - area.height * zoom) / 2 - area.y * zoom, zoom }; }
	const into = (at: number, start: number, size: number, from: number, room: number) => { const now = start * zoom + at; return at + Math.max(from - now, Math.min(0, from + room - (now + size * zoom))); };
	const x = into(view.x, area.x, area.width, left, wide); const y = into(view.y, area.y, area.height, top, tall);
	return Math.abs(x - view.x) < 1 && Math.abs(y - view.y) < 1 ? undefined : { x, y, zoom };
}

/** Shows what was just added to a design without moving more than needed. */
export function showPart(flow: { getViewport(): { x: number; y: number; zoom: number }; setViewport(view: { x: number; y: number; zoom: number }, options: { duration: number }): Promise<boolean> } | undefined, architecture: Architecture, ids: ReadonlySet<string>): void {
	const part = { ...architecture, resources: architecture.resources.filter(resource => ids.has(resource.id)), items: architecture.items.filter(item => ids.has(item.id)) };
	const pane = document.querySelector('main.canvas .react-flow')?.getBoundingClientRect();
	if (!flow || !pane || !part.resources.length && !part.items.length) { return; }
	const to = viewToShow(componentBounds(part), flow.getViewport(), pane);
	if (to) { void flow.setViewport(to, { duration: isReducedMotion() ? 0 : 220 }); }
}
