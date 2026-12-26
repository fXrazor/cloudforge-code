/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { writeText } from './markdownBlocks.ts';
import { findEmoji } from './pageEditor/emoji.ts';
import { addLine, caretLine, colourLine, deleteLine, dropLine, duplicateLine, moveCaretLine, moveLine, newColumns, stackColumns, turnLine } from './pageEditor/pageLines.ts';
import { insertBlocks, menuWord, turnInto } from './pageEditor/pagePlugins.ts';
import { pageDocument, pageMarkdown, pageSchema } from './pageEditor/pageSchema.ts';
import { tableCsv } from './pageEditor/tableEdits.ts';

/** The page with the caret in the line that has this text. */
function on(markdown: string, text: string) {
	const doc = pageDocument(markdown); let at = -1; doc.descendants((node, pos) => { if (node.isText && node.text!.includes(text) && at < 0) { at = pos + node.text!.indexOf(text); } });
	const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) }); const line = caretLine(state)!; return { state, line, pos: line.pos };
}
const after = (state: EditorState, tr: Transaction | undefined) => { assert.ok(tr); tr.doc.check(); return pageMarkdown(state.apply(tr).doc); };
const LIST = '- one\n- two\n  - below\n- three';
const COLUMNS = '<!-- columns 2 1 -->\n\n<!-- column -->\n\nleft\n\n<!-- column -->\n\nright\n\n<!-- /columns -->';

test('one item of a list becomes another kind and the rest stays a list', () => {
	const { state, pos } = on(LIST, 'two'); const turned = (kind: Parameters<typeof turnLine>[2]) => after(state, turnLine(state, pos, kind, turnInto));
	assert.equal(turned('h2'), '- one\n\n## two\n\n- below\n\n<!-- -->\n\n- three'); assert.equal(turned('tasks'), '- one\n- [ ] two\n  - below\n- three'); assert.equal(turned('numbers'), '- one\n\n1. two\n   - below\n\n- three');
	assert.equal(turned('toggle'), '- one\n\n<details open>\n<summary>two</summary>\n\n- below\n\n</details>\n\n- three'); assert.equal(turned('note'), '- one\n\n> [!NOTE]\n> two\n>\n> - below\n\n- three');
	const nested = on(LIST, 'below'); assert.equal(turnLine(nested.state, nested.pos, 'h1', turnInto), undefined); assert.equal(after(nested.state, turnLine(nested.state, nested.pos, 'tasks', turnInto)), '- one\n- two\n  - [ ] below\n- three');
	const plain = on('a\n\nb', 'b'); assert.equal(after(plain.state, turnLine(plain.state, plain.pos, 'h4', turnInto)), 'a\n\n#### b');
});

test('lines move, double, disappear and take a colour, in lists too', () => {
	const { state, line, pos } = on(LIST, 'two');
	assert.equal(after(state, moveLine(state, pos, -1)), '- two\n  - below\n- one\n- three'); assert.equal(after(state, moveLine(state, pos, Infinity)), '- one\n- three\n- two\n  - below'); assert.equal(after(state, duplicateLine(state, pos)), '- one\n- two\n  - below\n- two\n  - below\n- three');
	assert.equal(after(state, deleteLine(state, pos)), '- one\n- three'); assert.equal(after(state, colourLine(state, line, pageSchema.marks.colour, 'red')), '- one\n- <span class="red">two</span>\n  - below\n- three'); assert.equal(after(state, addLine(state, pos, true, 'new')), '- one\n- new\n- two\n  - below\n- three');
	const last = on(LIST, 'below'); assert.equal(after(last.state, deleteLine(last.state, last.pos)), '- one\n- two\n- three');
	const whole = on('- a\n\ntext', 'a'); assert.equal(after(whole.state, moveCaretLine(whole.state, 1)), 'text\n\n- a'); assert.equal(after(whole.state, deleteLine(whole.state, whole.pos)), 'text');
	const moved = state.apply(moveLine(state, pos, -1)!); assert.equal(moved.selection.$from.parent.textContent, 'two');
});

