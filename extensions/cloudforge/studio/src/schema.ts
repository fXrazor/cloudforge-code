/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Database tables on the canvas. A table is one drawing that holds its columns, and a relation is a line that knows
// which columns it joins: it starts at the foreign key and ends at the column that the key points at.
// Reading and writing DBML, SQL and Mermaid is in schemaText.ts.

import type { ArrowHeadId } from './arrowHeads.ts';
import { elementEndpoint, endpointElementId, type DesignEndpoint } from './connectionEndpoints.ts';
import type { ElementBox } from './connectionGeometry.ts';
import { textWidth } from './drawingTextFit.ts';
import { headerTextColor } from './shapes.ts';
import type { Architecture, BoardItem, DesignConnection, Position } from './model.ts';

export interface DbColumn {
	readonly id: string; readonly name: string; /** As the database writes it; empty for a value of a list. */ readonly type: string;
	readonly pk?: true; readonly required?: true; readonly unique?: true; /** The database numbers it by itself. */ readonly auto?: true;
	/** Written as in SQL, so text has its quotes. */ readonly default?: string; readonly note?: string;
}
export interface DbIndex { /** Column ids. */ readonly columns: readonly string[]; readonly unique?: true; readonly name?: string }
export interface DbTable {
	readonly columns: readonly DbColumn[];
	/** A list of allowed values (an enum) instead of a table. */ readonly values?: true;
	readonly note?: string; readonly colour?: string; readonly indexes?: readonly DbIndex[];
	/** Show only the keys, or only the name; everything when left out. */ readonly show?: 'keys' | 'name';
}
export const deleteRules = ['cascade', 'restrict', 'set null', 'set default', 'no action'] as const;
export type DeleteRule = typeof deleteRules[number];
/** On a line between two tables. Both lists are empty when only the tables are related, not columns yet. */
export interface Relation { readonly from: readonly string[]; readonly to: readonly string[]; /** Many to many. */ readonly many?: true; readonly onDelete?: DeleteRule; readonly onUpdate?: DeleteRule }

export type TableEdit =
	| { op: 'add'; columns: readonly DbColumn[]; /** Place; the end when left out. */ at?: number }
	| { op: 'column'; id: string; patch: { [Key in keyof Omit<DbColumn, 'id'>]?: DbColumn[Key] | false | undefined } }
	| { op: 'move'; id: string; to: number }
	| { op: 'remove'; id: string }
	| { op: 'table'; patch: Partial<Pick<DbTable, 'note' | 'colour' | 'show'>> }
	| { op: 'index'; index: DbIndex }
	| { op: 'removeIndex'; at: number };
/** One end of a relation someone draws. Without a column a foreign key is made. */
export interface RelationEnd { readonly table: string; readonly column?: string }

export const tableLimits = { tables: 400, columns: 300, name: 120, type: 120, note: 2000 } as const;
export const tableSpace = { head: 40, row: 28, foot: 6, least: 200, most: 460 } as const;
export const tableColours = ['#6d4aff', '#1f6feb', '#0f9d8a', '#2e7d32', '#b7791f', '#e8590c', '#d6336c', '#6b7285'] as const;

