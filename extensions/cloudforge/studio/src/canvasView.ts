/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type GridStyle = 'dots' | 'lines' | 'none';

export interface CanvasViewPreferences {
	readonly grid: GridStyle;
	readonly snap: boolean;
	readonly guides: boolean;
	readonly minimap: boolean;
	readonly dimensions: boolean;
	readonly comments: boolean;
	readonly docIcons: boolean;
	readonly counters: boolean;
}

export const defaultCanvasView: CanvasViewPreferences = { grid: 'lines', snap: false, guides: true, minimap: false, dimensions: false, comments: true, docIcons: true, counters: true };

const key = 'cloudforge.canvasView';

/** How this person likes the canvas to look. Kept on the PC, never in a project. */
export function storedCanvasView(storage?: Pick<Storage, 'getItem'>): CanvasViewPreferences {
	try {
		const value = JSON.parse((storage ?? globalThis.localStorage)?.getItem(key) ?? 'null') as Partial<Record<keyof CanvasViewPreferences, unknown>> | null;
		const flag = (name: 'snap' | 'guides' | 'minimap' | 'dimensions' | 'comments' | 'docIcons' | 'counters') => typeof value?.[name] === 'boolean' ? value[name] as boolean : defaultCanvasView[name];
		const grid = value?.grid;
		return {
			grid: grid === 'dots' || grid === 'lines' || grid === 'none' ? grid : defaultCanvasView.grid,
			snap: flag('snap'), guides: flag('guides'), minimap: flag('minimap'), dimensions: flag('dimensions'), comments: flag('comments'), docIcons: flag('docIcons'), counters: flag('counters'),
		};
	} catch { return defaultCanvasView; }
}

export function rememberCanvasView(view: CanvasViewPreferences, storage?: Pick<Storage, 'setItem'>): void {
	try { (storage ?? globalThis.localStorage)?.setItem(key, JSON.stringify(view)); } catch { /* The choice still applies until the canvas closes. */ }
}

/** World distance between the finest grid marks at zoom 1; matches Snap to grid. */
export const gridStep = 20;
/** The finest marks on screen are never closer than this. */
const closest = 14;

export interface GridLevels {
	/** World distance between fine and between main marks. */
	readonly minor: number;
	readonly major: number;
	/** How far the fine marks have faded in, 0 to 1. At 1 they take over as the main marks. */
	readonly fade: number;
}

/**
 * Two grid levels that hand over smoothly: while zooming in the fine marks fade in until they are
 * as strong as the main ones, and the next finer level starts from nothing. Nothing ever jumps.
 * `ratio` is how many fine steps make a main one: 4 for lines, 2 for dots, which look empty when far apart.
 */
export function gridLevels(zoom: number, ratio = 4): GridLevels {
	const scale = Math.max(zoom, 0.001);
	const step = Math.ceil(Math.log(closest / (gridStep * scale)) / Math.log(ratio) - 1e-9);
	const minor = gridStep * ratio ** step;
	return { minor, major: minor * ratio, fade: Math.min(1, Math.max(0, Math.log(minor * scale / closest) / Math.log(ratio))) };
}
