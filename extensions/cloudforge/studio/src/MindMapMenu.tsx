/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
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

/** A topic with three branches, so the button reads as a mind map and not as a flowchart. */
export const MindMapIcon = ({ size = 24 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="9" width="7" height="6" rx="3"/><path d="M9 12h6M9 12c4 0 2-7 6-7M9 12c4 0 2 7 6 7"/><path d="M17.5 5H21M17.5 12H21M17.5 19H21" strokeWidth="3.5"/></svg>;

/** The mind-map button on the creation toolbar, where Miro keeps it too: six ways to start one. */
export function MindMapMenu({ onAdd, onDiagrams }: { onAdd: (template: MindTemplate) => void; /** Opens every other kind of diagram. */ onDiagrams?: () => void }) {
	const [open, setOpen] = useState(false); const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) { return; }
		const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } };
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, [open]);
	return <div ref={root} className="shape-menu" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); root.current?.querySelector('button')?.focus(); } }}>
		<button aria-label="Mind map" title="Mind map (M)" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(value => !value)}><MindMapIcon/></button>
		{open && <div className="shape-menu-panel mind-menu-panel" role="group" aria-label="Mind maps">
			<strong>Mind maps</strong>
			<div className="mind-templates">{mindTemplates.map(template => <button key={template.id} type="button" aria-label={'Add mind map: ' + template.label.toLowerCase()} title={template.label + ' · click to add or drag to place'} draggable
				onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-mind', template.id)} onDragEnd={() => setOpen(false)} onClick={() => { setOpen(false); onAdd(template); }}><MindThumbnail template={template}/></button>)}</div>
			<p><kbd>Tab</kbd> adds a branch, <kbd>Enter</kbd> adds one after it and <kbd>Shift</kbd>+<kbd>Enter</kbd> one before. <kbd>Alt</kbd>+<kbd>↑</kbd> <kbd>↓</kbd> moves a node. Click a line to change it. Paste a list onto a node to turn it into branches.</p>
			{onDiagrams && <button type="button" className="shape-menu-more" onClick={() => { setOpen(false); onDiagrams(); }}>More diagrams</button>}
		</div>}
	</div>;
}
