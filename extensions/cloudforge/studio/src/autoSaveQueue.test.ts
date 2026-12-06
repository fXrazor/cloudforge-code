/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import {
	beginAutoSave,
	canBeginAutoSave,
	createAutoSaveQueueState,
	enqueueAutoSave,
	isAutoSaveSuperseded,
	noteAutoSaveApplied,
	noteAutoSavePreviewReady,
	noteAutoSaveRevisionObserved,
	noteAutoSaveSuperseded,
	pauseAutoSave,
	suspendAutoSavePreview, type AutoSaveRequestBase,
} from './autoSaveQueue.ts';

interface Req extends AutoSaveRequestBase {
	readonly tag: string;
}

const req = (fileName: string, tag = fileName): Req => ({ fileName, tag });
const contents = (request: Req) => `contents:${request.tag}`;

test('a fresh queue is idle and empty', () => {
	const state = createAutoSaveQueueState<Req>();
	assert.equal(state.phase, 'idle');
	assert.deepEqual(state.pending, []);
	assert.equal(state.active, null);
	assert.equal(canBeginAutoSave(state), false);
});

test('Q02: a later edit to file A does not clobber a queued edit to file B', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	assert.deepEqual(state.pending.map(r => r.fileName), ['B.tf', 'A.tf']);
	// Begin the in-flight write for B; A stays queued.
	state = beginAutoSave(state, contents);
	assert.equal(state.active?.request.fileName, 'B.tf');
	assert.deepEqual(state.pending.map(r => r.fileName), ['A.tf']);
});

test('Q02: a newer edit to the same file replaces the queued request in place', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	state = enqueueAutoSave(state, req('A.tf', 'A2'));
	assert.deepEqual(state.pending.map(r => r.fileName), ['A.tf', 'B.tf']);
	assert.equal(state.pending[0].tag, 'A2');
});

test('Q02: a newer edit to the in-flight file is queued behind it and supersedes it', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = beginAutoSave(state, contents);
	state = enqueueAutoSave(state, req('A.tf', 'A2'));
	assert.equal(state.active?.request.tag, 'A1');
	assert.deepEqual(state.pending.map(r => r.tag), ['A2']);
	assert.equal(isAutoSaveSuperseded(state), true);
});

test('isAutoSaveSuperseded is false when only other files are queued', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = beginAutoSave(state, contents);
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	assert.equal(isAutoSaveSuperseded(state), false);
});

test('beginAutoSave builds contents from the head request only', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	state = beginAutoSave(state, contents);
	assert.equal(state.phase, 'preview');
	assert.equal(state.active?.contents, 'contents:A1');
});

test('beginAutoSave is a no-op unless idle with a queued request', () => {
	let state = createAutoSaveQueueState<Req>();
	assert.equal(beginAutoSave(state, contents), state);
	state = enqueueAutoSave(state, req('A.tf'));
	state = beginAutoSave(state, contents);
	// Already in preview: a second begin is a no-op.
	assert.equal(beginAutoSave(state, contents), state);
});

test('preview ready advances to apply; superseded preview returns to idle', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = beginAutoSave(state, contents);
	const applying = noteAutoSavePreviewReady(state);
	assert.equal(applying.phase, 'apply');
	const reset = noteAutoSaveSuperseded(applying);
	assert.equal(reset.phase, 'idle');
	assert.equal(reset.active, null);
});

test('Q03: an applied save waits for its acknowledged revision before draining', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	state = beginAutoSave(state, contents); // A in flight, B queued
	state = noteAutoSavePreviewReady(state);
	state = noteAutoSaveApplied(state, 'rev-A');
	assert.equal(state.phase, 'refresh');
	assert.equal(state.awaitingRevision, 'rev-A');
	assert.deepEqual(state.pending.map(r => r.fileName), ['B.tf']);
	// A wrong/early revision does not advance.
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-old'), state);
	// The acknowledged revision returns to idle, B still queued.
	const idle = noteAutoSaveRevisionObserved(state, 'rev-A');
	assert.equal(idle.phase, 'idle');
	assert.deepEqual(idle.pending.map(r => r.fileName), ['B.tf']);
	assert.equal(canBeginAutoSave(idle), true);
});

test('Q03: out-of-order apply responses still advance only from the awaited revision', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf'));
	state = beginAutoSave(state, contents);
	state = noteAutoSavePreviewReady(state);
	state = noteAutoSaveApplied(state, 'rev-2');
	// A stale revision arriving after the newer one is ignored.
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-1'), state);
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-2')?.phase, 'idle');
});

test('revision observed is a no-op outside the refresh phase', () => {
	let state = createAutoSaveQueueState<Req>();
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-x'), state);
});

test('pauseAutoSave drops the in-flight write and queued drafts', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf'));
	state = enqueueAutoSave(state, req('B.tf'));
	state = beginAutoSave(state, contents);
	const paused = pauseAutoSave(state);
	assert.equal(paused.phase, 'idle');
	assert.equal(paused.active, null);
	assert.deepEqual(paused.pending, []);
});
test('Restricted invalidates an outstanding preview even if Auto resumes before the reply', () => {
	const first = req('main.tf');
	const next = req('other.tf');
	const preview = beginAutoSave(enqueueAutoSave(createAutoSaveQueueState<Req>(), first), contents);
	const pending = suspendAutoSavePreview(enqueueAutoSave(preview, next));
	assert.equal(pending.active, null);
	assert.equal(canBeginAutoSave(pending), false);
	assert.deepEqual(pending.pending, [first, next]);
	const newer = req('main.tf', 'updated');
	const resumed = beginAutoSave(noteAutoSaveSuperseded(enqueueAutoSave(pending, newer)), contents);
	assert.equal(resumed.active?.contents, contents(newer));
	assert.deepEqual(resumed.pending, [next]);
	const applying = noteAutoSavePreviewReady(preview);
	assert.equal(suspendAutoSavePreview(applying), applying);
});
