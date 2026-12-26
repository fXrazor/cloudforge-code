/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Database schemas as text: reads DBML (dbdiagram.io), SQL and Mermaid entity diagrams, and writes them again.
// Everything meets in `Schema`, which names tables and columns and knows nothing of the canvas.

import type { ArrowHeadId } from './arrowHeads.ts';
import { deleteRules, tableLimits, type DeleteRule } from './schema.ts';

export interface SchemaColumn { name: string; type: string; pk?: true; required?: true; unique?: true; auto?: true; default?: string; note?: string }
export interface SchemaTable { name: string; columns: SchemaColumn[]; /** A list of allowed values. */ values?: true; note?: string; colour?: string; indexes?: { columns: string[]; unique?: true; name?: string }[] }
/** `from` holds the foreign key. Without columns, only the tables are related. */
export interface SchemaRelation { from: string; fromColumns: string[]; to: string; toColumns: string[]; many?: true; one?: true; label?: string; onDelete?: DeleteRule; onUpdate?: DeleteRule; heads?: { startHead: ArrowHeadId; endHead: ArrowHeadId } }
export interface Schema { tables: SchemaTable[]; relations: SchemaRelation[]; groups: { name: string; tables: string[] }[] }
export interface SchemaReading { readonly schema: Schema; /** What could not be used, in plain words. */ readonly notes: readonly string[] }

export const schemaLanguages = [{ id: 'dbml', label: 'DBML' }, { id: 'postgres', label: 'PostgreSQL' }, { id: 'mysql', label: 'MySQL' }, { id: 'sqlserver', label: 'SQL Server' }, { id: 'sqlite', label: 'SQLite' }, { id: 'mermaid', label: 'Mermaid' }] as const;
/** What someone starts from. */
export const sampleTables = 'Table customers {\n  id integer [pk, increment]\n  email varchar(255) [not null, unique]\n}\n\nTable orders {\n  id integer [pk, increment]\n  customer_id integer [not null, ref: > customers.id]\n  placed_at timestamp\n}';
export type SchemaLanguage = typeof schemaLanguages[number]['id'];
type Dialect = Exclude<SchemaLanguage, 'dbml' | 'mermaid'>;

/** No text that is read is longer: a dump with its data can be hundreds of megabytes. */
export const schemaTextLimit = 3_000_000;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** The schemas a database puts tables in by itself say nothing. */
const tableName = (parts: readonly string[]) => (parts.length > 1 && /^(?:public|dbo|main)$/i.test(parts.at(-2)!) ? parts.slice(-1) : parts.slice(-2)).join('.');

