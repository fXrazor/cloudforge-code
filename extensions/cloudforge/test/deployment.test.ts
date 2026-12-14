/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDeploymentResult, formatPreparedDeployment, parseDeploymentProgress, parsePreparedDeployment } from '../src/deploy/deployment.ts';

const id = 'a'.repeat(32);

test('parses a ready deployment plan and drops any confirmation token', () => {
	const prepared = parsePreparedDeployment({
		status: 'ready', deploymentId: id, planDigest: 'b'.repeat(64), confirmationToken: 'c'.repeat(32),
		engine: 'terraform', engineVersion: '1.9.0', destroy: false,
		summary: { create: 2, update: 0, replace: 0, delete: 0 },
		resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }, { address: 'x', actionKind: 'bogus' }],
		cloudTargets: [{ provider: 'azure', targetName: 'Dev subscription', signedInAs: 'dev@example.com' }],
		diagnostics: [],
	});
	assert.ok(prepared);
	assert.equal(prepared.deploymentId, id);
	assert.equal(prepared.changes.length, 1);
	assert.ok(!JSON.stringify(prepared).includes('c'.repeat(32)));
	const textOut = formatPreparedDeployment(prepared, 'demo');
	assert.match(textOut, /azure: Dev subscription, signed in as dev@example.com/);
	assert.match(textOut, /2 to create/);
});

test('rejects a ready plan without a valid deployment id', () => {
	assert.equal(parsePreparedDeployment({ status: 'ready', deploymentId: '../x' }), undefined);
	assert.equal(parsePreparedDeployment({ status: 'weird' }), undefined);
	assert.equal(parsePreparedDeployment({ status: 'noChanges' })?.status, 'noChanges');
});

test('parses progress and words an interrupted outcome as unknown', () => {
	const progress = parseDeploymentProgress({
		deploymentId: id, state: 'interrupted', destroy: false, durationMs: 4200,
		resources: [{ address: 'azurerm_resource_group.rg', action: 'create', status: 'complete' }, { address: 'y', action: 'create', status: 'nope' }],
		outputs: [{ name: 'ip', sensitive: false }],
		diagnostics: [{ severity: 'error', summary: 'timed out' }],
	});
	assert.ok(progress);
	assert.equal(progress.resources.length, 1);
	const textOut = formatDeploymentResult(progress);
	assert.match(textOut, /outcome is unknown/);
	assert.match(textOut, /Outputs \(values stay in local state\): ip/);
	assert.equal(parseDeploymentProgress({ deploymentId: id, state: 'done' }), undefined);
});
