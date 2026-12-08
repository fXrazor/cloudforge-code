/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureFolderName, EDITOR_AUTO_SAVE_MERGE_MS, editorSaveSnapshot, fileBelongsToArchitecture, historyFileName, historyItemsForFile, historyViewScope, revertTargetFromTimelineItem, workingCopyFiles, workingCopyStatus } from '../src/history/timeline.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { buildHistorySteps, filesOnStep, historyCompareTarget, historyPanelRows, historyStepChanges, keepOperations, MAX_OPERATIONS_PER_ARCHITECTURE, planJump, planUndoOne, renameHistoryOperations, snapshotsSince, type HistoryOperation, type HistoryStep } from '../src/history/steps.ts';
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

test('the active file selects that file graph, and another architecture stays on its own', () => {
	const file = historyViewScope('web', 'E:/Projects/app/architectures/web/app.tf');
	assert.equal(file.kind, 'file');
	assert.equal(file.title, 'app.tf');
	assert.equal(file.fileName, 'app.tf');
	const other = historyViewScope('api', 'E:/Projects/app/architectures/web/app.tf');
	assert.equal(other.kind, 'architecture');
	assert.equal(other.title, 'api');
	assert.equal(other.fileName, undefined);
	assert.equal(historyViewScope('web', 'E:/Projects/app/readme.md').kind, 'architecture');
	assert.equal(architectureFolderName('E:/Projects/app/architectures/web/app.tf'), 'web');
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

test('the inspector shows the same steps without file copies', () => {
	const steps = buildHistorySteps(
		[main('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'app.tf')],
		[{ id: 'op-1', architectureName: 'NEXT2-PROJECT', at: 1_800_000_000_000, label: 'Added a template', createdFiles: ['network.tf'], snapshotIds: [] }],
		'NEXT2-PROJECT',
	);
	const rows = historyPanelRows(steps);
	assert.deepEqual(rows.map(row => row.label), ['Added a template', 'Saved app.tf']);
	assert.deepEqual(rows.map(row => row.detail), ['+1', '1 file']);
	assert.equal(Object.hasOwn(rows[0] ?? {}, 'snapshotIds'), false);
	assert.deepEqual(filesOnStep(steps[0], []), { added: ['network.tf'], changed: [] });
	const saved = steps.find(step => step.label === 'Saved app.tf');
	assert.ok(saved);
	assert.deepEqual(filesOnStep(saved, [main('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'app.tf')]), { added: [], changed: ['app.tf'] });
});

test('a file click uses that step’s snapshot and does not diff the newest copy', () => {
	const older = main('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'app.tf');
	const newer = { ...main('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'app.tf'), createdAt: older.createdAt + 5_000 };
	const steps = buildHistorySteps([older, newer], [], 'NEXT2-PROJECT');
	assert.deepEqual(historyCompareTarget(steps, [older, newer], undefined, 'app.tf'), { kind: 'current' });
	assert.deepEqual(historyCompareTarget(steps, [older, newer], older.snapshotId, 'app.tf'), { kind: 'saved', snapshotId: older.snapshotId });
	assert.deepEqual(historyCompareTarget(steps, [older, newer], 'missing', 'app.tf'), { kind: 'missing' });
	const added = buildHistorySteps([], [{
		id: 'op-template',
		architectureName: 'NEXT2-PROJECT',
		at: 1_800_000_000_000,
		label: 'Added a template',
		createdFiles: ['network.tf'],
		snapshotIds: [],
	}], 'NEXT2-PROJECT');
	assert.deepEqual(historyCompareTarget(added, [newer], 'op-template', 'network.tf'), { kind: 'added' });
	assert.deepEqual(parseWebviewMessage({ type: 'compareHistoryFile', fileName: 'network.tf', stepId: 'op-template' }), {
		type: 'compareHistoryFile',
		fileName: 'network.tf',
		stepId: 'op-template',
	});
	assert.equal(parseWebviewMessage({ type: 'compareHistoryFile', fileName: '../network.tf' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'compareHistoryFile', fileName: 'terraform.tfstate' }), undefined);
});

test('a busy architecture cannot push another architecture out of history', () => {
	const operation = (architectureName: string, at: number): HistoryOperation => ({ id: `${architectureName}-${at}`, architectureName, at, label: 'Saved main.tf', createdFiles: [], snapshotIds: [] });
	const busy = Array.from({ length: MAX_OPERATIONS_PER_ARCHITECTURE + 5 }, (_, index) => operation('web', 1_000 + index));
	const kept = keepOperations([operation('API', 1), ...busy]);
	assert.deepEqual(
		[kept.filter(item => item.architectureName === 'web').length, kept.some(item => item.id === 'API-1'), kept[0].at],
		[MAX_OPERATIONS_PER_ARCHITECTURE, true, 1_000 + MAX_OPERATIONS_PER_ARCHITECTURE + 4],
	);
});

test('only a dirty .tf file directly in an architecture folder keeps a copy before an editor save', () => {
	assert.deepEqual(
		[
			editorSaveSnapshot('C:\\p\\architectures\\web\\main.tf', true, true),
			editorSaveSnapshot('/p/architectures/web/main.tf', false, true),
			editorSaveSnapshot('/p/architectures/web/main.tf', true, false),
			editorSaveSnapshot('/p/architectures/web/modules/vpc/main.tf', true, true),
			editorSaveSnapshot('/p/architectures/web/terraform.tfvars', true, true),
			editorSaveSnapshot('/p/main.tf', true, true),
		],
		[
			{ architectureFolder: 'web', fileName: 'main.tf' },
			{ architectureFolder: 'web', fileName: 'main.tf', mergeWithinMs: EDITOR_AUTO_SAVE_MERGE_MS },
			undefined,
			undefined,
			undefined,
			undefined,
		],
	);
});

test('a step’s changes pair the copy it kept with the next copy, or the file on disk', () => {
	const copy = (snapshotId: string, fileName: string, createdAt: number): RecoverySnapshot => ({ snapshotId, createdAt, fileName, bytes: 1, sha256: 'ab'.repeat(32) });
	const snapshots = [copy('s3', 'main.tf', 300), copy('s2', 'vars.tf', 200), copy('s1', 'main.tf', 100)];
	const step: HistoryStep = { id: 'op', at: 110, kind: 'operation', label: 'Saved', detail: '+1 ~2', snapshotIds: ['s1', 's2'], createdFiles: ['new.tf'] };
	assert.deepEqual(historyStepChanges([step], snapshots, 'op'), [
		{ fileName: 'new.tf', before: undefined, after: undefined },
		{ fileName: 'main.tf', before: 's1', after: 's3' },
		{ fileName: 'vars.tf', before: 's2', after: undefined },
	]);
	assert.equal(historyStepChanges([step], snapshots, 'gone'), undefined);
});
