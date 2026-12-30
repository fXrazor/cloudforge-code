/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// One line of a page, wherever it is: a block of the page, of a column or of a toggle, or a single item of a list.
// The marks beside the text and the keys work on lines, so one item of a list can become a heading by itself.

import type { MarkType, Node as PageNode, ResolvedPos } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { calloutKinds, MAX_COLUMNS, type CalloutKind } from '../markdownBlocks.ts';
import { pageSchema } from './pageSchema.ts';

const { nodes } = pageSchema;

export type BlockKind = 'text' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'bullets' | 'numbers' | 'tasks' | 'quote' | 'code' | 'toggle' | CalloutKind;
/** A line and the position right before it. */
export interface Line { readonly pos: number; readonly node: PageNode }

export const isList = (node: PageNode) => node.type === nodes.bullet_list || node.type === nodes.ordered_list;
/** Whether the blocks directly inside this one are lines of their own. */
export const holdsLines = (node: PageNode) => node.type === nodes.doc || node.type === nodes.group || node.type === nodes.column || node.type === nodes.toggle || isList(node);
const sizeOf = (content: readonly PageNode[]) => content.reduce((sum, node) => sum + node.nodeSize, 0);

/** The line a position is in. */
export function lineAt($pos: ResolvedPos): Line | undefined {
	for (let depth = $pos.depth; depth > 0; depth--) { if (holdsLines($pos.node(depth - 1)) && $pos.node(depth).type !== nodes.toggle_title) { return { pos: $pos.before(depth), node: $pos.node(depth) }; } }
	const node = $pos.nodeAfter ?? undefined; return node && holdsLines($pos.parent) ? { pos: $pos.pos, node } : undefined;
}
/** The line the caret is in, when the selection stays inside it. */
export function caretLine(state: EditorState): Line | undefined { const line = lineAt(state.selection.$from); return line && state.selection.to <= line.pos + line.node.nodeSize ? line : undefined; }

export function kindOf(node: PageNode): BlockKind | undefined {
	if (node.type === nodes.paragraph) { return 'text'; } if (node.type === nodes.heading) { return 'h' + node.attrs.level as BlockKind; } if (node.type === nodes.blockquote) { return 'quote'; } if (node.type === nodes.code_block) { return 'code'; } if (node.type === nodes.callout) { return node.attrs.kind; } if (node.type === nodes.toggle) { return 'toggle'; }
	if (node.type === nodes.ordered_list) { return 'numbers'; } if (node.type === nodes.bullet_list) { return node.firstChild?.attrs.done === null ? 'bullets' : 'tasks'; } return undefined;
}
export function kindOfLine(doc: PageNode, { pos, node }: Line): BlockKind | undefined {
	return node.type !== nodes.list_item ? kindOf(node) : node.attrs.done !== null ? 'tasks' : doc.resolve(pos).parent.type === nodes.ordered_list ? 'numbers' : 'bullets';
}

// --- Taking away and putting back -----------------------------------------------------------------------------

/** Takes a line away, and what would be left empty by it: a list without items, or a column without text. */
function remove(tr: Transaction, pos: number): void {
	const node = tr.doc.nodeAt(pos)!; const $pos = tr.doc.resolve(pos); const { parent } = $pos; const end = pos + node.nodeSize;
	if (parent.childCount > (parent.type === nodes.toggle ? 2 : 1)) { tr.delete(pos, end); return; }
	if (isList(parent)) { const above = $pos.node(-1); if (above.type === nodes.list_item) { tr.delete($pos.before(), $pos.after()); } else { remove(tr, $pos.before()); } return; }
	if (parent.type === nodes.group) { remove(tr, $pos.before()); return; }
	if (parent.type === nodes.column) {
		const columns = $pos.node(-1); const from = $pos.before(-1);
		if (columns.childCount > 2) { tr.delete($pos.before(), $pos.after()); } else { tr.replaceWith(from, from + columns.nodeSize, columns.child($pos.index(-1) ? 0 : 1).content); } return;
	}
	tr.replaceWith(pos, end, nodes.paragraph.create());
}
const caretNear = (tr: Transaction, pos: number) => tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(tr.doc.content.size, pos)))));

export function deleteLine(state: EditorState, pos: number): Transaction | undefined {
	if (!state.doc.nodeAt(pos)) { return undefined; } const { tr } = state; remove(tr, pos); return caretNear(tr, pos + 1).scrollIntoView();
}
export function duplicateLine(state: EditorState, pos: number): Transaction | undefined { const node = state.doc.nodeAt(pos); return node ? state.tr.insert(pos + node.nodeSize, node) : undefined; }

