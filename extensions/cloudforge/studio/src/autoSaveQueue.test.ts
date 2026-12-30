/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import {
	autoSaveFeedback, needsSaveAttention,
	beginAutoSave,
	canBeginAutoSave,
	createAutoSaveQueueState,
	enqueueAutoSave,
	isAutoSaveSuperseded,
	noteAutoSaveApplied,
	noteAutoSavePreviewReady,
	noteAutoSaveRevisionObserved,
	noteAutoSaveScopeChanged,
	noteAutoSaveSuperseded,
	noteAutoSaveFailed,
	noteAutoSaveReconnected,
	errorsFromEdit,
	findingKey,
	shouldBlockAutoSaveApply,
	suspendAutoSavePreview,
	type AutoSaveRequestBase,
} from './autoSaveQueue.ts';

test('live save feedback identifies each file and explains a native editor block', () => {
	let queue = enqueueAutoSave(createAutoSaveQueueState(), { fileName: 'network.tf' });
	queue = enqueueAutoSave(queue, { fileName: 'app.tf' });
	queue = beginAutoSave(queue, () => '', request => request.fileName === 'app.tf');
	const conditions = { hasConflicts: false, dirtyFiles: ['NETWORK.tf'], invalidFiles: [], reviewing: false };
	assert.deepEqual(autoSaveFeedback(queue, undefined, conditions).map(row => [row.fileName, row.state, row.reason]), [
		['network.tf', 'waiting', 'dirty-buffer'],
		['app.tf', 'saving', undefined],
	]);
	queue = noteAutoSaveApplied(queue, 'new');
	const after = autoSaveFeedback(queue, { fileName: 'app.tf', state: 'saved' }, conditions);
	assert.deepEqual(after.map(row => [row.fileName, row.state]), [['app.tf', 'saved'], ['network.tf', 'waiting']]);
});

interface Req extends AutoSaveRequestBase {
	readonly tag: string;
}

const req = (fileName: string, tag = fileName, scopeKey = 'ws-1|arch-1'): Req => ({ fileName, tag, scopeKey });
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
	// A wrong/early revision matching the pre-apply revision does not advance.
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
	state = noteAutoSaveApplied(state, 'rev-2', 'rev-1');
	// The pre-apply stale revision arriving again is ignored.
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-1'), state);
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-2')?.phase, 'idle');
});

test('revision observed is a no-op outside the refresh phase', () => {
	let state = createAutoSaveQueueState<Req>();
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-x'), state);
});

test('a failed save keeps the other files queued, and queues its own file again only for a retry', () => {
	let state = enqueueAutoSave(createAutoSaveQueueState<AutoSaveRequestBase>(), { fileName: 'a.tf' });
	state = enqueueAutoSave(state, { fileName: 'b.tf' });
	state = beginAutoSave(state, () => 'a');
	const names = (queue: typeof state) => [queue.phase, queue.active, ...queue.pending.map(request => request.fileName)];
	assert.deepEqual(names(noteAutoSaveFailed(state)), ['idle', null, 'b.tf']);
	assert.deepEqual(names(noteAutoSaveFailed(state, true)), ['idle', null, 'a.tf', 'b.tf']);
	assert.deepEqual(names(noteAutoSaveFailed(enqueueAutoSave(state, { fileName: 'a.tf' }), true)), ['idle', null, 'b.tf', 'a.tf'], 'a newer edit of the file takes its place');
});

test('a reconnect to the same architecture keeps its edits queued under the new ids', () => {
	let state = enqueueAutoSave(createAutoSaveQueueState<AutoSaveRequestBase>(), { fileName: 'a.tf', scopeKey: 'old|a' });
	state = beginAutoSave(enqueueAutoSave(state, { fileName: 'b.tf', scopeKey: 'old|a' }), () => 'a');
	const moved = noteAutoSaveReconnected(state, 'old|a', 'new|a');
	assert.equal(moved.phase, 'idle');
	assert.deepEqual(moved.pending, [{ fileName: 'a.tf', scopeKey: 'new|a' }, { fileName: 'b.tf', scopeKey: 'new|a' }]);
	assert.equal(noteAutoSaveReconnected(state, 'new|a', 'new|a'), state);
});

