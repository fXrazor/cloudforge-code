/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Where the dots of a graph are. Links pull, dots push each other away, and each area and part keeps to itself.
// Everything is in flat arrays, because this runs in each frame: 20,000 dots take about 13 ms, 4,000 about 3 ms.
import type { PageGraph } from '../../../src/documents/pageViews.ts';

interface Place { readonly x: number; readonly y: number }
const TURN = 2.399963; const nowhere: Place = { x: 0, y: 0 };

/** How large a dot is: what much is connected to stands out, and a dot with no link is still easy to hit. */
export const dotSize = (links: number) => Math.min(34, 2.8 + 3 * Math.sqrt(links));

/** Where each area has its middle: the largest one first, the others around it where there is room. Always the same for the same sizes. */
export function areaMiddles(graph: PageGraph): readonly Place[] {
	const counts = (graph.areas ?? []).map(() => 0); for (const { area } of graph.nodes) { if (area !== undefined) { counts[area]++; } }
	// In steps, so that one resource more does not move the others.
	const sizes = counts.map(count => Math.ceil((30 * Math.sqrt(count) + 50) / 60) * 60); const out: Place[] = counts.map(() => nowhere); const placed: { x: number; y: number; size: number }[] = [];
	for (const at of counts.map((_, at) => at).sort((a, b) => sizes[b] - sizes[a] || a - b)) {
		// Against one that is there, where it lies closest to the middle of all of them.
		const size = sizes[at]; const total = placed.reduce((sum, other) => sum + other.size ** 2, 0) || 1; let spot = nowhere; let best = placed.length ? Infinity : 0;
		const middle = { x: placed.reduce((sum, other) => sum + other.x * other.size ** 2, 0) / total, y: placed.reduce((sum, other) => sum + other.y * other.size ** 2, 0) / total };
		for (const beside of placed) {
			for (let turn = 0; turn < 24; turn++) {
				const x = beside.x + Math.cos(turn * Math.PI / 12) * (beside.size + size); const y = beside.y + Math.sin(turn * Math.PI / 12) * (beside.size + size); const away = Math.hypot(x - middle.x, y - middle.y);
				if (away < best - 1 && placed.every(other => Math.hypot(other.x - x, other.y - y) >= other.size + size - 1)) { best = away; spot = { x, y }; }
			}
		}
		placed.push({ ...spot, size }); out[at] = spot;
	}
	return out;
}

/** How the dots push and pull. 1 is how the graph starts; `distance` is the length a link wants to have. */
export interface Forces { readonly distance: number; readonly push: number; readonly pull: number; readonly middle: number }
const REACH = 130; const LENGTH = 85; const usual: Forces = { distance: LENGTH, push: 1, pull: 1, middle: 1 };

/** The places of one graph, and how they move. */
export class GraphLayout {
	readonly graph: PageGraph; readonly x: Float32Array; readonly y: Float32Array; /** Goes up with each move, for what is worked out from the places. */ version = 0; /** How many dots were not there before. */ readonly fresh: number;
	/** The dot that somebody holds. */ held = -1;
	readonly size: Float32Array; readonly from: Int32Array; readonly to: Int32Array;
	private readonly vx: Float32Array; private readonly vy: Float32Array; private readonly next: Int32Array; private cells = new Int32Array(0);
	private readonly area: Int32Array; private readonly part: Int32Array; private readonly homes: readonly Place[]; private readonly parts: { readonly x: Float64Array; readonly y: Float64Array; readonly count: Int32Array };
	private readonly index: ReadonlyMap<string, number>;

	/** What was there keeps its place, so the picture does not jump. The rest starts beside what it is linked to, or in a spiral, always the same. */
	constructor(graph: PageGraph, before?: GraphLayout, around?: string) {
		this.graph = graph; const { nodes, edges } = graph; const count = nodes.length;
		this.x = new Float32Array(count); this.y = new Float32Array(count); this.vx = new Float32Array(count); this.vy = new Float32Array(count); this.next = new Int32Array(count);
		this.size = Float32Array.from(nodes, node => dotSize(node.links)); this.area = Int32Array.from(nodes, node => node.area ?? -1); this.part = Int32Array.from(nodes, node => node.part ?? -1);
		this.from = Int32Array.from(edges, edge => edge[0]); this.to = Int32Array.from(edges, edge => edge[1]); this.homes = areaMiddles(graph); this.index = new Map(nodes.map((node, at) => [node.id, at]));
		const parts = this.part.reduce((most, part) => Math.max(most, part + 1), 0); this.parts = { x: new Float64Array(parts), y: new Float64Array(parts), count: new Int32Array(parts) };
		const beside = new Int32Array(count).fill(-1); if (before) { edges.forEach(([a, b]) => { if (before.placeOf(nodes[b].id) >= 0) { beside[a] = b; } if (before.placeOf(nodes[a].id) >= 0) { beside[b] = a; } }); }
		// The parts of an area lie around its middle from the start, each with its own dots together.
		const inArea = this.homes.map(() => 0); const partSizes = this.parts.count.slice(); for (const part of this.part) { if (part >= 0) { partSizes[part]++; } }
		const partHome = new Map<number, Place>(); const partUsed = partSizes.slice().fill(0); let fresh = 0;
		nodes.forEach((node, at) => {
			const known = before?.placeOf(node.id) ?? -1; if (before && known >= 0) { this.x[at] = before.x[known]; this.y[at] = before.y[known]; return; }
			fresh++; const area = this.area[at]; const part = this.part[at]; const home = area < 0 ? nowhere : this.homes[area]; if (node.id === around) { this.x[at] = home.x; this.y[at] = home.y; return; }
			const friend = beside[at] < 0 ? -1 : before!.placeOf(nodes[beside[at]].id); if (friend >= 0) { this.x[at] = before!.x[friend] + Math.cos(at * TURN) * 40; this.y[at] = before!.y[friend] + Math.sin(at * TURN) * 40; return; }
			const place = area < 0 ? at : inArea[area]++; let middle = home; let far = 28 * Math.sqrt(place + 1); let turn = place * TURN;
			if (part >= 0) {
				let own = partHome.get(part); if (!own) { own = { x: home.x + Math.cos(turn) * far, y: home.y + Math.sin(turn) * far }; partHome.set(part, own); }
				const used = partUsed[part]++; middle = own; far = 22 * Math.sqrt(used); turn = used * TURN;
			}
			this.x[at] = middle.x + Math.cos(turn) * far; this.y[at] = middle.y + Math.sin(turn) * far;
		});
		this.fresh = fresh;
	}

