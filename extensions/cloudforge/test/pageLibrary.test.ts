/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { mentionsOf } from '../src/documents/pageAround.ts';
import { pageLibrary, readFile, slimPage } from '../src/documents/pageLibrary.ts';
import { firstProperties, definitionOf, pageTypes, typeOf, workStatus } from '../src/documents/pageTypes.ts';
import { addMonths, blockersOf, boardColumns, isLate, monthDays, pageGraph, progressOf, searchPages, sortPages, timeline, workTotals } from '../src/documents/pageViews.ts';
import { fromPage, pictureKind } from '../src/documents/pageProtocol.ts';

const file = (path: string, text: string) => readFile({ path, text, created: 1, updated: 2 });
const files = [
	file('docs/work/Launch.md', '---\ntype: work\nstatus: In progress\npriority: High\ndue: 2026-12-20\n---\n\n## What is needed\nThe public launch. See [[Restore the database]] and [[Not written]].\n- [x] One\n- [ ] Two'),
	file('docs/work/Private endpoint.md', '---\ntype: work\nstatus: done\npart of: "[[Launch]]"\n---\nFor [the key vault](#azurerm_key_vault.main)'),
	file('docs/work/Load test.md', '---\ntype: work\npart of: "[[Launch]]"\nblocked by:\n  - "[[Private endpoint]]"\n  - "[[Cost check]]"\nstart: 2026-12-21\ndue: 2027-01-08\nabout: azurerm_linux_virtual_machine.app\n---'),
	file('docs/work/Cost check.md', '---\ntype: work\nstatus: todo\npriority: Urgent\n---\n#finops'),
	file('docs/work/Old idea.md', '---\ntype: work\nstatus: Cancelled\npart of: "[[Launch]]"\n---'),
	file('docs/runbooks/restore.md', '---\ntype: Runbook\ntitle: Restore the database\naliases: [DB restore]\n---\nUse before Launch goes wrong.'),
	file('docs/2026-12-23.md', 'Today: [[DB restore]]'), file('README.md', '# Hello\nLaunch notes: [the page](docs/work/Launch.md)'),
];
const { pages } = pageLibrary(files, 'docs'); const page = (title: string) => pages.find(item => item.title === title)!;
const find = (name: string) => pages.find(item => item.title.toLowerCase() === name.toLowerCase());