const clean = (value: unknown, most: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '';
const flags = ['pk', 'required', 'unique', 'auto'] as const;

/** A column with only what is filled in, so a saved diagram stays small. Nothing when it has no name. */
export function dbColumn(id: string, value: { [Key in keyof Omit<DbColumn, 'id'>]?: unknown }): DbColumn | undefined {
	const name = clean(value.name, tableLimits.name); if (!name) { return undefined; } const normal = clean(value.default, 300); const note = clean(value.note, tableLimits.note);
	return { id, name, type: clean(value.type, tableLimits.type), ...Object.fromEntries(flags.filter(flag => value[flag] === true).map(flag => [flag, true])), ...(normal ? { default: normal } : {}), ...(note ? { note } : {}) };
}

const usualTypes: readonly (readonly [RegExp, string])[] = [[/^(?:is|has|can)_|^(?:active|enabled|deleted)$/i, 'boolean'], [/^id$|_id$|[a-z]Id$|^(?:count|quantity|age|year|position|rank)$/, 'integer'], [/_at$|[a-z]At$|_time$/, 'timestamp'], [/_on$|_date$|^date$|^birthday$/i, 'date'], [/price|amount|total|cost|balance/i, 'numeric(10,2)'], [/description|notes?$|body|content|bio/i, 'text']];
/** A column from the words someone types: "email varchar(255) unique", or only a name, which gets the usual type. */
export function columnFromText(text: string, id: string): DbColumn | undefined {
	let rest = text.trim().replace(/[,;]$/, ''); const quoted = /^(["`])([^"`]+)\1|^\[([^\]]+)\]/.exec(rest); const name = quoted ? quoted[2] ?? quoted[3] : /^[^\s:]+/.exec(rest)?.[0] ?? ''; rest = rest.slice(quoted ? quoted[0].length : name.length).replace(/^\s*:/, '').replace(/[[\]]/g, ' ');
	const take = (pattern: RegExp) => { const found = pattern.exec(rest); if (found) { rest = rest.slice(0, found.index) + ' ' + rest.slice(found.index + found[0].length); } return found; };
	const normal = take(/\bdefault\b[\s:]*('(?:[^']|'')*'|[^\s,]+)/i)?.[1]; const pk = !!take(/\b(?:primary\s+key|pk)\b/i); const required = !!take(/\bnot\s+null\b|\brequired\b/i); const unique = !!take(/\bunique\b/i); const auto = !!take(/\b(?:auto_?increment|autoincrement|identity|increment|auto)\b/i); take(/\bnull\b/i);
	const type = rest.replace(/,(?![^(]*\))/g, ' ').replace(/\s+/g, ' ').trim() || usualTypes.find(([pattern]) => pattern.test(name))?.[1] || 'varchar(255)';
	return dbColumn(id, { name, type, pk, required: required && !pk, unique, auto, default: normal });
}

/** Rows as drawn: a table can show only its keys, or only its name. */
export function shownColumns(table: DbTable, keys?: ReadonlySet<string>): readonly DbColumn[] {
	return table.show === 'name' ? [] : table.show === 'keys' ? table.columns.filter(column => column.pk || keys?.has(column.id)) : table.columns;
}
export const tableHeight = (rows: number) => tableSpace.head + rows * tableSpace.row + (rows ? tableSpace.foot : 0);
/** Wide enough for the longest row, within reason. */
export function tableWidth(name: string, table: Pick<DbTable, 'columns'>): number {
	const rows = table.columns.map(column => textWidth(column.name, 13) + textWidth(column.type, 12) + 74);
	return Math.round(Math.min(tableSpace.most, Math.max(tableSpace.least, textWidth(name, 14) + 96, ...rows)));
}
/** The columns that take part in a relation, by table. */
export function keyColumns(connections: readonly DesignConnection[]): Map<string, Set<string>> {
	const keys = new Map<string, Set<string>>();
	for (const { relation, source } of connections) { const id = relation && endpointElementId(source); if (!id) { continue; } const known = keys.get(id) ?? new Set(); keys.set(id, known); relation.from.forEach(column => known.add(column)); }
	return keys;
}

export function tableItem(name: string, table: DbTable, id: string, at: Position): BoardItem {
	return { id, kind: 'shape', shape: 'rectangle', text: clean(name, tableLimits.name) || 'table', table, width: tableWidth(name, table), height: tableHeight(shownColumns(table).length), positions: { visual: { ...at }, technical: { ...at } }, members: [] };
}

/** One change to a table, or `undefined` when there is nothing to change. */
export function editTable(table: DbTable, edit: TableEdit): DbTable | undefined {
	const { columns } = table;
	switch (edit.op) {
		case 'add': {
			const known = new Set(columns.map(column => column.id)); const fresh = edit.columns.flatMap(column => known.has(column.id) ? [] : dbColumn(column.id, column) ?? []).slice(0, tableLimits.columns - columns.length); if (!fresh.length) { return undefined; }
			const at = Math.max(0, Math.min(edit.at ?? columns.length, columns.length)); return { ...table, columns: [...columns.slice(0, at), ...fresh, ...columns.slice(at)] };
		}
		case 'column': {
			const now = columns.find(column => column.id === edit.id); const next = now && dbColumn(now.id, { ...now, ...edit.patch, name: clean(edit.patch.name || now.name, tableLimits.name) }); if (!now || !next) { return undefined; }
			return JSON.stringify(next) === JSON.stringify(dbColumn(now.id, now)) ? undefined : { ...table, columns: columns.map(column => column === now ? next : column) };
		}
		case 'move': {
			const at = columns.findIndex(column => column.id === edit.id); const to = Math.max(0, Math.min(Math.trunc(edit.to), columns.length - 1)); if (at < 0 || at === to || !Number.isFinite(to)) { return undefined; }
			const rest = columns.filter((_, index) => index !== at); return { ...table, columns: [...rest.slice(0, to), columns[at], ...rest.slice(to)] };
		}
		case 'remove': {
			if (!columns.some(column => column.id === edit.id)) { return undefined; } const { indexes: _indexes, ...rest } = table; const indexes = table.indexes?.filter(index => !index.columns.includes(edit.id));
			return { ...rest, columns: columns.filter(column => column.id !== edit.id), ...(indexes?.length ? { indexes } : {}) };
		}
		case 'table': { const next = parseTable({ ...table, ...edit.patch })!; return JSON.stringify(next) === JSON.stringify(parseTable(table)) ? undefined : next; }
		case 'index': { const next = parseTable({ ...table, indexes: [...table.indexes ?? [], edit.index] })!; return next.indexes?.length === (table.indexes?.length ?? 0) || !next.indexes ? undefined : next; }
		case 'removeIndex': return table.indexes?.[edit.at] ? parseTable({ ...table, indexes: table.indexes.filter((_, at) => at !== edit.at) }) : undefined;
	}
}

/** A saved table, with anything malformed dropped. */
export function parseTable(value: unknown): DbTable | undefined {
	const raw = value as { [Key in keyof DbTable]?: unknown } | null | undefined; if (!raw || !Array.isArray(raw.columns)) { return undefined; }
	const seen = new Set<string>(); const columns = raw.columns.slice(0, tableLimits.columns).flatMap((entry: { id?: unknown } | null) => { const id = entry?.id; if (typeof id !== 'string' || !id || seen.has(id)) { return []; } const column = dbColumn(id, entry as object); if (!column) { return []; } seen.add(id); return [column]; });
	const same = new Set<string>(); const indexes = (Array.isArray(raw.indexes) ? raw.indexes : []).slice(0, 100).flatMap((entry: { columns?: unknown; unique?: unknown; name?: unknown } | null): DbIndex[] => {
		const list = Array.isArray(entry?.columns) ? [...new Set(entry.columns.filter((id): id is string => seen.has(id)))] : []; const name = clean(entry?.name, tableLimits.name); if (!list.length || list.length !== (entry!.columns as unknown[]).length || same.has(list.join())) { return []; } same.add(list.join());
		return [{ columns: list, ...(entry!.unique === true ? { unique: true } : {}), ...(name ? { name } : {}) }];
	});
	const note = clean(raw.note, tableLimits.note); const { show, colour } = raw;
	return { columns, ...(raw.values === true ? { values: true } : {}), ...(note ? { note } : {}), ...(typeof colour === 'string' && /^#[0-9a-f]{6}$/i.test(colour) ? { colour } : {}), ...(show === 'keys' || show === 'name' ? { show } : {}), ...(indexes.length ? { indexes } : {}) };
}

/** Two rows of the same table can only be joined to another table's when the key is one value there. */
const single = (table: DbTable | undefined, columns: readonly string[]) => !!table && !!columns.length && (
	columns.length === 1 && !!table.columns.find(column => column.id === columns[0])?.unique
	|| sameSet(table.columns.filter(column => column.pk).map(column => column.id), columns) || !!table.indexes?.some(index => index.unique && sameSet(index.columns, columns)));
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(entry => b.includes(entry));

/** The line ends that the columns ask for: a unique key is one, a key that may be empty points at none or one. */
export function relationHeads(from: DbTable | undefined, relation: Relation): { startHead: ArrowHeadId; endHead: ArrowHeadId } {
	if (relation.many) { return { startHead: 'zero-many', endHead: 'zero-many' }; }
	const keys = relation.from.map(id => from?.columns.find(column => column.id === id)); const needed = !keys.length || keys.every(column => column?.required || column?.pk);
	return { startHead: single(from, relation.from) ? 'zero-one' : 'zero-many', endHead: needed ? 'only-one' : 'zero-one' };
}
export const relationLook = { routing: 'elbow', width: 1.5, startArrow: true, endArrow: true } as const;

/** Which side each end leaves from, so that a line never crosses its own table. Tables above each other use the same side. */
export function relationSides(source: ElementBox, target: ElementBox): { source: 'input' | 'output'; target: 'input' | 'output' } {
	const room = 36;
	if (target.x >= source.x + source.width + room) { return { source: 'output', target: 'input' }; }
	if (target.x + target.width + room <= source.x) { return { source: 'input', target: 'output' }; }
	const side = Math.abs(source.x - target.x) < Math.abs(source.x + source.width - target.x - target.width) ? 'input' : 'output'; return { source: side, target: side };
}

/** "customers" as "customer", for the name of a key. */
export function singular(name: string): string {
	const last = name.split('.').at(-1)!; return /(?:ss|us|is)$/i.test(last) ? last : last.replace(/ies$/i, end => end === 'IES' ? 'Y' : 'y').replace(/(ss|x|zz|ch|sh|[^aeo]us)es$/i, '$1').replace(/([^s])s$/i, '$1');
}
/** The name of a foreign key in the style of the table it goes in: customer_id or customerId. */
export function keyName(target: string, column: string, among: readonly DbColumn[]): string {
	const base = singular(target).replace(/[^\p{L}\p{N}_]+/gu, '_'); const camel = among.some(entry => /[a-z][A-Z]/.test(entry.name)) && !among.some(entry => entry.name.includes('_'));
	const whole = column.toLowerCase().startsWith(base.toLowerCase()) ? column : camel ? base[0].toLowerCase() + base.slice(1) + column[0].toUpperCase() + column.slice(1) : base + '_' + column; let name = whole;
	for (let count = 2; among.some(entry => entry.name.toLowerCase() === name.toLowerCase()); count++) { name = whole + '_' + count; } return name;
}
/** A numbered key is stored as a plain number where it is used. */
const keyType = (column: DbColumn) => ({ serial: 'integer', bigserial: 'bigint', smallserial: 'smallint' } as Record<string, string>)[column.type.toLowerCase()] ?? column.type;

const tableOf = (architecture: Architecture, id: string | undefined) => architecture.items.find(item => item.id === id && item.table);
/** The column of a table at a height on it; nothing for its name. */
export function columnAt(item: BoardItem, share: number | undefined, keys?: ReadonlySet<string>): string | undefined {
	return share === undefined || !item.table ? undefined : shownColumns(item.table, keys)[Math.floor((share * item.height - tableSpace.head) / tableSpace.row)]?.id;
}

/**
 * Joins two tables. The end that is a key of its own table is what the other points at; when both or neither are, the
 * line goes from the foreign key to the key. A side without a column gets one, so dropping a line on a table is enough.
 */
export function relate(architecture: Architecture, id: string, one: RelationEnd, other: RelationEnd): Architecture | undefined {
	const [a, b] = [one, other].map(end => tableOf(architecture, end.table)); if (!a?.table || !b?.table || a.table.values || b.table.values || architecture.connections.some(line => line.id === id)) { return undefined; }
	const keyOf = (item: BoardItem, column?: string) => { const found = item.table!.columns.find(entry => entry.id === column); return column ? found && single(item.table, [found.id]) ? found : undefined : item.table!.columns.find(entry => entry.pk && single(item.table, [entry.id])); };
	// From a key to a plain column, or to a table without naming a column: the key is what is pointed at.
	const turned = !!one.column && !!keyOf(a, one.column) && (!other.column || !keyOf(b, other.column)); const [child, parent, from, to] = turned ? [b, a, other.column, one.column] : [a, b, one.column, other.column];
	const target = to ? parent.table!.columns.find(column => column.id === to) : keyOf(parent) ?? parent.table!.columns[0]; if (!target || child === parent && from === target.id) { return undefined; }
	let table = child.table!; let key = table.columns.find(column => column.id === from);
	if (!key) { if (table.columns.length >= tableLimits.columns || child.canvasLocked) { return undefined; } key = { id: id + '-key', name: keyName(child === parent ? 'parent' : parent.text, target.name, table.columns), type: keyType(target), ...(child === parent ? {} : { required: true }) }; table = { ...table, columns: [...table.columns, key] }; }
	const relation: Relation = { from: [key.id], to: [target.id] };
	if (architecture.connections.some(line => line.relation && endpointElementId(line.source) === child.id && endpointElementId(line.target) === parent.id && sameSet(line.relation.from, relation.from) && sameSet(line.relation.to, relation.to))) { return undefined; }
	const line: DesignConnection = { id, source: elementEndpoint(child.id, 'output'), target: elementEndpoint(parent.id, 'input'), ...relationLook, ...relationHeads(table, relation), relation };
	return { ...architecture, items: architecture.items.map(item => item === child ? { ...item, table, width: Math.max(item.width, tableWidth(item.text, table)) } : item), connections: [...architecture.connections, line] };
}

/** An end of a relation that was dragged to another row or table: the relation now joins those columns, and keeps its look and rules. */
function redrawn(before: Architecture, after: Architecture): Architecture {
	if (before.connections === after.connections) { return after; } let next = after; const old = new Map(before.connections.map(line => [line.id, line]));
	for (const line of after.connections) {
		const past = old.get(line.id); if (!past?.relation || past.relation !== line.relation || line.source === past.source && line.target === past.target) { continue; }
		const end = (side: 'source' | 'target') => { const to = line[side]; const item = to.kind === 'element' ? tableOf(next, to.elementId) : undefined; return !item || to.kind !== 'element' ? undefined : { table: item.id, column: to === past[side] || JSON.stringify(to) === JSON.stringify(past[side]) ? past.relation![side === 'source' ? 'from' : 'to'][0] : columnAt(item, to.anchor?.y) }; };
		const [from, to] = [end('source'), end('target')]; if (!from || !to) { continue; }
		const made = relate({ ...next, connections: next.connections.filter(entry => entry.id !== line.id) }, line.id, from, to); const { startHead: _start, endHead: _end, waypoint: _waypoint, points: _points, ...look } = past;
		next = { ...(made ?? next), connections: (made ?? next).connections.map(entry => entry.id !== line.id ? entry : made ? { ...look, source: entry.source, target: entry.target, startHead: entry.startHead, endHead: entry.endHead, relation: { ...entry.relation!, ...(past.relation!.onDelete ? { onDelete: past.relation!.onDelete } : {}), ...(past.relation!.onUpdate ? { onUpdate: past.relation!.onUpdate } : {}) } } : past) };
	}
	return next;
}

/**
 * After any edit: tables are as tall as their rows, relations end at their columns, and a relation goes when a column
 * it joins is gone. A line that was just drawn between two tables becomes a relation.
 */
export function settleTables(before: Architecture, after: Architecture): Architecture {
	if (after === before || !after.items.some(item => item.table) && !after.connections.some(line => line.relation)) { return after; }
	let next = redrawn(before, after); const old = new Map(before.connections.map(line => [line.id, line])); const was = new Map(before.items.filter(item => item.table).map(item => [item.id, item]));
	for (const line of after.connections) {
		if (line.relation || old.has(line.id) || line.startHead || line.endHead || line.source.kind !== 'element' || line.target.kind !== 'element') { continue; }
		const [from, to] = [line.source, line.target].map(end => { const item = tableOf(next, end.elementId); return item && { table: item.id, column: columnAt(item, end.anchor?.y) }; }); if (!from || !to) { continue; }
		const without = { ...next, connections: next.connections.filter(entry => entry !== line) }; next = relate(without, line.id, from, to) ?? next;
	}
	const keys = keyColumns(next.connections); let changed = next !== after;
	const items = next.items.map(entry => {
		if (!entry.table) { return entry; } let item = entry; const past = was.get(entry.id);
		// A longer name makes room for itself, unless someone chose the width.
		if (past?.table && past.text !== entry.text && past.table === entry.table) { const width = past.width <= tableWidth(past.text, past.table) + 1 ? tableWidth(entry.text, entry.table) : Math.max(entry.width, tableWidth(entry.text, entry.table)); if (width !== entry.width) { item = { ...entry, width }; changed = true; } }
		const height = tableHeight(shownColumns(entry.table, keys.get(item.id)).length); if (item.height === height && !item.rotation) { return item; } changed = true; const { rotation: _rotation, ...rest } = item; return { ...rest, height };
	});
	const byId = new Map(items.map(item => [item.id, item]));
	const connections = next.connections.flatMap((line): DesignConnection[] => {
		if (!line.relation) { return [line]; } const { relation } = line; const source = byId.get(endpointElementId(line.source) ?? ''); const target = byId.get(endpointElementId(line.target) ?? '');
		if (!source?.table || !target?.table) { changed = true; const { relation: _relation, ...plain } = line; return [plain]; }
		const has = (item: BoardItem, columns: readonly string[]) => columns.every(id => item.table!.columns.some(column => column.id === id)); if (!has(source, relation.from) || !has(target, relation.to)) { changed = true; return []; }
		const sides = relationSides({ ...source.positions.visual, width: source.width, height: source.height }, { ...target.positions.visual, width: target.width, height: target.height });
		const end = (item: BoardItem, side: 'input' | 'output', column: string | undefined): DesignEndpoint => { const at = shownColumns(item.table!, keys.get(item.id)).findIndex(entry => entry.id === column); return elementEndpoint(item.id, side, { x: side === 'input' ? 0 : 1, y: (at < 0 ? tableSpace.head / 2 : tableSpace.head + (at + 0.5) * tableSpace.row) / item.height }); };
		const from = end(source, sides.source, relation.from[0]); const to = end(target, sides.target, relation.to[0]);
		// Line ends follow the columns until someone picks others.
		const past = was.get(source.id)?.table; const usual = past && past !== source.table ? relationHeads(past, relation) : undefined; const now = relationHeads(source.table, relation);
		const heads = usual && line.startHead === usual.startHead && line.endHead === usual.endHead && (now.startHead !== usual.startHead || now.endHead !== usual.endHead) ? now : undefined;
		if (!heads && JSON.stringify([line.source, line.target]) === JSON.stringify([from, to])) { return [line]; } changed = true; return [{ ...line, ...heads, source: from, target: to }];
	});
	return changed ? { ...next, items, connections } : after;
}

export function parseRelation(value: unknown): Relation | undefined {
	const raw = value as { [Key in keyof Relation]?: unknown } | null | undefined; const list = (entry: unknown) => Array.isArray(entry) && entry.length <= 32 && entry.every(id => typeof id === 'string') ? entry as string[] : undefined;
	const from = list(raw?.from); const to = list(raw?.to); if (!from || !to || from.length !== to.length) { return undefined; } const rule = (entry: unknown) => deleteRules.find(item => item === entry);
	return { from, to, ...(raw!.many === true ? { many: true } : {}), ...(rule(raw!.onDelete) ? { onDelete: rule(raw!.onDelete) } : {}), ...(rule(raw!.onUpdate) ? { onUpdate: rule(raw!.onUpdate) } : {}) };
}

/** Tables as plain shapes, for pictures and slides that know nothing of tables. */
export function withPlainTables(architecture: Architecture): Architecture {
	if (!architecture.items.some(item => item.table)) { return architecture; } const keys = keyColumns(architecture.connections);
	return { ...architecture, items: architecture.items.flatMap(item => {
		if (!item.table) { return [item]; } const { table, ...rest } = item; const colour = table.colour ?? tableColours[0]; const origin = item.positions.visual;
		const part = (id: string, x: number, y: number, width: number, height: number, text: string, look: Partial<BoardItem>): BoardItem => { const at = { x: origin.x + x, y: origin.y + y }; return { id: item.id + '-' + id, kind: 'shape', shape: 'rectangle', text, width, height, positions: { visual: at, technical: at }, members: [], textAlign: 'left', verticalAlign: 'middle', fontSize: 13, textColor: '#1d2233', fill: '#ffffff', strokeColor: '#ffffff', strokeWidth: 0, ...look }; };
		return [{ ...rest, text: '', shape: 'rectangle' as const, fill: '#ffffff', strokeColor: '#b8c0d0', strokeWidth: 1.5 }, part('name', 0, 0, item.width, tableSpace.head, item.text, { fill: colour, strokeColor: colour, textColor: headerTextColor(colour), bold: true, fontSize: 14 }),
			...shownColumns(table, keys.get(item.id)).flatMap((column, at) => { const y = tableSpace.head + at * tableSpace.row; const mark = column.pk ? 'PK ' : keys.get(item.id)?.has(column.id) ? 'FK ' : ''; const half = Math.round(item.width * (column.type ? 0.6 : 0.98)); return [part(column.id, 1, y + 1, half, tableSpace.row - 2, mark + column.name, { bold: !!column.pk }), ...(column.type ? [part(column.id + '-type', half + 1, y + 1, item.width - half - 2, tableSpace.row - 2, column.type, { textAlign: 'right', fontSize: 11, textColor: '#5d6478' })] : [])]; })];
	}) };
}