	/** The place of a dot in the arrays, or -1. */
	placeOf(id: string): number { return this.index.get(id) ?? -1; }

	/** One step. `heat` goes down to 0 while the graph comes to rest. */
	step(heat: number, forces: Forces = usual): void {
		const { x, y, vx, vy, next, area, part, homes, size, from, to } = this; const count = x.length; if (!count) { return; } const { nodes } = this.graph;
		const cell = REACH * Math.max(.6, forces.distance / LENGTH, Math.sqrt(forces.push)); const strength = 9 * heat * forces.push; const middle = .008 * heat * forces.middle; const pulling = .09 * heat * forces.pull;
		let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity; for (let at = 0; at < count; at++) { left = Math.min(left, x[at]); right = Math.max(right, x[at]); top = Math.min(top, y[at]); bottom = Math.max(bottom, y[at]); }
		// Dots only push those close by, so each looks in its own cell of a grid and the ones around it. Dots far away from all others make larger cells, never a larger grid.
		const side = Math.max(cell, Math.sqrt((right - left) * (bottom - top) / (count * 4 + 4096)), (right - left) / 4096, (bottom - top) / 4096); const wide = Math.floor((right - left) / side) + 3; const high = Math.floor((bottom - top) / side) + 3;
		if (this.cells.length < wide * high) { this.cells = new Int32Array(wide * high); } const { cells } = this; cells.fill(-1, 0, wide * high); const cellOf = (at: number) => (Math.floor((y[at] - top) / side) + 1) * wide + Math.floor((x[at] - left) / side) + 1;
		for (let at = count - 1; at >= 0; at--) { const place = cellOf(at); next[at] = cells[place]; cells[place] = at; }
		const beside = [1, wide - 1, wide, wide + 1]; const reach = cell * cell;
		for (let at = 0; at < count; at++) {
			const place = cellOf(at); const ownX = x[at]; const ownY = y[at]; const ownPart = part[at]; let moveX = 0; let moveY = 0;
			for (let side = -1; side < 4; side++) {
				for (let other = side < 0 ? next[at] : cells[place + beside[side]]; other >= 0; other = next[other]) {
					let dx = x[other] - ownX; let dy = y[other] - ownY; const square = dx * dx + dy * dy; if (square >= reach) { continue; }
					let away = Math.sqrt(square); if (away < 1) { dx = Math.cos(at + other); dy = Math.sin(at + other); away = 1; }
					// Parts keep a gap between them, so that each can be seen.
					const push = (cell - away) / cell * strength / away * (part[other] === ownPart ? 1 : 1.9); dx *= push; dy *= push; moveX -= dx; moveY -= dy; vx[other] += dx; vy[other] += dy;
				}
			}
			// What belongs to several areas is held by its links alone.
			if (area[at] >= 0 || !homes.length) { const home = area[at] < 0 ? nowhere : homes[area[at]]; moveX -= (ownX - home.x) * middle; moveY -= (ownY - home.y) * middle; }
			vx[at] += moveX; vy[at] += moveY;
		}
		const { parts } = this; if (parts.count.length) {
			parts.x.fill(0); parts.y.fill(0); parts.count.fill(0); for (let at = 0; at < count; at++) { const own = part[at]; if (own >= 0) { parts.x[own] += x[at]; parts.y[own] += y[at]; parts.count[own]++; } }
			const gather = .05 * heat * forces.pull; for (let at = 0; at < count; at++) { const own = part[at]; if (own >= 0) { vx[at] -= (x[at] - parts.x[own] / parts.count[own]) * gather; vy[at] -= (y[at] - parts.y[own] / parts.count[own]) * gather; } }
		}
		for (let edge = 0; edge < from.length; edge++) {
			const a = from[edge]; const b = to[edge]; const dx = x[b] - x[a]; const dy = y[b] - y[a]; const away = Math.sqrt(dx * dx + dy * dy) || 1; const length = forces.distance + Math.max(0, size[a] + size[b] - 16);
			// The one with fewer links moves more. What ties two parts together, or all of them, does not draw them into one ball.
			const pull = (away - length) / away * pulling * (part[a] === part[b] ? 2 : .3); const share = nodes[a].links / (nodes[a].links + nodes[b].links || 1); vx[a] += dx * pull * (1 - share); vy[a] += dy * pull * (1 - share); vx[b] -= dx * pull * share; vy[b] -= dy * pull * share;
		}
		for (let at = 0; at < count; at++) {
			if (at === this.held) { vx[at] = vy[at] = 0; continue; }
			const speed = Math.sqrt(vx[at] * vx[at] + vy[at] * vy[at]); const most = speed > 24 ? 24 / speed : 1; x[at] += vx[at] * most; y[at] += vy[at] * most; vx[at] *= .72; vy[at] *= .72;
		}
		this.version++;
	}
}
