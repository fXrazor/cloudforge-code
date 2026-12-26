/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What can be done with whole blocks besides changing them: a tag on each, or a page of their own.

import type { Node as PageNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { pagePart, type PagePart } from './pageHelp.ts';
import { blockAt } from './pagePlugins.ts';
import { pageMarkdown, pageSchema } from './pageSchema.ts';

const { marks, nodes } = pageSchema;

// --- Tags -----------------------------------------------------------------------------------------------------

/** A tag the way the documents find it in a text, or nothing when no tag can be made of it. */
export function tagName(text: string): string | undefined { const name = text.trim().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_/-]/gu, '').slice(0, 60); return /^\p{L}/u.test(name) ? name : undefined; }
const holdsTag = (text: string, tag: string) => text.split(/\s+/).some(word => word.toLowerCase() === '#' + tag.toLowerCase());
/** Where the last line of text in a block ends. Code, tables and drawings take no tag. */
function endOfText(node: PageNode, pos: number): number | undefined {
	if (node.isTextblock) { return node.type === nodes.code_block ? undefined : pos + node.nodeSize - 1; }
	const last = node.lastChild; return node.type === nodes.table || !last ? undefined : endOfText(last, pos + node.nodeSize - 1 - last.nodeSize);
}
/** Puts a tag behind each of these blocks, not behind a heading as long as there is other text, or takes it off when they all have it. */
export function tagBlocks(state: EditorState, first: number, last: number, tag: string): Transaction | undefined {
	const all = Array.from({ length: last - first + 1 }, (_, at) => blockAt(state.doc, first + at)).flatMap(block => { const end = block && endOfText(block.node, block.pos); return end === undefined ? [] : [{ end, text: state.doc.resolve(end).parent }]; });
	const words = all.filter(({ text }) => text.type !== nodes.heading); const spots = words.length ? words : all; if (!spots.length) { return undefined; } const { tr } = state; const without = spots.filter(({ text }) => !holdsTag(text.textContent, tag));
	for (const { end, text } of [...without.length ? without : spots].reverse()) {
		if (without.length) { tr.insert(end, pageSchema.text((text.content.size && !/\s$/.test(text.textContent) ? ' ' : '') + '#' + tag)); continue; }
		const start = end - text.content.size; text.descendants((node, offset) => { const at = node.isText ? node.text!.toLowerCase().search(new RegExp('(^|\\s)#' + tag.replace(/[/-]/g, '\\$&').toLowerCase() + '(?=\\s|$)', 'u')) : -1; if (at >= 0) { tr.delete(start + offset + at, start + offset + at + tag.length + (node.text![at] === '#' ? 1 : 2)); } });
	}
	return tr;
}
/** The tags in the text of a page, most used first. */
export function tagsIn(text: string): string[] { const count = new Map<string, number>(); for (const [, tag] of text.matchAll(/(?:^|\s)#(\p{L}[\p{L}\p{N}_/-]{0,59})/gu)) { count.set(tag, (count.get(tag) ?? 0) + 1); } return [...count].sort((a, b) => b[1] - a[1]).map(([tag]) => tag); }

// --- A page of their own --------------------------------------------------------------------------------------

/** Whole blocks as a page: a heading or a short first line becomes the title. */
export function asPage(state: EditorState, from: number, to: number): { readonly part: PagePart; readonly title: string; readonly body: string } | undefined {
	const part = pagePart(state, { from, to }); if (part.kind === 'nothing' || !part.markdown.trim()) { return undefined; }
	const blocks: PageNode[] = []; state.doc.nodesBetween(from, to, node => { blocks.push(node); return false; }); const [first, ...rest] = blocks; const named = first.type === nodes.heading;
	const words = (first.isTextblock ? first : first.firstChild?.isTextblock ? first.firstChild : first).textBetween(0, (first.isTextblock ? first : first.firstChild?.isTextblock ? first.firstChild : first).content.size, ' ', ' ').replace(/(^|\s)#\p{L}[\p{L}\p{N}_/-]*/gu, '$1').replace(/\s+/g, ' ').trim();
	const title = words.length <= 80 ? words : words.slice(0, 80).replace(/\s\S*$/, '') + '…'; return { part, title: title || 'Untitled', body: named ? pageMarkdown(nodes.doc.create(null, rest.length ? rest : [nodes.paragraph.create()])) : part.markdown };
}
/** Leaves a link where the blocks were. */
export function linkInstead(state: EditorState, part: Pick<PagePart, 'from' | 'to'>, title: string, ref: string): Transaction {
	return state.tr.replaceWith(part.from, part.to, nodes.paragraph.create(null, pageSchema.text(title, [marks.link.create({ href: '#' + ref })]))).scrollIntoView();
}
