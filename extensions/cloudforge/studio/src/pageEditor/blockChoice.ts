/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Blocks that are chosen as a whole, which is something else than text that is selected: the bar at the bottom and the
// block menu are about them. One line is held here; several blocks are simply a selection that runs over them.

import type { MarkType, Node as PageNode } from 'prosemirror-model';
import { NodeSelection, Plugin, PluginKey, TextSelection, type Command, type EditorState, type Selection, type Transaction } from 'prosemirror-state';
import { liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { isInTable } from 'prosemirror-tables';
import { AddMarkStep, RemoveMarkStep } from 'prosemirror-transform';
import type { Paint } from '../pageColours.ts';
import { caretLine, holdsLines, isList, lineAt } from './pageLines.ts';
import { pageSchema } from './pageSchema.ts';

const { marks, nodes } = pageSchema;

// --- Choosing -------------------------------------------------------------------------------------------------

const key = new PluginKey<number | null>('chosenBlock');
/** Holds the position of the chosen line. Colours and the like leave it chosen; typing or a click elsewhere does not. */
export const chosenBlock = new Plugin<number | null>({
	key,
	state: { init: () => null, apply: (tr, held) => {
		const next = tr.getMeta(key) as number | null | undefined; if (next !== undefined) { return next; } if (held === null || tr.selectionSet && !tr.docChanged) { return null; }
		if (!tr.docChanged) { return held; } if (tr.steps.every(step => step instanceof AddMarkStep || step instanceof RemoveMarkStep)) { return held; }
		// What the page tidies up by itself comes right after an edit that has already said what is chosen.
		if (!tr.getMeta('appendedTransaction')) { return null; } const { pos, deletedAfter } = tr.mapping.mapResult(held); return deletedAfter ? null : pos;
	} }
});
export const chosenPos = (state: EditorState): number | undefined => { const pos = key.getState(state); return pos === null || pos === undefined || !state.doc.nodeAt(pos) ? undefined : pos; };
export const chooseNothing = (tr: Transaction): Transaction => tr.setMeta(key, null);

/** All the text of a block, or the block itself when it holds none. */
function wholeOf(doc: PageNode, pos: number): Selection {
	const node = doc.nodeAt(pos)!; if (node.isAtom && !node.isTextblock) { return NodeSelection.create(doc, pos); } if (node.type === nodes.table) { return TextSelection.near(doc.resolve(pos + 1)); }
	const own = node.type === nodes.list_item ? node.firstChild!.nodeSize : node.nodeSize - 1; return TextSelection.between(doc.resolve(pos + 1), doc.resolve(Math.max(pos + 1, pos + own)));
}
/** Chooses one line: a block, or an item of a list. */
export const chooseLine = (tr: Transaction, pos: number): Transaction => tr.setSelection(wholeOf(tr.doc, pos)).setMeta(key, pos);

const blockStart = (doc: PageNode, index: number) => { let pos = 0; for (let at = 0; at < index; at++) { pos += doc.child(at).nodeSize; } return pos; };
/** Chooses blocks of the page. The selection starts at `anchor` and ends at `head`, which may be the one above. */
export function chooseBlocks(tr: Transaction, anchor: number, head: number): Transaction {
	const { doc } = tr; if (anchor === head) { return chooseLine(tr, blockStart(doc, anchor)); }
	const start = (index: number) => doc.resolve(blockStart(doc, index) + 1); const end = (index: number) => { const from = blockStart(doc, index); return doc.resolve(Math.max(from + 1, from + doc.child(index).nodeSize - 1)); };
	return tr.setSelection(anchor < head ? TextSelection.between(start(anchor), end(head)) : TextSelection.between(end(anchor), start(head))).setMeta(key, null);
}
/** One block more or less at the end that moves. */
export function stretchChoice(state: EditorState, by: -1 | 1): Transaction | undefined {
	const { $anchor, $head } = state.selection; const anchor = $anchor.index(0); const head = $head.index(0) + by; return head < 0 || head >= state.doc.childCount ? undefined : chooseBlocks(state.tr, anchor, head).scrollIntoView();
}
/** Keeps what an edit was about chosen, wherever it went and whatever it became. */
export function keepChosen(tr: Transaction, before: { readonly pos: number; readonly node: PageNode; readonly several: boolean }): Transaction {
	if (before.several) { const { $from, $to } = tr.selection; return chooseBlocks(tr, $from.index(0), Math.min($to.index(0), tr.doc.childCount - 1)); }
	let found: number | undefined; tr.doc.descendants((node, pos) => { if (found === undefined && node === before.node) { found = pos; } return found === undefined && !node.isTextblock; });
	if (found === undefined && before.node.type === nodes.list_item) { found = lineAt(tr.selection.$from)?.pos; } found ??= before.pos; const node = tr.doc.nodeAt(found); if (!node) { return chooseNothing(tr); }
	return chooseLine(tr, isList(node) && node.childCount === 1 ? found + 1 : found);
}
/** The line before or after this one, in the order they are read. `seen` leaves out what is folded away. */
export function nextLine(doc: PageNode, pos: number, by: -1 | 1, seen: (pos: number) => boolean = () => true): number | undefined {
	const all: number[] = []; doc.descendants((node, at, parent) => { if (holdsLines(parent!) && node.type !== nodes.toggle_title && !isList(node) && node.type !== nodes.columns && (at === pos || seen(at))) { all.push(at); } return !node.isTextblock && node.type !== nodes.table; });
	return all[all.indexOf(pos) + by];
}

// --- Groups ---------------------------------------------------------------------------------------------------

/** The group a position is in, the nearest one. */
export function groupAt(doc: PageNode, pos: number): number | undefined { const $pos = doc.resolve(pos); for (let depth = $pos.depth; depth > 0; depth--) { if ($pos.node(depth).type === nodes.group) { return $pos.before(depth); } } return undefined; }
/** Puts the blocks between two positions in a group. An item of a list takes its whole list along. */
export function groupBlocks(state: EditorState, from: number, to: number): Transaction | undefined {
	let $from = state.doc.resolve(from); let $to = state.doc.resolve(to); while ($from.depth && (isList($from.parent) || $from.parent.type === nodes.list_item)) { $to = state.doc.resolve($from.after()); $from = state.doc.resolve($from.before()); }
	if (!$from.sameParent($to) || $from.pos >= $to.pos) { return undefined; } const content = $from.parent.content.cut($from.parentOffset, $to.parentOffset); if (!$from.parent.canReplaceWith($from.index(), $to.index(), nodes.group)) { return undefined; }
	return chooseLine(state.tr.replaceWith($from.pos, $to.pos, nodes.group.create(null, content)), $from.pos).scrollIntoView();
}
export function ungroup(state: EditorState, pos: number): Transaction | undefined {
	const group = state.doc.nodeAt(pos); if (group?.type !== nodes.group) { return undefined; } const tr = state.tr.replaceWith(pos, pos + group.nodeSize, group.content); const $pos = tr.doc.resolve(pos);
	return $pos.depth ? chooseLine(tr, pos) : chooseBlocks(tr, $pos.index(), $pos.index() + group.childCount - 1);
}

// --- The look of text -----------------------------------------------------------------------------------------

/** Whether all text here looks like this. A colour has to be this colour. */
export function hasLook(doc: PageNode, from: number, to: number, type: MarkType, colour?: string): boolean {
	let text = false; let all = true; doc.nodesBetween(from, to, (node, _pos, parent) => { if (node.isInline && parent!.type.allowsMarkType(type)) { text = true; const mark = type.isInSet(node.marks); all &&= !!mark && (colour === undefined || mark.attrs.colour === colour); } return all; }); return text && all;
}
/** The colour of all text here: `null` when none of it has one, nothing when it differs. */
export function colourHere(doc: PageNode, from: number, to: number, type: MarkType): string | null | undefined {
	const found = new Set<string | null>(); doc.nodesBetween(from, to, (node, _pos, parent) => { if (node.isInline && parent!.type.allowsMarkType(type)) { found.add(type.isInSet(node.marks)?.attrs.colour ?? null); } }); return found.size > 1 ? undefined : [...found][0] ?? null;
}
/** Gives text a look, or takes it off when all of it has that look already. */
export function toggleLook(state: EditorState, from: number, to: number, type: MarkType): Transaction { return hasLook(state.doc, from, to, type) ? state.tr.removeMark(from, to, type) : state.tr.addMark(from, to, type.create()); }
/** Colours the selected text, or what is typed next. With `flip` the same colour a second time takes it off. */
export function paintText(state: EditorState, { on, colour }: { readonly on: Paint['on']; readonly colour: string | null }, flip = false): Transaction {
	const type = on === 'text' ? marks.colour : marks.highlight; const { from, to, empty, $from } = state.selection; const { tr } = state;
	if (empty) { const held = type.isInSet(state.storedMarks ?? $from.marks())?.attrs.colour; return !colour || flip && held === colour ? tr.removeStoredMark(type) : tr.addStoredMark(type.create({ colour })); }
	return !colour || flip && hasLook(state.doc, from, to, type, colour) ? tr.removeMark(from, to, type) : tr.addMark(from, to, type.create({ colour }));
}

// --- Further in and out ---------------------------------------------------------------------------------------

/** An item goes below the one above it. A plain line becomes an item, of the list above it when there is one. */
export const indent: Command = (state, dispatch) => {
	if (isInTable(state)) { return false; } const line = caretLine(state); if (line?.node.type !== nodes.paragraph) { return sinkListItem(nodes.list_item)(state, dispatch); }
	const above = state.doc.resolve(line.pos).nodeBefore; const joins = !!above && isList(above); const list = joins ? above.type : nodes.bullet_list; const done = joins && above.lastChild!.attrs.done !== null ? false : null; const { anchor, head } = state.selection;
	const $pos = state.doc.resolve(line.pos); if (!$pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, list)) { return false; } if (!dispatch) { return true; }
	const tr = state.tr.replaceWith(line.pos, line.pos + line.node.nodeSize, list.create(null, nodes.list_item.create({ done }, line.node))); tr.setSelection(TextSelection.create(tr.doc, anchor + 2, head + 2)); if (joins) { tr.join(line.pos); } dispatch(tr.scrollIntoView()); return true;
};
export const outdent: Command = (state, dispatch) => !isInTable(state) && liftListItem(nodes.list_item)(state, dispatch);

