/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Between the canvas and a schema by name: draws one, reads one back, and makes the tables on the canvas say what an
// edited text says while they keep their place.

import { elementEndpoint, endpointElementId } from './connectionEndpoints.ts';
import { layered } from './mermaid.ts';
import type { Architecture, BoardItem, DesignConnection, Position } from './model.ts';
import { parseTable, relationHeads, relationLook, settleTables, tableItem, tableWidth, type DbColumn, type DbTable, type Relation, type RelationEnd } from './schema.ts';
import { readSchema, toDbml, type Schema, type SchemaRelation, type SchemaTable } from './schemaText.ts';

type Drawing = Pick<Architecture, 'items' | 'connections'>;
const lower = (text: string) => text.trim().toLowerCase();

/** The tables on the canvas as a schema: all of them, or only some. Names that stand twice get a number. */
export function schemaOf(architecture: Architecture, ids?: readonly string[]): Schema {
	const chosen = architecture.items.filter(item => item.table && (!ids || ids.includes(item.id))); const names = new Map<string, string>(); const taken = new Set<string>();
	for (const item of chosen) { const base = item.text.trim() || 'table'; let name = base; for (let count = 2; taken.has(lower(name)); count++) { name = base + '_' + count; } taken.add(lower(name)); names.set(item.id, name); }
	const tables = chosen.map(({ id, table }): SchemaTable => { const { columns, values, note, colour, indexes } = table!; const nameOf = (column: string) => columns.find(entry => entry.id === column)!.name; return { name: names.get(id)!, columns: columns.map(({ id: _id, ...column }) => column), ...(values ? { values } : {}), ...(note ? { note } : {}), ...(colour ? { colour } : {}), ...(indexes ? { indexes: indexes.map(index => ({ ...index, columns: index.columns.map(nameOf) })) } : {}) }; });
	const relations = architecture.connections.flatMap((line): SchemaRelation[] => {
		const from = chosen.find(item => item.id === endpointElementId(line.source)); const to = chosen.find(item => item.id === endpointElementId(line.target)); if (!line.relation || !from?.table || !to?.table) { return []; } const { relation } = line;
		const columns = (table: DbTable, list: readonly string[]) => list.flatMap(id => table.columns.find(column => column.id === id)?.name ?? []); const usual = relationHeads(from.table, relation); const { startHead = usual.startHead, endHead = usual.endHead } = line;
		return [{ from: names.get(from.id)!, fromColumns: columns(from.table, relation.from), to: names.get(to.id)!, toColumns: columns(to.table, relation.to), ...(relation.many ? { many: true } : {}), ...(line.label ? { label: line.label } : {}), ...(relation.onDelete ? { onDelete: relation.onDelete } : {}), ...(relation.onUpdate ? { onUpdate: relation.onUpdate } : {}), ...(usual.startHead !== startHead || usual.endHead !== endHead || !relation.from.length ? { heads: { startHead, endHead } } : {}) }];
	});
	const groups = architecture.items.flatMap(item => { if (item.kind !== 'frame' || !item.text.trim()) { return []; } const tables = item.members.flatMap(id => names.get(id) ?? []); return tables.length ? [{ name: item.text.trim(), tables }] : []; });
	return { tables, relations, groups };
}

const withIds = (table: SchemaTable, makeId: () => string, known?: DbTable, loose?: boolean): DbTable => {
	const before = new Map(known?.columns.map(column => [lower(column.name), column.id])); const used = new Set<string>();
	const columns = table.columns.map((column): DbColumn => { const old = before.get(lower(column.name)); const id = old && !used.has(old) ? old : makeId(); used.add(id); const note = column.note ?? (loose ? known?.columns.find(entry => entry.id === id)?.note : undefined); return { ...column, id, ...(note ? { note } : {}) }; });
	// A column that only changed its name keeps its lines, when it is the one in the same place.
	known?.columns.forEach((column, at) => { const here = columns[at]; if (here && known.columns.length === columns.length && !used.has(column.id) && !before.has(lower(here.name))) { columns[at] = { ...here, id: column.id }; used.add(column.id); } });
	const idOf = (name: string) => columns.find(column => lower(column.name) === lower(name))?.id ?? '';
	return parseTable({ ...(loose && known ? { note: known.note, colour: known.colour } : {}), ...table, columns, indexes: table.indexes?.map(index => ({ ...index, columns: index.columns.map(idOf) })), ...(known?.show ? { show: known.show } : {}) })!;
};
function lineOf(relation: SchemaRelation, from: BoardItem, to: BoardItem, id: string): DesignConnection {
	const ids = (item: BoardItem, names: readonly string[]) => names.flatMap(name => item.table!.columns.find(column => lower(column.name) === lower(name))?.id ?? []);
	const joined: Relation = { from: ids(from, relation.fromColumns), to: ids(to, relation.toColumns), ...(relation.many ? { many: true } : {}), ...(relation.onDelete ? { onDelete: relation.onDelete } : {}), ...(relation.onUpdate ? { onUpdate: relation.onUpdate } : {}) };
	return { id, source: elementEndpoint(from.id, 'output'), target: elementEndpoint(to.id, 'input'), ...relationLook, ...relationHeads(from.table, joined), ...relation.heads, relation: joined, ...(relation.label ? { label: relation.label.slice(0, 200) } : {}) };
}

