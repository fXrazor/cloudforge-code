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
import { Fragment, Slice, type Mark, type MarkType, type Node as PageNode } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view';
import { codeLanguages, codeTokens } from '../codeTokens.ts';
import { calloutKinds, readPage, rowCells, safeLink, writeText, type CalloutKind } from '../markdownBlocks.ts';
import { cellNode, pageMarkdown, pageNodes, pageSchema, runsOf, tableGrid } from './pageSchema.ts';
import { lastPaint } from '../pageColours.ts';
import { chosenBlock, paintText } from './blockChoice.ts';
import { askedPart } from './pageHelp.ts';
import { addLine, caretLine, columnsAt, duplicateLine, kindOf, moveCaretLine, moveLine, turnLine, type BlockKind } from './pageLines.ts';
import { draw, drawFormula, drawn } from './preview.ts';
import { cellStart, tableTransaction } from './tableEdits.ts';

export { kindOf, type BlockKind };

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
/** Runs an edit of the page as a command. */
const command = (make: (state: EditorState) => Transaction | undefined): Command => (state, dispatch) => { const tr = make(state); if (!tr) { return false; } dispatch?.(tr); return true; };
const onLine = (make: (state: EditorState, pos: number) => Transaction | undefined) => command(state => { const line = caretLine(state); return line && make(state, line.pos); });
export function duplicateBlock(state: EditorState, index: number): Transaction | undefined { const block = blockAt(state.doc, index); return block && state.tr.insert(block.pos + block.node.nodeSize, block.node); }
/** Which blocks a selection touches, first and last. */
export const selectedBlocks = (state: EditorState): { first: number; last: number } => { const { $from, $to } = state.selection; const last = $to.index(0) - ($to.depth || $to.index(0) <= $from.index(0) ? 0 : 1); return { first: Math.min($from.index(0), state.doc.childCount - 1), last: Math.min(last, state.doc.childCount - 1) }; };
const spanOf = (doc: PageNode, first: number, last: number) => { const from = blockAt(doc, first); const to = blockAt(doc, last); return from && to && last >= first ? { from: from.pos, to: to.pos + to.node.nodeSize, blocks: Array.from({ length: last - first + 1 }, (_, at) => doc.child(first + at)) } : undefined; };
export function duplicateBlocks(state: EditorState, first: number, last: number): Transaction | undefined { const span = spanOf(state.doc, first, last); return span && state.tr.insert(span.to, span.blocks); }
export function deleteBlocks(state: EditorState, first: number, last: number): Transaction | undefined {
	const span = spanOf(state.doc, first, last); if (!span) { return undefined; } const tr = span.blocks.length === state.doc.childCount ? state.tr.replaceWith(span.from, span.to, nodes.paragraph.create()) : state.tr.delete(span.from, span.to); return tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(span.from + 1, tr.doc.content.size)))).scrollIntoView();
}
/** Moves blocks past the one above or below them. The selection goes along. */
export function shiftBlocks(state: EditorState, first: number, last: number, by: -1 | 1): Transaction | undefined {
	const over = by < 0 ? first - 1 : last + 1; const span = spanOf(state.doc, first, last); const other = blockAt(state.doc, over); if (!span || !other || over < 0) { return undefined; }
	// Moving the neighbour leaves the blocks, and the selection in them, untouched.
	const tr = state.tr; if (by < 0) { tr.insert(span.to, other.node).delete(other.pos, other.pos + other.node.nodeSize); } else { tr.delete(other.pos, other.pos + other.node.nodeSize).insert(span.from, other.node); } return tr.scrollIntoView();
}
/** All selected blocks as another kind. Lists, quotes, toggles and code become one block together. */
export function turnBlocks(state: EditorState, first: number, last: number, kind: BlockKind): Transaction | undefined {
	if (first === last) { return turnBlock(state, first, kind); } const span = spanOf(state.doc, first, last); if (!span) { return undefined; }
	const blocks = span.blocks.filter(node => node.type !== nodes.horizontal_rule && (node.content.size || kind === 'text')); if (!blocks.length) { return undefined; }
	const next = kind === 'text' || /^h\d$/.test(kind) ? blocks.flatMap(node => turnInto(node, kind)) : kind === 'toggle' ? turnInto(blocks[0], kind).map((node, at) => at ? node : nodes.toggle.create({ open: true }, [node.firstChild!, ...node.content.content.slice(1).filter(child => child.content.size || child.isAtom), ...blocks.slice(1)])) : ['bullets', 'numbers', 'tasks', 'code'].includes(kind) ? turnInto(nodes.blockquote.create(null, blocks), kind) : [kind === 'quote' ? nodes.blockquote.create(null, blocks) : nodes.callout.create({ kind }, blocks)];
	const tr = state.tr.replaceWith(span.from, span.to, next); const end = span.from + next.reduce((sum, node) => sum + node.nodeSize, 0); return tr.setSelection(TextSelection.between(tr.doc.resolve(span.from + 1), tr.doc.resolve(end - 1))).scrollIntoView();
}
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
/** One block as another kind. Every line of its text is kept. */
export function turnInto(node: PageNode, kind: BlockKind): PageNode[] {
	const lines = linesOf(node); const box = node.type === nodes.blockquote || node.type === nodes.callout || node.type === nodes.toggle || node.type === nodes.group; const whole = !box ? [node] : node.content.content.map(child => child.type === nodes.toggle_title ? nodes.paragraph.create(null, child.content) : child);
	if (kind === 'text') { return box ? [...whole] : lines; }
	if (kind === 'toggle') { const [first, ...rest] = box ? whole : lines; const title = first?.isTextblock && first.type !== nodes.code_block; return [nodes.toggle.create({ open: true }, [nodes.toggle_title.create(null, title ? first.content : null), ...(title || !first ? rest : [first, ...rest]), ...((title || !first) && !rest.length ? [nodes.paragraph.create()] : [])])]; }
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
	// Inside a column it stays in that column.
	const columns = columnsAt($from); const block = columns ? $from.doc.resolve(columns.pos).depth + 3 : 1; const depth = empty ? $from.depth : Math.min(block, $from.depth); const from = empty ? $from.before(depth) : $from.after(depth); const to = $from.after(depth);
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
	new InputRule(/(?:^|[\s(])\$([^\s$](?:[^$\n]*[^\s$\d\\])?|\w)\$$/, (state, found, from, to) => { if (marks.code.isInSet(state.selection.$from.marks()) || /^\d[\d.,]*\s/.test(found[1])) { return null; } return state.tr.replaceWith(from + found[0].indexOf('$'), to, nodes.math.create({ tex: found[1] })); }),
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
const turn = (kind: BlockKind): Command => command(state => { if (isInTable(state)) { return undefined; } const { first, last } = selectedBlocks(state); const line = caretLine(state); return line ? turnLine(state, line.pos, kind, turnInto) : turnBlocks(state, first, last, kind); });
/** The look of some text, to give to other text. */
let heldLook: readonly Mark[] | undefined;
const copyLook: Command = state => { heldLook = (state.selection.empty ? state.storedMarks ?? state.selection.$from.marks() : state.doc.resolve(state.selection.from + 1).marks()).filter(mark => mark.type !== marks.link); return true; };
const pasteLook: Command = (state, dispatch) => { const { from, to, empty } = state.selection; if (empty || !heldLook) { return false; } const tr = clearLook(state, from, to); for (const mark of heldLook) { tr.addMark(from, to, mark); } dispatch?.(tr); return true; };
/** Plain text again. A link stays a link. */
export function clearLook(state: EditorState, from: number, to: number): Transaction { const { tr } = state; for (const type of Object.values(marks)) { if (type !== marks.link) { tr.removeMark(from, to, type); } } return tr; }
const copyMarkdown: Command = state => { const { from, to, empty } = state.selection; const line = caretLine(state); if (empty && !line) { return false; } void navigator.clipboard.writeText(empty ? lineMarkdown(state.doc, line!.pos) : copiedText(state.doc.slice(from, to))).catch(() => undefined); return true; };
/** Selected text becomes a formula; without a selection there is an empty one to write in. */
export function insertFormula(state: EditorState): Transaction | undefined { const { from, to, $from, $to } = state.selection; if (!$from.parent.inlineContent || $from.parent.type === nodes.code_block || !$from.sameParent($to)) { return undefined; } const tr = state.tr.replaceWith(from, to, nodes.math.create({ tex: state.doc.textBetween(from, to) })); return tr.setSelection(NodeSelection.create(tr.doc, from)); }
const allToggles: Command = (state, dispatch) => { const found: { pos: number; node: PageNode }[] = []; state.doc.descendants((node, pos) => { if (node.type === nodes.toggle) { found.push({ pos, node }); } }); if (!found.length) { return false; } const open = !found.some(item => item.node.attrs.open); const { tr } = state; for (const item of found) { tr.setNodeMarkup(item.pos, null, { open }); } if (!open) { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(state.selection.from, tr.doc.content.size)))); } dispatch?.(tr.setMeta('addToHistory', false)); return true; };
const inTableEdit = (axis: 'row' | 'column', kind: 'insert' | 'delete'): Command => command(state => { const at = tableAt(state); if (!at) { return undefined; } const place = axis === 'row' ? at.row : at.column; const to = Math.max(0, kind === 'insert' ? place + 1 : place - 1); return tableTransaction(state, at.pos, { do: kind, axis, at: kind === 'insert' ? place + 1 : place }, axis === 'row' ? { row: to, column: at.column } : { row: at.row, column: to }); });
/** Enter in the title of a toggle goes to what is below it, and opens it. An empty toggle becomes plain text again. */
const enterToggle: Command = (state, dispatch) => {
	const { $from, $to } = state.selection; if ($from.parent.type !== nodes.toggle_title || !$from.sameParent($to)) { return false; } const toggle = $from.node(-1); const pos = $from.before(-1);
	if (!toggle.textContent && toggle.childCount === 2) { const tr = state.tr.replaceWith(pos, pos + toggle.nodeSize, nodes.paragraph.create()); dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 1))); return true; }
	const rest = $from.parent.content.cut($to.parentOffset); const tr = state.tr.setNodeMarkup(pos, null, { open: true }).delete($from.pos, $from.end()); const at = $from.pos + 1; const first = toggle.child(1);
	if (rest.size || first.type !== nodes.paragraph || first.content.size) { tr.insert(at, nodes.paragraph.create(null, rest)); } dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView()); return true;
};
/** Backspace at the start of the title takes the toggle away and keeps its text. */
const plainToggle: Command = (state, dispatch) => { const { $from } = state.selection; if (!startOfBlock(state) || $from.parent.type !== nodes.toggle_title) { return false; } const pos = $from.before(-1); const toggle = $from.node(-1); const kept = turnInto(toggle, 'text'); if (kept.length > 1 && !kept.at(-1)!.content.size && kept.at(-1)!.type === nodes.paragraph) { kept.pop(); } const tr = state.tr.replaceWith(pos, pos + toggle.nodeSize, kept); dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 1))); return true; };
/** Bold and the like: text that only partly has it gets it everywhere first. */
const look = (type: MarkType) => toggleMark(type, null, { removeWhenPresent: false });
/** Tab stays in the page, so that an indent never throws the reader out of it; Escape then Tab leaves. */
const keep: Command = () => true;

