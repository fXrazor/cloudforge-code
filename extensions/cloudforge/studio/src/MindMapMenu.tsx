/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { Workflow } from 'lucide-react';
import { mindBranches, mindMapItems, mindTemplates, type MindTemplate } from './mindMap.ts';

/** A small drawing of a template, made from the very map it adds. */
export function MindThumbnail({ template }: { template: MindTemplate }) {
	let count = 0; const items = mindMapItems(template, { x: 0, y: 0 }, () => 'preview-' + ++count);
	const xs = items.flatMap(item => [item.positions.visual.x, item.positions.visual.x + item.width]); const ys = items.flatMap(item => [item.positions.visual.y, item.positions.visual.y + item.height]);
	const x = Math.min(...xs) - 10; const y = Math.min(...ys) - 10; const width = Math.max(...xs) - x + 10; const height = Math.max(...ys) - y + 10;
	return <svg viewBox={`${x} ${y} ${width} ${height}`} aria-hidden="true">
		{mindBranches(items).map(branch => <path key={branch.id} d={branch.path} fill="none" stroke={branch.colour ?? 'currentColor'} strokeWidth={5}/>)}
		{items.filter(item => item.mind?.shape).map(item => <rect key={item.id} x={item.positions.visual.x} y={item.positions.visual.y} width={item.width} height={item.height} rx={item.mind?.shape === 'pill' ? item.height / 2 : 8} fill="var(--panel-solid)" stroke={item.strokeColor ?? 'currentColor'} strokeWidth={5}/>)}
	</svg>;
}

/** The mind-map button: six ways to start one. */
export function MindMapMenu({ onAdd }: { onAdd: (template: MindTemplate) => void }) {
	const [open, setOpen] = useState(false); const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) { return; }
		const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } };
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, [open]);
	return <div ref={root} className="shape-menu" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); root.current?.querySelector('button')?.focus(); } }}>
		<button aria-label="Mind map" title="Mind map (M)" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(value => !value)}><Workflow/></button>
		{open && <div className="shape-menu-panel mind-menu-panel" role="group" aria-label="Mind maps">
			<strong>Mind maps</strong>
			<div className="mind-templates">{mindTemplates.map(template => <button key={template.id} type="button" aria-label={'Add mind map: ' + template.label.toLowerCase()} title={template.label + ' · click to add or drag to place'} draggable
				onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-mind', template.id)} onDragEnd={() => setOpen(false)} onClick={() => { setOpen(false); onAdd(template); }}><MindThumbnail template={template}/></button>)}</div>
			<p><kbd>Tab</kbd> adds a branch, <kbd>Enter</kbd> adds one beside it. Paste a list onto a node to turn it into branches.</p>
		</div>}
	</div>;
}
