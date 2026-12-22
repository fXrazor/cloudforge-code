/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { memo, useMemo, useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { ComponentThumbnail } from './ComponentLibrary.tsx';
import { designPatterns, patternDrawing } from './designPatterns.ts';
import type { Architecture } from './model.ts';

const Picture = memo(function Picture({ id }: { id: string }) {
	const architecture = useMemo(() => { let count = 0; return { name: '', resources: [], ...patternDrawing(id, () => id + '-' + ++count)! } as Architecture; }, [id]);
	return <ComponentThumbnail architecture={architecture}/>;
});

/** The templates drawer: standard cloud patterns and documentation canvases, each drawn from what it adds. */
export function PatternLibrary({ onAdd, onClose, onDeployable }: { onAdd: (id: string) => void; onClose: () => void; /** Opens the Template Library, whose templates are real Terraform. */ onDeployable?: () => void }) {
	const [query, setQuery] = useState(''); const needle = query.trim().toLowerCase();
	const patterns = designPatterns.filter(item => (item.title + ' ' + item.detail + ' ' + item.words).toLowerCase().includes(needle));
	const drag = (id: string) => ({ draggable: true, onDragStart: (event: React.DragEvent) => event.dataTransfer.setData('application/x-cloudforge-ready', id), onClick: () => onAdd(id) });
	return <section className="shape-library pattern-library" aria-label="Templates" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
		<header className="shape-library-heading"><h2>Templates</h2><button aria-label="Close templates" title="Close" onClick={onClose}><X size={16}/></button></header>
		<label className="lab-search"><Search size={14}/><input autoFocus aria-label="Search templates" placeholder="Search templates" value={query} onChange={event => setQuery(event.target.value)}/></label>
		<div className="shape-library-body">
			{patterns.length > 0 && <><h3>Cloud patterns and documents</h3><ul className="pattern-list">{patterns.map(item => <li key={item.id}><button type="button" aria-label={'Add ' + item.title} title={item.title + ' · click to add, or drag onto the canvas'} {...drag('pattern:' + item.id)}><Picture id={item.id}/><strong>{item.title}</strong><small>{item.detail}</small></button></li>)}</ul></>}
			{!patterns.length && <p role="status">No templates match “{query}”.</p>}
		</div>
		<footer className="shape-library-footer"><span>These are diagrams. They deploy nothing.</span>{onDeployable && <button type="button" onClick={onDeployable}>Deployable Terraform templates<ArrowUpRight size={14}/></button>}</footer>
	</section>;
}
