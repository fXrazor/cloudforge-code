/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Dispatch } from 'react';
import { Database } from 'lucide-react';
import { LineMenu } from './ConnectionTools.tsx';
import { endpointElementId } from './connectionEndpoints.ts';
import type { Action, Architecture, DesignConnection } from './model.ts';
import { deleteRules, relationHeads, type DeleteRule } from './schema.ts';

/** What a line between two tables means: how many rows it joins, and what happens to them when a row goes. */
export function RelationMenu({ architecture, connection, dispatch }: { architecture: Architecture; connection: DesignConnection; dispatch: Dispatch<Action> }) {
	const relation = connection.relation!; const [from, to] = [connection.source, connection.target].map(end => architecture.items.find(item => item.id === endpointElementId(end))); if (!from?.table || !to?.table) { return null; }
	const names = (table: typeof from, ids: readonly string[]) => table.text + (ids.length ? '.' + ids.map(id => table.table!.columns.find(column => column.id === id)?.name).join(', ') : '');
	const one = relationHeads(from.table, { ...relation, many: undefined }).startHead === 'zero-one'; const kind = relation.many ? 'many' : one ? 'one' : 'usual'; const key = relation.from.length === 1 ? from.table.columns.find(column => column.id === relation.from[0]) : undefined;
	const change = (patch: Extract<Extract<Action, { type: 'canvas' }>['command'], { kind: 'relation' }>['patch']) => dispatch({ type: 'canvas', command: { kind: 'relation', id: connection.id, patch } });
	const pick = (next: string) => {
		if ((next === 'many') !== !!relation.many) { change({ many: next === 'many' ? true : undefined }); }
		// One to one is a rule of the column: no two rows may point at the same row.
		if (next !== 'many' && key && !key.pk && (next === 'one') !== !!key.unique) { dispatch({ type: 'canvas', command: { kind: 'table', id: from.id, edit: { op: 'column', id: key.id, patch: { unique: next === 'one' } } } }); }
	};
	const rule = (of: 'onDelete' | 'onUpdate', label: string) => <label>{label}<select aria-label={label} value={relation[of] ?? ''} onChange={event => change({ [of]: event.target.value as DeleteRule || undefined })}><option value="">Not said</option>{deleteRules.map(name => <option key={name} value={name}>{name}</option>)}</select></label>;
	return <><LineMenu label="Relation" tip="What this relation means" trigger={<><Database size={15} aria-hidden="true"/><span className="relation-kind">{kind === 'many' ? 'Many to many' : kind === 'one' ? 'One to one' : 'Many to one'}</span></>}><div className="line-bar-panel relation-panel">
		<p><code>{names(from, relation.from)}</code> points at <code>{names(to, relation.to)}</code></p>
		<label>Kind<select aria-label="Kind of relation" value={kind} onChange={event => pick(event.target.value)}><option value="usual" disabled={!!key?.pk && kind === 'one'}>Many to one</option><option value="one" disabled={!key}>One to one</option><option value="many">Many to many</option></select></label>
		{rule('onDelete', 'When the row is deleted')}{rule('onUpdate', 'When its key changes')}
	</div></LineMenu><span className="line-bar-divider" aria-hidden="true"/></>;
}
