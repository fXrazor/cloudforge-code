/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, CloudDownload, LoaderCircle, RefreshCw, Rocket, Search, TriangleAlert, X } from 'lucide-react';
import { MAX_CLOUD_IMPORT, type CloudImportAnswer, type CloudImportRequest, type CloudInventory, type CloudName, type CloudResource } from '../../src/canvas/cloudInventory.ts';
import { cloudGroups, cloudNames, cloudProblem, cloudRows, cloudTypeLabel, importable, needsLink } from './cloudImport.ts';
import { catalogueIconFor } from './catalogue.ts';
import type { AddedTerraform } from './inputFiles.ts';
import { ProviderMark } from './ProviderMark.tsx';

export interface CloudImportDialogProps {
	readonly open: boolean;
	/** Goes straight to the resources of this cloud. A new `turn` starts again. */
	readonly start?: CloudName;
	readonly turn: number;
	readonly architectureName: string;
	readonly awsRegion: string;
	readonly awsRegions: readonly string[];
	/** Lists by provider and region; see `cloudListKey`. */
	readonly lists: Readonly<Record<string, { readonly loading: boolean; readonly data?: CloudInventory }>>;
	/** Unsaved canvas edits: the new Terraform joins the saved files. */
	readonly dirty: boolean;
	readonly onLoad: (provider: CloudName, region?: string, refresh?: boolean) => void;
	readonly onLink: (provider: CloudName) => void;
	readonly onRead: (request: CloudImportRequest) => Promise<CloudImportAnswer>;
	readonly onAdd: (reviewId: string) => Promise<AddedTerraform>;
	readonly onDeploy: () => void;
	/** Reading ended while the window was closed. */
	readonly onReady: () => void;
	readonly onClose: () => void;
}

type Step = 'account' | 'choose' | 'review' | 'done';

export const cloudListKey = (provider: CloudName, region?: string) => region ? provider + ':' + region : provider;

const clouds: readonly CloudName[] = ['azure', 'aws', 'google'];
const markOf = { azure: 'azure', aws: 'aws', google: 'gcp' } as const;
const steps: readonly (readonly [Step, string])[] = [['account', 'Account'], ['choose', 'Resources'], ['review', 'Review'], ['done', 'Deploy']];
const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;

function TypeIcon({ type }: { readonly type: string }) {
	const icon = catalogueIconFor(type);
	return icon ? <img src={'./assets/' + icon} alt="" /> : <i aria-hidden="true" />;
}

function Elapsed({ since }: { readonly since: number }) {
	const [now, setNow] = useState(since);
	useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
	const seconds = Math.max(0, Math.round((now - since) / 1000));
	return <span className="cloud-import-time" aria-hidden="true">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}

