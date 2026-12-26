/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Loading } from './Loading.tsx';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDown, ArrowUp, Maximize2, RefreshCw, X } from 'lucide-react';
import { offeringRows, type OfferingColumn, type OfferingRow, type OfferingSort } from './liveOfferings.ts';

export type { OfferingColumn, OfferingRow } from './liveOfferings.ts';

export interface LiveOfferingPickerProps {
	/** Singular noun, for example "VM size" or "Kubernetes version". */
	readonly noun: string;
	/** Region, zone or scope the live list is for. */
	readonly location?: string;
	readonly loading: boolean;
	/** The list has been fetched (successfully or not). */
	readonly loaded: boolean;
	/** Status text to show when the fetch did not succeed (sign-in, CLI missing…). */
	readonly problem?: string;
	readonly rows: readonly OfferingRow[];
	readonly columns: readonly OfferingColumn[];
	readonly value: string;
	readonly onSelect: (value: string) => void;
	readonly onLoad: (refresh: boolean) => void;
	/** Label of the first-load button, when the list loads on demand. */
	readonly loadLabel?: string;
	/** Shown under the table in the browser, for example how prices are worked out. */
	readonly notice?: string;
	readonly children?: ReactNode;
}

/** "VM size" stays as written; "Disk SKU" mid-sentence becomes "disk SKU". */
const inSentence = (noun: string) => /^[A-Z][a-z]/.test(noun) ? noun[0].toLowerCase() + noun.slice(1) : noun;
const sameValue = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A live list (sizes, SKUs, versions, zones…) for one field: a compact dropdown with an enlarge
 * button that opens a full browser (search, sortable columns, Select on each row) and a refresh
 * button. Replaces the inline lists that pushed the rest of the form down.
 */
export function LiveOfferingPicker({ noun, location, loading, loaded, problem, rows, columns, value, onSelect, onLoad, loadLabel, notice, children }: LiveOfferingPickerProps) {
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLDivElement>(null);
	const scope = location ? ' in ' + location : '';
	const current = rows.find(row => sameValue(row.value, value));
	const summaryColumns = columns.slice(1).filter(column => !column.hideInSummary);
	const summary = (row: OfferingRow) => [String(row.cells[columns[0]?.key] ?? row.value), ...summaryColumns.map(column => row.cells[column.key]).filter(cell => cell !== undefined && cell !== '').map(String)].join(' · ') + (row.restricted ? ' · restricted' : '');
	const refresh = <button type="button" className="icon-button vm-size-refresh" disabled={loading} onClick={() => onLoad(true)} aria-label={'Refresh live ' + inSentence(noun) + ' list' + scope} title={'Refresh' + scope}><RefreshCw size={13} aria-hidden="true" className={loading ? 'spin' : undefined}/></button>;

	return <div className="live-sku-panel" ref={anchor}>
		{!loaded && !loading && loadLabel
			? <div className="live-sku-bar"><button type="button" className="quiet-button" onClick={() => onLoad(false)}>{loadLabel}</button></div>
			: <div className="live-sku-bar vm-size-bar">
				{rows.length > 0
					? <>
						<select className="vm-size-select" aria-label={noun + scope} value={current?.value ?? ''} onChange={event => { if (event.target.value) { onSelect(event.target.value); } }}>
							<option value="">{value.trim() ? value.trim() + ' (not in the live list)' : 'Choose a ' + inSentence(noun) + '…'}</option>
							{rows.map(row => <option key={row.value} value={row.value}>{summary(row)}</option>)}
						</select>
						<button type="button" className="icon-button vm-size-refresh" onClick={() => setOpen(true)} aria-label={'Browse ' + inSentence(noun) + 's' + scope} title={'Browse ' + inSentence(noun) + 's'}><Maximize2 size={13} aria-hidden="true"/></button>
					</>
					: <span className="field-help live-sku-status">{loading ? <Loading>{'Loading' + scope + '…'}</Loading> : problem ?? 'Nothing available' + scope + '.'}</span>}
				{refresh}
			</div>}
		{children}
		{open && <OfferingBrowser noun={noun} scope={scope} rows={rows} columns={columns} value={value} notice={notice} container={anchor.current?.closest<HTMLElement>('dialog') ?? anchor.current?.closest<HTMLElement>('.studio') ?? null} onClose={() => setOpen(false)} onSelect={next => { onSelect(next); setOpen(false); }}/>}
	</div>;
}

