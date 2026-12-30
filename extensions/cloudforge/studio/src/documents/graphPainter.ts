/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Draws a graph on a canvas, flat or in depth. Dots and lines of one colour go in one path, what is outside the window
// is left out, and names come by zoom level: first the areas, then their parts, then the dots, the busiest first.
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { EYE, NEAR, type View } from './graphCamera.ts';
import { glyphPath, type Glyph } from './graphGlyphs.ts';
import type { GraphLayout } from './graphLayout.ts';

/** How a dot looks, and what its colour stands for. */
export interface Look { readonly label: string; readonly colour: string; /** A square and not a disc, so that it does not depend on the colour alone. */ readonly square?: boolean; /** A sheet of paper with a folded corner: a page or a file. */ readonly sheet?: boolean; /** The sign inside it when it is large. */ readonly glyph?: Glyph }
/** What is wrong with an item. It has a sign of its own at its corner, a disc with a cross or a triangle, so that the two can be told apart without their colours. */
export type Mark = 'error' | 'warning';
export const markColours: Readonly<Record<Mark, string>> = { error: '#e5301c', warning: '#c98300' };
export interface Paint { readonly text: string; readonly muted: string; readonly back: string; /** The chosen item, its links and a way between two items. */ readonly chosen: string }
export interface Scene {
	readonly graph: PageGraph; readonly layout: GraphLayout; readonly looks: readonly Look[]; readonly near: readonly ReadonlySet<number>[];
	/** The dot the pointer is on, or -1. */ readonly over: number; /** The chosen dot, or -1. */ readonly chosen: number; /** The dots from one item to another. */ readonly way?: readonly number[]; /** Only what has this label stands out. */ readonly only?: string; /** Only these stand out: one section of the graph. */ readonly within?: ReadonlySet<number>; /** What is wrong with each dot, by its place. */ readonly marks?: ReadonlyMap<number, Mark>; /** What is in `within` was picked one by one, so each has its name. */ readonly picked?: boolean; /** From 0 to 1 while what stands out comes up. */ readonly shine?: number;
	readonly arrows: boolean; /** 0 is no names, 1 the main ones, and from ALL_NAMES on every one there is room for. */ readonly names: number; /** How large the names are. */ readonly text: number; readonly dots: number; readonly lines: number; readonly dark: boolean; /** While it moves nobody sees the shape of a small dot, so very many are drawn more simply. */ readonly moving?: boolean;
}
export const ALL_NAMES = 3;

const LINES_IN_ONE = 400; const NAMES = 320; const FAINT = .13; const GLYPHS = 260; /** More errors and warnings than this in view have small signs. */ const SIGNS = 400; /** How many steps there are from near to far. */ const LAYERS = 12; /** The most small lights at the same time, and how far one gets in a second. */ const LIGHTS = 700; const LIGHT_PACE = 75;