const keys = keymap({
	'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': look(marks.bold), 'Mod-i': look(marks.italic), 'Mod-u': look(marks.underline), 'Mod-e': look(marks.code), 'Mod-Shift-s': look(marks.strike), 'Mod-Shift-h': command(state => paintText(state, lastPaint(), true)),
	'Mod-Alt-0': turn('text'), 'Mod-Alt-1': turn('h1'), 'Mod-Alt-2': turn('h2'), 'Mod-Alt-3': turn('h3'), 'Mod-Alt-4': turn('h4'), 'Mod-Shift-7': wrapInList(nodes.ordered_list), 'Mod-Shift-8': wrapInList(nodes.bullet_list), 'Mod-Shift-9': turn('tasks'), 'Mod-Shift-.': wrapIn(nodes.blockquote),
	'Mod-Shift-ArrowUp': command(state => moveCaretLine(state, -1)), 'Mod-Shift-ArrowDown': command(state => moveCaretLine(state, 1)), 'Alt-ArrowUp': command(state => moveCaretLine(state, -1)), 'Alt-ArrowDown': command(state => moveCaretLine(state, 1)), 'Alt-Shift-Home': onLine((state, pos) => moveLine(state, pos, -Infinity)), 'Alt-Shift-End': onLine((state, pos) => moveLine(state, pos, Infinity)),
	'Alt-Enter': onLine((state, pos) => addLine(state, pos)), 'Alt-Shift-Enter': onLine((state, pos) => addLine(state, pos, true)), 'Mod-d': onLine(duplicateLine), 'Mod-Shift-c': copyMarkdown, 'Mod-Shift-m': command(insertFormula), 'Alt-Shift-o': allToggles, 'Alt-Shift-O': allToggles,
	'Alt-Shift-x': command(state => state.selection.empty ? undefined : clearLook(state, state.selection.from, state.selection.to)), 'Alt-Shift-c': copyLook, 'Alt-Shift-v': pasteLook, 'Mod-Shift-Enter': inTableEdit('column', 'insert'), 'Mod-Backspace': inTableEdit('row', 'delete'), 'Mod-Shift-Backspace': inTableEdit('column', 'delete'),
	'Mod-Enter': chainCommands(inTableEdit('row', 'insert'), tick), 'Shift-Enter': lineBreak, Enter: chainCommands(fence, enterToggle, cellBelow, splitItem), Backspace: chainCommands(undoInputRule, plainToggle, plainItem, plainFirst), Tab: chainCommands(nextCell, sinkListItem(nodes.list_item), indentCode, keep), 'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.list_item), keep)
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
	const text = parent.type === nodes.heading ? 'Heading ' + parent.attrs.level : parent.type === nodes.toggle_title ? 'Toggle' : $from.node(-1).type === nodes.list_item ? 'List' : alone ? 'Write, or type / for blocks and @ to link an element' : 'Type / for blocks';
	return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), { class: 'is-empty', 'data-placeholder': text })]);
} } });

