/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Draws a graph on a canvas. Dots and lines of one colour go in one path, what is outside the window is left out, and
// names come by zoom level: first the areas, then their parts, then the dots, the busiest first.
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import type { GraphLayout } from './graphLayout.ts';

/** How a dot looks, and what its colour stands for. */
export interface Look { readonly label: string; readonly colour: string; readonly square?: boolean; /** A ring and not a disc, so that it does not depend on the colour alone. */ readonly ring?: boolean }
export interface Camera { x: number; y: number; zoom: number }
export interface Paint { readonly text: string; readonly back: string; /** The chosen item, its links and a way between two items. */ readonly chosen: string }
export interface Scene {
	readonly graph: PageGraph; readonly layout: GraphLayout; readonly looks: readonly Look[]; readonly near: readonly ReadonlySet<number>[];
	/** The dot the pointer is on, or -1. */ readonly over: number; /** The chosen dot, or -1. */ readonly chosen: number; /** The dots from one item to another. */ readonly way?: readonly number[]; /** Only what has this label stands out. */ readonly only?: string;
	readonly arrows: boolean; readonly names: number; readonly dots: number; readonly lines: number; readonly dark: boolean;
}

/** Dots shrink more slowly than the picture, so that what matters is still seen from far away, and never become huge. */
export const scaleOf = (zoom: number) => Math.min(1.35, zoom ** .65);

const LINES_IN_ONE = 400; const NAMES = 260; const FAINT = .13;

const channels = (colour: string) => [1, 3, 5].map(at => Number.parseInt(colour.slice(at, at + 2), 16));
const tones = new Map<string, string>();
/** Colours are made for a light and a dark page. On a dark one they are a little lighter, so that they glow and do not sink away. */
export function tone(colour: string, dark: boolean): string {
	if (!dark || !/^#[0-9a-f]{6}$/i.test(colour)) { return colour; }
	const known = tones.get(colour); if (known) { return known; } const out = '#' + channels(colour).map(value => Math.round(value + (255 - value) * .2).toString(16).padStart(2, '0')).join(''); tones.set(colour, out); return out;
}

/** The dots that stand out, or nothing when all of them do. */
export function litDots(scene: Pick<Scene, 'graph' | 'looks' | 'near' | 'over' | 'way' | 'only'>): ReadonlySet<number> | undefined {
	if (scene.over >= 0) { return new Set([scene.over, ...scene.near[scene.over]]); }
	if (scene.way?.length) { return new Set(scene.way); }
	return scene.only === undefined ? undefined : new Set(scene.looks.flatMap((look, at) => look.label === scene.only ? [at] : []));
}

interface Round { x: number; y: number; size: number; top: number; bottom: number; count: number }
/** Around what an area or a part lies. One dot that is far away does not stretch it. */
function rounds(layout: GraphLayout, count: number, of: (at: number) => number | undefined): Round[] {
	const out = Array.from({ length: count }, (): Round => ({ x: 0, y: 0, size: 0, top: Infinity, bottom: -Infinity, count: 0 })); const { x, y } = layout; const spread = new Float64Array(count);
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { const round = out[own]; round.x += x[at]; round.y += y[at]; round.count++; } }
	for (const round of out) { round.x /= round.count || 1; round.y /= round.count || 1; }
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { spread[own] += (x[at] - out[own].x) ** 2 + (y[at] - out[own].y) ** 2; } }
	out.forEach((round, own) => { round.size = Math.sqrt(spread[own] / (round.count || 1)) * 1.5 + 26; });
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { const round = out[own]; if (Math.hypot(x[at] - round.x, y[at] - round.y) <= round.size) { round.top = Math.min(round.top, y[at] - layout.size[at]); round.bottom = Math.max(round.bottom, y[at] + layout.size[at]); } } }
	return out;
}

/** Draws one graph again and again, and keeps what does not change between two frames. */
export class GraphPainter {
	private readonly widths = new Map<string, number>(); private kept: { layout: GraphLayout; version: number; areas: Round[]; parts: Round[] } | undefined;
	private byColour: { looks: readonly Look[]; dark: boolean; dots: Map<string, number[]>; lines: Map<string, number[]> } | undefined;

