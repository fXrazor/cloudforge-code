/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { FileCode2, GripVertical, KeyRound, Link2, List, MoreHorizontal, Plus, StickyNote, Table2, Trash2, X } from 'lucide-react';
import { canConnect } from './designConnections.ts';
import { headerTextColor } from './shapes.ts';
import { elementEndpoint, endpointElementId } from './connectionEndpoints.ts';
import { InlineName } from './InlineName.tsx';
import { BesidePanel, KanbanContext } from './KanbanBoard.tsx';
import type { Action, Architecture, BoardItem } from './model.ts';
import { columnFromText, shownColumns, tableColours, tableLimits, tableSpace, type DbColumn, type DbTable, type TableEdit } from './schema.ts';

/** A relation as the table that holds the key sees it. */
export interface TableJoin { readonly line: string; readonly column: string; /** The table and column that it points at. */ readonly table: string; readonly to: string; readonly text: string }
export interface TableHost {
	readonly tables: readonly { readonly id: string; readonly name: string; readonly table: DbTable }[];
	readonly joins: ReadonlyMap<string, readonly TableJoin[]>;
	/** Whether a plain line may join two elements. */ readonly canJoin: (from: string, to: string) => boolean;
	readonly select: (id: string) => void;
	/** Opens the diagram as text, for some tables or all. */ readonly openText: (ids?: readonly string[]) => void;
}

export const noTables: TableHost = { tables: [], joins: new Map(), canJoin: () => false, select: () => undefined, openText: () => undefined };
export const TableContext = createContext<TableHost>(noTables);

export function tableHost(architecture: Architecture, rest: Pick<TableHost, 'select' | 'openText'>): TableHost {
	const tables = architecture.items.flatMap(item => item.table ? [{ id: item.id, name: item.text, table: item.table }] : []); const joins = new Map<string, TableJoin[]>();
	for (const line of architecture.connections) {
		const from = endpointElementId(line.source); const to = tables.find(entry => entry.id === endpointElementId(line.target)); if (!line.relation || !from || !to) { continue; }
		line.relation.from.forEach((column, at) => { const target = to.table.columns.find(entry => entry.id === line.relation!.to[at]); if (target) { joins.set(from, [...joins.get(from) ?? [], { line: line.id, column, table: to.id, to: target.id, text: to.name + '.' + target.name }]); } });
	}
	return { tables, joins, canJoin: (a, b) => canConnect(architecture, a, b), ...rest };
}

const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
const usual = ['integer', 'bigint', 'serial', 'uuid', 'varchar(255)', 'text', 'boolean', 'numeric(10,2)', 'float', 'date', 'timestamp', 'timestamptz', 'json', 'jsonb', 'bytea'];
const facts = (column: DbColumn, to?: string) => [column.type, column.pk && 'primary key', to && 'points at ' + to, column.required && !column.pk && 'not null', column.unique && 'unique', column.auto && 'numbered by the database', column.default && 'default ' + column.default, column.note].filter(Boolean).join(' · ');

