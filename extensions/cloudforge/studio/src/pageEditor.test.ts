/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { codeTokens } from './codeTokens.ts';
import { pageDocument, pageMarkdown, pageSchema } from './pageEditor/pageSchema.ts';
import { EditorState, TextSelection } from 'prosemirror-state';
import { copiedText, insertBlocks, moveBlock, pastedText, turnBlock, type BlockKind } from './pageEditor/pagePlugins.ts';
import { compareCells, editTable, newBoard, type TableEdit } from './pageEditor/tableEdits.ts';

const again = (text: string) => { const doc = pageDocument(text); doc.check(); return pageMarkdown(doc); };
const table = '| Name | Size |\n| --- | ---: |\n| b | 10 GB |\n| a | 9 GB |';
const edited = (text: string, ...edits: TableEdit[]) => { let node = pageDocument(text).firstChild!; for (const edit of edits) { node = editTable(node, edit)!; node.check(); } return pageMarkdown(pageSchema.nodes.doc.create(null, node)); };

test('A page goes through the editor unchanged', () => {
	for (const page of ['# Title\n\nSome **bold** and [a link](https://example.com)', '- one\n  1. deep\n- [x] done', '> [!TIP]\n> Try this\n>\n> - point', '```hcl\na = "b"\n```', table, '<!-- table {"board":"Size"} -->\n' + table, '3. three\n4. four', 'a\nb', '---']) { assert.equal(again(page), page); }
	assert.equal(again(''), '');
});

test('Rows and columns can be added, moved, copied, cleared and removed', () => {
	assert.equal(edited(table, { do: 'insert', axis: 'row', at: 3 }), table + '\n|   |   |');
	assert.equal(edited(table, { do: 'move', axis: 'column', at: 1, to: 0 }), '| Size | Name |\n| ---: | --- |\n| 10 GB | b |\n| 9 GB | a |');
	assert.equal(edited(table, { do: 'duplicate', axis: 'row', at: 1 }, { do: 'delete', axis: 'row', at: 1 }), table);
	assert.equal(edited(table, { do: 'move', axis: 'row', at: 1, to: 0 }), '| b | 10 GB |\n| --- | ---: |\n| Name | Size |\n| a | 9 GB |', 'the first row is always the header');
	assert.match(edited(table, { do: 'colour', axis: 'row', at: 1, colour: 'green' }), /"1.0":"green","1.1":"green"/);
	const one = pageDocument('| a |\n| --- |').firstChild!; assert.equal(editTable(one, { do: 'delete', axis: 'column', at: 0 }), undefined);
});

test('Sorting knows numbers and leaves the header and empty cells where they belong', () => {
	assert.equal(edited(table, { do: 'sort', at: 1, down: false }), '| Name | Size |\n| --- | ---: |\n| a | 9 GB |\n| b | 10 GB |');
	assert.deepEqual(['', '10', '9', 'b', 'A'].sort(compareCells), ['9', '10', 'A', 'b', '']);
});

test('A board is a table, and forgets the column when that column goes', () => {
	const board = newBoard(); assert.equal(board.attrs.board, 'Status');
	assert.equal(editTable(board, { do: 'set', row: 1, at: 1, text: 'Done' })!.child(1).child(1).textContent, 'Done');
	assert.equal(editTable(board, { do: 'delete', axis: 'column', at: 1 })!.attrs.board, null);
	assert.equal(editTable(board, { do: 'move', axis: 'column', at: 1, to: 2 })!.attrs.board, 'Status');
});

test('Code is coloured without changing it', () => {
	const code = 'resource "a" "b" { # note\n count = 2 }'; const types = codeTokens(code, 'terraform').map(token => token.type + ':' + code.slice(token.from, token.to));
	assert.deepEqual(types, ['word:resource', 'string:"a"', 'string:"b"', 'comment:# note', 'word:count', 'number:2']); assert.deepEqual(codeTokens(code, ''), []);
});

test('A block turns into another kind with its text and the caret where it was', () => {
	for (const [kind, text] of [['h2', '## abc'], ['tasks', '- [ ] abc'], ['numbers', '1. abc'], ['quote', '> abc'], ['warning', '> [!WARNING]\n> abc'], ['code', '```\nabc\n```']] as [BlockKind, string][]) {
		const doc = pageDocument('before\n\nabc'); const state = EditorState.create({ doc, selection: TextSelection.create(doc, 11) }); const next = state.apply(turnBlock(state, 1, kind)!);
		assert.equal(pageMarkdown(next.doc), 'before\n\n' + text); assert.equal(next.selection.$from.parent.textContent + next.selection.$from.parentOffset, 'abc2', kind);
	}
});

test('Blocks move and are added below text, or in place of an empty line', () => {
	const doc = pageDocument('a\n\nb\n\nc'); let state = EditorState.create({ doc }); assert.equal(pageMarkdown(state.apply(moveBlock(state, 0, 2)!).doc), 'b\n\nc\n\na');
	assert.equal(pageMarkdown(state.apply(insertBlocks(state, pageDocument('new').content.content)).doc), 'a\n\nnew\n\nb\n\nc');
	state = EditorState.create({ doc: pageDocument('') }); assert.equal(state.apply(insertBlocks(state, pageDocument('new').content.content)).doc.childCount, 1);
});

test('Rows from a spreadsheet paste as a table, and a page copies as Markdown', () => {
	assert.equal(pastedText('a\tb\n1\t2').content.firstChild!.type.name, 'table'); assert.equal(pastedText('just text').openStart, 1);
	const doc = pageDocument('# A\n\n- b'); assert.equal(copiedText(doc.slice(0, doc.content.size)), '# A\n\n- b');
});
