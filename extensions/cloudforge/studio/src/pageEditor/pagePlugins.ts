/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { baseKeymap, chainCommands, exitCode, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type MarkType, type Node as PageNode } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view';
import { codeLanguages, codeTokens } from '../codeTokens.ts';
import { calloutKinds, readPage, rowCells, safeLink, writeText, type CalloutKind } from '../markdownBlocks.ts';
import { cellNode, pageMarkdown, pageNodes, pageSchema, runsOf, tableGrid } from './pageSchema.ts';
import { cellStart, tableTransaction } from './tableEdits.ts';

const { nodes, marks } = pageSchema;

// --- Blocks ---------------------------------------------------------------------------------------------------

/** The block of the page the caret is in: its position, its node and its number. */
export function currentBlock(state: EditorState): { pos: number; node: PageNode; index: number } | undefined {
	const { $from } = state.selection; const index = $from.index(0); const node = state.doc.maybeChild(index);
	return node ? { pos: $from.posAtIndex(index, 0), node, index } : undefined;
}
export function blockAt(doc: PageNode, index: number): { pos: number; node: PageNode } | undefined {
	const node = doc.maybeChild(index); if (!node) { return undefined; }
	let pos = 0; for (let at = 0; at < index; at++) { pos += doc.child(at).nodeSize; } return { pos, node };
}
export function moveBlock(state: EditorState, index: number, to: number): Transaction | undefined {
	const block = blockAt(state.doc, index); if (!block || to === index || to < 0 || to >= state.doc.childCount) { return undefined; }
	const inside = state.selection.from - block.pos; const tr = state.tr.delete(block.pos, block.pos + block.node.nodeSize);
	let at = 0; for (let n = 0; n < to; n++) { at += tr.doc.child(n).nodeSize; }
	tr.insert(at, block.node);
	if (inside >= 0 && inside < block.node.nodeSize) { tr.setSelection(TextSelection.near(tr.doc.resolve(at + inside))); }
	return tr.scrollIntoView();
}
const moveBy = (by: number): Command => (state, dispatch) => { const block = currentBlock(state); const tr = block && moveBlock(state, block.index, block.index + by); if (!tr) { return false; } dispatch?.(tr); return true; };
export function duplicateBlock(state: EditorState, index: number): Transaction | undefined { const block = blockAt(state.doc, index); return block && state.tr.insert(block.pos + block.node.nodeSize, block.node); }
export function deleteBlock(state: EditorState, index: number): Transaction | undefined {
	const block = blockAt(state.doc, index); if (!block) { return undefined; }
	return state.doc.childCount === 1 ? state.tr.replaceWith(0, state.doc.content.size, nodes.paragraph.create()) : state.tr.delete(block.pos, block.pos + block.node.nodeSize);
}

