/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Scan } from 'lucide-react';
import type { PageGraph as Graph } from '../../../src/documents/pageViews.ts';
import { typeOf } from '../../../src/documents/pageTypes.ts';
import { layoutGraph, stepGraph, type Spot } from './graphLayout.ts';

export const kindColour = (kind: string) => kind === 'resource' ? '#0078d4' : kind === 'tag' ? '#e67700' : kind === 'missing' ? '#adb5bd' : kind === 'file' ? '#868e96' : typeOf(kind).colour;
const kindLabel = (kind: string) => kind === 'resource' ? 'Resource' : kind === 'tag' ? 'Tag' : kind === 'missing' ? 'Not written yet' : kind === 'file' ? 'Markdown file' : typeOf(kind).label;

/** Pages as dots and links as lines. Drag to move, scroll to zoom, click to open. */
export function PageGraph({ graph, around, onOpen, dark, label }: { graph: Graph; around?: string; onOpen: (id: string, kind: string, title: string, beside: boolean) => void; dark: boolean; label: string }) {
	const canvas = useRef<HTMLCanvasElement>(null); const spots = useRef(new Map<string, Spot>()); const camera = useRef({ x: 0, y: 0, zoom: 1, set: false }); const [over, setOver] = useState<number>(-1); const draw = useRef<() => void>(() => undefined); const heat = useRef(0);
	const near = useMemo(() => { const out = graph.nodes.map(() => new Set<number>()); for (const [a, b] of graph.edges) { out[a].add(b); out[b].add(a); } return out; }, [graph]); const kinds = useMemo(() => [...new Set(graph.nodes.map(node => node.kind))], [graph]);
	const radius = (index: number) => Math.min(13, 4.5 + Math.sqrt(graph.nodes[index].links) * 1.7) + (graph.nodes[index].id === around ? 2 : 0);
	const fit = () => { const element = canvas.current; const all = graph.nodes.map(node => spots.current.get(node.id)!).filter(Boolean); if (!element || !all.length) { return; } const left = Math.min(...all.map(spot => spot.x)) - 50; const right = Math.max(...all.map(spot => spot.x)) + 50; const top = Math.min(...all.map(spot => spot.y)) - 40; const bottom = Math.max(...all.map(spot => spot.y)) + 50; const zoom = Math.min(1.6, Math.max(.08, Math.min(element.clientWidth / (right - left), element.clientHeight / (bottom - top)))); camera.current = { x: (left + right) / 2, y: (top + bottom) / 2, zoom, set: true }; };

	useEffect(() => {
		// What was there keeps its place, so the picture does not jump when a page is added.
		const known = spots.current; spots.current = layoutGraph(graph, known, around); const still = matchMedia('(prefers-reduced-motion: reduce)').matches; const fresh = graph.nodes.filter(node => !known.has(node.id)).length; heat.current = fresh ? 1 : .15;
		const settle = fresh > 3 || still ? Math.min(160, Math.ceil(120_000 / Math.max(1, graph.nodes.length))) : 0; for (let at = 0; at < settle; at++) { stepGraph(graph, spots.current, heat.current); heat.current *= .975; } if (!camera.current.set || fresh > 3) { fit(); } draw.current();
	}, [graph, around]);
	useEffect(() => {
		const element = canvas.current!; const context = element.getContext('2d')!; let frame = 0; let alive = true;
		const paint = () => {
			frame = 0; if (!alive) { return; } const ratio = devicePixelRatio || 1; const wide = element.clientWidth; const high = element.clientHeight; if (element.width !== Math.round(wide * ratio) || element.height !== Math.round(high * ratio)) { element.width = Math.round(wide * ratio); element.height = Math.round(high * ratio); }
			if (heat.current > .02) { stepGraph(graph, spots.current, heat.current); heat.current *= .96; } const { x, y, zoom } = camera.current; const style = getComputedStyle(element); const text = style.getPropertyValue('--text') || '#222'; const line = dark ? '#5b6078' : '#c3c8d6'; const accent = style.getPropertyValue('--accent') || '#714eff';
			context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, wide, high); context.translate(wide / 2, high / 2); context.scale(zoom, zoom); context.translate(-x, -y); const at = graph.nodes.map(node => spots.current.get(node.id)!); const lit = over >= 0 ? near[over] : undefined;
			for (const [a, b] of graph.edges) { if (!at[a] || !at[b]) { continue; } const on = over === a || over === b; context.globalAlpha = lit && !on ? .25 : 1; context.strokeStyle = on ? accent : line; context.lineWidth = (on ? 1.8 : 1) / Math.max(.5, zoom); context.beginPath(); context.moveTo(at[a].x, at[a].y); context.lineTo(at[b].x, at[b].y); context.stroke(); }
			graph.nodes.forEach((node, index) => { const spot = at[index]; if (!spot) { return; } const size = radius(index); context.globalAlpha = lit && index !== over && !lit.has(index) ? .25 : 1; context.fillStyle = kindColour(node.kind); context.beginPath(); if (node.kind === 'resource') { context.roundRect(spot.x - size, spot.y - size, size * 2, size * 2, 3); } else { context.arc(spot.x, spot.y, size, 0, Math.PI * 2); } if (node.kind === 'missing') { context.setLineDash([3, 3]); context.strokeStyle = kindColour('missing'); context.lineWidth = 1.5; context.stroke(); context.setLineDash([]); } else { context.fill(); } if (node.id === around || index === over) { context.strokeStyle = accent; context.lineWidth = 2.5 / Math.max(.5, zoom); context.beginPath(); context.arc(spot.x, spot.y, size + 4, 0, Math.PI * 2); context.stroke(); } });
			// Names fade out with distance, the busiest pages last.
			context.textAlign = 'center'; context.textBaseline = 'top'; const font = 11.5 / Math.max(.75, Math.min(zoom, 1.4)); context.font = `500 ${font}px Inter, system-ui, sans-serif`; context.fillStyle = text;
			graph.nodes.forEach((node, index) => { const spot = at[index]; const show = index === over || lit?.has(index) || node.id === around || zoom * (6 + node.links * 2) > 5; if (!spot || !show || lit && index !== over && !lit.has(index)) { return; } const name = node.title.length > 28 ? node.title.slice(0, 27) + '…' : node.title; context.globalAlpha = 1; context.fillText(name, spot.x, spot.y + radius(index) + 4); }); context.globalAlpha = 1;
			if (heat.current > .02) { frame = requestAnimationFrame(paint); }
		};
		draw.current = () => { if (!frame && alive) { frame = requestAnimationFrame(paint); } }; draw.current(); const watch = new ResizeObserver(() => { if (!camera.current.set) { fit(); } draw.current(); }); watch.observe(element);
		const wheel = (event: WheelEvent) => { event.preventDefault(); const box = element.getBoundingClientRect(); const now = camera.current; const next = Math.min(4, Math.max(.05, now.zoom * Math.exp(-event.deltaY * .0015))); const px = event.clientX - box.left - box.width / 2; const py = event.clientY - box.top - box.height / 2; camera.current = { x: now.x + px / now.zoom - px / next, y: now.y + py / now.zoom - py / next, zoom: next, set: true }; draw.current(); }; element.addEventListener('wheel', wheel, { passive: false });
		return () => { alive = false; cancelAnimationFrame(frame); watch.disconnect(); element.removeEventListener('wheel', wheel); };
	}, [graph, over, dark, around, near]);

	const find = (event: { clientX: number; clientY: number }) => { const box = canvas.current!.getBoundingClientRect(); const { x, y, zoom } = camera.current; const px = (event.clientX - box.left - box.width / 2) / zoom + x; const py = (event.clientY - box.top - box.height / 2) / zoom + y; let best = -1; let close = Infinity; graph.nodes.forEach((node, index) => { const spot = spots.current.get(node.id); if (!spot) { return; } const away = Math.hypot(spot.x - px, spot.y - py) - radius(index); if (away < 6 / Math.min(1, zoom) && away < close) { close = away; best = index; } }); return { index: best, x: px, y: py }; };
	const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
		if (event.button) { return; } const element = event.currentTarget; element.setPointerCapture(event.pointerId); const start = find(event); const from = { x: event.clientX, y: event.clientY, camera: { ...camera.current } }; const spot = start.index >= 0 ? spots.current.get(graph.nodes[start.index].id) : undefined; let moved = false;
		const move = (next: PointerEvent) => { moved ||= Math.hypot(next.clientX - from.x, next.clientY - from.y) > 4; if (!moved) { return; } if (spot) { const now = find(next); spot.x = now.x; spot.y = now.y; spot.held = true; heat.current = Math.max(heat.current, .3); } else { camera.current = { ...from.camera, x: from.camera.x - (next.clientX - from.x) / from.camera.zoom, y: from.camera.y - (next.clientY - from.y) / from.camera.zoom }; } draw.current(); };
		const up = (next: PointerEvent) => { element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up); if (spot) { spot.held = false; } if (!moved && start.index >= 0 && next.type === 'pointerup') { const node = graph.nodes[start.index]; onOpen(node.id, node.kind, node.title, next.ctrlKey || next.metaKey); } };
		element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
	};
	const zoom = (by: number) => { camera.current = { ...camera.current, zoom: Math.min(4, Math.max(.05, camera.current.zoom * by)), set: true }; draw.current(); }; const hovered = graph.nodes[over];
	return <div className="page-graph"><canvas ref={canvas} role="img" aria-label={`${label}: ${graph.nodes.length} pages and ${graph.edges.length} links`} style={{ cursor: over >= 0 ? 'pointer' : 'grab' }} onPointerDown={down} onPointerMove={event => { if (!event.buttons) { const { index } = find(event); if (index !== over) { setOver(index); } } }} onPointerLeave={() => setOver(-1)}/>
		<div className="graph-tools"><button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.25)}><Plus size={15}/></button><button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(.8)}><Minus size={15}/></button><button type="button" aria-label="Fit" title="Show everything" onClick={() => { fit(); draw.current(); }}><Scan size={15}/></button></div>
		<ul className="graph-legend" aria-label="Colours">{kinds.map(kind => <li key={kind}><i style={{ background: kindColour(kind) }} className={kind === 'resource' ? 'is-square' : undefined}/>{kindLabel(kind)}</li>)}</ul>{hovered && <p className="graph-name" role="status">{hovered.title}<small>{kindLabel(hovered.kind)} · {hovered.links === 1 ? '1 link' : hovered.links + ' links'}</small></p>}</div>;
}
