/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Node as PageNode } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { Align, MarkColour } from '../markdownBlocks.ts';
import { cellNode, pageSchema, tableGrid } from './pageSchema.ts';

export type TableEdit =
	| { do: 'insert'; axis: 'row' | 'column'; at: number }
	| { do: 'move'; axis: 'row' | 'column'; at: number; to: number }
	| { do: 'duplicate' | 'clear' | 'delete'; axis: 'row' | 'column'; at: number }
	| { do: 'colour'; axis: 'row' | 'column'; at: number; colour: MarkColour | null }
	| { do: 'align'; at: number; align: Align }
	| { do: 'sort'; at: number; down: boolean }
	| { do: 'board'; at: number | null }
	| { do: 'set'; row: number; at: number; text: string }
	| { do: 'add'; values: Record<number, string> };

const spliced = <T,>(list: readonly T[], at: number, remove: number, ...add: T[]) => { const next = [...list]; next.splice(at, remove, ...add); return next; };
const flip = (grid: PageNode[][]) => grid[0].map((_, x) => grid.map(row => row[x]));
const blank = (like: PageNode, axis: 'row' | 'column') => cellNode(false, axis === 'row' ? { align: like.attrs.align } : {});
const text = (value: string) => value ? [pageSchema.text(value)] : [];

/** Numbers sort as numbers ("9 GB" before "10 GB"), words by the alphabet, and empty cells go last. */
export function compareCells(a: string, b: string): number {
	if (!a.trim() || !b.trim()) { return Number(!a.trim()) - Number(!b.trim()); }
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** The table after an edit, or undefined when nothing would be left of it. */
export function editTable(table: PageNode, edit: TableEdit): PageNode | undefined {
	let grid = tableGrid(table); let board = table.attrs.board as string | null;
	if (edit.do === 'board') { board = edit.at === null ? null : grid[0][edit.at]?.textContent.trim() || null; }
	else if (edit.do === 'align') { grid = grid.map(row => row.map((cell, x) => x === edit.at ? cell.type.create({ ...cell.attrs, align: edit.align }, cell.content) : cell)); }
	else if (edit.do === 'sort') { const [head, ...body] = grid; const order = body.map(row => ({ row, key: row[edit.at].textContent })); order.sort((a, b) => !a.key.trim() || !b.key.trim() ? compareCells(a.key, b.key) : compareCells(a.key, b.key) * (edit.down ? -1 : 1)); grid = [head, ...order.map(item => item.row)]; }
	else if (edit.do === 'set') { grid = grid.map((row, y) => y === edit.row ? row.map((cell, x) => x === edit.at ? cellNode(false, cell.attrs, text(edit.text)) : cell) : row); }
	else if (edit.do === 'add') { grid = [...grid, grid[0].map((cell, x) => cellNode(false, { align: cell.attrs.align }, text(edit.values[x] ?? '')))]; }
	else {
		const heading = edit.axis === 'column' ? grid[0][edit.at]?.textContent.trim() : undefined;
		let lines = edit.axis === 'row' ? grid : flip(grid);
		if (edit.do === 'insert') { const like = lines[Math.min(edit.at, lines.length - 1)]; lines = spliced(lines, edit.at, 0, like.map(cell => blank(cell, edit.axis))); }
		else if (edit.do === 'duplicate') { lines = spliced(lines, edit.at + 1, 0, lines[edit.at]); }
		else if (edit.do === 'move') { const to = Math.max(0, Math.min(lines.length - 1, edit.to)); const line = lines[edit.at]; lines = spliced(spliced(lines, edit.at, 1), to, 0, line); }
		else if (edit.do === 'delete') { lines = spliced(lines, edit.at, 1); if (heading && heading === board) { board = null; } }
		else { const change = edit.do === 'colour' ? (cell: PageNode) => cellNode(false, { ...cell.attrs, colour: edit.colour }, cell.firstChild?.content.content) : (cell: PageNode) => cellNode(false, cell.attrs); lines = lines.map((line, index) => index === edit.at ? line.map(change) : line); }
		if (!lines.length || !lines[0].length) { return undefined; }
		grid = edit.axis === 'row' ? lines : flip(lines);
	}
	return table.type.create({ ...table.attrs, board }, grid.map((row, y) => pageSchema.nodes.table_row.create(null, row.map(cell => cellNode(!y, cell.attrs, cell.firstChild?.content.content)))));
}

/** Where the text of one cell starts. */
export function cellStart(table: PageNode, pos: number, row: number, column: number): number {
	let at = pos + 1; const y = Math.min(row, table.childCount - 1);
	for (let index = 0; index < y; index++) { at += table.child(index).nodeSize; }
	at++; const line = table.child(y); for (let index = 0; index < Math.min(column, line.childCount - 1); index++) { at += line.child(index).nodeSize; }
	return at + 2;
}

/** Applies an edit to the table at a position; the caret goes to the given cell. */
export function tableTransaction(state: EditorState, pos: number, edit: TableEdit, caret?: { row: number; column: number }): Transaction | undefined {
	const table = state.doc.nodeAt(pos); if (table?.type !== pageSchema.nodes.table) { return undefined; }
	const next = editTable(table, edit); const tr = next ? state.tr.replaceWith(pos, pos + table.nodeSize, next) : state.tr.delete(pos, pos + table.nodeSize);
	if (next && caret) { tr.setSelection(TextSelection.create(tr.doc, cellStart(next, pos, Math.max(0, caret.row), Math.max(0, caret.column)))); }
	return tr;
}

export function newTable(rows = 3, columns = 3): PageNode {
	return pageSchema.nodes.table.create(null, Array.from({ length: rows }, (_, y) => pageSchema.nodes.table_row.create(null, Array.from({ length: columns }, () => cellNode(!y, {})))));
}
/** A table set out as a board of work, ready to fill in. */
export function newBoard(): PageNode {
	const rows = [['Task', 'Status', 'Owner'], ['First task', 'To do', ''], ['Second task', 'In progress', ''], ['Third task', 'Done', '']];
	return pageSchema.nodes.table.create({ board: 'Status' }, rows.map((row, y) => pageSchema.nodes.table_row.create(null, row.map(value => cellNode(!y, {}, text(value))))));
}

/** The table for a spreadsheet. A cell that would start a calculation there is kept as text. */
export const tableCsv = (table: PageNode) => tableGrid(table).map(row => row.map(cell => { const value = cell.textBetween(0, cell.content.size, ' ', ' ').replace(/^(?=[=+@\t]|-(?![\d.]+$))/, "'"); return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value; }).join(',')).join('\r\n');
