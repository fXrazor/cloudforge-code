/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/** Compare two provider-form snapshots (assets/provider-forms/<provider>/resources.json) for a provider upgrade. */
import type { AttrDef } from './cloudlab-core/catalog/index.ts';

export interface SchemaSnapshot { readonly resources: readonly { readonly type: string; readonly schemaVersion?: string; readonly attributes: readonly AttrDef[] }[] }
export type SchemaChangeKind = 'type-added' | 'type-removed' | 'required-added' | 'became-required' | 'argument-removed' | 'became-read-only' | 'type-changed' | 'became-optional' | 'argument-added';
export interface SchemaChange { readonly kind: SchemaChangeKind; readonly type: string; readonly path?: string; readonly detail?: string }

/** Changes that break saved projects or new forms come first in the report. */
const order: SchemaChangeKind[] = ['type-removed', 'argument-removed', 'became-read-only', 'type-changed', 'required-added', 'became-required', 'type-added', 'became-optional', 'argument-added'];
const required = (attribute: AttrDef) => !!attribute.required || (attribute.type === 'block' && (attribute.minItems ?? 0) > 0);

function compare(type: string, before: readonly AttrDef[], after: readonly AttrDef[], prefix: string, out: SchemaChange[]): void {
	const old = new Map(before.map(attribute => [attribute.name, attribute]));
	const next = new Map(after.map(attribute => [attribute.name, attribute]));
	for (const [name, attribute] of next) {
		const path = prefix + name;
		const previous = old.get(name);
		if (!previous) { out.push({ kind: required(attribute) && !attribute.readOnly ? 'required-added' : 'argument-added', type, path, detail: attribute.type }); continue; }
		if (previous.type !== attribute.type) { out.push({ kind: 'type-changed', type, path, detail: previous.type + ' → ' + attribute.type }); }
		if (!previous.readOnly && attribute.readOnly) { out.push({ kind: 'became-read-only', type, path }); }
		if (!required(previous) && required(attribute) && !attribute.readOnly) { out.push({ kind: 'became-required', type, path }); }
		if (required(previous) && !required(attribute)) { out.push({ kind: 'became-optional', type, path }); }
		if (previous.type === 'block' && attribute.type === 'block') { compare(type, previous.children ?? [], attribute.children ?? [], path + '.', out); }
	}
	for (const [name, attribute] of old) { if (!next.has(name) && !attribute.readOnly) { out.push({ kind: 'argument-removed', type, path: prefix + name }); } }
}

export function schemaChanges(before: SchemaSnapshot, after: SchemaSnapshot): SchemaChange[] {
	const old = new Map(before.resources.map(resource => [resource.type, resource]));
	const next = new Map(after.resources.map(resource => [resource.type, resource]));
	const out: SchemaChange[] = [];
	for (const [type, resource] of next) { const previous = old.get(type); if (!previous) { out.push({ kind: 'type-added', type }); } else { compare(type, previous.attributes, resource.attributes, '', out); } }
	for (const type of old.keys()) { if (!next.has(type)) { out.push({ kind: 'type-removed', type }); } }
	return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.type.localeCompare(b.type) || (a.path ?? '').localeCompare(b.path ?? ''));
}

const headings: Record<SchemaChangeKind, string> = {
	'type-removed': 'Resource types removed (saved projects using them stop validating)',
	'argument-removed': 'Arguments removed (saved values must move or be dropped)',
	'became-read-only': 'Arguments now read-only (saved values must be dropped)',
	'type-changed': 'Argument types changed (saved values may need converting)',
	'required-added': 'New required arguments and blocks (new and saved resources must fill them)',
	'became-required': 'Arguments that became required',
	'type-added': 'New resource types',
	'became-optional': 'Arguments that became optional',
	'argument-added': 'New optional arguments and blocks',
};

export function changeReport(changes: readonly SchemaChange[]): string {
	const lines = ['# Provider schema changes', '', changes.length + ' changes. Breaking or user-visible ones first. Run Form Build Terraform with --learn-rules on the new version next.', ''];
	for (const kind of order) {
		const items = changes.filter(change => change.kind === kind);
		if (!items.length) { continue; }
		lines.push('## ' + headings[kind] + ' (' + items.length + ')', '');
		lines.push(...items.map(change => '- `' + change.type + (change.path ? '.' + change.path : '') + '`' + (change.detail ? ' (' + change.detail + ')' : '')), '');
	}
	return lines.join('\n');
}
