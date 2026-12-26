/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { codeTokens } from './codeTokens.ts';
import { pageDocument, pageMarkdown, pageSchema } from './pageEditor/pageSchema.ts';
import { EditorState, TextSelection } from 'prosemirror-state';
import { colourBlocks, copiedText, deleteBlocks, duplicateBlocks, insertBlocks, moveBlock, pastedText, selectedBlocks, shiftBlocks, turnBlock, turnBlocks, type BlockKind } from './pageEditor/pagePlugins.ts';
import { askedNow, askedPart, markAsked, pageAround, pagePart, withAnswer, wordChanges } from './pageEditor/pageHelp.ts';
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

const TOGGLE = '<details open>\n<summary>abc</summary>\n\n</details>';
test('A toggle keeps its title and what is below it, both ways', () => {
	const full = '<details>\n<summary>Why</summary>\n\nbecause\n\n- one\n\n</details>'; assert.equal(again(full), full); assert.equal(again(TOGGLE), TOGGLE);
	const state = EditorState.create({ doc: pageDocument('abc') }); assert.equal(pageMarkdown(state.apply(turnBlock(state, 0, 'toggle')!).doc), TOGGLE);
	const back = EditorState.create({ doc: pageDocument(full) }); assert.equal(pageMarkdown(back.apply(turnBlock(back, 0, 'text')!).doc), 'Why\n\nbecause\n\n- one'); assert.equal(pageMarkdown(back.apply(turnBlock(back, 0, 'quote')!).doc), '> Why\n>\n> because\n>\n> - one');
});

const whole = (text: string, first: number, last: number) => { const doc = pageDocument(text); let from = 0; for (let at = 0; at < first; at++) { from += doc.child(at).nodeSize; } let to = from; for (let at = first; at <= last; at++) { to += doc.child(at).nodeSize; } return EditorState.create({ doc, plugins: [askedPart], selection: TextSelection.create(doc, from + 1, to - 1) }); };
test('Several blocks change, move, copy, colour and go together', () => {
	const state = whole('a\n\nb\n\nc', 0, 1); const { first, last } = selectedBlocks(state); assert.deepEqual([first, last], [0, 1]); const after = (tr: Parameters<typeof state.apply>[0] | undefined) => pageMarkdown(state.apply(tr!).doc);
	assert.equal(after(turnBlocks(state, first, last, 'tasks')), '- [ ] a\n- [ ] b\n\nc'); assert.equal(after(turnBlocks(state, first, last, 'h2')), '## a\n\n## b\n\nc'); assert.equal(after(turnBlocks(state, first, last, 'tip')), '> [!TIP]\n> a\n>\n> b\n\nc'); assert.equal(after(turnBlocks(state, first, last, 'toggle')), '<details open>\n<summary>a</summary>\n\nb\n\n</details>\n\nc'); assert.equal(after(turnBlocks(state, first, last, 'code')), '```\na\nb\n```\n\nc');
	const moved = state.apply(shiftBlocks(state, first, last, 1)!); assert.equal(pageMarkdown(moved.doc), 'c\n\na\n\nb'); assert.deepEqual(selectedBlocks(moved), { first: 1, last: 2 }); assert.equal(pageMarkdown(moved.apply(shiftBlocks(moved, 1, 2, -1)!).doc), 'a\n\nb\n\nc'); assert.equal(shiftBlocks(state, 0, 1, -1), undefined);
	assert.equal(after(duplicateBlocks(state, 0, 1)), 'a\n\nb\n\na\n\nb\n\nc'); assert.equal(after(deleteBlocks(state, 0, 1)), 'c'); assert.equal(after(deleteBlocks(state, 0, 2)), '');
	assert.equal(after(colourBlocks(state, 0, 1, pageSchema.marks.colour, 'blue')), '<span class="blue">a</span>\n\n<span class="blue">b</span>\n\nc');
});

test('An answer goes where it was asked for, and never over text that changed since', () => {
	const doc = pageDocument('one **two** three\n\nfour'); let state = EditorState.create({ doc, plugins: [askedPart], selection: TextSelection.create(doc, 5, 8) }); const part = pagePart(state); assert.deepEqual([part.markdown, part.inline, part.kind], ['**two**', true, 'text']);
	assert.equal(pageMarkdown(state.apply(withAnswer(state, part, '*2*', 'replace')).doc), 'one *2* three\n\nfour'); assert.equal(pageMarkdown(state.apply(withAnswer(state, part, 'below', 'below')).doc), 'one **two** three\n\nbelow\n\nfour'); assert.equal(pageMarkdown(state.apply(withAnswer(state, part, '- a\n- b', 'replace')).doc), 'one  three\n\n- a\n- b\n\nfour');
	state = state.apply(markAsked(state, part)); state = state.apply(state.tr.insertText('zero ', 1)); assert.equal(askedNow(state, part)?.from, 10); assert.equal(pageMarkdown(state.apply(withAnswer(state, askedNow(state, part)!, '2', 'replace')).doc), 'zero one 2 three\n\nfour');
	state = state.apply(state.tr.insertText('X', 11)); assert.equal(askedNow(state, part), undefined);
	const both = whole('a\n\nb\n\nc', 0, 1); assert.equal(pagePart(both).markdown, 'a\n\nb'); assert.equal(pageMarkdown(both.apply(withAnswer(both, pagePart(both), '| x |\n| --- |\n| 1 |', 'replace')).doc), '| x |\n| --- |\n| 1 |\n\nc');
	const empty = EditorState.create({ doc: pageDocument('') }); assert.equal(pagePart(empty).kind, 'nothing'); assert.equal(pageMarkdown(empty.apply(withAnswer(empty, pagePart(empty), '# New', 'below')).doc), '# New');
	const code = whole('```hcl\na = 1\n```\n\nend', 0, 0); assert.equal(pagePart(code).kind, 'code'); assert.ok(pageAround(EditorState.create({ doc: pageDocument('word '.repeat(9000)) }), { from: 0, to: 5, inline: true, markdown: '', kind: 'text' }).length <= 16_000);
});

test('Changes are shown word by word, and not for a text that is all new', () => {
	assert.deepEqual(wordChanges('the old bucket', 'the new bucket'), [{ kind: 'same', text: 'the ' }, { kind: 'gone', text: 'old' }, { kind: 'new', text: 'new' }, { kind: 'same', text: ' bucket' }]); assert.equal(wordChanges('one two three', 'four five six'), undefined);
});
