/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { joined, markColours, plainText, readPage, readText, writePage, writeText, type Marks, type Run } from './markdownBlocks.ts';
import { docKindIds, docKinds } from './elementDocs.ts';

const again = (text: string) => writePage(readPage(text));

test('Text formatting reads and writes back', () => {
	for (const text of ['**bold** and *italic* and ***both***', '~~gone~~ ==bright== <u>under</u> `code`', '<mark class="red">hot</mark>', '[docs](https://example.com/a_b) here', 'see https://example.com/x_y.', '**a *b* c**', 'snake_case_name and a_b', '``a ` b``'.replace('``a ` b``', '`` a ` b ``')]) { assert.equal(writeText(readText(text)), text); }
	assert.deepEqual(readText('vm_app_01 is fine'), [{ text: 'vm_app_01 is fine', marks: {} }]);
	assert.equal(plainText(readText('2 * 3 * 4')), '2 * 3 * 4');
});

test('Only secure web pages, mail and elements are links', () => {
	for (const link of ['javascript:alert(1)', 'http://example.com', 'data:text/html,x', 'vscode://x']) { assert.ok(!readText(`[x](${link})`).some(run => run.marks.link), link); }
	assert.equal(readText('[web](#azurerm_linux_virtual_machine.web)')[0].marks.link, '#azurerm_linux_virtual_machine.web');
});

test('Tables keep alignment, pipes, line breaks, colours and the board they show as', () => {
	const table = '<!-- table {"board":"State","colours":{"1.0":"green"}} -->\n| Name | State |\n| :--- | ---: |\n| a \\| b | one<br>two |\n| `x \\| y` |   |';
	assert.equal(again(table), table);
	const block = readPage(table)[0]; assert.equal(block.type, 'table');
	if (block.type === 'table') { assert.equal(plainText(block.rows[1][0].runs), 'a | b'); assert.equal(plainText(block.rows[1][1].runs), 'one\ntwo'); assert.equal(plainText(block.rows[2][0].runs), 'x | y'); assert.deepEqual(block.align, ['left', 'right']); }
});

test('Pages keep every kind of block', () => {
	const page = '# Title\n\nFirst line\nsecond line\n\n- one\n  - [x] done\n  - [ ] not yet\n- two\n\n3. three\n4. four\n\n> quoted\n>\n> - item\n\n> [!WARNING]\n> Careful\n\n```hcl\nresource "a" "b" {\n\n}\n```\n\n---\n\nEnd';
	assert.equal(again(page), page);
});

test('Text that looks like Markdown stays text', () => {
	for (const text of ['# not a heading', '- not a list', '1. not a list', '> not a quote', '*stars*', '--- ', '`ticks`', '| a | b |', '<b>tag</b>', '[a](#b)', '\\back']) {
		const back = readPage(writePage([{ type: 'paragraph', runs: [{ text: text.trim(), marks: {} }] }])); assert.deepEqual(back.map(block => block.type === 'paragraph' ? plainText(block.runs) : block.type), [text.trim()]); assert.ok(back[0].type === 'paragraph' && back[0].runs.every(run => !Object.keys(run.marks).length), text);
	}
});

test('Any mix of formatting survives being saved', () => {
	let seed = 7; const next = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit; const words = ['a', 'b c', ' d', 'e ', '*', '_x_', 'f=g', '==', '[z]', 'https', '\\', 'é', '`'];
	for (let round = 0; round < 3000; round++) {
		const runs: Run[] = joined(Array.from({ length: 1 + next(5) }, () => { const marks: Marks = { ...(next(3) ? {} : { bold: true }), ...(next(3) ? {} : { italic: true }), ...(next(5) ? {} : { strike: true }), ...(next(6) ? {} : { underline: true }), ...(next(6) ? {} : { highlight: markColours[next(3)] }), ...(next(6) ? {} : { colour: markColours[next(3)] }), ...(next(7) ? {} : { link: 'https://x.io/a' }), ...(next(9) ? {} : { code: true }) }; return { text: words[next(words.length)], marks }; }));
		const text = writeText(runs); assert.equal(plainText(readText(text)), plainText(runs), JSON.stringify(runs)); assert.equal(writeText(readText(text)), text, JSON.stringify([runs, text]));
	}
});

test('Text colours and toggles are plain Markdown that other tools can show too', () => {
	const page = 'A <span class="red">red words</span> here\n\n<details open>\n<summary>**Rollback**</summary>\n\n1. stop\n\n<details>\n<summary>Inner</summary>\n\n```html\n</details>\n```\n\n</details>\n\n</details>\n\nAfter';
	assert.equal(again(page), page); const [first, toggle, after] = readPage(page);
	assert.ok(first.type === 'paragraph' && first.runs[1].marks.colour === 'red'); assert.ok(toggle.type === 'toggle' && toggle.open && toggle.blocks.length === 2 && toggle.blocks[1].type === 'toggle' && !toggle.blocks[1].open); assert.equal(after.type, 'paragraph');
	assert.equal(readPage('<details><summary>One line</summary>\n\ntext\n</details>')[0].type, 'toggle');
	assert.equal(readPage('<details>\n<summary>Never ends</summary>\n\n# Still here').at(-1)?.type, 'heading');
	assert.deepEqual(readPage('a <span class="pwn">b</span>').map(block => block.type === 'paragraph' && plainText(block.runs)), ['a <span class="pwn">b</span>']);
	for (const text of ['<details>', '</details>', '<span class="red">x</span>']) { const [back] = readPage(writePage([{ type: 'paragraph', runs: [{ text, marks: {} }] }])); assert.ok(back.type === 'paragraph' && plainText(back.runs) === text && !back.runs[0].marks.colour, text); }
});

test('The starting pages are written the same way they read', () => { for (const id of docKindIds) { assert.equal(again(again(docKinds[id].body)), again(docKinds[id].body), id); } });