/** Past the line before or after it; `Infinity` goes to the end of the list, the column or the page. */
export function moveLine(state: EditorState, pos: number, by: number): Transaction | undefined {
	const node = state.doc.nodeAt(pos); if (!node) { return undefined; }
	const $pos = state.doc.resolve(pos); const { parent } = $pos; const index = $pos.index(); const first = parent.type === nodes.toggle ? 1 : 0; const to = Math.max(first, Math.min(parent.childCount - 1, index + by)); if (to === index) { return undefined; }
	const { tr } = state; const inside = state.selection.from - pos; const held = inside > 0 && inside < node.nodeSize ? inside : 1; const start = $pos.posAtIndex(0);
	tr.delete(pos, pos + node.nodeSize); let at = start; const now = tr.doc.resolve(start).parent; for (let n = 0; n < to; n++) { at += now.child(n).nodeSize; }
	return caretNear(tr.insert(at, node), at + held).scrollIntoView();
}
/** What the keys do: an item moves inside its list, and a list that has nowhere to go inside moves as a whole. */
export function moveCaretLine(state: EditorState, by: number): Transaction | undefined {
	let line = caretLine(state); while (line) { const tr = moveLine(state, line.pos, by); if (tr) { return tr; } const $pos = state.doc.resolve(line.pos); line = $pos.depth ? lineAt(state.doc.resolve($pos.before())) : undefined; if (line && !isList(line.node) && line.node.type !== nodes.list_item) { return undefined; } } return undefined;
}
/** An empty line above or below. A list goes on as a list. */
export function addLine(state: EditorState, pos: number, above = false, text = ''): Transaction | undefined {
	const node = state.doc.nodeAt(pos); if (!node) { return undefined; } const item = node.type === nodes.list_item; const words = nodes.paragraph.create(null, text ? pageSchema.text(text) : null); const at = above ? pos : pos + node.nodeSize;
	const tr = state.tr.insert(at, item ? nodes.list_item.create({ done: node.attrs.done === null ? null : false }, words) : words); return tr.setSelection(TextSelection.create(tr.doc, at + (item ? 2 : 1) + text.length)).scrollIntoView();
}

// --- Another kind ---------------------------------------------------------------------------------------------

/** An item on its own as another kind. What is below it stays below it. */
function itemAs(item: PageNode, kind: BlockKind, turn: (node: PageNode, kind: BlockKind) => PageNode[]): PageNode[] {
	const words = item.firstChild!; const below = item.content.content.slice(1);
	if (kind === 'toggle') { return [nodes.toggle.create({ open: true }, [nodes.toggle_title.create(null, words.content), ...(below.length ? below : [nodes.paragraph.create()])])]; }
	if (kind === 'quote') { return [nodes.blockquote.create(null, [words, ...below])]; } if (Object.hasOwn(calloutKinds, kind)) { return [nodes.callout.create({ kind }, [words, ...below])]; }
	return [...turn(words, kind), ...below];
}
/** A line as another kind. An item of a list leaves the list for it; the items round it stay a list. `turn` does a whole block. */
export function turnLine(state: EditorState, pos: number, kind: BlockKind, turn: (node: PageNode, kind: BlockKind) => PageNode[]): Transaction | undefined {
	const node = state.doc.nodeAt(pos); if (!node) { return undefined; }
	const $pos = state.doc.resolve(pos); const inside = Math.max(0, state.selection.from - pos); const words = Math.max(0, inside - depthOf(node));
	const put = (from: number, to: number, content: readonly PageNode[], first: number) => { const tr = state.tr.replaceWith(from, to, content); const start = from + sizeOf(content.slice(0, first)); return tr.setSelection(TextSelection.near(tr.doc.resolve(start + Math.min(content[first].nodeSize - 1, depthOf(content[first]) + words)), 1)).scrollIntoView(); };
	if (node.type !== nodes.list_item) { const next = turn(node, kind); return $pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, next[0].type) ? put(pos, pos + node.nodeSize, next, 0) : undefined; }
	const list = $pos.parent; const index = $pos.index(); const ordered = list.type === nodes.ordered_list; const wanted = kind === 'numbers'; const asList = kind === 'bullets' || kind === 'numbers' || kind === 'tasks'; const done = kind === 'tasks' ? node.attrs.done ?? false : null;
	if (asList && ordered === wanted) { return state.tr.setNodeMarkup(pos, null, { done }); }
	if (!asList && $pos.node(-1).type === nodes.list_item) { return undefined; }
	const part = (from: number, to: number) => from < to ? [list.type.create(ordered ? { start: list.attrs.start + from } : null, list.content.content.slice(from, to))] : [];
	const before = part(0, index); const middle = asList ? [(wanted ? nodes.ordered_list : nodes.bullet_list).create(null, nodes.list_item.create({ done }, node.content))] : itemAs(node, kind, turn);
	return put($pos.before(), $pos.after(), [...before, ...middle, ...part(index + 1, list.childCount)], before.length);
}
/** How far the text of a block is from its start. */
function depthOf(node: PageNode): number { let depth = 0; for (let at: PageNode | null = node; at; at = at.firstChild) { depth++; if (at.isTextblock) { break; } } return depth; }

