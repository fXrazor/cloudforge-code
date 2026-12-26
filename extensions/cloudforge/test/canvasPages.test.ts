/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { architecturesOf, architectureState, architectureValue, canvasFile, canvasFiles, canvasNotes, documentMap, fileOn, notePath, placeOf, readNotePath, requiredNotes, withArchitecture, withKeptNotes, withRenamedArchitecture } from '../src/documents/canvasPages.ts';
import { newPageText, readPageText } from '../src/documents/pageModel.ts';
import { fromCanvasPages } from '../src/documents/pageProtocol.ts';
import { PassageFinder, passagesText } from '../src/documents/passages.ts';
import { sanitizeResourceAppearance } from '../src/canvas/protocol.ts';

const layout = {
	addresses: { n1: 'aws_s3_bucket.logs', n2: 'aws_vpc.main' },
	appearance: { n1: { doc: { kind: 'runbook', body: 'Empty the bucket first.' } }, n2: { doc: { kind: 'note', body: 'Shared', file: 'docs/notes/Network.md' } } },
	board: { items: [{ id: 'c1', kind: 'shape', card: true, text: 'Why S3', doc: { kind: 'adr', body: 'It is cheap.' } }, { id: 'c2', kind: 'shape', card: true, text: 'Restore', doc: { kind: 'runbook', body: 'Steps', file: 'docs/runbooks/Restore.md' } }, { id: 's1', kind: 'note', text: 'Ask Sam\nabout cost' }, { id: 'x', kind: 'shape', text: 'Box' }], connections: [] }
};
const names = { here: ['Shop', 'Hub'], open: 'Shop', deleted: ['Old'] };

test('Quick notes and project pages of a saved canvas are told apart', () => {
	const notes = canvasNotes(layout, 'Shop');
	assert.deepEqual(notes.map(note => [note.ref, note.title, note.pageType, note.sticky]), [['aws_s3_bucket.logs', 'aws_s3_bucket.logs', 'runbook', false], ['c1', 'Why S3', 'decision', false], ['s1', 'Ask Sam', 'note', true]]);
	assert.deepEqual(canvasFiles(layout), ['docs/notes/Network.md', 'docs/runbooks/Restore.md']); assert.equal(fileOn(layout, 'aws_vpc.main'), 'docs/notes/Network.md'); assert.equal(fileOn(layout, 'c1'), undefined);
	const kept = withKeptNotes(layout, new Map([['c1', 'docs/decisions/Why S3.md'], ['aws_s3_bucket.logs', 'docs/runbooks/Logs.md']]));
	assert.deepEqual(canvasNotes(kept, 'Shop').map(note => note.ref), ['s1']); assert.equal(canvasFiles(kept).length, 4); assert.equal(canvasFiles(layout).length, 2);
	assert.deepEqual(canvasNotes(undefined, 'Shop'), []); assert.deepEqual(canvasNotes({ board: { items: [null, 3] }, appearance: 4 }, 'Shop'), []);
});

test('A page names its architectures, and keeps up with a new name', () => {
	const start = newPageText('Restore', { type: 'runbook', architecture: 'Shop' }, 'Text'); const both = withArchitecture(start, readPageText(start), 'Hub');
	assert.deepEqual(architecturesOf(readPageText(both)), ['Shop', 'Hub']); assert.equal(withArchitecture(both, readPageText(both), 'shop'), both);
	const renamed = withRenamedArchitecture(both, readPageText(both), 'Shop', 'Store'); assert.deepEqual(architecturesOf(readPageText(renamed)), ['Store', 'Hub']); assert.match(renamed, /Text\n$/);
	const comma = newPageText('A', { architecture: architectureValue('Shop, EU') }, ''); assert.deepEqual(architecturesOf(readPageText(comma)), ['Shop, EU']);
	assert.deepEqual(['shop', 'Hub', 'Old', 'Else'].map(name => architectureState(name, names)), ['open', 'here', 'deleted', 'gone']);
});

test('Only paths inside the project are taken from a canvas', () => {
	assert.ok(canvasFile('docs/notes/A page.md')); for (const bad of ['../a.md', '/a.md', 'docs//a.md', 'C:/a.md', 'docs/a.txt', 'docs\\a.md', 3]) { assert.equal(canvasFile(bad), false, String(bad)); }
	assert.equal(fromCanvasPages({ type: 'canvasPageWrite', path: '../x.md', base: '', body: '' }), undefined); assert.deepEqual(fromCanvasPages({ type: 'canvasPageOpen', name: 'Hub' }), { type: 'canvasPageOpen', name: 'Hub' });
	const look = sanitizeResourceAppearance({ n1: { doc: { kind: 'note', body: 'x', file: 'docs/a.md' } }, n2: { doc: { kind: 'note', body: 'x', file: '../../a.md' } } }); assert.equal(look?.n1.doc?.file, 'docs/a.md'); assert.deepEqual(look?.n2.doc, { kind: 'note', body: 'x' });
});

test('The AI is told where every page and note belongs', () => {
	const pages = [{ path: 'docs/a.md', title: 'Restore', type: 'runbook', architectures: ['Shop', 'Hub'] }, { path: 'docs/b.md', title: 'Old way', type: 'note', architectures: ['Old'] }, { path: 'docs/c.md', title: 'Rules', type: 'policy', architectures: [] }, { path: 'README.md', title: 'README', type: '', architectures: [] }];
	const map = documentMap(pages, canvasNotes(layout, 'Shop'), names); const lines = map.split('\n');
	assert.match(lines[0], /^- "Shop" \(open now\): pages "Restore" docs\/a\.md\. notes on its canvas .*"Why S3" \[c1\]\. 1 sticky notes$/); assert.match(map, /"Hub": pages "Restore"/); assert.match(map, /"Old" \(deleted\): pages "Old way"/); assert.match(map, /1 page without an architecture/); assert.doesNotMatch(map, /README/);
	assert.equal(documentMap([], [], names), ''); assert.equal(placeOf(['Old'], names), 'architecture "Old" (deleted)'); assert.equal(placeOf([], names), 'whole project');
	const [note] = requiredNotes(canvasNotes(layout, 'Shop'), ['c1'], 'Shop'); assert.deepEqual(readNotePath(note.path), { architecture: 'Shop', ref: 'c1' }); assert.deepEqual(readNotePath(notePath({ architecture: 'A/b %', ref: 'x' })), { architecture: 'A/b %', ref: 'x' }); assert.equal(readNotePath('docs/a.md'), undefined);
	assert.match(passagesText([note], 5000, passage => placeOf(passage.architectures ?? [], names))!, /^\[canvas note "Why S3" · architecture "Shop" \(open now\)\]\nIt is cheap\./);
});

test('Of two pages that say the same, the one of the open architecture comes first', () => {
	const text = 'Rotate the database password every month.'; const pages = [{ path: 'docs/a.md', title: 'Password', text, architectures: ['Hub'] }, { path: 'docs/b.md', title: 'Password', text, architectures: ['Shop'] }]; const finder = new PassageFinder();
	assert.equal(finder.find(pages, 'How often do we rotate the database password?', { open: 'Shop' })[0].path, 'docs/b.md'); assert.equal(finder.find(pages, 'How often do we rotate the database password?', { open: 'Hub' })[0].path, 'docs/a.md');
});
