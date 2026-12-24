/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { CloudDownload, LoaderCircle, RefreshCw, Search, TriangleAlert, X } from 'lucide-react';
import { MAX_CLOUD_IMPORT, type CloudImportRequest, type CloudInventory, type CloudName, type CloudResource } from '../../src/canvas/cloudInventory.ts';
import { cloudGroups, cloudNames, cloudProblem, cloudRows, cloudTypeLabel } from './cloudImport.ts';
import { catalogueIconFor } from './catalogue.ts';
import { ProviderMark } from './ProviderMark.tsx';

export interface CloudImportDialogProps {
	readonly architectureName: string;
	readonly provider: CloudName;
	readonly awsRegion: string;
	readonly awsRegions: readonly string[];
	/** Lists by provider and region; see `cloudListKey`. */
	readonly lists: Readonly<Record<string, { readonly loading: boolean; readonly data?: CloudInventory }>>;
	/** Unsaved canvas edits: the new Terraform joins the saved files. */
	readonly dirty: boolean;
	readonly onLoad: (provider: CloudName, region?: string, refresh?: boolean) => void;
	readonly onLink: (provider: CloudName) => void;
	/** Resolves to what went wrong, or nothing when the resources are on the canvas. */
	readonly onImport: (request: CloudImportRequest) => Promise<string | undefined>;
	readonly onClose: () => void;
}

export const cloudListKey = (provider: CloudName, region?: string) => region ? provider + ':' + region : provider;

const markOf = { azure: 'azure', aws: 'aws', google: 'gcp' } as const;

