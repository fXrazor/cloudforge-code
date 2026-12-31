/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { colourRules, findColours, markColours } from './pageColours.ts';
import { chooseLine, chosenBlock, chosenPos, colourHere, countText, emojiBlocks, groupBlocks, indent, keepChosen, nextLine, outdent, paintText, stretchChoice, toggleLook, ungroup } from './pageEditor/blockChoice.ts';
import { moveLine } from './pageEditor/pageLines.ts';
import { codeTokens } from './codeTokens.ts';
import { pageDocument, pageMarkdown, pageSchema } from './pageEditor/pageSchema.ts';
import { EditorState, TextSelection } from 'prosemirror-state';
import { buildTocTree, calendarMatrix, copiedText, deleteBlocks, duplicateBlocks, formatDateResult, headingNodes, insertBlocks, isoDate, monthGrid, moveBlock, parseYmd, pastedText, selectedBlocks, shiftBlocks, turnBlock, turnBlocks, ymdDate, type BlockKind } from './pageEditor/pagePlugins.ts';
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

const at = (text: string, from: number, to = from) => { const doc = pageDocument(text); return EditorState.create({ doc, plugins: [chosenBlock], selection: TextSelection.create(doc, from, to) }); };
test('One block stays chosen through colours, moves and another kind, and not through typing', () => {
	let state = at('one\n\ntwo\n\n- a\n- b', 1); state = state.apply(chooseLine(state.tr, 5)); assert.equal(chosenPos(state), 5); assert.equal(state.doc.textBetween(state.selection.from, state.selection.to), 'two');
	state = state.apply(paintText(state, { on: 'text', colour: 'teal' })); assert.equal(chosenPos(state), 5); assert.equal(pageMarkdown(state.doc), 'one\n\n<span class="teal">two</span>\n\n- a\n- b');
	const before = { pos: 5, node: state.doc.nodeAt(5)!, several: false }; const moved = state.apply(keepChosen(moveLine(state, 5, -1)!, before)); assert.equal(chosenPos(moved), 0);
	const turned = state.apply(keepChosen(turnBlock(state, 1, 'h2')!, before)); assert.equal(chosenPos(turned), 5); assert.equal(turned.doc.nodeAt(5)!.type.name, 'heading');
	assert.equal(chosenPos(state.apply(state.tr.insertText('x'))), undefined); assert.equal(chosenPos(state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)))), undefined);
	const item = state.apply(chooseLine(state.tr, 11)); assert.equal(item.doc.textBetween(item.selection.from, item.selection.to), 'a'); assert.equal(nextLine(item.doc, 11, 1), 16); assert.equal(nextLine(item.doc, 11, -1), 5); assert.equal(nextLine(item.doc, 0, -1), undefined);
	const both = moved.apply(stretchChoice(moved, 1)!); assert.deepEqual(selectedBlocks(both), { first: 0, last: 1 }); assert.equal(chosenPos(both.apply(stretchChoice(both, -1)!)), 0);
});
test('Blocks are grouped and let go again, and a list goes in whole', () => {
	const grouped = '<!-- group -->\n\none\n\ntwo\n\n<!-- /group -->'; let state = at('one\n\ntwo\n\n- a\n- b', 1); const made = state.apply(groupBlocks(state, 0, 10)!); assert.equal(pageMarkdown(made.doc), grouped + '\n\n- a\n- b'); assert.equal(chosenPos(made), 0); assert.equal(again(grouped), grouped);
	assert.equal(pageMarkdown(made.apply(ungroup(made, 0)!).doc), 'one\n\ntwo\n\n- a\n- b'); state = state.apply(groupBlocks(state, 11, 16)!); assert.equal(pageMarkdown(state.doc), 'one\n\ntwo\n\n<!-- group -->\n\n- a\n- b\n\n<!-- /group -->');
	const nested = '<!-- group -->\n\n<!-- columns -->\n\n<!-- column -->\n\na\n\n<!-- column -->\n\n<!-- group -->\n\nb\n\n<!-- /group -->\n\n<!-- /columns -->\n\n<!-- /group -->'; assert.equal(again(nested), nested);
	assert.equal(pageDocument('<!-- group -->\n\nnever ends').lastChild!.textContent, 'never ends');
});
test('A look goes over all of the text first, and a colour is told apart from another', () => {
	const state = at('one **two**', 1, 8); const bold = state.apply(toggleLook(state, 1, 8, pageSchema.marks.bold)); assert.equal(pageMarkdown(bold.doc), '**one two**'); assert.equal(pageMarkdown(bold.apply(toggleLook(bold, 1, 8, pageSchema.marks.bold)).doc), 'one two');
	const sky = state.apply(paintText(state, { on: 'background', colour: 'sky' }, true)); assert.equal(colourHere(sky.doc, 1, 8, pageSchema.marks.highlight), 'sky'); const red = sky.apply(paintText(sky, { on: 'background', colour: 'red' }, true)); assert.equal(colourHere(red.doc, 1, 8, pageSchema.marks.highlight), 'red'); assert.equal(colourHere(red.apply(paintText(red, { on: 'background', colour: 'red' }, true)).doc, 1, 8, pageSchema.marks.highlight), null);
	const part = state.apply(state.tr.addMark(1, 3, pageSchema.marks.colour.create({ colour: 'red' }))); assert.equal(colourHere(part.doc, 1, 8, pageSchema.marks.colour), undefined);
});
test('Lines go into a list and out of it', () => {
	const run = (state: EditorState, command: typeof indent) => { let next = state; return command(state, tr => { next = state.apply(tr); }) ? pageMarkdown(next.doc) : undefined; };
	assert.equal(run(at('one', 2), indent), '- one'); assert.equal(run(at('- [x] a\n\nb', 8), indent), '- [x] a\n- [ ] b'); assert.equal(run(at('- a\n- b', 8), indent), '- a\n  - b'); assert.equal(run(at('- a', 3), indent), undefined); assert.equal(run(at('- a', 3), outdent), 'a'); assert.equal(run(at('one', 2), outdent), undefined); assert.equal(run(at('# one', 2), indent), undefined);
});
test('An emoji goes in front of a block, once, and is counted as one character', () => {
	const state = at('# one\n\n- 🚀 two', 1); const put = (sign?: string) => pageMarkdown(state.apply(emojiBlocks(state, [0, 5], sign)!).doc); assert.equal(put('✅'), '# ✅ one\n\n- ✅ two'); assert.equal(put(), '# one\n\n- two'); assert.deepEqual(countText('Stop it. Now  🚀'), { words: 3, characters: 14, sentences: 2 });
});
test('Every colour has its rules in the style sheet, and is found by its name', () => {
	const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(/\r/g, ''); assert.ok(css.includes(colourRules(false)) && css.includes(colourRules(true, '.theme-dark ')), 'Run colourRules again and paste what it writes'); assert.equal(markColours.length, 18);
	assert.ok(findColours('text', 'blue').includes('sky')); assert.deepEqual(findColours('background', 'text'), []); assert.deepEqual(findColours('text', 'teal text'), ['teal']); assert.deepEqual(findColours('text', 'zz'), []);
	for (const colour of markColours) { const text = `<span class="${colour}">a</span> <mark class="${colour}">b</mark>`; assert.equal(again(text), colour === 'yellow' ? '<span class="yellow">a</span> ==b==' : text); }
});