/** The lines of text in a block, whatever kind it is. */
function linesOf(node: PageNode): PageNode[] {
	if (node.type === nodes.code_block) { return node.textContent.split('\n').map(line => nodes.paragraph.create(null, line ? pageSchema.text(line) : null)); }
	if (node.type === nodes.table) { return tableGrid(node).map(row => nodes.paragraph.create(null, row.flatMap((cell, x) => [...(x ? [pageSchema.text(' · ')] : []), ...cell.firstChild?.content.content ?? []]))); }
	if (node.isTextblock) { return [nodes.paragraph.create(null, node.content)]; }
	const out: PageNode[] = []; node.forEach(child => { out.push(...linesOf(child)); }); return out;
}
export type BlockKind = 'text' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'bullets' | 'numbers' | 'tasks' | 'quote' | 'code' | CalloutKind;
export function kindOf(node: PageNode): BlockKind | undefined {
	if (node.type === nodes.paragraph) { return 'text'; } if (node.type === nodes.heading) { return 'h' + node.attrs.level as BlockKind; } if (node.type === nodes.blockquote) { return 'quote'; } if (node.type === nodes.code_block) { return 'code'; } if (node.type === nodes.callout) { return node.attrs.kind; }
	if (node.type === nodes.ordered_list) { return 'numbers'; } if (node.type === nodes.bullet_list) { return node.firstChild?.attrs.done === null ? 'bullets' : 'tasks'; } return undefined;
}
/** One block as another kind. Every line of its text is kept. */
export function turnInto(node: PageNode, kind: BlockKind): PageNode[] {
	const lines = linesOf(node); const whole = node.type === nodes.blockquote || node.type === nodes.callout ? node.content.content : [node];
	if (kind === 'text') { return node.type === nodes.blockquote || node.type === nodes.callout ? [...whole] : lines; }
	if (kind[0] === 'h' && kind.length === 2) { return lines.map(line => nodes.heading.create({ level: Number(kind[1]) }, line.content)); }
	if (kind === 'code') { return [nodes.code_block.create(null, lines.some(line => line.content.size) ? pageSchema.text(lines.map(line => line.textBetween(0, line.content.size, '\n', '\n')).join('\n') || ' ') : null)]; }
	if (kind === 'bullets' || kind === 'numbers' || kind === 'tasks') { return [(kind === 'numbers' ? nodes.ordered_list : nodes.bullet_list).create(null, lines.map(line => nodes.list_item.create({ done: kind === 'tasks' ? false : null }, line)))]; }
	return [kind === 'quote' ? nodes.blockquote.create(null, whole) : nodes.callout.create({ kind }, whole)];
}
export function turnBlock(state: EditorState, index: number, kind: BlockKind): Transaction | undefined {
	const block = blockAt(state.doc, index); if (!block) { return undefined; }
	const inside = state.selection.from - block.pos; const next = turnInto(block.node, kind); const tr = state.tr.replaceWith(block.pos, block.pos + block.node.nodeSize, next); const size = next.reduce((sum, node) => sum + node.nodeSize, 0);
	// The text sits deeper in a list or a quote than on a line of its own.
	const depth = (node: PageNode) => { let levels = 0; for (let at: PageNode | null = node; at && !at.isTextblock; at = at.firstChild) { levels++; } return levels; };
	return tr.setSelection(TextSelection.near(tr.doc.resolve(block.pos + Math.max(1, Math.min(size - 1, inside + depth(next[0]) - depth(block.node)))), 1)).scrollIntoView();
}
/** Puts blocks where the caret is: in place of an empty line, or else below the block. */
export function insertBlocks(state: EditorState, content: readonly PageNode[]): Transaction {
	const { $from } = state.selection; const empty = $from.parent.type === nodes.paragraph && !$from.parent.content.size && $from.depth > 0 && $from.node(-1).type !== nodes.list_item && !/cell/.test($from.node(-1).type.name);
	const depth = empty ? $from.depth : 1; const from = empty ? $from.before(depth) : $from.after(1); const to = $from.after(depth);
	const last = content.at(-1)!; const tail = last.isTextblock ? [] : to === state.doc.content.size ? [nodes.paragraph.create()] : [];
	const tr = state.tr.replaceWith(from, to, [...content, ...tail]);
	// The caret goes to the first place to type in what was added.
	return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, from + (content[0].isAtom ? content[0].nodeSize : 1))))).scrollIntoView();
}

// --- Typing ---------------------------------------------------------------------------------------------------

