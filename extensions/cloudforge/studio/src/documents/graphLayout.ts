/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Where the dots of a graph are. Links pull, dots push each other away, and each area and part keeps to itself.
// Everything is in flat arrays, because this runs in each frame: 20,000 dots take about 13 ms, 4,000 about 3 ms.
// In depth it is the same with one direction more. On the flat graph that direction is always 0.
import type { PageGraph } from '../../../src/documents/pageViews.ts';

interface Place { readonly x: number; readonly y: number; readonly z: number }
const TURN = 2.399963; const nowhere: Place = { x: 0, y: 0, z: 0 };
/** Directions that are spread evenly, one after the other: around a circle, or in depth over a ball. */
const towards = (at: number, deep: boolean): Place => { if (!deep) { return { x: Math.cos(at * TURN), y: Math.sin(at * TURN), z: 0 }; } const z = 1 - 2 * ((at + .5) * .7548777 % 1); const flat = Math.sqrt(1 - z * z); return { x: Math.cos(at * TURN) * flat, y: Math.sin(at * TURN) * flat, z }; };
/** How far out the next one lies, so that all have the same room. */
const outwards = (at: number, deep: boolean) => deep ? Math.cbrt(at) * 1.35 : Math.sqrt(at);

/** How large a dot is: what much is connected to stands out, and a dot with no link is still easy to hit. */
export const dotSize = (links: number) => Math.min(34, 2.8 + 3 * Math.sqrt(links));

/** Where each area has its middle: the largest one first, the others around it where there is room. Always the same for the same sizes. */
export function areaMiddles(graph: PageGraph, deep = false): readonly Place[] {
	const counts = (graph.areas ?? []).map(() => 0); for (const { area } of graph.nodes) { if (area !== undefined) { counts[area]++; } }
	// In steps, so that one resource more does not move the others.
	const sizes = counts.map(count => Math.ceil(((deep ? 52 * Math.cbrt(count) : 30 * Math.sqrt(count)) + 50) * roomFor(deep) / 60) * 60); const out: Place[] = counts.map(() => nowhere); const placed: { x: number; y: number; z: number; size: number }[] = [];
	const ways = deep ? Array.from({ length: 90 }, (_, at) => towards(at, true)) : Array.from({ length: 24 }, (_, turn) => ({ x: Math.cos(turn * Math.PI / 12), y: Math.sin(turn * Math.PI / 12), z: 0 }));
	for (const at of counts.map((_, at) => at).sort((a, b) => sizes[b] - sizes[a] || a - b)) {
		// Against one that is there, where it lies closest to the middle of all of them.
		const size = sizes[at]; const total = placed.reduce((sum, other) => sum + other.size ** 2, 0) || 1; let spot = nowhere; let best = placed.length ? Infinity : 0;
		const middle = (key: 'x' | 'y' | 'z') => placed.reduce((sum, other) => sum + other[key] * other.size ** 2, 0) / total; const [midX, midY, midZ] = [middle('x'), middle('y'), middle('z')];
		for (const beside of placed) {
			for (const way of ways) {
				const x = beside.x + way.x * (beside.size + size); const y = beside.y + way.y * (beside.size + size); const z = beside.z + way.z * (beside.size + size); const away = Math.hypot(x - midX, y - midY, z - midZ);
				if (away < best - 1 && placed.every(other => Math.hypot(other.x - x, other.y - y, other.z - z) >= other.size + size - 1)) { best = away; spot = { x, y, z }; }
			}
		}
		placed.push({ ...spot, size }); out[at] = spot;
	}
	return out;
}

/** How the dots push and pull. 1 is how the graph starts; `distance` is the length a link wants to have. */
export interface Forces { readonly distance: number; readonly push: number; readonly pull: number; readonly middle: number }
const REACH = 130; const LENGTH = 85; /** How much wider everything stands apart than its size asks for, so that nothing clumps together: in depth one also looks through it from the side. */ const roomFor = (deep: boolean) => deep ? 2.1 : 1.45; const usual: Forces = { distance: LENGTH, push: 1, pull: 1, middle: 1 };

/** The least value, and how far it is to the largest one. */
function extent(values: Float32Array): [number, number] { let least = Infinity; let largest = -Infinity; for (let at = 0; at < values.length; at++) { const value = values[at]; if (value < least) { least = value; } if (value > largest) { largest = value; } } return [least, largest - least]; }

/** The places of one graph, and how they move. */
export class GraphLayout {
	readonly graph: PageGraph; readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array; readonly deep: boolean; /** Goes up with each move, for what is worked out from the places. */ version = 0; /** How many dots were not there before. */ readonly fresh: number;
	/** The dot that somebody holds. */ held = -1;
	readonly size: Float32Array; readonly from: Int32Array; readonly to: Int32Array;
	private readonly vx: Float32Array; private readonly vy: Float32Array; private readonly vz: Float32Array; private readonly next: Int32Array; private cells = new Int32Array(0);
	private readonly area: Int32Array; private readonly part: Int32Array; private readonly homes: readonly Place[]; private readonly parts: { readonly x: Float64Array; readonly y: Float64Array; readonly z: Float64Array; readonly count: Int32Array };
	private readonly index: ReadonlyMap<string, number>;

