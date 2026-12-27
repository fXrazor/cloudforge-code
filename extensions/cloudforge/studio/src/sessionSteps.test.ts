/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Photoshop-style session step list: labels, rows and jumping back and forward.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, historyReducer, type History } from './model.ts';
import { blankArchitecture, sampleArchitecture } from './fixture.ts';
import { architectureAt, MAX_SESSION_PINS, pinStep, sessionStepRows } from './stepLabels.ts';

function withNotes(): History {
	let h = createHistory(blankArchitecture());
	h = historyReducer(h, { type: 'addItem', item: { id: 'n1', kind: 'note', text: 'Ingress plan', positions: { visual: { x: 10, y: 10 }, technical: { x: 10, y: 10 } }, width: 120, height: 80, members: [] } });
	h = historyReducer(h, { type: 'moveItem', id: 'n1', mode: 'visual', position: { x: 60, y: 40 } });
	h = historyReducer(h, { type: 'updateItem', id: 'n1', patch: { text: 'Ingress and WAF' } });
	return h;
}

test('each edit gets a plain label, newest first, ending with the start of the session', () => {
	const rows = sessionStepRows(withNotes());
	assert.deepEqual(rows.map(row => row.label), ['Edited text of sticky note “Ingress plan”', 'Moved sticky note “Ingress plan”', 'Added sticky note', 'Start of session']);
	assert.deepEqual(rows.map(row => row.state), ['current', 'done', 'done', 'done']);
	assert.deepEqual(rows.map(row => row.index), [3, 2, 1, 0]);
	assert.ok(rows[0].at > 0);
});

test('undo and redo carry the step names with them', () => {
	let h = historyReducer(withNotes(), { type: 'undo' });
	let rows = sessionStepRows(h);
	assert.deepEqual(rows.map(row => [row.label.split(' ')[0], row.state]), [['Edited', 'undone'], ['Moved', 'current'], ['Added', 'done'], ['Start', 'done']]);
	h = historyReducer(h, { type: 'redo' });
	rows = sessionStepRows(h);
	assert.equal(rows[0].label.startsWith('Edited'), true);
	assert.equal(rows[0].state, 'current');
});

test('jumping to a step restores that canvas, and jumping forward redoes', () => {
	const start = withNotes();
	const back = historyReducer(start, { type: 'jumpTo', index: 1 });
	assert.equal(back.past.length, 1);
	assert.equal(back.future.length, 2);
	assert.equal(back.present.items.find(item => item.id === 'n1')?.positions.visual.x, 10);
	assert.deepEqual(sessionStepRows(back).map(row => row.state), ['undone', 'undone', 'current', 'done']);
	const home = historyReducer(back, { type: 'jumpTo', index: 0 });
	assert.equal(home.present.items.length, 0);
	const forward = historyReducer(home, { type: 'jumpTo', index: 3 });
	assert.equal(forward.present, start.present);
	assert.equal(historyReducer(start, { type: 'jumpTo', index: 99 }).past.length, 3);
});

test('a new edit after jumping back drops the undone steps, as Undo does', () => {
	let h = historyReducer(withNotes(), { type: 'jumpTo', index: 1 });
	h = historyReducer(h, { type: 'deleteItem', id: 'n1' });
	assert.deepEqual(sessionStepRows(h).map(row => row.label), ['Deleted sticky note “Ingress plan”', 'Added sticky note', 'Start of session']);
});

test('a history without step names still lists every step', () => {
	const h = withNotes();
	const rows = sessionStepRows({ past: h.past, future: h.future });
	assert.equal(rows.length, 4);
	assert.equal(rows[0].label, 'Edited the canvas');
});

test('a pin keeps a point: going back to it is one new step that Undo reverses', () => {
	let h = withNotes();
	const pins = pinStep([], h, 1, 1000);
	assert.equal(pins.length, 1);
	assert.equal(pins[0].label, 'Snapshot 1');
	assert.equal(pins[0].after, 'Added sticky note');
	assert.equal(pinStep(pins, h, 1, 2000), pins, 'the same point is pinned once');
	h = historyReducer(h, { type: 'deleteItem', id: 'n1' });
	h = historyReducer(h, { type: 'applyContent', architecture: pins[0].architecture, label: `Went back to ${pins[0].label}` });
	assert.equal(h.present.items.find(item => item.id === 'n1')?.positions.visual.x, 10);
	assert.equal(sessionStepRows(h)[0].label, 'Went back to Snapshot 1');
	h = historyReducer(h, { type: 'undo' });
	assert.equal(h.present.items.length, 0);
});

test('pins are capped and every step index maps to its canvas', () => {
	const h = withNotes();
	assert.equal(architectureAt(h, 0), h.past[0]);
	assert.equal(architectureAt(h, 3), h.present);
	assert.equal(architectureAt(h, 4), undefined);
	let pins = pinStep([], h, 0, 1);
	for (let i = 0; i < 30; i++) {
		pins = [{ ...pins[0], id: 'p' + i, architecture: { ...h.present } }, ...pins];
	}
	assert.ok(pinStep(pins, h, 2, 5).length <= MAX_SESSION_PINS);
});

test('live code typing on one resource is one step; a pause or another resource starts a new one', t => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	let s = createHistory(sampleArchitecture());
	const first = s.present.resources[0];
	const edit = (name: string) => ({ type: 'applyResourceCode' as const, resources: [{ ...first, name }] });
	s = historyReducer(s, edit('a'));
	t.mock.timers.tick(1000);
	s = historyReducer(s, edit('ab'));
	t.mock.timers.tick(1000);
	s = historyReducer(s, edit('abc'));
	assert.equal(s.past.length, 1, 'three quick edits are one undo step');
	assert.equal(sessionStepRows(s)[0].label.startsWith('Edited code of'), true);
	assert.equal(historyReducer(s, { type: 'undo' }).present.resources[0].name, first.name, 'undo goes back to before the typing');
	t.mock.timers.tick(5000);
	s = historyReducer(s, edit('abcd'));
	assert.equal(s.past.length, 2, 'after a pause it is a new step');
});