/** What a text is, when it holds a database schema. */
export function schemaKind(text: string): 'dbml' | 'sql' | 'mermaid' | undefined {
	const head = text.slice(0, schemaTextLimit);
	if (/^\s*(?:```mermaid\s*)?(?:---\r?\n[\s\S]*?\r?\n---\s*)?(?:%%[^\n]*\n\s*)*erDiagram\b/.test(head)) { return 'mermaid'; }
	if (/^[ \t]*(?:table|tablepartial|enum)\s+(?:"[^"\n]+"|[\w.]+)[^\n{(]*\{/im.test(head) && !/^[ \t]*(?:resource|variable|module|provider|terraform)\b[^\n]*\{/m.test(head)) { return 'dbml'; }
	return /\bcreate\s+(?:or\s+replace\s+)?(?:(?:global|local|temp|temporary|unlogged)\s+)*table\s+(?:if\s+not\s+exists\s+)?[^\s(]+[^;(]*\(/i.test(head) ? 'sql' : undefined;
}

/** Reads any of the three. Nothing when no table is in it. */
export function readSchema(text: string): SchemaReading | undefined {
	const source = text.replace(/^\uFEFF/, '').slice(0, schemaTextLimit); const kind = schemaKind(source); if (!kind) { return undefined; }
	const reader = new Reader(); if (kind === 'mermaid') { readMermaid(source, reader); } else if (kind === 'dbml') { readDbml(source.replace(/^\s*```\w*\s*|\s*```\s*$/g, ''), reader); } else { readSql(source.replace(/^\s*```\w*\s*|\s*```\s*$/g, ''), reader); }
	const reading = reader.finish(); return reading.schema.tables.length ? reading : undefined;
}

/** Collects tables and relations by name, and puts them together once everything is read. */
class Reader {
	tables = new Map<string, SchemaTable>(); relations: SchemaRelation[] = []; groups: Schema['groups'] = []; notes: string[] = [];
	private readonly other = new Map<string, string>();
	table(name: string): SchemaTable {
		const known = this.find(name); if (known) { return known; }
		const table: SchemaTable = { name: name.slice(0, tableLimits.name), columns: [] }; this.tables.set(name.toLowerCase(), table); return table;
	}
	/** A second name for a table, as DBML and Mermaid allow. */
	call(alias: string, name: string) { this.other.set(alias.toLowerCase(), name.toLowerCase()); }
	find(name: string): SchemaTable | undefined {
		const key = name.toLowerCase(); const exact = this.tables.get(key) ?? this.tables.get(this.other.get(key) ?? ''); if (exact) { return exact; }
		const last = key.split('.').at(-1)!; const near = [...this.tables].filter(([known]) => known.split('.').at(-1) === last); return near.length === 1 && (!key.includes('.') || !near[0][0].includes('.')) ? near[0][1] : undefined;
	}
	finish(): SchemaReading {
		const tables = [...this.tables.values()]; if (tables.length > tableLimits.tables) { this.notes.push(`Only the first ${tableLimits.tables} of ${tables.length} tables are used.`); tables.length = tableLimits.tables; }
		const relations: SchemaRelation[] = []; const seen = new Set<string>();
		for (const relation of this.relations) {
			const from = this.find(relation.from); const to = this.find(relation.to); const missing = !from ? relation.from : !to ? relation.to : undefined;
			if (!from || !to || !tables.includes(from) || !tables.includes(to)) { if (missing) { this.notes.push(`A relation names the table ${missing}, which is not in the text.`); } continue; }
			const column = (table: SchemaTable, name: string) => table.columns.find(entry => same(entry.name, name))?.name;
			const wanted = relation.toColumns.length || !relation.fromColumns.length ? relation.toColumns : to.columns.filter(entry => entry.pk).map(entry => entry.name);
			const fromColumns = relation.fromColumns.map(name => column(from, name)); const toColumns = wanted.map(name => column(to, name)); const lost = relation.fromColumns.find((_, at) => !fromColumns[at]) ?? wanted.find((_, at) => !toColumns[at]);
			if (lost !== undefined || fromColumns.length !== toColumns.length) { this.notes.push(lost === undefined ? `The key from ${from.name} to ${to.name} does not name as many columns on both sides.` : `The relation from ${from.name} to ${to.name} names the column ${lost}, which is not there.`); }
			const whole = lost === undefined && fromColumns.length === toColumns.length; const next: SchemaRelation = { ...relation, from: from.name, to: to.name, fromColumns: whole ? fromColumns as string[] : [], toColumns: whole ? toColumns as string[] : [] };
			const key = JSON.stringify([next.from, next.to, next.fromColumns, next.toColumns, next.fromColumns.length ? '' : next.label ?? '']); if (seen.has(key)) { continue; } seen.add(key); relations.push(next);
			if (next.one && next.fromColumns.length === 1) { const only = from.columns.find(entry => entry.name === next.fromColumns[0])!; if (!only.pk || from.columns.filter(entry => entry.pk).length > 1) { only.unique = true; } } delete next.one;
		}
		for (const table of tables) { for (const index of table.indexes ?? []) { index.columns = index.columns.flatMap(name => table.columns.find(entry => same(entry.name, name))?.name ?? []); } const kept = table.indexes?.filter(index => index.columns.length); if (kept?.length) { table.indexes = kept; } else { delete table.indexes; } }
		const groups = this.groups.map(group => ({ name: group.name, tables: group.tables.flatMap(name => this.find(name)?.name ?? []) })).filter(group => group.tables.length);
		return { schema: { tables, relations, groups }, notes: [...new Set(this.notes)] };
	}
}

const ruleIn = (text: string): DeleteRule | undefined => deleteRules.find(rule => rule === text.toLowerCase().replace(/\s+/g, ' ').trim());
function addColumn(table: SchemaTable, column: SchemaColumn) { const at = table.columns.findIndex(entry => same(entry.name, column.name)); if (at < 0) { table.columns.push(column); } else { table.columns[at] = { ...table.columns[at], ...column }; } }

// ---- Words

interface Token { readonly kind: 'word' | 'text' | 'code' | 'colour' | 'sign'; readonly text: string; readonly quoted?: true; /** First of its line. */ readonly first: boolean; /** Directly after the one before it. */ readonly joined: boolean }
const sqlWords = /(\s+)|(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#(?=[ \t!-])[^\n]*)|[EeNn]?'((?:[^'\\]|\\[\s\S]|'')*)(?:'|$)|(\$[A-Za-z_]*\$)[\s\S]*?(?:\4|$)|"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[(?!\d*\])([^\]\n]+)\]|([\p{L}_@#$][\p{L}\p{N}_@#$]*|\d[\d.]*)|([\s\S])/uy;
const dbmlWords = /(\s+)|(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?:'''([\s\S]*?)(?:'''|$)|'((?:[^'\\\n]|\\[\s\S])*)')|"((?:[^"\\\n]|\\.)*)"|`([^`]*)`|(#[0-9a-fA-F]{3,8}\b)|([\p{L}\p{N}_]+)|([\s\S])/uy;

function words(source: string, dbml: boolean): Token[] {
	const out: Token[] = []; const pattern = dbml ? dbmlWords : sqlWords; pattern.lastIndex = 0; let first = true; let joined = false;
	for (let found = pattern.exec(source); found && found[0]; found = pattern.exec(source)) {
		if (found[1] !== undefined || found[2] !== undefined) { first ||= found[0].includes('\n') || !out.length; joined = false; continue; }
		const [kind, text, quoted]: [Token['kind'], string, true?] = dbml
			? found[3] !== undefined ? ['text', found[3].replace(/\s+/g, ' ').trim()] : found[4] !== undefined ? ['text', found[4].replace(/\\(.)/g, '$1')] : found[5] !== undefined ? ['word', found[5].replace(/\\(.)/g, '$1'), true] : found[6] !== undefined ? ['code', found[6]] : found[7] !== undefined ? ['colour', found[7]] : found[8] !== undefined ? ['word', found[8]] : ['sign', found[9]]
			: found[3] !== undefined ? ['text', found[3].replace(/''/g, `'`).replace(/\\(['"\\])/g, '$1')] : found[4] !== undefined ? ['code', found[0]] : found[5] !== undefined ? ['word', found[5].replace(/""/g, '"'), true] : found[6] !== undefined ? ['word', found[6].replace(/``/g, '`'), true] : found[7] !== undefined ? ['word', found[7], true] : found[8] !== undefined ? ['word', found[8]] : ['sign', found[9]];
		out.push({ kind, text, ...(quoted ? { quoted } : {}), first, joined }); first = false; joined = true;
	}
	return out;
}

/** Walks over tokens. Words are compared without regard to case, and quoted words are never keywords. */
class Walk {
	at = 0; private readonly list: readonly Token[];
	constructor(list: readonly Token[]) { this.list = list; }
	get now(): Token | undefined { return this.list[this.at]; }
	get done() { return this.at >= this.list.length; }
	is(...text: string[]) { return text.every((word, index) => { const token = this.list[this.at + index]; return !!token && !token.quoted && (token.kind === 'word' || token.kind === 'sign') && token.text.toUpperCase() === word; }); }
	take(...text: string[]) { if (!this.is(...text)) { return false; } this.at += text.length; return true; }
	any(...options: string[]) { return options.some(word => this.is(word)); }
	next(): Token | undefined { return this.list[this.at++]; }
	/** What stands between brackets, when an opening one is next. */
	inside(open = '(', close = ')'): Token[] | undefined {
		if (!this.is(open)) { return undefined; } let depth = 0; const start = this.at + 1;
		while (!this.done) { const token = this.next()!; if (token.kind !== 'sign') { continue; } if (token.text === open) { depth++; } else if (token.text === close && --depth === 0) { return this.list.slice(start, this.at - 1); } }
		return this.list.slice(start);
	}
	name(): string[] {
		const parts: string[] = []; do { const token = this.now; if (token?.kind !== 'word') { break; } parts.push(token.text); this.at++; } while (this.take('.')); return parts;
	}
}
function commas(list: readonly Token[]): Token[][] {
	const out: Token[][] = [[]]; let depth = 0;
	for (const token of list) { if (token.kind === 'sign') { if ('([{'.includes(token.text)) { depth++; } else if (')]}'.includes(token.text)) { depth--; } else if (token.text === ',' && !depth) { out.push([]); continue; } } out.at(-1)!.push(token); }
	return out.filter(part => part.length);
}
/** Tokens as they were written, near enough. */
const written = (list: readonly Token[]) => list.map((token, index) => (index && !token.joined ? ' ' : '') + (token.kind === 'text' ? `'${token.text.replace(/'/g, `''`)}'` : token.text)).join('').trim();
/** Names between brackets, without lengths and sort orders. */
const nameList = (list: readonly Token[] | undefined) => commas(list ?? []).flatMap(part => part[0].kind === 'word' && part[1]?.text !== '(' || part[1]?.text === '(' && /^\d/.test(part[2]?.text ?? '') ? [part[0].text] : []);

// ---- SQL

function readSql(source: string, reader: Reader) {
	const all = words(source, false); let depth = 0; const starts: number[] = [];
	const word = (at: number, ...options: string[]) => all[at]?.kind === 'word' && !all[at].quoted && options.includes(all[at].text.toUpperCase());
	all.forEach((token, at) => {
		if (token.kind === 'sign') { depth += token.text === '(' ? 1 : token.text === ')' && depth ? -1 : 0; if (token.text === ';') { depth = 0; starts.push(at + 1); } return; } if (depth) { return; }
		// SQL Server scripts leave the semicolon out.
		if (word(at, 'CREATE') && word(at + 1, 'TABLE', 'TYPE', 'UNIQUE', 'INDEX', 'TEMP', 'TEMPORARY', 'UNLOGGED', 'GLOBAL', 'CLUSTERED', 'NONCLUSTERED', 'OR') || word(at, 'ALTER') && word(at + 1, 'TABLE') || word(at, 'COMMENT') && word(at + 1, 'ON') || word(at, 'GO') && token.first) { starts.push(at); }
	});
	[0, ...starts].forEach((start, index) => { const end = starts[index] ?? all.length; if (end > start) { statement(new Walk(all.slice(start, end)), reader); } });
	// Types that are lists of values belong to the columns that use them; a list nobody uses stays too.
}

function statement(walk: Walk, reader: Reader) {
	if (walk.take('COMMENT', 'ON')) {
		const column = walk.take('COLUMN'); if (!column && !walk.take('TABLE')) { return; } const name = walk.name(); if (!walk.take('IS') || walk.now?.kind !== 'text') { return; }
		const table = reader.find(tableName(column ? name.slice(0, -1) : name)); const holder = column ? table?.columns.find(entry => same(entry.name, name.at(-1)!)) : table; if (holder) { holder.note = walk.now.text; } return;
	}
	if (walk.take('ALTER', 'TABLE')) {
		walk.take('IF', 'EXISTS'); walk.take('ONLY'); const table = reader.find(tableName(walk.name())); if (!table) { return; } const rest: Token[] = []; while (!walk.done && !walk.is(';')) { rest.push(walk.next()!); }
		for (const part of commas(rest)) {
			const step = new Walk(part); if (step.take('WITH')) { step.next(); }
			if (step.take('ADD')) { step.take('COLUMN'); step.take('IF', 'NOT', 'EXISTS'); for (const entry of step.is('(') ? commas(step.inside()!) : [part.slice(step.at)]) { tableEntry(entry, table, reader); } }
			else if (step.take('ALTER')) { step.take('COLUMN'); const [name] = step.name(); const column = table.columns.find(entry => same(entry.name, name ?? '')); if (!column) { continue; } if (step.take('SET', 'DEFAULT')) { setDefault(column, part.slice(step.at)); } else if (step.take('SET', 'NOT', 'NULL')) { column.required = true; } else if (step.take('ADD', 'GENERATED')) { column.auto = true; } }
			// MySQL dumps set the keys and AUTO_INCREMENT afterwards.
			else if (step.take('MODIFY')) { step.take('COLUMN'); tableEntry(part.slice(step.at), table, reader); }
		}
		return;
	}
	if (!walk.take('CREATE')) { return; } walk.take('OR', 'REPLACE');
	if (walk.take('TYPE')) { const name = tableName(walk.name()); if (!walk.take('AS', 'ENUM')) { return; } const table = reader.table(name); table.values = true; for (const token of walk.inside() ?? []) { if (token.kind === 'text') { addColumn(table, { name: token.text, type: '' }); } } return; }
	while (walk.any('GLOBAL', 'LOCAL', 'TEMP', 'TEMPORARY', 'UNLOGGED')) { walk.next(); }
	if (walk.take('TABLE')) {
		walk.take('IF', 'NOT', 'EXISTS'); const name = walk.name(); if (!name.length) { return; } const items = walk.inside(); if (!items) { return; } const table = reader.table(tableName(name));
		for (const part of commas(items)) { tableEntry(part, table, reader); }
		while (!walk.done) { if (walk.take('COMMENT')) { walk.take('='); if (walk.now?.kind === 'text') { table.note = walk.now.text; } } walk.next(); }
		return;
	}
	const unique = walk.take('UNIQUE'); while (walk.any('CLUSTERED', 'NONCLUSTERED')) { walk.next(); }
	if (walk.take('INDEX')) { walk.take('CONCURRENTLY'); walk.take('IF', 'NOT', 'EXISTS'); const name = walk.is('ON') ? '' : walk.name().at(-1); if (!walk.take('ON')) { return; } walk.take('ONLY'); const table = reader.find(tableName(walk.name())); if (walk.take('USING')) { walk.next(); } const columns = nameList(walk.inside()); if (table && columns.length) { addIndex(table, columns, unique, name); } }
}

function addIndex(table: SchemaTable, columns: string[], unique: boolean, name?: string) {
	const only = unique && columns.length === 1 ? table.columns.find(entry => same(entry.name, columns[0])) : undefined; if (only) { only.unique = true; return; }
	(table.indexes ??= []).push({ columns, ...(unique ? { unique: true } : {}), ...(name ? { name } : {}) });
}
/** A PostgreSQL dump writes the long names of types, and says of every default what it is. */
const shortType = (type: string) => type.replace(/\s*,\s*/g, ',').replace(/^(?:pg_catalog|public)\./, '').replace(/^character varying\b/i, 'varchar').replace(/^character\b(?!\s+(?:varying|large))/i, 'char').replace(/^timestamp(\(\d\))? with time zone$/i, 'timestamptz$1').replace(/^(time(?:stamp)?(?:\(\d\))?) without time zone$/i, '$1');
function setDefault(column: SchemaColumn, list: readonly Token[]) { const value = written(list).replace(/^('(?:[^']|'')*'|[\w.]+(?:\(\))?)::[\w. "]+(?:\(\d+\))?(?:\[\])?$/, '$1'); if (/^nextval\b/i.test(value)) { column.auto = true; } else if (value && !/^null$/i.test(value)) { column.default = unwrapped(value); } }
/** SQL Server writes `((0))` for 0. */
function unwrapped(value: string): string {
	let depth = 0; const whole = value[0] === '(' && [...value].findIndex(char => { depth += char === '(' ? 1 : char === ')' ? -1 : 0; return !depth; }) === value.length - 1;
	return whole && value.length > 2 ? unwrapped(value.slice(1, -1).trim()) : value;
}
function references(walk: Walk, relation: Pick<SchemaRelation, 'from' | 'fromColumns'>, reader: Reader) {
	const to = tableName(walk.name()); const toColumns = nameList(walk.inside()); const next: SchemaRelation = { ...relation, to, toColumns };
	while (walk.take('MATCH') && walk.next() || walk.is('ON')) { if (!walk.take('ON')) { continue; } const when = walk.next()?.text.toUpperCase(); let rule = walk.next()?.text ?? ''; if (/^(?:set|no)$/i.test(rule)) { rule += ' ' + (walk.next()?.text ?? ''); } const read = ruleIn(rule); if (read) { next[when === 'UPDATE' ? 'onUpdate' : 'onDelete'] = read; } }
	if (to) { reader.relations.push(next); }
}
const columnWords = ['NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'REFERENCES', 'CHECK', 'CONSTRAINT', 'AUTO_INCREMENT', 'AUTOINCREMENT', 'IDENTITY', 'GENERATED', 'COMMENT', 'COLLATE', 'ON', 'AS', 'KEY', 'CHARSET', 'VISIBLE', 'INVISIBLE', 'ENCODE', 'SPARSE', 'ROWGUIDCOL', 'VIRTUAL', 'STORED', 'PERSISTED', 'FIRST', 'AFTER', 'DEFERRABLE', 'INITIALLY'];

/** One line of CREATE TABLE: a column, or a key of the whole table. */
function tableEntry(list: readonly Token[], table: SchemaTable, reader: Reader) {
	const walk = new Walk(list); let named = ''; if (walk.take('CONSTRAINT')) { named = walk.any('PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK') ? '' : walk.name().at(-1) ?? ''; }
	const kind = () => { while (walk.any('CLUSTERED', 'NONCLUSTERED')) { walk.next(); } };
	if (walk.take('PRIMARY', 'KEY')) { kind(); for (const name of nameList(walk.inside())) { const column = table.columns.find(entry => same(entry.name, name)); if (column) { column.pk = true; delete column.required; } } return; }
	if (walk.take('FOREIGN', 'KEY')) { if (!walk.is('(')) { walk.name(); } const fromColumns = nameList(walk.inside()); if (walk.take('REFERENCES')) { references(walk, { from: table.name, fromColumns }, reader); } return; }
	const next = list[walk.at + 1]?.text.toUpperCase();
	if (walk.is('UNIQUE') && (named || next === '(' || /^(?:KEY|INDEX|CLUSTERED|NONCLUSTERED)$/.test(next ?? '') || list[walk.at + 2]?.text === '(')) { walk.next(); if (walk.any('KEY', 'INDEX')) { walk.next(); } kind(); const name = walk.is('(') ? named : walk.name().at(-1); const columns = nameList(walk.inside()); if (columns.length) { addIndex(table, columns, true, name); } return; }
	if (walk.any('FULLTEXT', 'SPATIAL') && /^(?:KEY|INDEX)$/.test(next ?? '')) { return; }
	if (walk.any('KEY', 'INDEX') && (next === '(' || list[walk.at + 2]?.text === '(')) { walk.next(); const name = walk.is('(') ? '' : walk.name().at(-1); const columns = nameList(walk.inside()); if (columns.length) { addIndex(table, columns, false, name); } return; }
	if (named || walk.any('CHECK', 'EXCLUDE', 'LIKE', 'PERIOD')) { return; }
	const [name] = walk.name(); if (!name) { return; }
	const type: Token[] = []; while (!walk.done && !walk.any(...columnWords) && !walk.is('CHARACTER', 'SET') && walk.now!.kind !== 'text') { const token = walk.now!; if (token.text === '(') { const inner = walk.inside()!; type.push(token, ...inner, { kind: 'sign', text: ')', first: false, joined: true }); } else { type.push(walk.next()!); } }
	const column: SchemaColumn = { name, type: shortType(written(type)) };
	if (/^(?:big|small)?serial\d?$/i.test(column.type)) { column.auto = true; }
	while (!walk.done) {
		if (walk.take('NOT', 'NULL')) { column.required = true; }
		else if (walk.take('PRIMARY')) { walk.take('KEY'); column.pk = true; }
		else if (walk.take('UNIQUE')) { walk.take('KEY'); column.unique = true; }
		else if (walk.any('AUTO_INCREMENT', 'AUTOINCREMENT')) { walk.next(); column.auto = true; }
		else if (walk.take('IDENTITY')) { walk.inside(); column.auto = true; }
		else if (walk.take('GENERATED')) { if (walk.take('BY', 'DEFAULT') || walk.take('ALWAYS')) { walk.take('AS'); if (walk.take('IDENTITY')) { column.auto = true; } walk.inside(); } }
		else if (walk.take('DEFAULT')) { const value: Token[] = []; do { const token = walk.now; if (!token) { break; } if (token.text === '(' && token.kind === 'sign') { value.push(token, ...walk.inside()!, { kind: 'sign', text: ')', first: false, joined: true }); } else { value.push(walk.next()!); } } while (!walk.done && !walk.any(...columnWords)); setDefault(column, value); }
		else if (walk.take('REFERENCES')) { references(walk, { from: table.name, fromColumns: [name] }, reader); }
		else if (walk.take('COMMENT')) { if (walk.now?.kind === 'text') { column.note = walk.next()!.text; } }
		else if (walk.take('ON', 'UPDATE')) { walk.next(); walk.inside(); }
		else if (!walk.inside()) { walk.next(); }
	}
	if (column.pk) { delete column.required; }
	addColumn(table, column);
}

// ---- DBML

function readDbml(source: string, reader: Reader) {
	const walk = new Walk(words(source, true)); const partials = new Map<string, SchemaTable>();
	const settings = (list: Token[] | undefined) => commas(list ?? []).map(part => { const colon = part.findIndex(token => token.text === ':' && token.kind === 'sign'); return { key: written(colon < 0 ? part : part.slice(0, colon)).toLowerCase(), value: colon < 0 ? [] : part.slice(colon + 1) }; });
	const rules = (list: ReturnType<typeof settings>) => { const read = (key: string) => ruleIn(written(list.find(entry => entry.key === key)?.value ?? [])); const [onDelete, onUpdate] = [read('delete'), read('update')]; return { ...(onDelete ? { onDelete } : {}), ...(onUpdate ? { onUpdate } : {}) }; };
	/** `table.column` or `table.(a, b)`. */
	const end = (list: readonly Token[]) => { const bracket = list.findIndex(token => token.text === '('); if (bracket > 0) { return { table: list.slice(0, bracket - 1).filter(token => token.kind === 'word').map(token => token.text), columns: list.slice(bracket).filter(token => token.kind === 'word').map(token => token.text) }; } const parts = list.filter(token => token.kind === 'word').map(token => token.text); return { table: parts.slice(0, -1), columns: parts.slice(-1) }; };
	const relation = (list: readonly Token[], given: { table: string[]; columns: string[] } | undefined, extra: object) => {
		const at = list.findIndex(token => token.kind === 'sign' && '<>-'.includes(token.text)); if (at < 0) { return; } let after = at; while (list[after + 1]?.kind === 'sign' && '<>?'.includes(list[after + 1].text)) { after++; } const sign = written(list.slice(at, after + 1)).replace(/[\s?]/g, '');
		const left = given ?? end(list.slice(0, at).filter(token => token.text !== '?')); const right = end(list.slice(after + 1)); if (!left.table.length || !right.table.length) { return; }
		// `<` points from the key; `-` keeps the foreign key where the relation is written, or on the second side.
		const turned = sign === '<' || sign === '-' && !given; const [from, to] = turned ? [right, left] : [left, right];
		reader.relations.push({ from: tableName(from.table), fromColumns: from.columns, to: tableName(to.table), toColumns: to.columns, ...(sign === '<>' ? { many: true } : sign === '-' ? { one: true } : {}), ...extra });
	};
	const line = (body: Walk) => { const out: Token[] = []; do { out.push(body.next()!); } while (!body.done && !body.now!.first); return out; };
	const noteIn = (body: Walk): string | undefined => { if (!body.is('NOTE')) { return undefined; } const start = body.at; body.next(); if (body.take(':') && body.now?.kind === 'text') { return body.next()!.text; } const block = body.inside('{', '}'); if (block) { return block.find(token => token.kind === 'text')?.text; } body.at = start; return undefined; };
	const fill = (table: SchemaTable, body: Walk) => {
		const own = new Set<string>();
		while (!body.done) {
			if (body.take('~')) { const partial = partials.get(body.next()?.text.toLowerCase() ?? ''); for (const column of partial?.columns ?? []) { if (!own.has(column.name.toLowerCase())) { addColumn(table, { ...column }); } } if (partial?.indexes) { (table.indexes ??= []).push(...partial.indexes.map(index => ({ ...index }))); } if (partial?.colour) { table.colour ??= partial.colour; } continue; }
			const note = noteIn(body); if (note !== undefined) { table.note = note; continue; }
			if (body.is('INDEXES', '{')) { body.next(); const inner = new Walk(body.inside('{', '}')!); while (!inner.done) { const parts = line(inner); const reading = new Walk(parts); const columns = reading.is('(') ? nameList(reading.inside()) : reading.now?.kind === 'word' ? [reading.next()!.text] : []; while (!reading.done && !reading.is('[')) { reading.next(); } const set = settings(reading.inside('[', ']')); if (!columns.length) { continue; } if (set.some(entry => entry.key === 'pk' || entry.key === 'primary key')) { for (const name of columns) { const column = table.columns.find(entry => same(entry.name, name)); if (column) { column.pk = true; delete column.required; } } } else { addIndex(table, columns, set.some(entry => entry.key === 'unique'), set.find(entry => entry.key === 'name')?.value[0]?.text); } } continue; }
			if (body.any('CHECKS', 'RECORDS') && body.now) { const start = body.at; body.next(); body.inside('(', ')'); if (body.inside('{', '}')) { continue; } body.at = start; }
			const parts = line(body); const [head] = parts; if (head.kind !== 'word') { continue; } own.add(head.text.toLowerCase()); const bracket = parts.findIndex((token, at) => at > 0 && token.kind === 'sign' && token.text === '[' && parts[at + 1]?.text !== ']');
			const set = settings(bracket < 0 ? [] : new Walk(parts.slice(bracket)).inside('[', ']')); const column: SchemaColumn = { name: head.text, type: written(parts.slice(1, bracket < 0 ? undefined : bracket)).replace(/\s*,\s*/g, ',') };
			for (const { key, value } of set) {
				switch (key) {
					case 'pk': case 'primary key': column.pk = true; break; case 'not null': column.required = true; break; case 'unique': column.unique = true; break; case 'increment': column.auto = true; break;
					case 'note': column.note = value[0]?.text; break; case 'default': column.default = value[0]?.kind === 'code' ? value[0].text : written(value); break; case 'ref': relation(value, { table: [table.name], columns: [column.name] }, {}); break;
				}
			}
			if (/^(?:big|small)?serial$/i.test(column.type)) { column.auto = true; } if (column.pk) { delete column.required; } if (column.default?.toLowerCase() === 'null') { delete column.default; } addColumn(table, column);
		}
	};
	while (!walk.done) {
		const partial = walk.is('TABLEPARTIAL');
		if (partial || walk.is('TABLE')) {
			walk.next(); const name = tableName(walk.name()); const alias = walk.take('AS') ? walk.next()?.text : undefined; const set = settings(walk.inside('[', ']')); const body = walk.inside('{', '}'); if (!name || !body) { continue; }
			const table: SchemaTable = partial ? { name, columns: [] } : reader.table(name); if (partial) { partials.set(name.toLowerCase(), table); } if (alias) { reader.call(alias, name); }
			const colour = set.find(entry => entry.key === 'headercolor')?.value[0]?.text; if (colour) { table.colour = sixDigits(colour); } const note = set.find(entry => entry.key === 'note')?.value[0]?.text; if (note) { table.note = note; } fill(table, new Walk(body)); continue;
		}
		if (walk.take('ENUM')) { const table = reader.table(tableName(walk.name())); if (walk.take('AS')) { reader.call(walk.next()?.text ?? '', table.name); } table.values = true; const body = new Walk(walk.inside('{', '}') ?? []); while (!body.done) { const [head, ...more] = line(body); const note = settings(new Walk(more).inside('[', ']')).find(entry => entry.key === 'note')?.value[0]?.text; if (head.kind === 'word') { addColumn(table, { name: head.text, type: '', ...(note ? { note } : {}) }); } } continue; }
		if (walk.take('REF')) {
			if (walk.now?.kind === 'word' && !walk.is('{')) { walk.next(); } const read = (list: Token[]) => { const at = list.findIndex(token => token.text === '[' && token.kind === 'sign'); relation(at < 0 ? list : list.slice(0, at), undefined, rules(settings(at < 0 ? [] : new Walk(list.slice(at)).inside('[', ']')))); };
			if (walk.take(':')) { if (!walk.done) { read(line(walk)); } } else { const body = new Walk(walk.inside('{', '}') ?? []); while (!body.done) { read(line(body)); } } continue;
		}
		if (walk.take('TABLEGROUP')) { const name = walk.name().join('.'); walk.inside('[', ']'); const body = new Walk(walk.inside('{', '}') ?? []); const tables: string[] = []; while (!body.done) { if (noteIn(body) !== undefined) { continue; } const parts = body.name(); if (parts.length) { tables.push(tableName(parts)); } else { body.next(); } } if (name) { reader.groups.push({ name, tables }); } continue; }
		walk.next(); if (walk.is('{')) { walk.inside('{', '}'); }
	}
}
const sixDigits = (colour: string) => (colour.length < 7 ? '#' + [...colour.slice(1, 4)].map(digit => digit + digit).join('') : colour.slice(0, 7)).toLowerCase();

// ---- Mermaid

const markerHeads: Readonly<Record<string, ArrowHeadId>> = { '|o': 'zero-one', 'o|': 'zero-one', '||': 'only-one', '}o': 'zero-many', 'o{': 'zero-many', '}|': 'one-many', '|{': 'one-many' };
const wordHeads: readonly (readonly [RegExp, ArrowHeadId])[] = [[/^(?:one or zero|zero or one)$/, 'zero-one'], [/^(?:one or more|one or many|many\(1\)|1\+)$/, 'one-many'], [/^(?:zero or more|zero or many|many\(0\)|0\+)$/, 'zero-many'], [/^(?:only one|1)$/, 'only-one']];
const isMany = (head: ArrowHeadId) => head === 'zero-many' || head === 'one-many';

function readMermaid(source: string, reader: Reader) {
	const lines = source.replace(/^\s*```mermaid\s*|\s*```\s*$/g, '').replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, '').split(/\r?\n/).map(entry => entry.replace(/%%.*$/, '').trim());
	const plain = (name: string) => name.replace(/^"([\s\S]*)"$/, '$1'); const foreign = new Map<string, string[]>(); let table: SchemaTable | undefined; const links: { left: string; right: string; a: ArrowHeadId; b: ArrowHeadId; label?: string }[] = [];
	const entity = (id: string, title?: string) => { const name = title ? plain(title) : plain(id); const known = reader.find(plain(id)) ?? reader.table(name); if (title && known.name !== name) { known.name = name; } if (title) { reader.call(name, plain(id)); reader.call(plain(id), name); } return known; };
	const words = String.raw`one or zero|zero or one|one or more|one or many|many\(1\)|1\+|zero or more|zero or many|many\(0\)|0\+|only one|1`; const markers = String.raw`\|o|\|\||\}o|\}\||o\||o\{|\|\{`;
	const link = new RegExp(String.raw`^("[^"]+"|[^\s"\[\]{}|]+)\s*(${markers}|\s(?:${words}))\s*(--|\.\.|\.-|-\.|\boptionally to\b|\bto\b)\s*(${markers}|(?:${words})\s)\s*("[^"]+"|[^\s":\[\]{}|]+)\s*(?::\s*(.*))?$`);
	for (const line of lines) {
		if (!line || /^(?:erDiagram|direction\b|title\b|accTitle|accDescr|style\b|classDef\b|class\b)/.test(line)) { continue; }
		if (table) {
			if (line.startsWith('}')) { table = undefined; continue; }
			const found = /^(\S+?)(\?)?\s+(\*?)([^\s"]+)((?:\s*,?\s*(?:PK|FK|UK))*)\s*(?:"([^"]*)")?$/.exec(line); if (!found) { continue; } const [, type, , star, name, keys, note] = found;
			addColumn(table, { name, type, ...(star || /\bPK\b/.test(keys) ? { pk: true } : {}), ...(/\bUK\b/.test(keys) ? { unique: true } : {}), ...(note ? { note } : {}) }); if (/\bFK\b/.test(keys)) { foreign.set(table.name, [...foreign.get(table.name) ?? [], name]); } continue;
		}
		const found = link.exec(line);
		if (found) { const [, left, first, , second, right, label] = found; const head = (text: string) => markerHeads[text.trim()] ?? wordHeads.find(([pattern]) => pattern.test(text.trim()))![1]; links.push({ left: plain(left), right: plain(right), a: head(first), b: head(second), ...(label && plain(label.trim()) ? { label: plain(label.trim()) } : {}) }); entity(left); entity(right); continue; }
		const block = /^("[^"]+"|[^\s"\[\]{}:]+)\s*(?:\[\s*("[^"]*"|[^\]]+)\s*\])?\s*(?::::\s*[\w,-]+)?\s*(\{)?\s*(\})?$/.exec(line); if (block) { const known = entity(block[1], block[2]); if (block[3] && !block[4]) { table = known; } }
	}
	for (const { left, right, a, b, label } of links) {
		// The foreign key is on the side of the many; between two ones it is where a key is marked.
		const many = isMany(a) && isMany(b); const turned = !isMany(a) && (isMany(b) || !!foreign.get(reader.find(right)!.name)); const [from, to, startHead, endHead] = turned ? [right, left, b, a] : [left, right, a, b];
		const child = reader.find(from)!; const parent = reader.find(to)!; const marked = foreign.get(child.name) ?? []; const key = parent.columns.filter(column => column.pk);
		const stem = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); const near = marked.filter(name => { const [a, b] = [stem(name), stem(parent.name).replace(/s$/, '')]; return a.startsWith(b) || !!label && a.startsWith(stem(label).slice(0, 5)); });
		const pick = many || key.length !== 1 ? undefined : near[0] ?? (marked.length === 1 && links.filter(entry => entry.left === from || entry.right === from).length === 1 ? marked[0] : undefined); if (pick) { foreign.set(child.name, marked.filter(name => name !== pick)); const column = child.columns.find(entry => entry.name === pick)!; if (endHead === 'only-one' && !column.pk) { column.required = true; } }
		reader.relations.push({ from: child.name, fromColumns: pick ? [pick] : [], to: parent.name, toColumns: pick ? [key[0].name] : [], ...(many ? { many: true } : {}), ...(label ? { label } : {}), heads: { startHead, endHead } });
	}
}

// ---- Writing

const plainName = /^[a-z_][a-z0-9_]*$/i;
const quotedText = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, `\\'`)}'`;
const pkOf = (table: SchemaTable) => table.columns.filter(column => column.pk);

export function toDbml(schema: Schema): string {
	const one = (name: string) => plainName.test(name) ? name : `"${name.replace(/(["\\])/g, '\\$1')}"`; const name = (text: string) => { const parts = text.split('.'); return parts.length === 2 && parts.every(part => plainName.test(part)) ? text : one(text); };
	const type = (text: string) => !text ? 'text' : /^[\p{L}\p{N}_]+(?:\([^()"]*\))?(?:\[\])*$/u.test(text) ? text : `"${text.replace(/(["\\])/g, '\\$1')}"`;
	const value = (text: string) => /^-?\d+(?:\.\d+)?$|^(?:true|false|null)$/i.test(text) ? text : /^'(?:[^']|'')*'$/.test(text) ? quotedText(text.slice(1, -1).replace(/''/g, `'`)) : '`' + text.replace(/`/g, '') + '`';
	const out = schema.tables.map(table => {
		if (table.values) { return `Enum ${name(table.name)} {\n${table.columns.map(column => '  ' + one(column.name) + (column.note ? ` [note: ${quotedText(column.note)}]` : '')).join('\n')}\n}`; }
		const keys = pkOf(table); const rows = table.columns.map(column => { const set = [...(column.pk && keys.length === 1 ? ['pk'] : []), ...(column.auto ? ['increment'] : []), ...(column.required ? ['not null'] : []), ...(column.unique ? ['unique'] : []), ...(column.default ? ['default: ' + value(column.default)] : []), ...(column.note ? ['note: ' + quotedText(column.note)] : [])]; return `  ${one(column.name)} ${type(column.type)}${set.length ? ` [${set.join(', ')}]` : ''}`; });
		const indexes = [...(keys.length > 1 ? [`    (${keys.map(column => one(column.name)).join(', ')}) [pk]`] : []), ...(table.indexes ?? []).map(index => { const set = [...(index.unique ? ['unique'] : []), ...(index.name ? ['name: ' + quotedText(index.name)] : [])]; return `    (${index.columns.map(one).join(', ')})${set.length ? ` [${set.join(', ')}]` : ''}`; })];
		return `Table ${name(table.name)}${table.colour ? ` [headercolor: ${table.colour}]` : ''} {\n${[...rows, ...(indexes.length ? ['', '  indexes {', ...indexes, '  }'] : []), ...(table.note ? ['', '  Note: ' + quotedText(table.note)] : [])].join('\n')}\n}`;
	});
	const refs = schema.relations.flatMap(relation => {
		const end = (table: string, columns: string[]) => name(table) + '.' + (columns.length === 1 ? one(columns[0]) : `(${columns.map(one).join(', ')})`); const set = [...(relation.onDelete ? ['delete: ' + relation.onDelete] : []), ...(relation.onUpdate ? ['update: ' + relation.onUpdate] : [])];
		if (!relation.fromColumns.length) { return [`// ${relation.from} is related to ${relation.to}${relation.label ? `: ${relation.label}` : ''}`]; }
		const child = schema.tables.find(table => table.name === relation.from); const alone = isAlone(child, relation.fromColumns);
		// Between two ones DBML takes the second side as the foreign key.
		return [`Ref: ${!relation.many && alone ? `${end(relation.to, relation.toColumns)} - ${end(relation.from, relation.fromColumns)}` : `${end(relation.from, relation.fromColumns)} ${relation.many ? '<>' : '>'} ${end(relation.to, relation.toColumns)}`}${set.length ? ` [${set.join(', ')}]` : ''}`];
	});
	const groups = schema.groups.map(group => `TableGroup ${one(group.name)} {\n${group.tables.map(entry => '  ' + name(entry)).join('\n')}\n}`);
	return [...out, ...(refs.length ? [refs.join('\n')] : []), ...groups].join('\n\n') + '\n';
}
const isAlone = (table: SchemaTable | undefined, columns: readonly string[]) => !!table && (columns.length === 1 && !!table.columns.find(column => column.name === columns[0])?.unique || [pkOf(table).map(column => column.name), ...(table.indexes ?? []).filter(index => index.unique).map(index => index.columns)].some(set => set.length === columns.length && set.every(entry => columns.includes(entry))));

const reserved = new Set('add all alter and any as asc between by case check column constraint create cross current_date current_time current_timestamp current_user database default delete desc distinct drop else end except exists foreign from full function grant group having if in index inner insert intersect into is join key keys left like limit natural not null offset on or order outer plan primary procedure public range read references right row rows schema select session_user set some table then to transaction trigger union unique update user using values view when where with'.split(' '));
/** Types that other databases call something else. Anything not here is written as it is. */
const typeNames: Readonly<Record<string, Partial<Record<Dialect, string>>>> = {
	uuid: { mysql: 'char(36)', sqlserver: 'uniqueidentifier', sqlite: 'text' }, uniqueidentifier: { postgres: 'uuid', mysql: 'char(36)', sqlite: 'text' }, boolean: { sqlserver: 'bit', sqlite: 'integer' }, bool: { postgres: 'boolean', sqlserver: 'bit', sqlite: 'integer' }, bit: { postgres: 'boolean', mysql: 'boolean', sqlite: 'integer' },
	text: { sqlserver: 'nvarchar(max)' }, longtext: { postgres: 'text', sqlserver: 'nvarchar(max)', sqlite: 'text' }, mediumtext: { postgres: 'text', sqlserver: 'nvarchar(max)', sqlite: 'text' }, string: { postgres: 'text', mysql: 'varchar(255)', sqlserver: 'nvarchar(255)', sqlite: 'text' }, varchar: { mysql: 'varchar(255)', sqlserver: 'nvarchar(255)', sqlite: 'text' }, 'nvarchar(max)': { postgres: 'text', mysql: 'longtext', sqlite: 'text' },
	int: { postgres: 'integer', sqlite: 'integer' }, integer: { mysql: 'int', sqlserver: 'int' }, tinyint: { postgres: 'smallint' }, float: { postgres: 'double precision' }, double: { postgres: 'double precision', sqlserver: 'float' }, 'double precision': { mysql: 'double', sqlserver: 'float' }, money: { mysql: 'decimal(19,4)', sqlite: 'numeric' },
	json: { sqlserver: 'nvarchar(max)', sqlite: 'text' }, jsonb: { mysql: 'json', sqlserver: 'nvarchar(max)', sqlite: 'text' }, bytea: { mysql: 'longblob', sqlserver: 'varbinary(max)', sqlite: 'blob' }, blob: { postgres: 'bytea', sqlserver: 'varbinary(max)' }, 'varbinary(max)': { postgres: 'bytea', mysql: 'longblob', sqlite: 'blob' }, inet: { mysql: 'varchar(45)', sqlserver: 'varchar(45)', sqlite: 'text' },
	timestamp: { sqlserver: 'datetime2', sqlite: 'text' }, timestamptz: { mysql: 'timestamp', sqlserver: 'datetimeoffset', sqlite: 'text' }, 'timestamp with time zone': { mysql: 'timestamp', sqlserver: 'datetimeoffset', sqlite: 'text' }, 'timestamp without time zone': { mysql: 'datetime', sqlserver: 'datetime2', sqlite: 'text' }, datetime: { postgres: 'timestamp', sqlserver: 'datetime2', sqlite: 'text' }, datetime2: { postgres: 'timestamp', mysql: 'datetime', sqlite: 'text' }, datetimeoffset: { postgres: 'timestamptz', mysql: 'timestamp', sqlite: 'text' },
	serial: { postgres: 'integer', mysql: 'int', sqlserver: 'int', sqlite: 'integer' }, bigserial: { postgres: 'bigint', mysql: 'bigint', sqlserver: 'bigint', sqlite: 'integer' }, smallserial: { postgres: 'smallint', mysql: 'smallint', sqlserver: 'smallint', sqlite: 'integer' },
};

/** CREATE TABLE statements that a new database can run. Foreign keys come last, so the order of the tables does not matter. */
export function toSql(schema: Schema, dialect: Dialect): string {
	const [open, close] = dialect === 'mysql' ? ['`', '`'] : dialect === 'sqlserver' ? ['[', ']'] : ['"', '"']; const one = (name: string) => plainName.test(name) && name === name.toLowerCase() && !reserved.has(name) ? name : open + name.replaceAll(close, close + close) + close;
	const name = (text: string) => { const parts = text.split('.'); return parts.length === 2 && parts.every(part => plainName.test(part)) && dialect !== 'sqlite' ? parts.map(one).join('.') : one(text); }; const list = (columns: readonly string[]) => `(${columns.map(one).join(', ')})`; const text = (value: string) => `'${value.replace(/'/g, `''`)}'`;
	const enums = schema.tables.filter(table => table.values); const tables = schema.tables.filter(table => !table.values); const values = (type: string) => enums.find(table => same(table.name, type) || same(table.name.split('.').at(-1)!, type));
	const typeOf = (type: string) => { const from = values(type); if (from) { return dialect === 'postgres' ? name(from.name) : dialect === 'mysql' ? `enum(${from.columns.map(column => text(column.name)).join(', ')})` : dialect === 'sqlite' ? 'text' : `nvarchar(${Math.max(20, ...from.columns.map(column => column.name.length))})`; } const known = type.toLowerCase().trim(); return (Object.hasOwn(typeNames, known) ? typeNames[known][dialect] : undefined) ?? (type.trim() || (dialect === 'mysql' ? 'varchar(255)' : dialect === 'sqlserver' ? 'nvarchar(255)' : 'text')); };
	const ruleOf = (relation: SchemaRelation) => { const rule = (value: string) => dialect === 'sqlserver' && value === 'restrict' ? 'NO ACTION' : value.toUpperCase(); return (relation.onDelete ? ' ON DELETE ' + rule(relation.onDelete) : '') + (relation.onUpdate ? ' ON UPDATE ' + rule(relation.onUpdate) : ''); };
	const joins: SchemaTable[] = []; const relations: SchemaRelation[] = [];
	for (const relation of schema.relations) {
		if (!relation.fromColumns.length) { continue; } if (!relation.many) { relations.push(relation); continue; }
		// Many to many needs a table of its own.
		const ends = [[relation.from, relation.fromColumns], [relation.to, relation.toColumns]] as const; const last = (table: string) => table.split('.').at(-1)!; const join: SchemaTable = { name: `${relation.from}_${last(relation.to)}`, columns: [] };
		ends.forEach(([table, columns], side) => { const added = columns.map(column => { const of = tables.find(entry => entry.name === table)?.columns.find(entry => entry.name === column); const base = `${last(table)}_${column}`; const free = join.columns.some(entry => entry.name === base) ? base + '_' + (side + 1) : base; join.columns.push({ name: free, type: plainNumber(of?.type ?? ''), pk: true }); return free; }); relations.push({ from: join.name, fromColumns: added, to: table, toColumns: [...columns] }); });
		if (!tables.some(entry => same(entry.name, join.name))) { joins.push(join); }
	}
	const out: string[] = dialect === 'postgres' ? enums.map(table => `CREATE TYPE ${name(table.name)} AS ENUM (${table.columns.map(column => text(column.name)).join(', ')});`) : [];
	if (dialect === 'postgres' || dialect === 'sqlserver') { for (const space of new Set(schema.tables.flatMap(table => { const parts = table.name.split('.'); return parts.length === 2 && parts.every(part => plainName.test(part)) ? [parts[0]] : []; }))) { out.unshift(dialect === 'postgres' ? `CREATE SCHEMA IF NOT EXISTS ${one(space)};` : `EXEC('CREATE SCHEMA ${one(space)}');`); } }
	const after: string[] = [];
	for (const table of [...tables, ...joins]) {
		const keys = pkOf(table); const rows = table.columns.map(column => {
			const parts = [one(column.name)]; const inline = dialect === 'sqlite' && column.auto && column.pk && keys.length === 1; parts.push(inline ? 'integer PRIMARY KEY AUTOINCREMENT' : typeOf(column.auto ? plainNumber(column.type) || 'integer' : column.type));
			if (column.auto && !inline) { parts.push(dialect === 'postgres' ? 'GENERATED BY DEFAULT AS IDENTITY' : dialect === 'mysql' ? 'AUTO_INCREMENT' : dialect === 'sqlserver' ? 'IDENTITY(1,1)' : ''); }
			if (!inline && (column.required || column.pk)) { parts.push('NOT NULL'); } if (column.unique) { parts.push('UNIQUE'); } if (column.default && !column.auto) { parts.push('DEFAULT ' + defaultOf(column.default, dialect)); }
			const allowed = dialect === 'sqlite' || dialect === 'sqlserver' ? values(column.type) : undefined; if (allowed) { parts.push(`CHECK (${one(column.name)} IN (${allowed.columns.map(entry => text(entry.name)).join(', ')}))`); }
			if (column.note && dialect === 'mysql') { parts.push('COMMENT ' + text(column.note)); } else if (column.note && dialect === 'postgres') { after.push(`COMMENT ON COLUMN ${name(table.name)}.${one(column.name)} IS ${text(column.note)};`); }
			return { sql: '  ' + parts.filter(Boolean).join(' '), inline };
		});
		const more = [...(keys.length && !rows.some(row => row.inline) ? [`  PRIMARY KEY ${list(keys.map(column => column.name))}`] : []), ...(table.indexes ?? []).filter(index => index.unique).map(index => `  UNIQUE ${list(index.columns)}`), ...(dialect === 'sqlite' ? relations.filter(relation => relation.from === table.name).map(relation => `  FOREIGN KEY ${list(relation.fromColumns)} REFERENCES ${name(relation.to)} ${list(relation.toColumns)}${ruleOf(relation)}`) : [])];
		if (!rows.length) { out.push(`-- ${table.name} has no columns yet`); continue; }
		out.push(`CREATE TABLE ${name(table.name)} (\n${[...rows.map(row => row.sql), ...more].join(',\n')}\n)${table.note && dialect === 'mysql' ? ' COMMENT=' + text(table.note) : ''};`); if (table.note && dialect === 'postgres') { after.push(`COMMENT ON TABLE ${name(table.name)} IS ${text(table.note)};`); }
		for (const index of table.indexes ?? []) { if (!index.unique) { after.push(`CREATE INDEX ${one(index.name ?? `${table.name.replace('.', '_')}_${index.columns.join('_')}_idx`)} ON ${name(table.name)} ${list(index.columns)};`); } }
	}
	if (dialect !== 'sqlite') { after.unshift(...relations.map(relation => `ALTER TABLE ${name(relation.from)} ADD FOREIGN KEY ${list(relation.fromColumns)} REFERENCES ${name(relation.to)} ${list(relation.toColumns)}${ruleOf(relation)};`)); }
	return [...out, ...(after.length ? [after.join('\n')] : [])].join('\n\n') + '\n';
}
const plainNumber = (type: string) => ({ serial: 'integer', bigserial: 'bigint', smallserial: 'smallint' } as Record<string, string>)[type.toLowerCase()] ?? type;
function defaultOf(value: string, dialect: Dialect): string {
	if (/^(?:now\(\)|current_timestamp(?:\(\))?|getdate\(\)|sysdatetime\(\)|getutcdate\(\))$/i.test(value)) { return dialect === 'sqlserver' ? 'SYSUTCDATETIME()' : 'CURRENT_TIMESTAMP'; }
	if (/^(?:gen_random_uuid\(\)|uuid_generate_v4\(\)|uuid\(\)|newid\(\))$/i.test(value)) { return dialect === 'postgres' ? 'gen_random_uuid()' : dialect === 'mysql' ? '(uuid())' : dialect === 'sqlserver' ? 'NEWID()' : '(lower(hex(randomblob(16))))'; }
	if (/^(?:true|false)$/i.test(value)) { return dialect === 'sqlserver' || dialect === 'sqlite' ? value.toLowerCase() === 'true' ? '1' : '0' : value.toLowerCase(); }
	return /^-?[\d.]+$|^'(?:[^']|'')*'$|^\(.*\)$|^null$|^current_\w+$/i.test(value) || dialect === 'postgres' || dialect === 'sqlserver' ? value : `(${value})`;
}

/** Mermaid, for pages and for anything else that draws Markdown. */
export function toMermaid(schema: Schema): string {
	const name = (text: string) => plainName.test(text) ? text : `"${text.replace(/["\n]/g, ' ')}"`; const word = (text: string) => text.replace(/\([^)]*,[^)]*\)/g, '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_()[\]-]/gu, '') || 'text'; const typeOf = (text: string) => { const type = word(text); return /^[A-Za-z]/.test(type) ? type : 't' + type; };
	const foreign = new Map(schema.tables.map(table => [table.name, new Set(schema.relations.filter(relation => relation.from === table.name && !relation.many).flatMap(relation => relation.fromColumns))]));
	const lists = new Map(schema.tables.filter(table => table.values).map(table => [table.name.toLowerCase(), table.columns.map(column => column.name)]));
	const marks = (head: ArrowHeadId, left: boolean) => ({ 'zero-one': left ? '|o' : 'o|', 'only-one': '||', 'zero-many': left ? '}o' : 'o{', 'one-many': left ? '}|' : '|{', many: left ? '}o' : 'o{', bar: '||' } as Partial<Record<ArrowHeadId, string>>)[head] ?? '||';
	const lines = schema.relations.map(relation => {
		const child = schema.tables.find(table => table.name === relation.from); const alone = isAlone(child, relation.fromColumns); const needed = !relation.fromColumns.length || relation.fromColumns.every(key => { const column = child?.columns.find(entry => entry.name === key); return column?.required || column?.pk; });
		const heads = relation.heads ?? { startHead: alone && !relation.many ? 'zero-one' : 'zero-many', endHead: relation.many ? 'zero-many' : needed ? 'only-one' : 'zero-one' } as const;
		return `  ${name(relation.to)} ${marks(heads.endHead, true)}--${marks(heads.startHead, false)} ${name(relation.from)} : "${(relation.label ?? (relation.many ? '' : relation.fromColumns.join(', '))).replace(/"/g, `'`)}"`;
	});
	const tables = schema.tables.filter(table => !table.values).map(table => table.columns.length ? `  ${name(table.name)} {\n${table.columns.map(column => { const keys = [...(column.pk ? ['PK'] : []), ...(foreign.get(table.name)?.has(column.name) ? ['FK'] : []), ...(column.unique ? ['UK'] : [])]; const note = column.note ?? lists.get(column.type.toLowerCase())?.join(', '); return `    ${typeOf(column.type)} ${word(column.name)}${keys.length ? ' ' + keys.join(', ') : ''}${note ? ` "${note.replace(/"/g, `'`)}"` : ''}`; }).join('\n')}\n  }` : `  ${name(table.name)}`);
	return ['erDiagram', ...lines, ...tables].join('\n') + '\n';
}

export const writeSchema = (schema: Schema, language: SchemaLanguage) => language === 'dbml' ? toDbml(schema) : language === 'mermaid' ? toMermaid(schema) : toSql(schema, language);

/** The tables as Markdown, for a page: what each column is, below a diagram. */
export function schemaMarkdown(schema: Schema): string {
	const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' '); const parts = ['```mermaid\n' + toMermaid(schema) + '```'];
	for (const table of schema.tables) {
		parts.push(`### ${table.name}${table.note ? '\n\n' + table.note : ''}`); if (table.values) { parts.push(table.columns.map(column => `- \`${column.name}\`${column.note ? ': ' + column.note : ''}`).join('\n')); continue; } if (!table.columns.length) { continue; }
		const key = (column: SchemaColumn) => { const to = schema.relations.find(relation => relation.from === table.name && !relation.many && relation.fromColumns.includes(column.name)); return [...(column.pk ? ['Primary key'] : []), ...(to ? [`Points at ${to.to}.${to.toColumns[to.fromColumns.indexOf(column.name)]}`] : []), ...(column.unique ? ['Unique'] : [])].join(', '); };
		parts.push(['| Column | Type | Key | Empty allowed | Default | Notes |', '| --- | --- | --- | --- | --- | --- |', ...table.columns.map(column => `| ${[column.name, column.type, key(column), column.required || column.pk ? 'No' : 'Yes', column.default ?? '', column.note ?? ''].map(cell).join(' | ')} |`)].join('\n'));
	}
	return parts.join('\n\n');
}
