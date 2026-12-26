/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Notes in the way of a Zettelkasten: a quick (fleeting) note becomes one idea in its own words (a permanent note),
// which continues another one. The numbers follow Luhmann: 1, 1a, 1a1, 1b, 2. A number is a name to refer to and
// never changes; which note continues which is a link in the page, so it survives renaming and two equal numbers.

import type { PageSummary } from './pageLibrary.ts';
import { propertyOf } from './pageModel.ts';
import { linkedName, valueText } from './pageViews.ts';

export const isNote = (type: string) => ['fleeting', 'literature', 'permanent', 'index'].includes(type);
export const numberOf = (page: Pick<PageSummary, 'properties'>) => valueText(propertyOf(page, 'id')).trim();

const split = (number: string): string[] => /^\d+(?:[a-z]+\d+)*[a-z]*$/i.test(number) ? number.toLowerCase().match(/\d+|[a-z]+/g)! : [];
/** a, b … z, aa, ab as 1, 2 … 26, 27, 28. */
const count = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 96, 0);
function letters(value: number): string { let text = ''; for (let left = value; left > 0; left = Math.floor((left - 1) / 26)) { text = String.fromCharCode(97 + (left - 1) % 26) + text; } return text; }
const worth = (part: string) => /^\d/.test(part) ? Number(part) : count(part);

/** 2 before 10, and 1a before 1a1 before 1b. Notes without a number come last. */
export function byNumber(a: PageSummary, b: PageSummary): number {
	const one = split(numberOf(a)); const two = split(numberOf(b)); if (!one.length || !two.length) { return Number(!one.length) - Number(!two.length) || a.title.localeCompare(b.title, undefined, { numeric: true }); }
	for (let at = 0; at < Math.min(one.length, two.length); at++) { const by = worth(one[at]) - worth(two[at]); if (by) { return by; } } return one.length - two.length || a.title.localeCompare(b.title, undefined, { numeric: true });
}

/** Longer numbers are dates from another tool, such as 202612251200. Counting on from those would make no sense. */
const LONGEST = 6;
/** The first number that is free below another one, or at the top when there is none. */
export function nextNumber(numbers: Iterable<string>, below = ''): string {
	const above = split(below); let most = 0;
	for (const number of numbers) { const parts = split(number); if (parts.length === above.length + 1 && above.every((part, at) => part === parts[at]) && (above.length || parts[0].length <= LONGEST)) { most = Math.max(most, worth(parts.at(-1)!)); } }
	return above.join('') + (above.length % 2 ? letters(most + 1) : String(most + 1));
}

export interface NoteNode { readonly page: PageSummary; readonly parent?: NoteNode; readonly children: readonly NoteNode[] }
/** The permanent notes, each below the note it continues. A note that says nothing about that goes by its number. */
export function noteTree(pages: readonly PageSummary[], find: (name: string, from: string) => PageSummary | undefined): { readonly top: readonly NoteNode[]; readonly byPath: ReadonlyMap<string, NoteNode> } {
	const notes = pages.filter(page => page.type === 'permanent').sort(byNumber); const nodes = new Map(notes.map(page => [page.path, { page, parent: undefined as NoteNode | undefined, children: [] as NoteNode[] }]));
	const numbered = new Map<string, string>(); for (const page of notes) { const number = split(numberOf(page)).join(''); if (number && !numbered.has(number)) { numbered.set(number, page.path); } }
	const top: NoteNode[] = [];
	for (const page of notes) {
		const node = nodes.get(page.path)!; const follows = linkedName(valueText(propertyOf(page, 'follows'))); const path = follows ? find(follows, page.path)?.path : numbered.get(split(numberOf(page)).slice(0, -1).join('')); const parent = path === undefined ? undefined : nodes.get(path);
		// Notes that continue each other in a circle: the last one that closes it starts at the top.
		let above: NoteNode | undefined = parent; while (above && above !== node) { above = above.parent; }
		if (parent && !above) { node.parent = parent; parent.children.push(node); } else { top.push(node); }
	}
	return { top, byPath: nodes };
}

export interface NoteBox { readonly inbox: readonly PageSummary[]; readonly index: readonly PageSummary[]; readonly literature: readonly PageSummary[]; /** Permanent notes with no link to or from another page: nobody will come across them again. */ readonly loose: readonly PageSummary[] }
export function noteBox(pages: readonly PageSummary[]): NoteBox {
	const linked = new Set(pages.flatMap(page => page.links)); const of = (type: string) => pages.filter(page => page.type === type);
	return { inbox: of('fleeting').sort((a, b) => b.updated - a.updated), index: of('index'), literature: of('literature'), loose: of('permanent').filter(page => !page.links.length && !linked.has(page.path)) };
}

/** What a new note starts with when it is written from another one. */
export function noteFrom(page: Pick<PageSummary, 'type' | 'path'>, link: string): Readonly<Record<string, string>> { return page.type === 'permanent' ? { follows: link } : { from: link }; }