/** Draws a schema with its middle at `centre`. */
export function drawSchema(schema: Schema, centre: Position, makeId: () => string): Drawing | undefined {
	if (!schema.tables.length) { return undefined; }
	const items = schema.tables.map(table => tableItem(table.name, withIds(table, makeId), makeId(), { x: 0, y: 0 })); const byName = new Map(schema.tables.map((table, at) => [lower(table.name), items[at]]));
	const connections = schema.relations.flatMap(relation => { const from = byName.get(lower(relation.from)); const to = byName.get(lower(relation.to)); return from && to ? [lineOf(relation, from, to, makeId())] : []; });
	const groups = schema.groups.map(group => ({ name: group.name, ids: group.tables.flatMap(name => byName.get(lower(name))?.id ?? []) })).filter(group => group.ids.length); const places = arrange(items, connections, groups.map(group => group.ids));
	const placed = items.map(item => ({ ...item, positions: { visual: places.get(item.id)!, technical: places.get(item.id)! } })); const taken = new Set<string>();
	const frames = groups.map((group): BoardItem => {
		const inside = placed.filter(item => group.ids.includes(item.id) && !taken.has(item.id)); inside.forEach(item => taken.add(item.id)); const x = Math.min(...inside.map(item => item.positions.visual.x)) - 32; const y = Math.min(...inside.map(item => item.positions.visual.y)) - 56;
		return { id: makeId(), kind: 'frame', text: group.name, width: Math.max(...inside.map(item => item.positions.visual.x + item.width)) + 32 - x, height: Math.max(...inside.map(item => item.positions.visual.y + item.height)) + 32 - y, positions: { visual: { x, y }, technical: { x, y } }, members: inside.map(item => item.id) };
	}).filter(frame => frame.members.length);
	const all = [...frames, ...placed]; const left = Math.min(...all.map(item => item.positions.visual.x)); const right = Math.max(...all.map(item => item.positions.visual.x + item.width)); const top = Math.min(...all.map(item => item.positions.visual.y)); const bottom = Math.max(...all.map(item => item.positions.visual.y + item.height));
	const dx = Math.round(centre.x - (left + right) / 2); const dy = Math.round(centre.y - (top + bottom) / 2); const moved = all.map(item => { const at = { x: item.positions.visual.x + dx, y: item.positions.visual.y + dy }; return { ...item, positions: { visual: at, technical: at } }; });
	const settled = settleTables(nothing, { ...nothing, items: moved, connections }); return { items: settled.items, connections: settled.connections };
}
const nothing = { name: '', resources: [], items: [], connections: [] } as unknown as Architecture;

/** Room for lines between columns of tables, and between tables. */
const space = { across: 130, down: 48, tall: 1500 } as const;

