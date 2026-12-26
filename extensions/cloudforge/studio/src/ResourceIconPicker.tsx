/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Loading } from './Loading.tsx';
import { useEffect, useMemo, useState, type Dispatch } from 'react';
import { Search } from 'lucide-react';
import { ContextPopover } from './ContextPopover.tsx';
import type { Action, CatalogueEntry, Provider, Resource } from './model.ts';
import { catalogueReady, loadCatalogue } from './catalogue.ts';
import { providerNames } from './fixture.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { ProviderMark } from './ProviderMark.tsx';
import { IconLibraryBrowser } from './IconLibrary.tsx';
import { isLibraryIconPath, libraryIconPath } from './iconLibrary.ts';

/** Picker source: a provider's resource catalogue, or the bundled Icons & Logos library. */
type IconSource = Provider | 'library';

export function ResourceIconPicker({ resource, dispatch }: { resource: Resource; dispatch: Dispatch<Action> }) {
	return <div className="resource-icon-control"><ContextPopover label="Replace icon" icon={<img className="graphic-picker-trigger" src={'./assets/' + resourceGraphic(resource).icon} alt=""/>} description="Choose a graphic from a provider catalogue or the Icons & Logos library."><IconCatalogue resource={resource} dispatch={dispatch}/></ContextPopover></div>;
}

function IconCatalogue({ resource, dispatch }: { resource: Resource; dispatch: Dispatch<Action> }) {
	const [source, setSource] = useState<IconSource>(isLibraryIconPath(resource.iconOverride?.icon) ? 'library' : resource.iconOverride?.provider ?? resource.provider);
	const provider: Provider = source === 'library' ? resource.provider : source;
	const [entries, setEntries] = useState<CatalogueEntry[] | undefined>(source === 'library' ? undefined : catalogueReady(provider)?.entries);
	const [shownSource, setShownSource] = useState(source);
	const [error, setError] = useState(''); const [query, setQuery] = useState(''); const [limit, setLimit] = useState(72);
	if (source !== shownSource) {
		setShownSource(source);
		setEntries(source === 'library' ? undefined : catalogueReady(provider)?.entries);
		setError('');
	}
	useEffect(() => {
		if (source === 'library') { return undefined; }
		const ready = catalogueReady(provider);
		if (ready) { setEntries(ready.entries); return undefined; }
		let active = true; setError('');
		loadCatalogue(provider).then(snapshot => { if (active) { setEntries(snapshot.entries); } }, error => { if (active) { setError(String(error.message)); } });
		return () => { active = false; };
	}, [source, provider]);
	const icons = useMemo(() => {
		const matches = (entries ?? []).filter(entry => (entry.label + ' ' + entry.service + ' ' + entry.type).toLowerCase().includes(query.trim().toLowerCase()));
		return [...new Map(matches.map(entry => [entry.icon, entry])).values()];
	}, [entries, query]);
	const sourcePicker = <label className="graphic-provider">{source === 'library' ? <img className="graphic-source-mark" src="./assets/icon-library/thesvg/kubernetes.svg" alt=""/> : <ProviderMark provider={provider}/>}<select aria-label="Icon provider" value={source} onChange={event => { setSource(event.target.value as IconSource); setLimit(72); }}>{Object.entries(providerNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}<option value="library">Icons &amp; logos (brands, Kubernetes…)</option></select></label>;
	const restore = <button disabled={!resource.iconOverride && !resource.iconKind} onClick={() => dispatch({ type: 'update', id: resource.id, patch: { iconOverride: undefined, iconKind: undefined } })}>Restore resource icon</button>;
	if (source === 'library') {
		return <div className="graphic-catalogue">
			{sourcePicker}
			<IconLibraryBrowser autoFocus selected={resourceGraphic(resource).icon} onPick={icon => dispatch({ type: 'update', id: resource.id, patch: { iconOverride: { icon: libraryIconPath(icon.slug), label: icon.title, provider: resource.provider } } })}/>
			{restore}
		</div>;
	}
	return <div className="graphic-catalogue">
		<label className="lab-search"><Search size={14}/><input autoFocus aria-label="Search icons" placeholder="Search service or icon" value={query} onChange={event => { setQuery(event.target.value); setLimit(72); }}/></label>
		{sourcePicker}
		<div className="graphic-icon-grid" aria-label="Provider icons">{icons.slice(0, limit).map(entry => <button key={entry.icon} aria-label={'Use ' + entry.label + ' icon'} title={entry.label} aria-pressed={resourceGraphic(resource).icon === entry.icon} onClick={() => dispatch({ type: 'update', id: resource.id, patch: { iconOverride: { icon: entry.icon, label: entry.label, provider } } })}><img src={'./assets/' + entry.icon} alt="" loading="lazy"/></button>)}</div>
		{error ? <p role="alert">{error}</p> : !entries ? <Loading>Loading icons…</Loading> : !icons.length ? <p role="status">No matching icons. Try another provider or search.</p> : <p className="field-help">{icons.length} bundled icons · Graphic only</p>}
		{icons.length > limit && <button onClick={() => setLimit(value => value + 72)}>Show more icons</button>}
		{restore}
	</div>;
}
