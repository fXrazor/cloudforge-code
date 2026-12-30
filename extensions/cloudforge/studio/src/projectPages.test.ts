/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { docCard, documentSections } from './elementDocs.ts';
import { createHistory, historyReducer, type Action, type Architecture } from './model.ts';
import { linkedFiles, ProjectPages } from './projectPages.ts';
import { restoreBoard, serializeBoard } from './boardState.ts';
import { blankArchitecture } from './fixture.ts';

const file = 'docs/notes/Plan.md'; const card = (id: string, body = 'old', path: string | undefined = file) => docCard('note', id, { x: 0, y: 0 }, 'Plan', body, path);
const design = (...items: Architecture['items']): Architecture => ({ ...blankArchitecture(), items }); const plain = (_source: string, edited: string) => edited;
const page = (body: string, title = 'Plan') => ({ path: file, state: 'here' as const, title, kind: 'note', body, architectures: ['Shop'] });
const run = (start: Architecture) => { let history = createHistory(start); return { now: () => history.present, steps: () => history.past.length, do: (action: Action) => { history = historyReducer(history, action); return history.present; } }; };

test('The file wins when a canvas opens, and what is written here goes to the file', () => {
	const pages = new ProjectPages(); const board = run(design(card('a')));
	assert.equal(pages.differs(board.now()), false); board.do({ type: 'pageText', pages: pages.hear([page('new [[Hub]]')]) }); assert.equal(board.now().items[0].doc?.body, 'new [Hub](#wiki/Hub)'); assert.equal(board.steps(), 0); assert.equal(pages.differs(board.now()), false);
	board.do({ type: 'canvas', command: { kind: 'doc', id: 'a', doc: { kind: 'note', body: 'mine' } } }); assert.equal(board.steps(), 0, 'text of a page is no step of the canvas'); assert.equal(board.now().items[0].doc?.file, file); assert.ok(pages.differs(board.now()));
	const { send } = pages.written(board.now(), plain); assert.deepEqual(send, [{ type: 'canvasPageWrite', path: file, base: 'new [[Hub]]', body: 'mine' }]); assert.equal(pages.differs(board.now()), false);
	board.do({ type: 'canvas', command: { kind: 'doc', id: 'a', title: 'Plan B' } }); assert.ok(pages.differs(board.now())); assert.deepEqual(pages.written(board.now(), plain).send, [{ type: 'canvasPageRename', path: file, title: 'Plan B' }]);
});

test('An old copy of a page on a pasted card never overwrites the file', () => {
	const pages = new ProjectPages(); const board = run(design(card('a'))); board.do({ type: 'pageText', pages: pages.hear([page('new')]) }); assert.equal(pages.differs(board.now()), false);
	board.do({ type: 'canvas', command: { kind: 'addItems', items: [card('b', 'very old')] } }); assert.ok(pages.differs(board.now())); const { send, show } = pages.written(board.now(), plain); assert.deepEqual(send, []); board.do({ type: 'pageText', pages: show }); assert.deepEqual(board.now().items.map(item => item.doc?.body), ['new', 'new']);
	// Taken off the canvas and put back with other text: what CloudForge knew before does not count.
	pages.differs(design()); assert.equal(pages.differs(design(card('a', 'stale'))), false);
});

test('An undo brings back cards, not the old text of their page', () => {
	const pages = new ProjectPages(); const board = run(design(card('a'))); board.do({ type: 'pageText', pages: pages.hear([page('one')]) }); board.do({ type: 'canvas', command: { kind: 'addItems', items: [card('n', 'x', '')] } });
	board.do({ type: 'pageText', pages: pages.hear([page('two', 'Plan 2')]) }); board.do({ type: 'undo' }); assert.equal(board.now().items.length, 1); assert.equal(board.now().items[0].doc?.body, 'two'); assert.equal(board.now().items[0].text, 'Plan 2'); assert.equal(pages.differs(board.now()), false);
});

test('A page that moved, is gone or is too long', () => {
	const pages = new ProjectPages(); const board = run(design(card('a'))); board.do({ type: 'pageText', pages: pages.hear([{ ...page('text'), now: 'docs/Plan.md' }]) }); assert.deepEqual(linkedFiles(board.now()), ['docs/Plan.md']);
	assert.deepEqual(pages.hear([{ path: 'docs/Plan.md', state: 'gone' }]), []); assert.equal(pages.states().get('docs/Plan.md'), 'gone'); assert.equal(board.now().items[0].doc?.body, 'text'); assert.equal(pages.differs(design(card('a', 'other', 'docs/Plan.md'))), false);
	const [long] = pages.hear([{ ...page('word\n\n'.repeat(5000)), path: 'docs/Plan.md' }]); assert.ok(long.body.length <= 20_000 && long.body.endsWith('…')); assert.equal(pages.states().get('docs/Plan.md'), 'long');
});

test('A quick note becomes a project page and back, in steps that can be undone', () => {
	const board = run(design(card('a', 'text', ''))); board.do({ type: 'canvas', command: { kind: 'doc', id: 'a', doc: { kind: 'note', body: 'text', file } } }); assert.equal(board.steps(), 1); assert.deepEqual(linkedFiles(board.now()), [file]);
	board.do({ type: 'canvas', command: { kind: 'doc', id: 'a', doc: { kind: 'note', body: 'text' }, unlink: true } }); assert.equal(board.steps(), 2); assert.deepEqual(linkedFiles(board.now()), []); board.do({ type: 'undo' }); assert.deepEqual(linkedFiles(board.now()), [file]);
	const again = restoreBoard(JSON.parse(JSON.stringify(serializeBoard(board.now()))), id => id, new Set())!; assert.equal(again.items[0].doc?.file, file); assert.equal(documentSections(board.now())[0].doc?.file, file);
	const copied = applyCanvasCommand(board.now(), { kind: 'doc', id: 'a', doc: { kind: 'note', body: 'by the AI' } }); assert.equal(copied.items[0].doc?.file, file);
});