	/** Dots and lines by the colour they are drawn in. A line has the colour of its busier end. */
	private sorted({ graph, looks, dark }: Scene) {
		if (this.byColour?.looks === looks && this.byColour.dark === dark) { return this.byColour; }
		const dots = new Map<string, number[]>(); const lines = new Map<string, number[]>(); const put = (map: Map<string, number[]>, key: string, at: number) => { const held = map.get(key); if (held) { held.push(at); } else { map.set(key, [at]); } };
		looks.forEach((look, at) => put(dots, (look.ring ? 'ring' : look.square ? 'square' : 'disc') + tone(look.colour, dark), at)); graph.edges.forEach(([a, b], at) => put(lines, tone(looks[graph.nodes[a].links > graph.nodes[b].links ? a : b].colour, dark), at));
		return this.byColour = { looks, dark, dots, lines };
	}
	private places({ graph, layout }: Scene) {
		if (this.kept?.layout === layout && this.kept.version === layout.version) { return this.kept; }
		const parts = graph.parts?.length ?? 0; return this.kept = { layout, version: layout.version, areas: rounds(layout, graph.areas?.length ?? 0, at => graph.nodes[at].area), parts: rounds(layout, parts, at => graph.nodes[at].part) };
	}
	private width(context: CanvasRenderingContext2D, name: string, weight: number, size: number): number {
		const key = weight + name; let width = this.widths.get(key); if (width === undefined) { context.font = `${weight} 100px Inter, system-ui, sans-serif`; width = context.measureText(name).width / 100; if (this.widths.size > 20_000) { this.widths.clear(); } this.widths.set(key, width); } return width * size;
	}

