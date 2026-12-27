/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Minus, Pause, Play, Plus, Scan, SlidersHorizontal, Type } from 'lucide-react';
import type { GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { GraphNode, PageGraph as Graph } from '../../../src/documents/pageViews.ts';
import { askew, between, ease, scaleOf, shortest, steepest, straight, View, wholeGraph, type Camera, type Morph, type Point } from './graphCamera.ts';
import { GraphLayout, type Forces } from './graphLayout.ts';
import { ALL_NAMES, GraphPainter, tone, type Look, type Scene } from './graphPainter.ts';

export type { Look } from './graphPainter.ts';
type Looks = Pick<GraphSettings, 'arrows' | 'names' | 'text' | 'dots' | 'lines' | 'deep' | 'turning'>;
interface Props {
	readonly graph: Graph; /** The item that is chosen. It has a ring, and its links stand out. */ readonly around?: string; /** Brings an item to the middle. A new object each time, also for the same one. */ readonly centre?: { readonly id: string };
	/** The items from one to another, by id. */ readonly way?: readonly string[];
	readonly look: (node: GraphNode) => Look; readonly forces: Forces; readonly settings: Looks; readonly onLooks: (next: Partial<Looks>) => void;
	readonly dark: boolean; readonly label: string; readonly showing: boolean; readonly onSettings: () => void; readonly onOpen: (node: GraphNode, beside: boolean) => void;
	/** Shift and a click, which asks for the way from the chosen item to this one. */ readonly onWay?: (node: GraphNode) => void; /** Escape, or a click on nothing. */ readonly onNothing?: () => void; /** More about an item, for the card beside it. */ readonly about?: (node: GraphNode) => ReactNode;
}

const LEAST = .02; const FAR = .02; const CLOSE = 14; /** How close a double click goes. */ const NEARBY = 3; /** What a frame may spend on moving the dots. */ const FRAME_MS = 9; /** What the first picture may wait for. */ const START_MS = 140; const FLY_MS = 320; const MORPH_MS = 750; const SETTLED_MS = 160; /** Radians in a second. */ const TURNING = .16;
const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; const limited = (zoom: number) => Math.min(CLOSE, Math.max(FAR, zoom));
const titles = [{ names: 0, said: 'off' }, { names: 1, said: 'the main ones' }, { names: ALL_NAMES, said: 'all' }] as const;
interface Flight { readonly from: Camera; readonly to: Camera; readonly start: number; readonly time: number }

/** Items as dots and links as lines, flat or in depth. Drag to move or turn, scroll to zoom, click to choose. */
export function PageGraph({ graph, around, centre, way, look, forces, settings, onLooks, dark, label, showing, onSettings, onOpen, onWay, onNothing, about }: Props) {
	const canvas = useRef<HTMLCanvasElement>(null); const list = useRef<HTMLUListElement>(null); const card = useRef<HTMLDivElement>(null); const layout = useRef<GraphLayout>(undefined); const painter = useRef<GraphPainter>(undefined); painter.current ??= new GraphPainter(); const view = useRef<View>(undefined); view.current ??= new View();
	/** Until somebody moves the picture, it keeps everything in view. */ const moved = useRef(false); const camera = useRef<Camera>({ x: 0, y: 0, z: 0, zoom: 1, ...(settings.deep ? askew : straight) }); const flight = useRef<Flight>(undefined); const morph = useRef<Omit<Morph, 'part'> & { readonly start: number }>(undefined);
	const heat = useRef(0); const held = useRef(false); /** When the camera was moved by hand last. */ const touched = useRef(-Infinity); const calm = useRef<ReturnType<typeof setTimeout>>(undefined); const draw = useRef<() => void>(() => undefined); const [over, setOver] = useState(-1); const [only, setOnly] = useState<string>(); const { arrows, names, text, dots, lines, deep } = settings; const turning = deep && settings.turning;
	const near = useMemo(() => { const out = graph.nodes.map(() => new Set<number>()); for (const [a, b] of graph.edges) { out[a].add(b); out[b].add(a); } return out; }, [graph]); const looks = useMemo(() => graph.nodes.map(look), [graph, look]);
	const legend = useMemo(() => { const counts = new Map<string, { look: Look; count: number }>(); for (const item of looks) { const held = counts.get(item.label); if (held) { held.count++; } else { counts.set(item.label, { look: item, count: 1 }); } } return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12); }, [looks]);
	// A colour that is not in the picture any more would leave all of it faint.
	const shownOnly = legend.some(item => item.look.label === only) ? only : undefined;

	/** Where the camera has to be to show everything, with room for the names, the buttons on the right and the colours below. */
	const whole = (from: Pick<Camera, 'turn' | 'tilt'> = camera.current): Camera | undefined => {
		const element = canvas.current; const at = layout.current; if (!element?.clientWidth || !at) { return undefined; } const { clientWidth: wide, clientHeight: high } = element;
		return wholeGraph(at, wide, high, { side: Math.min(48, wide * .13), right: wide > 220 ? 30 : 0, above: Math.min(graph.areas?.length ? 40 : 22, high * .13), below: Math.min(high * .35, (list.current?.offsetHeight ?? 40) + 32) }, from, [FAR, 1.5]);
	};
	const fit = () => { const to = whole(); if (to) { camera.current = to; moved.current = false; } };
	/** A short move, so that the eye can follow it. */
	const fly = (to: Camera, byHand = true, time = FLY_MS) => { if (isCalm()) { camera.current = to; flight.current = undefined; } else { const from = { ...camera.current, turn: to.turn + shortest(camera.current.turn - to.turn) }; flight.current = { from, to, start: performance.now(), time }; } moved.current = byHand; draw.current(); };
	const aim = () => flight.current?.to ?? camera.current; const zoomBy = (by: number) => { const now = aim(); fly({ ...now, zoom: limited(now.zoom * by) }); }; const placeOf = (at: number): Point => { const { x, y, z } = layout.current!; return { x: x[at], y: y[at], z: z[at] }; };
	const showAll = () => { const to = whole(deep ? askew : straight); if (to) { fly(to, false); } };

	useEffect(() => {
		const before = layout.current; const other = !!before && before.deep !== deep; const now = new GraphLayout(graph, other ? undefined : before, around, deep); layout.current = now; const all = now.fresh === graph.nodes.length; setOver(-1); if (all && !other) { moved.current = false; flight.current = undefined; }
		heat.current = Math.max(heat.current, now.fresh ? all ? 1 : .5 : .12);
		// The first picture is nearly at rest already, as far as that is quick. The rest happens before your eyes.
		if (now.fresh > 3 || isCalm()) { const start = performance.now(); const limit = isCalm() ? START_MS * 4 : START_MS; for (let step = 0; step < 220 && performance.now() - start < limit; step++) { now.step(heat.current, forces); heat.current *= .98; } if (isCalm()) { heat.current = 0; } }
		if (other) {
			// The dots go from their old places to the new ones, so that the eye can follow what became of each.
			const from = { x: now.x.slice(), y: now.y.slice(), z: now.z.slice() }; graph.nodes.forEach((node, at) => { const place = before.placeOf(node.id); if (place >= 0) { from.x[at] = before.x[place]; from.y[at] = before.y[place]; from.z[at] = before.z[place]; } });
			if (!isCalm()) { morph.current = { ...from, start: performance.now() }; } const to = whole(deep ? askew : straight); if (to) { fly(to, false, MORPH_MS); }
		} else if (!moved.current && !flight.current) { if (!before) { camera.current = { ...camera.current, ...(deep ? askew : straight) }; } fit(); } draw.current();
	}, [graph, deep]);
	const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } heat.current = 1; draw.current(); }, [forces]);

	useEffect(() => {
		const element = canvas.current!; const context = element.getContext('2d')!; let frame = 0; let alive = true; let last = 0; const seen = view.current!;
		const scene = (moving: boolean): Scene => { const at = layout.current!; return { graph, layout: at, looks, near, over, chosen: around === undefined ? -1 : at.placeOf(around), ...(way ? { way: way.map(id => at.placeOf(id)).filter(place => place >= 0) } : {}), ...(shownOnly === undefined ? {} : { only: shownOnly }), arrows, names, text, dots, lines, dark, moving }; };
		const paint = (now: number) => {
			frame = 0; const at = layout.current; if (!alive || !at || at.graph !== graph) { return; } const ratio = devicePixelRatio || 1; const wide = element.clientWidth; const high = element.clientHeight; if (!wide || !high) { return; }
			if (element.width !== Math.round(wide * ratio) || element.height !== Math.round(high * ratio)) { element.width = Math.round(wide * ratio); element.height = Math.round(high * ratio); }
			if (heat.current > LEAST) { const start = performance.now(); do { at.step(heat.current, forces); heat.current *= .97; } while (heat.current > LEAST && performance.now() - start < FRAME_MS / 2); if (!moved.current && !flight.current) { fit(); } }
			if (flight.current) { const { from, to, start, time } = flight.current; const part = Math.min(1, Math.max(0, now - start) / time); camera.current = between(from, to, ease(part)); if (part === 1) { flight.current = undefined; } }
			// It stands still while somebody points at something or drags it.
			else if (turning && over < 0 && !held.current) { camera.current = { ...camera.current, turn: camera.current.turn + Math.min(100, now - (last || now)) / 1000 * TURNING }; } last = now;
			let from: Morph | undefined; if (morph.current) { const part = Math.min(1, Math.max(0, now - morph.current.start) / MORPH_MS); if (part === 1) { morph.current = undefined; } else { from = { ...morph.current, part: ease(part) }; } }
			seen.look(camera.current, wide, high).project(at, from); const style = getComputedStyle(element); const colour = (name: string, other: string) => style.getPropertyValue(name).trim() || other;
			const goesOn = heat.current > LEAST || !!flight.current || !!morph.current || turning && over < 0; const byHand = performance.now() - touched.current < SETTLED_MS;
			painter.current!.paint(context, scene(goesOn || byHand), seen, ratio, { text: colour('--text', dark ? '#eee' : '#222'), muted: colour('--muted', '#888'), back: colour('--canvas', dark ? '#1a1b26' : '#fff'), chosen: dark ? '#ff3d71' : '#e0134f' });
			if (card.current && over >= 0 && seen.zoom[over]) {
				const box = card.current; const radius = at.size[over] * dots * scaleOf(seen.zoom[over]) + 14; let least = seen.x[over] - radius; let most = seen.x[over] + radius; const own = [least, most];
				// Beside everything it is linked to, where there is room for that.
				for (const other of near[over]) { if (seen.zoom[other] && Math.abs(seen.y[other] - seen.y[over]) < box.offsetHeight) { least = Math.min(least, seen.x[other] - 50); most = Math.max(most, seen.x[other] + 50); } }
				const left = most + box.offsetWidth < wide - 90 ? most : least - box.offsetWidth > 8 ? least - box.offsetWidth : own[1] + box.offsetWidth < wide - 8 ? own[1] : own[0] - box.offsetWidth; box.style.translate = `${Math.max(8, Math.min(wide - box.offsetWidth - 8, left))}px ${Math.max(8, Math.min(high - box.offsetHeight - 8, seen.y[over] - box.offsetHeight / 2))}px`;
			}
			// Once it stands still it is drawn once more, with all it has.
			clearTimeout(calm.current); if (goesOn) { frame = requestAnimationFrame(paint); } else if (byHand) { calm.current = setTimeout(() => draw.current(), SETTLED_MS); }
		};
		draw.current = () => { if (!frame && alive) { frame = requestAnimationFrame(paint); } }; draw.current();
		const watch = new ResizeObserver(() => { if (!moved.current && !flight.current) { fit(); } draw.current(); }); watch.observe(element);
		const wheel = (event: WheelEvent) => {
			event.preventDefault(); flight.current = undefined; const box = element.getBoundingClientRect(); const now = seen.look(camera.current, box.width, box.height); const next = limited(now.camera.zoom * Math.exp(-event.deltaY * (event.ctrlKey ? .008 : .0015)));
			// In depth the camera goes towards the dot under the pointer, however far away that is.
			camera.current = now.zoomed(next, deep && over >= 0 && next > now.camera.zoom ? placeOf(over) : now.under(event.clientX - box.left, event.clientY - box.top)); moved.current = true; touched.current = performance.now(); draw.current();
		};
		element.addEventListener('wheel', wheel, { passive: false }); return () => { alive = false; clearTimeout(calm.current); cancelAnimationFrame(frame); watch.disconnect(); element.removeEventListener('wheel', wheel); };
	}, [graph, over, dark, around, way, near, looks, shownOnly, forces, arrows, names, text, dots, lines, deep, turning]);
	useEffect(() => { const at = centre ? layout.current?.placeOf(centre.id) ?? -1 : -1; if (at >= 0) { const now = aim(); fly({ ...now, ...placeOf(at), zoom: Math.max(1, now.zoom) }); } }, [centre]);
	// All of a way has to be in view.
	useEffect(() => {
		const at = layout.current; const all = way?.map(id => at?.placeOf(id) ?? -1).filter(place => place >= 0); const element = canvas.current; if (!at || !element?.clientWidth || !all?.length) { return; } const now = aim(); const { clientWidth: wide, clientHeight: high } = element; const middle = (values: Float32Array) => { const own = all.map(place => values[place]); return (Math.min(...own) + Math.max(...own)) / 2; };
		const to = { ...now, x: middle(at.x), y: middle(at.y), z: middle(at.z), zoom: 1 }; const seen = new View().look(to, wide, high); const points = all.flatMap(place => seen.point(placeOf(place)) ?? []); const far = (key: 'x' | 'y', half: number) => Math.max(1, ...points.map(point => Math.abs(point[key] - half))); fly({ ...to, zoom: Math.min(1.3, Math.max(FAR, Math.min((wide / 2 - 75) / far('x', wide / 2), (high / 2 - 75) / far('y', high / 2)))) });
	}, [way]);

	/** The dot under the pointer. Of several, the one in front. */
	const find = (event: { clientX: number; clientY: number }) => {
		const box = canvas.current!.getBoundingClientRect(); const at = layout.current; const seen = view.current!; const px = event.clientX - box.left; const py = event.clientY - box.top; let index = -1; let close = 6; let front = Infinity; if (!at || seen.x.length !== at.x.length || at.graph !== graph) { return -1; }
		for (let dot = 0; dot < at.x.length; dot++) { if (!seen.zoom[dot]) { continue; } const away = Math.max(0, Math.hypot(seen.x[dot] - px, seen.y[dot] - py) - at.size[dot] * dots * scaleOf(seen.zoom[dot])); if (away < close || away === close && seen.depth[dot] < front) { close = away; front = seen.depth[dot]; index = dot; } } return index;
	};
	const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
		if (event.button > 2) { return; } const element = event.currentTarget; element.setPointerCapture(event.pointerId); flight.current = undefined; held.current = true; const at = layout.current!; const index = event.button ? -1 : find(event); const start = { ...camera.current }; const from = { x: event.clientX, y: event.clientY }; const seen = view.current!; const depth = index >= 0 ? seen.depth[index] : 0; let dragged = false; const slides = !deep || event.button > 0 || event.shiftKey;
		const move = (next: PointerEvent) => {
			const dx = next.clientX - from.x; const dy = next.clientY - from.y; dragged ||= Math.hypot(dx, dy) > 4; if (!dragged) { return; } moved.current = true; touched.current = performance.now();
			if (index >= 0) { const box = element.getBoundingClientRect(); const to = seen.under(next.clientX - box.left, next.clientY - box.top, depth); at.x[index] = to.x; at.y[index] = to.y; at.z[index] = deep ? to.z : 0; at.held = index; at.version++; heat.current = Math.max(heat.current, .3); }
			else if (slides) { const step = new View().look(start, 1, 1).along(-dx / start.zoom, -dy / start.zoom); camera.current = { ...start, x: start.x + step.x, y: start.y + step.y, z: start.z + step.z }; } else { camera.current = { ...start, turn: start.turn - dx * .006, tilt: Math.max(-steepest, Math.min(steepest, start.tilt + dy * .006)) }; } draw.current();
		};
		const up = (next: PointerEvent) => {
			element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up); at.held = -1; held.current = false; draw.current(); if (dragged || next.type !== 'pointerup' || next.button) { return; } const node = graph.nodes[index];
			if (!node) { setOnly(undefined); onNothing?.(); } else if (next.shiftKey && onWay) { onWay(node); } else { onOpen(node, next.ctrlKey || next.metaKey); }
		};
		element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
	};
	const goTo = (event: { clientX: number; clientY: number }) => { const index = find(event); if (index >= 0) { const now = aim(); fly({ ...now, ...placeOf(index), zoom: Math.max(NEARBY, now.zoom) }); } };
	const nextTitles = titles[(titles.findIndex(item => item.names === (names <= 0 ? 0 : names >= ALL_NAMES ? ALL_NAMES : 1)) + 1) % titles.length]; const titlesNow = names <= 0 ? 'off' : names >= ALL_NAMES ? 'all' : 'the main ones';
	const key = (event: React.KeyboardEvent) => {
		const now = aim(); const go = (dx: number, dy: number) => { if (deep && !event.shiftKey) { fly({ ...now, turn: now.turn + dx * .2, tilt: Math.max(-steepest, Math.min(steepest, now.tilt - dy * .2)) }); return; } const step = new View().look(now, 1, 1).along(dx * 60 / now.zoom, dy * 60 / now.zoom); fly({ ...now, x: now.x + step.x, y: now.y + step.y, z: now.z + step.z }); };
		switch (event.key) { case 'ArrowLeft': go(-1, 0); break; case 'ArrowRight': go(1, 0); break; case 'ArrowUp': go(0, -1); break; case 'ArrowDown': go(0, 1); break; case '+': case '=': zoomBy(1.3); break; case '-': zoomBy(1 / 1.3); break; case '0': showAll(); break; case 't': onLooks({ names: nextTitles.names }); break; case '2': onLooks({ deep: false }); break; case '3': onLooks({ deep: true }); break; case 'Escape': setOnly(undefined); onNothing?.(); break; default: return; } event.preventDefault();
	};
	const hovered = graph.nodes[over]; const hint = deep ? 'Arrow keys turn it, with Shift they move it' : 'Arrow keys move it';
	return <div className="page-graph"><canvas ref={canvas} role="img" tabIndex={0} aria-label={`${label}: ${graph.nodes.length} items and ${graph.edges.length} links. ${hint}, plus and minus zoom, 0 shows everything, T changes the titles, 2 and 3 change the view.`} style={{ cursor: over >= 0 ? 'pointer' : 'grab' }} onPointerDown={down} onKeyDown={key} onContextMenu={event => event.preventDefault()} onDoubleClick={goTo} onPointerMove={event => { if (!event.buttons) { const index = find(event); if (index !== over) { setOver(index); } } }} onPointerLeave={event => { if (!event.buttons) { setOver(-1); } }}/>
		<div className="graph-views" role="group" aria-label="View"><button type="button" aria-pressed={!deep} title="Flat (2)" onClick={() => onLooks({ deep: false })}>2D</button><button type="button" aria-pressed={deep} title="In depth, to turn around (3)" onClick={() => onLooks({ deep: true })}>3D</button></div>
		<div className="graph-tools"><button type="button" aria-label="Graph settings" title="Graph settings" aria-expanded={showing} onClick={onSettings}><SlidersHorizontal size={15}/></button><button type="button" aria-label="Zoom in" title="Zoom in (+). Double-click an item to go close to it." onClick={() => zoomBy(1.5)}><Plus size={15}/></button><button type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomBy(1 / 1.5)}><Minus size={15}/></button><button type="button" aria-label="Fit" title="Show everything (0)" onClick={showAll}><Scan size={15}/></button>
			<button type="button" className={names <= 0 ? 'is-off' : names >= ALL_NAMES ? 'is-on' : undefined} aria-label={`Titles: ${titlesNow}`} title={`Titles: ${titlesNow}. Click for ${nextTitles.said} (T).`} onClick={() => onLooks({ names: nextTitles.names })}><Type size={15}/></button>
			{deep && <button type="button" className={settings.turning ? 'is-on' : undefined} aria-pressed={settings.turning} aria-label="Turn slowly" title={settings.turning ? 'Stop turning' : 'Turn slowly'} onClick={() => onLooks({ turning: !settings.turning })}>{settings.turning ? <Pause size={15}/> : <Play size={15}/>}</button>}</div>
		<ul ref={list} className="graph-legend" aria-label="Colours">{legend.map(({ look: item, count }) => <li key={item.label}><button type="button" aria-pressed={shownOnly === item.label} title={shownOnly === item.label ? 'Show all colours again' : `Only ${item.label}: ${count}`} onClick={() => setOnly(shownOnly === item.label ? undefined : item.label)}><i style={{ color: tone(item.colour, dark) }} className={item.ring ? 'is-ring' : item.square ? 'is-square' : undefined}/>{item.label}</button></li>)}</ul>
		{hovered && <div ref={card} className="graph-card" role="status"><small style={{ color: tone(looks[over]?.colour ?? '', dark) }}>{looks[over]?.label}</small><b>{hovered.title}</b><span>{hovered.links === 1 ? '1 link' : hovered.links + ' links'}</span>{about?.(hovered)}</div>}</div>;
}