test('columns are kept in the file, and go when only one is left', () => {
	assert.equal(pageMarkdown(pageDocument(COLUMNS)), COLUMNS); const { state, pos } = on(COLUMNS, 'right'); assert.equal(after(state, deleteLine(state, pos)), 'left');
	assert.equal(after(state, stackColumns(state, 0)), 'left\n\nright'); assert.equal(after(state, insertBlocks(state, [pageSchema.nodes.horizontal_rule.create()])).includes('right\n\n---\n\n<!-- /columns'), true);
	const empty = pageMarkdown(pageSchema.nodes.doc.create(null, newColumns(3))); assert.equal(pageMarkdown(pageDocument(empty)), empty);
	assert.equal(pageMarkdown(pageDocument('```\n<!-- columns -->\n```')), '```\n<!-- columns -->\n```'); assert.match(pageMarkdown(pageDocument('<!-- columns -->\n\nno end')), /columns[\s\S]*no end/);
});

test('a dragged line lands above, below or beside another block', () => {
	const { state, pos } = on('a\n\nb\n\n- x\n- y', 'a'); const b = 3;
	assert.equal(after(state, dropLine(state, pos, { pos: b, beside: true })), '<!-- columns -->\n\n<!-- column -->\n\nb\n\n<!-- column -->\n\na\n\n<!-- /columns -->\n\n- x\n- y'); assert.equal(after(state, dropLine(state, pos, { pos: 6 })), 'b\n\na\n\n- x\n- y');
	const item = on('a\n\nb\n\n- x\n- y', 'x'); assert.equal(after(item.state, dropLine(item.state, item.pos, { pos: 0 })), '- x\n\na\n\nb\n\n- y'); assert.equal(dropLine(item.state, item.pos, { pos: item.pos }), undefined);
	const out = on(COLUMNS + '\n\nend', 'left'); const size = out.state.doc.content.size; assert.equal(after(out.state, dropLine(out.state, out.pos, { pos: size })), 'right\n\nend\n\nleft');
	const third = on(COLUMNS + '\n\nend', 'end'); assert.equal(third.state.apply(dropLine(third.state, third.pos, { pos: 0, beside: true })!).doc.firstChild!.childCount, 3);
	assert.equal(dropLine(out.state, 0, { pos: 0, beside: true }), undefined);
});

test('formulas are kept and money is not a formula', () => {
	for (const text of ['Euler $e^{i\\pi}+1=0$ is **nice** and $x$.', 'costs $5 and $10 a month', '$HOME/$USER and ${var.a}-${b}', '`$x$`', '**$x$** end', 'a \\$x\\$ b', '| a | b |\n| --- | --- |\n| $x$ | \\$5 |'.replace('\\$5', '$5')]) { assert.equal(pageMarkdown(pageDocument(text)), text); }
	assert.equal(pageMarkdown(pageDocument('$$\na+b\n$$\n\nend')), '```math\na+b\n```\n\nend'); assert.equal(pageDocument('pay $5/$10 or 5$ to 6$').textContent, 'pay $5/$10 or 5$ to 6$'); assert.equal(writeText([{ text: 'if $a$ is set', marks: {} }]), 'if \\$a\\$ is set');
});

test('emoji are found by what they mean, and a table goes to a spreadsheet safely', () => {
	assert.equal(findEmoji('check')[0].sign, '✅'); assert.ok(findEmoji('cost').some(item => item.sign === '💰')); const typed = on('time :war', ':war').state; assert.equal(menuWord(typed.apply(typed.tr.setSelection(TextSelection.create(typed.doc, 10))))?.sign, ':');
	assert.equal(tableCsv(pageDocument('| a | b |\n| --- | --- |\n| x, y | =1+1 |\n| -5 | "q" |').firstChild!), 'a,b\r\n"x, y",\'=1+1\r\n-5,"""q"""');
});