/** A colour for the text of a line, without the items below it. */
export function colourLine(state: EditorState, { pos, node }: Line, type: MarkType, colour: string | null): Transaction {
	const from = pos + (node.type === nodes.list_item ? 1 : 0); const to = node.type === nodes.list_item ? from + node.firstChild!.nodeSize : pos + node.nodeSize; return colour ? state.tr.addMark(from, to, type.create({ colour })) : state.tr.removeMark(from, to, type);
}

// --- Columns --------------------------------------------------------------------------------------------------

export const newColumns = (count: number) => nodes.columns.create(null, Array.from({ length: count }, () => nodes.column.create(null, nodes.paragraph.create())));
/** The columns a position is in, and which of them. */
export function columnsAt($pos: ResolvedPos): { readonly pos: number; readonly node: PageNode; readonly index: number } | undefined {
	for (let depth = $pos.depth; depth > 0; depth--) { if ($pos.node(depth).type === nodes.columns) { return { pos: $pos.before(depth), node: $pos.node(depth), index: $pos.index(depth) }; } } return undefined;
}
export const setWidths = (state: EditorState, pos: number, widths: readonly number[]): Transaction => { const { tr } = state; let at = pos + 1; state.doc.nodeAt(pos)!.forEach((column, _offset, index) => { tr.setNodeMarkup(at, null, { width: widths[index] ?? 1 }); at += column.nodeSize; }); return tr; };
export const addColumn = (state: EditorState, pos: number, index: number): Transaction | undefined => { const node = state.doc.nodeAt(pos)!; if (node.childCount >= MAX_COLUMNS) { return undefined; } let at = pos + 1; for (let n = 0; n < index; n++) { at += node.child(n).nodeSize; } const tr = state.tr.insert(at, nodes.column.create(null, nodes.paragraph.create())); return tr.setSelection(TextSelection.create(tr.doc, at + 2)); };
/** The text of all columns below each other again. */
export function stackColumns(state: EditorState, pos: number): Transaction {
	const node = state.doc.nodeAt(pos)!; const content = node.content.content.flatMap(column => column.content.content).filter(block => block.type !== nodes.paragraph || block.content.size); return caretNear(state.tr.replaceWith(pos, pos + node.nodeSize, content.length ? content : nodes.paragraph.create()), pos + 1);
}

// --- Dragging -------------------------------------------------------------------------------------------------

/** Where a dragged line goes: before a position, or beside the block at that position. */
export interface Drop { readonly pos: number; readonly beside?: true }
export function dropLine(state: EditorState, from: number, drop: Drop): Transaction | undefined {
	const node = state.doc.nodeAt(from); if (!node || drop.pos > from && drop.pos < from + node.nodeSize || drop.beside && drop.pos === from) { return undefined; }
	const $from = state.doc.resolve(from); const $to = state.doc.resolve(drop.pos); const alone = node.type === nodes.list_item && (drop.beside || !isList($to.parent)); const moved = alone ? $from.parent.type.create(null, node) : node; const { tr } = state;
	if (!drop.beside) {
		if (drop.pos === from || drop.pos === from + node.nodeSize && !alone) { return undefined; } if (!$to.parent.canReplaceWith($to.index(), $to.index(), moved.type) || moved.type === nodes.columns && $to.depth) { return undefined; }
		tr.insert(drop.pos, moved); remove(tr, tr.mapping.map(from, 1)); const start = drop.pos < from ? drop.pos : Math.max(0, tr.mapping.map(drop.pos, -1)); return caretNear(tr, start + 1);
	}
	const beside = $to.nodeAfter; if (!beside || moved.type === nodes.columns || $to.depth) { return undefined; } const column = nodes.column.create(null, moved);
	if (beside.type === nodes.columns) { if (beside.childCount >= MAX_COLUMNS || from > drop.pos && from < drop.pos + beside.nodeSize && beside.childCount === 2 && state.doc.resolve(from).parent.childCount === 1) { return undefined; } tr.insert(drop.pos + beside.nodeSize - 1, column); }
	else { if (from > drop.pos && from < drop.pos + beside.nodeSize) { return undefined; } tr.replaceWith(drop.pos, drop.pos + beside.nodeSize, nodes.columns.create(null, [nodes.column.create(null, beside), column])); }
	remove(tr, tr.mapping.map(from, 1)); return tr;
}

