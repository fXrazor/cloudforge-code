/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import type { Position, Provider } from './model.ts';
import { createHostBridge } from './webviewBridge.ts';
import { customSource, moduleMatches, type ReadyModule } from './readyModules.ts';

export interface ModuleRequest {
	provider: Provider;
	item?: ReadyModule;
	position?: Position;
	query?: string;
}
export interface ModuleReference {
	name: string;
	source: string;
	version: string;
	sourceKind: 'Registry' | 'Git' | 'Local';
	provider: Provider;
}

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

export function ModuleContents({ item }: { item: ReadyModule }) {
	return <details className="module-contents">
		<summary>What it can create · {item.resources.length} declarations</summary>
		<p>Some resources depend on your inputs. External dependencies are listed in the source.</p>
		<ul>{item.resources.map(address => <li key={address}><code>{address}</code></li>)}</ul>
	</details>;
}

export function ModuleImport({ request, taken, onClose, onImport }: {
	request: ModuleRequest; taken: string[]; onClose: () => void; onImport: (reference: ModuleReference) => void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [kind, setKind] = useState<ModuleReference['sourceKind']>('Registry');
	const [item, setItem] = useState(request.item);
	const [query, setQuery] = useState(request.query ?? '');
	const matches = useModuleMatches(query);
	const [name, setName] = useState('');
	const [address, setAddress] = useState('');
	const [commit, setCommit] = useState('');
	const [error, setError] = useState('');
	const registry = kind === 'Registry';
	const source = registry ? item?.address : customSource(kind, address.trim(), commit.trim());
	useEffect(() => {
		const element = dialog.current!;
		const previous = document.activeElement;
		element.showModal();
		return () => { element.close(); if (previous instanceof HTMLElement && previous.isConnected) { previous.focus(); } };
	}, []);
	function add() {
		if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name) || taken.includes(name)) {
			setError('Use a unique Terraform name starting with a letter or underscore.'); return;
		}
		if (!source) { setError(kind === 'Git' ? 'Use a Git HTTPS or SSH address and a full 40-character commit.' : 'Use a relative folder beginning with ./ or ../.'); return; }
		onImport({ name, source, version: registry && item ? item.version : '', sourceKind: kind, provider: registry && item ? item.provider : request.provider });
	}
	return <dialog ref={dialog} className="module-import" aria-labelledby="module-title" onCancel={event => { event.preventDefault(); onClose(); }}>
		<header className="section-title"><h2 id="module-title">Ready-made modules</h2><button type="button" aria-label="Close module picker" onClick={onClose}>×</button></header>
		<form className="module-form" onSubmit={event => { event.preventDefault(); add(); }}>
			<div className="tab-bar">{(['Registry', 'Git', 'Local'] as const).map(tab =>
				<button key={tab} type="button" aria-pressed={kind === tab} onClick={() => { setKind(tab); setError(''); setAddress(''); }}>{tab === 'Registry' ? 'Catalogue' : tab}</button>)}</div>
			{registry && !item && <>
				<label>Search modules<input type="search" placeholder="Try private subnets on AWS" value={query} onChange={event => setQuery(event.target.value)} /></label>
				{matches.map(entry => <button type="button" className="module-card" key={entry.typeName} onClick={() => setItem(entry)}>
					<strong>{entry.name}</strong><span>{entry.summary}</span><small>{entry.publisher} · {entry.version} · {entry.license}</small>
				</button>)}
				{!matches.length && <p role="status">No matching modules. Try a provider or service name.</p>}
			</>}
			{registry && item && <>
				<button type="button" className="quiet-button" onClick={() => { setItem(undefined); setQuery(''); setError(''); }}>Browse all modules</button>
				<div><strong>{item.name}</strong><p>{item.summary}</p><code>{item.address}</code></div>
				<div className="module-notice">External code from <strong>{item.publisher}</strong> · version {item.version} · {item.license}. Review the source before running Terraform. CloudForge skips engine checks for designs with modules.</div>
				<ModuleContents item={item}/>
				<details><summary>Source and licence</summary><code>{item.source}</code><pre>{item.terms}</pre></details>
			</>}
			{!registry && <label>{kind === 'Git' ? 'Git address' : 'Local folder'}<input placeholder={kind === 'Git' ? 'git::https://github.com/owner/repo.git' : './modules/network'} value={address} onChange={event => setAddress(event.target.value)} /></label>}
			{kind === 'Git' && <><label>Commit SHA<input value={commit} onChange={event => setCommit(event.target.value)}/></label><div className="module-notice">External code from {address || 'your Git repository'}. Verify the owner and commit. CloudForge skips engine checks for designs with modules.</div></>}
			{(!registry || item) && <>
				<label>Terraform name<input required value={name} placeholder="network" onChange={event => { setName(event.target.value); setError(''); }} /></label>
				{error && <p role="alert">{error}</p>}
				<button type="submit" className="module-add">Add module to canvas</button>
			</>}
		</form>
	</dialog>;
}