const channels = (colour: string) => [1, 3, 5].map(at => Number.parseInt(colour.slice(at, at + 2), 16));
const tones = new Map<string, string>();
/** Colours are made for a light and a dark page. On a dark one they are a little lighter, so that they glow and do not sink away. */
export function tone(colour: string, dark: boolean): string {
	if (!dark || !/^#[0-9a-f]{6}$/i.test(colour)) { return colour; }
	const known = tones.get(colour); if (known) { return known; } const out = '#' + channels(colour).map(value => Math.round(value + (255 - value) * .2).toString(16).padStart(2, '0')).join(''); tones.set(colour, out); return out;
}

/** One colour with a share of another. */
function mixed(one: string, other: string, share: number): string { if (share <= 0 || !/^#[0-9a-f]{6}$/i.test(one) || !/^#[0-9a-f]{6}$/i.test(other)) { return one; } const to = channels(other); return '#' + channels(one).map((value, at) => Math.round(value + (to[at] - value) * Math.min(1, share)).toString(16).padStart(2, '0')).join(''); }

/** The dots that stand out, or nothing when all of them do. */
export function litDots(scene: Pick<Scene, 'graph' | 'looks' | 'near' | 'over' | 'way' | 'only' | 'within'>): ReadonlySet<number> | undefined {
	if (scene.over >= 0) { return new Set([scene.over, ...scene.near[scene.over]]); }
	if (scene.way?.length) { return new Set(scene.way); }
	const { only, within } = scene; return only === undefined ? within : new Set(scene.looks.flatMap((look, at) => look.label === only && (!within || within.has(at)) ? [at] : []));
}

interface Round { x: number; y: number; z: number; size: number; top: number; bottom: number; count: number }
/** Around what an area or a part lies. One dot that is far away does not stretch it. */
function rounds(layout: GraphLayout, count: number, of: (at: number) => number | undefined): Round[] {
	const out = Array.from({ length: count }, (): Round => ({ x: 0, y: 0, z: 0, size: 0, top: Infinity, bottom: -Infinity, count: 0 })); const { x, y, z } = layout; const spread = new Float64Array(count);
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { const round = out[own]; round.x += x[at]; round.y += y[at]; round.z += z[at]; round.count++; } }
	for (const round of out) { round.x /= round.count || 1; round.y /= round.count || 1; round.z /= round.count || 1; }
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { spread[own] += (x[at] - out[own].x) ** 2 + (y[at] - out[own].y) ** 2 + (z[at] - out[own].z) ** 2; } }
	out.forEach((round, own) => { round.size = Math.sqrt(spread[own] / (round.count || 1)) * (layout.deep ? 1.4 : 1.5) + 26; });
	for (let at = 0; at < x.length; at++) { const own = of(at); if (own !== undefined) { const round = out[own]; if (Math.hypot(x[at] - round.x, y[at] - round.y, z[at] - round.z) <= round.size) { round.top = Math.min(round.top, y[at] - layout.size[at]); round.bottom = Math.max(round.bottom, y[at] + layout.size[at]); } } }
	return out;
}

/** Puts numbers in order of their key, in two passes. A key below 0 is left out. */
class Buckets {
	keys = new Int32Array(0); order = new Int32Array(0); starts = new Int32Array(0);
	room(count: number): Int32Array { if (this.keys.length !== count) { this.keys = new Int32Array(count); this.order = new Int32Array(count); } return this.keys; }
	sort(kinds: number): void {
		const { keys, order } = this; if (this.starts.length !== kinds + 1) { this.starts = new Int32Array(kinds + 1); } const { starts } = this; starts.fill(0);
		for (let at = 0; at < keys.length; at++) { if (keys[at] >= 0) { starts[keys[at] + 1]++; } } for (let kind = 0; kind < kinds; kind++) { starts[kind + 1] += starts[kind]; }
		const next = starts.slice(); for (let at = 0; at < keys.length; at++) { if (keys[at] >= 0) { order[next[keys[at]]++] = at; } }
	}
}
/** Half the width, half the height and the folded corner of a sheet. */
const sheetOf = (radius: number) => [radius * .84, radius * 1.06, radius * .56] as const;
type Shape = 'disc' | 'square' | 'sheet';
const shapeOf = (look: Look): Shape => look.sheet ? 'sheet' : look.square ? 'square' : 'disc';
/** Adds the outline of an item to the path. */
function outline(context: CanvasRenderingContext2D, shape: Shape, x: number, y: number, radius: number): void {
	if (shape === 'sheet') { const [side, tall, fold] = sheetOf(radius); context.moveTo(x - side, y - tall); context.lineTo(x + side - fold, y - tall); context.lineTo(x + side, y - tall + fold); context.lineTo(x + side, y + tall); context.lineTo(x - side, y + tall); context.closePath(); return; }
	if (shape === 'square') { const side = radius * .9; context.roundRect(x - side, y - side, side * 2, side * 2, side * .34); return; }
	context.moveTo(x + radius, y); context.arc(x, y, radius, 0, Math.PI * 2);
}
interface Style { readonly colour: string; readonly shape: Shape }
interface Styles { readonly looks: readonly Look[]; readonly dark: boolean; readonly dots: readonly Style[]; readonly ofDot: Int32Array; readonly lines: readonly string[]; readonly ofLine: Int32Array }
interface Seen { readonly areas: readonly Round[]; readonly parts: readonly Round[]; readonly several: boolean; readonly lit: ReadonlySet<number> | undefined; readonly big: (at: number) => number; /** How clearly something is seen that is this far away. */ readonly clear: (depth: number) => number }

/** Draws one graph again and again, and keeps what does not change between two frames. */
export class GraphPainter {
	private readonly widths = new Map<string, number>(); private kept: { layout: GraphLayout; version: number; areas: Round[]; parts: Round[] } | undefined; private styles: Styles | undefined; private readonly dots = new Buckets(); private readonly edges = new Buckets();
	/** Where the names of the areas are on the screen, and the areas themselves, the nearest first. */ private named: readonly { readonly at: number; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }[] = []; private round: readonly { readonly at: number; readonly x: number; readonly y: number; readonly size: number }[] = [];

	/** The area whose name is at a place on the screen. With `round` its whole ground counts. */
	areaAt(x: number, y: number, round = false): number { return this.named.find(name => x >= name.left && x <= name.right && y >= name.top && y <= name.bottom)?.at ?? (round ? this.round.find(area => Math.hypot(area.x - x, area.y - y) < area.size)?.at : undefined) ?? -1; }
	/** The ground of each area, once it was drawn. */
	get areas(): readonly Round[] { return this.kept?.areas ?? []; }

	/** Which dots and lines are drawn together. A line has the colour of its busier end. */
	private styled({ graph, looks, dark }: Scene): Styles {
		if (this.styles?.looks === looks && this.styles.dark === dark) { return this.styles; }
		const dots: Style[] = []; const lines: string[] = []; const known = new Map<string, number>(); const place = (key: string, make: () => number) => { let at = known.get(key); if (at === undefined) { at = make() - 1; known.set(key, at); } return at; };
		const ofDot = Int32Array.from(looks, look => { const colour = tone(look.colour, dark); const shape = shapeOf(look); return place(shape + colour, () => dots.push({ colour, shape })); });
		const ofLine = Int32Array.from(graph.edges, ([a, b]) => { const colour = tone(looks[graph.nodes[a].links > graph.nodes[b].links ? a : b].colour, dark); return place(colour, () => lines.push(colour)); });
		return this.styles = { looks, dark, dots, ofDot, lines, ofLine };
	}
	private places({ graph, layout }: Scene) {
		if (this.kept?.layout === layout && this.kept.version === layout.version) { return this.kept; }
		return this.kept = { layout, version: layout.version, areas: rounds(layout, graph.areas?.length ?? 0, at => graph.nodes[at].area), parts: rounds(layout, graph.parts?.length ?? 0, at => graph.nodes[at].part) };
	}
	private width(context: CanvasRenderingContext2D, name: string, weight: number, size: number): number {
		const key = weight + name; let width = this.widths.get(key); if (width === undefined) { context.font = `${weight} 100px Inter, system-ui, sans-serif`; width = context.measureText(name).width / 100; if (this.widths.size > 20_000) { this.widths.clear(); } this.widths.set(key, width); } return width * size;
	}

	/** Everything is worked out in pixels of the window, so lines and names keep their size at every zoom. */
	paint(context: CanvasRenderingContext2D, scene: Scene, view: View, ratio: number, paint: Paint): void {
		const { graph, layout, looks, over, chosen, way, dark } = scene; const { size, from, to } = layout; const { x, y, zoom, depth, wide, high } = view; const count = x.length; const lit = litDots(scene);
		context.setTransform(ratio, 0, 0, ratio, 0, 0); context.globalAlpha = 1; context.clearRect(0, 0, wide, high); if (!count) { return; }
		const big = (at: number) => zoom[at] && Math.max(1, size[at] * scene.dots * view.scale(zoom[at])); const deep = view.real > .5; const shine = lit ? scene.shine ?? 1 : 1; const { areas, parts } = this.places(scene); const several = areas.filter(area => area.count).length > 1;
		// What is far away is fainter. Without depth there is one layer and everything is equally clear.
		const thick = view.farthest - view.nearest; const layers = thick > 60 ? LAYERS : 1; const nearest = Math.max(NEAR, view.nearest); const span = Math.log(view.farthest / nearest) || 1; const layerOf = (away: number) => layers === 1 ? 0 : Math.max(0, Math.min(layers - 1, Math.floor(Math.log(away / nearest) / span * layers))); const awayOf = (layer: number) => nearest * Math.exp(span * (layer + .5) / layers); const clearOf = (layer: number) => layers === 1 ? 1 : view.clear(awayOf(layer)); const clear = (away: number) => layers === 1 ? 1 : view.clear(away);

		this.round = []; this.named = [];
		if (several) {
			const seen = areas.flatMap((area, own) => { const at = area.count ? view.point(area) : undefined; return at ? [{ ...at, at: own, size: area.size * 1.04 * at.zoom }] : []; }).sort((a, b) => b.depth - a.depth); this.round = seen.slice().reverse();
			for (const area of seen) { if (deep && area.size > wide) { continue; } context.beginPath(); context.arc(area.x, area.y, area.size, 0, Math.PI * 2); context.fillStyle = paint.text; context.globalAlpha = (dark ? .035 : .025) * (layers > 1 ? .8 : 1); context.fill(); }
		}

		// ----- what goes together: first how far away it is, then its colour
		const styles = this.styled(scene); const lineKinds = styles.lines.length; const dotKinds = styles.dots.length; const marked: number[] = []; const onWay = new Set(way?.slice(1).flatMap((at, step) => [`${way[step]},${at}`, `${at},${way[step]}`])); const marks = over >= 0 || chosen >= 0 || !!way?.length;
		const isMarked = (edge: number) => over >= 0 ? from[edge] === over || to[edge] === over : way?.length ? onWay.has(`${from[edge]},${to[edge]}`) : chosen >= 0 && (from[edge] === chosen || to[edge] === chosen);
		const lineKeys = this.edges.room(from.length); /** Lines with one end behind the eye. */ const cut: { layer: number; kind: number; line: readonly number[]; marked: boolean }[] = []; const { within } = scene; const apart = !!within && over < 0 && !way?.length;
		for (let edge = 0; edge < from.length; edge++) {
			const a = from[edge]; const b = to[edge]; const hidden = !zoom[a] || !zoom[b] || x[a] < 0 && x[b] < 0 || y[a] < 0 && y[b] < 0 || x[a] > wide && x[b] > wide || y[a] > high && y[b] > high;
			if (apart && !within.has(a) && !within.has(b)) { lineKeys[edge] = -1; continue; }
			if (deep && !zoom[a] !== !zoom[b]) { const line = view.line(a, b); if (line) { cut.push({ layer: layerOf(Math.max(NEAR, depth[a], depth[b]) / 2), kind: styles.ofLine[edge], line, marked: marks && isMarked(edge) }); } }
			lineKeys[edge] = hidden ? -1 : layerOf((depth[a] + depth[b]) / 2) * lineKinds + styles.ofLine[edge]; if (!hidden && marks && isMarked(edge)) { marked.push(edge); lineKeys[edge] = -1; }
		}
		this.edges.sort(layers * lineKinds);
		const dotKeys = this.dots.room(count); for (let at = 0; at < count; at++) { const radius = big(at); dotKeys[at] = !radius || x[at] < -radius || y[at] < -radius || x[at] > wide + radius || y[at] > high + radius ? -1 : layerOf(depth[at]) * dotKinds + styles.ofDot[at]; }
		this.dots.sort(layers * dotKinds);

		// ----- many lines are thinner, so that a thick knot stays a cloud and not a block
		const crowd = Math.min(1, Math.max(.45, (1500 / (from.length + 1)) ** .25)); const alpha = (dark ? .62 : .6) * crowd * (lit && !apart ? 1 - (deep ? .88 : .7) * shine : chosen >= 0 ? .7 : 1); const middle = view.camera.zoom;
		const arrow = (edge: number, long: number) => {
			const tip = (a: number, b: number) => { const edge = big(b) + (b === chosen && over < 0 ? 7.5 : 1.5); const turn = Math.atan2(y[b] - y[a], x[b] - x[a]); const tipX = x[b] - Math.cos(turn) * edge; const tipY = y[b] - Math.sin(turn) * edge; context.moveTo(tipX, tipY); context.lineTo(tipX - Math.cos(turn - .42) * long, tipY - Math.sin(turn - .42) * long); context.lineTo(tipX - Math.cos(turn + .42) * long, tipY - Math.sin(turn + .42) * long); context.closePath(); };
			tip(from[edge], to[edge]); if (graph.edges[edge][2]) { tip(to[edge], from[edge]); }
		};
		const drawLines = (layer: number) => {
			context.lineWidth = (deep ? Math.min(2.2, Math.max(.6, .9 * Math.sqrt(EYE / awayOf(layer)))) : Math.min(1.6, Math.max(.45, .95 * Math.sqrt(middle)))) * scene.lines; context.globalAlpha = alpha * (deep ? Math.max(.2, clearOf(layer)) : clearOf(layer));
			for (const { layer: own, kind, line, marked } of cut) { if (own === layer && !marked) { context.strokeStyle = styles.lines[kind]; context.beginPath(); context.moveTo(line[0], line[1]); context.lineTo(line[2], line[3]); context.stroke(); } }
			for (let kind = 0; kind < lineKinds; kind++) {
				const { order, starts } = this.edges; const end = starts[layer * lineKinds + kind + 1]; const start = starts[layer * lineKinds + kind]; if (start === end) { continue; } context.strokeStyle = context.fillStyle = styles.lines[kind];
				for (let at = start; at < end;) { context.beginPath(); for (const last = Math.min(end, at + LINES_IN_ONE); at < last; at++) { const edge = order[at]; context.moveTo(x[from[edge]], y[from[edge]]); context.lineTo(x[to[edge]], y[to[edge]]); } context.stroke(); }
				// Far away an arrow is only a smudge.
				if (scene.arrows && middle > .55) { context.beginPath(); for (let at = start; at < end; at++) { const edge = order[at]; const b = to[edge]; if (zoom[b] > .55 && x[b] > -40 && x[b] < wide + 40 && y[b] > -40 && y[b] < high + 40) { arrow(edge, 6); } } context.fill(); }
			}
		};
		const drawMarked = (layer: number) => {
			const own = layers === 1 ? marked : marked.filter(edge => layerOf((depth[from[edge]] + depth[to[edge]]) / 2) === layer); const ends = cut.filter(line => line.marked && line.layer === layer); if (!own.length && !ends.length) { return; }
			context.globalAlpha = .45 + .55 * clearOf(layer); context.strokeStyle = context.fillStyle = over >= 0 && over !== chosen ? tone(looks[over].colour, dark) : paint.chosen; context.lineWidth = (way?.length && over < 0 ? 3 : marked.length > 60 ? 1.1 : deep ? 1.6 + .8 * shine : 1.8) * scene.lines; context.beginPath(); for (const { line } of ends) { context.moveTo(line[0], line[1]); context.lineTo(line[2], line[3]); } for (const edge of own) { context.moveTo(x[from[edge]], y[from[edge]]); context.lineTo(x[to[edge]], y[to[edge]]); } context.stroke();
			if (scene.arrows && marked.length <= 200) { context.beginPath(); for (const edge of own) { arrow(edge, 8); } context.fill(); }
		};
		// Among very many a dot of three pixels is a square to everybody, and much quicker to draw.
		const tiny = count > 6000 ? scene.moving ? 3.2 : 1.6 : .9; const fine = count <= 6000;
		const drawDots = (layer: number, faint: boolean) => {
			const strong = (faint ? 1 + ((deep ? .07 : FAINT) - 1) * shine : 1) * clearOf(layer); const { order, starts } = this.dots; context.globalAlpha = strong;
			const each = (kind: number, draw: (at: number, radius: number) => void) => { for (let at = starts[layer * dotKinds + kind]; at < starts[layer * dotKinds + kind + 1]; at++) { const dot = order[at]; if (!lit || lit.has(dot) !== faint) { draw(dot, big(dot)); } } };
			for (let kind = 0; kind < dotKinds; kind++) {
				if (starts[layer * dotKinds + kind] === starts[layer * dotKinds + kind + 1]) { continue; } const { colour, shape } = styles.dots[kind]; context.beginPath();
				each(kind, (at, radius) => { const cx = x[at]; const cy = y[at]; if (radius < tiny) { context.rect(cx - radius, cy - radius, radius * 2, radius * 2); } else { outline(context, shape, cx, cy, radius); } });
				// A thin edge keeps dots apart that lie on top of each other. What lies behind a dot does not shine through.
				if (layers > 1 && fine && !faint) { context.globalAlpha = 1; context.fillStyle = paint.back; context.fill(); context.globalAlpha = strong; }
				context.fillStyle = colour; context.fill(); if (fine && !faint) { context.strokeStyle = paint.back; context.lineWidth = 1; context.stroke(); }
			}
		};
		// A sign in each dot that is large enough for one. Each layer has its own, so that none shines through a dot in front.
		let signs = 0; const sign = (at: number, ink: string, strong: number) => {
			const { glyph, sheet } = looks[at]; const radius = big(at); if (!glyph || radius < 6) { return; } const scale = radius * (sheet ? 1.02 : 1.16) / 24; signs++;
			if (sheet) { const [side, tall, fold] = sheetOf(radius); context.globalAlpha = .55 * strong; context.strokeStyle = ink; context.lineWidth = Math.max(1, radius / 11); context.beginPath(); context.moveTo(x[at] + side - fold, y[at] - tall); context.lineTo(x[at] + side - fold, y[at] - tall + fold); context.lineTo(x[at] + side, y[at] - tall + fold); context.stroke(); }
			context.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (x[at] - 12 * scale), ratio * (y[at] + (sheet ? radius * .2 : 0) - 12 * scale));
			context.lineCap = context.lineJoin = 'round'; context.globalAlpha = Math.min(1, (radius - 4.5) / 3) * strong; context.strokeStyle = ink; context.lineWidth = 2; context.stroke(glyphPath(glyph)); context.setTransform(ratio, 0, 0, ratio, 0, 0); context.lineCap = 'butt'; context.lineJoin = 'miter';
		};
		const ink = dark ? '#14151f' : '#fff'; const drawGlyphs = (layer: number) => { const { order, starts } = this.dots; for (let place = starts[layer * dotKinds]; place < starts[(layer + 1) * dotKinds] && signs < GLYPHS; place++) { const at = order[place]; if (!lit || lit.has(at)) { sign(at, ink, clearOf(layer)); } } };
		for (let layer = layers - 1; layer >= 0; layer--) { drawLines(layer); drawMarked(layer); drawDots(layer, !!lit); if (!lit) { drawGlyphs(layer); } }
		if (lit) { for (let layer = layers - 1; layer >= 0; layer--) { drawDots(layer, false); drawGlyphs(layer); } }

		// What is written about but not there is an empty dot.
		context.globalAlpha = 1; graph.nodes.forEach((node, at) => { if (node.kind === 'missing' && big(at) && !(lit && !lit.has(at))) { context.beginPath(); context.arc(x[at], y[at], big(at), 0, Math.PI * 2); context.fillStyle = paint.back; context.fill(); context.setLineDash([3, 3]); context.strokeStyle = tone(looks[at].colour, dark); context.lineWidth = 1.5; context.stroke(); context.setLineDash([]); } });
		const crown = (at: number, colour: string) => { const radius = Math.max(4, big(at)); const shape = shapeOf(looks[at]); if (!zoom[at]) { return; } context.fillStyle = colour; context.beginPath(); outline(context, shape, x[at], y[at], radius); context.fill(); context.save(); context.globalAlpha *= .28; context.beginPath(); outline(context, shape, x[at], y[at], radius + Math.max(6, radius * .32)); context.fill(); context.restore(); sign(at, ink, 1); };
		if (way?.length && over < 0) { crown(way[0], paint.chosen); crown(way.at(-1)!, paint.chosen); } else if (chosen >= 0) { context.globalAlpha = lit && !lit.has(chosen) ? .5 : 1; crown(chosen, paint.chosen); context.globalAlpha = 1; }
		if (over >= 0 && over !== chosen) { crown(over, tone(looks[over].colour, dark)); }

		if (scene.marks?.size) { this.marks(context, scene, view, paint, { areas, parts, several, lit, big, clear }); }
		this.names(context, scene, view, paint, { areas, parts, several, lit, big, clear });
	}

	/** Small lights that run along the lines, from what refers to what it refers to. They have a canvas of their own, so that nothing else is drawn again for them. */
	lights(context: CanvasRenderingContext2D, scene: Scene, view: View, ratio: number, paint: Paint, now: number): void {
		const { graph, layout, over, chosen, way, dark } = scene; const { from, to } = layout; const { wide, high } = view; context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, wide, high); if (view.zoom.length !== layout.x.length) { return; }
		const lit = litDots(scene); const onWay = way?.length && over < 0 ? new Set(way.slice(1).flatMap((at, step) => [`${way[step]},${at}`, `${at},${way[step]}`])) : undefined; const one = over >= 0 ? over : onWay ? -1 : chosen; const isOwn = (edge: number) => onWay ? onWay.has(`${from[edge]},${to[edge]}`) : one >= 0 && (from[edge] === one || to[edge] === one);
		// On the flat graph only what somebody looks at has lights. In depth all of it, as long as nothing is pointed at.
		const all = view.real > .5 && over < 0 && !onWay; const every = Math.max(1, Math.ceil(from.length / LIGHTS)); const calm: number[][] = []; const own: number[][] = []; const time = now / 1000;
		for (let edge = 0; edge < from.length; edge++) {
			const strong = isOwn(edge); if (!strong && (!all || edge % every || lit && !(lit.has(from[edge]) && lit.has(to[edge])))) { continue; } if (!view.zoom[from[edge]] && !view.zoom[to[edge]]) { continue; }
			const a = view.beside(from[edge]); const b = view.beside(to[edge]); const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; const chance = edge * .61803 % 1; const takes = long / LIGHT_PACE; const round = strong ? Math.max(.9, takes) : takes + 1.2 + chance * 3; const turns = time / round + chance; const part = turns % 1 * round / takes; if (part > 1) { continue; }
			const back = graph.edges[edge][2] && Math.floor(turns) % 2 === 1; const spot = (part: number) => { const share = back ? 1 - part : part; const away = a[2] + (b[2] - a[2]) * share; const zoom = EYE / away; return away < NEAR ? undefined : { x: wide / 2 + (a[0] + (b[0] - a[0]) * share) * zoom, y: high / 2 + (a[1] + (b[1] - a[1]) * share) * zoom, zoom }; };
			const head = spot(part); if (!head || head.x < 0 || head.y < 0 || head.x > wide || head.y > high) { continue; } (strong ? own : calm).push([head.x, head.y, Math.min(3, Math.max(.7, head.zoom ** .7)) * (strong ? 1.3 : 1)]);
		}
		for (const [spots, colour, strength] of [[calm, dark ? '#ffe6c2' : paint.text, dark ? .7 : .45], [own, dark ? '#ffffff' : paint.chosen, 1]] as const) {
			if (!spots.length) { continue; } context.fillStyle = colour; context.globalAlpha = strength; context.beginPath(); for (const [x, y, size] of spots) { context.moveTo(x + size, y); context.arc(x, y, size, 0, Math.PI * 2); } context.fill();
		}
		context.globalAlpha = 1;
	}

	/** The signs of errors and warnings. They keep their full colour and a size that can be seen when the dots are small, and errors lie on top. */
	private marks(context: CanvasRenderingContext2D, { marks, over, chosen }: Scene, { x, y, zoom, depth, wide, high }: View, paint: Paint, { lit, big, clear }: Seen): void {
		const seen = new Map<Mark, { cx: number; cy: number; size: number; alpha: number }[]>([['warning', []], ['error', []]]);
		for (const [at, mark] of marks!) {
			if (!zoom[at] || x[at] < -20 || y[at] < -20 || x[at] > wide + 20 || y[at] > high + 20) { continue; } const radius = at === over || at === chosen ? Math.max(4, big(at)) : big(at);
			seen.get(mark)!.push({ cx: x[at] + radius * .74, cy: y[at] - radius * .74, size: Math.min(11, Math.max(5, radius * .5)), alpha: lit && !lit.has(at) ? .3 : Math.max(.5, clear(depth[at])) });
		}
		context.lineCap = context.lineJoin = 'round';
		const shape = (mark: Mark, cx: number, cy: number, size: number) => { if (mark === 'error') { context.moveTo(cx + size, cy); context.arc(cx, cy, size, 0, Math.PI * 2); } else { context.moveTo(cx, cy - size * 1.12); context.lineTo(cx + size * 1.12, cy + size * .82); context.lineTo(cx - size * 1.12, cy + size * .82); context.closePath(); } };
		const many = seen.get('warning')!.length + seen.get('error')!.length > SIGNS;
		for (const [mark, all] of seen) {
			// Among very many they are small and have no cross, so that they can be drawn in one go. Their shape still tells them apart.
			if (many) { for (const faint of [true, false]) { const own = all.filter(({ alpha }) => alpha < .4 === faint); if (!own.length) { continue; } context.globalAlpha = faint ? .3 : 1; context.beginPath(); for (const { cx, cy, size } of own) { shape(mark, cx, cy, Math.min(size, 4)); } context.strokeStyle = paint.back; context.lineWidth = 1.5; context.stroke(); context.fillStyle = markColours[mark]; context.fill(); } continue; }
			for (const { cx, cy, size, alpha } of all) {
				context.globalAlpha = alpha; context.beginPath(); shape(mark, cx, cy, size);
				context.strokeStyle = paint.back; context.lineWidth = 3; context.stroke(); context.fillStyle = markColours[mark]; context.fill();
				context.strokeStyle = mark === 'error' ? '#fff' : '#1b1300'; context.lineWidth = Math.max(1.3, size * .24); context.beginPath();
				if (mark === 'error') { const arm = size * .36; context.moveTo(cx - arm, cy - arm); context.lineTo(cx + arm, cy + arm); context.moveTo(cx + arm, cy - arm); context.lineTo(cx - arm, cy + arm); } else { context.moveTo(cx, cy - size * .42); context.lineTo(cx, cy + size * .14); context.moveTo(cx, cy + size * .5); context.lineTo(cx, cy + size * .51); } context.stroke();
			}
		}
		context.globalAlpha = 1; context.lineCap = 'butt'; context.lineJoin = 'miter';
	}

	private names(context: CanvasRenderingContext2D, scene: Scene, view: View, paint: Paint, { areas, parts, several, lit, big, clear }: Seen): void {
		const { graph, over, chosen, way, names, text, looks, layout } = scene; const { x, y, zoom, depth, wide, high } = view; const taken: [number, number, number, number][] = []; const all = names >= ALL_NAMES;
		const deep = view.real > .5; const settled = !(deep && scene.moving); context.textAlign = 'center'; context.textBaseline = 'top'; context.lineJoin = 'round';
		/** Takes the first place where nothing is in the way. `must` takes the first one anyway. */
		const write = (name: string, x: number, places: readonly number[], size: number, weight: number, colour: string, alpha: number, must = false) => {
			const half = this.width(context, name, weight, size) / 2 + 3; if (x + half < 0 || x - half > wide) { return undefined; } const free = (top: number) => top > -size && top < high && !taken.some(other => x - half < other[2] && x + half > other[0] && top < other[3] && top + size * 1.15 > other[1]); const top = places.find(free) ?? (must ? places[0] : undefined); if (top === undefined) { return undefined; }
			// A thin edge in the colour of the background keeps a name readable on top of a line.
			taken.push([x - half, top, x + half, top + size * 1.15]); context.font = `${weight} ${size}px Inter, system-ui, sans-serif`; context.globalAlpha = alpha; context.strokeStyle = paint.back; context.lineWidth = 3.5; context.strokeText(name, x, top); context.fillStyle = colour; context.fillText(name, x, top); return top;
		};
		const short = (name: string, most: number) => name.length > most ? name.slice(0, most - 1) + '…' : name;
		const dot = (at: number, must: boolean, alpha = 1) => {
			if (!zoom[at]) { return false; } const radius = must ? Math.max(4, big(at)) + 5 : big(at); const { title, links } = graph.nodes[at];
			// Close by there is room for larger names, whole ones, and a line about it.
			const close = Math.max(0, Math.min(1, (radius - 14) / 20, (zoom[at] - 1.2) / 1.5)); const base = ((must ? 12.5 : 11.5) + close * 3) * text;
			// In depth a name is as large as its dot is near, and flies past together with it.
			const real = deep ? Math.round(Math.min(38, (4.2 + layout.size[at] * .2) * zoom[at]) * text * 2) / 2 : 0; const size = Math.max(base, real); const under = y[at] + radius + Math.max(3, size * .22); const large = Math.max(0, (size - 13) / 5); const top = write(short(title, must || close > .3 ? 60 : 28), x[at], settled ? [under, y[at] - radius - size - 4] : [under], size, must || large > .5 ? 650 : 500, deep ? mixed(paint.text, tone(looks[at].colour, scene.dark), large * .85) : paint.text, alpha, must); if (top === undefined) { return false; }
			if (close > .3 && top > y[at] && settled) { write(`${looks[at].label} · ${links === 1 ? '1 link' : links + ' links'}`, x[at], [top + size * 1.2], Math.min(15, Math.max(11, size * .5)) * text, 400, paint.muted, alpha); } return true;
		};
		const first = over >= 0 ? [over] : way?.length ? way : chosen >= 0 ? [chosen] : []; for (const at of first) { dot(at, true); }
		const named: { at: number; left: number; top: number; right: number; bottom: number }[] = []; this.named = named;
		if (several) {
			areas.map((area, at) => ({ area, at, seen: area.count ? view.point(area) : undefined })).sort((a, b) => (a.seen?.depth ?? 0) - (b.seen?.depth ?? 0)).forEach(({ area, at, seen }) => {
				if (!seen) { return; } const above = layout.deep ? seen.y - area.size * seen.zoom : view.point({ ...area, y: area.top })!.y; const under = layout.deep ? seen.y + area.size * seen.zoom : view.point({ ...area, y: area.bottom })!.y;
				const size = (deep ? Math.min(30, Math.max(13.5, 15 * seen.zoom)) : 13.5) * text; const title = short(graph.areas![at], 32); const top = write(title, seen.x, [above - size - 10, under + 8], size, 650, paint.text, (lit ? .45 : 1) * (.4 + .6 * clear(seen.depth)));
				if (top !== undefined) { const half = this.width(context, title, 650, size) / 2 + 8; named.push({ at, left: seen.x - half, right: seen.x + half, top: top - 6, bottom: top + size + 6 }); }
			});
		}
		if (names <= 0) { return; }
		const order: { at: number; rank: number; seen: number }[] = []; const least = all ? 0 : Math.min(8.4, 4.4 + graph.nodes.length / 60) / names;
		/** A part has the name of its busiest dot. It shows as soon as the part has some room on the screen. */
		const isCentre = (at: number) => { const { part, title } = graph.nodes[at]; return part !== undefined && graph.parts![part] === title && parts[part].count > 3 && parts[part].size * zoom[at] > 46; };
		// Beside a dot that is looked at, every name is worth reading, as long as there are not too many.
		const dim = all ? 0 : .5; const isNear = !!lit && scene.only === undefined && (!scene.within || !!scene.picked || over >= 0) && lit.size <= 80;
		for (let at = 0; at < graph.nodes.length; at++) {
			if (first.includes(at) || lit && !lit.has(at) || !zoom[at] || !lit && clear(depth[at]) < dim) { continue; } if (x[at] < -40 || y[at] < -20 || x[at] > wide + 40 || y[at] > high + 20) { continue; }
			// The size on the screen decides, so the busiest come first and the others follow when you zoom in.
			const seen = isNear || isCentre(at) ? 99 : layout.size[at] * Math.min(2.2, zoom[at] * 1.15); if (seen >= least) { order.push({ at, seen, rank: layout.deep ? layout.size[at] * zoom[at] : layout.size[at] }); }
		}
		order.sort((a, b) => b.rank - a.rank || a.at - b.at); let drawn = 0;
		for (const { at, seen } of order) { if (drawn >= NAMES) { break; } if (dot(at, false, Math.min(1, .6 + Math.max(0, seen - least) * .2) * (.35 + .65 * clear(depth[at])))) { drawn++; } }
	}
}
