/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoordinatorBatchSummary, CoordinatorGetRunResult, CoordinatorRunSummary } from '../src/deploy/coordinatorClient.ts';
import type { RunRecord } from '../src/deploy/deploymentCenterModel.ts';
import { localRunDetail, parseRunKeys, runRows, sharedRunDetail } from '../src/deploy/runHistory.ts';

const id = 'a'.repeat(32);
const local: RunRecord = {
	id, architectureId: 'arch', architectureName: 'web', kind: 'deploy', state: 'failed', startedAt: Date.parse('2026-12-22T10:00:00Z'), durationMs: 5000, engine: 'OpenTofu 1.13.9',
	add: 1, change: 0, remove: 0, errors: 1, target: 'azure: Dev', operations: [{ address: 'azurerm_subnet.a', action: 'create' }, { address: 'azurerm_subnet.b', action: 'create' }],
	events: [{ seq: 1, atMs: 10, kind: 'resource', address: 'azurerm_subnet.a', action: 'create', status: 'complete' }],
	diagnostics: [{ severity: 'error', summary: 'Quota reached' }],
};
const shared = (runId: string, status: CoordinatorRunSummary['status'], createdAt: string): CoordinatorRunSummary => ({ type: 'run', runId, architectureId: 'x', displayName: 'data', status, sourceRevision: 'b'.repeat(64), target: { terraformWorkspace: 'default', variableFiles: [], cloudProviders: [] }, createdAt, updatedAt: createdAt });

test('one list holds this window\'s runs, shared runs and batches, newest first', () => {
	const batch: CoordinatorBatchSummary = { type: 'batch', batchId: 'deployment-batch-1', status: 'partiallyCompleted', createdAt: '2026-12-21T10:00:00Z', updatedAt: '2026-12-21T10:02:00Z', children: [{ childKey: 'a', runId: 'r1', architectureId: 'x', displayName: 'web', status: 'succeeded' }, { childKey: 'b', runId: 'r2', architectureId: 'y', displayName: 'data', status: 'failed' }] };
	const rows = runRows([local], [shared('deployment-run-2', 'applying', '2026-12-23T10:00:00Z'), shared('deployment-run-1', 'interrupted', '2026-12-20T10:00:00Z')], [batch]);
	assert.deepEqual(rows.map(row => [row.key, row.outcome, row.deletable]), [
		['shared:deployment-run-2', 'active', false],
		[`run:${id}`, 'failed', true],
		['batch:deployment-batch-1', 'failed', true],
		['shared:deployment-run-1', 'attention', false],
	]);
	assert.equal(rows[1].summary, '1 added, 1 error');
	assert.equal(rows[2].summary, '1 of 2 succeeded');
	assert.equal(rows[2].durationMs, 120_000);
});

test('only well-formed keys reach the delete step', () => {
	assert.deepEqual(parseRunKeys([`run:${id}`, 'shared:deployment-run-1', 'batch:deployment-batch-1', 'shared:deployment-run-1']), { runs: [id], shared: ['deployment-run-1'], batches: ['deployment-batch-1'] });
	for (const bad of [undefined, [], ['shared:../x'], ['run:short'], ['other:1'], [1]]) {
		assert.equal(parseRunKeys(bad), undefined);
	}
});

test('details say what happened to each resource', () => {
	const detail = localRunDetail(local);
	assert.deepEqual(detail.operations.map(operation => operation.status), ['Done', 'Not reported']);
	assert.equal(detail.problems[0].summary, 'Quota reached');
	const { operations: _operations, ...summary } = local;
	assert.match(localRunDetail(summary).note ?? '', /10 newest/);

	const run = { ...shared('deployment-run-1', 'succeeded', '2026-12-21T10:00:00Z'), cancelRequested: false, engine: { name: 'openTofu', version: '1.13.9' } } as unknown as CoordinatorGetRunResult['run'];
	const operation = { resourceRef: 'r', type: 'azurerm_subnet', label: 'a', changedAttributePaths: [], hasSensitiveAttributes: false, status: 'applied' } as const;
	const read = sharedRunDetail({ run, operations: [{ ...operation, action: 'noOp' }, { ...operation, label: 'b', action: 'create' }] });
	assert.deepEqual(read.operations, [{ address: 'azurerm_subnet.b', action: 'Create', status: 'Done' }, { address: 'azurerm_subnet.a', action: 'No change' }]);
	assert.deepEqual(read.facts[0], ['Engine', 'OpenTofu 1.13.9']);
});