const markRule = (match: RegExp, type: MarkType, attrs?: Record<string, string>) => new InputRule(match, (state, found, from, to) => {
	const text = found.at(-1)!; const start = from + found[0].indexOf(found[1]); if (state.doc.rangeHasMark(start, to, marks.code)) { return null; }
	return state.tr.replaceWith(start, to, pageSchema.text(text, type.create(attrs).addToSet(state.doc.resolve(start).marks()))).removeStoredMark(type);
});
const rules = inputRules({ rules: [
	markRule(/(?:^|[^*\\])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, marks.bold), markRule(/(?:^|[^*\\])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, marks.italic), markRule(/(?:^|[^~\\])(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, marks.strike),
	markRule(/(?:^|[^=\\])(==([^=\s](?:[^=]*[^=\s])?)==)$/, marks.highlight, { colour: 'yellow' }), markRule(/(?:^|[^`\\])(`([^`]+)`)$/, marks.code),
	new InputRule(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/, (state, found, from, to) => state.tr.replaceWith(from, to, pageSchema.text(found[1], [marks.link.create({ href: found[2] })]))),
	textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, found => ({ level: found[1].length })), textblockTypeInputRule(/^```([a-z]*)\s$/, nodes.code_block, found => ({ language: found[1] })),
	new InputRule(/^\[([ xX]?)\]\s$/, (state, found, from, to) => { const { $from } = state.selection; const item = $from.node(-1); const done = /x/i.test(found[1]);
		if (item.type === nodes.list_item) { return state.tr.delete(from, to).setNodeMarkup($from.before(-1), null, { done }); }
		const tr = state.tr.delete(from, to); const range = tr.selection.$from.blockRange(); return range && item.type !== nodes.table_cell && item.type !== nodes.table_header ? tr.wrap(range, [{ type: nodes.bullet_list }, { type: nodes.list_item, attrs: { done } }]) : null; }),
	wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list), wrappingInputRule(/^(\d+)[.)]\s$/, nodes.ordered_list, found => ({ start: Number(found[1]) }), (found, node) => node.childCount + node.attrs.start === Number(found[1])), wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
	new InputRule(/^(?:---|\*\*\*)$/, (state, _found, from, to) => { const { $from } = state.selection; if ($from.depth !== 1) { return null; } const tr = state.tr.replaceWith(from - 1, to + 1, [nodes.horizontal_rule.create(), nodes.paragraph.create()]); return tr.setSelection(TextSelection.create(tr.doc, from + 1)); })
] });

/** The table round the caret, and the cell it is in. */
export function tableAt(state: EditorState): { pos: number; node: PageNode; row: number; column: number } | undefined {
	const { $from } = state.selection;
	for (let depth = $from.depth; depth > 0; depth--) { if ($from.node(depth).type === nodes.table) { return { pos: $from.before(depth), node: $from.node(depth), row: $from.index(depth), column: $from.depth > depth ? $from.index(depth + 1) : 0 }; } }
	return undefined;
}
const cellBelow: Command = (state, dispatch, view) => {
	const at = tableAt(state); if (!at || !dispatch) { return !!at; }
	if (at.row + 1 < at.node.childCount) { dispatch(state.tr.setSelection(TextSelection.create(state.doc, cellStart(at.node, at.pos, at.row + 1, at.column))).scrollIntoView()); return true; }
	// Enter on an empty last row leaves the table.
	if (at.row > 0 && !at.node.child(at.row).textContent) { const tr = tableTransaction(state, at.pos, { do: 'delete', axis: 'row', at: at.row })!; const end = tr.mapping.map(at.pos + at.node.nodeSize); if (end >= tr.doc.content.size) { tr.insert(end, nodes.paragraph.create()); } dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1))).scrollIntoView()); return true; }
	dispatch(tableTransaction(state, at.pos, { do: 'insert', axis: 'row', at: at.row + 1 }, { row: at.row + 1, column: at.column })!.scrollIntoView()); view?.focus(); return true;
};
const nextCell: Command = (state, dispatch) => {
	const at = tableAt(state); if (!at) { return false; }
	if (at.row === at.node.childCount - 1 && at.column === at.node.child(at.row).childCount - 1) { dispatch?.(tableTransaction(state, at.pos, { do: 'insert', axis: 'row', at: at.row + 1 }, { row: at.row + 1, column: 0 })!.scrollIntoView()); return true; }
	return goToNextCell(1)(state, dispatch);
};
const splitItem: Command = (state, dispatch) => { const item = state.selection.$from.node(-1); return item?.type === nodes.list_item && splitListItem(nodes.list_item, { done: item.attrs.done === null ? null : false })(state, dispatch); };
const lineBreak: Command = (state, dispatch) => { if (state.selection.$from.parent.type === nodes.code_block) { return exitCode(state, dispatch); } if (!state.selection.$from.parent.inlineContent || state.selection.$from.parent.type === nodes.heading) { return false; } dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView()); return true; };
const startOfBlock = (state: EditorState) => state.selection.empty && !state.selection.$from.parentOffset;
/** Backspace at the start of a heading or a code block turns it back into text before it joins anything. */
const plainFirst: Command = (state, dispatch) => startOfBlock(state) && (state.selection.$from.parent.type === nodes.heading || state.selection.$from.parent.type === nodes.code_block) && setBlockType(nodes.paragraph)(state, dispatch);
const plainItem: Command = (state, dispatch) => { const { $from } = state.selection; const item = $from.node(-1); if (!startOfBlock(state) || item?.type !== nodes.list_item || $from.index(-1)) { return false; } if (item.attrs.done !== null) { dispatch?.(state.tr.setNodeMarkup($from.before(-1), null, { done: null })); return true; } return $from.index(-2) === 0 && liftListItem(nodes.list_item)(state, dispatch); };
/** "```hcl" and Enter starts a code block. */
const fence: Command = (state, dispatch) => { const { $from } = state.selection; const found = $from.parent.type === nodes.paragraph && $from.depth === 1 && /^```([a-z]*)$/i.exec($from.parent.textContent); if (!found) { return false; } const tr = state.tr.delete($from.start(), $from.end()); dispatch?.(tr.setBlockType(tr.selection.from, tr.selection.to, nodes.code_block, { language: found[1].toLowerCase() })); return true; };
const tick: Command = (state, dispatch) => { const { $from } = state.selection; const item = $from.node(-1); if (item?.type !== nodes.list_item) { return false; } dispatch?.(state.tr.setNodeMarkup($from.before(-1), null, { done: item.attrs.done === null ? false : !item.attrs.done })); return true; };
const indentCode: Command = (state, dispatch) => { if (state.selection.$from.parent.type !== nodes.code_block) { return false; } dispatch?.(state.tr.insertText('  ')); return true; };
const turn = (kind: BlockKind): Command => (state, dispatch) => { const block = currentBlock(state); if (!block || isInTable(state)) { return false; } const tr = turnBlock(state, block.index, kind); if (tr) { dispatch?.(tr); } return !!tr; };
/** Tab stays in the page, so that an indent never throws the reader out of it; Escape then Tab leaves. */
const keep: Command = () => true;

const keys = keymap({
	'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': toggleMark(marks.bold), 'Mod-i': toggleMark(marks.italic), 'Mod-u': toggleMark(marks.underline), 'Mod-e': toggleMark(marks.code), 'Mod-Shift-s': toggleMark(marks.strike), 'Mod-Shift-h': toggleMark(marks.highlight, { colour: 'yellow' }),
	'Mod-Alt-0': turn('text'), 'Mod-Alt-1': turn('h1'), 'Mod-Alt-2': turn('h2'), 'Mod-Alt-3': turn('h3'), 'Mod-Shift-7': wrapInList(nodes.ordered_list), 'Mod-Shift-8': wrapInList(nodes.bullet_list), 'Mod-Shift-9': turn('tasks'), 'Mod-Shift-.': wrapIn(nodes.blockquote),
	'Mod-Shift-ArrowUp': moveBy(-1), 'Mod-Shift-ArrowDown': moveBy(1), 'Mod-d': (state, dispatch) => { const block = currentBlock(state); const tr = block && duplicateBlock(state, block.index); if (tr) { dispatch?.(tr); } return !!tr; },
	'Mod-Enter': tick, 'Shift-Enter': lineBreak, Enter: chainCommands(fence, cellBelow, splitItem), Backspace: chainCommands(undoInputRule, plainItem, plainFirst), Tab: chainCommands(nextCell, sinkListItem(nodes.list_item), indentCode, keep), 'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.list_item), keep)
});

// --- Upkeep ---------------------------------------------------------------------------------------------------

/** The first row of a table is its header, and a page always ends in a line to type on. */
const upkeep = new Plugin({
	appendTransaction: (transactions, _before, state) => {
		if (!transactions.some(tr => tr.docChanged)) { return null; }
		const tr = state.tr;
		state.doc.descendants((node, pos) => {
			if (node.type !== nodes.table) { return !node.isTextblock; }
			node.forEach((row, offset, y) => row.forEach((cell, inner) => { const type = y ? nodes.table_cell : nodes.table_header; if (cell.type !== type) { tr.setNodeMarkup(pos + offset + inner + 2, type); } })); return false;
		});
		const last = state.doc.lastChild!; if (!last.isTextblock || last.type === nodes.code_block) { if (last.type !== nodes.bullet_list && last.type !== nodes.ordered_list) { tr.insert(tr.doc.content.size, nodes.paragraph.create()); } }
		return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
	}
});

export const folding = new PluginKey<ReadonlySet<number>>('folding');
/** Headings can be folded. What is folded is not part of the page, so it is not saved. */
const folds = new Plugin<ReadonlySet<number>>({
	key: folding,
	state: { init: () => new Set(), apply: (tr, value) => { const flipped = tr.getMeta(folding) as number | undefined; if (!tr.docChanged && flipped === undefined) { return value; } const next = new Set([...value].map(pos => tr.mapping.mapResult(pos)).filter(result => !result.deletedAfter).map(result => result.pos).filter(pos => tr.doc.nodeAt(pos)?.type === nodes.heading)); if (flipped !== undefined && !next.delete(flipped)) { next.add(flipped); } return next; } },
	props: { decorations: state => {
		const shut = folding.getState(state)!; const out: Decoration[] = []; let under = 0;
		state.doc.forEach((node, pos) => {
			if (node.type === nodes.heading && under && node.attrs.level <= under) { under = 0; }
			if (under) { out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded' })); return; }
			if (node.type === nodes.heading) { const folded = shut.has(pos); if (folded) { under = node.attrs.level; }
				out.push(Decoration.widget(pos + 1, view => { const button = document.createElement('button'); button.type = 'button'; button.className = 'page-fold' + (folded ? ' is-shut' : ''); button.contentEditable = 'false'; button.tabIndex = -1; button.setAttribute('aria-label', folded ? 'Unfold section' : 'Fold section'); button.setAttribute('aria-expanded', String(!folded)); button.addEventListener('mousedown', event => event.preventDefault()); button.addEventListener('click', () => view.dispatch(view.state.tr.setMeta(folding, pos))); return button; }, { side: -1, key: 'fold' + pos + folded, ignoreSelection: true })); }
		});
		return DecorationSet.create(state.doc, out);
	} }
});

const colours = new Plugin<DecorationSet>({
	state: { init: (_, state) => coloured(state.doc), apply: (tr, value) => tr.docChanged ? coloured(tr.doc) : value },
	props: { decorations(state) { return this.getState(state); } }
});
function coloured(doc: PageNode): DecorationSet {
	const out: Decoration[] = []; doc.descendants((node, pos) => { if (node.type === nodes.code_block) { for (const token of codeTokens(node.textContent, node.attrs.language)) { out.push(Decoration.inline(pos + 1 + token.from, pos + 1 + token.to, { class: 'code-' + token.type })); } } return !node.isTextblock; });
	return DecorationSet.create(doc, out);
}

const placeholder = new Plugin({ props: { decorations: state => {
	const { $from, empty } = state.selection; const { parent } = $from; const alone = state.doc.childCount === 1 && !state.doc.textContent && state.doc.firstChild!.type === nodes.paragraph;
	if (!empty || parent.content.size || !parent.isTextblock || parent.type === nodes.code_block || (isInTable(state))) { return null; }
	const text = parent.type === nodes.heading ? 'Heading ' + parent.attrs.level : $from.node(-1).type === nodes.list_item ? 'List' : alone ? 'Write, or type / for blocks and @ to link an element' : 'Type / for blocks';
	return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), { class: 'is-empty', 'data-placeholder': text })]);
} } });

/** How a link inside the project looks: a picture shows above its name, and a page that is not there yet is dashed. */
export type LinkLook = (ref: string) => { readonly picture?: string; readonly missing?: boolean } | undefined;
export function linkLooks(look: () => LinkLook | undefined): Plugin<DecorationSet> {
	const build = (doc: PageNode) => {
		const found: Decoration[] = []; const how = look(); if (!how) { return DecorationSet.empty; }
		doc.descendants((node, pos) => {
			const href = node.isText ? marks.link.isInSet(node.marks)?.attrs.href as string | undefined : undefined; if (href?.[0] !== '#') { return; } const { picture, missing } = how(href.slice(1)) ?? {};
			if (missing) { found.push(Decoration.inline(pos, pos + node.nodeSize, { class: 'is-missing' })); }
			if (picture) { found.push(Decoration.widget(pos, () => { const image = document.createElement('img'); image.className = 'page-picture'; image.src = picture; image.alt = ''; image.draggable = false; image.addEventListener('error', () => { image.hidden = true; }); return image; }, { side: -1, key: picture })); }
		});
		return DecorationSet.create(doc, found);
	};
	const key = new PluginKey<DecorationSet>('linkLooks');
	return new Plugin<DecorationSet>({ key, state: { init: (_, state) => build(state.doc), apply: (tr, set) => tr.docChanged || tr.getMeta('looks') ? build(tr.doc) : set }, props: { decorations: state => key.getState(state) } });
}
export const pagePlugins = () => [rules, keys, keymap(baseKeymap), history(), dropCursor({ color: 'var(--accent)', width: 2 }), gapCursor(), tableEditing({ allowTableNodeSelection: true }), upkeep, folds, colours, placeholder];

// --- Copy and paste -------------------------------------------------------------------------------------------

/** Text from elsewhere: rows with tabs become a table, and Markdown becomes the blocks it describes. */
export function pastedText(text: string): Slice {
	const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n'); const cells = lines.map(line => line.split('\t'));
	if (lines.length > 1 && cells[0].length > 1 && cells.every(row => row.length === cells[0].length)) { return new Slice(Fragment.from(nodes.table.create(null, cells.map((row, y) => nodes.table_row.create(null, row.map(cell => cellNode(!y, {}, cell.trim() ? [pageSchema.text(cell.trim())] : [])))))), 0, 0); }
	const content = pageNodes(text); const open = (node: PageNode | undefined) => node?.type === nodes.paragraph ? 1 : 0;
	return new Slice(Fragment.from(content), open(content[0]), open(content.at(-1)));
}
export function copiedText(slice: Slice): string {
	const { content } = slice; const first = content.firstChild; if (!first) { return ''; }
	if (content.childCount === 1 && first.isTextblock) { return first.textBetween(0, first.content.size, '\n', '\n'); }
	try { const doc = nodes.doc.create(null, first.type === nodes.list_item ? nodes.bullet_list.create(null, content) : first.type === nodes.table_row ? nodes.table.create(null, content) : content); doc.check(); return pageMarkdown(doc); } catch { return content.textBetween(0, content.size, '\n', '\n'); }
}
export const looksLikeTable = (text: string) => text.includes('|') && readPage(text).some(block => block.type === 'table') && rowCells(text).length > 1;

// --- Blocks with controls -------------------------------------------------------------------------------------

const element = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = '', text = ''): HTMLElementTagNameMap[Tag] => { const made = document.createElement(tag); if (className) { made.className = className; } if (text) { made.textContent = text; } return made; };

class TaskView implements NodeView {
	readonly dom = element('li'); readonly contentDOM = element('div', 'item-text'); private readonly box = element('input'); private node: PageNode;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node; this.box.type = 'checkbox'; this.box.contentEditable = 'false'; this.box.setAttribute('aria-label', 'Done');
		this.box.addEventListener('change', () => { const pos = getPos(); if (pos !== undefined) { view.dispatch(view.state.tr.setNodeMarkup(pos, null, { done: this.box.checked })); } });
		this.dom.append(this.box, this.contentDOM); this.show();
	}
	private show() { const { done } = this.node.attrs; this.dom.className = done === null ? '' : 'is-task' + (done ? ' is-done' : ''); this.box.hidden = done === null; this.box.checked = !!done; }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } this.node = node; this.show(); return true; }
	stopEvent(event: Event) { return event.target === this.box; }
	ignoreMutation(change: { type: string; target: Node }) { return change.type !== 'selection' && !this.contentDOM.contains(change.target); }
}

class CodeView implements NodeView {
	readonly dom = element('div', 'page-code'); readonly contentDOM = element('code'); private readonly pick = element('select'); private node: PageNode;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node; const bar = element('div', 'page-code-bar'); bar.contentEditable = 'false'; this.pick.setAttribute('aria-label', 'Language of the code');
		this.pick.addEventListener('change', () => { const pos = getPos(); if (pos !== undefined) { view.dispatch(view.state.tr.setNodeMarkup(pos, null, { language: this.pick.value })); view.focus(); } });
		const copy = element('button', '', 'Copy'); copy.type = 'button'; copy.addEventListener('click', () => { void navigator.clipboard.writeText(this.node.textContent).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }, () => { copy.textContent = 'Not copied'; }); });
		const pre = element('pre'); pre.append(this.contentDOM); pre.spellcheck = false; bar.append(this.pick, copy); this.dom.append(bar, pre); this.show();
	}
	private show() { const { language } = this.node.attrs; const options = Object.entries(codeLanguages); if (!Object.hasOwn(codeLanguages, language)) { options.push([language, language] as never); } this.pick.replaceChildren(...options.map(([value, label]) => { const option = element('option', '', label); option.value = value; return option; })); this.pick.value = language; }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } const other = node.attrs.language !== this.node.attrs.language; this.node = node; if (other) { this.show(); } return true; }
	stopEvent(event: Event) { return !this.contentDOM.contains(event.target as Node); }
	ignoreMutation(change: { type: string; target: Node }) { return change.type !== 'selection' && !this.contentDOM.contains(change.target); }
}

class CalloutView implements NodeView {
	readonly dom = element('div'); readonly contentDOM = element('div'); private readonly pick = element('select'); private node: PageNode;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node; this.pick.contentEditable = 'false'; this.pick.setAttribute('aria-label', 'Kind of callout'); this.pick.append(...Object.entries(calloutKinds).map(([value, label]) => { const option = element('option', '', label); option.value = value; return option; }));
		this.pick.addEventListener('change', () => { const pos = getPos(); if (pos !== undefined) { view.dispatch(view.state.tr.setNodeMarkup(pos, null, { kind: this.pick.value })); view.focus(); } }); this.dom.append(this.pick, this.contentDOM); this.show();
	}
	private show() { this.dom.className = 'callout is-' + this.node.attrs.kind; this.dom.dataset.callout = this.pick.value = this.node.attrs.kind; }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } this.node = node; this.show(); return true; }
	stopEvent(event: Event) { return event.target === this.pick; }
	ignoreMutation(change: { type: string; target: Node }) { return change.type !== 'selection' && !this.contentDOM.contains(change.target); }
}

/** A table, or the same table as a board: one column per value, one card per row. */
class TableView implements NodeView {
	readonly dom = element('div', 'page-table'); readonly contentDOM = element('tbody'); private readonly board = element('div', 'page-board'); private readonly table = element('table'); private node: PageNode;
	private readonly view: EditorView; private readonly getPos: () => number | undefined;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) { this.node = node; this.view = view; this.getPos = getPos; this.board.contentEditable = 'false'; this.table.append(this.contentDOM); this.dom.append(this.board, this.table); this.show(); }
	private edit(edit: Parameters<typeof tableTransaction>[2]) { const pos = this.getPos(); const tr = pos === undefined ? undefined : tableTransaction(this.view.state, pos, edit); if (tr) { this.view.dispatch(tr); } }
	private show() {
		const grid = tableGrid(this.node); const by = this.node.attrs.board ? grid[0].findIndex(cell => cell.textContent.trim() === this.node.attrs.board) : -1; this.table.hidden = by >= 0; this.board.hidden = by < 0; this.board.replaceChildren(); if (by < 0) { return; }
		const bar = element('div', 'page-board-bar', 'By ' + this.node.attrs.board); const back = element('button', '', 'Show as table'); back.type = 'button'; back.addEventListener('click', () => this.edit({ do: 'board', at: null })); bar.append(back);
		const groups = new Map<string, number[]>(); grid.slice(1).forEach((row, index) => { const value = row[by].textContent.trim(); groups.set(value, [...groups.get(value) ?? [], index + 1]); });
		const lanes = element('div', 'page-board-lanes'); const title = by ? 0 : Math.min(1, grid[0].length - 1);
		for (const [value, rows] of groups) {
			const lane = element('section'); lane.append(element('header', '', `${value || 'No ' + this.node.attrs.board} · ${rows.length}`)); lane.setAttribute('aria-label', value || 'Empty');
			for (const y of rows) {
				const card = element('article'); card.draggable = true; card.tabIndex = 0; card.append(element('strong', '', grid[y][title].textContent || 'Untitled'));
				grid[y].forEach((cell, x) => { if (x !== by && x !== title && cell.textContent.trim()) { const line = element('small', '', grid[0][x].textContent + ': ' + cell.textContent); card.append(line); } });
				const move = element('select'); move.setAttribute('aria-label', 'Move ' + (grid[y][title].textContent || 'card') + ' to'); move.append(...[...groups.keys()].map(name => { const option = element('option', '', name || 'Empty'); option.value = name; return option; })); move.value = value; move.addEventListener('change', () => this.edit({ do: 'set', row: y, at: by, text: move.value })); card.append(move);
				card.addEventListener('dragstart', event => { event.dataTransfer?.setData('application/x-cloudforge-card', String(y)); card.classList.add('is-moving'); }); card.addEventListener('dragend', () => card.classList.remove('is-moving')); lane.append(card);
			}
			const add = element('button', '', '+ Add'); add.type = 'button'; add.addEventListener('click', () => this.edit({ do: 'add', values: { [by]: value, [title]: 'New' } })); lane.append(add);
			lane.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('application/x-cloudforge-card')) { event.preventDefault(); lane.classList.add('is-over'); } }); lane.addEventListener('dragleave', () => lane.classList.remove('is-over'));
			lane.addEventListener('drop', event => { event.preventDefault(); lane.classList.remove('is-over'); const row = Number(event.dataTransfer?.getData('application/x-cloudforge-card')); if (row > 0 && !rows.includes(row)) { this.edit({ do: 'set', row, at: by, text: value }); } }); lanes.append(lane);
		}
		this.board.append(bar, lanes);
	}
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } const before = this.node; this.node = node; if (node.attrs.board || before.attrs.board) { this.show(); } return true; }
	stopEvent(event: Event) { return this.board.contains(event.target as Node); }
	ignoreMutation(change: { type: string; target: Node }) { return change.type !== 'selection' && !this.contentDOM.contains(change.target); }
}

export const pageViews = { list_item: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new TaskView(node, view, getPos), code_block: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new CodeView(node, view, getPos), callout: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new CalloutView(node, view, getPos), table: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new TableView(node, view, getPos) };

/** The link round the caret or the selection, whole. */
export function linkAt(state: EditorState): { from: number; to: number; href: string } | undefined {
	const { $from } = state.selection; const { parent } = $from; if (!parent.inlineContent) { return undefined; }
	const start = $from.start(); let found: { from: number; to: number; href: string } | undefined; let run: { from: number; to: number; href: string } | undefined;
	parent.forEach((node, offset) => { const href = marks.link.isInSet(node.marks)?.attrs.href as string | undefined; const from = start + offset; if (!href) { run = undefined; return; } if (run?.href === href) { run.to = from + node.nodeSize; } else { run = { from, to: from + node.nodeSize, href }; } if (run.from <= $from.pos && run.to >= $from.pos) { found = run; } });
	return found;
}
export function setLink(state: EditorState, from: number, to: number, href: string): Transaction {
	const text = href.trim(); const full = /^[\w-]+(\.[\w-]+)+(?:[/?#]|$)/.test(text) ? 'https://' + text : /^[^\s@/]+@[^\s@/]+\.\w+$/.test(text) ? 'mailto:' + text : text; const tr = state.tr.removeMark(from, to, marks.link);
	return safeLink(full) ? from === to ? tr.insert(from, pageSchema.text(text, [marks.link.create({ href: full })])) : tr.addMark(from, to, marks.link.create({ href: full })) : tr;
}
/** The word after "/", "@" or "[[" that a menu is being searched with. */
export function menuWord(state: EditorState): { sign: '/' | '@' | '[['; word: string; from: number; to: number } | undefined {
	const { $from, empty } = state.selection; if (!empty || !$from.parent.inlineContent || $from.parent.type === nodes.code_block) { return undefined; }
	const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n'); const found = /(\[\[)([^\][\n]{0,60})$/.exec(before) ?? /(?:^|\s)([/@])([^\n/@]{0,30})$/.exec(before); if (!found || marks.code.isInSet($from.marks())) { return undefined; }
	return { sign: found[1] as '/' | '@' | '[[', word: found[2], from: $from.pos - found[2].length - found[1].length, to: $from.pos };
}
export const markdownOf = (node: PageNode) => node.isTextblock && node.type === nodes.paragraph ? writeText(runsOf(node)) : pageMarkdown(nodes.doc.create(null, node));
export { NodeSelection };