	/** What was there keeps its place, so the picture does not jump. The rest starts beside what it is linked to, or in a spiral, always the same. */
	constructor(graph: PageGraph, before?: GraphLayout, around?: string, deep = false) {
		this.graph = graph; this.deep = deep; const { nodes, edges } = graph; const count = nodes.length;
		this.x = new Float32Array(count); this.y = new Float32Array(count); this.z = new Float32Array(count); this.vz = new Float32Array(count); this.vx = new Float32Array(count); this.vy = new Float32Array(count); this.next = new Int32Array(count);
		this.size = Float32Array.from(nodes, node => dotSize(node.weight ?? node.links)); this.area = Int32Array.from(nodes, node => node.area ?? -1); this.part = Int32Array.from(nodes, node => node.part ?? -1);
		this.from = Int32Array.from(edges, edge => edge[0]); this.to = Int32Array.from(edges, edge => edge[1]); this.homes = areaMiddles(graph, deep); this.index = new Map(nodes.map((node, at) => [node.id, at]));
		const parts = this.part.reduce((most, part) => Math.max(most, part + 1), 0); this.parts = { x: new Float64Array(parts), y: new Float64Array(parts), z: new Float64Array(parts), count: new Int32Array(parts) };
		const beside = new Int32Array(count).fill(-1); if (before) { edges.forEach(([a, b]) => { if (before.placeOf(nodes[b].id) >= 0) { beside[a] = b; } if (before.placeOf(nodes[a].id) >= 0) { beside[b] = a; } }); }
		// The parts of an area lie around its middle from the start, each with its own dots together.
		const inArea = this.homes.map(() => 0); const partSizes = this.parts.count.slice(); for (const part of this.part) { if (part >= 0) { partSizes[part]++; } }
		const partHome = new Map<number, Place>(); const partUsed = partSizes.slice().fill(0); let fresh = 0; const room = roomFor(deep);
		nodes.forEach((node, at) => {
			const known = before?.placeOf(node.id) ?? -1; if (before && known >= 0) { this.x[at] = before.x[known]; this.y[at] = before.y[known]; this.z[at] = before.z[known]; return; }
			const put = (from: Place, way: Place, far: number) => { this.x[at] = from.x + way.x * far; this.y[at] = from.y + way.y * far; this.z[at] = from.z + way.z * far; }; const way = towards(at, deep);
			fresh++; const area = this.area[at]; const part = this.part[at]; const home = area < 0 ? nowhere : this.homes[area]; if (node.id === around) { put(home, way, 0); return; }
			const friend = beside[at] < 0 ? -1 : before!.placeOf(nodes[beside[at]].id); if (friend >= 0) { put({ x: before!.x[friend], y: before!.y[friend], z: before!.z[friend] }, way, 40 * room); return; }
			const place = area < 0 ? at : inArea[area]++; const far = 28 * room * outwards(place + 1, deep); if (part < 0) { put(home, towards(place, deep), far); return; }
			let own = partHome.get(part); if (!own) { const out = towards(place, deep); own = { x: home.x + out.x * far, y: home.y + out.y * far, z: home.z + out.z * far }; partHome.set(part, own); }
			const used = partUsed[part]++; put(own, towards(used, deep), 22 * room * outwards(used, deep));
		});
		this.fresh = fresh;
	}

	/** The place of a dot in the arrays, or -1. */
	placeOf(id: string): number { return this.index.get(id) ?? -1; }

