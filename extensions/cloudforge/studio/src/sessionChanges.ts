/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What one canvas step changed, worked out from the design before and after it.

import { isSensitiveProperty } from '../../src/canvas/sensitiveNames.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import type { Architecture, BoardItem, DesignConnection, Position, Resource } from './model.ts';
import { resourceTitle } from './resourceNaming.ts';

export interface StepDetail {
	readonly name: string;
	readonly before?: string;
	readonly after?: string;
}

export interface StepChange {
	/** The element on the canvas, when it is one that can be shown there. */
	readonly id: string;
	readonly kind: 'added' | 'removed' | 'moved' | 'changed';
	readonly title: string;
	readonly what: string;
	readonly details: readonly StepDetail[];
}

const ITEM_NAMES: Record<BoardItem['kind'], string> = { frame: 'Frame', note: 'Sticky note', text: 'Text', shape: 'Shape', ink: 'Drawing', icon: 'Icon' };
const NAMES: Record<string, string> = {
	label: 'Name', name: 'Name', terraformName: 'Terraform name', region: 'Region', parentId: 'Inside', visualParentId: 'Drawn inside', sourceFile: 'File',
	containerSize: 'Size', containerStyle: 'Box', containerFill: 'Fill', containerBorder: 'Border', canvasLocked: 'Locked', iconSize: 'Icon size',
	blocks: 'Blocks', meta: 'Count, for each, lifecycle', terraformExtras: 'Other Terraform', doc: 'Page', iconOverride: 'Icon', kind: 'Type',
	text: 'Text', fill: 'Fill', textColor: 'Text colour', strokeColor: 'Line colour', strokeWidth: 'Line width', strokeStyle: 'Line style', fontSize: 'Text size',
	bold: 'Bold', italic: 'Italic', underline: 'Underline', opacity: 'Opacity', rotation: 'Rotation', shape: 'Shape', members: 'Contents', path: 'Drawing',
	tags: 'Tags', kanban: 'Board', table: 'Table', lanes: 'Lanes', mind: 'Mind map', routing: 'Route', pattern: 'Line style', width: 'Width', height: 'Height', stroke: 'Colour',
	settings: 'Settings', value: 'Value', type: 'Type', description: 'Description',
};
/** Bookkeeping that follows from another change and says nothing by itself. */
const QUIET = new Set(['id', 'positions', 'settings', 'fieldBindings', 'resourceRefs', 'catalogue', 'sourceLine', 'hasSource', 'plainSecrets', 'setInFile', 'inheritanceOverrides', 'origin']);

const same = (left: unknown, right: unknown): boolean => left === right || JSON.stringify(left) === JSON.stringify(right);
const plain = (key: string): string => NAMES[key] ?? key.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());

function show(value: unknown): string | undefined {
	if (value === undefined || value === null || value === '') { return undefined; }
	const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(Math.round(value * 100) / 100) : value === true ? 'Yes' : value === false ? 'No' : undefined;
	return text && text.length > 120 ? text.slice(0, 119) + '…' : text;
}

function detail(name: string, before: unknown, after: unknown): StepDetail {
	const from = show(before);
	const to = show(after);
	return { name, ...(from === undefined ? {} : { before: from }), ...(to === undefined ? {} : { after: to }) };
}

const secret = (name: string): StepDetail => ({ name, after: 'Changed. The value is hidden.' });

function travelled(before: Position, after: Position): string | undefined {
	const x = Math.round(after.x - before.x);
	const y = Math.round(after.y - before.y);
	return [x && `${Math.abs(x)} ${x > 0 ? 'right' : 'left'}`, y && `${Math.abs(y)} ${y > 0 ? 'down' : 'up'}`].filter(Boolean).join(', ') || undefined;
}

function movement(before: Resource | BoardItem, after: Resource | BoardItem): StepDetail[] {
	const visual = travelled(before.positions.visual, after.positions.visual);
	const technical = travelled(before.positions.technical, after.positions.technical);
	return visual ? [{ name: 'Moved', after: visual }] : technical ? [{ name: 'Moved in the technical view', after: technical }] : [];
}

function records(before: Readonly<Record<string, unknown>> | undefined, after: Readonly<Record<string, unknown>> | undefined, read: (value: unknown) => unknown): StepDetail[] {
	const out: StepDetail[] = [];
	for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
		if (!same(before?.[key], after?.[key])) {
			out.push(isSensitiveProperty(key) ? secret(plain(key)) : detail(plain(key), read(before?.[key]), read(after?.[key])));
		}
	}
	return out;
}

function properties(before: object, after: object, inside: (id: unknown, side: 'before' | 'after') => unknown): StepDetail[] {
	const left = before as Record<string, unknown>;
	const right = after as Record<string, unknown>;
	const out: StepDetail[] = [];
	for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
		if (QUIET.has(key) || same(left[key], right[key])) { continue; }
		if (key === 'parentId' || key === 'visualParentId') {
			out.push(detail(plain(key), inside(left[key], 'before'), inside(right[key], 'after')));
		} else if (key === 'containerSize') {
			const size = (value: unknown) => { const box = value as Resource['containerSize']; return box && `${Math.round(box.width)} × ${Math.round(box.height)}`; };
			out.push(detail(plain(key), size(left[key]), size(right[key])));
		} else {
			// Lists and nested values are named, not printed: they can be long, and can hold a secret.
			const simple = [left[key], right[key]].every(value => typeof value !== 'object' || value === null);
			out.push(simple && !isSensitiveProperty(key) ? detail(plain(key), left[key], right[key]) : { name: plain(key), after: 'Changed' });
		}
	}
	return out;
}

