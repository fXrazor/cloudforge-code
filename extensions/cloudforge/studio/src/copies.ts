/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// A block with `count = 5` or `for_each` is one block and five machines. The canvas draws the five: the first where the
// block is, the others below it, each with its own name. One block stays one element, so it is moved, opened and changed
// as one, and no copy has a place of its own to keep.

import type { Architecture, Resource } from './model.ts';
import { hclValue, type HclValue } from './hclValue.ts';
import { nameExpression, resourceTitle } from './resourceNaming.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import type { VariableDefinition } from './variables.ts';

type Variables = Pick<Architecture, 'variables'> | undefined;

export interface Copies {
	/** How many there are; undefined when that is only known after a plan. */
	readonly total?: number;
	/** What tells them apart, in Terraform's order: 0, 1, 2 for `count`, the keys for `for_each`. At most `SHOWN`. */
	readonly keys: readonly (number | string)[];
	/** `each.value` of each key. */
	readonly values: readonly HclValue[];
}

/** More than this are not drawn one by one: the first ones are, and the last place says how many more there are. */
export const SHOWN = 12;
/** So many stand under each other before the next column starts. */
export const IN_COLUMN = 5;
/** From one copy to the next: across, a cell of the layout; down, the icon and room for its two-line name. */
export const COPY_STEP = { across: 156, label: 56 } as const;

const known = new WeakMap<Resource, { readonly variables: readonly VariableDefinition[] | undefined; readonly copies: Copies | undefined }>();

/** The copies of a block that repeats; undefined for a block that is one thing, also when it says `count = 1`. */
export function copiesOf(resource: Resource, architecture: Variables): Copies | undefined {
	if (!resource.meta?.count && !resource.meta?.forEach) { return undefined; }
	const variables = architecture?.variables; const before = known.get(resource);
	if (before && before.variables === variables) { return before.copies; }
	const copies = readCopies(resource.meta, variables);
	known.set(resource, { variables, copies });
	return copies;
}

function readCopies(meta: NonNullable<Resource['meta']>, variables: readonly VariableDefinition[] | undefined): Copies | undefined {
	const unknown: Copies = { keys: [], values: [] };
	if (meta.count) {
		const value = hclValue(meta.count, { variables }); const total = typeof value === 'string' ? Number(value) : value;
		if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) { return unknown; }
		return total === 1 ? undefined : { total, keys: Array.from({ length: Math.min(total, SHOWN) }, (_, index) => index), values: [] };
	}
	const value = hclValue(meta.forEach!, { variables });
	const entries = Array.isArray(value) ? value.map(item => [item, item] as const) : value && typeof value === 'object' ? Object.entries(value) : undefined;
	if (!entries || entries.some(([key]) => typeof key !== 'string')) { return unknown; }
	// Terraform goes through a set and a map in the order of the keys.
	const sorted = (entries as (readonly [string, HclValue])[]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).slice(0, SHOWN);
	return { total: entries.length, keys: sorted.map(([key]) => key), values: sorted.map(([, item]) => item) };
}

/** The name each drawn copy gets in the cloud, or its key when that is only known after a plan. */
export function copyNames(resource: Resource, architecture: Variables): string[] {
	const copies = copiesOf(resource, architecture); if (!copies) { return []; }
	const variables = architecture?.variables; const expression = nameExpression(resource, variables);
	const title = resourceTitle(resource, architecture);
	const names = copies.keys.map((key, index) => {
		const scope: Record<string, HclValue> = typeof key === 'number' ? { count: { index: key } } : { each: { key, value: copies.values[index] ?? key } };
		const value = expression ? hclValue(expression, { variables, names: scope }) : undefined;
		return typeof value === 'string' && value.trim() ? value.trim() : undefined;
	});
	// The same name for every copy says nothing about which one it is.
	const useful = !resource.label?.trim() && names.every(Boolean) && new Set(names).size === names.length;
	return copies.keys.map((key, index) => useful ? names[index]! : `${expression ? terraformIdentifier(resource) : title}[${typeof key === 'number' ? key : JSON.stringify(key)}]`);
}

/** Where the drawn copies stand, measured from the first, column by column. Lines that go from left to right then run beside each other. */
export function copyPlaces(copies: Copies | undefined, icon: number): { x: number; y: number }[] {
	const count = copies?.keys.length ?? 0; if (count < 2) { return [{ x: 0, y: 0 }]; }
	const rows = Math.ceil(count / Math.ceil(count / IN_COLUMN)); const across = Math.max(COPY_STEP.across, icon + 108); const down = icon + COPY_STEP.label;
	return copies!.keys.map((_, index) => ({ x: Math.floor(index / rows) * across, y: index % rows * down }));
}

/** How far the copies reach beyond the icon of the block, to the right and down. */
export function copiesReach(resource: Resource, architecture: Variables, icon: number): { x: number; y: number } {
	const places = copyPlaces(copiesOf(resource, architecture), icon);
	return { x: Math.max(...places.map(place => place.x)), y: Math.max(...places.map(place => place.y)) };
}

/** `×5`, or `×n` while the number is not known: what stands beside the name of a block that repeats. */
export function copiesText(copies: Copies | undefined): string | undefined { return copies && '×' + (copies.total ?? 'n'); }

/** What a node draws: a name and a place per copy, and the number. Two of these with the same `text`, names and places look the same. */
export interface CopiesView { readonly text: string; readonly title: string; readonly copies: readonly { readonly name: string; readonly x: number; readonly y: number }[]; readonly none: boolean }
export function copiesView(resource: Resource, architecture: Variables, icon: number): CopiesView | undefined {
	const copies = copiesOf(resource, architecture); if (!copies) { return undefined; }
	const names = copyNames(resource, architecture); const places = copyPlaces(copies, icon);
	return { text: copiesText(copies)!, title: copiesSentence(copies), copies: names.length > 1 ? names.map((name, index) => ({ name, ...places[index] })) : [], none: copies.total === 0 };
}
export const sameCopies = (a: CopiesView | undefined, b: CopiesView | undefined) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** In a sentence, for a tooltip, a screen reader and an agent. */
export function copiesSentence(copies: Copies): string {
	return copies.total === undefined ? 'Repeats. How many there are is only known after a plan.' : copies.total === 0 ? 'None are made: the number is 0.' : `${copies.total} copies of this block${copies.total > copies.keys.length ? `, ${copies.keys.length} are drawn` : ''}.`;
}