function ColumnPanel({ item, column, anchor, dispatch, onClose }: { item: BoardItem; column: DbColumn; anchor: () => Element | null | undefined; dispatch: Dispatch<Action>; onClose: () => void }) {
	const host = useContext(TableContext); const list = item.table!.values; const join = host.joins.get(item.id)?.find(entry => entry.column === column.id);
	const [draft, setDraft] = useState({ name: column.name, type: column.type, default: column.default ?? '', note: column.note ?? '' });
	const edit = (change: TableEdit) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit: change } });
	// Text is written once, on leaving a field or closing, so typing is one undo step.
	const write = () => edit({ op: 'column', id: column.id, patch: draft });
	const field = (key: keyof typeof draft) => ({ value: draft[key], onChange: (event: { target: { value: string } }) => setDraft(now => ({ ...now, [key]: event.target.value })), onBlur: write });
	const flag = (key: 'pk' | 'required' | 'unique' | 'auto', label: string, title: string) => <button type="button" aria-pressed={!!column[key]} title={title} onClick={() => edit({ op: 'column', id: column.id, patch: { ...draft, [key]: !column[key] } })}>{label}</button>;
	const point = (value: string) => {
		if (!value) { if (join) { dispatch({ type: 'deleteConnection', id: join.line }); } return; }
		const [table, to] = value.split('|'); dispatch({ type: 'canvas', command: { kind: 'relate', id: crypto.randomUUID(), from: { table: item.id, column: column.id }, to: { table, column: to }, ...(join ? { instead: join.line } : {}) } });
	};
	const targets = host.tables.filter(entry => !entry.table.values).flatMap(entry => entry.table.columns.filter(other => (other.pk || other.unique) && other.id !== column.id || entry.id === join?.table && other.id === join.to).map(other => ({ value: entry.id + '|' + other.id, text: entry.name + '.' + other.name })));
	const lists = host.tables.filter(entry => entry.table.values).map(entry => entry.name);
	return <BesidePanel anchor={anchor} label={list ? 'Value' : 'Column'} onClose={() => { write(); onClose(); }}>
		<header><strong>{list ? 'Value' : 'Column'}</strong><button type="button" aria-label="Close" title="Close (Esc)" onClick={() => { write(); onClose(); }}><X size={15}/></button></header>
		<label>Name<input aria-label="Column name" maxLength={tableLimits.name} spellCheck={false} {...field('name')} onKeyDown={event => { if (event.key === 'Enter') { write(); onClose(); } }}/></label>
		{!list && <>
			<label>Type<input aria-label="Column type" list="cloudforge-column-types" maxLength={tableLimits.type} spellCheck={false} {...field('type')}/></label>
			<datalist id="cloudforge-column-types">{[...lists, ...usual].map(type => <option key={type} value={type}/>)}</datalist>
			<div className="db-flags" role="group" aria-label="Rules of the column">{flag('pk', 'Primary key', 'Names one row of the table')}{flag('required', 'Not null', 'Always has a value')}{flag('unique', 'Unique', 'No two rows have the same value')}{flag('auto', 'Auto number', 'The database fills it in')}</div>
			<label>Points at<select aria-label="Points at" value={join ? join.table + '|' + join.to : ''} onChange={event => point(event.target.value)}><option value="">Nothing</option>{targets.map(target => <option key={target.value} value={target.value}>{target.text}</option>)}</select></label>
			<label>Default<input aria-label="Default value" placeholder="As in SQL: 0, 'new', now()" spellCheck={false} {...field('default')}/></label>
		</>}
		<label>Note<textarea aria-label="Column note" rows={2} maxLength={tableLimits.note} {...field('note')}/></label>
		<button type="button" className="kanban-delete" onClick={() => { edit({ op: 'remove', id: column.id }); onClose(); }}><Trash2 size={14} aria-hidden="true"/>Delete {list ? 'value' : 'column'}</button>
	</BesidePanel>;
}

/** The colours a table header can have. */
export function HeaderColours({ value, onPick }: { value: string; onPick: (colour: string) => void }) {
	return <div className="kanban-colours" role="group" aria-label="Header colour">
		{tableColours.map(colour => <button key={colour} type="button" className="strip-swatch" aria-label={'Header colour ' + colour} aria-pressed={value.toLowerCase() === colour} style={{ background: colour }} onClick={() => onPick(colour)}/>)}
		<label className="strip-custom" title="Any other colour"><input aria-label="Custom header colour" type="color" value={value} onChange={event => onPick(event.target.value)}/></label>
	</div>;
}

/** The settings of a table in the side panel. It has no "Switch type": a table stays a table. */
export function TableAppearance({ item, dispatch }: { item: BoardItem; dispatch: Dispatch<Action> }) {
	const table = item.table!; const edit = (patch: Extract<TableEdit, { op: 'table' }>['patch']) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit: { op: 'table', patch } } });
	return <div className="element-appearance-grid">
		<label className="appearance-wide">Name<input aria-label="Table name" maxLength={tableLimits.name} spellCheck={false} value={item.text} onChange={event => dispatch({ type: 'updateItem', id: item.id, patch: { text: event.target.value } })}/></label>
		<div className="appearance-wide table-look"><span>Header colour</span><HeaderColours value={table.colour ?? tableColours[0]} onPick={colour => edit({ colour })}/></div>
		{!table.values && <label className="appearance-wide">Shows<select aria-label="What the table shows" value={table.show ?? 'all'} onChange={event => edit({ show: event.target.value === 'all' ? undefined : event.target.value as DbTable['show'] })}><option value="all">All columns</option><option value="keys">Only keys</option><option value="name">Only the name</option></select></label>}
	</div>;
}