function changedResource(before: Resource, after: Resource, from: Architecture, to: Architecture): StepDetail[] {
	const inside = (id: unknown, side: 'before' | 'after') => { const design = side === 'before' ? from : to; const parent = design.resources.find(item => item.id === id); return parent && resourceTitle(parent, design); };
	const variable = (value: unknown) => { const id = (value as { variableId?: string } | undefined)?.variableId; return id && `var.${(to.variables ?? from.variables)?.find(item => item.id === id)?.name ?? id}`; };
	const reference = (value: unknown) => (value as Resource['resourceRefs'] extends Record<string, infer R> | undefined ? R | undefined : never)?.refs.map(entry => inside(entry.resourceId, 'after') ?? inside(entry.resourceId, 'before') ?? 'a removed resource').join(', ');
	return [...movement(before, after), ...properties(before, after, inside), ...records(before.settings, after.settings, value => value), ...records(before.fieldBindings, after.fieldBindings, variable), ...records(before.resourceRefs, after.resourceRefs, reference)];
}

function itemTitle(item: BoardItem): string {
	const text = item.text?.trim().replace(/\s+/g, ' ');
	return text ? text.length > 48 ? text.slice(0, 47) + '…' : text : ITEM_NAMES[item.kind];
}

function compare<T extends object>(before: readonly T[] | undefined, after: readonly T[] | undefined, key: (value: T) => string, describe: (kind: StepChange['kind'], value: T, details: readonly StepDetail[]) => StepChange, difference: (left: T, right: T) => readonly StepDetail[]): StepChange[] {
	if (before === after) { return []; }
	const old = new Map((before ?? []).map(value => [key(value), value]));
	const out: StepChange[] = [];
	for (const value of after ?? []) {
		const previous = old.get(key(value));
		old.delete(key(value));
		if (!previous) {
			out.push(describe('added', value, []));
		} else if (previous !== value) {
			const details = difference(previous, value);
			if (details.length) { out.push(describe(details.every(item => item.name.startsWith('Moved')) ? 'moved' : 'changed', value, details)); }
		}
	}
	return [...out, ...[...old.values()].map(value => describe('removed', value, []))];
}

/** Everything that differs between two states of the canvas: added and removed first, then changed, then moved. */
export function stepChanges(before: Architecture, after: Architecture): readonly StepChange[] {
	const named = (id: string | undefined) => {
		for (const design of [after, before]) {
			const resource = design.resources.find(item => item.id === id);
			if (resource) { return resourceTitle(resource, design); }
			const item = design.items.find(entry => entry.id === id);
			if (item) { return itemTitle(item); }
		}
		return 'an element';
	};
	const line = (connection: DesignConnection) => `${named(endpointElementId(connection.source))} to ${named(endpointElementId(connection.target))}`;
	const nothing = () => undefined;
	const changes = [
		...compare(before.resources, after.resources, item => item.id, (kind, item, details) => ({ id: item.id, kind, title: resourceTitle(item, kind === 'removed' ? before : after), what: item.catalogue?.label ?? 'Resource', details }), (left, right) => changedResource(left, right, before, after)),
		...compare(before.items, after.items, item => item.id, (kind, item, details) => ({ id: item.id, kind, title: itemTitle(item), what: ITEM_NAMES[item.kind], details }), (left, right) => [...movement(left, right), ...properties(left, right, nothing)]),
		...compare(before.connections, after.connections, item => item.id, (kind, item, details) => ({ id: '', kind, title: line(item), what: 'Connector', details }), (left, right) => properties(left, right, nothing)),
		// A variable can hold a secret under any name, so only its name is told.
		...compare(before.variables, after.variables, item => item.id, (kind, item, details) => ({ id: '', kind, title: item.name, what: 'Variable', details }), (left, right) => same(left, right) ? [] : [{ name: 'Definition', after: 'Changed' }]),
		...compare(before.outputs, after.outputs, item => item.id, (kind, item, details) => ({ id: '', kind, title: item.name, what: 'Output', details }), (left, right) => same(left, right) ? [] : [{ name: 'Definition', after: 'Changed' }]),
	];
	if (before.name !== after.name) {
		changes.push({ id: '', kind: 'changed', title: after.name, what: 'Architecture', details: [detail('Name', before.name, after.name)] });
	}
	const order = { added: 0, removed: 1, changed: 2, moved: 3 };
	return changes.sort((left, right) => order[left.kind] - order[right.kind]);
}

/** "2 added, 1 moved", or what to say when the elements stayed the same. */
export function changeSummary(changes: readonly StepChange[]): string {
	const counts = new Map<StepChange['kind'], number>();
	for (const change of changes) { counts.set(change.kind, (counts.get(change.kind) ?? 0) + 1); }
	return [...counts].map(([kind, count]) => `${count} ${kind}`).join(', ') || 'Only the order, views or line styles changed';
}
