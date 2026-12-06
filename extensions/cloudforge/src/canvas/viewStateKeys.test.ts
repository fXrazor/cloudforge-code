/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { findViewState, storeViewState } from './viewStateKeys.ts';

const before = { workspaceId: 'ws-1', architectureId: 'workspace-old-architecture-1', architectureName: 'workload' };
const after = { workspaceId: 'ws-2', architectureId: 'workspace-new-architecture-1', architectureName: 'workload' };

test('a layout saved under the old id is found after the id changes', () => {
	const stored = storeViewState({}, before, { nodePositions: { visual: { a: { x: 1, y: 2 } } } });
	assert.deepEqual(findViewState(stored, after), { nodePositions: { visual: { a: { x: 1, y: 2 } } } });
});

test('the id wins when a layout is stored under it', () => {
	let stored = storeViewState({}, before, 'old');
	stored = storeViewState(stored, after, 'new');
	assert.equal(findViewState(stored, after), 'new');
	assert.equal(findViewState(stored, before), 'old');
});

test('a different architecture name does not pick up another layout', () => {
	const stored = storeViewState({}, before, 'layout');
	assert.equal(findViewState(stored, { ...after, architectureName: 'other' }), undefined);
});

test('an empty name is not used as a key', () => {
	const stored = storeViewState({}, { ...before, architectureName: '  ' }, 'layout');
	assert.deepEqual(Object.keys(stored), ['workspace-old-architecture-1']);
});
