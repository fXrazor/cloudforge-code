/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDeploymentProgress, parsePreparedDeployment, type PreparedDeployment } from '../src/deploy/deployment.ts';
import { canPlan, groupChanges, isDestructive, MAX_RUNS, parseRunHistory, readinessChecks, recordRun, runFromProgress, secondsLeft, type DeploymentCenterState, type ReviewedPlan } from '../src/deploy/deploymentCenterModel.ts';

const id = 'a'.repeat(32);

function plan(overrides: Record<string, unknown> = {}): PreparedDeployment {
	const parsed = parsePreparedDeployment({
		status: 'ready', deploymentId: id, engine: 'openTofu', engineVersion: '1.13.9', expiresInSeconds: 600,
		summary: { create: 2, update: 1, replace: 1, delete: 0 },
		resourceChanges: [
			{ address: 'azurerm_resource_group.b', actionKind: 'create' },
			{ address: 'azurerm_resource_group.a', actionKind: 'create' },
			{ address: 'azurerm_virtual_network.main', actionKind: 'update' },
			{ address: 'azurerm_linux_virtual_machine.vm', actionKind: 'replace' },
			{ address: 'data.azurerm_client_config.me', actionKind: 'read' },
		],
		cloudTargets: [{ provider: 'azure', targetName: 'EXN-Dev', signedInAs: 'someone@example.com' }],
		...overrides,
	});
	assert.ok(parsed);
	return parsed;
}

test('readiness blocks without an architecture, unsaved canvas or dirty editors', () => {
	assert.equal(canPlan(readinessChecks({ saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: [], unlinkedClouds: [] })), false);
	const base = { architectureName: 'web', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: ['Azure: EXN-Dev'], unlinkedClouds: [] };
	assert.equal(canPlan(readinessChecks(base)), true);
	assert.equal(canPlan(readinessChecks({ ...base, canvasUnsaved: true })), false);
	assert.equal(canPlan(readinessChecks({ ...base, editorsUnsaved: true })), false);
	assert.equal(canPlan(readinessChecks({ ...base, saveInFlight: true })), false);
	const noAccount = readinessChecks({ ...base, linkedAccounts: [], unlinkedClouds: ['Azure'] });
	assert.equal(canPlan(noAccount), true, 'an unlinked cloud warns but does not block');
	assert.equal(noAccount.find(check => check.id === 'accounts')?.tone, 'warn');
});

test('groups operations risk-first and sorts addresses', () => {
	const groups = groupChanges(plan());
	assert.deepEqual(groups.map(group => group.action), ['replace', 'create', 'update', 'read']);
	assert.deepEqual(groups[1].addresses, ['azurerm_resource_group.a', 'azurerm_resource_group.b']);
	assert.equal(isDestructive(plan()), true);
	assert.equal(isDestructive(plan({ summary: { create: 1, update: 0, replace: 0, delete: 0 } })), false);
});

test('counts down the plan expiry', () => {
	const reviewed: ReviewedPlan = { plan: plan(), architectureId: 'arch', architectureName: 'web', preparedAt: 1_000_000 };
	assert.equal(secondsLeft(reviewed, 1_000_000), 600);
	assert.equal(secondsLeft(reviewed, 1_000_000 + 590_500), 9);
	assert.equal(secondsLeft(reviewed, 1_000_000 + 700_000), 0);
	assert.equal(secondsLeft({ ...reviewed, plan: plan({ expiresInSeconds: undefined }) }, 0), undefined);
});

test('run records keep counts and the account name, never the signed-in user', () => {
	const reviewed: ReviewedPlan = { plan: plan(), architectureId: 'arch', architectureName: 'web', preparedAt: 0 };
	const progress = parseDeploymentProgress({ deploymentId: id, state: 'succeeded', durationMs: 27_000, changeSummary: { add: 2, change: 1, remove: 1 }, resources: [{ address: 'x.y', action: 'create', status: 'complete' }] });
	const run = runFromProgress(reviewed, 5, 'azure: EXN-Dev', progress, 99);
	assert.equal(run.state, 'succeeded');
	assert.equal(run.add, 2);
	assert.equal(run.durationMs, 27_000);
	assert.equal(run.engine, 'OpenTofu 1.13.9');
	assert.doesNotMatch(JSON.stringify(run), /example\.com/);
	const lost = runFromProgress(reviewed, 5, '', undefined, 1005);
	assert.equal(lost.state, 'lost');
	assert.equal(lost.durationMs, 1000);
});

test('run history is validated, deduplicated and capped', () => {
	const good = { id, architectureId: 'arch', architectureName: 'web', kind: 'deploy', state: 'succeeded', startedAt: 1, durationMs: 2, engine: 'OpenTofu', add: 1, change: 0, remove: 0, errors: 0, target: 'azure: x' };
	assert.deepEqual(parseRunHistory('nope'), []);
	assert.equal(parseRunHistory([good, { ...good, id: 'bad' }, { ...good, kind: 'apply' }, { ...good, state: 'weird' }, null]).length, 1);
	let history = parseRunHistory([good]);
	history = recordRun(history, { ...history[0], state: 'failed' });
	assert.equal(history.length, 1);
	assert.equal(history[0].state, 'failed');
	for (let i = 0; i < MAX_RUNS + 5; i++) {
		history = recordRun(history, { ...history[0], id: i.toString(16).padStart(32, '0') });
	}
	assert.equal(history.length, MAX_RUNS);
});

test('the view escapes service text and shows Deploy only for a reviewed plan', async () => {
	// The page builder has no vscode import, so it loads under node --test.
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const state: DeploymentCenterState = {
		phase: 'planned', architectureId: 'arch', now: 0, history: [],
		checks: readinessChecks({ architectureName: '<img src=x>', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: [], unlinkedClouds: [] }),
		reviewed: { plan: plan({ resourceChanges: [{ address: 'azurerm_resource_group.<b>', actionKind: 'create' }] }), architectureId: 'arch', architectureName: 'web', preparedAt: 0 },
	};
	const html = buildDeploymentCenterHtml(state, 'n0nce', 'vscode-resource:');
	assert.doesNotMatch(html, /<img src=x>/);
	assert.match(html, /&lt;img src=x&gt;/);
	assert.match(html, /azurerm_resource_group\.&lt;b&gt;/);
	assert.match(html, /data-action="confirm"/);
	assert.match(html, /destroys or replaces resources/);
	const idle = buildDeploymentCenterHtml({ ...state, phase: 'idle', reviewed: undefined }, 'n0nce', 'vscode-resource:');
	assert.doesNotMatch(idle, /data-action="confirm"/);
	assert.match(idle, /data-action="plan"/);
});