test('The date picker formats a stable date and builds a full 7-column month grid for every month', () => {
	const written = isoDate(2026, 0, 5);
	assert.equal(typeof written, 'string');
	assert.match(written, /2026/);
	assert.match(written, /5/);
	for (let month = 0; month < 12; month++) {
		const grid = monthGrid(2026, month);
		assert.equal(grid.length % 7, 0, `month ${month} should pad to full weeks`);
		const days = grid.filter((day): day is number => day !== null);
		const expected = new Date(2026, month + 1, 0).getDate();
		assert.deepEqual(days, Array.from({ length: expected }, (_, i) => i + 1));
	}
	assert.equal(monthGrid(2024, 1).filter((day): day is number => day !== null).length, 29, 'leap year February has 29 days');
	const dec2026 = calendarMatrix(2026, 11);
	assert.equal(dec2026.length, 42);
	assert.equal(dec2026.filter(cell => !cell.outside).length, 31);
	assert.equal(dec2026[0].outside, true, 'December 2026 starts on Tuesday so Sunday/Monday come from November');
	assert.equal(ymdDate(2026, 11, 27), '2026-12-27');
	assert.deepEqual(parseYmd('2026-12-27'), { year: 2026, month: 11, day: 27 });
	const range = formatDateResult({ year: 2026, month: 11, day: 27 }, { year: 2027, month: 0, day: 2 });
	assert.match(range.formatted, /2026.*–.*2027/);
	const timed = formatDateResult({ year: 2026, month: 11, day: 27 }, undefined, '16:34');
	assert.match(timed.formatted, /16:34/);
});

test('The page outline nests headings in hierarchy and skips headings inside quotes or toggles', () => {
	const doc = pageDocument('# Overview\n\n### Deep note\n\n## Network\n\n### Subnets\n\n> # Quoted\n\n<details open>\n<summary>Fold</summary>\n\n# Inside toggle\n\n</details>\n\n# Rollout');
	const headings = headingNodes(doc);
	assert.deepEqual(headings.map(item => [item.level, item.text]), [[1, 'Overview'], [3, 'Deep note'], [2, 'Network'], [3, 'Subnets'], [1, 'Rollout']]);
	const tree = buildTocTree(headings);
	assert.equal(tree.length, 2);
	assert.equal(tree[0].text, 'Overview');
	assert.deepEqual(tree[0].children.map(child => child.text), ['Deep note', 'Network']);
	assert.deepEqual(tree[0].children[1].children.map(child => child.text), ['Subnets']);
	assert.equal(tree[1].text, 'Rollout');
});
