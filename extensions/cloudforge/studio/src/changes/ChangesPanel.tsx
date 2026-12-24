/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/** The list beside the Technical view: every resource the next deployment changes, with its old and new values. */
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Cloud, ExternalLink, Focus, GitBranch, RefreshCw, Search, UnfoldVertical, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { cloudPage, cloudPortalName } from '../../../src/deploy/cloudLinks.ts';
import type { DriftResource, DriftSetting } from '../../../src/deploy/cloudDrift.ts';
import { catalogueIconFor } from '../catalogue.ts';
import { coreIcon } from '../coreIcons.ts';
import { actionWords, countChanges, waitsForDecision, type ChangeFilter, type DeployChanges, type ResourceChange } from '../deployChanges.ts';
import { PanelResize, type PanelWidth } from './panelWidth.tsx';
import { SettingChanges } from './SettingChanges.tsx';

/** What the app knows about the next deployment, and what the panel can ask of it. */
export interface GraphChanges {
	readonly report?: DeployChanges;
	/** A comparison is running. */
	readonly busy?: 'cloud' | 'files';
	/** Why the last comparison gave no answer. */
	readonly problem?: string;
	/** The saved files or the canvas changed since the comparison. */
	readonly outdated?: 'saved' | 'unsaved';
	/** Compares with the cloud itself; it only reads. */
	readonly onCompare?: () => void;
	/** Compares with the last deployment, without looking at the cloud. */
	readonly onPreview?: () => void;
	/** Opens a resource, or who changed it, in the cloud portal. */
	readonly onOpenCloud?: (address: string, page: 'resource' | 'activity') => void;
	/** Keep and Ignore for one setting that somebody changed in the cloud. */
	readonly renderDecision?: (resource: DriftResource, setting: DriftSetting) => ReactNode;
	/** What to do with a resource that somebody deleted in the cloud. */
	readonly renderDeleted?: (resource: DriftResource) => ReactNode;
}

const filterNames: Readonly<Record<ChangeFilter, string>> = { all: 'All', delete: 'Deleted', replace: 'Rebuilt', update: 'Changed', create: 'New', cloud: 'Changed in the cloud' };
const filterOrder = Object.keys(filterNames) as ChangeFilter[];

export interface ChangesPanelProps {
	readonly changes: GraphChanges;
	readonly width: PanelWidth;
	/** What the filter and the search leave over, in the order of the list. */
	readonly listed: readonly ResourceChange[];
	readonly filter: ChangeFilter;
	readonly onFilter: (filter: ChangeFilter) => void;
	readonly query: string;
	readonly onQuery: (query: string) => void;
	/** The `key` of the open resource. */
	readonly active: string;
	/** The selected card, when nothing happens to it. */
	readonly unchanged?: { readonly id: string; readonly label: string };
	readonly onActive: (item: ResourceChange | undefined) => void;
	readonly allOpen: boolean;
	readonly onAllOpen: (open: boolean) => void;
	readonly onlyChanged: boolean;
	readonly onOnlyChanged: (only: boolean) => void;
	/** The card of a resource, when it is drawn. */
	readonly cardOf: (item: ResourceChange) => { readonly id: string; readonly label: string; readonly icon: string } | undefined;
	/** The resources that use this card directly. */
	readonly usedBy: (cardId: string) => readonly { readonly id: string; readonly label: string }[];
	readonly onJump: (cardId: string) => void;
	readonly onRelationships: (cardId: string) => void;
	readonly onClose: () => void;
}

const clock = (at: number): string => {
	const date = new Date(at); const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	return date.toDateString() === new Date().toDateString() ? time : date.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + time;
};

function comparedText({ report, busy, problem, outdated }: GraphChanges): string {
	if (busy) { return busy === 'cloud' ? 'Comparing your saved files with the cloud…' : 'Working out the changes…'; }
	if (problem) { return problem; }
	if (!report) { return ''; }
	const when = report.at ? ' at ' + clock(report.at) : '';
	const made = report.source === 'files' ? 'Compared with the last deployment' + when + ', without looking at the cloud.' : 'Compared with the cloud' + when + '.';
	return outdated === 'unsaved' ? made + ' You have edits that are not saved, so they are not in here.' : outdated === 'saved' ? made + ' Your files changed since then.' : made;
}

function Compare({ changes }: { changes: GraphChanges }) {
	const { onCompare, onPreview, busy } = changes;
	return <span className="chg-actions">
		{onCompare && <button type="button" className="primary-button" disabled={!!busy} title="Reads your resources in the cloud and changes nothing" onClick={onCompare}><Cloud size={14}/><span>Compare with the cloud</span></button>}
		{onPreview && <button type="button" className="quiet-button" disabled={!!busy} title="Compares with the last deployment. Quicker, but it does not see changes made in the cloud." onClick={onPreview}><span>Preview without the cloud</span></button>}
	</span>;
}

