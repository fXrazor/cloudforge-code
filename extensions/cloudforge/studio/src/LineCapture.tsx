/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Architecture, DesignEndpoint, DesignMode, Position } from './model.ts';
import { constrainAngle, endpointAt } from './ConnectionOverlays.tsx';
import { lineTools, type LineTool } from './lineTools.ts';

type Projector = { screenToFlowPosition: (point: Position) => Position };

/**
 * Line tools. Drag from one place to another for one line, or click to place its corners one by one
 * and double-click (or press Enter) to finish. Ends that land on an element attach to it; Shift keeps
 * 45° steps, Ctrl leaves the end free.
 */
export function LineCapture({ tool, flow, architecture, mode, onLine, onBlockArrow, onCancel }: {
	tool: LineTool; flow: Projector; architecture: Architecture; mode: DesignMode;
	onLine: (source: DesignEndpoint, target: DesignEndpoint, bends: Position[]) => void; onBlockArrow: (from: Position, to: Position) => void; onCancel: () => void;
}) {
	const layer = useRef<HTMLDivElement>(null);
	/** Screen points placed so far; the last leg follows the pointer. */
	const placed = useRef<Position[]>([]); const pressed = useRef(false); const dragged = useRef(false);
	const [live, setLive] = useState<Position[]>([]);
	const block = tool === 'block-arrow';
	const endOf = (event: ReactPointerEvent): Position => { const at = { x: event.clientX, y: event.clientY }; const last = placed.current[placed.current.length - 1]; return event.shiftKey && last ? constrainAngle(last, at) : at; };
	const show = (to?: Position) => { const box = layer.current!.getBoundingClientRect(); setLive([...placed.current, ...(to ? [to] : [])].map(point => ({ x: point.x - box.left, y: point.y - box.top }))); };
	const clear = () => { placed.current = []; pressed.current = false; setLive([]); };
	const finish = (points: Position[], keys: { free: boolean; straight: boolean }) => {
		clear(); const from = points[0]; const to = points[points.length - 1];
		if (block) { onBlockArrow(flow.screenToFlowPosition(from), flow.screenToFlowPosition(to)); return; }
		onLine(endpointAt(architecture, flow, mode, from, 'source', keys.free), endpointAt(architecture, flow, mode, to, 'target', keys.free || keys.straight), points.slice(1, -1).map(point => flow.screenToFlowPosition(point)));
	};
	const finishPlaced = useRef(() => { /* set below */ });
	finishPlaced.current = () => { if (placed.current.length > 1) { finish(placed.current, { free: false, straight: false }); } };
	useEffect(() => {
		const enter = (event: KeyboardEvent) => { if (event.key === 'Enter' && placed.current.length > 1) { event.preventDefault(); event.stopPropagation(); finishPlaced.current(); } };
		window.addEventListener('keydown', enter, true); return () => window.removeEventListener('keydown', enter, true);
	}, []);
	const far = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y) >= 6;
	const d = live.length < 2 ? '' : tool === 'elbow' ? elbowPreview(live) : tool === 'curve' ? smoothPreview(live) : 'M' + live.map(point => `${point.x} ${point.y}`).join('L');
	return <div ref={layer} className="ink-capture line-capture nodrag nopan" aria-hidden="true"
		onPointerDown={event => {
			if (event.button !== 0) { onCancel(); return; }
			event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
			layer.current?.closest<HTMLElement>('main')?.focus({ preventScroll: true });
			pressed.current = true;
			if (!placed.current.length) { placed.current = [{ x: event.clientX, y: event.clientY }]; dragged.current = true; show(); } else { dragged.current = false; }
		}}
		onPointerMove={event => { if (placed.current.length) { show(endOf(event)); } }}
		onPointerCancel={clear}
		onPointerUp={event => {
			if (!pressed.current) { return; } pressed.current = false;
			const to = endOf(event); const last = placed.current[placed.current.length - 1]; const keys = { free: event.ctrlKey || event.metaKey, straight: event.shiftKey };
			// Still in the first press and away from where it began: that was a drag.
			if (dragged.current && placed.current.length === 1 && far(to, last)) { finish([last, to], keys); return; }
			if (block) { return; }
			// Clicking the last corner again (a double-click) ends the line there.
			if (placed.current.length > 1 && !far(to, last)) { finish(placed.current, keys); return; }
			if (far(to, last)) { placed.current = [...placed.current, to]; }
			show(to);
		}}
		onWheel={event => { layer.current?.parentElement?.querySelector('.react-flow__pane')?.dispatchEvent(new WheelEvent('wheel', event.nativeEvent)); }}>
		<span className="ink-hint">{lineTools.find(item => item.id === tool)!.label} · {placed.current.length > 1 ? 'click for another corner · double-click or Enter to finish' : block ? 'drag to draw · Esc to stop' : 'drag to draw, or click corner by corner · Shift for straight steps · Esc to stop'}</span>
		<svg><defs><marker id="line-capture-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style={{ fill: 'var(--text)', stroke: 'none' }}/></marker></defs>
			<path d={d} style={{ stroke: 'var(--text)', strokeWidth: block ? 8 : 1.5 }} markerEnd={tool === 'line' || block ? undefined : 'url(#line-capture-arrow)'}/>{live.slice(0, -1).map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={3.5} fill="var(--panel-solid)" stroke="var(--accent)" strokeWidth={1.5}/>)}</svg>
	</div>;
}

const elbowPreview = (points: readonly Position[]) => 'M' + points.map((point, index) => { const next = points[index + 1]; return `${point.x} ${point.y}` + (next ? index % 2 ? `L${point.x} ${next.y}` : `L${next.x} ${point.y}` : ''); }).join('L');
const smoothPreview = (points: readonly Position[]) => `M${points[0].x} ${points[0].y}` + points.slice(1).map((point, index) => { const a = points[index]; const before = points[index - 1] ?? a; const after = points[index + 2] ?? point; return `C${a.x + (point.x - before.x) / 6} ${a.y + (point.y - before.y) / 6} ${point.x - (after.x - a.x) / 6} ${point.y - (after.y - a.y) / 6} ${point.x} ${point.y}`; }).join('');
