/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Scan, SlidersHorizontal } from 'lucide-react';
import type { GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { GraphNode, PageGraph as Graph } from '../../../src/documents/pageViews.ts';
import { layoutGraph, stepGraph, type Forces, type Spot } from './graphLayout.ts';

/** How a dot looks, and what its colour stands for. */
export interface Look { readonly label: string; readonly colour: string; readonly square?: boolean }
interface Props {
	readonly graph: Graph; /** The page with a ring around it. */ readonly around?: string; /** Brings an item to the middle. A new object each time, also for the same one. */ readonly centre?: { readonly id: string }; readonly look: (node: GraphNode) => Look; readonly forces: Forces; readonly settings: Pick<GraphSettings, 'arrows' | 'names' | 'dots' | 'lines'>;
	readonly dark: boolean; readonly label: string; readonly showing: boolean; readonly onSettings: () => void; readonly onOpen: (node: GraphNode, beside: boolean) => void;
}

/** Pages as dots and links as lines. Drag to move, scroll to zoom, click to open. */
export function PageGraph({ graph, around, centre, look, forces, settings, dark, label, showing, onSettings, onOpen }: Props) {
	const canvas = useRef<HTMLCanvasElement>(null); const spots = useRef(new Map<string, Spot>()); /** Until somebody moves the picture, it keeps everything in view. */ const camera = useRef({ x: 0, y: 0, zoom: 1, moved: false }); const [over, setOver] = useState<number>(-1); const draw = useRef<() => void>(() => undefined); const heat = useRef(0);
	const near = useMemo(() => { const out = graph.nodes.map(() => new Set<number>()); for (const [a, b] of graph.edges) { out[a].add(b); out[b].add(a); } return out; }, [graph]); const looks = useMemo(() => graph.nodes.map(look), [graph, look]);
	const legend = useMemo(() => { const counts = new Map<string, { look: Look; count: number }>(); for (const item of looks) { const held = counts.get(item.label); if (held) { held.count++; } else { counts.set(item.label, { look: item, count: 1 }); } } return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12).map(item => item.look); }, [looks]);
	const { arrows, names, dots, lines } = settings; const radius = (index: number) => (Math.min(13, 4.5 + Math.sqrt(graph.nodes[index].links) * 1.7) + (graph.nodes[index].id === around ? 2 : 0)) * dots;
	const fit = () => { const element = canvas.current; const all = graph.nodes.map(node => spots.current.get(node.id)!).filter(Boolean); if (!element?.clientWidth || !all.length) { return; } const left = Math.min(...all.map(spot => spot.x)); const right = Math.max(...all.map(spot => spot.x)); const top = Math.min(...all.map(spot => spot.y)); const bottom = Math.max(...all.map(spot => spot.y));
		// Room for the names beside the outer dots, for the buttons on the right and for the colours below.
		const side = Math.min(74, element.clientWidth * .22); const tools = element.clientWidth > 220 ? 34 : 0; const above = Math.min(24, element.clientHeight * .1); const below = Math.min(64, element.clientHeight * .22); const zoom = Math.min(1.5, Math.max(.05, Math.min((element.clientWidth - side * 2 - tools) / Math.max(1, right - left), (element.clientHeight - above - below) / Math.max(1, bottom - top)))); camera.current = { x: (left + right) / 2 + tools / 2 / zoom, y: (top + bottom) / 2 + (below - above) / 2 / zoom, zoom, moved: false }; };

	useEffect(() => { camera.current.moved = false; }, [around]);
	useEffect(() => {
		// What was there keeps its place, so the picture does not jump when a page is added.
		const known = spots.current; spots.current = layoutGraph(graph, known, around); const still = matchMedia('(prefers-reduced-motion: reduce)').matches; const fresh = graph.nodes.filter(node => !known.has(node.id)).length; heat.current = Math.max(heat.current, fresh ? 1 : .15);
		const settle = fresh > 3 || still ? Math.min(160, Math.ceil(120_000 / Math.max(1, graph.nodes.length))) : 0; for (let at = 0; at < settle; at++) { stepGraph(graph, spots.current, heat.current, forces); heat.current *= .975; } if (!camera.current.moved) { fit(); } draw.current();
	}, [graph, around]);
	useEffect(() => { const spot = centre && spots.current.get(centre.id); if (spot) { camera.current = { x: spot.x, y: spot.y, zoom: Math.max(.9, camera.current.zoom), moved: true }; draw.current(); } }, [centre]);
	const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } heat.current = 1; draw.current(); }, [forces]);
	useEffect(() => {
		const element = canvas.current!; const context = element.getContext('2d')!; let frame = 0; let alive = true;
		const paint = () => {
			frame = 0; if (!alive) { return; } const ratio = devicePixelRatio || 1; const wide = element.clientWidth; const high = element.clientHeight; if (!wide || !high) { return; } if (element.width !== Math.round(wide * ratio) || element.height !== Math.round(high * ratio)) { element.width = Math.round(wide * ratio); element.height = Math.round(high * ratio); }
			if (heat.current > .02) { stepGraph(graph, spots.current, heat.current, forces); heat.current *= .96; if (!camera.current.moved) { fit(); } } const { x, y, zoom } = camera.current; const style = getComputedStyle(element); const text = style.getPropertyValue('--text') || '#222'; const back = style.getPropertyValue('--canvas') || (dark ? '#1f1f1f' : '#fff'); const line = dark ? '#5b6078' : '#c3c8d6'; const accent = style.getPropertyValue('--accent') || '#714eff';
			context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, wide, high); context.translate(wide / 2, high / 2); context.scale(zoom, zoom); context.translate(-x, -y); const at = graph.nodes.map(node => spots.current.get(node.id)!); const lit = over >= 0 ? near[over] : undefined;
			const point = (from: Spot, to: Spot, away: number, size: number) => { const turn = Math.atan2(to.y - from.y, to.x - from.x); const tipX = to.x - Math.cos(turn) * away; const tipY = to.y - Math.sin(turn) * away; context.beginPath(); context.moveTo(tipX, tipY); context.lineTo(tipX - Math.cos(turn - .45) * size, tipY - Math.sin(turn - .45) * size); context.lineTo(tipX - Math.cos(turn + .45) * size, tipY - Math.sin(turn + .45) * size); context.closePath(); context.fill(); };
			for (const [a, b, both] of graph.edges) {
				if (!at[a] || !at[b]) { continue; } const on = over === a || over === b; const width = (on ? 1.8 : 1) * lines / Math.max(.5, zoom); context.globalAlpha = lit && !on ? .25 : 1; context.strokeStyle = context.fillStyle = on ? accent : line; context.lineWidth = width; context.beginPath(); context.moveTo(at[a].x, at[a].y); context.lineTo(at[b].x, at[b].y); context.stroke();
				if (arrows) { const size = 5 + width * 2.2; point(at[a], at[b], radius(b) + 1.5, size); if (both) { point(at[b], at[a], radius(a) + 1.5, size); } }
			}
			graph.nodes.forEach((node, index) => {
				const spot = at[index]; if (!spot) { return; } const size = radius(index); const { colour, square } = looks[index]; context.globalAlpha = lit && index !== over && !lit.has(index) ? .25 : 1; context.beginPath(); if (square) { context.roundRect(spot.x - size, spot.y - size, size * 2, size * 2, 3); } else { context.arc(spot.x, spot.y, size, 0, Math.PI * 2); }
				if (node.kind === 'missing') { context.fillStyle = back; context.fill(); context.setLineDash([3, 3]); context.strokeStyle = colour; context.lineWidth = 1.5; context.stroke(); context.setLineDash([]); } else { context.fillStyle = colour; context.fill(); }
				if (node.id === around || index === over) { context.strokeStyle = accent; context.lineWidth = 2.5 / Math.max(.5, zoom); context.beginPath(); context.arc(spot.x, spot.y, size + 4, 0, Math.PI * 2); context.stroke(); }
			});
			// Names fade out with distance, the busiest pages last. A name goes above its dot when there is another one below it, and waits when there is no room at all.
			context.textAlign = 'center'; context.textBaseline = 'top'; const font = 11.5 * (.7 + names * .3) / Math.min(zoom, 1.4); context.font = `500 ${font}px Inter, system-ui, sans-serif`; context.fillStyle = text; context.globalAlpha = 1; const taken: [number, number, number, number][] = [];
			// Each area has its name above it, or below it when another one is in the way. The names of the dots leave room for it.
			const large = 13 / zoom; const titles: { name: string; x: number; y: number }[] = [];
			if (graph.areas?.length) {
				const boxes = graph.areas.map(() => ({ left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity })); graph.nodes.forEach((node, index) => { const box = node.area === undefined ? undefined : boxes[node.area]; const spot = at[index]; if (box && spot) { const size = radius(index); box.left = Math.min(box.left, spot.x - size); box.right = Math.max(box.right, spot.x + size); box.top = Math.min(box.top, spot.y - size); box.bottom = Math.max(box.bottom, spot.y + size); } });
				context.save(); context.font = `600 ${large}px Inter, system-ui, sans-serif`; const free = (box: [number, number, number, number]) => !taken.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]);
				boxes.forEach((box, area) => { if (box.top === Infinity) { return; } const name = graph.areas![area].length > 32 ? graph.areas![area].slice(0, 31) + '…' : graph.areas![area]; const half = context.measureText(name).width / 2 + 3 / zoom; const x = (box.left + box.right) / 2; const place = [box.top - large * 1.9, box.bottom + font * 1.9].map((y): [number, number, number, number] => [x - half, y, x + half, y + large * 1.2]).find(free); if (place) { taken.push(place); titles.push({ name, x, y: place[1] }); } }); context.restore();
			}
			const named = graph.nodes.map((node, index) => ({ node, index, must: index === over || node.id === around })).filter(({ node, index, must }) => at[index] && (must || (lit ? lit.has(index) : names > 0 && zoom * (6 + node.links * 2) * names > 5))).sort((a, b) => Number(b.must) - Number(a.must) || b.node.links - a.node.links).slice(0, 500);
			for (const { node, index, must } of named) {
				const spot = at[index]; const name = node.title.length > 28 ? node.title.slice(0, 27) + '…' : node.title; const half = context.measureText(name).width / 2 + 2; const gap = radius(index) + 4 / Math.min(1, zoom);
				const free = (from: number) => !taken.some(other => spot.x - half < other[2] && spot.x + half > other[0] && from < other[3] && from + font > other[1]); const top = [spot.y + gap, spot.y - gap - font].find(free) ?? (must ? spot.y + gap : undefined); if (top === undefined) { continue; } taken.push([spot.x - half, top, spot.x + half, top + font]);
				// A thin edge in the colour of the background keeps a name readable on top of a line.
				context.strokeStyle = back; context.lineWidth = 3 / zoom; context.lineJoin = 'round'; context.strokeText(name, spot.x, top); context.fillText(name, spot.x, top);
			}
			context.font = `600 ${large}px Inter, system-ui, sans-serif`; context.globalAlpha = lit ? .4 : 1; for (const { name, x: middle, y: top } of titles) { context.strokeStyle = back; context.lineWidth = 4 / zoom; context.lineJoin = 'round'; context.strokeText(name, middle, top); context.fillText(name, middle, top); }
			if (heat.current > .02) { frame = requestAnimationFrame(paint); }
		};
		draw.current = () => { if (!frame && alive) { frame = requestAnimationFrame(paint); } }; draw.current(); const watch = new ResizeObserver(() => { if (!camera.current.moved) { fit(); } draw.current(); }); watch.observe(element);
		const wheel = (event: WheelEvent) => { event.preventDefault(); const box = element.getBoundingClientRect(); const now = camera.current; const next = Math.min(4, Math.max(.05, now.zoom * Math.exp(-event.deltaY * .0015))); const px = event.clientX - box.left - box.width / 2; const py = event.clientY - box.top - box.height / 2; camera.current = { x: now.x + px / now.zoom - px / next, y: now.y + py / now.zoom - py / next, zoom: next, moved: true }; draw.current(); }; element.addEventListener('wheel', wheel, { passive: false });
		return () => { alive = false; cancelAnimationFrame(frame); watch.disconnect(); element.removeEventListener('wheel', wheel); };
	}, [graph, over, dark, around, near, looks, forces, arrows, names, dots, lines]);

	const find = (event: { clientX: number; clientY: number }) => { const box = canvas.current!.getBoundingClientRect(); const { x, y, zoom } = camera.current; const px = (event.clientX - box.left - box.width / 2) / zoom + x; const py = (event.clientY - box.top - box.height / 2) / zoom + y; let best = -1; let close = Infinity; graph.nodes.forEach((node, index) => { const spot = spots.current.get(node.id); if (!spot) { return; } const away = Math.hypot(spot.x - px, spot.y - py) - radius(index); if (away < 6 / Math.min(1, zoom) && away < close) { close = away; best = index; } }); return { index: best, x: px, y: py }; };
	const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
		if (event.button) { return; } const element = event.currentTarget; element.setPointerCapture(event.pointerId); const start = find(event); const from = { x: event.clientX, y: event.clientY, camera: { ...camera.current } }; const spot = start.index >= 0 ? spots.current.get(graph.nodes[start.index].id) : undefined; let moved = false;
		const move = (next: PointerEvent) => { moved ||= Math.hypot(next.clientX - from.x, next.clientY - from.y) > 4; if (!moved) { return; } if (spot) { camera.current.moved = true; const now = find(next); spot.x = now.x; spot.y = now.y; spot.held = true; heat.current = Math.max(heat.current, .3); } else { camera.current = { ...from.camera, x: from.camera.x - (next.clientX - from.x) / from.camera.zoom, y: from.camera.y - (next.clientY - from.y) / from.camera.zoom, moved: true }; } draw.current(); };
		const up = (next: PointerEvent) => { element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up); if (spot) { spot.held = false; } if (!moved && start.index >= 0 && next.type === 'pointerup') { onOpen(graph.nodes[start.index], next.ctrlKey || next.metaKey); } };
		element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
	};
	const zoom = (by: number) => { camera.current = { ...camera.current, zoom: Math.min(4, Math.max(.05, camera.current.zoom * by)), moved: true }; draw.current(); }; const hovered = graph.nodes[over];
	return <div className="page-graph"><canvas ref={canvas} role="img" aria-label={`${label}: ${graph.nodes.length} items and ${graph.edges.length} links`} style={{ cursor: over >= 0 ? 'pointer' : 'grab' }} onPointerDown={down} onPointerMove={event => { if (!event.buttons) { const { index } = find(event); if (index !== over) { setOver(index); } } }} onPointerLeave={() => setOver(-1)}/>
		<div className="graph-tools"><button type="button" aria-label="Graph settings" title="Graph settings" aria-expanded={showing} onClick={onSettings}><SlidersHorizontal size={15}/></button><button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.25)}><Plus size={15}/></button><button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(.8)}><Minus size={15}/></button><button type="button" aria-label="Fit" title="Show everything" onClick={() => { fit(); draw.current(); }}><Scan size={15}/></button></div>
		<ul className="graph-legend" aria-label="Colours">{legend.map(item => <li key={item.label}><i style={{ background: item.colour }} className={item.square ? 'is-square' : undefined}/>{item.label}</li>)}</ul>{hovered && <p className="graph-name" role="status">{hovered.title}<small>{looks[over]?.label} · {hovered.links === 1 ? '1 link' : hovered.links + ' links'}</small></p>}</div>;
}
