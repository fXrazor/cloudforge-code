/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Images, Palette, Search, X } from 'lucide-react';
import { rememberShapeLook, storedShapeLook } from './shapeLook.ts';
import { isOpenShape, shapeCategories, shapeDefinitions, shapeLooks, type ShapeId } from './shapes.ts';

/** The full shapes panel behind "More shapes": search, colours for new shapes, and collapsible groups. */
export function ShapeLibrary({ onBack, onClose, onAdd, onWorkflow, onIcons }: { onBack: () => void; onClose: () => void; onAdd: (shape: ShapeId, label: string) => void; onWorkflow: () => void; onIcons: () => void }) {
	const [query, setQuery] = useState('');
	const [look, setLook] = useState(storedShapeLook);
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const search = useRef<HTMLInputElement>(null);
	const needle = query.trim().toLowerCase();
	const matches = shapeDefinitions.filter(shape => (shape.label + ' ' + shape.category).toLowerCase().includes(needle));
	const colours = shapeLooks.find(item => item.id === look)!;
	const toggle = (category: string) => setClosed(previous => { const next = new Set(previous); if (!next.delete(category)) { next.add(category); } return next; });
	return <section className="shape-library" aria-label="Diagramming shapes" onKeyDown={event => {
		if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
	}}>
		<header className="shape-library-heading"><button aria-label="Back to resources" title="Back to resources" onClick={onBack}><ArrowLeft size={16}/></button><h2>Diagramming shapes</h2><button aria-label="Close shapes" title="Close" onClick={onClose}><X size={16}/></button></header>
		<label className="lab-search"><Search size={14}/><input ref={search} autoFocus aria-label="Search shapes" placeholder="Search shapes" value={query} onChange={event => setQuery(event.target.value)}/></label>
		<div className="shape-looks" role="radiogroup" aria-label="Colour of new shapes"><Palette size={14} aria-hidden="true"/>{shapeLooks.map(item => <button key={item.id} type="button" role="radio" aria-checked={look === item.id} aria-label={item.label} title={item.label + ' · for the next shapes you add'} style={{ background: item.fill, borderColor: item.stroke }} onClick={() => { setLook(item.id); rememberShapeLook(item.id); }}/>)}</div>
		<div className="shape-library-body">
			{shapeCategories.map(category => {
				const shapes = matches.filter(shape => shape.category === category);
				if (!shapes.length) { return null; }
				const open = !!needle || !closed.has(category);
				return <div key={category} className="shape-group">
					<h3><button type="button" aria-expanded={open} onClick={() => toggle(category)}>{category}{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></h3>
					{open && <div className="shape-grid">{shapes.map(shape => <button key={shape.id} type="button" aria-label={'Add ' + shape.label.toLowerCase()} title={shape.label} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-shape', shape.id)} onClick={() => onAdd(shape.id, shape.label)}>
						<svg viewBox="-4 -4 108 108" aria-hidden="true"><path d={shape.path} fill={'solid' in shape ? 'currentColor' : isOpenShape(shape.id) || look === 'outline' ? 'none' : colours.fill} stroke={look === 'outline' || look === 'dark' ? 'currentColor' : colours.stroke} vectorEffect="non-scaling-stroke"/></svg>
					</button>)}</div>}
				</div>;
			})}
			{!matches.length && <p role="status">No shapes match “{query}”. <button onClick={() => { setQuery(''); search.current?.focus(); }}>Clear search</button></p>}
		</div>
		<footer className="shape-library-footer"><p>Drag to place · click to add</p>
			<button type="button" onClick={onIcons}><Images size={14}/>Cloud icons and logos</button>
			<button type="button" onClick={onWorkflow}>Add deployment review flowchart</button></footer>
	</section>;
}
