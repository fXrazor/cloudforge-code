/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Minus, Pause, Play, Plus, Scan, SlidersHorizontal, Type } from 'lucide-react';
import type { GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { GraphNode, PageGraph as Graph } from '../../../src/documents/pageViews.ts';
import { askew, between, EYE, ease, shortest, steepest, straight, View, wholeGraph, type Camera, type Morph, type Point } from './graphCamera.ts';
import { GraphLayout, type Forces } from './graphLayout.ts';
import { drawMap, mapAt } from './graphMap.ts';
import { ALL_NAMES, GraphPainter, tone, type Look, type Mark, type Scene } from './graphPainter.ts';

export type { Look } from './graphPainter.ts';
type Looks = Pick<GraphSettings, 'arrows' | 'names' | 'text' | 'dots' | 'lines' | 'deep' | 'turning' | 'flow'>;
interface Props {
	readonly graph: Graph; /** The item that is chosen. It has a ring, and its links stand out. */ readonly around?: string; /** Brings an item to the middle. A new object each time, also for the same one. */ readonly centre?: { readonly id: string };
	/** The items from one to another, by id. */ readonly way?: readonly string[];
	readonly look: (node: GraphNode) => Look; readonly forces: Forces; readonly settings: Looks; readonly onLooks: (next: Partial<Looks>) => void;
	readonly dark: boolean; readonly label: string; readonly showing: boolean; readonly onSettings: () => void; readonly onOpen: (node: GraphNode, beside: boolean) => void;
	/** Shift and a click, which asks for the way from the chosen item to this one. */ readonly onWay?: (node: GraphNode) => void; /** Escape, or a click on nothing. */ readonly onNothing?: () => void; /** One section of the graph, by the ids of its items: the picture goes there and the rest is faint. */ readonly within?: { readonly ids: readonly string[]; readonly area?: number; /** The items were picked one by one, for this reason. The picture only goes there again for another reason. */ readonly picked?: string };
	/** What is wrong with an item. */ readonly mark?: (node: GraphNode) => Mark | undefined; /** A click on the name of an area, or on the map. */ readonly onArea?: (area: number) => void; /** More about an item, for the card beside it. */ readonly about?: (node: GraphNode) => ReactNode;
	/** What can be done with an item, as buttons on its card. The card of the chosen item then stays. */ readonly actions?: (node: GraphNode) => ReactNode;
}

/** The class of a mark beside a name, in the shape the item has in the picture. */ export const markOf = (look: Look) => look.sheet ? 'is-sheet' : look.square ? 'is-square' : undefined;
const LEAST = .02; /** How far one flies in a second with a key held, as a share of the way to what is looked at. */ const FLYING = 1.1; const LIGHT_MS = 30; const SHINE_MS = 170; const HINT_MS = 7000; /** How long the pointer may be on its way from an item to its card. */ const REACH_MS = 700; const REST_MS = 220; /** How far from its item a card may be to leave the links free. */ const ASIDE = 110; const DEEP_FLY_MS = 750; const MAP = { wide: 150, high: 108 }; const FAR = .02; const CLOSE = 14; /** How close a double click goes. */ const NEARBY = 3; /** What a frame may spend on moving the dots. */ const FRAME_MS = 9; /** What the first picture may wait for. */ const START_MS = 140; const FLY_MS = 320; const MORPH_MS = 750; const SETTLED_MS = 160; /** Radians in a second. */ const TURNING = .16;
const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; const limited = (zoom: number) => Math.min(CLOSE, Math.max(FAR, zoom));
const titles = [{ names: 0, said: 'off' }, { names: 1, said: 'the main ones' }, { names: ALL_NAMES, said: 'all' }] as const;
interface Flight { readonly from: Camera; readonly to: Camera; readonly start: number; readonly time: number }

/** Items as dots and links as lines, flat or in depth. Drag to move or turn, scroll to zoom, click to choose. */
export function PageGraph({ graph, around, centre, way, look, forces, settings, onLooks, dark, label, showing, onSettings, onOpen, onWay, onNothing, within, mark, onArea, about, actions }: Props) {
	const canvas = useRef<HTMLCanvasElement>(null); const flow = useRef<HTMLCanvasElement>(null); const map = useRef<HTMLCanvasElement>(null); const list = useRef<HTMLUListElement>(null); const card = useRef<HTMLDivElement>(null); const layout = useRef<GraphLayout>(undefined); const painter = useRef<GraphPainter>(undefined); painter.current ??= new GraphPainter(); const view = useRef<View>(undefined); view.current ??= new View();
	/** Until somebody moves the picture, it keeps everything in view. */ const moved = useRef(false); const camera = useRef<Camera>({ x: 0, y: 0, z: 0, zoom: 1, ...(settings.deep ? askew : straight) }); const flight = useRef<Flight>(undefined); const morph = useRef<Omit<Morph, 'part'> & { readonly start: number }>(undefined);
	/** What the wheel still has to give, so that it is one movement and not many steps. */ const glide = useRef({ by: 0, x: 0, y: 0 }); /** Keys that are held down to fly. */ const keys = useRef(new Set<string>()); const speed = useRef({ x: 0, y: 0, z: 0 }); const shine = useRef(0); const [overArea, setOverArea] = useState(-1); const [hint, setHint] = useState(false);
	const heat = useRef(0); const held = useRef(false); /** When the camera was moved by hand last. */ const touched = useRef(-Infinity); const calm = useRef<ReturnType<typeof setTimeout>>(undefined); const draw = useRef<() => void>(() => undefined); const [over, setOver] = useState(-1); const [only, setOnly] = useState<string>(); const { arrows, names, text, dots, lines, deep, flow: flowing } = settings; const turning = deep && settings.turning; const point = (index: number) => { clearTimeout(reach.current.timer); reach.current.since = 0; if (index !== over) { shine.current = performance.now(); setOver(index); } };
	/** The pointer on its way to the card, whose buttons it may want. */ const reach = useRef<{ since: number; away: number; timer?: ReturnType<typeof setTimeout> }>({ since: 0, away: Infinity }); /** The chosen item whose card stays, until the card is closed or something else is chosen. */ const [pinned, setPinned] = useState<string>(); const carded = over >= 0 ? over : actions && pinned !== undefined && pinned === around && !way ? graph.nodes.findIndex(node => node.id === pinned) : -1;
	useEffect(() => () => clearTimeout(reach.current.timer), []);
	const near = useMemo(() => { const out = graph.nodes.map(() => new Set<number>()); for (const [a, b] of graph.edges) { out[a].add(b); out[b].add(a); } return out; }, [graph]); const looks = useMemo(() => graph.nodes.map(look), [graph, look]);
	const marks = useMemo(() => new Map(mark ? graph.nodes.flatMap((node, at) => { const own = mark(node); return own ? [[at, own] as const] : []; }) : []), [graph, mark]);
	const legend = useMemo(() => { const counts = new Map<string, { look: Look; count: number }>(); for (const item of looks) { const held = counts.get(item.label); if (held) { held.count++; } else { counts.set(item.label, { look: item, count: 1 }); } } return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12); }, [looks]);
	// A colour that is not in the picture any more would leave all of it faint.
	const shownOnly = legend.some(item => item.look.label === only) ? only : undefined;

	/** Where the camera has to be to show everything, with room for the names, the buttons on the right and the colours below. */
	const whole = (from: Pick<Camera, 'turn' | 'tilt'> = camera.current): Camera | undefined => {
		const element = canvas.current; const at = layout.current; if (!element?.clientWidth || !at) { return undefined; } const { clientWidth: wide, clientHeight: high } = element;
		return wholeGraph(at, wide, high, { side: Math.min(48, wide * .13), right: wide > 220 ? 30 : 0, above: Math.min(graph.areas?.length ? 40 : 22, high * .13) + (mark && wide < 420 && high >= 230 ? Math.min(64, high * .18) : 0), below: Math.min(high * .35, (list.current?.offsetHeight ?? 40) + 32) }, from, [FAR, 1.5]);
	};
	const fit = () => { const to = whole(); if (to) { camera.current = to; moved.current = false; } };
	/** A short move, so that the eye can follow it. */
	const fly = (to: Camera, byHand = true, time = deep ? DEEP_FLY_MS : FLY_MS) => { glide.current.by = 0; if (isCalm()) { camera.current = to; flight.current = undefined; } else { const from = { ...camera.current, turn: to.turn + shortest(camera.current.turn - to.turn) }; flight.current = { from, to, start: performance.now(), time }; } moved.current = byHand; draw.current(); };
	const aim = () => flight.current?.to ?? camera.current; const zoomBy = (by: number) => { const now = aim(); fly({ ...now, zoom: limited(now.zoom * by) }); }; const placeOf = (at: number): Point => { const { x, y, z } = layout.current!; return { x: x[at], y: y[at], z: z[at] }; };
	/** All of some dots in view, near enough to read them. */
	const flyTo = (all: readonly number[], closest: number) => {
		const at = layout.current; const element = canvas.current; if (!at || !element?.clientWidth || !all.length) { return; } const now = aim(); const { clientWidth: wide, clientHeight: high } = element; const middle = (values: Float32Array) => { let least = Infinity; let most = -Infinity; for (const place of all) { least = Math.min(least, values[place]); most = Math.max(most, values[place]); } return (least + most) / 2; };
		const to = { ...now, x: middle(at.x), y: middle(at.y), z: middle(at.z), zoom: 1 }; if (deep) { const size = all.reduce((most, place) => Math.max(most, Math.hypot(at.x[place] - to.x, at.y[place] - to.y, at.z[place] - to.z) + at.size[place]), 1); fly({ ...to, zoom: Math.min(closest * 1.5, EYE / (size * Math.sqrt(1 + (EYE / Math.max(60, Math.min(wide, high) / 2 - 40)) ** 2))) }); return; }
		const seen = new View().look(to, wide, high); const points = all.flatMap(place => seen.point(placeOf(place)) ?? []); const far = (key: 'x' | 'y', half: number) => points.reduce((most, point) => Math.max(most, Math.abs(point[key] - half)), 1); fly({ ...to, zoom: Math.min(closest, Math.max(FAR, Math.min((wide / 2 - 75) / far('x', wide / 2), (high / 2 - 75) / far('y', high / 2)))) });
	};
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
		const element = canvas.current!; const context = element.getContext('2d')!; let frame = 0; let idle = 0; let lastLight = 0; let watched = document.hasFocus(); let alive = true; const inside = within ? new Set(placesOf(within.ids)) : undefined; let last = 0; const seen = view.current!;
		const scene = (moving: boolean): Scene => { const at = layout.current!; return { graph, layout: at, looks, near, over, chosen: around === undefined ? -1 : at.placeOf(around), ...(way ? { way: way.map(id => at.placeOf(id)).filter(place => place >= 0) } : {}), ...(shownOnly === undefined ? {} : { only: shownOnly }), ...(inside ? { within: inside, picked: within?.picked !== undefined } : {}), marks, shine: Math.min(1, (performance.now() - shine.current) / SHINE_MS), arrows, names, text, dots, lines, dark, moving }; };
		const paint = (now: number) => {
			frame = 0; const at = layout.current; if (!alive || !at || at.graph !== graph) { return; } const ratio = devicePixelRatio || 1; const wide = element.clientWidth; const high = element.clientHeight; if (!wide || !high) { return; }
			if (element.width !== Math.round(wide * ratio) || element.height !== Math.round(high * ratio)) { element.width = Math.round(wide * ratio); element.height = Math.round(high * ratio); }
			if (heat.current > LEAST) { const start = performance.now(); do { at.step(heat.current, forces); heat.current *= .97; } while (heat.current > LEAST && performance.now() - start < FRAME_MS / 2); if (!moved.current && !flight.current) { fit(); } }
			if (flight.current) { const { from, to, start, time } = flight.current; const part = Math.min(1, Math.max(0, now - start) / time); camera.current = between(from, to, ease(part)); if (part === 1) { flight.current = undefined; } }
			
			const passed = Math.min(60, last && now > last ? now - last : 16) / 1000; last = now;
			if (!flight.current && turning && over < 0 && !held.current) { camera.current = { ...camera.current, turn: camera.current.turn + passed * TURNING }; }
			const { current: gliding } = glide; if (gliding.by && !flight.current) {
				const take = Math.abs(gliding.by) < .004 || isCalm() ? gliding.by : gliding.by * (1 - Math.exp(-passed / .085)); gliding.by -= take; const from = seen.look(camera.current, wide, high); touched.current = now;
				camera.current = deep ? from.flown(take, gliding.x, gliding.y, FAR) : from.zoomed(limited(from.camera.zoom * Math.exp(take)), from.under(gliding.x, gliding.y));
			}
			// Keys that are held fly. It starts and stops softly.
			const { current: pressed } = keys; const { current: moving } = speed; const pressing = (one: string, other: string) => (pressed.has(one) ? 1 : 0) - (pressed.has(other) ? 1 : 0); const fast = pressed.has('shift') ? 2.5 : 1; const soft = 1 - Math.exp(-passed / .11);
			for (const [axis, wanted] of [['x', pressing('d', 'a')], ['y', pressing('q', 'e')], ['z', pressing('w', 's')]] as const) { moving[axis] += (wanted * fast - moving[axis]) * soft; if (!wanted && Math.abs(moving[axis]) < .01) { moving[axis] = 0; } }
			const flies = !!(moving.x || moving.y || moving.z) && !flight.current; if (flies) {
				moved.current = true; touched.current = now; const from = seen.look(camera.current, wide, high); const next = deep ? from.flown(moving.z * passed * FLYING, wide / 2, high / 2, FAR) : from.zoomed(limited(from.camera.zoom * Math.exp(moving.z * passed * FLYING)), camera.current);
				const pace = (deep ? Math.max(260, EYE / next.zoom) : 700 / next.zoom) * passed * .8; const step = from.along(moving.x * pace, moving.y * pace); camera.current = { ...next, x: next.x + step.x, y: next.y + step.y, z: next.z + step.z };
			}
			let from: Morph | undefined; if (morph.current) { const part = Math.min(1, Math.max(0, now - morph.current.start) / MORPH_MS); if (part === 1) { morph.current = undefined; } else { from = { ...morph.current, part: ease(part) }; } }
			seen.real = from ? deep ? from.part : 1 - from.part : deep ? 1 : 0; seen.look(camera.current, wide, high).project(at, from); const style = getComputedStyle(element); const colour = (name: string, other: string) => style.getPropertyValue(name).trim() || other;
			const goesOn = heat.current > LEAST || !!flight.current || !!morph.current || turning && over < 0 && watched || !!glide.current.by || flies || now - shine.current < SHINE_MS; const byHand = performance.now() - touched.current < SETTLED_MS;
			const colours = { text: colour('--text', dark ? '#eee' : '#222'), muted: colour('--muted', '#888'), back: colour('--canvas', dark ? '#1a1b26' : '#fff'), chosen: dark ? '#ff3d71' : '#e0134f' }; const shown = scene(goesOn || byHand); painter.current!.paint(context, shown, seen, ratio, colours);
			const above = flow.current; const light = above?.getContext('2d'); if (above && light) {
				if (above.width !== element.width || above.height !== element.height) { above.width = element.width; above.height = element.height; }
				// The lights go on while nothing else moves. Without somebody at this window they rest.
				const lit = flowing && !isCalm() && !morph.current && (deep || over >= 0 || around !== undefined || !!way?.length); const run = (now: number) => { idle = 0; if (!alive || !watched) { return; } if (now - lastLight >= LIGHT_MS) { lastLight = now; painter.current!.lights(light, shown, seen, ratio, colours, now); } idle = requestAnimationFrame(run); };
				cancelAnimationFrame(idle); idle = 0; if (lit) { lastLight = now; painter.current!.lights(light, shown, seen, ratio, colours, now); if (!goesOn) { idle = requestAnimationFrame(run); } } else { light.clearRect(0, 0, above.width, above.height); }
			}
			const small = map.current; const ground = small?.getContext('2d'); if (small && ground) { const { wide, high } = MAP; if (small.width !== Math.round(wide * ratio) || small.height !== Math.round(high * ratio)) { small.width = Math.round(wide * ratio); small.height = Math.round(high * ratio); } drawMap(ground, painter.current!.areas, seen, wide, high, ratio, { text: colours.text, mark: colour('--accent', '#8b5cf6'), chosen: overArea >= 0 ? overArea : within?.area ?? -1 }); }
			if (card.current && carded >= 0) { const inView = !!seen.zoom[carded] && seen.x[carded] > -20 && seen.x[carded] < wide + 20 && seen.y[carded] > -20 && seen.y[carded] < high + 20; card.current.style.visibility = inView && !morph.current ? 'visible' : 'hidden'; }
			if (card.current && carded >= 0 && seen.zoom[carded]) {
				const box = card.current; const radius = at.size[carded] * dots * seen.scale(seen.zoom[carded]) + 14; let least = seen.x[carded] - radius; let most = seen.x[carded] + radius; const own = [least, most]; const [closest, furthest] = actions ? [least - ASIDE, most + ASIDE] : [-Infinity, Infinity];
				// Beside everything it is linked to, where there is room for that.
				for (const other of near[carded]) { if (seen.zoom[other] && Math.abs(seen.y[other] - seen.y[carded]) < box.offsetHeight) { least = Math.max(closest, Math.min(least, seen.x[other] - 50)); most = Math.min(furthest, Math.max(most, seen.x[other] + 50)); } }
				const { offsetWidth: across, offsetHeight: tall } = box; const within = (value: number, most: number) => Math.max(8, Math.min(most - 8, value)); const left = [[most, wide - 90], [least - across, wide], [own[1], wide - 8], [own[0] - across, wide]].find(([start, end]) => start >= 8 && start + across < end)?.[0];
				// In a narrow pane there is only room above or below, and the item itself has to stay free.
				const below = seen.y[carded] + radius; const top = left !== undefined ? seen.y[carded] - tall / 2 : below + tall < high - 8 || below + tall - high < tall + radius - seen.y[carded] ? below : seen.y[carded] - radius - tall;
				box.style.translate = `${within(left ?? seen.x[carded] - across / 2, wide - across)}px ${left === undefined ? top : within(top, high - tall)}px`;
			}
			// Once it stands still it is drawn once more, with all it has.
			clearTimeout(calm.current); if (goesOn) { frame = requestAnimationFrame(paint); } else if (byHand) { calm.current = setTimeout(() => draw.current(), SETTLED_MS); }
		};
		draw.current = () => { if (!frame && alive) { frame = requestAnimationFrame(paint); } }; draw.current();
		const watch = new ResizeObserver(() => { if (!moved.current && !flight.current) { fit(); } draw.current(); }); watch.observe(element);
		const wheel = (event: WheelEvent) => {
			event.preventDefault(); flight.current = undefined; const box = element.getBoundingClientRect(); const by = -event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? .008 : .0015); const { current: gliding } = glide;
			// In depth one flies towards the pointer, past what is on the way. Nothing is pointed at while everything moves.
			gliding.by = Math.max(-2.5, Math.min(2.5, (Math.sign(by) === Math.sign(gliding.by) ? gliding.by : 0) + by)); gliding.x = event.clientX - box.left; gliding.y = event.clientY - box.top; if (deep) { setOver(-1); } setHint(false); moved.current = true; touched.current = performance.now(); draw.current();
		};
		// Also over the card and the buttons.
		const ground = element.parentElement!; ground.addEventListener('wheel', wheel, { passive: false }); const attend = () => { watched = document.hasFocus(); if (watched) { draw.current(); } else { keys.current.clear(); } }; window.addEventListener('focus', attend); window.addEventListener('blur', attend);
		return () => { window.removeEventListener('focus', attend); window.removeEventListener('blur', attend); cancelAnimationFrame(idle); alive = false; clearTimeout(calm.current); cancelAnimationFrame(frame); watch.disconnect(); ground.removeEventListener('wheel', wheel); };
	}, [graph, over, carded, dark, around, way, near, looks, shownOnly, forces, arrows, names, text, dots, lines, deep, turning, flowing, within, marks, overArea]);
	useEffect(() => { const at = centre ? layout.current?.placeOf(centre.id) ?? -1 : -1; if (at >= 0) { const now = aim(); fly({ ...now, ...placeOf(at), zoom: Math.max(1, now.zoom) }); } }, [centre]);
	const placesOf = (ids: readonly string[]) => ids.map(id => layout.current?.placeOf(id) ?? -1).filter(place => place >= 0);
	// All of a way has to be in view, and all of a section.
	useEffect(() => { if (way?.length) { flyTo(placesOf(way), 1.3); } }, [way]);
	const wasWithin = useRef(false); useEffect(() => { shine.current = performance.now(); if (within) { flyTo(placesOf(within.ids), 1.6); } else if (wasWithin.current) { showAll(); } wasWithin.current = !!within; }, [within?.picked ?? within]);
	useEffect(() => { if (!deep) { setHint(false); return; } setHint(true); const timer = setTimeout(() => setHint(false), HINT_MS); return () => clearTimeout(timer); }, [deep]);

	/** The dot under the pointer. Of several, the one in front. */
	const inside = useMemo(() => within ? new Set(within.ids.map(id => graph.nodes.findIndex(node => node.id === id))) : undefined, [within, graph]);
	const areaAt = (event: { clientX: number; clientY: number }, round = false) => { if (!onArea) { return -1; } const box = canvas.current!.getBoundingClientRect(); return painter.current!.areaAt(event.clientX - box.left, event.clientY - box.top, round); };
	const find = (event: { clientX: number; clientY: number }) => {
		const box = canvas.current!.getBoundingClientRect(); const at = layout.current; const seen = view.current!; const px = event.clientX - box.left; const py = event.clientY - box.top; let index = -1; let close = 6; let front = Infinity; if (!at || seen.x.length !== at.x.length || at.graph !== graph) { return -1; }
		for (let dot = 0; dot < at.x.length; dot++) { if (!seen.zoom[dot] || inside && !inside.has(dot)) { continue; } const away = Math.max(0, Math.hypot(seen.x[dot] - px, seen.y[dot] - py) - at.size[dot] * dots * seen.scale(seen.zoom[dot])); if (away < close || away === close && seen.depth[dot] < front) { close = away; front = seen.depth[dot]; index = dot; } } return index;
	};
	const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
		if (event.button > 2) { return; } const element = event.currentTarget; element.setPointerCapture(event.pointerId); flight.current = undefined; glide.current.by = 0; setHint(false); held.current = true; const at = layout.current!; const index = event.button ? -1 : find(event); const start = { ...camera.current }; const from = { x: event.clientX, y: event.clientY }; const seen = view.current!; const depth = index >= 0 ? seen.depth[index] : 0; let dragged = false; const slides = !deep || event.button > 0 || event.shiftKey;
		const move = (next: PointerEvent) => {
			const dx = next.clientX - from.x; const dy = next.clientY - from.y; dragged ||= Math.hypot(dx, dy) > 4; if (!dragged) { return; } moved.current = true; touched.current = performance.now();
			if (index >= 0) { const box = element.getBoundingClientRect(); const to = seen.under(next.clientX - box.left, next.clientY - box.top, depth); at.x[index] = to.x; at.y[index] = to.y; at.z[index] = deep ? to.z : 0; at.held = index; at.version++; heat.current = Math.max(heat.current, .3); }
			else if (slides) { const step = new View().look(start, 1, 1).along(-dx / start.zoom, -dy / start.zoom); camera.current = { ...start, x: start.x + step.x, y: start.y + step.y, z: start.z + step.z }; } else { camera.current = { ...start, turn: start.turn - dx * .006, tilt: Math.max(-steepest, Math.min(steepest, start.tilt + dy * .006)) }; } draw.current();
		};
		const up = (next: PointerEvent) => {
			element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up); at.held = -1; held.current = false; draw.current(); if (dragged || next.type !== 'pointerup' || next.button) { return; } const node = graph.nodes[index];
			const area = node ? -1 : areaAt(next); if (area >= 0) { onArea!(area); } else if (!node) { setOnly(undefined); setPinned(undefined); onNothing?.(); } else if (next.shiftKey && onWay) { onWay(node); } else { setPinned(node.id); onOpen(node, next.ctrlKey || next.metaKey); }
		};
		element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
	};
	const goTo = (event: { clientX: number; clientY: number }) => { const index = find(event); if (index >= 0) { const now = aim(); fly({ ...now, ...placeOf(index), zoom: Math.max(NEARBY, now.zoom) }); } else { const area = areaAt(event, true); if (area >= 0) { onArea!(area); } } };
	const nextTitles = titles[(titles.findIndex(item => item.names === (names <= 0 ? 0 : names >= ALL_NAMES ? ALL_NAMES : 1)) + 1) % titles.length]; const titlesNow = names <= 0 ? 'off' : names >= ALL_NAMES ? 'all' : 'the main ones';
	const key = (event: React.KeyboardEvent) => {
		const letter = event.key.toLowerCase(); if (!event.ctrlKey && !event.metaKey && !event.altKey && (letter === 'shift' || 'wasdqe'.includes(letter) && letter.length === 1)) { keys.current.add(letter); if (letter !== 'shift') { flight.current = undefined; setOver(-1); setHint(false); event.preventDefault(); draw.current(); } return; }
		const now = aim(); const go = (dx: number, dy: number) => { if (deep && !event.shiftKey) { fly({ ...now, turn: now.turn + dx * .2, tilt: Math.max(-steepest, Math.min(steepest, now.tilt - dy * .2)) }); return; } const step = new View().look(now, 1, 1).along(dx * 60 / now.zoom, dy * 60 / now.zoom); fly({ ...now, x: now.x + step.x, y: now.y + step.y, z: now.z + step.z }); };
		switch (event.key) { case 'ArrowLeft': go(-1, 0); break; case 'ArrowRight': go(1, 0); break; case 'ArrowUp': go(0, -1); break; case 'ArrowDown': go(0, 1); break; case '+': case '=': zoomBy(1.3); break; case '-': zoomBy(1 / 1.3); break; case '0': showAll(); break; case 't': onLooks({ names: nextTitles.names }); break; case '2': onLooks({ deep: false }); break; case '3': onLooks({ deep: true }); break; case 'Escape': setOnly(undefined); if (over >= 0) { point(-1); } onNothing?.(); break; default: return; } event.preventDefault();
	};
	/** Keeps the card while the pointer comes closer to it, so that its buttons can be reached. */
	const reaches = (event: { clientX: number; clientY: number }, index: number): boolean => {
		const box = card.current?.getBoundingClientRect(); const { current: way } = reach; if (!actions || over < 0 || index === over || !box) { way.away = Infinity; return false; }
		const away = Math.hypot(Math.max(box.left - event.clientX, 0, event.clientX - box.right), Math.max(box.top - event.clientY, 0, event.clientY - box.bottom)); const closer = away < way.away || way.away === Infinity; way.away = away; way.since ||= performance.now();
		if (!closer || performance.now() - way.since > REACH_MS) { way.away = Infinity; return false; } clearTimeout(way.timer); way.timer = setTimeout(() => { way.away = Infinity; point(index); }, REST_MS); return true;
	};
	const hovered = graph.nodes[carded]; const about3d = deep ? 'Arrow keys turn it, with Shift they move it' : 'Arrow keys move it';
	return <div className="page-graph"><canvas ref={canvas} role="img" tabIndex={0} aria-label={`${label}: ${graph.nodes.length} items and ${graph.edges.length} links. ${about3d}, W, A, S, D, Q and E fly, plus and minus zoom, 0 shows everything, T changes the titles, 2 and 3 change the view.`} style={{ cursor: over >= 0 || overArea >= 0 ? 'pointer' : 'grab' }} onPointerDown={down} onKeyDown={key} onKeyUp={event => keys.current.delete(event.key.toLowerCase())} onBlur={() => keys.current.clear()} onContextMenu={event => event.preventDefault()} onDoubleClick={goTo} onPointerMove={event => { if (!event.buttons) { const index = find(event); if (reaches(event, index)) { return; } point(index); setOverArea(index < 0 ? areaAt(event) : -1); } }} onPointerLeave={event => { if (!event.buttons) { if (!card.current?.contains(event.relatedTarget as Node | null)) { point(-1); } setOverArea(-1); } }}/><canvas ref={flow} className="graph-lights" aria-hidden="true"/>
		<div className="graph-views" role="group" aria-label="View"><button type="button" aria-pressed={!deep} title="Flat (2)" onClick={() => onLooks({ deep: false })}>2D</button><button type="button" aria-pressed={deep} title="In depth, to turn around (3)" onClick={() => onLooks({ deep: true })}>3D</button></div>
		<div className="graph-tools"><button type="button" aria-label="Graph settings" title="Graph settings" aria-expanded={showing} onClick={onSettings}><SlidersHorizontal size={15}/></button><button type="button" aria-label="Zoom in" title="Zoom in (+). Double-click an item to go close to it." onClick={() => zoomBy(1.5)}><Plus size={15}/></button><button type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomBy(1 / 1.5)}><Minus size={15}/></button><button type="button" aria-label="Fit" title="Show everything (0)" onClick={showAll}><Scan size={15}/></button>
			<button type="button" className={names <= 0 ? 'is-off' : names >= ALL_NAMES ? 'is-on' : undefined} aria-label={`Titles: ${titlesNow}`} title={`Titles: ${titlesNow}. Click for ${nextTitles.said} (T).`} onClick={() => onLooks({ names: nextTitles.names })}><Type size={15}/></button>
			{deep && <button type="button" className={settings.turning ? 'is-on' : undefined} aria-pressed={settings.turning} aria-label="Turn slowly" title={settings.turning ? 'Stop turning' : 'Turn slowly'} onClick={() => onLooks({ turning: !settings.turning })}>{settings.turning ? <Pause size={15}/> : <Play size={15}/>}</button>}</div>
		<ul ref={list} className="graph-legend" aria-label="Colours">{legend.map(({ look: item, count }) => <li key={item.label}><button type="button" aria-pressed={shownOnly === item.label} title={shownOnly === item.label ? 'Show all colours again' : `Only ${item.label}: ${count}`} onClick={() => setOnly(shownOnly === item.label ? undefined : item.label)}><i style={{ color: tone(item.colour, dark) }} className={markOf(item)}/>{item.label}</button></li>)}</ul>
		{deep && onArea && (graph.areas?.length ?? 0) > 1 && <canvas ref={map} className="graph-map" role="img" aria-label="Map of the architectures, from above" title={overArea >= 0 ? `Go into ${graph.areas![overArea]}` : 'Where you are, seen from above. Click an architecture to go into it.'} style={{ width: MAP.wide, height: MAP.high, cursor: overArea >= 0 ? 'pointer' : 'default' }} onPointerMove={event => { const box = event.currentTarget.getBoundingClientRect(); setOverArea(mapAt(painter.current!.areas, MAP.wide, MAP.high, event.clientX - box.left, event.clientY - box.top)); }} onPointerLeave={() => setOverArea(-1)} onClick={() => { if (overArea >= 0) { onArea(overArea); } }}/>}
		{hint && <p className="graph-hint" role="status">Scroll to fly to where you point. Drag to turn. W, A, S, D move you.</p>}
		{hovered && <div ref={card} className={'graph-card' + (actions ? ' has-actions' : '')} role={actions ? 'group' : 'status'} aria-label={actions ? hovered.title : undefined} onPointerEnter={() => clearTimeout(reach.current.timer)} onPointerLeave={() => point(-1)}><small style={{ color: tone(looks[carded]?.colour ?? '', dark) }}>{looks[carded]?.label}</small><b>{hovered.title}</b>{about?.(hovered) ?? <span>{hovered.links === 1 ? '1 link' : hovered.links + ' links'}</span>}{actions && <div className="graph-card-actions">{actions(hovered)}</div>}</div>}</div>;
}