/** Brings resources that already exist in a linked account into the architecture: account, resources, review, deploy. */
export function CloudImportDialog({ open, start, turn, architectureName, awsRegion, awsRegions, lists, dirty, onLoad, onLink, onRead, onAdd, onDeploy, onReady, onClose }: CloudImportDialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [step, setStep] = useState<Step>('account');
	const [provider, setProvider] = useState<CloudName>(start ?? 'azure');
	const [chosenRegion, setRegion] = useState(awsRegion);
	const [query, setQuery] = useState('');
	const [owned, setOwned] = useState(false);
	const [picked, setPicked] = useState<ReadonlyMap<string, CloudResource>>(new Map());
	const [reading, setReading] = useState<{ readonly count: number; readonly since: number }>();
	const [answer, setAnswer] = useState<CloudImportAnswer>();
	const [adding, setAdding] = useState(false);
	const [added, setAdded] = useState<AddedTerraform>();
	const regionOf = (name: CloudName) => name === 'aws' ? chosenRegion : undefined;
	const region = regionOf(provider);
	const list = lists[cloudListKey(provider, region)];
	const inventory = list?.data;
	const problem = inventory && cloudProblem(inventory);
	const review = answer?.ok ? answer.review : undefined;

	/** Answers of a reading that was stopped do not count. */
	const readings = useRef(0);
	const isOpen = useRef(open);
	useEffect(() => { isOpen.current = open; }, [open]);
	useEffect(() => {
		if (!open) { return; }
		const previous = document.activeElement as HTMLElement | null;
		const element = dialog.current;
		element?.showModal();
		return () => { element?.close(); previous?.focus(); };
	}, [open]);
	useEffect(() => {
		// What is being read or waits for a review stays when the window opens again.
		if (reading || review && step === 'review') { return; }
		setPicked(new Map());
		setAnswer(undefined);
		setAdded(undefined);
		setQuery('');
		if (start) { setProvider(start); }
		setStep(start ? 'choose' : 'account');
	// Only a new opening starts again.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [turn]);
	useEffect(() => {
		if (!open || step !== 'account' && step !== 'choose') { return; }
		for (const name of step === 'account' ? clouds : [provider]) {
			const place = name === 'aws' ? chosenRegion : undefined;
			if (!lists[cloudListKey(name, place)]) { onLoad(name, place); }
		}
	}, [open, step, provider, chosenRegion, lists, onLoad]);
	useEffect(() => {
		if (!open) { return; }
		// Back from Cloud Accounts, where the account may have been linked or signed in.
		const again = () => {
			for (const name of clouds) {
				const place = name === 'aws' ? chosenRegion : undefined;
				const known = lists[cloudListKey(name, place)];
				if (known?.data && !known.loading && needsLink(known.data)) { onLoad(name, place, true); }
			}
		};
		addEventListener('focus', again);
		return () => removeEventListener('focus', again);
	}, [open, chosenRegion, lists, onLoad]);

	const rows = useMemo(() => inventory ? cloudRows(inventory, { query, owned }) : [], [inventory, query, owned]);
	const groups = useMemo(() => inventory ? cloudGroups(inventory, rows) : [], [inventory, rows]);
	const hidden = useMemo(() => inventory?.resources.filter(row => row.owner && !row.managed).length ?? 0, [inventory]);
	const full = picked.size >= MAX_CLOUD_IMPORT;
	const free = rows.filter(row => !row.managed);
	const allShown = free.length > 0 && free.every(row => picked.has(row.id));

	const choose = (next: { provider?: CloudName; region?: string }) => {
		if (next.provider && next.provider !== provider || next.region && next.region !== chosenRegion) { setPicked(new Map()); }
		if (next.provider) { setProvider(next.provider); }
		if (next.region) { setRegion(next.region); }
	};
	const pick = (list: readonly CloudResource[], on: boolean) => setPicked(current => {
		const next = new Map(current);
		for (const row of list) {
			if (!on) { next.delete(row.id); } else if (!row.managed && next.size < MAX_CLOUD_IMPORT) { next.set(row.id, row); }
		}
		return next;
	});
	const read = async () => {
		const mine = ++readings.current;
		setStep('review');
		setAnswer(undefined);
		setReading({ count: picked.size, since: Date.now() });
		const result = await onRead({ provider, ...(region ? { region } : {}), items: [...picked.values()].map(({ type, id, name }) => ({ type, id, name })) });
		if (mine !== readings.current) { return; }
		setReading(undefined);
		setAnswer(result);
		if (!isOpen.current) { onReady(); }
	};
	const back = () => {
		readings.current++;
		setReading(undefined);
		setAnswer(undefined);
		setAdded(undefined);
		setStep(step === 'choose' ? 'account' : 'choose');
	};
	const add = async () => {
		if (!review) { return; }
		setAdding(true);
		setAdded(undefined);
		const result = await onAdd(review.id);
		setAdding(false);
		setAdded(result);
		if (result.ok) { setPicked(new Map()); setStep('done'); }
	};

	const at = steps.findIndex(([name]) => name === step);
	const leftOut = answer?.ok ? answer.review.leftOut : answer?.leftOut ?? [];
	const LeftOut = leftOut.length > 0 && <section aria-label="Left out">
		<h3><TriangleAlert size={14} /> Left out: {leftOut.length}</h3>
		<ul>{leftOut.map((item, index) => <li key={index} className="cloud-import-left"><TypeIcon type={item.type} /><span className="cloud-import-name">{item.name || cloudTypeLabel(item.type)}</span><p>{item.reason}</p></li>)}</ul>
	</section>;

	return <dialog ref={dialog} className="draft-save-dialog cloud-import-dialog" aria-labelledby="cloud-import-title" onCancel={event => { event.preventDefault(); onClose(); }}>
		<header className="draft-save-header">
			<div>
				<h2 id="cloud-import-title">Import from the cloud</h2>
				<p>Turn what already runs in your account into Terraform in {architectureName}.</p>
			</div>
			<button type="button" className="quiet-button" aria-label="Close" onClick={onClose}><X size={16} /></button>
		</header>
		<ol className="cloud-import-steps">
			{steps.map(([name, label], index) => <li key={name} aria-current={index === at ? 'step' : undefined} className={index < at ? 'is-done' : ''}><span aria-hidden="true">{index < at ? <Check size={12} /> : index + 1}</span>{label}</li>)}
		</ol>

		{step === 'account' && <div className="draft-save-body cloud-import-accounts">
			{clouds.map(name => {
				const known = lists[cloudListKey(name, regionOf(name))];
				const data = known?.loading ? undefined : known?.data;
				const wrong = data && cloudProblem(data);
				const count = data ? importable(data) : 0;
				const link = data && needsLink(data);
				return <section key={name} aria-label={cloudNames[name]}>
					<ProviderMark provider={markOf[name]} />
					<div>
						<strong>{cloudNames[name]}{data?.account && !wrong ? <small>{data.account}</small> : null}</strong>
						<p role="status">{!data ? <><LoaderCircle size={13} className="spin" /> Looking at the account…</> : wrong ? wrong.text : `${plural(count, 'resource')} to import${name === 'aws' ? ` in ${chosenRegion}` : ''}.`}</p>
					</div>
					{data && wrong && !link && <button type="button" className="quiet-button" onClick={() => onLoad(name, regionOf(name), true)}>Try again</button>}
					{link ? <button type="button" className="quiet-button" onClick={() => onLink(name)}>{data.status === 'unlinked' ? 'Link account' : 'Check sign-in'}</button>
						: <button type="button" className="primary-button" disabled={!data || !!wrong} aria-label={`Choose resources from ${cloudNames[name]}`} onClick={() => { choose({ provider: name }); setStep('choose'); }}>Choose <ArrowRight size={14} /></button>}
				</section>;
			})}
			<p className="field-help">CloudForge only reads your account. Nothing in the cloud changes until you deploy.</p>
		</div>}

		{step === 'choose' && <>
			<div className="cloud-import-tools">
				<span className="cloud-import-from"><ProviderMark provider={markOf[provider]} />{inventory?.account ?? cloudNames[provider]}</span>
				{provider === 'aws' && <select aria-label="AWS region" value={chosenRegion} onChange={event => choose({ region: event.currentTarget.value })}>
					{[...new Set([chosenRegion, ...awsRegions])].map(name => <option key={name}>{name}</option>)}
				</select>}
				<label className="cloud-import-search"><Search size={14} aria-hidden="true" /><input type="search" aria-label="Search resources" placeholder="Search by name, type or place" value={query} onChange={event => setQuery(event.currentTarget.value)} /></label>
				<button type="button" className="quiet-button" disabled={!free.length || full && !allShown} onClick={() => pick(free, !allShown)}>{allShown ? 'Clear these' : 'Select all'}</button>
				<button type="button" className="quiet-button" aria-label="Refresh the list" title="Refresh the list" disabled={!!list?.loading} onClick={() => onLoad(provider, region, true)}><RefreshCw size={14} /></button>
			</div>
			<div className="draft-save-body cloud-import-list" aria-busy={!!list?.loading}>
				{!inventory && <p className="cloud-import-empty" role="status"><LoaderCircle size={16} className="spin" /> Looking at what is in {cloudNames[provider]}…</p>}
				{problem && <div className="cloud-import-empty"><p role="status">{problem.text}</p>{problem.link && <button type="button" className="quiet-button" onClick={() => onLink(provider)}>Open Cloud Accounts</button>}</div>}
				{inventory && !problem && !rows.length && <p className="cloud-import-empty">{query ? 'Nothing matches this search.' : region ? `Nothing to import in ${region}. Try another region.` : 'Nothing to import in this account.'}</p>}
				{groups.map(group => {
					const some = group.rows.filter(row => !row.managed);
					const on = some.filter(row => picked.has(row.id)).length;
					return <section key={group.key} aria-label={group.label}>
						<label className="cloud-import-group"><input type="checkbox" disabled={!some.length || (full && !on)} checked={!!some.length && on === some.length} ref={box => { if (box) { box.indeterminate = on > 0 && on < some.length; } }} onChange={event => pick(some, event.currentTarget.checked)} /><strong>{group.label}</strong><span>{group.rows.length}</span></label>
						<ul>{group.rows.map(row => <li key={row.id}><label title={row.id}>
							<input type="checkbox" disabled={row.managed || (full && !picked.has(row.id))} checked={!!row.managed || picked.has(row.id)} onChange={event => pick([row], event.currentTarget.checked)} />
							<TypeIcon type={row.type} />
							<span className="cloud-import-name">{row.name}</span>
							<small>{cloudTypeLabel(row.type)}</small>
							<small>{row.managed ? 'Already here' : row.owner ? `Belongs to ${row.owner}` : row.location}</small>
						</label></li>)}</ul>
					</section>;
				})}
				{inventory && !problem && <p className="field-help">
					{[
						hidden && !owned && `${plural(hidden, 'resource belongs', 'resources belong')} to something else, such as a cluster, a machine or the default network.`,
						inventory.unreadable && `${plural(inventory.unreadable, 'kind')} could not be read with this account.`,
						inventory.unsupported && `${plural(inventory.unsupported, 'kind')} in this account cannot be imported yet.`,
						inventory.truncated && 'The list is not complete, because this account has too many resources.',
					].filter(Boolean).join(' ')}
					{hidden > 0 && <> <button type="button" className="link-button" onClick={() => setOwned(value => !value)}>{owned ? 'Hide those' : 'Show those too'}</button></>}
				</p>}
			</div>
		</>}

		{step === 'review' && reading && <div className="draft-save-body"><div className="cloud-import-empty" role="status">
			<LoaderCircle size={22} className="spin" />
			<p><strong>Reading {plural(reading.count, 'resource')} from {cloudNames[provider]}</strong> <Elapsed since={reading.since} /></p>
			<p>CloudForge writes the Terraform, then checks with a plan that it matches the cloud. This often takes a minute or two, and longer for many resources. You can close this window: it comes back when the review is ready.</p>
		</div></div>}

		{step === 'review' && answer && !answer.ok && <div className="draft-save-body cloud-import-review">
			<div className="cloud-import-empty"><p role="alert"><TriangleAlert size={14} /> {answer.message}</p>{answer.link && <button type="button" className="quiet-button" onClick={() => onLink(provider)}>Open Cloud Accounts</button>}</div>
			{LeftOut}
		</div>}

		{step === 'review' && review && <div className="draft-save-body cloud-import-review">
			<section aria-label="Ready to add">
				<h3>Ready to add: {review.resources.length}</h3>
				<ul>{review.resources.map(item => <li key={item.address}>
					<TypeIcon type={item.address.split('.')[0]} />
					<span className="cloud-import-name">{item.name}</span>
					<code>{item.address}</code>
					{item.changes.length > 0 && <p>Not exactly as in the cloud: the first deployment would set {item.changes.join(', ')}.</p>}
				</li>)}</ul>
			</section>
			{LeftOut}
			{review.secrets.length > 0 && <p className="field-help">The cloud does not give out passwords. Set {review.secrets.join(', ')} under Variables before you deploy.</p>}
			<details><summary>Terraform for {review.files.join(', ')}</summary>
				{review.notes.length > 0 && <ul className="cloud-import-notes">{review.notes.map(note => <li key={note}>{note}</li>)}</ul>}
				<pre tabIndex={0}>{review.terraform}</pre>
			</details>
		</div>}

		{step === 'done' && <div className="draft-save-body"><div className="cloud-import-empty">
			<Check size={26} className="cloud-import-ok" />
			<p><strong>{plural(review?.resources.length ?? 0, 'resource is', 'resources are')} in {architectureName}</strong></p>
			<p>One step is left. Deploy once, and Terraform takes them over: the plan should say “import” and nothing about creating or destroying them. Until then you can still remove them here without touching the cloud.</p>
			{!!review?.secrets.length && <p>First set {review.secrets.join(', ')} under Variables.</p>}
		</div></div>}

		{step !== 'account' && <footer className="draft-save-footer">
			<div className="cloud-import-status" role={added && !added.ok ? 'alert' : 'status'}>
				{step === 'choose' ? dirty ? 'Save or undo the open changes on the canvas first.' : full ? `At most ${MAX_CLOUD_IMPORT} at once. Import these first.` : picked.size ? 'Take things that use each other together, so that they stay connected.' : ''
					: step === 'review' && added && !added.ok ? <><TriangleAlert size={14} /> {added.message}</>
						: step === 'review' && review ? `Writes to ${plural(review.files.length, 'file')}. Nothing in the cloud changes.` : ''}
			</div>
			{(step === 'choose' || step === 'review') && <button type="button" className="quiet-button" disabled={adding} onClick={back}>{reading ? 'Stop' : <><ChevronLeft size={14} /> Back</>}</button>}
			{step === 'choose' && <button type="button" className="primary-button" disabled={dirty || !picked.size} onClick={() => { void read(); }}>{picked.size ? `Review ${picked.size}` : 'Review'} <ArrowRight size={14} /></button>}
			{step === 'review' && answer && !answer.ok && <button type="button" className="primary-button" disabled={!picked.size} onClick={() => { void read(); }}><RefreshCw size={14} /> Try again</button>}
			{step === 'review' && review && <button type="button" className="primary-button" disabled={adding} onClick={() => { void add(); }}>{adding ? <LoaderCircle size={14} className="spin" /> : <CloudDownload size={14} />} Add {review.resources.length} to the design</button>}
			{step === 'done' && <><button type="button" className="quiet-button" onClick={onClose}>Later</button><button type="button" className="primary-button" onClick={() => { onClose(); onDeploy(); }}><Rocket size={14} /> Go to Deploy</button></>}
		</footer>}
	</dialog>;
}