/** How a link inside the project looks: a picture shows above its name, and a page that is not there yet is dashed. */
export type LinkLook = (ref: string) => { readonly picture?: string; readonly missing?: boolean; /** Fills an element with the page itself, for a link that shows it. Gives back how to stop. */ readonly embed?: { readonly key: string; readonly show: (host: HTMLElement) => () => void } } | undefined;
export function linkLooks(look: () => LinkLook | undefined): Plugin<DecorationSet> {
	const build = (doc: PageNode) => {
		const found: Decoration[] = []; const how = look(); if (!how) { return DecorationSet.empty; }
		doc.descendants((node, pos) => {
			const href = node.isText ? marks.link.isInSet(node.marks)?.attrs.href as string | undefined : undefined; if (href?.[0] !== '#') { return; } const { picture, missing, embed } = how(href.slice(1)) ?? {};
			// Shown below its name, and only where the link stands on a line of its own.
			if (embed && doc.resolve(pos).parent.childCount === 1) { let stop: (() => void) | undefined; found.push(Decoration.widget(pos + node.nodeSize, () => { const box = document.createElement('div'); box.className = 'page-embed'; box.contentEditable = 'false'; stop = embed.show(box); return box; }, { side: 1, key: 'embed' + embed.key, stopEvent: () => true, ignoreSelection: true, destroy: () => stop?.() })); found.push(Decoration.inline(pos, pos + node.nodeSize, { class: 'is-embedded' })); }
			if (missing) { found.push(Decoration.inline(pos, pos + node.nodeSize, { class: 'is-missing' })); }
			if (picture) { found.push(Decoration.widget(pos, () => { const image = document.createElement('img'); image.className = 'page-picture'; image.src = picture; image.alt = ''; image.draggable = false; image.addEventListener('error', () => { image.hidden = true; }); return image; }, { side: -1, key: picture })); }
		});
		return DecorationSet.create(doc, found);
	};
	const key = new PluginKey<DecorationSet>('linkLooks');
	return new Plugin<DecorationSet>({ key, state: { init: (_, state) => build(state.doc), apply: (tr, set) => tr.docChanged || tr.getMeta('looks') ? build(tr.doc) : set }, props: { decorations: state => key.getState(state) } });
}
export const pagePlugins = () => [rules, keys, keymap(baseKeymap), history(), dropCursor({ color: 'var(--accent)', width: 2 }), gapCursor(), tableEditing({ allowTableNodeSelection: true }), upkeep, folds, colours, placeholder, askedPart, chosenBlock];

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
	private readonly picture = element('div', 'page-drawing'); private readonly wrong = element('p', 'page-drawing-wrong'); private readonly swap = element('button'); private wait: ReturnType<typeof setTimeout> | undefined; private drawnText: string | undefined; private asText = false;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node; const bar = element('div', 'page-code-bar'); bar.contentEditable = 'false'; this.pick.setAttribute('aria-label', 'Language of the code');
		this.pick.addEventListener('change', () => { const pos = getPos(); if (pos !== undefined) { view.dispatch(view.state.tr.setNodeMarkup(pos, null, { language: this.pick.value })); view.focus(); } });
		const copy = element('button', '', 'Copy'); copy.type = 'button'; copy.addEventListener('click', () => { void navigator.clipboard.writeText(this.node.textContent).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }, () => { copy.textContent = 'Not copied'; }); });
		const pre = element('pre'); pre.append(this.contentDOM); pre.spellcheck = false; 
		// A diagram or a formula shows as what it is; its text is there while somebody writes in it.
		this.swap.type = 'button'; this.swap.addEventListener('click', () => { const pos = getPos(); if (pos === undefined) { return; } this.asText = !this.asText; this.dom.classList.toggle('is-text', this.asText); this.words(); if (this.asText) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1))); view.focus(); } });
		this.picture.contentEditable = 'false'; this.wrong.contentEditable = 'false'; this.wrong.hidden = true; this.picture.addEventListener('dblclick', () => this.swap.click()); this.asText = !node.textContent.trim();
		const end = element('span'); end.append(this.swap, copy); bar.append(this.pick, end); this.dom.append(bar, this.picture, pre, this.wrong); this.show();
	}
	private show() { const { language } = this.node.attrs; const options = Object.entries(codeLanguages); if (!Object.hasOwn(codeLanguages, language)) { options.push([language, language] as never); } this.pick.replaceChildren(...options.map(([value, label]) => { const option = element('option', '', label); option.value = value; return option; })); this.pick.value = language; this.drawnText = undefined; this.redraw(); }
	private words() { this.swap.textContent = this.asText ? this.node.attrs.language === 'math' ? 'Show formula' : 'Show diagram' : 'Edit'; }
	private redraw() {
		const { language } = this.node.attrs; const can = drawn(language); this.dom.classList.toggle('is-drawn', can); this.dom.classList.toggle('is-text', this.asText); this.swap.hidden = this.picture.hidden = !can; if (!can) { this.wrong.hidden = true; return; } this.words();
		const text = this.node.textContent; if (text === this.drawnText) { return; } clearTimeout(this.wait);
		this.wait = setTimeout(() => { const next = element('div'); this.dom.append(next); next.className = 'page-drawing-next'; void draw(next, language, text).then(wrong => { next.remove(); if (this.node.textContent !== text) { return; } this.wrong.hidden = !wrong; this.wrong.textContent = wrong ?? ''; if (!wrong) { this.picture.replaceChildren(...next.childNodes); } else if (text.trim()) { this.asText = true; this.dom.classList.add('is-text'); this.words(); } }); }, this.drawnText === undefined ? 0 : 350); this.drawnText = text;
	}
	destroy() { clearTimeout(this.wait); }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } const other = node.attrs.language !== this.node.attrs.language; this.node = node; if (other) { this.show(); } else { this.redraw(); } return true; }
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