function TablePanel({ item, anchor, dispatch, onClose }: { item: BoardItem; anchor: () => Element | null | undefined; dispatch: Dispatch<Action>; onClose: () => void }) {
	const host = useContext(TableContext); const table = item.table!; const [note, setNote] = useState(table.note ?? ''); const [picked, setPicked] = useState<readonly string[]>([]); const [unique, setUnique] = useState(false);
	const edit = (change: TableEdit) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit: change } }); const write = () => edit({ op: 'table', patch: { note } }); const nameOf = (id: string) => table.columns.find(column => column.id === id)?.name;
	return <BesidePanel anchor={anchor} label={'Table ' + item.text} onClose={() => { write(); onClose(); }}>
		<header><strong>{item.text}</strong><button type="button" aria-label="Close" title="Close (Esc)" onClick={() => { write(); onClose(); }}><X size={15}/></button></header>
		<label>Note<textarea aria-label="Table note" rows={3} maxLength={tableLimits.note} placeholder="What is kept here" value={note} onChange={event => setNote(event.target.value)} onBlur={write}/></label>
		<HeaderColours value={table.colour ?? tableColours[0]} onPick={colour => edit({ op: 'table', patch: { colour } })}/>
		{!table.values && <>
			<div className="db-flags" role="group" aria-label="What the table shows">{([[undefined, 'All columns'], ['keys', 'Only keys'], ['name', 'Only the name']] as const).map(([show, label]) => <button key={label} type="button" aria-pressed={table.show === show} onClick={() => edit({ op: 'table', patch: { show } })}>{label}</button>)}</div>
			<section className="db-indexes" aria-label="Indexes"><h4>Indexes</h4>
				{table.indexes?.map((index, at) => <p key={index.columns.join()}><span title={index.name}>{index.columns.map(nameOf).join(', ')}{index.unique ? ' · unique' : ''}</span><button type="button" aria-label={'Delete the index on ' + index.columns.map(nameOf).join(', ')} title="Delete" onClick={() => edit({ op: 'removeIndex', at })}><X size={13}/></button></p>)}
				<div className="db-flags" role="group" aria-label="Columns of a new index">{table.columns.map(column => { const at = picked.indexOf(column.id); return <button key={column.id} type="button" aria-pressed={at >= 0} onClick={() => setPicked(now => at < 0 ? [...now, column.id] : now.filter(id => id !== column.id))}>{column.name}{at >= 0 && picked.length > 1 ? ' ' + (at + 1) : ''}</button>; })}</div>
				{picked.length > 0 && <div className="kanban-pair"><label className="db-check"><input type="checkbox" checked={unique} onChange={event => setUnique(event.target.checked)}/>Unique</label><button type="button" onClick={() => { edit({ op: 'index', index: { columns: picked, ...(unique ? { unique: true } : {}) } }); setPicked([]); setUnique(false); }}>Add index</button></div>}
			</section>
		</>}
		<button type="button" className="kanban-delete is-plain" onClick={() => { write(); onClose(); host.openText([item.id]); }}><FileCode2 size={14} aria-hidden="true"/>Show as SQL or DBML</button>
	</BesidePanel>;
}

interface Pull { readonly from: { x: number; y: number }; readonly to: { x: number; y: number }; readonly over?: DOMRect; readonly says: string }

