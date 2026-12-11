/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldReloadStale, staleRefreshOutcome, staleReloadKey, staleUserMessage, type StaleRefreshIdentity } from '../src/canvas/staleRefresh.ts';

const before: StaleRefreshIdentity = {
	workspaceId: 'ws',
	architectureId: 'arch-1',
	architectureName: 'NEXT2',
	sourceRevision: 'rev-old',
};

test('a new revision on the same architecture means the canvas reloaded', () => {
	assert.equal(staleRefreshOutcome(before, { ...before, sourceRevision: 'rev-new' }), 'refreshed');
	assert.equal(staleRefreshOutcome(before, { ...before, architectureId: 'arch-2', sourceRevision: 'rev-new' }), 'refreshed');
});

test('the same revision means the reload did not see the disk change', () => {
	assert.equal(staleRefreshOutcome(before, before), 'unchanged');
	assert.equal(staleRefreshOutcome(before, { ...before, architectureId: 'arch-2' }), 'unchanged');
});

test('a file change has one message, whatever action was in progress', () => {
	assert.equal(staleUserMessage(true), 'The files changed on disk. The canvas was updated and your unsaved edits were kept. Try that again.');
	assert.equal(staleUserMessage(false), 'The files changed on disk. The canvas could not update. Try again.');
});

test('a stale summary reloads once for that revision', () => {
	assert.equal(shouldReloadStale(undefined, 'ws', 'arch-1', 'rev-old'), true);
	const key = staleReloadKey('ws', 'arch-1', 'rev-old');
	assert.equal(shouldReloadStale(key, 'ws', 'arch-1', 'rev-old'), false);
	assert.equal(shouldReloadStale(key, 'ws', 'arch-1', 'rev-new'), true);
	assert.equal(shouldReloadStale(key, 'ws', 'arch-2', 'rev-old'), true);
});

test('a different workspace or architecture means the canvas moved on', () => {
	assert.equal(staleRefreshOutcome(before, undefined), 'left');
	assert.equal(staleRefreshOutcome(before, { ...before, workspaceId: 'other', sourceRevision: 'rev-new' }), 'left');
	assert.equal(staleRefreshOutcome(before, { ...before, architectureId: 'arch-2', architectureName: 'Other', sourceRevision: 'rev-new' }), 'left');
});
