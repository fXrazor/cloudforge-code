/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { PageGraph } from '../../../src/documents/pageViews.ts';

export interface Spot { x: number; y: number; vx: number; vy: number; held?: boolean }

interface Place { readonly x: number; readonly y: number }
const middles = new WeakMap<PageGraph, readonly Place[]>(); const nowhere: Place = { x: 0, y: 0 };
/** Where each area has its middle: the largest one first, the others around it where there is room. Always the same for the same sizes. */
export function areaMiddles(graph: PageGraph): readonly Place[] {
	const known = middles.get(graph); if (known) { return known; }
	const counts = (graph.areas ?? []).map(() => 0); for (const { area } of graph.nodes) { if (area !== undefined) { counts[area]++; } }
	// In steps, so that one resource more does not move the others.
	const sizes = counts.map(count => Math.ceil((26 * Math.sqrt(count) + 50) / 60) * 60); const out: Place[] = counts.map(() => nowhere); const placed: { x: number; y: number; size: number }[] = [];
	for (const at of counts.map((_, at) => at).sort((a, b) => sizes[b] - sizes[a] || a - b)) {
		// Against one that is there, where it lies closest to the middle of all of them.
		const size = sizes[at]; const total = placed.reduce((sum, other) => sum + other.size ** 2, 0) || 1; const middle = { x: placed.reduce((sum, other) => sum + other.x * other.size ** 2, 0) / total, y: placed.reduce((sum, other) => sum + other.y * other.size ** 2, 0) / total }; let spot = nowhere; let best = placed.length ? Infinity : 0;
		for (const beside of placed) { for (let turn = 0; turn < 24; turn++) { const x = beside.x + Math.cos(turn * Math.PI / 12) * (beside.size + size); const y = beside.y + Math.sin(turn * Math.PI / 12) * (beside.size + size); const away = Math.hypot(x - middle.x, y - middle.y); if (away < best - 1 && placed.every(other => Math.hypot(other.x - x, other.y - y) >= other.size + size - 1)) { best = away; spot = { x, y }; } } }
		placed.push({ ...spot, size }); out[at] = spot;
	}
	middles.set(graph, out); return out;
}

/** A starting place for every node: where it was, or else on a spiral around the middle, always the same. */
export function layoutGraph(graph: PageGraph, before: ReadonlyMap<string, Spot>, around?: string): Map<string, Spot> {
	const linked = new Map<string, string>(); for (const [a, b] of graph.edges) { linked.set(graph.nodes[a].id, graph.nodes[b].id); linked.set(graph.nodes[b].id, graph.nodes[a].id); }
	const homes = areaMiddles(graph); const inside = homes.map(() => 0);
	return new Map(graph.nodes.map((node, at) => { const known = before.get(node.id); if (known) { return [node.id, { ...known, vx: 0, vy: 0 }]; } const beside = before.get(linked.get(node.id) ?? ''); const home = node.area === undefined ? nowhere : homes[node.area]; const index = node.area === undefined ? at : inside[node.area]++; const turn = index * 2.399963; const far = node.id === around ? 0 : beside ? 40 : 26 * Math.sqrt(index + 1); return [node.id, { x: (beside?.x ?? home.x) + Math.cos(turn) * far, y: (beside?.y ?? home.y) + Math.sin(turn) * far, vx: 0, vy: 0 }]; }));
}

/** How the dots push and pull. 1 is how the graph starts; `distance` is the length a link wants to have. */
export interface Forces { readonly distance: number; readonly push: number; readonly pull: number; readonly middle: number }
const REACH = 130; const LENGTH = 85; const usual: Forces = { distance: LENGTH, push: 1, pull: 1, middle: 1 };
/** One step: neighbours push each other away, links pull together, and everything drifts to the middle of its area. */
export function stepGraph(graph: PageGraph, spots: ReadonlyMap<string, Spot>, heat: number, forces: Forces = usual): void {
	const CELL = REACH * Math.max(.6, forces.distance / LENGTH, Math.sqrt(forces.push)); const strength = 9 * heat * forces.push; const middle = .008 * heat * forces.middle; const pulling = .09 * heat * forces.pull;
	const homes = areaMiddles(graph); const all = graph.nodes.map(node => spots.get(node.id)!); const cells = new Map<string, number[]>(); all.forEach((spot, index) => { const key = Math.floor(spot.x / CELL) + ',' + Math.floor(spot.y / CELL); const inside = cells.get(key); if (inside) { inside.push(index); } else { cells.set(key, [index]); } });
	all.forEach((spot, index) => {
		const column = Math.floor(spot.x / CELL); const row = Math.floor(spot.y / CELL);
		for (let dx = -1; dx <= 1; dx++) { for (let dy = -1; dy <= 1; dy++) { for (const other of cells.get((column + dx) + ',' + (row + dy)) ?? []) { if (other <= index) { continue; } const next = all[other]; let x = next.x - spot.x; let y = next.y - spot.y; let away = Math.hypot(x, y); if (away >= CELL) { continue; } if (away < 1) { x = Math.cos(index + other); y = Math.sin(index + other); away = 1; } const push = (CELL - away) / CELL * strength / away; spot.vx -= x * push; spot.vy -= y * push; next.vx += x * push; next.vy += y * push; } } }
		// What belongs to several areas is held by its links alone.
		const { area } = graph.nodes[index]; if (area === undefined && homes.length) { return; } const home = area === undefined ? nowhere : homes[area]; spot.vx -= (spot.x - home.x) * middle; spot.vy -= (spot.y - home.y) * middle;
	});
	for (const [a, b] of graph.edges) { const from = all[a]; const to = all[b]; const x = to.x - from.x; const y = to.y - from.y; const away = Math.hypot(x, y) || 1; const pull = (away - forces.distance) / away * pulling; const share = graph.nodes[a].links / (graph.nodes[a].links + graph.nodes[b].links || 1); from.vx += x * pull * (1 - share) * 2; from.vy += y * pull * (1 - share) * 2; to.vx -= x * pull * share * 2; to.vy -= y * pull * share * 2; }
	for (const spot of all) { if (spot.held) { spot.vx = 0; spot.vy = 0; continue; } const speed = Math.hypot(spot.vx, spot.vy); const most = speed > 24 ? 24 / speed : 1; spot.x += spot.vx * most; spot.y += spot.vy * most; spot.vx *= .72; spot.vy *= .72; }
}