/** What a relation would do when it is let go at a point of the screen. */
function landing(own: BoardItem, column: string | undefined, host: TableHost, at: { x: number; y: number }): { table?: string; column?: string; element?: string; open?: boolean; box?: DOMRect; says: string } {
	const hits = document.elementsFromPoint(at.x, at.y); const card = hits.find(hit => hit.closest('[data-db-table]'))?.closest<HTMLElement>('[data-db-table]');
	if (card) {
		const id = card.dataset.dbTable!; const target = host.tables.find(entry => entry.id === id); const row = hits.find(hit => hit.closest('[data-db-column]'))?.closest<HTMLElement>('[data-db-column]'); if (!target || target.table.values || id === own.id && (!row || row.dataset.dbColumn === column)) { return { says: '' }; }
		const name = target.table.columns.find(entry => entry.id === row?.dataset.dbColumn)?.name; return { table: id, column: row?.dataset.dbColumn, box: (row ?? card).getBoundingClientRect(), says: name ? target.name + '.' + name : 'Add a key to join ' + target.name };
	}
	const node = hits.find(hit => hit.closest('.react-flow__node'))?.closest<HTMLElement>('.react-flow__node'); const id = node?.dataset.id;
	if (node && id && !node.querySelector('.board-item.frame, .resource-container')) { return host.canJoin(own.id, id) ? { element: id, box: node.getBoundingClientRect(), says: 'Line to this element' } : { says: '' }; }
	return hits.some(hit => hit.closest('.react-flow')) ? { open: true, says: 'New table here' } : { says: '' };
}