// --- What is in the blocks ------------------------------------------------------------------------------------

const picture = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:[\uFE0F\u20E3]|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*\s?/u;
/** An emoji in front of each block, in place of the one it has. Without a sign it goes away. */
export function emojiBlocks(state: EditorState, starts: readonly number[], sign?: string): Transaction | undefined {
	const { tr } = state; for (const pos of [...starts].reverse()) {
		let at = pos; let node = state.doc.nodeAt(pos); while (node && !node.isTextblock && node.type !== nodes.table) { at++; node = node.firstChild; } if (!node?.isTextblock || node.type === nodes.code_block) { continue; }
		const old = picture.exec(node.firstChild?.text ?? '')?.[0].length ?? 0; if (sign) { tr.insertText(sign + ' ', at + 1, at + 1 + old); } else if (old) { tr.delete(at + 1, at + 1 + old); }
	}
	return tr.docChanged ? tr : undefined;
}
export interface Counts { readonly words: number; readonly characters: number; readonly sentences: number }
export function countText(text: string): Counts {
	const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_.-]*/gu)?.length ?? 0; return { words, characters: [...text.replace(/\s+/g, ' ').trim()].length, sentences: text.split(/[.!?…]+(?=\s|$)|\n+/).filter(part => /[\p{L}\p{N}]/u.test(part)).length };
}
