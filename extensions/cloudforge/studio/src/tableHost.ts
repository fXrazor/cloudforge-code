/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext } from 'react';
import { canConnect } from './designConnections.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import type { Architecture } from './model.ts';
import type { DbTable, Relation } from './schema.ts';

/** A relation as the table that holds the key sees it. */
export interface TableJoin { readonly line: string; readonly column: string; /** The table and column that it points at. */ readonly table: string; readonly to: string; readonly text: string; readonly relation: Relation }
export interface TableHost {
	readonly tables: readonly { readonly id: string; readonly name: string; readonly table: DbTable }[];
	readonly joins: ReadonlyMap<string, readonly TableJoin[]>;
	/** Whether a plain line may join two elements. */ readonly canJoin: (from: string, to: string) => boolean;
	readonly select: (id: string) => void;
	/** Opens the form of a table in the side panel, at one of its columns. */ readonly openForm: (id: string, column?: string) => void;
	/** The column the form was asked to open at; the number goes up with every ask. */ readonly wanted?: { readonly table: string; readonly column?: string; readonly ask: number };
	/** The table whose form is on the screen. */ readonly formOf?: string;
	/** Draws an empty table and opens its form. */ readonly newTable: () => void;
	/** Opens the diagram as text, for some tables or all. */ readonly openText: (ids?: readonly string[]) => void;
}

export const noTables: TableHost = { tables: [], joins: new Map(), canJoin: () => false, select: () => undefined, openForm: () => undefined, newTable: () => undefined, openText: () => undefined };
export const TableContext = createContext<TableHost>(noTables);

export function tableHost(architecture: Architecture, rest: Omit<TableHost, 'tables' | 'joins' | 'canJoin'>): TableHost {
	const tables = architecture.items.flatMap(item => item.table ? [{ id: item.id, name: item.text, table: item.table }] : []); const joins = new Map<string, TableJoin[]>();
	for (const line of architecture.connections) {
		const from = endpointElementId(line.source); const to = tables.find(entry => entry.id === endpointElementId(line.target)); if (!line.relation || !from || !to) { continue; }
		line.relation.from.forEach((column, at) => { const target = to.table.columns.find(entry => entry.id === line.relation!.to[at]); if (target) { joins.set(from, [...joins.get(from) ?? [], { line: line.id, column, table: to.id, to: target.id, text: to.name + '.' + target.name, relation: line.relation! }]); } });
	}
	return { tables, joins, canJoin: (a, b) => canConnect(architecture, a, b), ...rest };
}