test('only an error that the edit brought in holds a save', () => {
	const old = { resourceId: 'vm2', path: 'admin_password', message: 'Required value' };
	const own = { resourceId: 'vm1', path: 'disk_size_gb', message: 'Enter a finite number' };
	assert.deepEqual(errorsFromEdit([old, own], new Set([findingKey(old)])), [own]);
	assert.deepEqual(errorsFromEdit([old], new Set([findingKey(old)])), []);
	const renamed = { ...old, message: 'The same error with the new name in it.' };
	assert.deepEqual(errorsFromEdit([renamed], new Set([findingKey(old)])), [], 'a rename does not make an old error new');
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

test('TF-01: switching workspace or architecture clears queued and in-flight auto saves for the prior scope', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('main.tf', 'A1', 'ws-A|arch-1'));
	state = enqueueAutoSave(state, req('network.tf', 'A2', 'ws-A|arch-1'));
	state = beginAutoSave(state, contents);
	// Same scope keeps active and pending intact.
	assert.equal(noteAutoSaveScopeChanged(state, 'ws-A|arch-1'), state);
	// Switching to project B or another architecture clears A's preview and queued files so B receives zero A writes.
	const switched = noteAutoSaveScopeChanged(state, 'ws-B|arch-1');
	assert.equal(switched.phase, 'idle');
	assert.equal(switched.active, null);
	assert.deepEqual(switched.pending, []);
});

test('TF-04: recovers from refresh when the host skips past the awaited revision while still ignoring the pre-apply revision', () => {
	let state = createAutoSaveQueueState<Req>();
	state = enqueueAutoSave(state, req('A.tf', 'A1'));
	state = enqueueAutoSave(state, req('B.tf', 'B1'));
	state = beginAutoSave(state, contents);
	state = noteAutoSavePreviewReady(state);
	// Apply occurred against pre-apply revision rev-A and returned rev-B.
	state = noteAutoSaveApplied(state, 'rev-B', 'rev-A');
	// Pre-apply revision rev-A does not unblock the queue.
	assert.equal(noteAutoSaveRevisionObserved(state, 'rev-A'), state);
	// Watcher skipped rev-B and delivered external revision rev-C: queue recovers to idle while retaining queued B.tf.
	const recovered = noteAutoSaveRevisionObserved(state, 'rev-C');
	assert.equal(recovered.phase, 'idle');
	assert.equal(recovered.awaitingRevision, undefined);
	assert.deepEqual(recovered.pending.map(r => r.fileName), ['B.tf']);
});

test('TF-05: blocks automatic apply when source conflicts exist or the target file buffer is dirty or invalid', () => {
	assert.equal(shouldBlockAutoSaveApply({ fileName: 'main.tf', hasConflicts: true, dirtyFiles: [], invalidFiles: [] }), 'conflicts');
	assert.equal(shouldBlockAutoSaveApply({ fileName: 'main.tf', hasConflicts: false, dirtyFiles: ['main.tf'], invalidFiles: [] }), 'dirty-buffer');
	assert.equal(shouldBlockAutoSaveApply({ fileName: 'main.tf', hasConflicts: false, dirtyFiles: ['MAIN.TF'], invalidFiles: [] }), 'dirty-buffer');
	assert.equal(shouldBlockAutoSaveApply({ fileName: 'main.tf', hasConflicts: false, dirtyFiles: [], invalidFiles: ['main.tf'] }), 'invalid-buffer');
	// An unrelated dirty file does not block saving main.tf.
	assert.equal(shouldBlockAutoSaveApply({ fileName: 'main.tf', hasConflicts: false, dirtyFiles: ['other.tf'], invalidFiles: [] }), null);
});
test('a blocked Terraform file does not starve another queued file', () => {
	const first = req('app.tf');
	const second = req('network.tf');
	const queue = enqueueAutoSave(enqueueAutoSave(createAutoSaveQueueState<Req>(), first), second);
	const next = beginAutoSave(queue, contents, request => request.fileName !== first.fileName);
	assert.equal(next.active?.request, second);
	assert.deepEqual(next.pending, [first]);
	assert.equal(beginAutoSave(queue, contents, () => false), queue);
});

test('routine saves stay out of the canvas while blocked and review actions remain available', () => {
	const fileName = 'main.tf';
	for (const state of ['waiting', 'saving', 'saved'] as const) {
		assert.equal(needsSaveAttention({ fileName, state }), false);
	}
	for (const reason of ['invalid-buffer', 'dirty-buffer', 'conflicts'] as const) {
		assert.equal(needsSaveAttention({ fileName, state: 'waiting', reason }), true);
	}
	assert.equal(needsSaveAttention({ fileName, state: 'saved', review: true }), true);
	assert.equal(needsSaveAttention({ fileName, state: 'error' }), true);
});
