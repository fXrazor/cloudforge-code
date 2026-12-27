/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileBelongsToArchitecture, historyFileName, historyItemsForFile, revertTargetFromTimelineItem, workingCopyFiles, workingCopyStatus } from '../src/history/timeline.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { buildHistorySteps, planJump, planUndoOne, renameHistoryOperations, snapshotsSince, type HistoryOperation } from '../src/history/steps.ts';
import type { RecoverySnapshot } from '../src/project/architectureWorkflows.ts';

const main = (id: string, fileName: string): RecoverySnapshot => ({
	snapshotId: id,
	createdAt: 1_700_000_000_000,
	fileName,
	bytes: 10,
	sha256: 'ab'.repeat(32),
});

test('a file belongs to an architecture only inside that architectures folder', () => {
	assert.equal(fileBelongsToArchitecture('E:/Projects/NEXT2/architectures/NEXT2-PROJECT/main.tf', 'NEXT2-PROJECT'), true);
	assert.equal(fileBelongsToArchitecture('E:\\Projects\\NEXT2\\architectures\\other\\main.tf', 'NEXT2-PROJECT'), false);
	assert.equal(fileBelongsToArchitecture('E:/Projects/NEXT2/main.tf', 'NEXT2-PROJECT'), false);
	assert.equal(fileBelongsToArchitecture('E:/Projects/NEXT2/architectures/NEXT2-PROJECT/main.tf', 'NEXT2/PROJECT'), false);
});

test('the file timeline keeps one architecture and one file', () => {
	const snapshots = [main('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'main.tf'), main('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'network.tf')];
	assert.deepEqual(historyItemsForFile(snapshots, 'main.tf').map(item => item.snapshotId), ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']);
	assert.equal(historyItemsForFile(snapshots, undefined).length, 2);
	assert.equal(historyFileName('architectures/NEXT2-PROJECT/main.tf'), 'main.tf');
	assert.equal(historyFileName('architectures/NEXT2-PROJECT/app.tf.json'), 'app.tf.json');
	assert.equal(historyFileName('architectures/NEXT2-PROJECT/readme.md'), undefined);
	assert.deepEqual(revertTargetFromTimelineItem({ id: 'op-1', command: { arguments: ['op-1', 'arch-web', 'web'] } }), { id: 'op-1', architectureId: 'arch-web', architectureName: 'web' });
	assert.deepEqual(revertTargetFromTimelineItem({ id: 'op-2' }), { id: 'op-2' });
	assert.deepEqual(workingCopyFiles('web', [
		{ path: 'E:/Projects/app/architectures/web/app.tf', dirty: true },
		{ path: 'E:/Projects/app/architectures/web/app.tf', dirty: true },
		{ path: 'E:/Projects/app/architectures/api/main.tf', dirty: true },
		{ path: 'E:/Projects/app/architectures/web/readme.md', dirty: true },
		{ path: 'E:/Projects/app/architectures/web/saved.tf', dirty: false },
	]), ['app.tf']);
	assert.equal(workingCopyStatus('saved', false), undefined);
	assert.deepEqual(workingCopyStatus('live', false), { detail: 'Live unsaved', tone: 'work' });
	assert.deepEqual(workingCopyStatus('partial', true), { detail: 'Partial live (incomplete)', tone: 'work' });
	assert.deepEqual(workingCopyStatus('invalid', false), { detail: 'Stale · syntax error', tone: 'warning' });
	assert.deepEqual(workingCopyStatus('stale', false), { detail: 'Stale · refreshing', tone: 'warning' });
	assert.deepEqual(workingCopyStatus('unavailable', false), { detail: 'Live sync unavailable', tone: 'warning' });
});

const snap = (id: string, fileName: string, createdAt: number): RecoverySnapshot => ({
	snapshotId: id,
	createdAt,
	fileName,
	bytes: 20,
	sha256: 'cd'.repeat(32),
});

test('a template import is one step, and a later click undoes that step only', () => {
	const save = snap('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'main.tf', 1_000);
	const operation: HistoryOperation = {
		id: 'op-template',
		architectureName: 'NEXT2-PROJECT',
		at: 2_000,
		label: 'Added a template',
		createdFiles: ['app.tf', 'network.tf', '../secret.tf'],
		snapshotIds: [],
	};
	const steps = buildHistorySteps([save], [operation], 'NEXT2-PROJECT');
	assert.deepEqual(steps.map(step => step.label), ['Added a template', 'Saved main.tf']);
	assert.equal(steps[0].detail, '+2');
	const jump = planJump(steps, [save], save.snapshotId);
	assert.deepEqual(jump, { restores: [], deletes: ['app.tf', 'network.tf'] });
	const one = planUndoOne(steps, [save], 'op-template');
	assert.deepEqual(one, jump);
});

test('a multi-file save claims only the snapshots from that save', () => {
	const older = snap('11111111111111111111111111111111', 'main.tf', 1_000);
	const left = snap('22222222222222222222222222222222', 'main.tf', 5_000);
	const right = snap('33333333333333333333333333333333', 'network.tf', 5_100);
	const claimed = snapshotsSince([older, left, right], 4_800, ['main.tf', 'network.tf']);
	assert.deepEqual([...claimed], [left.snapshotId, right.snapshotId]);
	const steps = buildHistorySteps([older, left, right], [{
		id: 'op-save',
		architectureName: 'NEXT2-PROJECT',
		at: 5_100,
		label: 'Saved 2 files',
		createdFiles: [],
		snapshotIds: claimed,
	}], 'NEXT2-PROJECT');
	assert.deepEqual(steps.map(step => step.label), ['Saved 2 files', 'Saved main.tf']);
	const back = planJump(steps, [older, left, right], older.snapshotId);
	assert.deepEqual(back?.restores, [left.snapshotId, right.snapshotId]);
	assert.deepEqual(back?.deletes, []);
});

test('renaming an architecture keeps its history steps', () => {
	const operation: HistoryOperation = {
		id: 'op-1',
		architectureName: 'NEXT2-PROJECT',
		at: 5_000,
		label: 'Added a template',
		createdFiles: ['app.tf'],
		snapshotIds: [],
	};
	const other: HistoryOperation = { ...operation, id: 'op-2', architectureName: 'other' };
	const renamed = renameHistoryOperations([operation, other], 'NEXT2-PROJECT', 'renamed');
	assert.equal(renamed[0]?.architectureName, 'renamed');
	assert.equal(renamed[1], other);
	assert.equal(renameHistoryOperations(renamed, 'renamed', 'renamed'), renamed);
	const steps = buildHistorySteps([], renamed, 'renamed');
	assert.deepEqual(steps.map(step => step.label), ['Added a template']);
});

test('the canvas can open the Restore Center and has no restore of its own', () => {
	for (const type of ['requestRecoveryHistory', 'restoreRecoverySnapshot', 'revertHistoryStep', 'requestStudioRestore', 'applyStudioRestore', 'compareHistoryFile']) {
		assert.equal(parseWebviewMessage({ type, requestId: 1, revisionId: 'a'.repeat(32), snapshotId: 'a'.repeat(32), stepId: 'a'.repeat(32), planToken: `hist-${'a'.repeat(32)}`, scope: 'full', files: [], fileName: 'network.tf' }), undefined);
	}
	assert.deepEqual(parseWebviewMessage({ type: 'openRestoreCenter' }), { type: 'openRestoreCenter' });
});