/** A formula inside a line. A click, or the arrow keys, open its text. */
class FormulaView implements NodeView {
	readonly dom = element('span', 'page-math'); private readonly shown = element('span'); private node: PageNode; private input: HTMLInputElement | undefined; private readonly view: EditorView; private readonly getPos: () => number | undefined;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) { this.node = node; this.view = view; this.getPos = getPos; this.dom.contentEditable = 'false'; this.dom.title = 'Click to change the formula'; this.dom.append(this.shown); this.dom.addEventListener('click', event => { if (view.editable && !this.input) { event.preventDefault(); this.edit(); } }); this.show(); }
	private show() { const { tex } = this.node.attrs; this.dom.dataset.math = tex; if (tex.trim()) { void drawFormula(this.shown, tex); } else { this.shown.textContent = 'Formula'; } }
	private edit() {
		const input = this.input = element('input'); input.value = this.node.attrs.tex; input.placeholder = 'x^2 + y^2'; input.setAttribute('aria-label', 'Formula in TeX'); input.spellcheck = false; let left = false;
		const size = () => { input.style.width = Math.min(40, Math.max(12, input.value.length + 2)) + 'ch'; }; size(); input.addEventListener('input', () => { size(); if (input.value.trim()) { void drawFormula(this.shown, input.value); } });
		const leave = (keep: boolean, focus: boolean) => { if (left) { return; } left = true; this.input = undefined; const pos = this.getPos(); const tex = input.value.replace(/\$/g, '').trim(); input.remove(); const { state } = this.view; if (pos === undefined) { return; } const { tr } = state; const now = keep ? tex : this.node.attrs.tex; if (!now) { tr.delete(pos, pos + 1); } else if (now !== this.node.attrs.tex) { tr.setNodeMarkup(pos, null, { tex: now }, this.node.marks); } else { this.show(); } if (focus) { tr.setSelection(TextSelection.create(tr.doc, now ? pos + 1 : pos)); } this.view.dispatch(tr); if (focus) { this.view.focus(); } };
		input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); leave(event.key === 'Enter', true); } }); input.addEventListener('blur', () => leave(true, false)); this.dom.append(input); input.focus(); input.select();
	}
	selectNode() { this.dom.classList.add('ProseMirror-selectednode'); if (this.view.editable) { setTimeout(() => { if (!this.input && this.dom.isConnected && this.dom.classList.contains('ProseMirror-selectednode')) { this.edit(); } }); } }
	deselectNode() { this.dom.classList.remove('ProseMirror-selectednode'); }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } const other = node.attrs.tex !== this.node.attrs.tex; this.node = node; if (other) { this.show(); } return true; }
	stopEvent() { return !!this.input; }
	ignoreMutation() { return true; }
}