/** Places tables in columns: what others point at stands left of what points at it. Loose tables go below, and each group has its own part. */
function arrange(items: readonly BoardItem[], connections: readonly DesignConnection[], groups: readonly (readonly string[])[] = []): Map<string, Position> {
	const out = new Map<string, Position>(); const grouped = new Set(groups.flat()); const parts = [...groups.map(ids => items.filter(item => ids.includes(item.id) && !out.has(item.id))), items.filter(item => !grouped.has(item.id))].filter(part => part.length); const pull = (part: readonly BoardItem[]) => connections.reduce((sum, line) => sum + Number(part.some(item => item.id === endpointElementId(line.target))) - Number(part.some(item => item.id === endpointElementId(line.source))), 0); parts.sort((a, b) => pull(b) - pull(a)); let left = 0; const seen = new Set<string>();
	for (const part of parts) {
		const own = part.filter(item => !seen.has(item.id)); own.forEach(item => seen.add(item.id)); if (!own.length) { continue; } const ids = new Set(own.map(item => item.id)); const byId = new Map(own.map(item => [item.id, item]));
		const edges = connections.flatMap(line => { const from = endpointElementId(line.source)!; const to = endpointElementId(line.target)!; return from !== to && ids.has(from) && ids.has(to) ? [{ from: to, to: from, arrow: true }] : []; }); const joined = new Set(edges.flatMap(edge => [edge.from, edge.to]));
		const nodes = new Map(own.filter(item => joined.has(item.id)).map(item => [item.id, { id: item.id, text: '', shape: 'rectangle' as const }])); let x = left; let floor = 0;
		// A long column is split, so that a schema with one busy table does not become a tower.
		const columns = nodes.size ? layered({ nodes, edges, groups: [] }).flatMap(layer => { const split: string[][] = [[]]; let height = 0; for (const id of layer) { const more = byId.get(id)!.height + space.down; if (height && height + more > space.tall) { split.push([]); height = 0; } split.at(-1)!.push(id); height += more; } return split; }) : [];
		const heights = columns.map(column => column.reduce((sum, id) => sum + byId.get(id)!.height + space.down, -space.down)); const most = Math.max(0, ...heights);
		columns.forEach((column, at) => { let y = Math.round((most - heights[at]) / 2); for (const id of column) { out.set(id, { x, y }); y += byId.get(id)!.height + space.down; } floor = Math.max(floor, y); x += Math.max(...column.map(id => byId.get(id)!.width)) + space.across; });
		const loose = own.filter(item => !joined.has(item.id)); const wide = Math.max(x - left - space.across, Math.ceil(Math.sqrt(loose.length)) * 300); let row = left; let y = columns.length ? floor + space.down : 0; let tall = 0; let right = x - space.across;
		for (const item of loose) { if (row > left && row + item.width > left + wide) { row = left; y += tall + space.down; tall = 0; } out.set(item.id, { x: row, y }); row += item.width + space.down; tall = Math.max(tall, item.height); right = Math.max(right, row - space.down); }
		left = right + space.across + (groups.length ? 60 : 0);
	}
	return out;
}

/** New places for tables that are on the canvas, around the middle they have now. Locked ones stay. */
export function tidyTables(architecture: Architecture, ids: readonly string[]): Record<string, Position> {
	const items = architecture.items.filter(item => item.table && !item.canvasLocked && ids.includes(item.id)); if (items.length < 2) { return {}; } const places = arrange(items, architecture.connections);
	const middle = (at: (item: BoardItem) => Position) => ({ x: (Math.min(...items.map(item => at(item).x)) + Math.max(...items.map(item => at(item).x + item.width))) / 2, y: Math.min(...items.map(item => at(item).y)) }); const was = middle(item => item.positions.visual); const is = middle(item => places.get(item.id)!);
	const next = Object.fromEntries(items.map(item => { const at = places.get(item.id)!; return [item.id, { x: Math.round(at.x + was.x - is.x), y: Math.round(at.y + was.y - is.y) }]; })); return items.every(item => next[item.id].x === item.positions.visual.x && next[item.id].y === item.positions.visual.y) ? {} : next;
}

