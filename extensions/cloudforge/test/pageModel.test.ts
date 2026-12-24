/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { editorRef, fromEditorLinks, joinPath, newPageText, pageBody, pageFileName, pageLinks, PageNames, pictureRef, readPageText, readProperties, relativePath, relinkPage, smallestChange, toEditorLinks, wikiRef, withBody, withHeading, withProperty, withStatus, withTask } from '../src/documents/pageModel.ts';
import { keptPage } from '../src/documents/pageProtocol.ts';

const page = '---\n# kept\ntype: runbook\ntags:\n  - azure\n  - net\nowner: "Sam: ops"\ndue: 2026-12-31\ndone: false\npoints: 3\nlinks: [a, "b, c"]\nodd:\n  deep: 1\n---\n\n# Restart\n\nSee [[Key rotation|keys]] and [plan](../plans/My%20plan.md#top). #urgent\n\n- [ ] Check [[Key rotation]]\n- [x] Done\n\n```sh\n- [ ] not a task [[no]]\n```\n';

test('properties are read, and what is richer than a value is kept but not offered', () => {
	assert.deepEqual(readProperties(page), [{ key: 'type', value: 'runbook' }, { key: 'tags', value: ['azure', 'net'] }, { key: 'owner', value: 'Sam: ops' }, { key: 'due', value: '2026-12-31' }, { key: 'done', value: false }, { key: 'points', value: 3 }, { key: 'links', value: ['a', 'b, c'] }, { key: 'odd' }]);
	assert.deepEqual(readProperties('---\nnot yaml\n---\n'), []); assert.deepEqual(readProperties('# Page\n---\na: b\n---\n'), []); assert.deepEqual(readProperties('---\na: b\n'), [], 'never closed');
});

test('setting a property touches only its own lines', () => {
	const next = withProperty(page, 'due', '2027-01-05'); assert.equal(next, page.replace('due: 2026-12-31', 'due: 2027-01-05'));
	assert.equal(withProperty(page, 'tags', ['x']), page.replace('  - azure\n  - net\n', '  - x\n')); assert.equal(withProperty(page, 'odd', undefined), page.replace('odd:\n  deep: 1\n', ''));
	assert.equal(withProperty('Hello\n', 'type', 'note'), '---\ntype: note\n---\n\nHello\n'); assert.equal(withProperty('Hello', 'type', undefined), 'Hello');
	assert.equal(withProperty('---\r\na: 1\r\n---\r\nx\r\n', 'b', true), '---\r\na: 1\r\nb: true\r\n---\r\nx\r\n');
	for (const value of ['yes: no', '[[Page]]', 'true', '12', '- x', '#tag', ' space', 'a "quoted" word', '', 'plain text', '2026-01-01', 'line\nbreak']) { assert.deepEqual(readProperties(withProperty('', 'k', value))[0], { key: 'k', value }, value); }
	assert.equal(withProperty('x', 'bad\nkey', '1'), 'x');
});

test('the body changes without the properties, and the other way round', () => {
	assert.ok(pageBody(page).startsWith('# Restart\n\nSee')); const next = withBody(page, 'New'); assert.ok(next.endsWith('---\n\nNew\n')); assert.deepEqual(readProperties(next), readProperties(page));
	assert.equal(withBody('a\r\nb\r\n', 'c\nd'), 'c\r\nd\r\n'); assert.equal(withBody('', ''), '');
});

test('links, to-dos, tags and headings are found, but not inside code', () => {
	const read = readPageText(page); assert.deepEqual(read.links, [{ kind: 'page', target: 'Key rotation', wiki: true }, { kind: 'page', target: '../plans/My plan.md' }]);
	assert.deepEqual(read.tasks, [{ line: 19, text: 'Check Key rotation', done: false }, { line: 20, text: 'Done', done: true }]); assert.equal(page.split('\n')[19], '- [ ] Check [[Key rotation]]');
	assert.deepEqual(read.tags, ['azure', 'net', 'urgent']); assert.deepEqual(read.headings, [{ level: 1, text: 'Restart', line: 15 }]); assert.equal(page.split('\n')[15], '# Restart');
	assert.deepEqual(pageLinks('[vm](#azurerm_linux_virtual_machine.web) [top](#top) [x](https://a.b/c.md) ![p](a.png) `[[no]]` [[Yes#Part]]'), [{ kind: 'resource', target: 'azurerm_linux_virtual_machine.web' }, { kind: 'page', target: 'Yes', wiki: true }]);
});