function OfferingBrowser({ noun, scope, rows, columns, value, notice, container, onClose, onSelect }: { noun: string; scope: string; rows: readonly OfferingRow[]; columns: readonly OfferingColumn[]; value: string; notice?: string; container: HTMLElement | null; onClose: () => void; onSelect: (value: string) => void }) {
	const [query, setQuery] = useState('');
	const [hideRestricted, setHideRestricted] = useState(false);
	const [sort, setSort] = useState<OfferingSort | undefined>();
	const restricted = rows.some(row => row.restricted);
	const shown = useMemo(() => offeringRows(rows, columns, { query, hideRestricted, sort }), [rows, columns, query, hideRestricted, sort]);
	const toggleSort = (key: string) => setSort(previous => previous?.key === key ? (previous.direction === 'asc' ? { key, direction: 'desc' } : undefined) : { key, direction: 'asc' });
	return <Dialog.Root open onOpenChange={next => { if (!next) { onClose(); } }}>
		<Dialog.Portal container={container}>
			<Dialog.Overlay className="offering-overlay"/>
			<Dialog.Content className="offering-dialog" onKeyDown={event => event.stopPropagation()}>
				<header className="offering-header">
					<div>
						<Dialog.Title>Choose a {inSentence(noun)}</Dialog.Title>
						<Dialog.Description className="field-help">{rows.length} available{scope}. Current: {value.trim() || 'not set'}.</Dialog.Description>
					</div>
					<Dialog.Close className="icon-button" aria-label="Close"><X size={16}/></Dialog.Close>
				</header>
				<div className="offering-toolbar">
					<input type="search" autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder={'Search ' + inSentence(noun) + 's'} aria-label={'Search ' + inSentence(noun) + 's'}/>
					{restricted && <label className="live-sku-toggle"><input type="checkbox" checked={hideRestricted} onChange={event => setHideRestricted(event.target.checked)}/> Hide restricted</label>}
					<span className="field-help">{shown.length === rows.length ? shown.length + ' shown' : shown.length + ' of ' + rows.length}</span>
				</div>
				<div className="offering-table-wrap">
					<table className="offering-table">
						<thead><tr>
							{columns.map(column => <th key={column.key} scope="col" className={column.numeric ? 'is-numeric' : undefined} aria-sort={sort?.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
								<button type="button" onClick={() => toggleSort(column.key)}>{column.label}{sort?.key === column.key && (sort.direction === 'asc' ? <ArrowUp size={11} aria-hidden="true"/> : <ArrowDown size={11} aria-hidden="true"/>)}</button>
							</th>)}
							<th scope="col"><span className="sr-only">Select</span></th>
						</tr></thead>
						<tbody>
							{shown.map(row => { const selected = sameValue(row.value, value); return <tr key={row.value} className={selected ? 'is-selected' : row.restricted ? 'is-restricted' : undefined} onDoubleClick={() => onSelect(row.value)}>
								{columns.map((column, index) => <td key={column.key} className={column.numeric ? 'is-numeric' : undefined}>
									{index === 0 ? <span className="offering-name">{row.cells[column.key] ?? row.value}{row.badges?.map(badge => <em key={badge} className="live-sku-badge">{badge}</em>)}{row.restricted && <em className="live-sku-badge is-warn" title={row.title}>Restricted</em>}</span> : (row.cells[column.key] ?? '')}
								</td>)}
								<td className="offering-action">{selected ? <span className="offering-current">Current</span> : <button type="button" className="primary-button" onClick={() => onSelect(row.value)} aria-label={'Select ' + row.value}>Select</button>}</td>
							</tr>; })}
							{shown.length === 0 && <tr><td colSpan={columns.length + 1} className="field-help">Nothing matches "{query}".</td></tr>}
						</tbody>
					</table>
				</div>
				{notice && <footer className="offering-footer field-help">{notice}</footer>}
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>;
}
