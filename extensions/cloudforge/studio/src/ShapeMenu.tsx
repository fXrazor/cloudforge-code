/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { Shapes } from 'lucide-react';
import { lineTools, type LineTool } from './lineTools.ts';
import { shapeDefinition, type ShapeId } from './shapes.ts';

const common: readonly ShapeId[] = ['rectangle', 'rounded', 'ellipse', 'diamond', 'star', 'triangle', 'speech', 'arrow-right', 'database', 'cloud'];

/** Miro's shapes button: lines and arrows to draw, the everyday shapes, and the way into the full library. */
export function ShapeMenu({ active, onLine, onShape, onMore }: { active?: LineTool; onLine: (tool: LineTool) => void; onShape: (shape: ShapeId) => void; onMore: () => void }) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) { return; }
		const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } };
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, [open]);
	const pick = (run: () => void) => { setOpen(false); run(); };
	return <div ref={root} className="shape-menu" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); root.current?.querySelector('button')?.focus(); } }}>
		<button aria-label="Shapes and lines" title="Shapes and lines" aria-haspopup="true" aria-expanded={open} aria-pressed={!!active} onClick={() => setOpen(value => !value)}><Shapes /></button>
		{open && <div className="shape-menu-panel" role="group" aria-label="Shapes and lines">
			<div className="shape-menu-grid" role="group" aria-label="Lines and arrows">{lineTools.map(tool => <button key={tool.id} type="button" aria-label={'Draw ' + tool.label.toLowerCase()} title={tool.label + ' · drag on the canvas'} aria-pressed={active === tool.id} onClick={() => pick(() => onLine(tool.id))}>
				<svg viewBox="0 0 20 20" aria-hidden="true"><path d={tool.d} fill={tool.filled ? 'currentColor' : 'none'}/></svg></button>)}</div>
			<div className="shape-menu-grid" role="group" aria-label="Shapes">{common.map(id => { const shape = shapeDefinition(id); return <button key={id} type="button" aria-label={'Add ' + shape.label.toLowerCase()} title={shape.label + ' · click to add or drag to place'} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-shape', id)} onDragEnd={() => setOpen(false)} onClick={() => pick(() => onShape(id))}>
				<svg viewBox="-6 -6 112 112" aria-hidden="true"><path d={shape.path} fill="none" vectorEffect="non-scaling-stroke"/></svg></button>; })}</div>
			<button type="button" className="shape-menu-more" onClick={() => pick(onMore)}>More shapes</button>
		</div>}
	</div>;
}