test('ticking a to-do changes one mark, and nothing when the page moved on', () => {
	const [task] = readPageText(page).tasks; const next = withTask(page, task, true); assert.equal(next, page.replace('- [ ] Check', '- [x] Check')); assert.equal(withTask('other\n' + page, task, true), 'other\n' + page);
});

test('names find the page that was meant', () => {
	const names = new PageNames([{ path: 'docs/Key rotation.md', title: 'Key rotation' }, { path: 'docs/old/Plan.md', title: 'Plan', aliases: ['The plan'] }, { path: 'docs/Plan.md', title: 'Plan' }]);
	assert.equal(names.find({ kind: 'page', target: 'key ROTATION', wiki: true }, 'docs/a.md'), 'docs/Key rotation.md'); assert.equal(names.find({ kind: 'page', target: 'Plan', wiki: true }, 'docs/old/b.md'), 'docs/old/Plan.md');
	assert.equal(names.find({ kind: 'page', target: 'Plan', wiki: true }, 'x.md'), 'docs/Plan.md'); assert.equal(names.find({ kind: 'page', target: 'old/Plan', wiki: true }, 'x.md'), 'docs/old/Plan.md'); assert.equal(names.find({ kind: 'page', target: 'The plan', wiki: true }, 'x.md'), 'docs/old/Plan.md');
	assert.equal(names.find({ kind: 'page', target: '../Plan.md' }, 'docs/old/b.md'), 'docs/Plan.md'); assert.equal(names.find({ kind: 'page', target: '../../../x.md' }, 'docs/b.md'), undefined);
	assert.equal(joinPath('docs', './a//b.md'), 'docs/a/b.md'); assert.equal(relativePath('docs/work', 'docs/a.md'), '../a.md'); assert.equal(relativePath('', 'docs/a.md'), 'docs/a.md');
});

test('renaming or moving a page keeps every link to and from it', () => {
	const names = new PageNames([{ path: 'docs/A.md', title: 'A' }, { path: 'docs/B.md', title: 'B' }]); const moved = { before: 'docs/A.md', after: 'docs/work/A (new).md' };
	assert.equal(relinkPage('[[A]] [[a#Part|one]] [x](A.md#top "t") [y](B.md) `[[A]]` [[B]]', 'docs/B.md', moved, names), '[[A (new)]] [[A (new)#Part|one]] [x](work/A%20%28new%29.md#top "t") [y](B.md) `[[A]]` [[B]]');
	assert.equal(relinkPage('![p](img/a.png) [b](B.md) [w](https://x.y) [[B]] [r](#aws_vpc.main)', 'docs/A.md', moved, names), '![p](../img/a.png) [b](../B.md) [w](https://x.y) [[B]] [r](#aws_vpc.main)');
});

test('links the page editor does not know survive a visit to it', () => {
	for (const text of ['[[Key rotation]]', '[[docs/Key (old)|the keys]]', '[[Page#Part]]', '![[diagram.png]]', '![A chart](img/a%20b.png)', '![](x.png)', '![t](x.png "Title")', '[file](../a/b.pdf)', '[f](<a b.md>)', '[web](https://a.b/c)', '[local](http://localhost:80)', '[vm](#azurerm_x.y)', '`[[code]]`', '```\n[[a]](b.md)\n```', '1 [[A]] 2 [[A]]']) {
		const inside = toEditorLinks(text); assert.equal(fromEditorLinks(inside), text, inside); for (const [, link] of inside.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)]*)\)/g)) { assert.match(link, /^(?:https:|#)[^\s()<>"]*$/); }
	}
});

