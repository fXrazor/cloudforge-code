/*---------------------------------------------------------------------------------------------
 *  Timeline over Restore Center revisions: file filter, row text, and menu targets.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { revisionsForFile, timelineRevisionTarget, timelineRow } from '../src/history/revisionTimelineModel.ts';
import type { RevisionSummary } from '../src/history/revisionModel.ts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const revision = (n: number, extra: Partial<RevisionSummary> = {}): RevisionSummary => ({
	id: id(n), sequence: n, createdMs: n, label: 'Saved', origin: 'user', operation: 'save', kind: 'revision',
	subsystems: ['code'], authoring: 'unknown', layoutOnly: false, resourceCount: 0, fileCount: 1, hasCanvas: false,
	changes: [], resources: [], ...extra,
});

test('a file timeline keeps revisions that changed, added, removed or renamed the file', () => {
	const list = [
		revision(4, { changes: [{ path: 'main.tf', from: 'old.tf', change: 'renamed', addedLines: 0, removedLines: 0 }] }),
		revision(3, { changes: [{ path: 'network.tf', change: 'modified', addedLines: 1, removedLines: 0 }] }),
		revision(2, { changes: [{ path: 'OLD.tf', change: 'modified', addedLines: 2, removedLines: 1 }] }),
	];
	assert.deepEqual(revisionsForFile(list, 'old.tf').map(r => r.sequence), [4, 2]);
	assert.deepEqual(revisionsForFile(list, 'network.tf').map(r => r.sequence), [3]);
});

test('rows show the sequence, who and the lines for the file, and carry the architecture', () => {
	const ref = { workspaceId: 'w', architectureId: 'a' };
	const row = timelineRow(ref, revision(7, { name: 'Baseline', changes: [{ path: 'main.tf', change: 'modified', addedLines: 3, removedLines: 1 }] }), 'main.tf');
	assert.match(row.description, /^#7 · .+ · \+3 −1 · Snapshot$/);
	assert.equal(row.icon, 'bookmark');
	assert.deepEqual(row.args, ['w', 'a', id(7), 'main.tf']);
	assert.deepEqual(timelineRevisionTarget({ command: { arguments: row.args } }), { ref, revisionId: id(7), fileName: 'main.tf' });
});

test('menu targets refuse anything that is not a revision row', () => {
	assert.equal(timelineRevisionTarget(undefined), undefined);
	assert.equal(timelineRevisionTarget({ command: { arguments: ['w', 'a', 'not-a-revision'] } }), undefined);
	assert.equal(timelineRevisionTarget({ id: id(1) }), undefined);
});

import { describeHistoryHealth, parseHistoryHealth } from '../src/history/revisionModel.ts';

test('history check results: healthy, repaired and damaged, with bad entries dropped', () => {
	const healthy = parseHistoryHealth({ revisions: 3, objects: 5, repaired: 0, corruptRecords: 0, storageBytes: 2048, damaged: [] });
	assert.deepEqual(describeHistoryHealth(healthy!), { ok: true, text: 'History is healthy: 3 revisions, 5 stored files, 2 KB.' });
	const damaged = parseHistoryHealth({ revisions: 3, objects: 5, repaired: 1, corruptRecords: 0, storageBytes: 2048, damaged: [{ revisionId: id(2), sequence: 2, name: 'security.tf' }, { revisionId: '../x', sequence: 1, name: 'a' }] });
	assert.equal(damaged!.damaged.length, 1);
	const text = describeHistoryHealth(damaged!);
	assert.equal(text.ok, false);
	assert.match(text.text, /Revision #2 cannot be fully restored/);
	assert.match(text.text, /Repaired 1 damaged copy/);
	assert.equal(parseHistoryHealth(null), undefined);
});
