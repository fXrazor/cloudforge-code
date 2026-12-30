/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The Runs page of the Deployment Studio: every past run of the project, what each one did, and deleting them. */

import { useState, type ReactNode } from 'react';
import type { RunDetail, RunOutcome, RunRow } from '../../../src/deploy/runHistory.ts';

const OUTCOME: Record<RunOutcome, { label: string; tone: string }> = {
	succeeded: { label: 'Succeeded', tone: 'done' }, failed: { label: 'Failed', tone: 'error' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
	active: { label: 'In progress', tone: 'running' }, attention: { label: 'Outcome unknown', tone: 'update' },
};
const KIND: Record<RunRow['kind'], string> = { run: 'This window', shared: 'Shared run', batch: 'Shared batch' };

export function matchesRun(row: RunRow, query: string, outcome: string, architecture: string): boolean {
	const text = `${row.title} ${row.architectures.join(' ')} ${row.summary}`.toLowerCase();
	return (outcome === 'all' || row.outcome === outcome) && (!architecture || row.architectures.includes(architecture)) && text.includes(query.trim().toLowerCase());
}

export function RunHistory({ rows, detail, picked, onPick, duration, onOpenGraph, onDelete, problems }: {
	rows: readonly RunRow[];
	/** `null` when the run could not be read, `undefined` while it loads. */
	detail: RunDetail | null | undefined;
	picked: string;
	onPick(key: string): void;
	duration(ms: number): string;
	onOpenGraph(id: string): void;
	onDelete(keys: readonly string[]): void;
	problems(detail: RunDetail): ReactNode;
}) {
	const [query, setQuery] = useState('');
	const [outcome, setOutcome] = useState('all');
	const [architecture, setArchitecture] = useState('');
	const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
	const names = [...new Set(rows.flatMap(row => row.architectures))].sort((a, b) => a.localeCompare(b));
	const shown = rows.filter(row => matchesRun(row, query, outcome, architecture));
	const deletable = shown.filter(row => row.deletable);
	// Only what is on the screen can be deleted, so a filter never hides part of a deletion.
	const chosen = deletable.filter(row => checked.has(row.key));
	const all = deletable.length > 0 && chosen.length === deletable.length;
	const current = rows.find(row => row.key === picked);
	const check = (key: string, on: boolean) => setChecked(before => { const next = new Set(before); if (on) { next.add(key); } else { next.delete(key); } return next; });
	if (!rows.length) {
		return <div className="dp-empty"><b>No past runs in this project</b><span className="dp-muted">Each deployment you start from here is listed with what it changed. A failed run stays after you close CloudForge. Deleting an architecture or the project removes its runs.</span></div>;
	}
	return <div className={'dp-runs' + (current ? ' has-detail' : '')}>
		<section className="dp-runs-list" aria-label="Past runs">
			<div className="dp-runs-tools">
				<input type="search" className="dp-runs-find" placeholder="Find a run" aria-label="Find a run" value={query} onChange={e => setQuery(e.target.value)} />
				<select aria-label="Result" value={outcome} onChange={e => setOutcome(e.target.value)}>
					<option value="all">All results</option>{(Object.keys(OUTCOME) as RunOutcome[]).map(key => <option key={key} value={key}>{OUTCOME[key].label}</option>)}
				</select>
				{names.length > 1 ? <select aria-label="Architecture" value={architecture} onChange={e => setArchitecture(e.target.value)}>
					<option value="">All architectures</option>{names.map(name => <option key={name} value={name}>{name}</option>)}
				</select> : null}
				<span className="dp-muted dp-small" role="status">{shown.length === rows.length ? `${rows.length} ${rows.length === 1 ? 'run' : 'runs'}` : `${shown.length} of ${rows.length} runs`}</span>
				<button type="button" className="dp-btn dp-danger dp-runs-delete" disabled={!chosen.length} title="Removes the selected runs from this list. Nothing in the cloud changes." onClick={() => onDelete(chosen.map(row => row.key))}>{chosen.length ? `Delete ${chosen.length} ${chosen.length === 1 ? 'run' : 'runs'}…` : 'Delete…'}</button>
			</div>
			<div className="dp-runs-scroll">
				<table className="dp-runs-table">
					<thead><tr>
						<th className="dp-runs-check"><input type="checkbox" aria-label="Select every run in the list" checked={all} disabled={!deletable.length} ref={box => { if (box) { box.indeterminate = chosen.length > 0 && !all; } }} onChange={e => setChecked(new Set(e.target.checked ? deletable.map(row => row.key) : []))} /></th>
						<th>Run</th><th>Architecture</th><th>Changes</th><th>Started</th><th>Took</th>
					</tr></thead>
					<tbody>{shown.map(row => <tr key={row.key} className={row.key === picked ? 'is-selected' : ''} onClick={() => onPick(row.key)}>
						<td className="dp-runs-check" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${row.title}, ${new Date(row.startedAt).toLocaleString()}`} checked={row.deletable && checked.has(row.key)} disabled={!row.deletable} title={row.deletable ? undefined : row.outcome === 'active' ? 'This run is still going' : 'CloudForge keeps a run whose outcome it does not know'} onChange={e => check(row.key, e.target.checked)} /></td>
						<td><button type="button" className="dp-runs-open" aria-pressed={row.key === picked}><span className={'dp-history-dot tone-' + OUTCOME[row.outcome].tone} aria-hidden="true" />{row.title}</button></td>
						<td className="dp-runs-name" title={row.architectures.join(', ')}>{row.architectures.join(', ')}</td>
						<td className="dp-muted">{row.summary || '–'}</td>
						<td className="dp-runs-when">{new Date(row.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
						<td className="dp-runs-when">{row.durationMs === undefined ? '–' : duration(row.durationMs)}</td>
					</tr>)}</tbody>
				</table>
				{shown.length ? null : <p className="dp-muted dp-runs-none">No run matches. <button type="button" className="dp-linkish" onClick={() => { setQuery(''); setOutcome('all'); setArchitecture(''); }}>Show every run</button></p>}
			</div>
		</section>
		{current ? <aside className="dp-runs-detail" aria-label="Run details">
			<div className="dp-drawer-head"><h2>{current.title}</h2><button type="button" className="dp-icon-button" aria-label="Close run details" onClick={() => onPick('')}><svg viewBox="0 0 24 24" className="dp-svg" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg></button></div>
			<div className="dp-drawer-body">
				<div className="dp-runs-actions">
					{current.openable ? <button type="button" className="dp-btn" onClick={() => onOpenGraph(current.key.slice(4))}>Show on the graph</button> : null}
					{current.deletable ? <button type="button" className="dp-btn dp-danger" title="Removes this run from history. Nothing in the cloud changes." onClick={() => onDelete([current.key])}>Delete this run…</button> : null}
				</div>
				{current.outcome === 'failed' ? <p className="dp-small dp-runs-again">This apply stopped before everything was created. Plan again from the saved files. You do not have to destroy what already exists.</p> : null}
				<dl className="dp-facts">
					<div><dt>Result</dt><dd><span className={'dp-pill tone-' + OUTCOME[current.outcome].tone}>{OUTCOME[current.outcome].label}</span></dd></div>
					<div><dt>Started from</dt><dd>{KIND[current.kind]}</dd></div>
					{current.kind === 'batch' ? null : <div><dt>Architecture</dt><dd>{current.architectures[0]}</dd></div>}
					<div><dt>Started</dt><dd>{new Date(current.startedAt).toLocaleString()}</dd></div>
					{current.durationMs === undefined ? null : <div><dt>Took</dt><dd>{duration(current.durationMs)}</dd></div>}
					{detail?.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
				</dl>
				{detail === undefined ? <p className="dp-muted" role="status">Reading the run…</p> : detail === null ? <p className="dp-muted" role="alert">CloudForge could not read this run. It may have been deleted in another window.</p> : <>
					{detail.note ? <p className="dp-muted">{detail.note}</p> : null}
					{detail.problems.length ? <><h3>Errors and warnings</h3>{problems(detail)}</> : null}
					{detail.operations.length ? <><h3>{current.kind === 'batch' ? 'Architectures' : 'Resources'} <span className="dp-count">{detail.operations.length}{detail.more ? '+' : ''}</span></h3>
						<ul className="dp-runs-ops">{detail.operations.map((operation, index) => <li key={index}><code>{operation.address}</code><span className="dp-muted">{[operation.action, operation.status].filter(Boolean).join(' · ')}</span></li>)}</ul></> : null}
				</>}
			</div>
		</aside> : null}
	</div>;
}
