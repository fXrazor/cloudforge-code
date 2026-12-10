/*---------------------------------------------------------------------------------------------
 *  The inspector History tab uses Timeline steps, and falls back to one row per file copy.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { explainHistoryDetail, historyGraph, liveForHistoryFile } from './historyGraph.ts';
import { historyRows } from './historyPanelRows.ts';
import { initialLiveProjectionState, type LiveProjectionState } from './liveProjectionState.ts';

function live(status: LiveProjectionState['status'], dirtyFiles: readonly string[] = ['app.tf']): LiveProjectionState {
	return {
		...initialLiveProjectionState('rev'),
		status,
		generation: 4,
		dirtyFiles,
		...(status === 'invalid-stale' ? { invalidFiles: [{ relativePath: 'main.tf', documentVersion: 3 }] } : {}),
		...(status === 'stale' ? { reason: 'Workspace files changed on disk.' } : {}),
	};
}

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
	assert.deepEqual(rows, [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', at: 9, label: 'Saved app.tf', detail: '1 file', added: [], changed: ['app.tf'] }]);
});

const NOW = Date.UTC(2026, 11, 7, 18, 0, 0);

test('the graph is one line of saved steps with a clock on each', () => {
	const nodes = historyGraph([
		{ id: 'op-1', at: NOW - 2 * 60_000, label: 'Added a template', detail: '+2' },
		{ id: 'snap-1', at: NOW - 3 * 3_600_000, label: 'Saved app.tf', detail: '1 file' },
	], initialLiveProjectionState(), NOW);
	assert.deepEqual(nodes.map(node => node.role), ['head', 'step', 'step']);
	assert.deepEqual(nodes.map(node => node.undoId), [undefined, 'op-1', 'snap-1']);
	assert.equal(nodes[0].label, 'You are here');
	assert.equal(nodes[0].relativeTime, 'now');
	assert.equal(nodes[1].relativeTime, '2 minutes ago');
	assert.equal(nodes[1].badge, '+2');
	assert.equal(nodes[1].detail, '2 files added');
	assert.equal(nodes[2].detail, '1 file changed');
	assert.equal(nodes[0].absoluteTime, '');
	assert.equal(nodes[2].relativeTime, '3 hours ago');
	assert.match(nodes[1].absoluteTime, /2026, \d{2}:\d{2}:\d{2}$/);
});

test('live sync is one open dot and disappears once the files are saved', () => {
	const steps = [{ id: 'op-1', at: NOW - 86_400_000, label: 'Saved app.tf', detail: '1 file' }];
	const open = historyGraph(steps, live('live', ['app.tf', 'variables.tf', 'net.tf', 'extra.tf', 'more.tf']), NOW);
	assert.equal(open.filter(node => node.role === 'live').length, 1);
	assert.equal(open[0].id, 'live-tip');
	assert.equal(open[0].tone, 'work');
	assert.equal(open[0].label, 'Working copy');
	assert.equal(open[0].detail, 'Live unsaved');
	assert.equal(open[0].badge, '~5');
	assert.deepEqual(open[0].changed, ['app.tf', 'variables.tf', 'net.tf', 'extra.tf', 'more.tf']);
	assert.equal(open[0].undoId, undefined);
	assert.equal(open[0].absoluteTime, 'Not saved');
	const saved = historyGraph(steps, live('saved', ['app.tf']), NOW);
	assert.equal(saved.some(node => node.role === 'live'), false);
});

test('a file graph keeps the live dot only for that file', () => {
	const open = live('live', ['app.tf', 'network.tf']);
	const mine = liveForHistoryFile(open, 'app.tf');
	const other = liveForHistoryFile(open, 'variables.tf');
	assert.equal(mine?.status, 'live');
	assert.deepEqual(mine?.dirtyFiles, ['app.tf']);
	assert.equal(other?.status, 'saved');
	assert.equal(historyGraph([], other, NOW).length, 0);
	assert.equal(historyGraph([], mine, NOW)[0]?.role, 'live');
});

test('a failed live sync is a warning on the open dot, not another step', () => {
	const nodes = historyGraph([], live('invalid-stale', ['main.tf']), NOW);
	assert.deepEqual(nodes.map(node => node.role), ['live', 'head']);
	assert.equal(nodes[0].tone, 'warning');
	assert.equal(nodes[0].label, 'Working copy');
	assert.equal(nodes[0].detail, 'Stale · syntax error');
	assert.deepEqual(nodes[0].changed, ['main.tf']);
	assert.equal(nodes[0].badge, '~1');
	assert.equal(nodes[0].undoId, undefined);
	assert.equal(historyGraph([], live('stale'), NOW)[0].detail, 'Stale · refreshing');
	assert.equal(historyGraph([], initialLiveProjectionState(), NOW).length, 0);
});

test('Restore Center steps keep their tag and who made them', () => {
	const nodes = historyGraph([{ id: '0123456789abcdef0123456789abcdef', at: 1_700_000_000_000, label: 'AI: add a firewall', detail: '+1 · AI agent · Learn', added: ['security.tf'], tag: 'AI' }], null, 1_700_000_060_000);
	const step = nodes.find(node => node.role === 'step')!;
	assert.equal(step.tag, 'AI');
	assert.equal(step.detail, '1 file added · AI agent · Learn');
	assert.equal(explainHistoryDetail('You · canvas layout'), 'You · canvas layout');
});
