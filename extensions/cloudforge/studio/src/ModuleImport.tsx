/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import type { Position, Provider } from './model.ts';
import { createHostBridge } from './webviewBridge.ts';
import { Check, Plus, Search, X } from 'lucide-react';
import { ProviderMark } from './ProviderMark.tsx';
import { customSource, moduleMatches, orderModules, requiredInputs, type ModuleFilter, type ModuleOrder, type ReadyModule } from './readyModules.ts';

export interface ModuleRequest {
	provider: Provider;
	item?: ReadyModule;
	position?: Position;
	query?: string;
}
export type { ModuleReference } from '../../src/modules/reference.ts';
import type { ModuleReference } from '../../src/modules/reference.ts';

export function useModuleMatches(text: string, provider?: Provider) {
	const query = text.trim().slice(0, 300);
	const [hit, setHit] = useState<{ query: string; matches: string[] }>();
	useEffect(() => {
		if (!query) { return; }
		const bridge = createHostBridge();
		if (!bridge.isHosted) { return; }
		const stop = bridge.subscribe(message => {
			if (message.type === 'readyModuleMatches' && message.query === query && Array.isArray(message.matches)) { setHit(message); }
		});
		const timer = setTimeout(() => bridge.post({ type: 'searchReadyModules', query }), 180);
		return () => { clearTimeout(timer); stop(); };
	}, [query]);
	return moduleMatches(query, hit?.query === query ? hit.matches : [], provider);
}

function inputCountLabel(item: ReadyModule) {
	const count = requiredInputs(item).length;
	return count === 1 ? '1 required input' : (count || 'No') + ' required inputs';
}

export function ModuleContents({ item }: { item: ReadyModule }) {
	return <details className="module-contents">
		<summary>What it can create · {item.resources.length} declarations</summary>
		<p>Some resources depend on your inputs. External dependencies are listed in the source.</p>
		<ul>{item.resources.map(address => <li key={address}><code>{address}</code></li>)}</ul>
	</details>;
}

