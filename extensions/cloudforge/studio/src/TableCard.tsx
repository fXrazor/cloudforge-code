/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useContext, useEffect, useRef, useState, type CSSProperties, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, KeyRound, Link2, List, PanelRight, Plus, SquarePen, StickyNote, Table2, X } from 'lucide-react';
import { headerTextColor } from './shapes.ts';
import { elementEndpoint } from './connectionEndpoints.ts';
import { InlineName } from './InlineName.tsx';
import { BesidePanel, KanbanContext } from './KanbanBoard.tsx';
import type { Action, BoardItem } from './model.ts';
import { columnFromText, shownColumns, tableColours, tableLimits, tableSpace, type DbColumn, type TableEdit } from './schema.ts';
import { ColumnName, ColumnRules, ColumnType } from './TableForm.tsx';
import { TableContext, type TableHost } from './tableHost.ts';

const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
const facts = (column: DbColumn, to?: string) => [column.type, column.pk && 'primary key', to && 'points at ' + to, column.required && !column.pk && 'not null', column.unique && 'unique', column.auto && 'numbered by the database', column.default && 'default ' + column.default, column.note].filter(Boolean).join(' · ');

/** One column beside its row, for a quick change. The form in the side panel has the whole table. */
function ColumnPanel({ item, column, anchor, dispatch, onClose }: { item: BoardItem; column: DbColumn; anchor: () => Element | null | undefined; dispatch: Dispatch<Action>; onClose: () => void }) {
	const host = useContext(TableContext); const what = item.table!.values ? 'Value' : 'Column';
	return <BesidePanel anchor={anchor} label={what} onClose={onClose}>
		<header><strong>{what}</strong><button type="button" aria-label="Close" title="Close (Esc)" onClick={onClose}><X size={15}/></button></header>
		<label>Name<ColumnName item={item} column={column} dispatch={dispatch} onDone={onClose}/></label>
		{!item.table!.values && <label>Type<ColumnType item={item} column={column} dispatch={dispatch}/></label>}
		<ColumnRules item={item} column={column} dispatch={dispatch} onGone={onClose}/>
		<button type="button" className="kanban-delete is-plain" onClick={() => { onClose(); host.openForm(item.id, column.id); }}><PanelRight size={14} aria-hidden="true"/>Edit the whole table</button>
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
	const [open, setOpen] = useState<string>(); const [adding, setAdding] = useState(false); const [pull, setPull] = useState<Pull>(); const [drag, setDrag] = useState<{ id: string; at: number; y: number }>();
	const wasSelected = useRef(false); const cancelPull = useRef<() => void>(undefined); useEffect(() => () => cancelPull.current?.(), []);
	const edit = (change: TableEdit) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit: change } });
	const column = table.columns.find(entry => entry.id === open);
	/** In the form when that is on the screen, otherwise beside the row. */
	const show = (id: string) => { if (host.formOf === item.id) { host.openForm(item.id, id); } else { setOpen(id); } };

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
		if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); show(entry.id); }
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
				<button type="button" aria-label={'Edit table ' + item.text} title="Edit the table in a form" onClick={event => { event.stopPropagation(); host.openForm(item.id); }}><SquarePen size={14}/></button>
			</span>}
			{dots(undefined, item.text)}
		</header>
		<div className="db-rows">{rows.map((entry, at) => { const join = joins.find(other => other.column === entry.id); const moving = drag?.id === entry.id; const shift = !drag || moving ? 0 : at > move && at <= drag.at ? -1 : at < move && at >= drag.at ? 1 : 0; const says = facts(entry, join?.text);
			return <div key={entry.id} className="db-row" data-db-column={entry.id} data-dragging={moving || undefined} tabIndex={0} role="button" aria-label={entry.name + (says ? ', ' + says.replaceAll(' · ', ', ') : '')} title={says || undefined}
				style={moving ? { translate: `0 ${drag.y}px` } : shift ? { translate: `0 ${shift * tableSpace.row}px` } : undefined}
				onPointerDown={() => { wasSelected.current = selected; }} onClick={event => { if (editable && wasSelected.current && !event.shiftKey && !event.ctrlKey && !event.metaKey) { show(entry.id); } }} onDoubleClick={event => { event.stopPropagation(); if (editable) { show(entry.id); } }} onKeyDown={event => press(event, entry)}>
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
		{pull && createPortal(<svg className="db-pull" aria-hidden="true">
			{pull.over && <rect x={pull.over.x - 2} y={pull.over.y - 2} width={pull.over.width + 4} height={pull.over.height + 4} rx={7}/>}
			<path d={`M${pull.from.x},${pull.from.y} C${(pull.from.x + pull.to.x) / 2},${pull.from.y} ${(pull.from.x + pull.to.x) / 2},${pull.to.y} ${pull.to.x},${pull.to.y}`}/><circle cx={pull.to.x} cy={pull.to.y} r={4}/>
			{pull.says && <foreignObject x={pull.to.x + 14} y={pull.to.y + 10} width={320} height={30}><span>{pull.says}</span></foreignObject>}
		</svg>, root.current?.closest('.studio') ?? document.body)}
	</div>;
}