/** See the `schema` command. Tables are matched by name; one that only changed its name is matched by its columns. */
export function mergeSchema(architecture: Architecture, schema: Schema, { only, seed, at, loose }: { only: readonly string[]; seed: string; at: Position; loose?: boolean }): Architecture {
	let count = 0; const makeId = () => `${seed}-${++count}`; const old = architecture.items.filter(item => item.table && only.includes(item.id)); const names = schemaOf(architecture, only).tables.map(table => lower(table.name)); const free = new Map(old.map((item, index) => [names[index], item])); const found = new Map<SchemaTable, BoardItem>();
	for (const table of schema.tables) { const item = free.get(lower(table.name)); if (item) { found.set(table, item); free.delete(lower(table.name)); } }
	for (const table of schema.tables) { if (found.has(table) || !table.columns.length) { continue; } const like = [...free].find(([, item]) => { const own = new Set(item.table!.columns.map(column => lower(column.name))); const same = table.columns.filter(column => own.has(lower(column.name))).length; return own.size > 1 && same >= Math.max(own.size, table.columns.length) * 0.7; }); if (like) { found.set(table, like[1]); free.delete(like[0]); } }
	// One left on each side: it was renamed.
	const left = schema.tables.filter(table => !found.has(table)); if (left.length === 1 && free.size === 1) { const [[name, item]] = free; found.set(left[0], item); free.delete(name); }
	const fresh = schema.tables.filter(table => !found.has(table)); const byName = new Map<string, BoardItem>(); const changed = new Map<string, BoardItem>();
	for (const [table, item] of found) { if (item.canvasLocked) { byName.set(lower(table.name), item); continue; } const next = withIds(table, makeId, item.table, loose); const width = item.width <= tableWidth(item.text, item.table!) + 1 ? tableWidth(table.name, next) : Math.max(item.width, tableWidth(table.name, next)); const kept = { ...item, text: table.name, table: next, width }; byName.set(lower(table.name), kept); changed.set(item.id, kept); }
	const added = drawSchema({ tables: fresh, relations: schema.relations.filter(relation => fresh.some(table => table.name === relation.from) && fresh.some(table => table.name === relation.to)), groups: schema.groups.map(group => ({ ...group, tables: group.tables.filter(name => fresh.some(table => table.name === name)) })).filter(group => group.tables.length && !architecture.items.some(item => item.kind === 'frame' && lower(item.text) === lower(group.name))) }, { x: 0, y: 0 }, makeId);
	if (added) {
		const kept = [...found.values()]; const x = Math.min(...added.items.map(item => item.positions.visual.x)); const y = Math.min(...added.items.map(item => item.positions.visual.y)); const right = Math.max(...added.items.map(item => item.positions.visual.x + item.width)); const bottom = Math.max(...added.items.map(item => item.positions.visual.y + item.height));
		// New tables stand right of the ones that stay, or in the middle of the view.
		const to = kept.length ? { x: Math.max(...kept.map(item => item.positions.visual.x + item.width)) + space.across, y: Math.min(...kept.map(item => item.positions.visual.y)) } : { x: at.x - (right - x) / 2, y: at.y - (bottom - y) / 2 };
		added.items.forEach(item => { const place = { x: Math.round(item.positions.visual.x - x + to.x), y: Math.round(item.positions.visual.y - y + to.y) }; const next = { ...item, positions: { visual: place, technical: place } }; if (next.table) { byName.set(lower(next.text), next); } changed.set(next.id, next); });
	}
	const gone = new Set([...free.values()].filter(item => !item.canvasLocked).map(item => item.id)); const mine = new Set([...byName.values()].map(item => item.id)); const inside = (line: DesignConnection) => { const ids = [endpointElementId(line.source), endpointElementId(line.target)]; return ids.some(id => gone.has(id!)) || !!line.relation && ids.every(id => mine.has(id!)); };
	const before = architecture.connections.filter(line => !line.relation || inside(line)); const wanted = schema.relations.flatMap(relation => {
		const from = byName.get(lower(relation.from)); const to = byName.get(lower(relation.to)); if (!from?.table || !to?.table) { return []; } const line = lineOf(relation, from, to, makeId());
		// A relation that was there keeps its look, its bends and its label.
		const known = before.find(entry => entry.relation && endpointElementId(entry.source) === from.id && endpointElementId(entry.target) === to.id && entry.relation.from.join() === line.relation!.from.join() && entry.relation.to.join() === line.relation!.to.join() && (line.relation!.from.length || (entry.label ?? '') === (line.label ?? '')));
		return [known ? { ...known, relation: line.relation!, ...(known.label ? {} : line.label ? { label: line.label } : {}), ...(!!known.relation!.many !== !!line.relation!.many ? { startHead: line.startHead, endHead: line.endHead } : relation.heads ?? {}) } : line];
	});
	const usual = new Map(architecture.items.map(item => [item.id, item.table]));
	const lines = wanted.map(line => { const id = endpointElementId(line.source)!; const past = usual.get(id); const heads = past && line.relation && relationHeads(past, line.relation); const now = line.relation && relationHeads(changed.get(id)?.table ?? past, line.relation); return heads && now && line.startHead === heads.startHead && line.endHead === heads.endHead ? { ...line, ...now } : line; });
	// Kept lines stay in their order.
	const next = new Map(lines.map(line => [line.id, line])); const kept = architecture.connections.flatMap(line => { if (!inside(line)) { return [line]; } const now = next.get(line.id); next.delete(line.id); return now ? [now] : []; });
	const items = [...architecture.items.flatMap(item => gone.has(item.id) ? [] : [changed.get(item.id) ?? (item.members.some(id => gone.has(id)) ? { ...item, members: item.members.filter(id => !gone.has(id)) } : item)]), ...[...changed.values()].filter(item => !usual.has(item.id))];
	const layerOrder = architecture.layerOrder && [...architecture.layerOrder.filter(id => !gone.has(id)), ...[...changed.keys()].filter(id => !usual.has(id))];
	const result = { ...architecture, items, connections: [...kept, ...next.values()], ...(layerOrder ? { layerOrder } : {}) };
	return JSON.stringify([result.items, result.connections]) === JSON.stringify([architecture.items, architecture.connections]) ? architecture : result;
}