export function ModuleImport({ request, taken, onClose, onImport, workbench }: {
	workbench?: { initial?: ModuleReference; onFile: (ref: ModuleReference) => void; onRemember: (ref: ModuleReference) => void };
	request: ModuleRequest; taken: string[]; onClose: () => void; onImport: (reference: ModuleReference) => void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const initial = workbench?.initial;
	const [kind, setKind] = useState<ModuleReference['sourceKind']>(initial?.sourceKind ?? 'Registry');
	const [cloud, setCloud] = useState(request.provider);
	const [picked, setPicked] = useState(request.item);
	const [query, setQuery] = useState(request.query ?? '');
	const [provider, setProvider] = useState<ModuleFilter>('');
	const [order, setOrder] = useState<ModuleOrder>('match');
	const hits = useModuleMatches(query);
	const matches = orderModules(hits, order === 'match' && !query.trim() ? 'name' : order, provider);
	const [address, setAddress] = useState(initial?.source.split('?ref=')[0] ?? '');
	const [commit, setCommit] = useState(initial?.source.split('?ref=')[1] ?? '');
	const [error, setError] = useState('');
	const registry = kind === 'Registry';
	const selection = picked && matches.includes(picked) ? picked : matches[0];
	const item = registry ? selection : undefined;
	const search = useRef<HTMLInputElement>(null);
	const preview = useRef<HTMLElement>(null);
	useEffect(() => {
		const element = dialog.current!;
		const previous = document.activeElement;
		element.showModal();
		if (request.item) { preview.current?.focus(); }
		else { search.current?.focus(); }
		return () => { element.close(); if (previous instanceof HTMLElement && previous.isConnected) { previous.focus(); } };
	}, [request.item]);

	function resetChoice() {
		setPicked(undefined);
		setError('');
	}

	function add(name: string, action: string | undefined) {
		const source = registry ? item?.address : customSource(kind, address.trim(), commit.trim());
		if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name) || taken.includes(name)) {
			setError('Use a unique Terraform name starting with a letter or underscore.'); return;
		}
		if (!source) { setError(kind === 'Git' ? 'Use a Git HTTPS or SSH address and a full 40-character commit.' : 'Use a relative folder beginning with ./ or ../.'); return; }
		if (source.length > 1024) { setError('Use a shorter source address.'); return; }
		const send = action === 'file' ? workbench?.onFile : action === 'remember' ? workbench?.onRemember : onImport;
		send?.({ name, source, version: item?.version ?? '', sourceKind: kind, provider: item?.provider ?? cloud });
	}

	const form = <form key={'name-' + (item?.typeName ?? kind)} className="module-form" onSubmit={event => {
		event.preventDefault();
		add(String(new FormData(event.currentTarget).get('moduleName') ?? ''), (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? undefined);
	}}>
		{workbench && !registry && <>
			<div><strong>Use your own module</strong><p>Save the address in this workspace or add it directly. CloudForge does not download the module. Set its inputs in Terraform.</p></div>
			<label>Cloud<select value={cloud} onChange={event => setCloud(event.target.value as Provider)}>
				<option value="azure">Azure</option><option value="aws">AWS</option><option value="gcp">Google Cloud</option>
			</select></label>
		</>}
		{!registry && <label>{kind === 'Git' ? 'Git address' : 'Local folder'}<input required placeholder={kind === 'Git' ? 'git::https://github.com/owner/repo.git' : './modules/network'} value={address} onChange={event => setAddress(event.target.value)} /></label>}
		{kind === 'Git' && <><label>Commit SHA<input required value={commit} onChange={event => setCommit(event.target.value)}/></label><div className="module-notice">External code from {address || 'your Git repository'}. Verify the owner and commit. CloudForge skips engine checks for designs with modules.</div></>}
		{item && <div className="module-notice">External code from <strong>{item.publisher}</strong>. Review before running Terraform. CloudForge skips engine checks for designs with modules.</div>}
		<label>Terraform name<input name="moduleName" maxLength={128} defaultValue={initial?.sourceKind === kind ? initial.name : undefined} required placeholder="e.g. network" onFocus={() => setPicked(item)} onChange={() => setError('')} /></label>
		{error && <p role="alert">{error}</p>}
		{workbench ? <div className="destinations">
			<button type="submit" className="module-add" value="canvas">Add to canvas…</button>
			<button type="submit" value="file">Insert into file…</button>
			{!registry && <button type="submit" value="remember">Save to my modules</button>}
		</div> : <button type="submit" className="module-add"><Plus size={16} aria-hidden="true"/>Add module to canvas</button>}
	</form>;

	return <dialog ref={dialog} className={'module-import' + (registry ? ' is-discovering' : '')} aria-labelledby="module-title" onCancel={event => { event.preventDefault(); onClose(); }}>
		<header>
			<h2 id="module-title">Ready-made modules</h2>
			<div className="module-sources">{(['Registry', 'Git', 'Local'] as const).map(tab =>
				<button key={tab} type="button" aria-pressed={kind === tab} onClick={() => {
					if (tab !== kind) { setKind(tab); setError(''); setAddress(''); setCommit(''); }
				}}>{tab === 'Registry' ? 'Catalogue' : tab}</button>)}</div>
			<button className="module-close" type="button" aria-label="Close module picker" onClick={onClose}><X size={18}/></button>
		</header>
		{!registry ? form : <>
			<div className="module-tools">
				<div className="module-search"><Search size={16} aria-hidden="true"/>
					<input ref={search} aria-label="Search modules" type="search" placeholder="Search by name or purpose" value={query}
						onChange={event => { setQuery(event.target.value); resetChoice(); }} />
				</div>
				<select aria-label="Filter by provider" value={provider} onChange={event => { setProvider(event.target.value as ModuleFilter); resetChoice(); }}>
					<option value="">All providers</option><option value="aws">AWS</option><option value="azure">Azure</option>
					<option value="azuread">Entra ID</option><option value="gcp">Google Cloud</option>
				</select>
				<label>Sort by<select value={order} onChange={event => setOrder(event.target.value as ModuleOrder)}>
					<option value="match">Best match</option><option value="name">Name A–Z</option><option value="required">Fewest required inputs</option>
				</select></label>
			</div>
			{item ? <div className="module-browser">
				<div className="module-results">
					<div role="status">{matches.length} {matches.length === 1 ? 'module' : 'modules'}</div>
					{matches.map(entry => <button key={entry.typeName} type="button" aria-pressed={entry === item} onClick={() => {
						setPicked(entry);
						setError('');
						if (window.matchMedia('(max-width: 760px)').matches) { preview.current?.focus(); }
					}}>
						<ProviderMark provider={entry.address.endsWith('/azuread') ? 'azuread' : entry.provider}/>
						<span><strong>{entry.name}</strong>
							<small>{entry.publisher}</small>
							<small>v{entry.version} · {entry.license} · {inputCountLabel(entry)}</small>
						</span>
						{entry === item && <Check size={17} aria-hidden="true"/>}
					</button>)}
				</div>
				<section className="module-preview" ref={preview} tabIndex={-1} aria-label="Module details">
					<div key={item.typeName} className="module-description">
						<h3>{item.name}</h3>
						<p>{item.summary}</p>
						<dl>
							<dt>External publisher</dt><dd>{item.publisher}</dd>
							<dt>Fixed version</dt><dd>{item.version}</dd>
							<dt>Licence</dt><dd>{item.license}</dd>
						</dl>
						<ModuleContents item={item}/>
						<details><summary>Required inputs · {requiredInputs(item).length}</summary>
							{requiredInputs(item).length ? <ul>{requiredInputs(item).map(name => <li key={name}><code>{name}</code></li>)}</ul> : <p>All inputs are optional.</p>}
						</details>
						<details><summary>Source and licence</summary><code>{item.address}</code><p>{item.source}</p><pre>{item.terms}</pre></details>
					</div>
					{form}
				</section>
			</div> : <div className="module-empty" role="status">
				<strong>No matching modules</strong>
				<p>Try a different description or search across all providers.</p>
				<button type="button" onClick={() => { setQuery(''); setProvider(''); resetChoice(); search.current?.focus(); }}>Show all modules</button>
			</div>}
		</>}
	</dialog>;
}