function whatHappens(item: ResourceChange): string | undefined {
	if (item.cloud?.change === 'deleted') { return item.cloud.putBack === 'create' ? 'Somebody deleted this in the cloud. The deployment creates it again.' : 'Somebody deleted this in the cloud, and your files no longer have it either.'; }
	if (item.action === 'none') { return 'Changed in the cloud. The deployment leaves it alone.'; }
	if (item.reason) { return item.reason; }
	return item.action === 'delete' ? 'The deployment deletes this, with everything stored in it.' : item.action === 'replace' ? 'The deployment deletes this and builds it again. What is stored in it is lost.' : undefined;
}

function ChangedItem({ item, props }: { item: ResourceChange; props: ChangesPanelProps }) {
	const { changes, active, allOpen, onActive, cardOf, usedBy, onJump, onRelationships } = props;
	const card = cardOf(item);
	const selected = active === item.key; const open = selected || allOpen;
	const icon = item.module || !card ? catalogueIconFor(item.typeName) ?? coreIcon(item.typeName, '') : card.icon;
	const row = useRef<HTMLLIElement>(null);
	useEffect(() => { if (selected) { row.current?.scrollIntoView({ block: 'nearest' }); } }, [selected]);
	const what = whatHappens(item);
	const users = open && card && (item.action === 'delete' || item.action === 'replace') ? usedBy(card.id) : [];
	const settings = item.rows.length;
	const portal = item.cloudId && cloudPortalName(item.cloudId);
	const waiting = waitsForDecision(item);
	return <li ref={row} className={'chg-item chg-' + item.action + (selected ? ' is-selected' : '')}>
		<button type="button" className="chg-item-head" aria-expanded={open} onClick={() => onActive(selected ? undefined : item)}>
			<ChevronRight size={14} aria-hidden="true"/>
			{icon ? <img src={'./assets/' + icon} alt=""/> : <span/>}
			<span className="chg-item-name"><strong>{card && !item.module ? card.label : item.name}</strong><code>{item.addresses.length > 1 ? item.key + ' and ' + (item.addresses.length - 1) + ' more like it' : item.key}</code></span>
			<span className="chg-item-marks">
				<span className="chg-action">{actionWords[item.action]}</span>
				{item.cloud ? <span className="chg-tag is-cloud"><Cloud size={11} aria-hidden="true"/>{waiting ? 'To decide' : 'Cloud'}</span> : settings > 0 && <span className="chg-count">{settings === 1 ? '1 setting' : settings + ' settings'}</span>}
			</span>
		</button>
		{open && <div className="chg-body">
			{what && <p className={item.action === 'delete' || item.action === 'replace' ? 'chg-risk' : undefined}>{what}</p>}
			{item.cloud?.change === 'deleted' && changes.renderDeleted?.(item.cloud)}
			<SettingChanges item={item} source={changes.report?.source ?? 'cloud'} note={line => line.cloud && item.cloud && changes.renderDecision?.(item.cloud, line.cloud)}/>
			{item.settled.length > 0 && <p className="chg-count">Also changed in the cloud, and left alone: {item.settled.map(setting => setting.path.join('.')).join(', ')}.</p>}
			{item.addresses.length > 1 && <details className="chg-later"><summary>All {item.addresses.length} copies</summary><p>{item.addresses.map(address => <code key={address}>{address}</code>)}</p></details>}
			{users.length > 0 && <p className="chg-uses"><span>Used by</span>{users.slice(0, 12).map(user => <button key={user.id} type="button" className="chg-link" onClick={() => onJump(user.id)}>{user.label}</button>)}{users.length > 12 && <span>and {users.length - 12} more</span>}</p>}
			<div className="chg-links">
				{card ? <>
					<button type="button" className="chg-link" title="Move the graph to this card" onClick={() => onJump(card.id)}><Focus size={13}/>Find on the graph</button>
					<button type="button" className="chg-link" title="What it is connected to, and why" onClick={() => onRelationships(card.id)}><GitBranch size={13}/>Relationships</button>
				</> : <span className="chg-count">Not drawn: it is no longer in your design.</span>}
				{changes.onOpenCloud && portal && <>
					{cloudPage(item.cloudId!, 'resource', item.region) && <button type="button" className="chg-link" title={'Opens your browser at this resource in the ' + portal} onClick={() => changes.onOpenCloud!(item.key, 'resource')}><ExternalLink size={13}/>Open in the {portal}</button>}
					{item.cloud && cloudPage(item.cloudId!, 'activity', item.region) && <button type="button" className="chg-link" title="Opens your browser at the cloud's own log of who changed this and when" onClick={() => changes.onOpenCloud!(item.key, 'activity')}><ExternalLink size={13}/>Who changed this</button>}
				</>}
			</div>
		</div>}
	</li>;
}