export interface SchemaDrawn { readonly drawing: Drawing; readonly tables: number; readonly relations: number; readonly notes: readonly string[] }
/** Draws DBML, SQL or a Mermaid entity relationship diagram; nothing when the text holds no tables. */
export function drawSchemaText(text: string, centre: Position, makeId: () => string): SchemaDrawn | undefined {
	const reading = readSchema(text); const drawing = reading && drawSchema(reading.schema, centre, makeId);
	return drawing && { drawing, tables: reading.schema.tables.length, relations: reading.schema.relations.length, notes: reading.notes };
}
/** "3 tables and 2 relations". */
export const schemaSize = (tables: number, relations: number) => `${tables} ${tables === 1 ? 'table' : 'tables'}${relations ? ` and ${relations} ${relations === 1 ? 'relation' : 'relations'}` : ''}`;

/** A table and column by name, as "customers.id" or only "customers". Tables may have a dot in their own name. */
export function tableIn(architecture: Architecture, name: string): RelationEnd | undefined {
	const wanted = lower(name.replace(/["'`“”[\]]/g, '')); const tables = architecture.items.filter(item => item.table && !item.table.values); const whole = tables.find(item => lower(item.text) === wanted); if (whole) { return { table: whole.id }; }
	for (const item of tables) { const column = wanted.startsWith(lower(item.text) + '.') && item.table!.columns.find(entry => lower(entry.name) === wanted.slice(lower(item.text).length + 1)); if (column) { return { table: item.id, column: column.id }; } }
	return undefined;
}

/** The tables for a model, as DBML: the ones it is asked about whole, and of the others only the names once it gets long. */
export function tablesText(architecture: Architecture, ids: readonly string[], most: number): string {
	const all = architecture.items.filter(item => item.table); if (!all.length) { return ''; } const whole = toDbml(schemaOf(architecture)).trim(); if (whole.length <= most) { return whole; }
	const near = new Set(ids); for (const line of architecture.connections) { const [from, to] = [endpointElementId(line.source)!, endpointElementId(line.target)!]; if (line.relation && (ids.includes(from) || ids.includes(to))) { near.add(from); near.add(to); } }
	const some = ids.length ? toDbml(schemaOf(architecture, [...near])).trim().slice(0, most) : ''; const rest = all.filter(item => !some || !near.has(item.id)).map(item => item.text.trim()).join(', ').slice(0, 4000); return [some, rest && '// Other tables, by name only: ' + rest].filter(Boolean).join('\n');
}

/** "customer_id > customers.id, on delete cascade": the key first, then what it points at. */
export function relationText(architecture: Architecture, line: DesignConnection): string {
	const [from, to] = [line.source, line.target].map(end => architecture.items.find(item => item.id === endpointElementId(end))); const names = (item: BoardItem | undefined, ids: readonly string[]) => ids.map(id => item?.table?.columns.find(column => column.id === id)?.name ?? '?').join(', '); const { relation } = line; if (!relation) { return ''; }
	return `${relation.many ? 'many to many ' : ''}${names(from, relation.from)} > ${to?.text ?? ''}.${names(to, relation.to)}${relation.onDelete ? ', on delete ' + relation.onDelete : ''}`;
}
