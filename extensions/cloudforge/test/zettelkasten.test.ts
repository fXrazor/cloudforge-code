/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageLibrary, readFile, slimPage, type PageSummary } from '../src/documents/pageLibrary.ts';
import { PageNames, readProperties, relinkPage, withProperty } from '../src/documents/pageModel.ts';
import { fromPage, pageLook } from '../src/documents/pageProtocol.ts';
import { byNumber, nextNumber, noteBox, noteTree, type NoteNode } from '../src/documents/zettelkasten.ts';

const note = (path: string, properties: string, body = '') => readFile({ path: `docs/${path}.md`, text: `---\n${properties}\n---\n${body}`, created: 1, updated: 1 });
const library = (...files: ReturnType<typeof note>[]) => { const { pages, names } = pageLibrary(files, 'docs'); return { pages, find: (name: string, from: string) => pages.find(page => page.path === names.find({ kind: 'page', target: name, wiki: true }, from)) }; };
const shape = (nodes: readonly NoteNode[]): unknown[] => nodes.map(({ page, children }) => children.length ? [page.title, shape(children)] : page.title);

test('the next number goes on after the highest one, in letters and digits by turns', () => {
	const numbers = ['1', '1a', '1a1', '1b', '2', '10', '202612251200', 'odd', ''];
	assert.deepEqual([nextNumber(numbers), nextNumber(numbers, '1'), nextNumber(numbers, '1a'), nextNumber(numbers, '1a1'), nextNumber(numbers, '2'), nextNumber([])], ['11', '1c', '1a2', '1a1a', '2a', '1']);
	assert.equal(nextNumber(['1z'], '1'), '1aa'); assert.equal(nextNumber(['1az'], '1'), '1ba'); assert.equal(nextNumber(['3'], 'no number'), '4'); assert.equal(nextNumber(['11a'], '1'), '1a');
});
test('notes sort by number, and those without one come last', () => {
	const { pages } = library(...['10', '2', '1b', '1a1', '1aa', '1a', '1'].map(id => note(id, `type: permanent\nid: "${id}"`)), note('x', 'type: permanent'));
	assert.deepEqual([...pages].sort(byNumber).map(page => page.title), ['1', '1a', '1a1', '1b', '1aa', '2', '10', 'x']);
});
test('a note is below the one it continues, or else the one its number belongs to', () => {
	const { pages, find } = library(note('State', 'type: permanent\nid: 1'), note('Lock', 'type: permanent\nid: 1b\nfollows: "[[State]]"'), note('Small', 'type: permanent\nid: 1a'), note('Moved', 'type: permanent\nid: 7\nfollows: "[[Small]]"'), note('Gone', 'type: permanent\nid: 2a\nfollows: "[[Nothing]]"'), note('Quick', 'type: fleeting'));
	assert.deepEqual(shape(noteTree(pages, find).top), [['State', [['Small', ['Moved']], 'Lock']], 'Gone']); assert.equal(noteTree(pages.map(slimPage), find).byPath.get('docs/Lock.md')?.parent?.page.title, 'State');
});
test('notes that continue each other in a circle are all still there', () => {
	const { pages, find } = library(note('A', 'type: permanent\nid: 1\nfollows: "[[C]]"'), note('B', 'type: permanent\nid: 2\nfollows: "[[A]]"'), note('C', 'type: permanent\nid: 3\nfollows: "[[B]]"'), note('Self', 'type: permanent\nid: 4\nfollows: "[[Self]]"'));
	const count = (nodes: readonly NoteNode[]): number => nodes.reduce((sum, node) => sum + 1 + count(node.children), 0); assert.equal(count(noteTree(pages, find).top), 4);
});
test('the box knows what waits and what nobody links to', () => {
	const { pages } = library(note('Quick', 'type: fleeting'), note('Alone', 'type: permanent\nid: 1'), note('Linked', 'type: permanent\nid: 2'), note('Map', 'type: index', '- [[Linked]]')); const titles = (list: readonly PageSummary[]) => list.map(page => page.title); const box = noteBox(pages);
	assert.deepEqual([titles(box.inbox), titles(box.index), titles(box.literature), titles(box.loose)], [['Quick'], ['Map'], [], ['Alone']]);
});
test('a number that other tools read as 1 × 10² is written as text', () => { const text = withProperty('', 'id', '1e2'); assert.match(text, /id: "1e2"/); assert.deepEqual(readProperties(text), [{ key: 'id', value: '1e2' }]); assert.match(withProperty('', 'id', '1a1'), /id: 1a1\n/); });

const names = (...paths: string[]) => new PageNames(paths.map(path => ({ path, title: path.replace(/^.*\/|\.md$/g, '') })));
test('links follow a folder that moves', () => {
	const before = names('docs/net/Hub.md', 'docs/net/Spoke.md', 'docs/Plan.md'); const after = names('docs/old/net/Hub.md', 'docs/old/net/Spoke.md', 'docs/Plan.md'); const move = { before: 'docs/net', after: 'docs/old/net' };
	assert.equal(relinkPage('[a](net/Hub.md#top) [[Hub]] [[net/Hub|the hub]] ![p](net/p.png) [f](net/)', 'docs/Plan.md', move, before, after), '[a](old/net/Hub.md#top) [[Hub]] [[docs/old/net/Hub|the hub]] ![p](old/net/p.png) [f](old/net/)');
	assert.equal(relinkPage('[s](Spoke.md) ![p](p.png) [plan](../Plan.md) [root](/docs/net/Spoke.md) [[Plan]]', 'docs/net/Hub.md', move, before, after), '[s](Spoke.md) ![p](p.png) [plan](../../Plan.md) [root](/docs/old/net/Spoke.md) [[Plan]]');
	assert.equal(relinkPage('[n](network/Hub.md)', 'docs/Plan.md', move, before, after), '[n](network/Hub.md)');
});
test('a link by name keeps its page when another page of that name is now nearer', () => {
	const before = names('docs/a/README.md', 'docs/b/README.md', 'docs/a/Page.md'); const after = names('docs/a/README.md', 'docs/b/README.md', 'docs/b/Page.md');
	assert.equal(relinkPage('---\nabout page: "[[README]]"\n---\n[[README#Use|read]]', 'docs/a/Page.md', { before: 'docs/a/Page.md', after: 'docs/b/Page.md' }, before, after), '---\nabout page: "[[docs/a/README]]"\n---\n[[docs/a/README#Use|read]]');
});
test('messages about notes and the look of a page are checked', () => {
	assert.deepEqual(fromPage({ type: 'look', look: { contents: false, empty: 'x', more: 1 } }), { type: 'look', look: { contents: false, empty: false } }); assert.deepEqual(pageLook(undefined), { contents: true, empty: false });
	assert.deepEqual(fromPage({ type: 'keep', path: 'docs/a.md' }), { type: 'keep', path: 'docs/a.md' }); assert.equal(fromPage({ type: 'continue', path: '../a.md' }), undefined); assert.deepEqual(fromPage({ type: 'move', path: 'x' }), { type: 'move' });
});
