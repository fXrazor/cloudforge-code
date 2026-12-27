/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Scan, SlidersHorizontal } from 'lucide-react';
import type { GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { GraphNode, PageGraph as Graph } from '../../../src/documents/pageViews.ts';
import { GraphLayout, type Forces } from './graphLayout.ts';
import { GraphPainter, scaleOf, tone, type Camera, type Look, type Scene } from './graphPainter.ts';

export type { Look } from './graphPainter.ts';
interface Props {
	readonly graph: Graph; /** The item that is chosen. It has a ring, and its links stand out. */ readonly around?: string; /** Brings an item to the middle. A new object each time, also for the same one. */ readonly centre?: { readonly id: string };
	/** The items from one to another, by id. */ readonly way?: readonly string[];
	readonly look: (node: GraphNode) => Look; readonly forces: Forces; readonly settings: Pick<GraphSettings, 'arrows' | 'names' | 'dots' | 'lines'>;
	readonly dark: boolean; readonly label: string; readonly showing: boolean; readonly onSettings: () => void; readonly onOpen: (node: GraphNode, beside: boolean) => void;
	/** Shift and a click, which asks for the way from the chosen item to this one. */ readonly onWay?: (node: GraphNode) => void; /** Escape, or a click on nothing. */ readonly onNothing?: () => void;
}

const LEAST = .02; const FAR = .02; const CLOSE = 5; /** What a frame may spend on moving the dots. */ const FRAME_MS = 9; /** What the first picture may wait for. */ const START_MS = 140;
const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Items as dots and links as lines. Drag to move, scroll to zoom, click to choose. */
export function PageGraph({ graph, around, centre, way, look, forces, settings, dark, label, showing, onSettings, onOpen, onWay, onNothing }: Props) {
	const canvas = useRef<HTMLCanvasElement>(null); const list = useRef<HTMLUListElement>(null); const layout = useRef<GraphLayout>(undefined); const painter = useRef<GraphPainter>(undefined); painter.current ??= new GraphPainter();
	/** Until somebody moves the picture, it keeps everything in view. */ const camera = useRef<Camera & { moved: boolean }>({ x: 0, y: 0, zoom: 1, moved: false }); const flight = useRef<{ from: Camera; to: Camera; start: number }>(undefined);
	const heat = useRef(0); const draw = useRef<() => void>(() => undefined); const [over, setOver] = useState(-1); const [only, setOnly] = useState<string>(); const { arrows, names, dots, lines } = settings;
	const near = useMemo(() => { const out = graph.nodes.map(() => new Set<number>()); for (const [a, b] of graph.edges) { out[a].add(b); out[b].add(a); } return out; }, [graph]); const looks = useMemo(() => graph.nodes.map(look), [graph, look]);
	const legend = useMemo(() => { const counts = new Map<string, { look: Look; count: number }>(); for (const item of looks) { const held = counts.get(item.label); if (held) { held.count++; } else { counts.set(item.label, { look: item, count: 1 }); } } return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12); }, [looks]);
	// A colour that is not in the picture any more would leave all of it faint.
	const shownOnly = legend.some(item => item.look.label === only) ? only : undefined;

	/** Where the camera has to be to show everything, with room for the names, the buttons on the right and the colours below. */
	const whole = (): Camera | undefined => {
		const element = canvas.current; const at = layout.current; if (!element?.clientWidth || !at?.x.length) { return undefined; } let left = Infinity; let right = -Infinity; let top = Infinity; let bottom = -Infinity;
		for (let dot = 0; dot < at.x.length; dot++) { const size = at.size[dot]; left = Math.min(left, at.x[dot] - size); right = Math.max(right, at.x[dot] + size); top = Math.min(top, at.y[dot] - size); bottom = Math.max(bottom, at.y[dot] + size); }
		const { clientWidth: wide, clientHeight: high } = element; const side = Math.min(48, wide * .13); const tools = wide > 220 ? 30 : 0; const above = Math.min(graph.areas?.length ? 40 : 22, high * .13); const below = Math.min(high * .35, (list.current?.offsetHeight ?? 40) + 32);
		const zoom = Math.min(1.5, Math.max(FAR, Math.min((wide - side * 2 - tools) / Math.max(1, right - left), (high - above - below) / Math.max(1, bottom - top)))); return { x: (left + right) / 2 + tools / 2 / zoom, y: (top + bottom) / 2 + (below - above) / 2 / zoom, zoom };
	};
	const fit = () => { const to = whole(); if (to) { camera.current = { ...to, moved: false }; } };
	/** A short move, so that the eye can follow it. */
	const fly = (to: Camera, moved = true) => { if (isCalm()) { camera.current = { ...to, moved }; } else { const { x, y, zoom } = camera.current; flight.current = { from: { x, y, zoom }, to, start: performance.now() }; camera.current.moved = moved; } draw.current(); };
	const zoomBy = (by: number) => { const { x, y, zoom } = flight.current?.to ?? camera.current; fly({ x, y, zoom: Math.min(CLOSE, Math.max(FAR, zoom * by)) }); };

	useEffect(() => {
		const before = layout.current; const now = new GraphLayout(graph, before, around); layout.current = now; const all = now.fresh === graph.nodes.length; setOver(-1); if (all) { camera.current.moved = false; flight.current = undefined; }
		heat.current = Math.max(heat.current, now.fresh ? all ? 1 : .5 : .12);
		// The first picture is nearly at rest already, as far as that is quick. The rest happens before your eyes.
		if (now.fresh > 3 || isCalm()) { const start = performance.now(); const limit = isCalm() ? START_MS * 4 : START_MS; for (let step = 0; step < 220 && performance.now() - start < limit; step++) { now.step(heat.current, forces); heat.current *= .98; } if (isCalm()) { heat.current = 0; } }
		if (!camera.current.moved) { fit(); } draw.current();
	}, [graph]);
	const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } heat.current = 1; draw.current(); }, [forces]);

	useEffect(() => {
		const element = canvas.current!; const context = element.getContext('2d')!; let frame = 0; let alive = true;
		const scene = (): Scene => { const at = layout.current!; return { graph, layout: at, looks, near, over, chosen: around === undefined ? -1 : at.placeOf(around), ...(way ? { way: way.map(id => at.placeOf(id)).filter(place => place >= 0) } : {}), ...(shownOnly === undefined ? {} : { only: shownOnly }), arrows, names, dots, lines, dark }; };
		const paint = () => {
			frame = 0; const at = layout.current; if (!alive || !at || at.graph !== graph) { return; } const ratio = devicePixelRatio || 1; const wide = element.clientWidth; const high = element.clientHeight; if (!wide || !high) { return; }
			if (element.width !== Math.round(wide * ratio) || element.height !== Math.round(high * ratio)) { element.width = Math.round(wide * ratio); element.height = Math.round(high * ratio); }
			if (heat.current > LEAST) { const start = performance.now(); do { at.step(heat.current, forces); heat.current *= .97; } while (heat.current > LEAST && performance.now() - start < FRAME_MS / 2); if (!camera.current.moved && !flight.current) { fit(); } }
			if (flight.current) { const { from, to, start } = flight.current; const part = Math.min(1, (performance.now() - start) / 280); const ease = 1 - (1 - part) ** 3; const zoom = from.zoom * (to.zoom / from.zoom) ** ease; camera.current = { x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease, zoom, moved: camera.current.moved }; if (part === 1) { flight.current = undefined; } }
			const style = getComputedStyle(element); const colour = (name: string, other: string) => style.getPropertyValue(name).trim() || other;
			painter.current!.paint(context, scene(), camera.current, wide, high, ratio, { text: colour('--text', dark ? '#eee' : '#222'), back: colour('--canvas', dark ? '#1a1b26' : '#fff'), chosen: dark ? '#ff3d71' : '#e0134f' });
			if (heat.current > LEAST || flight.current) { frame = requestAnimationFrame(paint); }
		};
		draw.current = () => { if (!frame && alive) { frame = requestAnimationFrame(paint); } }; draw.current();
		const watch = new ResizeObserver(() => { if (!camera.current.moved) { fit(); } draw.current(); }); watch.observe(element);
		const wheel = (event: WheelEvent) => {
			event.preventDefault(); flight.current = undefined; const box = element.getBoundingClientRect(); const now = camera.current; const next = Math.min(CLOSE, Math.max(FAR, now.zoom * Math.exp(-event.deltaY * (event.ctrlKey ? .008 : .0015))));
			const px = event.clientX - box.left - box.width / 2; const py = event.clientY - box.top - box.height / 2; camera.current = { x: now.x + px / now.zoom - px / next, y: now.y + py / now.zoom - py / next, zoom: next, moved: true }; draw.current();
		};
		element.addEventListener('wheel', wheel, { passive: false }); return () => { alive = false; cancelAnimationFrame(frame); watch.disconnect(); element.removeEventListener('wheel', wheel); };
	}, [graph, over, dark, around, way, near, looks, shownOnly, forces, arrows, names, dots, lines]);
	useEffect(() => { const at = centre ? layout.current?.placeOf(centre.id) ?? -1 : -1; if (at >= 0) { fly({ x: layout.current!.x[at], y: layout.current!.y[at], zoom: Math.max(.9, camera.current.zoom) }); } }, [centre]);
	// All of a way has to be in view.
	useEffect(() => { const at = layout.current; const all = way?.map(id => at?.placeOf(id) ?? -1).filter(place => place >= 0); const element = canvas.current; if (!at || !element?.clientWidth || !all?.length) { return; } const xs = all.map(place => at.x[place]); const ys = all.map(place => at.y[place]); const left = Math.min(...xs); const right = Math.max(...xs); const top = Math.min(...ys); const bottom = Math.max(...ys); fly({ x: (left + right) / 2, y: (top + bottom) / 2, zoom: Math.min(1.3, Math.max(FAR, Math.min((element.clientWidth - 150) / Math.max(1, right - left), (element.clientHeight - 150) / Math.max(1, bottom - top)))) }); }, [way]);

	const find = (event: { clientX: number; clientY: number }) => {
		const box = canvas.current!.getBoundingClientRect(); const at = layout.current; const { x, y, zoom } = camera.current; const px = (event.clientX - box.left - box.width / 2) / zoom + x; const py = (event.clientY - box.top - box.height / 2) / zoom + y; let index = -1; let close = 6 / Math.min(1, zoom);
		if (at) { for (let dot = 0; dot < at.x.length; dot++) { const away = Math.hypot(at.x[dot] - px, at.y[dot] - py) - at.size[dot] * dots * scaleOf(zoom) / zoom; if (away < close) { close = away; index = dot; } } } return { index: index < graph.nodes.length ? index : -1, x: px, y: py };
	};
	const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
		if (event.button) { return; } const element = event.currentTarget; element.setPointerCapture(event.pointerId); flight.current = undefined; const at = layout.current!; const start = find(event); const from = { x: event.clientX, y: event.clientY, camera: { ...camera.current } }; let moved = false;
		const move = (next: PointerEvent) => {
			moved ||= Math.hypot(next.clientX - from.x, next.clientY - from.y) > 4; if (!moved) { return; } camera.current.moved = true;
			if (start.index >= 0) { const now = find(next); at.x[start.index] = now.x; at.y[start.index] = now.y; at.held = start.index; at.version++; heat.current = Math.max(heat.current, .3); } else { camera.current = { zoom: from.camera.zoom, x: from.camera.x - (next.clientX - from.x) / from.camera.zoom, y: from.camera.y - (next.clientY - from.y) / from.camera.zoom, moved: true }; } draw.current();
		};
		const up = (next: PointerEvent) => {
			element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up); at.held = -1; if (moved || next.type !== 'pointerup') { return; } const node = graph.nodes[start.index];
			if (!node) { setOnly(undefined); onNothing?.(); } else if (next.shiftKey && onWay) { onWay(node); } else { onOpen(node, next.ctrlKey || next.metaKey); }
		};
		element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
	};
	const key = (event: React.KeyboardEvent) => {
		const step = 60 / camera.current.zoom; const { x, y, zoom } = flight.current?.to ?? camera.current; const go = (dx: number, dy: number) => fly({ x: x + dx * step, y: y + dy * step, zoom });
		switch (event.key) { case 'ArrowLeft': go(-1, 0); break; case 'ArrowRight': go(1, 0); break; case 'ArrowUp': go(0, -1); break; case 'ArrowDown': go(0, 1); break; case '+': case '=': zoomBy(1.3); break; case '-': zoomBy(1 / 1.3); break; case '0': { const to = whole(); if (to) { fly(to, false); } break; } case 'Escape': setOnly(undefined); onNothing?.(); break; default: return; } event.preventDefault();
	};
	const hovered = graph.nodes[over];
	return <div className="page-graph"><canvas ref={canvas} role="img" tabIndex={0} aria-label={`${label}: ${graph.nodes.length} items and ${graph.edges.length} links. Arrow keys move it, plus and minus zoom, 0 shows everything.`} style={{ cursor: over >= 0 ? 'pointer' : 'grab' }} onPointerDown={down} onKeyDown={key} onPointerMove={event => { if (!event.buttons) { const { index } = find(event); if (index !== over) { setOver(index); } } }} onPointerLeave={() => setOver(-1)}/>
		<div className="graph-tools"><button type="button" aria-label="Graph settings" title="Graph settings" aria-expanded={showing} onClick={onSettings}><SlidersHorizontal size={15}/></button><button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15}/></button><button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15}/></button><button type="button" aria-label="Fit" title="Show everything" onClick={() => { const to = whole(); if (to) { fly(to, false); } }}><Scan size={15}/></button></div>
		<ul ref={list} className="graph-legend" aria-label="Colours">{legend.map(({ look: item, count }) => <li key={item.label}><button type="button" aria-pressed={shownOnly === item.label} title={shownOnly === item.label ? 'Show all colours again' : `Only ${item.label}: ${count}`} onClick={() => setOnly(shownOnly === item.label ? undefined : item.label)}><i style={{ color: tone(item.colour, dark) }} className={item.ring ? 'is-ring' : item.square ? 'is-square' : undefined}/>{item.label}</button></li>)}</ul>{hovered && <p className="graph-name" role="status">{hovered.title}<small>{looks[over]?.label} · {hovered.links === 1 ? '1 link' : hovered.links + ' links'}</small></p>}</div>;
}