/** A line with an arrow that shows or hides what is below it. Whether it is open is kept in the page. */
class ToggleView implements NodeView {
	readonly dom = element('div', 'page-toggle'); readonly contentDOM = element('div'); private readonly arrow = element('button'); private node: PageNode;
	constructor(node: PageNode, view: EditorView, getPos: () => number | undefined) {
		this.node = node; this.arrow.type = 'button'; this.arrow.contentEditable = 'false'; this.arrow.tabIndex = -1; this.arrow.addEventListener('mousedown', event => event.preventDefault());
		this.arrow.addEventListener('click', () => { const pos = getPos(); if (pos === undefined) { return; } const open = !this.node.attrs.open; const { state } = view; const tr = state.tr.setNodeMarkup(pos, null, { open }).setMeta('addToHistory', false); const { from } = state.selection;
			// The caret never stays behind in text that cannot be seen.
			if (!open && from > pos + 1 + this.node.firstChild!.nodeSize && from < pos + this.node.nodeSize) { tr.setSelection(TextSelection.create(tr.doc, pos + 1 + this.node.firstChild!.nodeSize - 1)); } view.dispatch(tr); });
		this.dom.append(this.arrow, this.contentDOM); this.show();
	}
	private show() { const { open } = this.node.attrs; this.dom.classList.toggle('is-shut', !open); this.arrow.setAttribute('aria-expanded', String(open)); this.arrow.setAttribute('aria-label', open ? 'Close this toggle' : 'Open this toggle'); }
	update(node: PageNode) { if (node.type !== this.node.type) { return false; } this.node = node; this.show(); return true; }
	stopEvent(event: Event) { return event.target === this.arrow; }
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

export const pageViews = { math: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new FormulaView(node, view, getPos), toggle: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new ToggleView(node, view, getPos), list_item: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new TaskView(node, view, getPos), code_block: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new CodeView(node, view, getPos), callout: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new CalloutView(node, view, getPos), table: (node: PageNode, view: EditorView, getPos: () => number | undefined) => new TableView(node, view, getPos) };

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
export function menuWord(state: EditorState): { sign: '/' | '@' | '[[' | ':'; word: string; from: number; to: number } | undefined {
	const { $from, empty } = state.selection; if (!empty || !$from.parent.inlineContent || $from.parent.type === nodes.code_block) { return undefined; }
	const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n'); const found = /(\[\[)([^\][\n]{0,60})$/.exec(before) ?? /(?:^|\s)([/@])([^\n/@]{0,30})$/.exec(before) ?? /(?:^|\s)(:)([a-z][a-z ]{1,20})$/i.exec(before); if (!found || marks.code.isInSet($from.marks())) { return undefined; }
	return { sign: found[1] as '/' | '@' | '[[' | ':', word: found[2], from: $from.pos - found[2].length - found[1].length, to: $from.pos };
}
export const lineMarkdown = (doc: PageNode, pos: number) => { const node = doc.nodeAt(pos)!; return node.type === nodes.list_item ? pageMarkdown(nodes.doc.create(null, doc.resolve(pos).parent.type.create(null, node))) : markdownOf(node); };
export const markdownOf = (node: PageNode) => node.isTextblock && node.type === nodes.paragraph ? writeText(runsOf(node)) : pageMarkdown(nodes.doc.create(null, node));

// --- Dates & outline ------------------------------------------------------------------------------------------

/** A stable, human-readable date the picker inserts into the page. */
export const isoDate = (year: number, month: number, day: number) =>
	new Date(year, month, day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** YYYY-MM-DD local date string for frontmatter properties. */
export const ymdDate = (year: number, month: number, day: number) =>
	`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** The days of a month as a full 7-column grid, padded with `null` at the start and end. */
export const monthGrid = (year: number, month: number): (number | null)[] => {
	const first = new Date(year, month, 1); const out: (number | null)[] = [];
	for (let i = 0; i < first.getDay(); i++) { out.push(null); }
	const days = new Date(year, month + 1, 0).getDate();
	for (let d = 1; d <= days; d++) { out.push(d); }
	while (out.length % 7 !== 0) { out.push(null); }
	return out;
};

export interface DatePick { readonly year: number; readonly month: number; readonly day: number }
export interface DatePickerResult {
	readonly start: DatePick;
	readonly end?: DatePick;
	readonly time?: string;
	readonly formatted: string;
	readonly ymd: string;
}

export function parseYmd(value: string | undefined): DatePick | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value?.trim() ?? '');
	if (!match) { return undefined; }
	const year = Number(match[1]); const month = Number(match[2]) - 1; const day = Number(match[3]);
	if (month < 0 || month > 11 || day < 1 || day > 31) { return undefined; }
	return { year, month, day };
}

export function formatDateResult(start: DatePick, end?: DatePick, time?: string): DatePickerResult {
	const head = isoDate(start.year, start.month, start.day);
	const cleanTime = time?.trim();
	const same = !!end && start.year === end.year && start.month === end.month && start.day === end.day;
	const formatted = end && !same
		? `${head} – ${isoDate(end.year, end.month, end.day)}`
		: cleanTime ? `${head}, ${cleanTime}` : head;
	return { start, end: end && !same ? end : undefined, time: cleanTime || undefined, formatted, ymd: ymdDate(start.year, start.month, start.day) };
}

export interface CalendarCell { readonly year: number; readonly month: number; readonly day: number; readonly outside: boolean }

/** A full 6-row (42-cell) calendar grid with adjacent month days filled in for Capacities-style picking. */
export function calendarMatrix(year: number, month: number): CalendarCell[] {
	const firstWeekday = new Date(year, month, 1).getDay();
	const start = new Date(year, month, 1 - firstWeekday);
	const out: CalendarCell[] = [];
	for (let i = 0; i < 42; i++) {
		const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
		out.push({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), outside: d.getMonth() !== month });
	}
	return out;
}

export interface TocHeading { readonly level: number; readonly text: string; readonly pos: number }
export interface TocItem extends TocHeading { readonly children: TocItem[] }

/** Headings at the top of the page (excluding quotes, callouts, toggles and lists). */
export function headingNodes(doc: PageNode): TocHeading[] {
	const out: TocHeading[] = [];
	doc.forEach((node, pos) => { if (node.type === nodes.heading) { out.push({ level: node.attrs.level, text: node.textContent.trim(), pos }); } });
	return out;
}

/** Nests headings under the closest shallower heading above them. */
export function buildTocTree(headings: readonly TocHeading[]): TocItem[] {
	const root: TocItem[] = []; const stack: TocItem[] = [];
	for (const heading of headings) {
		const item: TocItem = { ...heading, children: [] };
		while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) { stack.pop(); }
		if (stack.length === 0) { root.push(item); } else { stack[stack.length - 1].children.push(item); }
		stack.push(item);
	}
	return root;
}

export { NodeSelection };
