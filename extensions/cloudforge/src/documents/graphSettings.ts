/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// How the graph of pages looks: what is in it, its colours, and how its dots push and pull. One set belongs to the
// pane that follows the open page, and one to the graph of the whole project.

export const graphKinds = ['page', 'all'] as const;
export type GraphKind = typeof graphKinds[number];
export const graphColours = ['type', 'folder', 'tag', 'status'] as const;
export type GraphColours = typeof graphColours[number];
export interface GraphSettings {
	/** The pane shows the whole project in place of the pages around the open one. */ readonly whole: boolean;
	/** How many links away from the open page. */ readonly depth: number; readonly incoming: boolean; readonly outgoing: boolean; /** Links between the pages around the open one. */ readonly between: boolean;
	readonly search: string; readonly resources: boolean; readonly tags: boolean; readonly missing: boolean; /** Pages without any link. */ readonly alone: boolean;
	readonly colours: GraphColours; readonly arrows: boolean; /** 0 is no names, 1 the main ones, 3 all there is room for. */ readonly names: number; readonly dots: number; readonly lines: number;
	/** Seen in depth, so that it can be turned around. */ readonly deep: boolean; /** Turns slowly by itself. */ readonly turning: boolean; /** Small lights run along the links. */ readonly flow: boolean; /** How large the names are. */ readonly text: number;
	readonly distance: number; readonly push: number; readonly pull: number; readonly middle: number;
}
/** From, to and step of everything that is set with a slider. */
export const graphRanges = { depth: [1, 5, 1], names: [0, 3, .1], text: [.8, 1.8, .1], dots: [.5, 2.5, .1], lines: [.5, 4, .25], distance: [40, 240, 5], push: [0, 3, .1], pull: [.2, 2.5, .1], middle: [0, 3, .1] } as const satisfies Partial<Record<keyof GraphSettings, readonly [number, number, number]>>;

const both = { whole: false, depth: 2, incoming: true, outgoing: true, between: true, search: '', resources: true, tags: false, missing: true, alone: true, colours: 'type', arrows: false, names: 1, text: 1, deep: false, turning: false, flow: true, dots: 1, lines: 1, distance: 85, push: 1, pull: 1, middle: 1 } as const satisfies GraphSettings;
export const graphDefaults: Readonly<Record<GraphKind, GraphSettings>> = { page: both, all: both };

/** Settings from a page or from an earlier version: what is not understood falls back to how the graph starts. */
export function graphSettings(raw: unknown, kind: GraphKind): GraphSettings {
	const start = graphDefaults[kind]; const held = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
	return Object.fromEntries(Object.entries(start).map(([key, first]) => {
		const value = held[key]; const range = (graphRanges as Record<string, readonly [number, number, number] | undefined>)[key];
		if (range) { return [key, typeof value === 'number' && Number.isFinite(value) ? Math.min(range[1], Math.max(range[0], key === 'depth' ? Math.round(value) : value)) : first]; }
		if (key === 'colours') { return [key, graphColours.includes(value as GraphColours) ? value : first]; }
		return [key, typeof value === typeof first ? typeof value === 'string' ? value.slice(0, 300) : value : first];
	})) as unknown as GraphSettings;
}