/** A table of a database diagram: click a column to change it, drag its dot to another table to relate them, drag the grip to move it. */
export function TableCard({ item, editable, selected, editToken, dispatch }: { item: BoardItem; editable: boolean; selected: boolean; /** Goes up when the table is to be renamed. */ editToken?: number; dispatch: Dispatch<Action> }) {
	const table = item.table!; const host = useContext(TableContext); const { toCanvas } = useContext(KanbanContext); const root = useRef<HTMLDivElement>(null);
	const joins = host.joins.get(item.id) ?? []; const keys = new Set(joins.map(entry => entry.column)); const rows = shownColumns(table, keys); const hidden = table.columns.length - rows.length;
	const [open, setOpen] = useState<string>(); const [options, setOptions] = useState(false); const [adding, setAdding] = useState(false); const [pull, setPull] = useState<Pull>(); const [drag, setDrag] = useState<{ id: string; at: number; y: number }>();
	const wasSelected = useRef(false); const cancelPull = useRef<() => void>(undefined); useEffect(() => () => cancelPull.current?.(), []);
	const edit = (change: TableEdit) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit: change } });
	const column = table.columns.find(entry => entry.id === open);

	/** Follows the pointer on the window, because the row it started on may be drawn again meanwhile. */
	const startPull = (event: ReactPointerEvent<HTMLElement>, from: string | undefined) => {
		if (event.button !== 0) { return; } event.preventDefault(); event.stopPropagation(); const dot = event.currentTarget.getBoundingClientRect(); const start = { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2 }; let moved = false;
		const move = (next: PointerEvent) => { const at = { x: next.clientX, y: next.clientY }; moved ||= Math.hypot(at.x - start.x, at.y - start.y) > 5; if (moved) { const land = landing(item, from, host, at); setPull({ from: start, to: at, over: land.box, says: land.says }); } };
		const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', key, true); cancelPull.current = undefined; setPull(undefined); };
		const key = (next: KeyboardEvent) => { if (next.key === 'Escape') { next.preventDefault(); next.stopPropagation(); end(); } };
		const up = (next: PointerEvent) => {
			end(); if (!moved) { return; } const at = { x: next.clientX, y: next.clientY }; const land = landing(item, from, host, at); const id = crypto.randomUUID(); const source = { table: item.id, ...(from ? { column: from } : {}) };
			if (land.table) { dispatch({ type: 'canvas', command: { kind: 'relate', id, from: source, to: { table: land.table, column: land.column } } }); }
			else if (land.element) { dispatch({ type: 'connectEndpoints', id, source: elementEndpoint(item.id), target: elementEndpoint(land.element) }); }
			else if (land.open) { const place = toCanvas(at); if (place) { const made = crypto.randomUUID(); dispatch({ type: 'canvas', command: { kind: 'relate', id, from: source, to: { table: made }, at: { x: Math.round(at.x < start.x ? place.x - tableSpace.least : place.x), y: Math.round(place.y - tableSpace.head / 2) } } }); host.select(made); } }
		};
		window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', end); window.addEventListener('keydown', key, true); cancelPull.current = end;
	};
	const dots = (from: string | undefined, name: string) => editable && !table.values && (['left', 'right'] as const).map(side => <span key={side} className={'db-dot nodrag nopan is-' + side} title={'Drag from ' + name + ' to a column or a table to relate them'} aria-hidden="true" onPointerDown={event => startPull(event, from)} onClick={stop} onDoubleClick={stop}/>);

	const grip = useRef<{ id: string; y: number; scale: number }>(undefined);
	const place = (event: ReactPointerEvent) => { const from = grip.current!; const y = (event.clientY - from.y) / from.scale; const was = rows.findIndex(entry => entry.id === from.id); return { id: from.id, y, at: Math.max(0, Math.min(rows.length - 1, was + Math.round(y / tableSpace.row))) }; };
	const release = (event: ReactPointerEvent) => { if (!grip.current) { return; } const next = place(event); grip.current = undefined; setDrag(undefined); const to = rows[next.at]; if (to && to.id !== next.id) { edit({ op: 'move', id: next.id, to: table.columns.indexOf(to) }); } };
	const press = (event: ReactKeyboardEvent, entry: DbColumn) => {
		if (event.target !== event.currentTarget) { return; } const at = table.columns.indexOf(entry);
		if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setOpen(entry.id); }
		else if (editable && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); event.stopPropagation(); edit({ op: 'remove', id: entry.id }); }
		else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); const step = event.key === 'ArrowUp' ? -1 : 1; if (event.altKey && editable) { edit({ op: 'move', id: entry.id, to: at + step }); } else { ((step < 0 ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling) as HTMLElement | null)?.focus({ preventScroll: true }); } }
	};
	const add = (text: string) => { const taken = new Set(table.columns.map(entry => entry.name.toLowerCase())); const columns = text.split('\n').flatMap(line => { const made = line.trim() ? table.values ? { id: crypto.randomUUID(), name: line.trim(), type: '' } : columnFromText(line, crypto.randomUUID()) : undefined; if (!made || taken.has(made.name.toLowerCase())) { return []; } taken.add(made.name.toLowerCase()); return [made]; }); if (columns.length) { edit({ op: 'add', columns }); } return columns.length > 0; };
	const move = drag ? rows.findIndex(entry => entry.id === drag.id) : -1;

	return <div ref={root} className={'db-table' + (table.values ? ' is-list' : '')} data-db-table={item.id} style={{ '--table': table.colour ?? tableColours[0], '--table-ink': headerTextColor(table.colour ?? tableColours[0]) } as CSSProperties}>
		<header className="db-head" title={table.note}>
			{table.values ? <List size={15} aria-label="List of values"/> : <Table2 size={15} aria-hidden="true"/>}
			<InlineName name={item.text} fallback="table" label="Table name" max={tableLimits.name} editable={editable} selected={selected} token={editToken} onRename={text => dispatch({ type: 'updateItem', id: item.id, patch: { text } })}/>
			{hidden > 0 && <button type="button" className="db-more nodrag nopan" title={hidden + ' more columns · click to show them all'} disabled={!editable} onDoubleClick={stop} onClick={event => { event.stopPropagation(); edit({ op: 'table', patch: { show: undefined } }); }}>+{hidden}</button>}
			{table.note && <StickyNote size={12} aria-label={'Note: ' + table.note}/>}
			{editable && <span className="db-tools nodrag nopan" onDoubleClick={stop}>
				<button type="button" aria-label={(table.values ? 'Add a value to ' : 'Add a column to ') + item.text} title={table.values ? 'Add a value' : 'Add a column'} onClick={event => { event.stopPropagation(); setAdding(true); }}><Plus size={15}/></button>
				<button type="button" data-db-options="" aria-label={'Options of table ' + item.text} title="Table options" onClick={event => { event.stopPropagation(); setOptions(true); }}><MoreHorizontal size={15}/></button>
			</span>}
			{dots(undefined, item.text)}
		</header>
		<div className="db-rows">{rows.map((entry, at) => { const join = joins.find(other => other.column === entry.id); const moving = drag?.id === entry.id; const shift = !drag || moving ? 0 : at > move && at <= drag.at ? -1 : at < move && at >= drag.at ? 1 : 0; const says = facts(entry, join?.text);
			return <div key={entry.id} className="db-row" data-db-column={entry.id} data-dragging={moving || undefined} tabIndex={0} role="button" aria-label={entry.name + (says ? ', ' + says.replaceAll(' · ', ', ') : '')} title={says || undefined}
				style={moving ? { translate: `0 ${drag.y}px` } : shift ? { translate: `0 ${shift * tableSpace.row}px` } : undefined}
				onPointerDown={() => { wasSelected.current = selected; }} onClick={event => { if (editable && wasSelected.current && !event.shiftKey && !event.ctrlKey && !event.metaKey) { setOpen(entry.id); } }} onDoubleClick={event => { event.stopPropagation(); if (editable) { setOpen(entry.id); } }} onKeyDown={event => press(event, entry)}>
				<span className={'db-key' + (editable && rows.length > 1 && !table.show ? ' can-move nodrag nopan' : '')} onPointerDown={event => { if (!editable || event.button !== 0 || rows.length < 2 || table.show) { return; } event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); const row = event.currentTarget.parentElement!; grip.current = { id: entry.id, y: event.clientY, scale: row.getBoundingClientRect().height / row.offsetHeight || 1 }; }}
					onPointerMove={event => { if (grip.current) { const next = place(event); if (drag || Math.abs(next.y) > 4) { setDrag(next); } } }} onPointerUp={release} onPointerCancel={() => { grip.current = undefined; setDrag(undefined); }}>
					{entry.pk ? <KeyRound size={13} aria-hidden="true"/> : join ? <Link2 size={13} aria-hidden="true"/> : null}<GripVertical size={13} aria-hidden="true"/></span>
				<span className="db-name" data-key={entry.pk}>{entry.name}</span>{entry.note && <StickyNote size={11} aria-hidden="true"/>}
				<span className="db-type">{entry.type}{!table.values && !entry.required && !entry.pk && <i title="May be empty">?</i>}</span>{entry.unique && !entry.pk && <b title="Unique">U</b>}
				{dots(entry.id, item.text + '.' + entry.name)}
			</div>; })}</div>
		{editable && !adding && selected && table.show !== 'name' && <button type="button" className="db-add nodrag nopan" onDoubleClick={stop} onClick={event => { event.stopPropagation(); setAdding(true); }}><Plus size={13} aria-hidden="true"/>{table.values ? 'Add value' : 'Add column'}</button>}
		{adding && <input className="db-new nodrag nopan" autoFocus spellCheck={false} aria-label={table.values ? 'New value' : 'New column'} placeholder={table.values ? 'Value, then Enter' : 'name type, then Enter'} title={table.values ? undefined : 'For example: email varchar(255) not null unique. Without a type, the name decides.'} onPointerDown={stop} onClick={stop} onDoubleClick={stop}
			onPaste={event => { const text = event.clipboardData.getData('text'); if (/\n/.test(text.trim())) { event.preventDefault(); if (add(text)) { setAdding(false); } } }}
			onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.currentTarget.value = ''; setAdding(false); } else if (event.key === 'Enter') { if (!event.currentTarget.value.trim()) { setAdding(false); } else if (add(event.currentTarget.value)) { event.currentTarget.value = ''; } } }}
			onBlur={event => { if (event.target.value.trim()) { add(event.target.value); } setAdding(false); }}/>}
		{column && <ColumnPanel key={column.id} item={item} column={column} anchor={() => root.current?.querySelector(`[data-db-column="${CSS.escape(column.id)}"]`)} dispatch={dispatch} onClose={() => setOpen(undefined)}/>}
		{options && <TablePanel item={item} anchor={() => root.current?.querySelector('[data-db-options]')} dispatch={dispatch} onClose={() => setOptions(false)}/>}
		{pull && createPortal(<svg className="db-pull" aria-hidden="true">
			{pull.over && <rect x={pull.over.x - 2} y={pull.over.y - 2} width={pull.over.width + 4} height={pull.over.height + 4} rx={7}/>}
			<path d={`M${pull.from.x},${pull.from.y} C${(pull.from.x + pull.to.x) / 2},${pull.from.y} ${(pull.from.x + pull.to.x) / 2},${pull.to.y} ${pull.to.x},${pull.to.y}`}/><circle cx={pull.to.x} cy={pull.to.y} r={4}/>
			{pull.says && <foreignObject x={pull.to.x + 14} y={pull.to.y + 10} width={320} height={30}><span>{pull.says}</span></foreignObject>}
		</svg>, root.current?.closest('.studio') ?? document.body)}
	</div>;
}