test('pages know their type, title and links', () => {
	assert.deepEqual(page('Launch').links, ['docs/runbooks/restore.md']); assert.deepEqual(page('Launch').missing, ['Not written']); assert.equal(page('Restore the database').type, 'runbook');
	assert.equal(page('2026-12-23').type, 'daily'); assert.equal(page('README').type, ''); assert.deepEqual(page('README').links, ['docs/work/Launch.md']); assert.deepEqual(page('2026-12-23').links, ['docs/runbooks/restore.md']);
	assert.deepEqual(page('Private endpoint').resources, ['azurerm_key_vault.main']); assert.deepEqual(page('Load test').resources, ['azurerm_linux_virtual_machine.app']); assert.deepEqual(page('Load test').links.length, 3);
	assert.match(page('Launch').excerpt, /^The public launch\. See Restore the database and Not written\. One · Two/); assert.equal(slimPage(page('Launch')).excerpt, '');
});
test('a mention without a link is found, a link is not a mention', () => { assert.deepEqual(mentionsOf(page('Launch'), files, pages).map(item => item.page.path), ['docs/runbooks/restore.md']); assert.deepEqual(mentionsOf(page('2026-12-23'), files, pages), []); });
test('the board has a column for every step, with odd words in the right one', () => {
	const work = pages.filter(item => item.type === 'work'); const columns = boardColumns(work, 'status', 'work');
	assert.deepEqual(columns.map(item => [item.value, item.pages.map(inside => inside.title)]), [['Backlog', ['Load test']], ['To do', ['Cost check']], ['In progress', ['Launch']], ['Done', ['Private endpoint']], ['Cancelled', ['Old idea']]]);
	assert.deepEqual(boardColumns(work, 'part of').map(item => [item.value, item.pages.length]), [['', 2], ['Launch', 3]]); assert.equal(workStatus('in-progress'), 'In progress'); assert.equal(workStatus(undefined), 'Backlog');
});
test('totals, progress and what is in the way', () => {
	const work = pages.filter(item => item.type === 'work'); assert.deepEqual(workTotals(work, '2026-12-23', find), { open: 3, doing: 1, done: 1, late: 1, blocked: 1, percent: 25 });
	assert.deepEqual(progressOf(page('Launch'), pages, find), { done: 1, all: 2 }); assert.deepEqual(blockersOf(page('Load test'), find).map(item => item.title), ['Cost check']); assert.equal(isLate(page('Launch'), '2026-12-20'), false);
});
test('search by words and by property', () => {
	const titles = (query: string) => searchPages(pages, query).map(item => item.title); assert.deepEqual(titles('type:work status:done'), ['Private endpoint']); assert.deepEqual(titles('tag:finops'), ['Cost check']); assert.deepEqual(titles('part_of:launch -status:cancelled'), ['Load test', 'Private endpoint']); assert.deepEqual(titles('about:key_vault'), ['Private endpoint']); assert.equal(titles('').length, pages.length);
	assert.deepEqual(sortPages(pages.filter(item => item.type === 'work'), 'priority', false).map(item => item.title).slice(0, 2), ['Cost check', 'Launch']); assert.deepEqual(sortPages(pages.filter(item => item.type === 'work'), 'due', true).map(item => item.title).slice(0, 2), ['Load test', 'Launch']);
});
test('timeline and calendar', () => {
	const line = timeline(pages, '2026-12-23'); assert.equal(new Date(line.from + 'T00:00:00Z').getUTCDay(), 1); assert.equal(line.days % 7, 0); assert.deepEqual(line.bars.map(bar => [bar.page.title, bar.from, bar.to, bar.point]), [['Launch', '2026-12-20', '2026-12-20', true], ['Load test', '2026-12-21', '2027-01-08', false]]);
	assert.equal(monthDays('2026-12')[0], '2026-11-30'); assert.equal(monthDays('2026-12').length, 42); assert.equal(addMonths('2026-12', 1), '2027-01'); assert.equal(addMonths('2027-01', -1), '2026-12');
});
test('the graph around one page', () => {
	const near = pageGraph(pages, { around: 'docs/2026-12-23.md' }); assert.deepEqual(near.nodes.map(node => node.title).sort(), ['2026-12-23', 'Restore the database']); assert.equal(near.edges.length, 1);
	const two = pageGraph(pages, { around: 'docs/2026-12-23.md', depth: 2 }); assert.equal(two.nodes.length, 3); assert.ok(pageGraph(pages, { resources: true, tags: true, missing: true }).nodes.some(node => node.kind === 'missing' && node.title === 'Not written'));
});
test('types: unknown ones work, status has the words of its type', () => {
	assert.equal(new Set(pageTypes.map(type => type.id)).size, pageTypes.length); assert.equal(typeOf('Runbooks').id, 'runbook'); assert.deepEqual([typeOf('checklist').label, typeOf('constructor').label], ['Checklist', 'Constructor']);
	assert.deepEqual(definitionOf('status', 'x', 'decision').choices?.[0], 'Proposed'); assert.equal(definitionOf('status', 'x', 'constructor').choices?.[0], 'Backlog'); assert.equal(definitionOf('reviewed on', '2026-12-01').kind, 'date'); assert.deepEqual(firstProperties(typeOf('work'), '2026-12-23'), { type: 'work', status: 'To do' });
});
test('messages from a page are checked', () => {
	assert.deepEqual(fromPage({ type: 'open', path: 'docs/a.md', extra: 1 }), { type: 'open', path: 'docs/a.md', beside: false }); assert.equal(fromPage({ type: 'open', path: '../secret.md' }), undefined); assert.equal(fromPage({ type: 'tick', path: 'a\\..\\b.md', line: 1, text: 'x', done: true }), undefined);
	assert.equal(fromPage({ type: 'property', key: 'a: b\nc', value: 'x' }), undefined); assert.equal(fromPage({ type: 'property', key: 'due', value: { a: 1 } }), undefined); assert.deepEqual(fromPage({ type: 'property', key: 'due' }), { type: 'property', key: 'due' }); assert.equal(fromPage({ type: 'edit', rev: 1, body: 'x'.repeat(300_001) }), undefined);
	assert.deepEqual(fromPage({ type: 'split', id: 'a', pageType: 'work', title: ' Restore ', body: 'Text' }), { type: 'split', id: 'a', pageType: 'work', title: 'Restore', body: 'Text' }); assert.equal(fromPage({ type: 'split', id: 'a', pageType: '../x', title: 'Restore', body: '' }), undefined);
	assert.equal(fromPage({ type: 'resource', address: 'command:evil' }), undefined); assert.equal(fromPage({ type: 'create', pageType: '../x' }), undefined); assert.equal(fromPage({ type: 'constructor' }), undefined); assert.equal(fromPage(null), undefined);
	assert.equal(pictureKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])), 'png'); assert.equal(pictureKind(new TextEncoder().encode('<svg onload=')), undefined);
});
