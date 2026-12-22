/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { BoardItem, Position } from './model.ts';
import { inkTouches, smoothStroke, strokePath, strokeToInk } from './ink.ts';
import { HIGHLIGHTER_OPACITY, penStyle, type PenSettings } from './penSettings.ts';

type Projector = { screenToFlowPosition: (point: Position) => Position };
export type InkStroke = { position: Position; width: number; height: number; path: string };
const eraserRadius = 10;

const hints = {
	pen: 'Pen · draw on the canvas · Shift for a straight line · Esc to stop',
	highlighter: 'Highlighter · Shift for a straight line · Esc to stop',
	smart: 'Smart drawing · sketch a box, circle, diamond, triangle, line or arrow · Esc to stop',
	eraser: 'Eraser · drag over strokes to remove them · Esc to stop',
	'precision-eraser': 'Precision eraser · rub out part of a stroke · Esc to stop',
	lasso: 'Lasso · draw round elements to select them · Esc to stop',
} as const;

/**
 * Pen mode: a transparent layer over the canvas that records one stroke per press. The live stroke
 * is painted straight into the SVG once per frame, so drawing never waits for React. Each release
 * is one undo step. Wheel events pass through to the canvas so zoom and scroll keep working.
 */
export function InkCapture({ flow, zoom, pen, items, onStroke, onSmart, onErase, onCut, onLasso }: {
	flow: Projector; zoom: number; pen: PenSettings; items: readonly BoardItem[];
	onStroke: (stroke: InkStroke) => void;
	/** Raw points in canvas coordinates; returns false to keep the stroke as drawn. */
	onSmart: (points: Position[], client: { from: Position; to: Position }) => boolean;
	onErase: (ids: string[]) => void; onCut: (trail: Position[], radius: number) => void; onLasso: (loop: Position[]) => void;
}) {
	const layer = useRef<HTMLDivElement>(null); const line = useRef<SVGPathElement>(null); const cursor = useRef<HTMLSpanElement>(null);
	const points = useRef<Position[]>([]); const frame = useRef(0); const straight = useRef(false);
	const erased = useRef(new Set<string>());
	const { tool } = pen; const style = penStyle(pen);
	const erasing = tool === 'eraser' || tool === 'precision-eraser';

	const node = (id: string) => layer.current?.parentElement?.querySelector<HTMLElement>('.react-flow__node[data-id="' + CSS.escape(id) + '"]');
	const reset = () => {
		cancelAnimationFrame(frame.current); frame.current = 0; points.current = []; line.current?.setAttribute('d', '');
		for (const id of erased.current) { node(id)?.classList.remove('is-being-erased'); } erased.current.clear();
	};
	useEffect(() => reset, [tool]);

	const paint = () => {
		frame.current = 0; const box = layer.current?.getBoundingClientRect(); const raw = points.current; if (!box || !raw.length) { return; }
		const local = (straight.current ? [raw[0], raw[raw.length - 1]] : raw).map(point => ({ x: point.x - box.left, y: point.y - box.top }));
		if (tool === 'eraser') { return; }
		if (tool === 'lasso' || tool === 'precision-eraser' || local.length < 4) { line.current?.setAttribute('d', strokePath(local) + (tool === 'lasso' && local.length > 2 ? 'Z' : '')); return; }
		// Preview the same curves the finished stroke gets, so nothing jumps on release.
		const segments = smoothStroke(local);
		line.current?.setAttribute('d', segments.length ? `M${segments[0][0].x} ${segments[0][0].y}` + segments.map(([, b, c, d]) => `C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`).join('') : strokePath(local));
	};
	const schedule = () => { frame.current ||= requestAnimationFrame(paint); };
	const rubOut = (trail: Position[]) => {
		const path = trail.map(point => flow.screenToFlowPosition(point));
		for (const item of items) { if (item.kind === 'ink' && !item.canvasLocked && !erased.current.has(item.id) && inkTouches(item, path, eraserRadius / zoom)) { erased.current.add(item.id); node(item.id)?.classList.add('is-being-erased'); } }
	};

	const down = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) { return; }
		event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
		layer.current?.closest<HTMLElement>('main')?.focus({ preventScroll: true }); // keyboard shortcuts keep working while drawing
		points.current = [{ x: event.clientX, y: event.clientY }]; straight.current = false;
		if (tool === 'eraser') { rubOut(points.current); }
		schedule();
	};
	const move = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (erasing && cursor.current && layer.current) { const box = layer.current.getBoundingClientRect(); cursor.current.style.transform = `translate(${event.clientX - box.left - eraserRadius}px, ${event.clientY - box.top - eraserRadius}px)`; cursor.current.hidden = false; }
		if (!points.current.length) { return; }
		straight.current = event.shiftKey && (tool === 'pen' || tool === 'highlighter');
		const events = 'getCoalescedEvents' in event.nativeEvent ? event.nativeEvent.getCoalescedEvents() : [];
		const before = points.current[points.current.length - 1];
		for (const sample of events.length ? events : [event.nativeEvent]) { points.current.push({ x: sample.clientX, y: sample.clientY }); }
		if (tool === 'eraser') { rubOut([before, ...points.current.slice(points.current.indexOf(before) + 1)]); }
		schedule();
	};
	const up = () => {
		const raw = straight.current ? [points.current[0], points.current[points.current.length - 1]] : points.current; const ids = [...erased.current];
		reset();
		if (!raw.length) { return; }
		const path = raw.map(point => flow.screenToFlowPosition(point));
		if (tool === 'eraser') { if (ids.length) { onErase(ids); } return; }
		if (tool === 'precision-eraser') { onCut(path, eraserRadius / zoom); return; }
		if (tool === 'lasso') { if (raw.length > 2) { onLasso(raw); } return; }
		if (tool === 'smart' && onSmart(path, { from: raw[0], to: raw[raw.length - 1] })) { return; }
		const result = strokeToInk(path, style.strokeWidth, zoom);
		if (result) { onStroke(result); }
	};

	return <div ref={layer} className={'ink-capture nodrag nopan is-' + tool} aria-hidden="true"
		onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={reset} onPointerLeave={() => { if (cursor.current) { cursor.current.hidden = true; } }}
		onWheel={event => {
			// Hand the wheel to the canvas underneath so zoom and pan still work in pen mode.
			const pane = layer.current?.parentElement?.querySelector('.react-flow__pane');
			pane?.dispatchEvent(new WheelEvent('wheel', event.nativeEvent));
		}}>
		<span className="ink-hint">{hints[tool]}</span>
		<svg><path ref={line} style={tool === 'lasso' || erasing ? undefined : { stroke: style.strokeColor ?? 'var(--text)', strokeWidth: style.strokeWidth * zoom, opacity: tool === 'highlighter' ? HIGHLIGHTER_OPACITY : undefined }}/></svg>
		{erasing && <span ref={cursor} className="ink-eraser-cursor" hidden/>}
	</div>;
}