	/** Everything is worked out in pixels of the window, so lines and names keep their size at every zoom. */
	paint(context: CanvasRenderingContext2D, scene: Scene, camera: Camera, wide: number, high: number, ratio: number, paint: Paint): void {
		const { graph, layout, looks, over, chosen, way, dark } = scene; const { x, y, size, from, to } = layout; const { zoom } = camera; const count = x.length; const lit = litDots(scene);
		context.setTransform(ratio, 0, 0, ratio, 0, 0); context.globalAlpha = 1; context.clearRect(0, 0, wide, high); if (!count) { return; }
		const offX = wide / 2 - camera.x * zoom; const offY = high / 2 - camera.y * zoom; const sx = (at: number) => x[at] * zoom + offX; const sy = (at: number) => y[at] * zoom + offY; const big = (at: number) => Math.max(1, size[at] * scene.dots * scaleOf(zoom));
		const { areas, parts } = this.places(scene); const { dots, lines } = this.sorted(scene); const several = areas.filter(area => area.count).length > 1;

		if (several) { for (const area of areas) { if (area.count) { context.beginPath(); context.arc(area.x * zoom + offX, area.y * zoom + offY, area.size * 1.04 * zoom, 0, Math.PI * 2); context.fillStyle = paint.text; context.globalAlpha = dark ? .035 : .025; context.fill(); } } }

		// ----- lines: many are thinner, so that a thick knot stays a cloud and not a block
		const marked = new Set<number>(); const onWay = new Set(way?.slice(1).flatMap((at, step) => [`${way[step]},${at}`, `${at},${way[step]}`]));
		const isMarked = (edge: number) => over >= 0 ? from[edge] === over || to[edge] === over : way?.length ? onWay.has(`${from[edge]},${to[edge]}`) : chosen >= 0 && (from[edge] === chosen || to[edge] === chosen);
		if (over >= 0 || chosen >= 0 || way?.length) { for (let edge = 0; edge < from.length; edge++) { if (isMarked(edge)) { marked.add(edge); } } }
		const crowd = Math.min(1, Math.max(.45, (1500 / (from.length + 1)) ** .25)); const alpha = (dark ? .62 : .6) * crowd; context.lineWidth = Math.min(1.4, Math.max(.45, .95 * Math.sqrt(zoom))) * scene.lines; context.globalAlpha = lit ? alpha * .3 : chosen >= 0 ? alpha * .7 : alpha;
		const line = (edge: number) => {
			const a = from[edge]; const b = to[edge]; const ax = sx(a); const ay = sy(a); const bx = sx(b); const by = sy(b); if (ax < 0 && bx < 0 || ay < 0 && by < 0 || ax > wide && bx > wide || ay > high && by > high) { return false; }
			context.moveTo(ax, ay); context.lineTo(bx, by); return true;
		};
		const arrow = (edge: number, long: number) => {
			const tip = (a: number, b: number) => { const edge = big(b) + (b === chosen && over < 0 ? 7.5 : 1.5); const turn = Math.atan2(sy(b) - sy(a), sx(b) - sx(a)); const tipX = sx(b) - Math.cos(turn) * edge; const tipY = sy(b) - Math.sin(turn) * edge; context.moveTo(tipX, tipY); context.lineTo(tipX - Math.cos(turn - .42) * long, tipY - Math.sin(turn - .42) * long); context.lineTo(tipX - Math.cos(turn + .42) * long, tipY - Math.sin(turn + .42) * long); context.closePath(); };
			tip(from[edge], to[edge]); if (graph.edges[edge][2]) { tip(to[edge], from[edge]); }
		};
		for (const [colour, own] of lines) { context.strokeStyle = colour; for (let at = 0; at < own.length;) { context.beginPath(); let drawn = 0; for (; at < own.length && drawn < LINES_IN_ONE; at++) { if (!marked.has(own[at]) && line(own[at])) { drawn++; } } context.stroke(); } }
		// Far away an arrow is only a smudge.
		if (scene.arrows && zoom > .55) { for (const [colour, own] of lines) { context.fillStyle = colour; context.beginPath(); for (const edge of own) { const b = to[edge]; if (!marked.has(edge) && sx(b) > -40 && sx(b) < wide + 40 && sy(b) > -40 && sy(b) < high + 40) { arrow(edge, 6); } } context.fill(); } }
		if (marked.size) {
			context.globalAlpha = 1; context.strokeStyle = context.fillStyle = over >= 0 && over !== chosen ? tone(looks[over].colour, dark) : paint.chosen; context.lineWidth = (way?.length && over < 0 ? 3 : marked.size > 60 ? 1.1 : 1.8) * scene.lines; context.beginPath(); for (const edge of marked) { line(edge); } context.stroke();
			if (scene.arrows && marked.size <= 200) { context.beginPath(); for (const edge of marked) { arrow(edge, 8); } context.fill(); }
		}

		// ----- dots
		const tiny = count > 6000 ? 1.6 : .9;
		for (const faint of lit ? [true, false] : [false]) {
			context.globalAlpha = faint ? FAINT : 1;
			for (const [key, own] of dots) {
				const ring = key.startsWith('ring'); const square = key.startsWith('square'); context.beginPath();
				for (const at of own) {
					if (lit && lit.has(at) === faint) { continue; } const cx = sx(at); const cy = sy(at); const radius = big(at); if (cx < -radius || cy < -radius || cx > wide + radius || cy > high + radius) { continue; }
					// Among very many a dot of three pixels is a square to everybody, and much quicker to draw.
					if (radius < tiny) { context.rect(cx - radius, cy - radius, radius * 2, radius * 2); } else if (square) { context.roundRect(cx - radius, cy - radius, radius * 2, radius * 2, Math.min(3, radius / 2)); } else { context.moveTo(cx + radius, cy); context.arc(cx, cy, radius, 0, Math.PI * 2); }
				}
				context.fillStyle = key.slice(key.indexOf('#')); context.fill(); if (!ring) { continue; }
				context.beginPath(); for (const at of own) { if (lit && lit.has(at) === faint) { continue; } const radius = big(at); const cx = sx(at); const cy = sy(at); if (radius >= 3 && cx > -radius && cy > -radius && cx < wide + radius && cy < high + radius) { context.moveTo(cx + radius * .48, cy); context.arc(cx, cy, radius * .48, 0, Math.PI * 2); } } context.globalAlpha = 1; context.fillStyle = paint.back; context.fill(); context.globalAlpha = faint ? FAINT : 1;
			}
		}
		// What is written about but not there is an empty dot.
		context.globalAlpha = 1; graph.nodes.forEach((node, at) => { if (node.kind === 'missing' && !(lit && !lit.has(at))) { context.beginPath(); context.arc(sx(at), sy(at), big(at), 0, Math.PI * 2); context.fillStyle = paint.back; context.fill(); context.setLineDash([3, 3]); context.strokeStyle = tone(looks[at].colour, dark); context.lineWidth = 1.5; context.stroke(); context.setLineDash([]); } });
		const crown = (at: number, colour: string) => { const radius = Math.max(4, big(at)); context.fillStyle = colour; context.beginPath(); context.arc(sx(at), sy(at), radius, 0, Math.PI * 2); context.fill(); context.strokeStyle = colour; context.lineWidth = 2.5; context.beginPath(); context.arc(sx(at), sy(at), radius + 5, 0, Math.PI * 2); context.stroke(); };
		if (way?.length && over < 0) { crown(way[0], paint.chosen); crown(way.at(-1)!, paint.chosen); } else if (chosen >= 0) { context.globalAlpha = lit && !lit.has(chosen) ? .5 : 1; crown(chosen, paint.chosen); context.globalAlpha = 1; }
		if (over >= 0 && over !== chosen) { crown(over, tone(looks[over].colour, dark)); }

		this.names(context, scene, camera, wide, high, paint, { areas, parts, several, lit, sx, sy, big, offX, offY });
	}

