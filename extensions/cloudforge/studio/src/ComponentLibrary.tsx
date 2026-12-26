/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { memo, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Component as ComponentIcon, Pencil, Search, Trash2, X } from 'lucide-react';
import { componentBounds, componentBoxes, type Component } from './components.ts';
import { frameScopeIcon } from './frameScope.ts';
import { drawingIcon, iconUrl } from './ownShapes.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { isResourceContainer } from './resourceHierarchy.ts';
import { mindBranches, mindCorner, withoutHiddenNodes } from './mindMap.ts';
import { withPlainBoards } from './kanban.ts';
import { withPlainTables } from './schema.ts';
import { connectionPath } from './connectionGeometry.ts';
import type { Architecture } from './model.ts';
import { shapeDefinition } from './shapes.ts';

/** A small drawing of what is in a component. */
export const ComponentThumbnail = memo(function ComponentThumbnail({ architecture }: { architecture: Architecture }) {
	const part = withPlainTables(withPlainBoards(withoutHiddenNodes(architecture))); const bounds = componentBounds(part); const pad = Math.max(bounds.width, bounds.height, 60) * 0.06;
	const boxes = new Map(componentBoxes(part).map(box => [box.id, box]));
	return <svg className="component-thumbnail" viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`} aria-hidden="true">
		{part.items.filter(item => item.kind === 'frame').map(item => <rect key={item.id} {...position(boxes.get(item.id)!)} rx={8} className="thumbnail-container"/>)}
		{[...part.resources].sort((a, b) => boxes.get(b.id)!.width - boxes.get(a.id)!.width).map(resource => isResourceContainer(resource)
			? <rect key={resource.id} {...position(boxes.get(resource.id)!)} rx={8} className="thumbnail-container"/>
			: <image key={resource.id} {...position(boxes.get(resource.id)!)} href={'./assets/' + resourceGraphic(resource).icon}/>)}
		{mindBranches(part.items, item => boxes.get(item.id)).map(branch => <path key={'branch-' + branch.id} d={branch.path} fill="none" stroke={branch.colour ?? 'var(--muted)'} strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>)}
		{part.connections.map(link => {
			const [from, to] = ([['source', 'output'], ['target', 'input']] as const).map(([side, standard]) => {
				const end = link[side]; if (end.kind === 'point') { return end.position; } const box = boxes.get(end.elementId); if (!box) { return undefined; }
				const [x, y] = end.anchor ? [end.anchor.x, end.anchor.y] : { input: [0, 0.5], output: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1] }[end.port ?? standard]; return { x: box.x + box.width * x, y: box.y + box.height * y };
			});
			return from && to && <path key={link.id} d={connectionPath(link, from.x, from.y, to.x, to.y)[0]} fill="none" stroke={link.stroke ?? 'var(--muted)'} vectorEffect="non-scaling-stroke"/>;
		})}
		{part.items.filter(item => item.kind !== 'frame').map(item => {
			const box = boxes.get(item.id)!; const icon = drawingIcon(item) ?? frameScopeIcon(item);
			if (icon) { return <image key={item.id} {...position(box)} href={iconUrl(icon)}/>; }
			if (item.mind) { return item.mind.shape ? <rect key={item.id} {...position(box)} rx={mindCorner(item)} fill={item.fill ?? 'var(--panel-solid)'} stroke={item.strokeColor ?? 'currentColor'} vectorEffect="non-scaling-stroke"/> : null; }
			const path = item.kind === 'ink' ? item.path : item.kind === 'shape' ? shapeDefinition(item.shape).path : 'M0 0H100V100H0Z';
			return <svg key={item.id} {...position(box)} viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible"><path d={path} vectorEffect="non-scaling-stroke" fill={item.kind === 'ink' ? 'none' : item.fill ?? (item.kind === 'note' ? '#fff0b5' : 'none')} stroke={item.kind === 'text' ? 'none' : item.strokeColor ?? 'currentColor'}/></svg>;
		})}
	</svg>;
});
const position = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({ x, y, width, height });

function contents({ architecture }: Component): string {
	const count = (total: number, one: string, many: string) => total ? [total + ' ' + (total === 1 ? one : many)] : [];
	return [...count(architecture.resources.length, 'resource', 'resources'), ...count(architecture.items.length, 'drawing', 'drawings')].join(', ');
}

/** Saved selections of this project, ready to be placed on any of its architectures. */
export function ComponentLibrary({ components, project, loose = 0, onMoveIn, currentArchitecture, naming, onNamed, onBack, onClose, onAdd, onRename, onDelete, onSaveSelection }: {
	components: readonly Component[]; currentArchitecture: string;
	/** The project they belong to; absent when none is open. */
	project?: string; /** How many wait outside any project. */ loose?: number; onMoveIn?: () => void;
	/** A component just saved, whose name is offered for editing. */
	naming?: string; onNamed: () => void;
	onBack: () => void; onClose: () => void; onAdd: (component: Component) => void; onRename: (id: string, name: string) => void; onDelete: (id: string) => void;
	/** Absent when nothing is selected. */
	onSaveSelection?: () => void;
}) {
	const [query, setQuery] = useState(''); const [renaming, setRenaming] = useState<string>(); const [deleting, setDeleting] = useState<string>();
	const cancelled = useRef(false);
	useEffect(() => { if (naming) { setQuery(''); setRenaming(naming); } }, [naming]);
	const needle = query.trim().toLowerCase();
	const matches = components.filter(item => (item.name + ' ' + item.architecture.name).toLowerCase().includes(needle)).sort((a, b) => b.createdAt - a.createdAt);
	const here = matches.filter(item => item.architecture.name === currentArchitecture); const elsewhere = matches.filter(item => item.architecture.name !== currentArchitecture);
	const finish = (item: Component, name: string) => { setRenaming(undefined); onNamed(); if (!cancelled.current && name.trim() && name.trim() !== item.name) { onRename(item.id, name.trim()); } cancelled.current = false; };
	const card = (item: Component) => <li key={item.id} className="component-card">
		<button type="button" className="component-place" draggable aria-label={'Add ' + item.name} title={'Add ' + item.name + ' · click, or drag onto the canvas'} onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-component', item.id)} onClick={() => onAdd(item)}><ComponentThumbnail architecture={item.architecture}/></button>
		{renaming === item.id
			? <input className="component-name" aria-label="Component name" autoFocus maxLength={80} defaultValue={item.name} onFocus={event => event.target.select()} onBlur={event => finish(item, event.target.value)}
				onKeyDown={event => { if (event.key === 'Enter') { event.currentTarget.blur(); } else if (event.key === 'Escape') { event.stopPropagation(); cancelled.current = true; event.currentTarget.blur(); } }}/>
			: <strong className="component-name" title={item.name}>{item.name}</strong>}
		<small>{contents(item)}{item.architecture.name !== currentArchitecture && ' · ' + item.architecture.name}</small>
		{deleting === item.id
			? <div className="component-confirm" role="group" aria-label={'Delete ' + item.name + '?'}><span>Delete?</span><button type="button" autoFocus onClick={() => { setDeleting(undefined); onDelete(item.id); }}>Delete</button><button type="button" onClick={() => setDeleting(undefined)}>Keep</button></div>
			: <div className="component-actions"><button type="button" aria-label={'Rename ' + item.name} title="Rename" onClick={() => setRenaming(item.id)}><Pencil size={13}/></button><button type="button" aria-label={'Delete ' + item.name} title="Delete from the library. Copies already placed stay" onClick={() => setDeleting(item.id)}><Trash2 size={13}/></button></div>}
	</li>;
	return <section className="shape-library component-library" aria-label="Components" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
		<header className="shape-library-heading"><button aria-label="Back to resources" title="Back to resources" onClick={onBack}><ArrowLeft size={16}/></button><h2>Components</h2><button aria-label="Close components" title="Close" onClick={onClose}><X size={16}/></button></header>
		{components.length > 0 && <label className="lab-search"><Search size={14}/><input aria-label="Search components" placeholder="Search components" value={query} onChange={event => setQuery(event.target.value)}/></label>}
		<div className="shape-library-body">
			<p className="component-home">{project ? <>Shared by every architecture in <strong>{project}</strong>. Other projects don’t see them.</> : 'No project is open. These stay on this computer until you move them into a project.'}</p>
			{!!project && loose > 0 && <div className="component-loose"><span>{loose === 1 ? '1 component was' : loose + ' components were'} saved while no project was open.</span><button type="button" onClick={onMoveIn}>Move into this project</button></div>}
			{here.length > 0 && <><h3 className="component-heading">From this architecture</h3><ul>{here.map(card)}</ul></>}
			{elsewhere.length > 0 && <><h3 className="component-heading">From other architectures in this project</h3><ul>{elsewhere.map(card)}</ul></>}
			{!components.length && <p className="component-empty">Select something on the canvas, such as a VM with its network and disks, and save it here. You can then add it to any architecture in this project, with its settings.</p>}
			{components.length > 0 && !matches.length && <p role="status">No components match “{query}”.</p>}
		</div>
		<footer className="shape-library-footer"><button type="button" disabled={!onSaveSelection} title={onSaveSelection ? undefined : 'Select something on the canvas first'} onClick={onSaveSelection}><ComponentIcon size={14}/>Save selection as component</button></footer>
	</section>;
}