/** Pick resources that already exist in the linked account; they get Terraform and a place on the canvas. */
export function CloudImportDialog({ architectureName, provider: first, awsRegion, awsRegions, lists, dirty, onLoad, onLink, onImport, onClose }: CloudImportDialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [provider, setProvider] = useState(first);
	const [chosenRegion, setRegion] = useState(awsRegion);
	const [query, setQuery] = useState('');
	const [owned, setOwned] = useState(false);
	const [picked, setPicked] = useState<ReadonlyMap<string, CloudResource>>(new Map());
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string>();
	const region = provider === 'aws' ? chosenRegion : undefined;
	const list = lists[cloudListKey(provider, region)];
	const inventory = list?.data;
	const problem = inventory && cloudProblem(inventory);

	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		const previous = document.activeElement as HTMLElement | null;
		dialog.current?.showModal();
		return () => { shown.current = false; previous?.focus(); };
	}, []);
	useEffect(() => {
		if (!list) { onLoad(provider, region); }
	}, [provider, region, list, onLoad]);

	const rows = useMemo(() => inventory ? cloudRows(inventory, { query, owned }) : [], [inventory, query, owned]);
	const groups = useMemo(() => inventory ? cloudGroups(inventory, rows) : [], [inventory, rows]);
	const hidden = useMemo(() => inventory?.resources.filter(row => row.owner && !row.managed).length ?? 0, [inventory]);
	const full = picked.size >= MAX_CLOUD_IMPORT;

	const change = (next: { provider?: CloudName; region?: string }) => {
		if (next.provider) { setProvider(next.provider); }
		if (next.region) { setRegion(next.region); }
		setPicked(new Map());
		setFailure(undefined);
	};
	const pick = (list: readonly CloudResource[], on: boolean) => setPicked(current => {
		const next = new Map(current);
		for (const row of list) {
			if (!on) { next.delete(row.id); } else if (!row.managed && next.size < MAX_CLOUD_IMPORT) { next.set(row.id, row); }
		}
		return next;
	});
	const add = async () => {
		setBusy(true);
		setFailure(undefined);
		const wrong = await onImport({ provider, ...(region ? { region } : {}), items: [...picked.values()].map(({ type, id, name }) => ({ type, id, name })) });
		if (!shown.current) { return; }
		setBusy(false);
		if (wrong) { setFailure(wrong); } else { onClose(); }
	};

	return <dialog ref={dialog} className="draft-save-dialog cloud-import-dialog" aria-labelledby="cloud-import-title" onCancel={event => { event.preventDefault(); onClose(); }}>
		<header className="draft-save-header">
			<div>
				<h2 id="cloud-import-title">Import from the cloud</h2>
				<p>Choose what already exists in your account. CloudForge writes the Terraform and draws it in {architectureName}. Nothing in the cloud changes.</p>
			</div>
			<button type="button" className="quiet-button" aria-label="Close" onClick={onClose}><X size={16} /></button>
		</header>
		<div className="cloud-import-tools">
			<div className="cloud-import-clouds" role="group" aria-label="Cloud">
				{(['azure', 'aws', 'google'] as const).map(name => <button key={name} type="button" aria-pressed={provider === name} disabled={busy} onClick={() => change({ provider: name })}><ProviderMark provider={markOf[name]} />{cloudNames[name]}</button>)}
			</div>
			{provider === 'aws' && <select aria-label="AWS region" value={chosenRegion} disabled={busy} onChange={event => change({ region: event.currentTarget.value })}>
				{[...new Set([chosenRegion, ...awsRegions])].map(name => <option key={name}>{name}</option>)}
			</select>}
			<label className="cloud-import-search"><Search size={14} aria-hidden="true" /><input type="search" aria-label="Search resources" placeholder="Search by name, type or place" value={query} onChange={event => setQuery(event.currentTarget.value)} /></label>
			<button type="button" className="quiet-button" aria-label="Refresh the list" title="Refresh the list" disabled={busy || !!list?.loading} onClick={() => onLoad(provider, region, true)}><RefreshCw size={14} /></button>
		</div>
		<div className="draft-save-body cloud-import-list" aria-busy={!!list?.loading}>
			{!inventory && <p className="cloud-import-empty" role="status"><LoaderCircle size={16} className="spin" /> Looking at what is in {cloudNames[provider]}…</p>}
			{problem && <div className="cloud-import-empty"><p role="status">{problem.text}</p>{problem.link && <button type="button" className="quiet-button" onClick={() => onLink(provider)}>Open Cloud Accounts</button>}</div>}
			{inventory && !problem && !rows.length && <p className="cloud-import-empty">{query ? 'Nothing matches this search.' : region ? `Nothing to import in ${region}. Try another region.` : 'Nothing to import in this account.'}</p>}
			{groups.map(group => {
				const free = group.rows.filter(row => !row.managed);
				const on = free.filter(row => picked.has(row.id)).length;
				return <section key={group.key} aria-label={group.label}>
					<label className="cloud-import-group"><input type="checkbox" disabled={busy || !free.length || (full && !on)} checked={!!free.length && on === free.length} ref={box => { if (box) { box.indeterminate = on > 0 && on < free.length; } }} onChange={event => pick(free, event.currentTarget.checked)} /><strong>{group.label}</strong><span>{group.rows.length}</span></label>
					<ul>{group.rows.map(row => {
						const icon = catalogueIconFor(row.type);
						return <li key={row.id}><label title={row.id}>
							<input type="checkbox" disabled={busy || row.managed || (full && !picked.has(row.id))} checked={!!row.managed || picked.has(row.id)} onChange={event => pick([row], event.currentTarget.checked)} />
							{icon ? <img src={'./assets/' + icon} alt="" /> : <i aria-hidden="true" />}
							<span className="cloud-import-name">{row.name}</span>
							<small>{cloudTypeLabel(row.type)}</small>
							<small>{row.managed ? 'Already here' : row.owner ? `Belongs to ${row.owner}` : row.location}</small>
						</label></li>;
					})}</ul>
				</section>;
			})}
			{inventory && !problem && <p className="field-help">
				{[
					hidden && !owned && `${hidden} ${hidden === 1 ? 'resource belongs' : 'resources belong'} to something else, such as a cluster, a machine or the default network.`,
					inventory.unreadable && `${inventory.unreadable} ${inventory.unreadable === 1 ? 'kind' : 'kinds'} could not be read with this account.`,
					inventory.unsupported && `${inventory.unsupported} ${inventory.unsupported === 1 ? 'kind' : 'kinds'} in this account cannot be imported yet.`,
					inventory.truncated && 'The list is not complete, because this account has too many resources.',
				].filter(Boolean).join(' ')}
				{hidden > 0 && <> <button type="button" className="link-button" onClick={() => setOwned(value => !value)}>{owned ? 'Hide those' : 'Show those too'}</button></>}
			</p>}
		</div>
		<footer className="draft-save-footer">
			<div className="cloud-import-status" role={failure ? 'alert' : 'status'}>
				{failure ? <><TriangleAlert size={14} /> {failure}</>
					: busy ? <><LoaderCircle size={14} className="spin" /> Reading the settings and checking them with a plan. This can take a few minutes. You can close this window; CloudForge asks before it adds anything.</>
						: dirty ? 'Save or undo the open changes on the canvas first.'
							: full ? `At most ${MAX_CLOUD_IMPORT} at once. Import these first.` : picked.size ? 'Import things that use each other together, so that they stay connected.' : ''}
			</div>
			<button type="button" className="quiet-button" onClick={onClose}>{busy ? 'Close' : 'Cancel'}</button>
			<button type="button" className="primary-button" disabled={busy || dirty || !picked.size} onClick={() => { void add(); }}><CloudDownload size={14} /> {picked.size ? `Import ${picked.size}` : 'Import'}</button>
		</footer>
	</dialog>;
}