	private names(context: CanvasRenderingContext2D, scene: Scene, { zoom }: Camera, wide: number, high: number, paint: Paint, known: { areas: Round[]; parts: Round[]; several: boolean; lit: ReadonlySet<number> | undefined; sx: (at: number) => number; sy: (at: number) => number; big: (at: number) => number; offX: number; offY: number }): void {
		const { graph, over, chosen, way, names } = scene; const { areas, parts, several, lit, sx, sy, big, offX, offY } = known; const taken: [number, number, number, number][] = [];
		context.textAlign = 'center'; context.textBaseline = 'top'; context.lineJoin = 'round';
		/** Takes the first place where nothing is in the way. `must` takes the first one anyway. */
		const write = (name: string, x: number, places: readonly number[], size: number, weight: number, colour: string, alpha: number, must = false) => {
			const half = this.width(context, name, weight, size) / 2 + 3; if (x + half < 0 || x - half > wide) { return false; } const free = (top: number) => top > -size && top < high && !taken.some(other => x - half < other[2] && x + half > other[0] && top < other[3] && top + size * 1.15 > other[1]); const top = places.find(free) ?? (must ? places[0] : undefined); if (top === undefined) { return false; }
			// A thin edge in the colour of the background keeps a name readable on top of a line.
			taken.push([x - half, top, x + half, top + size * 1.15]); context.font = `${weight} ${size}px Inter, system-ui, sans-serif`; context.globalAlpha = alpha; context.strokeStyle = paint.back; context.lineWidth = 3.5; context.strokeText(name, x, top); context.fillStyle = colour; context.fillText(name, x, top); return true;
		};
		const short = (name: string, most: number) => name.length > most ? name.slice(0, most - 1) + '…' : name;
		const dot = (at: number, must: boolean, alpha = 1) => {
			const radius = must ? Math.max(4, big(at)) + 5 : big(at); const { title } = graph.nodes[at];
			// A large dot has its name inside.
			if (big(at) > 15 && this.width(context, title, 650, 11.5) < big(at) * 1.8) { const x = sx(at); const y = sy(at) - 6; taken.push([x - big(at), sy(at) - big(at), x + big(at), sy(at) + big(at)]); context.font = '650 11.5px Inter, system-ui, sans-serif'; context.globalAlpha = 1; context.fillStyle = scene.dark ? '#14151f' : '#fff'; context.fillText(title, x, y); return true; }
			return write(short(title, must ? 60 : 28), sx(at), [sy(at) + radius + 3, sy(at) - radius - 15], must ? 12.5 : 11.5, must ? 650 : 500, paint.text, alpha, must);
		};
		const first = over >= 0 ? [over] : way?.length ? way : chosen >= 0 ? [chosen] : []; for (const at of first) { dot(at, true); }
		if (several) { areas.forEach((area, at) => { if (area.count) { write(short(graph.areas![at], 32), area.x * zoom + offX, [area.top * zoom + offY - 24, area.bottom * zoom + offY + 8], 13.5, 650, paint.text, lit ? .45 : 1); } }); }
		if (names <= 0) { return; }
		const order: { at: number; seen: number }[] = []; const least = Math.min(8.4, 4.4 + graph.nodes.length / 60) / names;
		for (let at = 0; at < graph.nodes.length; at++) {
			if (first.includes(at) || lit && !lit.has(at)) { continue; } const cx = sx(at); const cy = sy(at); if (cx < -40 || cy < -20 || cx > wide + 40 || cy > high + 20) { continue; }
			// The size on the screen decides, so the busiest come first and the others follow when you zoom in.
			const seen = this.isNear(lit, scene) ? 99 : scene.layout.size[at] * Math.min(1.6, zoom * 1.15); if (seen >= least || this.isCentre(scene, at, zoom, parts)) { order.push({ at, seen: this.isCentre(scene, at, zoom, parts) ? 99 : seen }); }
		}
		order.sort((a, b) => scene.graph.nodes[b.at].links - scene.graph.nodes[a.at].links || a.at - b.at); let drawn = 0;
		for (const { at, seen } of order) { if (drawn >= NAMES) { break; } if (dot(at, false, Math.min(1, .6 + Math.max(0, seen - least) * .2))) { drawn++; } }
	}
	/** A part has the name of its busiest dot. It shows as soon as the part has some room on the screen. */
	private isCentre({ graph }: Scene, at: number, zoom: number, parts: readonly Round[]): boolean { const { part, title } = graph.nodes[at]; return part !== undefined && graph.parts![part] === title && parts[part].count > 3 && parts[part].size * zoom > 46; }
	/** Beside a dot that is looked at, every name is worth reading, as long as there are not too many. */
	private isNear(lit: ReadonlySet<number> | undefined, scene: Scene): boolean { return !!lit && scene.only === undefined && lit.size <= 80; }
}
