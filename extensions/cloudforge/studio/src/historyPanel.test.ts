/*---------------------------------------------------------------------------------------------
 *  The inspector History tab uses Timeline steps, and falls back to one row per file copy.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { historyRows } from './historyPanelRows.ts';

test('history steps replace the raw file list', () => {
	const rows = historyRows({
		ok: true,
		snapshots: [{ snapshotId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', createdAt: 1, fileName: 'app.tf', bytes: 4, sha256: 'ab' }],
		steps: [{ id: 'op-1', at: 5, label: 'Added a template', detail: '+2' }],
	});
	assert.deepEqual(rows, [{ id: 'op-1', at: 5, label: 'Added a template', detail: '+2' }]);
});

test('a snapshot list becomes one saved-file step each', () => {
	const rows = historyRows({
		ok: true,
		snapshots: [{ snapshotId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', createdAt: 9, fileName: 'app.tf', bytes: 4, sha256: 'ab' }],
	});
	assert.deepEqual(rows, [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', at: 9, label: 'Saved app.tf', detail: '1 file' }]);
});
