/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Photoshop-style session step list: labels, rows and jumping back and forward.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, historyReducer, type History } from './model.ts';
import { blankArchitecture } from './fixture.ts';
import { sessionStepRows } from './stepLabels.ts';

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
