/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import type { Position, Provider } from './model.ts';
import { Plus, X } from 'lucide-react';
import type { ReadyModule } from './readyModules.ts';
import { customSource, moduleBlock, personalImport, type ModuleReference } from '../../src/modules/reference.ts';

export interface ModuleRequest {
	provider: Provider;
	position?: Position;
}
export type { ModuleReference };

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
	const [kind, setKind] = useState<'Git' | 'Local'>(initial?.sourceKind === 'Git' ? 'Git' : 'Local');
	const [cloud, setCloud] = useState(request.provider);
	const [name, setName] = useState(initial?.name ?? '');
	const [address, setAddress] = useState(initial?.source.split('?ref=')[0] ?? '');
	const [commit, setCommit] = useState(initial?.source.split('?ref=')[1] ?? '');
	const [error, setError] = useState('');
	const source = customSource(kind, address.trim(), commit.trim());
	const reference = personalImport({ name, source, version: '', sourceKind: kind, provider: cloud });
	const duplicate = taken.includes(name);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		const element = dialog.current!;
		const previous = document.activeElement;
		element.showModal();
		input.current?.focus();
		return () => { element.close(); if (previous instanceof HTMLElement && previous.isConnected) { previous.focus(); } };
	}, []);

	return <dialog ref={dialog} className="module-import" aria-labelledby="module-title" onCancel={event => { event.preventDefault(); onClose(); }}>
		<header>
			<h2 id="module-title">Import module</h2>
			<div className="module-sources">{(['Local', 'Git'] as const).map(tab =>
				<button key={tab} type="button" aria-pressed={kind === tab} onClick={() => {
					if (tab !== kind) { setKind(tab); setError(''); setAddress(''); setCommit(''); }
				}}>{tab}</button>)}</div>
			<button className="module-close" type="button" aria-label="Close module import" onClick={onClose}><X size={18}/></button>
		</header>
		<form className="module-form" onChange={() => setError('')} onSubmit={event => {
			event.preventDefault();
			if (!reference || duplicate) {
				setError(duplicate ? 'This module name is already in use.' : !/^[A-Za-z_][\w-]{0,127}$/.test(name)
					? 'Start the name with a letter or underscore. Use letters, numbers, underscores or hyphens.'
					: kind === 'Git' ? 'Use a Git HTTPS or SSH address and a full 40-character commit.' : 'Use a relative folder such as ./modules/network or ../shared/network.');
				return;
			}
			const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
			const send = action === 'file' ? workbench?.onFile : action === 'remember' ? workbench?.onRemember : onImport;
			send?.(reference);
		}}>
			<label>{kind === 'Git' ? 'Git address' : 'Local folder'}<input ref={input} required maxLength={1024} placeholder={kind === 'Git' ? 'git::https://github.com/owner/repo.git' : './modules/network'} value={address} onChange={event => setAddress(event.target.value)} /></label>
			{kind === 'Git' && <>
				<label>Commit SHA<input required maxLength={40} value={commit} onChange={event => setCommit(event.target.value)}/></label>
				<div className="module-notice">External code. Verify the repository owner and commit before importing.</div>
			</>}
			<label>Cloud<select value={cloud} onChange={event => setCloud(event.target.value as Provider)}>
				<option value="azure">Azure</option><option value="aws">AWS</option><option value="gcp">Google Cloud</option>
			</select></label>
			<label>Terraform name<input maxLength={128} required placeholder="network" value={name} onChange={event => setName(event.target.value)} /></label>
			{reference && !duplicate && <div className="module-notice">Terraform preview<pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{moduleBlock(reference, {})}</pre></div>}
			<p>CloudForge adds a reference without downloading the module. Set inputs in Terraform. Engine checks are skipped for designs with modules.</p>
			{error && <p role="alert">{error}</p>}
			{workbench ? <div className="destinations">
				<button type="submit" className="module-add" value="canvas">Add to canvas…</button>
				<button type="submit" value="file">Insert into file…</button>
				<button type="submit" value="remember">Save to my modules</button>
			</div> : <button type="submit" className="module-add"><Plus size={16} aria-hidden="true"/>Add module to canvas</button>}
		</form>
	</dialog>;
}
