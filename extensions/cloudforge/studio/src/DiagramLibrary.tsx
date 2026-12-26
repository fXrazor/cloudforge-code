/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { memo, useMemo, useState, type DragEvent } from 'react';
import { Columns3, Database, LayoutGrid, Search, Workflow, X } from 'lucide-react';
import { ComponentThumbnail } from './ComponentLibrary.tsx';
import { diagramDrawing, diagramGroups, diagramTemplates, findDiagrams } from './diagramTemplates.ts';
import { MindMapIcon } from './MindMapMenu.tsx';
import type { Architecture } from './model.ts';

const Picture = memo(function Picture({ id }: { id: string }) {
	const architecture = useMemo(() => { let count = 0; return { name: '', resources: [], ...diagramDrawing(id, () => id + '-' + ++count)! } as unknown as Architecture; }, [id]);
	return <ComponentThumbnail architecture={architecture}/>;
});
const placing = (id: string, onAdd: (ready: string) => void) => ({ draggable: true, onDragStart: (event: DragEvent) => event.dataTransfer.setData('application/x-cloudforge-ready', 'diagram:' + id), onClick: () => onAdd('diagram:' + id) });

const everyday = [{ id: 'mind-map', name: 'Mind map', Icon: MindMapIcon }, { id: 'flowchart', name: 'Flowchart', Icon: Workflow }, { id: 'kanban', name: 'Kanban', Icon: Columns3 }, { id: 'erd', name: 'Database (ERD)', Icon: Database }] as const;

/** Tiles for the Design section of the library: the diagrams people reach for most, and the way to all of them. */
export function DiagramTiles({ onAdd, onAll }: { onAdd: (ready: string) => void; onAll: () => void }) {
	return <>
		{everyday.map(({ id, name, Icon }) => <div className="resource-tile" key={id}><button type="button" className="tile-pick" title={name + ' · click to add, or drag onto the canvas'} {...placing(id, onAdd)}><Icon size={26}/><span className="t-name">{name}</span></button></div>)}
		<div className="resource-tile"><button type="button" className="tile-pick" title={'All ' + diagramTemplates.length + ' diagrams: org chart, sequence, swimlanes, timeline and more'} onClick={onAll}><LayoutGrid size={26}/><span className="t-name">Diagrams</span></button></div>
	</>;
}

/** Diagrams that match the library's search. */
export function DiagramResults({ query, onAdd }: { query: string; onAdd: (ready: string) => void }) {
	return <div className="resource-grid diagram-grid">{findDiagrams(query).slice(0, 8).map(item => <div className="resource-tile" key={item.id}><button type="button" className="tile-pick" aria-label={'Add ' + item.title.toLowerCase()} title={item.detail} {...placing(item.id, onAdd)}><Picture id={item.id}/><span className="t-name">{item.title}</span></button></div>)}</div>;
}

/** Every diagram, by what it is for. */
export function DiagramLibrary({ onAdd, onClose }: { onAdd: (ready: string) => void; onClose: () => void }) {
	const [query, setQuery] = useState(''); const found = findDiagrams(query);
	return <section className="shape-library pattern-library" aria-label="Diagrams" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
		<header className="shape-library-heading"><h2>Diagrams</h2><button type="button" aria-label="Close diagrams" title="Close" onClick={onClose}><X size={16}/></button></header>
		<label className="lab-search"><Search size={14}/><input autoFocus aria-label="Search diagrams" placeholder="Search diagrams" value={query} onChange={event => setQuery(event.target.value)}/></label>
		<div className="shape-library-body">
			{diagramGroups.map(group => { const items = found.filter(item => item.group === group); return items.length > 0 && <section key={group}><h3>{group}</h3><ul className="pattern-list">{items.map(item => <li key={item.id}><button type="button" aria-label={'Add ' + item.title} title={item.title + ' · click to add, or drag onto the canvas'} {...placing(item.id, onAdd)}><Picture id={item.id}/><strong>{item.title}</strong><small>{item.detail}</small></button></li>)}</ul></section>; })}
			{!found.length && <p role="status">No diagrams match “{query}”.</p>}
		</div>
		<footer className="shape-library-footer"><span>Every part can be edited. Diagrams deploy nothing.</span></footer>
	</section>;
}
