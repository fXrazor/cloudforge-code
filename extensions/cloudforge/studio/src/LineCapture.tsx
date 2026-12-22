/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Architecture, DesignEndpoint, DesignMode, Position } from './model.ts';
import { constrainAngle, endpointAt } from './ConnectionOverlays.tsx';
import { lineTools, type LineTool } from './lineTools.ts';

type Projector = { screenToFlowPosition: (point: Position) => Position };

/** Line tools: drag from one place to another. Ends that land on an element attach to it; Shift keeps 45° steps, Ctrl leaves the end free. */
export function LineCapture({ tool, flow, architecture, mode, onLine, onBlockArrow, onCancel }: {
	tool: LineTool; flow: Projector; architecture: Architecture; mode: DesignMode;
	onLine: (source: DesignEndpoint, target: DesignEndpoint) => void; onBlockArrow: (from: Position, to: Position) => void; onCancel: () => void;
}) {
	const layer = useRef<HTMLDivElement>(null);
	const start = useRef<Position>(undefined);
	const [live, setLive] = useState<{ from: Position; to: Position }>();
	const block = tool === 'block-arrow';
	const endOf = (event: ReactPointerEvent): Position => { const at = { x: event.clientX, y: event.clientY }; return event.shiftKey && start.current ? constrainAngle(start.current, at) : at; };
	const show = (to: Position) => { const box = layer.current!.getBoundingClientRect(); const from = start.current!; setLive({ from: { x: from.x - box.left, y: from.y - box.top }, to: { x: to.x - box.left, y: to.y - box.top } }); };
	const clear = () => { start.current = undefined; setLive(undefined); };
	return <div ref={layer} className="ink-capture line-capture nodrag nopan" aria-hidden="true"
		onPointerDown={event => {
			if (event.button !== 0) { onCancel(); return; }
			event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
			layer.current?.closest<HTMLElement>('main')?.focus({ preventScroll: true });
			start.current = { x: event.clientX, y: event.clientY }; show(start.current);
		}}
		onPointerMove={event => { if (start.current) { show(endOf(event)); } }}
		onPointerCancel={clear}
		onPointerUp={event => {
			const from = start.current; if (!from) { return; }
			const to = endOf(event); clear();
			// A click without a drag draws nothing; the tool stays ready.
			if (Math.hypot(to.x - from.x, to.y - from.y) < 6) { return; }
			if (block) { onBlockArrow(flow.screenToFlowPosition(from), flow.screenToFlowPosition(to)); return; }
			const free = event.ctrlKey || event.metaKey || event.shiftKey;
			onLine(endpointAt(architecture, flow, mode, from, 'source', event.ctrlKey || event.metaKey), endpointAt(architecture, flow, mode, to, 'target', free));
		}}
		onWheel={event => { layer.current?.parentElement?.querySelector('.react-flow__pane')?.dispatchEvent(new WheelEvent('wheel', event.nativeEvent)); }}>
		<span className="ink-hint">{lineTools.find(item => item.id === tool)!.label} · drag to draw · Shift for straight steps · Esc to stop</span>
		{live && <svg>
			<defs><marker id="line-capture-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--text)"/></marker></defs>
			<line x1={live.from.x} y1={live.from.y} x2={live.to.x} y2={live.to.y} stroke="var(--text)" strokeWidth={block ? 6 : 1.5} strokeLinecap="round" markerEnd={tool === 'line' || block ? undefined : 'url(#line-capture-arrow)'}/>
		</svg>}
	</div>;
}
