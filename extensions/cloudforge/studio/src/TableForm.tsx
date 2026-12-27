/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useContext, useEffect, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ArrowUpRight, ChevronRight, Copy, FileCode2, GripVertical, KeyRound, Link2, Plus, Trash2, X } from 'lucide-react';
import type { Action, BoardItem } from './model.ts';
import { deleteRules, tableColours, tableLimits, type DbColumn, type DbTable, type DeleteRule, type TableEdit } from './schema.ts';
import { defaultsFor, freeName, listType, plainType, typeGroups } from './columnTypes.ts';
import { TableContext } from './tableHost.ts';

type Part = { item: BoardItem; dispatch: Dispatch<Action> };
type ColumnPart = Part & { column: DbColumn };
const editor = ({ item, dispatch }: Part) => (edit: TableEdit) => dispatch({ type: 'canvas', command: { kind: 'table', id: item.id, edit } });

/** Text that is written once, on Enter or on leaving the field, so typing is one undo step. Undo shows in it at once. */
function TextField({ value, label, onWrite, onDone, rows, auto, ...rest }: { value: string; label: string; onWrite: (text: string) => void; /** After Enter. */ onDone?: () => void; rows?: number; auto?: boolean; placeholder?: string; maxLength?: number; 'aria-invalid'?: boolean }) {
	const [draft, setDraft] = useState<string>(); const now = useRef({ draft, value, onWrite }); now.current = { draft, value, onWrite };
	const write = () => { const { draft: text, value: old, onWrite: save } = now.current; now.current = { ...now.current, draft: undefined }; if (text !== undefined) { setDraft(undefined); if (text !== old) { save(text); } } };
	// The form can go while someone types, for example when another table is chosen.
	useEffect(() => () => write(), []);
	const field = { ...rest, 'aria-label': label, value: draft ?? value, spellCheck: false, autoFocus: auto, onFocus: auto ? (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => event.currentTarget.select() : undefined, onBlur: write, onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
		onKeyDown: (event: ReactKeyboardEvent) => { if (event.key === 'Enter' && !rows) { event.preventDefault(); write(); onDone?.(); } else if (event.key === 'Escape' && draft !== undefined && draft !== value) { event.preventDefault(); event.stopPropagation(); setDraft(undefined); } } };
	return rows ? <textarea rows={rows} {...field}/> : <input {...field}/>;
}

export function ColumnName({ item, column, dispatch, onDone, auto }: ColumnPart & { onDone?: () => void; auto?: boolean }) {
	const twice = item.table!.columns.some(other => other !== column && other.name.toLowerCase() === column.name.toLowerCase());
	return <TextField label="Column name" value={column.name} maxLength={tableLimits.name} auto={auto} aria-invalid={twice || undefined} onWrite={name => editor({ item, dispatch })({ op: 'column', id: column.id, patch: { name } })} onDone={onDone}/>;
}

/** The usual types by kind, the lists of this diagram, and any other type in words. */
export function ColumnType({ item, column, dispatch }: ColumnPart) {
	const host = useContext(TableContext); const [own, setOwn] = useState(false); const edit = editor({ item, dispatch }); const lists = host.tables.filter(entry => entry.table.values).map(entry => entry.name); const known = [...lists, ...typeGroups.flatMap(group => group.types)];
	if (own) { return <TextField label="Column type" value={column.type} maxLength={tableLimits.type} auto placeholder="As the database writes it" onWrite={type => { edit({ op: 'column', id: column.id, patch: { type } }); setOwn(false); }} onDone={() => setOwn(false)}/>; }
	return <select aria-label="Column type" title={column.type} value={column.type} onChange={event => { if (event.target.value === ' own') { setOwn(true); } else { edit({ op: 'column', id: column.id, patch: { type: event.target.value } }); } }}>
		{!known.includes(column.type) && <option value={column.type}>{column.type || 'No type'}</option>}
		{lists.length > 0 && <optgroup label="Lists in this diagram">{lists.map(name => <option key={name} value={name}>{name}</option>)}</optgroup>}
		{typeGroups.map(group => <optgroup key={group.label} label={group.label}>{group.types.map(type => <option key={type} value={type}>{type}</option>)}</optgroup>)}
		<option value=" own">Another type…</option>
	</select>;
}

/** Everything about a column besides its name and type. */
export function ColumnRules({ item, column, dispatch, onGone, onCopied }: ColumnPart & { onGone?: () => void; onCopied?: (id: string) => void }) {
	const host = useContext(TableContext); const table = item.table!; const edit = editor({ item, dispatch }); const join = host.joins.get(item.id)?.find(entry => entry.column === column.id); const patch = (change: Extract<TableEdit, { op: 'column' }>['patch']) => edit({ op: 'column', id: column.id, patch: change });
	const flag = (on: boolean, label: string, title: string, change: () => void) => <button type="button" aria-pressed={on} title={title} onClick={change}>{label}</button>;
	const point = (value: string) => {
		if (!value) { if (join) { dispatch({ type: 'deleteConnection', id: join.line }); } return; }
		const [to, key] = value.split('|'); dispatch({ type: 'canvas', command: { kind: 'relate', id: crypto.randomUUID(), from: { table: item.id, column: column.id }, to: { table: to, column: key }, ...(join ? { instead: join.line } : {}) } });
	};
	const targets = host.tables.filter(entry => !entry.table.values).flatMap(entry => entry.table.columns.filter(other => (other.pk || other.unique) && other.id !== column.id || entry.id === join?.table && other.id === join.to).map(other => ({ value: entry.id + '|' + other.id, text: entry.name + '.' + other.name })));
	const rule = (of: 'onDelete' | 'onUpdate', label: string) => <label>{label}<select aria-label={label} value={join!.relation[of] ?? ''} onChange={event => dispatch({ type: 'canvas', command: { kind: 'relation', id: join!.line, patch: { [of]: event.target.value as DeleteRule || undefined } } })}><option value="">Not said</option>{deleteRules.map(name => <option key={name} value={name}>{name}</option>)}</select></label>;
	return <>
		{!table.values && <>
			<div className="db-flags" role="group" aria-label="Rules of the column">{flag(!!column.pk, 'Primary key', 'Names one row of the table', () => patch({ pk: !column.pk }))}{flag(!!column.required, 'Not null', 'Always has a value', () => patch({ required: !column.required }))}{flag(!!column.unique, 'Unique', 'No two rows have the same value', () => patch({ unique: !column.unique }))}{flag(!!column.auto, 'Auto number', 'The database fills it in', () => patch({ auto: !column.auto }))}{flag(listType(column.type), 'Array', 'Holds several values. Only PostgreSQL has this.', () => patch({ type: listType(column.type) ? plainType(column.type) : column.type + '[]' }))}</div>
			<label>Default<TextField label="Default value" value={column.default ?? ''} placeholder="As in SQL: 0, 'new', now()" onWrite={text => patch({ default: text })}/></label>
			<div className="db-flags table-defaults" role="group" aria-label="Usual default values">{defaultsFor(column.type, host.tables).map(value => <button key={value} type="button" aria-pressed={column.default === value} onClick={() => patch({ default: column.default === value ? '' : value })}>{value}</button>)}</div>
			<div className="table-points"><label>Points at<select aria-label="Points at" value={join ? join.table + '|' + join.to : ''} onChange={event => point(event.target.value)}><option value="">Nothing</option>{targets.map(target => <option key={target.value} value={target.value}>{target.text}</option>)}</select></label>
				{join && <button type="button" className="table-icon" aria-label={'Open ' + join.text} title={'Open ' + join.text} onClick={() => host.openForm(join.table, join.to)}><ArrowUpRight size={15}/></button>}</div>
			{join && <div className="table-pair">{rule('onDelete', 'When that row is deleted')}{rule('onUpdate', 'When its key changes')}</div>}
		</>}
		<label>Note<TextField label="Column note" rows={2} maxLength={tableLimits.note} value={column.note ?? ''} onWrite={note => patch({ note })}/></label>
		<div className="table-pair">
			{onCopied && <button type="button" className="kanban-delete is-plain" onClick={() => { const id = crypto.randomUUID(); edit({ op: 'add', at: table.columns.indexOf(column) + 1, columns: [{ ...column, id, name: freeName(column.name, table.columns), pk: undefined }] }); onCopied(id); }}><Copy size={14} aria-hidden="true"/>Duplicate</button>}
			<button type="button" className="kanban-delete" onClick={() => { edit({ op: 'remove', id: column.id }); onGone?.(); }}><Trash2 size={14} aria-hidden="true"/>Delete {table.values ? 'value' : 'column'}</button>
		</div>
	</>;
}

/** The colours a table header can have. */
export function HeaderColours({ value, onPick }: { value: string; onPick: (colour: string) => void }) {
	return <div className="kanban-colours" role="group" aria-label="Header colour">
		{tableColours.map(colour => <button key={colour} type="button" className="strip-swatch" aria-label={'Header colour ' + colour} aria-pressed={value.toLowerCase() === colour} style={{ background: colour }} onClick={() => onPick(colour)}/>)}
		<label className="strip-custom" title="Any other colour"><input aria-label="Custom header colour" type="color" value={value} onChange={event => onPick(event.target.value)}/></label>
	</div>;
}

function Indexes({ item, dispatch }: Part) {
	const table = item.table!; const edit = editor({ item, dispatch }); const [picked, setPicked] = useState<readonly string[]>([]); const [unique, setUnique] = useState(false); const nameOf = (id: string) => table.columns.find(column => column.id === id)?.name; const chosen = picked.filter(nameOf);
	return <section className="db-indexes" aria-label="Indexes">
		{table.indexes?.map((index, at) => <p key={index.columns.join()}><span title={index.name}>{index.columns.map(nameOf).join(', ')}{index.unique ? ' · unique' : ''}</span><button type="button" aria-label={'Delete the index on ' + index.columns.map(nameOf).join(', ')} title="Delete" onClick={() => edit({ op: 'removeIndex', at })}><X size={13}/></button></p>)}
		<div className="db-flags" role="group" aria-label="Columns of a new index">{table.columns.map(column => { const at = chosen.indexOf(column.id); return <button key={column.id} type="button" aria-pressed={at >= 0} onClick={() => setPicked(at < 0 ? [...chosen, column.id] : chosen.filter(id => id !== column.id))}>{column.name}{at >= 0 && chosen.length > 1 ? ' ' + (at + 1) : ''}</button>; })}</div>
		{chosen.length > 0 && <div className="table-pair"><label className="db-check"><input type="checkbox" checked={unique} onChange={event => setUnique(event.target.checked)}/>Unique</label><button type="button" className="kanban-delete is-plain" onClick={() => { edit({ op: 'index', index: { columns: chosen, ...(unique ? { unique: true } : {}) } }); setPicked([]); setUnique(false); }}>Add index</button></div>}
	</section>;
}

const Fold = ({ title, count, children }: { title: string; count?: number; children: ReactNode }) => <details className="table-fold"><summary><ChevronRight size={14} aria-hidden="true"/>{title}{!!count && <small>{count}</small>}</summary><div>{children}</div></details>;

/**
 * A whole table as a form in the side panel: a row for each column with its key, name and type, which unfolds for the
 * rest. The canvas and this form write the same thing, so each follows the other. A table stays a table: no "Switch type".
 */
export function TableForm({ item, dispatch }: Part) {
	const host = useContext(TableContext); const table = item.table!; const edit = editor({ item, dispatch }); const what = table.values ? 'value' : 'column'; const joins = host.joins.get(item.id) ?? []; const list = useRef<HTMLUListElement>(null);
	const [open, setOpen] = useState<string>(); const [fresh, setFresh] = useState<string>(); const [drag, setDrag] = useState<{ id: string; to: number }>();
	const usedBy = [...host.joins].flatMap(([from, lines]) => lines.filter(line => line.table === item.id).map(line => ({ ...line, from, name: host.tables.find(entry => entry.id === from) }))); const twice = host.tables.some(entry => entry.id !== item.id && entry.name.toLowerCase() === item.text.toLowerCase());
	const wanted = host.wanted?.table === item.id ? host.wanted : undefined;
	useEffect(() => { if (!wanted?.column) { return; } setOpen(wanted.column); const frame = requestAnimationFrame(() => list.current?.querySelector(`[data-column="${CSS.escape(wanted.column!)}"]`)?.scrollIntoView({ block: 'nearest' })); return () => cancelAnimationFrame(frame); }, [wanted?.ask]);
	const add = () => { const id = crypto.randomUUID(); edit({ op: 'add', columns: [{ id, name: freeName('new_' + what, table.columns), type: table.values ? '' : 'varchar(255)' }] }); setFresh(id); };
	/** The place a row would get: before the first other row whose middle is below the pointer. */
	const place = (y: number, id: string) => { const rows = [...list.current?.children ?? []].filter(row => (row as HTMLElement).dataset.column !== id); const at = rows.findIndex(row => { const box = row.getBoundingClientRect(); return y < box.top + box.height / 2; }); return at < 0 ? rows.length : at; };
	const grab = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); setDrag({ id, to: table.columns.findIndex(column => column.id === id) }); } };
	const dragged = table.columns.find(column => column.id === drag?.id); const shown = drag && dragged ? [...table.columns.filter(column => column !== dragged).slice(0, drag.to), dragged, ...table.columns.filter(column => column !== dragged).slice(drag.to)] : table.columns;
	return <div className="table-form">
		<div className="table-pick">
			<select aria-label="Table to edit" value={item.id} onChange={event => host.openForm(event.target.value)}>{host.tables.map(entry => <option key={entry.id} value={entry.id}>{entry.name + ' · ' + entry.table.columns.length + (entry.table.values ? entry.table.columns.length === 1 ? ' value' : ' values' : entry.table.columns.length === 1 ? ' column' : ' columns')}</option>)}</select>
			<button type="button" className="quiet-button" onClick={host.newTable}><Plus size={14} aria-hidden="true"/>New table</button>
		</div>
		<label>Name<TextField label="Table name" value={item.text} maxLength={tableLimits.name} aria-invalid={twice || undefined} onWrite={text => { if (text.trim()) { dispatch({ type: 'updateItem', id: item.id, patch: { text: text.trim() } }); } }}/></label>
		{twice && <p className="table-problem" role="alert">Another table has this name.</p>}
		<section className="table-columns" aria-label={table.values ? 'Values' : 'Columns'}>
			<header><h3>{table.values ? 'Values' : 'Columns'} <small>{table.columns.length}</small></h3><button type="button" className="quiet-button" disabled={table.columns.length >= tableLimits.columns} onClick={add}><Plus size={14} aria-hidden="true"/>Add {what}</button></header>
			<ul ref={list}>{shown.map(column => { const join = joins.find(entry => entry.column === column.id); const unfolded = open === column.id && !drag; const at = table.columns.indexOf(column);
				return <li key={column.id} data-column={column.id} data-open={unfolded || undefined} data-dragging={drag?.id === column.id || undefined}>
					<div className="table-row" data-values={table.values || undefined}>
						<button type="button" className="table-icon table-grip" aria-label={'Move ' + column.name} title="Drag to move, or Alt+↑ and Alt+↓" onPointerDown={event => grab(event, column.id)} onPointerMove={event => { if (drag) { const to = place(event.clientY, drag.id); if (to !== drag.to) { setDrag({ ...drag, to }); } } }}
							onPointerUp={() => { if (drag) { edit({ op: 'move', id: drag.id, to: drag.to }); setDrag(undefined); } }} onPointerCancel={() => setDrag(undefined)}
							onKeyDown={event => { if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); event.stopPropagation(); edit({ op: 'move', id: column.id, to: at + (event.key === 'ArrowUp' ? -1 : 1) }); } }}><GripVertical size={14}/></button>
						{!table.values && <button type="button" className="table-icon table-key" aria-pressed={!!column.pk} aria-label={'Primary key: ' + column.name} title={column.pk ? 'Primary key' : join ? 'Points at ' + join.text + '. Click for primary key' : 'Make it the primary key'} onClick={() => edit({ op: 'column', id: column.id, patch: { pk: !column.pk } })}>{!column.pk && join ? <Link2 size={14}/> : <KeyRound size={14}/>}</button>}
						<ColumnName item={item} column={column} dispatch={dispatch} auto={fresh === column.id}/>
						{!table.values && <ColumnType item={item} column={column} dispatch={dispatch}/>}
						<button type="button" className="table-icon table-more" aria-expanded={unfolded} aria-label={'More about ' + column.name} title="Default, rules, relation and note" onClick={() => setOpen(unfolded ? undefined : column.id)}><ChevronRight size={15}/></button>
					</div>
					{table.columns.some(other => other !== column && other.name.toLowerCase() === column.name.toLowerCase()) && <p className="table-problem" role="alert">Another {what} has this name.</p>}
					{unfolded && <div className="table-rules"><ColumnRules item={item} column={column} dispatch={dispatch} onGone={() => setOpen(undefined)} onCopied={id => { setOpen(undefined); setFresh(id); }}/></div>}
				</li>; })}</ul>
			{!table.columns.length && <p className="muted">No {what}s yet.</p>}
		</section>
		{usedBy.length > 0 && <Fold title="Used by" count={usedBy.length}><ul className="table-used">{usedBy.map(line => <li key={line.line + line.column}><button type="button" className="quiet-button" onClick={() => host.openForm(line.from, line.column)}><Link2 size={13} aria-hidden="true"/>{line.name?.name + '.' + line.name?.table.columns.find(column => column.id === line.column)?.name}</button></li>)}</ul></Fold>}
		{!table.values && table.columns.length > 0 && <Fold title="Indexes" count={table.indexes?.length}><Indexes item={item} dispatch={dispatch}/></Fold>}
		<Fold title="Look and note">
			<div className="table-look"><span>Header colour</span><HeaderColours value={table.colour ?? tableColours[0]} onPick={colour => edit({ op: 'table', patch: { colour } })}/></div>
			{!table.values && <label>Shows<select aria-label="What the table shows" value={table.show ?? 'all'} onChange={event => edit({ op: 'table', patch: { show: event.target.value === 'all' ? undefined : event.target.value as DbTable['show'] } })}><option value="all">All columns</option><option value="keys">Only keys</option><option value="name">Only the name</option></select></label>}
			<label>Note<TextField label="Table note" rows={3} maxLength={tableLimits.note} placeholder="What is kept here" value={table.note ?? ''} onWrite={note => edit({ op: 'table', patch: { note } })}/></label>
		</Fold>
		<button type="button" className="kanban-delete is-plain" onClick={() => host.openText([item.id])}><FileCode2 size={14} aria-hidden="true"/>Show as SQL or DBML</button>
	</div>;
}
