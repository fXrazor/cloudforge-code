/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What the session history says a step changed, and the actions that take steps out of it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, historyReducer, MAX_STEPS, type Action, type History } from './model.ts';
import { sampleArchitecture } from './fixture.ts';
import { changeSummary, stepChanges } from './sessionChanges.ts';
import { sessionStepRows, stepKind } from './stepLabels.ts';

const run = (history: History, ...actions: Action[]) => actions.reduce(historyReducer, history);
const note = (id: string, x = 10): Action => ({ type: 'addItem', item: { id, kind: 'note', text: `Note ${id}`, positions: { visual: { x, y: 10 }, technical: { x, y: 10 } }, width: 120, height: 80, members: [] } });

test('a moved element says how far, an edited one says what it was', () => {
	const start = run(createHistory(sampleArchitecture()), note('a'));
	const moved = run(start, { type: 'moveItem', id: 'a', mode: 'visual', position: { x: 130, y: 0 } });
	assert.deepEqual(stepChanges(start.present, moved.present), [{ id: 'a', kind: 'moved', title: 'Note a', what: 'Sticky note', details: [{ name: 'Moved', after: '120 right, 10 up' }] }]);
	const edited = run(moved, { type: 'updateItem', id: 'a', patch: { text: 'Ingress' } });
	assert.deepEqual(stepChanges(moved.present, edited.present)[0].details, [{ name: 'Text', before: 'Note a', after: 'Ingress' }]);
	assert.equal(changeSummary(stepChanges(start.present, edited.present)), '1 changed');
	assert.deepEqual(stepChanges(edited.present, edited.present), []);
});

test('a changed setting shows both values, and a secret never does', () => {
	const start = createHistory(sampleArchitecture());
	const resource = start.present.resources[0];
	const with_ = (settings: Record<string, string>) => ({ ...start.present, resources: start.present.resources.map(item => item.id === resource.id ? { ...item, settings: { ...item.settings, ...settings } } : item) });
	const before = with_({ size: 'Standard_B2s', admin_password: 'first-secret' });
	const after = with_({ size: 'Standard_D2s_v5', admin_password: 'second-secret' });
	const [change] = stepChanges(before, after);
	assert.equal(change.id, resource.id);
	assert.deepEqual(change.details[0], { name: 'Size', before: 'Standard_B2s', after: 'Standard_D2s_v5' });
	assert.equal(change.details.length, 2);
	assert.equal(/first-secret|second-secret/.test(JSON.stringify(stepChanges(before, after))), false);
	const variable = (value: string) => ({ ...start.present, variables: [{ id: 'v', name: 'db', type: 'string' as const, description: '', sensitive: true, value }] });
	assert.equal(/one|two/.test(JSON.stringify(stepChanges(variable('one'), variable('two')))), false);
});

test('a deleted resource is listed with the connectors it took along', () => {
	const start = createHistory(sampleArchitecture());
	const connected = start.present.connections[0];
	const id = start.present.resources.find(item => JSON.stringify(connected.source).includes(item.id))!.id;
	const after = run(start, { type: 'delete', id });
	const changes = stepChanges(start.present, after.present);
	assert.ok(changes.some(change => change.kind === 'removed' && change.id === id));
	assert.ok(changes.some(change => change.kind === 'removed' && change.what === 'Connector'));
});

test('taking back a step drops it and the ones after it', () => {
	const start = run(createHistory(sampleArchitecture()), note('a'), note('b'), note('c'));
	const dropped = run(start, { type: 'dropSteps', index: 2 });
	assert.deepEqual(sessionStepRows(dropped).map(row => row.label), ['Added sticky note', 'Start of session']);
	assert.equal(dropped.present.items.some(item => item.id === 'b'), false);
	assert.equal(dropped.present.items.some(item => item.id === 'a'), true);
	// An undone step leaves the canvas where it is.
	const back = run(start, { type: 'jumpTo', index: 1 });
	const trimmed = run(back, { type: 'dropSteps', index: 3 });
	assert.equal(trimmed.present, back.present);
	assert.deepEqual(sessionStepRows(trimmed).map(row => row.state), ['undone', 'current', 'done']);
	assert.equal(run(start, { type: 'dropSteps', index: 0 }), start);
	assert.equal(run(start, { type: 'dropSteps', index: 9 }), start);
});

test('clearing the steps keeps the canvas', () => {
	const start = run(createHistory(sampleArchitecture()), note('a'), note('b'));
	const cleared = run(start, { type: 'clearSteps' });
	assert.deepEqual(cleared.present.items.map(item => item.id), start.present.items.map(item => item.id));
	assert.deepEqual(sessionStepRows(cleared).map(row => row.label), ['Start of session']);
});

test('the list keeps the newest steps up to its limit', () => {
	const full = run(createHistory(sampleArchitecture()), ...Array.from({ length: MAX_STEPS + 5 }, (_, at) => note(`n${at}`, at)));
	assert.equal(full.past.length, MAX_STEPS);
	assert.equal(full.steps?.past.length, MAX_STEPS);
});

test('every step has an icon that fits its label', () => {
	assert.deepEqual(['Start of session', 'Added VNet', 'Deleted 3 items', 'Moved VNet', 'Resized VNet', 'Reversed a connector', 'Edited code of VNet', 'Changed variables', 'Went back to the snapshot A', 'Changed settings of VNet'].map(stepKind),
		['start', 'add', 'remove', 'move', 'size', 'line', 'code', 'variable', 'return', 'edit']);
});