	/** One step. `heat` goes down to 0 while the graph comes to rest. */
	step(heat: number, forces: Forces = usual): void {
		const { x, y, z, vx, vy, vz, next, area, part, homes, size, from, to, deep } = this; const count = x.length; if (!count) { return; } const { nodes } = this.graph;
		const room = roomFor(deep); const cell = REACH * room * Math.max(.6, forces.distance / LENGTH, Math.sqrt(forces.push)); const strength = 9 * room * heat * forces.push; const middle = .008 * heat * forces.middle; const pulling = .09 * heat * forces.pull;
		const [left, long] = extent(x); const [top, tall] = extent(y); const [front, thick] = extent(z); const most = count * 4 + 4096;
		// Dots only push those close by, so each looks in its own cell of a grid and the ones around it. Dots far away from all others make larger cells, never a larger grid.
		const side = Math.max(cell, Math.sqrt(Math.max(long * tall, long * thick, tall * thick) / most), Math.cbrt(long * tall * thick / most), Math.max(long, tall, thick) / 4096);
		const wide = Math.floor(long / side) + 3; const plane = wide * (Math.floor(tall / side) + 3); const all = plane * (deep ? Math.floor(thick / side) + 3 : 1);
		if (this.cells.length < all) { this.cells = new Int32Array(all); } const { cells } = this; cells.fill(-1, 0, all); const cellOf = (at: number) => (deep ? (Math.floor((z[at] - front) / side) + 1) * plane : 0) + (Math.floor((y[at] - top) / side) + 1) * wide + Math.floor((x[at] - left) / side) + 1;
		for (let at = count - 1; at >= 0; at--) { const place = cellOf(at); next[at] = cells[place]; cells[place] = at; }
		// Each pair of cells once.
		const beside = [1, wide - 1, wide, wide + 1]; if (deep) { for (const row of [-wide, 0, wide]) { beside.push(plane + row - 1, plane + row, plane + row + 1); } } const reach = cell * cell;
		for (let at = 0; at < count; at++) {
			const place = cellOf(at); const ownX = x[at]; const ownY = y[at]; const ownZ = z[at]; const ownPart = part[at]; let moveX = 0; let moveY = 0; let moveZ = 0;
			for (let side = -1; side < beside.length; side++) {
				for (let other = side < 0 ? next[at] : cells[place + beside[side]]; other >= 0; other = next[other]) {
					let dx = x[other] - ownX; let dy = y[other] - ownY; let dz = z[other] - ownZ; const square = dx * dx + dy * dy + dz * dz; if (square >= reach) { continue; }
					let away = Math.sqrt(square); if (away < 1) { dx = Math.cos(at + other); dy = Math.sin(at + other); dz = deep ? Math.cos(at * 7 + other) : 0; away = 1; }
					// Parts keep a gap between them, so that each can be seen.
					const push = (cell - away) / cell * strength / away * (part[other] === ownPart ? 1 : 1.9); dx *= push; dy *= push; dz *= push; moveX -= dx; moveY -= dy; moveZ -= dz; vx[other] += dx; vy[other] += dy; vz[other] += dz;
				}
			}
			// What belongs to several areas is held by its links alone.
			if (area[at] >= 0 || !homes.length) { const home = area[at] < 0 ? nowhere : homes[area[at]]; moveX -= (ownX - home.x) * middle; moveY -= (ownY - home.y) * middle; moveZ -= (ownZ - home.z) * middle; }
			vx[at] += moveX; vy[at] += moveY; vz[at] += moveZ;
		}
		const { parts } = this; if (parts.count.length) {
			parts.x.fill(0); parts.y.fill(0); parts.z.fill(0); parts.count.fill(0); for (let at = 0; at < count; at++) { const own = part[at]; if (own >= 0) { parts.x[own] += x[at]; parts.y[own] += y[at]; parts.z[own] += z[at]; parts.count[own]++; } }
			const gather = .05 * heat * forces.pull; for (let at = 0; at < count; at++) { const own = part[at]; if (own >= 0) { const held = parts.count[own]; vx[at] -= (x[at] - parts.x[own] / held) * gather; vy[at] -= (y[at] - parts.y[own] / held) * gather; vz[at] -= (z[at] - parts.z[own] / held) * gather; } }
		}
		for (let edge = 0; edge < from.length; edge++) {
			const a = from[edge]; const b = to[edge]; const dx = x[b] - x[a]; const dy = y[b] - y[a]; const dz = z[b] - z[a]; const away = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; const most = Math.max(nodes[a].links, nodes[b].links);
			// What much is connected to needs a wider circle, and not all of it at the same distance.
			const length = (forces.distance * (.85 + (edge * .61803 % 1) * .4) + 5.5 * Math.sqrt(Math.min(most, 120))) * room + Math.max(0, size[a] + size[b] - 16);
			// The one with fewer links moves more. What ties two parts together, or all of them, does not draw them into one ball.
			const pull = (away - length) / away * pulling * (part[a] === part[b] ? 2 : .3); const share = nodes[a].links / (nodes[a].links + nodes[b].links || 1); const forA = pull * (1 - share); const forB = pull * share;
			vx[a] += dx * forA; vy[a] += dy * forA; vz[a] += dz * forA; vx[b] -= dx * forB; vy[b] -= dy * forB; vz[b] -= dz * forB;
		}
		for (let at = 0; at < count; at++) {
			if (at === this.held) { vx[at] = vy[at] = vz[at] = 0; continue; }
			const speed = Math.sqrt(vx[at] * vx[at] + vy[at] * vy[at] + vz[at] * vz[at]); const slow = speed > 24 * room ? 24 * room / speed : 1; x[at] += vx[at] * slow; y[at] += vy[at] * slow; z[at] += vz[at] * slow; vx[at] *= .72; vy[at] *= .72; vz[at] *= .72;
		}
		this.version++;
	}
}