test('file names work on Windows', () => {
	assert.equal(pageFileName('Why: A/B? [draft] #1'), 'Why A B draft 1'); assert.equal(pageFileName('  ...  '), 'Untitled'); assert.equal(pageFileName('CON'), 'CON page'); assert.equal(pageFileName('Notes. '), 'Notes');
});
test('finishing work notes the day, taking it up again clears it', () => {
	const done = withStatus('---\ntype: work\nstatus: To do\n---\nText', 'Done', '2026-12-23'); assert.equal(done, '---\ntype: work\nstatus: Done\nfinished: 2026-12-23\n---\nText'); assert.equal(withStatus(done, 'Done', '2027-01-01'), done);
	assert.equal(withStatus(done, 'In progress', '2027-01-01'), '---\ntype: work\nstatus: In progress\n---\nText');
});
test('the smallest change never splits a line break or a character', () => {
	const apply = (before: string, after: string) => { const change = smallestChange(before, after); return change ? before.slice(0, change.from) + change.text + before.slice(change.to) : before; };
	for (const [before, after] of [['a\r\nb', 'a\r\n\r\nb'], ['aaa', 'aa'], ['', 'x'], ['x', ''], ['😀 a', '😁 a'], ['same', 'same']]) { assert.equal(apply(before, after), after); }
	assert.deepEqual(smallestChange('one two three', 'one 2 three'), { from: 4, to: 7, text: '2' }); assert.equal(smallestChange('😀', '😁')?.from, 0);
});
test('a new page says its title only when the file name cannot', () => {
	assert.equal(newPageText('Launch', { type: 'work', status: 'To do' }, '## What\n'), '---\ntype: work\nstatus: To do\n---\n\n## What\n'); assert.match(newPageText('Is it up?', { type: 'note' }, ''), /^---\ntitle: Is it up\?\ntype: note\n---\n$/); assert.equal(newPageText('Plain', {}, ''), '\n');
	assert.deepEqual(editorRef(wikiRef('A (b)')), { kind: 'wiki', target: 'A (b)' }); assert.deepEqual(editorRef(pictureRef('assets/a b.png')), { kind: 'picture', target: 'assets/a b.png' }); assert.deepEqual(editorRef('azurerm_subnet.app'), { kind: 'resource', target: 'azurerm_subnet.app' });
});
test('properties that point to a renamed page follow it', () => {
	const names = new PageNames([{ path: 'docs/A.md', title: 'A' }, { path: 'docs/B.md', title: 'B' }]); const text = '---\npart of: "[[A]]"\nblocked by:\n  - "[[B]]"\n  - "[[a|first]]"\nowner: A\n---\nText';
	assert.equal(relinkPage(text, 'docs/B.md', { before: 'docs/A.md', after: 'docs/Bob\'s.md' }, names), '---\npart of: "[[Bob\'s]]"\nblocked by:\n  - "[[B]]"\n  - "[[Bob\'s|first]]"\nowner: A\n---\nText');
});
test('a page of the canvas is only taken when it is one', () => {
	assert.deepEqual(keptPage({ pageType: 'runbook', title: ' Restore ', body: 'Text', about: 'azurerm_key_vault.shop', other: 1 }), { pageType: 'runbook', title: 'Restore', body: 'Text', about: 'azurerm_key_vault.shop' });
	assert.deepEqual(keptPage({ pageType: 'note', title: 'A', body: '', about: '../x' }), { pageType: 'note', title: 'A', body: '' });
	for (const wrong of [undefined, null, 'x', {}, { pageType: '../x', title: 'A', body: '' }, { pageType: 'note', title: ' ', body: '' }, { pageType: 'note', title: 'A' }]) { assert.equal(keptPage(wrong), undefined); }
});
test('the heading that repeats the title follows a rename, other headings stay', () => {
	assert.equal(withHeading('---\ntype: note\n---\n\n# Old name\n\n# Old name\n', 'Old name', 'New'), '---\ntype: note\n---\n\n# New\n\n# Old name\n');
	assert.equal(withHeading('Text\n# Old\n', 'Old', 'New'), 'Text\n# Old\n'); assert.equal(withHeading('# Old and more', 'Old', 'New'), '# Old and more');
});