export function ChangesPanel(props: ChangesPanelProps) {
	const { changes, listed, filter, onFilter, query, onQuery, active, onActive, allOpen, onAllOpen, onlyChanged, onOnlyChanged, onClose, width, unchanged, onRelationships } = props;
	const { report, busy, problem, outdated } = changes;
	const counts = countChanges(report?.items ?? []);
	const position = listed.findIndex(item => item.key === active);
	const step = (by: number) => { const next = listed[position < 0 ? by > 0 ? 0 : listed.length - 1 : position + by]; if (next) { onActive(next); } };
	const compared = comparedText(changes);
	return <aside className="chg-panel" aria-label="Changes before deployment" style={width.style}>
		<PanelResize width={width}/>
		<div className="chg-top">
			<div className="chg-title">
				<h2>Changes before deployment</h2>
				{report && changes.onCompare && <button type="button" className="chg-icon" aria-label="Compare with the cloud again" title="Compare with the cloud again" disabled={!!busy} onClick={changes.onCompare}><RefreshCw size={14} className={busy ? 'spin' : undefined}/></button>}
				<button type="button" className="chg-icon" aria-label="Close the list" title="Close the list" onClick={onClose}><X size={15}/></button>
			</div>
			{compared && <p className={'chg-compared' + (!busy && (outdated || problem) ? ' is-old' : '')} role="status"><span>{compared}</span></p>}
			{report && unchanged && <p className="chg-compared"><span><strong>{unchanged.label}</strong> does not change.</span><button type="button" className="chg-link" onClick={() => onRelationships(unchanged.id)}>Relationships</button></p>}
			{report && report.items.length > 0 && <>
				<div className="chg-filters" role="group" aria-label="Show">
					{filterOrder.filter(id => id === 'all' || counts[id] > 0).map(id => <button key={id} type="button" className={'chg-filter chg-' + id} aria-pressed={filter === id} onClick={() => onFilter(filter === id ? 'all' : id)}>{filterNames[id]} <b>{counts[id]}</b></button>)}
				</div>
				<div className="chg-tools">
					<label className="chg-search"><Search size={13} aria-hidden="true"/><input aria-label="Search the changes" placeholder="Name, address, setting or value" value={query} onChange={event => onQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { step(event.shiftKey ? -1 : 1); } if (event.key === 'Escape') { onQuery(''); } }}/></label>
					{position >= 0 && <span className="chg-step" role="status">{position + 1} of {listed.length}</span>}
					<button type="button" className="chg-icon" aria-label="Previous change" title="Previous change" disabled={position === 0 || !listed.length} onClick={() => step(-1)}><ChevronUp size={15}/></button>
					<button type="button" className="chg-icon" aria-label="Next change" title="Next change" disabled={position === listed.length - 1} onClick={() => step(1)}><ChevronDown size={15}/></button>
					<button type="button" className="chg-icon" aria-label="Open every resource" title="Open every resource" aria-pressed={allOpen} onClick={() => onAllOpen(!allOpen)}><UnfoldVertical size={14}/></button>
				</div>
				<label className="chg-only"><input type="checkbox" checked={onlyChanged} onChange={event => onOnlyChanged(event.target.checked)}/>Draw only what changes, with its direct neighbours</label>
			</>}
		</div>
		{!report ? <div className="chg-empty">
			<p>See what a deployment would do before you start one: every resource it creates, changes, rebuilds or deletes, with the old and new value of each setting.</p>
			<Compare changes={changes}/>
		</div> : !report.items.length ? <div className="chg-empty">
			<p>{report.source === 'files' ? 'Your files match the last deployment.' : 'The cloud matches your saved files.'} A deployment would change nothing.</p>
		</div> : !listed.length ? <div className="chg-empty">
			<p>No change matches.</p>
			<button type="button" className="quiet-button" onClick={() => { onQuery(''); onFilter('all'); }}>Show all changes</button>
		</div> : <ul className="chg-list">
			{listed.map(item => <ChangedItem key={item.key} item={item} props={props}/>)}
			{report.truncated && <li className="chg-empty"><p><AlertTriangle size={13} aria-hidden="true"/> There are more changes than fit here. The deployment’s own log lists every one.</p></li>}
		</ul>}
	</aside>;
}