/** The line under the pointer. The margin beside a line belongs to it. */
export function lineUnder(view: EditorView, x: number, y: number): (Line & { readonly box: DOMRect }) | undefined {
	const look = (node: PageNode, start: number): (Line & { box: DOMRect }) | undefined => {
		let at = start;
		for (let index = 0; index < node.childCount; index++) {
			const child = node.child(index); const pos = at; at += child.nodeSize; if (node.type === nodes.toggle && !index) { continue; }
			const dom = view.nodeDOM(pos); if (!(dom instanceof HTMLElement)) { continue; } const box = dom.getBoundingClientRect(); if (!box.height || y < box.top - 4 || y > box.bottom + 4) { continue; }
			if (child.type === nodes.columns) { let found: (Line & { box: DOMRect }) | undefined; child.forEach((column, offset) => { const side = view.nodeDOM(pos + 1 + offset); if (side instanceof HTMLElement && (!offset || x >= side.getBoundingClientRect().left - 46)) { found = look(column, pos + 2 + offset); } }); return found; }
			if (isList(child)) { const item = look(child, pos + 1); if (item) { return item; } continue; }
			if (child.type === nodes.list_item) { let below = pos + 2 + child.firstChild!.nodeSize - 1; for (let n = 1; n < child.childCount; n++) { const found = look(child.child(n), below + 1); if (found) { return found; } below += child.child(n).nodeSize; } }
			if (child.type === nodes.group || child.type === nodes.toggle && child.attrs.open) { const found = look(child, pos + 1); if (found) { return found; } }
			return { pos, node: child, box };
		}
		return undefined;
	};
	return look(view.state.doc, 0);
}
/** Where a line would land when it is let go here, and where to draw that. */
export function dropUnder(view: EditorView, from: number, x: number, y: number): { readonly drop: Drop; readonly line: { left: number; top: number; width: number; height: number } } | undefined {
	const { doc } = view.state; const dragged = doc.nodeAt(from); if (!dragged) { return undefined; } const all = view.dom.getBoundingClientRect(); let under: Line | undefined = lineUnder(view, x, y);
	if (!under) { let at = 0; for (let index = 0; index < doc.childCount; index++) { const dom = view.nodeDOM(at); if (dom instanceof HTMLElement && dom.offsetHeight) { under = { pos: at, node: doc.child(index) }; if (y < dom.getBoundingClientRect().bottom) { break; } } at += doc.child(index).nodeSize; } } if (!under) { return undefined; }
	const boxOf = (pos: number) => (view.nodeDOM(pos) as HTMLElement).getBoundingClientRect(); const $under = doc.resolve(under.pos); const top = $under.depth ? $under.before(1) : under.pos; const wide = boxOf(top);
	// The right edge of a block, or of a set of columns, takes the line beside it.
	if (x > wide.right - Math.min(90, wide.width * .2) && x < wide.right + 60 && dragged.type !== nodes.columns && dropLine(view.state, from, { pos: top, beside: true })) { return { drop: { pos: top, beside: true }, line: { left: wide.right + 4, top: wide.top, width: 2, height: wide.height } }; }
	// A block does not go inside a list, but above or below it.
	while (dragged.type !== nodes.list_item || dragged.type === nodes.columns && doc.resolve(under.pos).depth) { const $pos = doc.resolve(under.pos); if (!$pos.depth || !(isList($pos.parent) || $pos.parent.type === nodes.list_item || dragged.type === nodes.columns)) { break; } under = { pos: $pos.before(), node: $pos.parent }; }
	const box = boxOf(under.pos); const below = y > box.top + box.height / 2; return { drop: { pos: below ? under.pos + under.node.nodeSize : under.pos }, line: { left: Math.max(all.left, box.left), top: below ? box.bottom : box.top, width: box.width, height: 2 } };
}
