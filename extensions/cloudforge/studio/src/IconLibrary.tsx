/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Loading } from './Loading.tsx';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { iconLibraryReady, libraryIconPath, loadIconLibrary, searchIcons, type IconLibraryIndex, type LibraryIcon } from './iconLibrary.ts';

const PAGE = 120;

/** Loads the library index once and filters it; shared by the sidebar section and the Replace icon picker. */
export function useIconLibrary() {
	const [library, setLibrary] = useState<IconLibraryIndex | undefined>(iconLibraryReady);
	const [error, setError] = useState('');
	useEffect(() => {
		const ready = iconLibraryReady();
		if (ready) { setLibrary(ready); return undefined; }
		let active = true;
		loadIconLibrary().then(value => { if (active) { setLibrary(value); } }, failure => { if (active) { setError(String(failure.message)); } });
		return () => { active = false; };
	}, []);
	return { library, error };
}

/** Collection chips, category menu and search box over the bundled Icons & Logos library. */
export function IconLibraryBrowser({ selected, onPick, draggable, autoFocus, initialCollection = '' }: {
	selected?: string;
	onPick: (icon: LibraryIcon) => void;
	draggable?: boolean;
	autoFocus?: boolean;
	initialCollection?: string;
}) {
	const { library, error } = useIconLibrary();
	const [query, setQuery] = useState('');
	const [collection, setCollection] = useState(initialCollection);
	const [category, setCategory] = useState('');
	const [limit, setLimit] = useState(PAGE);
	const search = useRef<HTMLInputElement>(null);
	// The Kubernetes chip spans collections: the community resource icons plus the Kubernetes, Helm and k3s logos and AKS/EKS/GKE.
	const scope = collection === 'k8s' ? { category: category || 'Kubernetes' } : { collection, category };
	const icons = useMemo(() => library ? searchIcons(library.icons, { query, ...scope }) : [], [library, query, collection, category]);
	// Categories that still have icons in the chosen collection.
	const categories = useMemo(() => {
		if (!library) { return []; }
		if (!collection) { return library.categories; }
		const counts = new Map<string, number>();
		for (const icon of library.icons) { if (collection === 'k8s' ? icon.categories.includes('Kubernetes') : icon.collection === collection) { for (const name of icon.categories) { counts.set(name, (counts.get(name) ?? 0) + 1); } } }
		return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id, count]) => ({ id, count }));
	}, [library, collection]);
	const reset = () => setLimit(PAGE);
	const chip = (id: string, label: ReactNode, count?: number) => <button key={id || 'all'} type="button" className="icon-library-chip" aria-pressed={collection === id} onClick={() => { setCollection(id); setCategory(''); reset(); }}>{label}{count !== undefined && <span className="faint">{count.toLocaleString()}</span>}</button>;
	return <div className="icon-library-browser">
		<label className="lab-search"><Search size={14}/><input ref={search} autoFocus={autoFocus} aria-label="Search icons and logos" placeholder="Search icons and logos" value={query} onChange={event => { setQuery(event.target.value); reset(); }}/></label>
		{library && <div className="icon-library-chips" role="group" aria-label="Icon collections">
			{chip('', 'All', library.icons.length)}
			{library.collections.map(entry => chip(entry.id, entry.label, entry.id === 'k8s' ? library.icons.filter(icon => icon.categories.includes('Kubernetes')).length : entry.count))}
		</div>}
		{library && <label className="icon-library-category">Category<select aria-label="Icon category" value={category} onChange={event => { setCategory(event.target.value); reset(); }}>
			<option value="">All categories</option>
			{categories.map(entry => <option key={entry.id} value={entry.id}>{entry.id} ({entry.count})</option>)}
		</select></label>}
		<div className="graphic-icon-grid icon-library-grid" aria-label="Icons and logos">{icons.slice(0, limit).map(icon => {
			const path = libraryIconPath(icon.slug);
			return <button key={icon.slug} type="button" aria-label={'Use ' + icon.title} title={icon.title + ' · ' + icon.license} aria-pressed={selected === path} draggable={draggable}
				onDragStart={draggable ? event => event.dataTransfer.setData('application/x-cloudforge-icon', JSON.stringify({ slug: icon.slug, title: icon.title })) : undefined}
				onClick={() => onPick(icon)}><img src={'./assets/' + path} alt="" loading="lazy" draggable={false}/></button>;
		})}</div>
		{error ? <p role="alert">{error}</p> : !library ? <Loading>Loading icons…</Loading> : !icons.length
			? <p role="status">No icons match. <button type="button" onClick={() => { setQuery(''); setCategory(''); setCollection(''); reset(); search.current?.focus(); }}>Clear filters</button></p>
			: <p className="field-help">{icons.length.toLocaleString()} {icons.length === 1 ? 'icon' : 'icons'} · theSVG library · trademarks belong to their owners</p>}
		{icons.length > limit && <button type="button" onClick={() => setLimit(value => value + PAGE)}>Show more icons</button>}
	</div>;
}

/** Sidebar section beside Shapes: place a logo or icon as a drawing on the canvas. */
export function IconLibrary({ onBack, onAdd }: { onBack: () => void; onAdd: (icon: LibraryIcon) => void }) {
	return <section className="shape-library icon-library" aria-label="Icons and logos" onKeyDown={event => {
		if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack(); }
	}}>
		<header className="shape-library-heading"><button aria-label="Back to resources" onClick={onBack}><ArrowLeft size={16}/></button><h2>Icons &amp; logos</h2></header>
		<div className="shape-library-body"><IconLibraryBrowser autoFocus draggable onPick={onAdd}/></div>
		<footer className="shape-library-footer"><p>Drag to place · click to add</p></footer>
	</section>;
}
