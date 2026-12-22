/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Code, Images, Palette, Search, LayoutTemplate, Upload, X } from 'lucide-react';
import { BlockPack, CloudPacks, DocPack } from './LibraryPacks.tsx';
import { matchingBlocks } from './BlockTools.tsx';
import type { CatalogueEntry, Provider } from './model.ts';
import { rememberShapeLook, storedShapeLook } from './shapeLook.ts';
import { isOpenShape, shapeCategories, shapeDefinitions, shapeLooks, type ShapeId } from './shapes.ts';

/** The full shapes panel behind "More shapes": search, colours for new shapes, and collapsible groups. */
export function ShapeLibrary({ onBack, onClose, onAdd, onWorkflow, onIcons, onLanes, onDrawing, provider, onReady, onResource, onIcon, onProvider, onPatterns }: { provider: Provider; /** Adds something ready made: `card:adr`, `pattern:zero-trust`. */ onReady: (id: string) => void; onResource: (entry: CatalogueEntry, provider: Provider) => void; onIcon: (slug: string) => void; onProvider: (provider: Provider) => void; onPatterns: () => void; onLanes: (direction: 'rows' | 'columns') => void; /** Adds Mermaid or SVG text; says what is wrong when it cannot. */ onDrawing: (text: string) => string | undefined | Promise<string | undefined>; onBack: () => void; onClose: () => void; onAdd: (shape: ShapeId, label: string) => void; onWorkflow: () => void; onIcons: () => void }) {
	const [query, setQuery] = useState('');
	const [look, setLook] = useState(storedShapeLook);
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const search = useRef<HTMLInputElement>(null); const file = useRef<HTMLInputElement>(null);
	const [mermaid, setMermaid] = useState(''); const [problem, setProblem] = useState('');
	const needle = query.trim().toLowerCase();
	const matches = shapeDefinitions.filter(shape => (shape.label + ' ' + shape.category).toLowerCase().includes(needle));
	const colours = shapeLooks.find(item => item.id === look)!;
	const toggle = (category: string) => setClosed(previous => { const next = new Set(previous); if (!next.delete(category)) { next.add(category); } return next; });
	return <section className="shape-library" aria-label="Shapes and documentation" onKeyDown={event => {
		if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
	}}>
		<header className="shape-library-heading"><button aria-label="Back to resources" title="Back to resources" onClick={onBack}><ArrowLeft size={16}/></button><h2>Shapes and documentation</h2><button aria-label="Close shapes" title="Close" onClick={onClose}><X size={16}/></button></header>
		<label className="lab-search"><Search size={14}/><input ref={search} autoFocus aria-label="Search shapes" placeholder="Search shapes" value={query} onChange={event => setQuery(event.target.value)}/></label>
		<div className="shape-looks" role="radiogroup" aria-label="Colour of new shapes"><Palette size={14} aria-hidden="true"/>{shapeLooks.map(item => <button key={item.id} type="button" role="radio" aria-checked={look === item.id} aria-label={item.label} title={item.label + ' · for the next shapes you add'} style={{ background: item.fill, borderColor: item.stroke }} onClick={() => { setLook(item.id); rememberShapeLook(item.id); }}/>)}</div>
		<div className="shape-library-body">
			<DocPack needle={needle} onReady={onReady}/>
			<BlockPack needle={needle} onReady={onReady}/>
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
			{'swimlanes horizontal vertical lanes pool'.includes(needle) && <div className="shape-group"><h3>Swimlanes</h3><div className="shape-grid">
				<button type="button" aria-label="Add horizontal swimlanes" title="Horizontal swimlanes" onClick={() => onLanes('rows')}><svg viewBox="-4 -4 108 108" aria-hidden="true"><path d="M2 14H98V86H2ZM2 38H98M2 62H98M20 14V86" fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/></svg></button>
				<button type="button" aria-label="Add vertical swimlanes" title="Vertical swimlanes" onClick={() => onLanes('columns')}><svg viewBox="-4 -4 108 108" aria-hidden="true"><path d="M8 6H92V94H8ZM36 6V94M64 6V94M8 24H92" fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/></svg></button>
			</div></div>}
			<CloudPacks needle={needle} first={provider} onResource={onResource} onIcon={onIcon} onProvider={onProvider} onIcons={onIcons}/>
			{!matches.length && !matchingBlocks(needle).length && !'swimlanes horizontal vertical lanes pool'.includes(needle) && <p role="status">No shapes match “{query}”. <button onClick={() => { setQuery(''); search.current?.focus(); }}>Clear search</button></p>}
		</div>
		<footer className="shape-library-footer"><p>Drag to place · click to add</p>
			<button type="button" onClick={onPatterns}><LayoutTemplate size={14}/>Templates</button>
			<button type="button" onClick={() => file.current?.click()}><Upload size={14}/>Upload draw.io or SVG</button>
			<input ref={file} type="file" accept=".svg,.drawio,.dio,image/svg+xml" multiple hidden aria-hidden="true" tabIndex={-1} onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ''; setProblem(''); void (async () => { for (const entry of files) { const wrong = await onDrawing(await entry.text()); if (wrong) { setProblem(entry.name + ': ' + wrong); } } })(); }}/>
			<details className="shape-mermaid"><summary><Code size={14}/>Diagram from Mermaid text</summary>
				<textarea aria-label="Mermaid text" rows={6} spellCheck={false} placeholder={'flowchart LR\n  User --> Gateway{Allowed?}\n  Gateway -->|yes| App'} value={mermaid} onChange={event => { setMermaid(event.target.value); setProblem(''); }}/>
				<button type="button" disabled={!mermaid.trim()} onClick={() => { void Promise.resolve(onDrawing(mermaid)).then(wrong => { if (wrong) { setProblem(wrong); } else { setMermaid(''); } }); }}>Draw it</button></details>
			{problem && <p role="alert" className="shape-problem">{problem}</p>}
			<button type="button" onClick={onIcons}><Images size={14}/>Cloud icons and logos</button>
			<button type="button" onClick={onWorkflow}>Add deployment review flowchart</button></footer>
	</section>;
}
