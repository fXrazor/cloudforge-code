/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDeploymentResult, formatPreparedDeployment, parseDeploymentProgress, parsePreparedDeployment, viewForPlan, viewForProgress, type DeploymentView } from '../src/deploy/deployment.ts';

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

test('keeps live resource times and normalised events, drops malformed ones', () => {
	const progress = parseDeploymentProgress({
		deploymentId: id, state: 'running', destroy: false, durationMs: 9000,
		resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'complete', startedAt: '2026-12-13T10:49:02.000000Z', finishedAt: 'yesterday', elapsedSeconds: 135 }],
		events: [
			{ seq: 1, kind: 'resource', status: 'running', engineAt: '2026-12-13T10:49:02.000000Z', address: 'azurerm_subnet.app', action: 'create' },
			{ seq: 2, kind: 'mystery' },
			{ seq: 3, kind: 'diagnostic', diagnostic: { severity: 'error', summary: 'Quota exceeded', address: 'azurerm_linux_web_app.api' } },
		],
		outputs: [], diagnostics: [], truncated: true,
	});
	const base: DeploymentView = { architectureId: 'arch', architectureName: 'demo', destroy: false, stage: 'applying', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } };
	const projected = viewForProgress(base, progress, 2).progress;
	assert.deepEqual(projected && { resources: projected.resources, events: projected.events, truncated: projected.truncated }, {
		resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'complete', startedAt: '2026-12-13T10:49:02.000000Z', elapsedSeconds: 135 }],
		events: [
			{ seq: 1, kind: 'running', at: '2026-12-13T10:49:02.000000Z', address: 'azurerm_subnet.app', action: 'create' },
			{ seq: 3, kind: 'diagnostic', severity: 'error', summary: 'Quota exceeded', address: 'azurerm_linux_web_app.api' },
		],
		truncated: true,
	});
});

test('deployment view moves through plan, apply and an unknown end without the signed-in name', () => {
	const base: DeploymentView = { architectureId: 'arch', architectureName: 'demo', destroy: false, stage: 'planning', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } };
	const prepared = parsePreparedDeployment({ status: 'ready', deploymentId: id, engine: 'openTofu', engineVersion: '1.10.5', summary: { create: 1 }, resourceChanges: [{ address: 'a.b', actionKind: 'create' }], cloudTargets: [{ provider: 'azure', targetName: 'Dev', signedInAs: 'dev@example.com' }], diagnostics: [] });
	assert.ok(prepared);
	const planned = viewForPlan(base, prepared, 2);
	assert.equal(planned.stage, 'awaitingApproval');
	assert.ok(!JSON.stringify(planned).includes('dev@example.com'));
	const running = viewForProgress({ ...planned, stage: 'applying', times: { ...planned.times, applyStarted: 3 } }, parseDeploymentProgress({ deploymentId: id, state: 'running', durationMs: 5, resources: [], outputs: [], diagnostics: [] }), 4);
	assert.deepEqual([running.stage, running.times.finished], ['applying', undefined]);
	const lost = viewForProgress(running, undefined, 9);
	assert.deepEqual([lost.stage, lost.times.finished], ['lost', 9]);
});
