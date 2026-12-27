/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// What the table form offers for a column: types, default values and a free name.
import type { DbColumn, DbTable } from './schema.ts';

export const typeGroups = [
	{ label: 'Numbers', types: ['integer', 'bigint', 'smallint', 'serial', 'bigserial', 'numeric(10,2)', 'real', 'double precision'] },
	{ label: 'Text', types: ['varchar(255)', 'text', 'char(1)'] },
	{ label: 'Date and time', types: ['date', 'time', 'timestamp', 'timestamptz', 'interval'] },
	{ label: 'Other', types: ['boolean', 'uuid', 'json', 'jsonb', 'bytea', 'inet'] },
] as const;

export const listType = (type: string) => type.endsWith('[]');
export const plainType = (type: string) => type.replace(/(?:\[\])+$/, '');

/** Default values that are usual for a type, as SQL. */
export function defaultsFor(type: string, tables: readonly { readonly name: string; readonly table: DbTable }[] = []): readonly string[] {
	if (listType(type)) { return ["'{}'"]; } const values = tables.find(entry => entry.table.values && entry.name.toLowerCase() === type.toLowerCase())?.table.columns; if (values) { return values.slice(0, 8).map(value => `'${value.name.replaceAll("'", "''")}'`); }
	const plain = type.toLowerCase();
	return /serial/.test(plain) ? [] : /^(?:bool|bit$)/.test(plain) ? ['true', 'false'] : /^uuid/.test(plain) ? ['gen_random_uuid()'] : /^date$/.test(plain) ? ['current_date'] : /^time\b(?!stamp)/.test(plain) ? ['current_time'] : /^(?:timestamp|datetime)/.test(plain) ? ['now()'] : /^jsonb?$/.test(plain) ? ["'{}'", "'[]'"]
		: /int|numeric|decimal|real|float|double|money/.test(plain) && !/^interval/.test(plain) ? ['0'] : /char|text/.test(plain) ? ["''"] : [];
}

/** The name, or the name with a number when it is taken. */
export function freeName(name: string, among: readonly Pick<DbColumn, 'name'>[]): string {
	const taken = new Set(among.map(entry => entry.name.toLowerCase())); let free = name; for (let count = 2; taken.has(free.toLowerCase()); count++) { free = name + '_' + count; } return free;
}
