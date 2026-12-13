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

// ---- Plan graph (Deployment Studio tab) --------------------------------------------------

import { buildPlanGraph, deploySteps, planTiles, resourceKey, runActivity } from '../src/deploy/deployPlanModel.ts';

const graphPlan = parsePreparedDeployment({
	status: 'ready', deploymentId: 'a'.repeat(32), engine: 'openTofu', engineVersion: '1.13.9', expiresInSeconds: 600,
	summary: { create: 2, update: 0, replace: 1, delete: 0 },
	resourceChanges: [
		{ address: 'azurerm_subnet.app', actionKind: 'create' },
		{ address: 'azurerm_linux_web_app.api', actionKind: 'create' },
		{ address: 'azurerm_linux_virtual_machine.jump[0]', actionKind: 'replace' },
		{ address: 'module.dns.azurerm_dns_zone.main', actionKind: 'create' },
		{ address: 'data.azurerm_client_config.current', actionKind: 'read' },
	],
	cloudTargets: [{ provider: 'azure', targetName: 'Dev' }],
})!;
const archGraph = {
	nodes: [
		{ id: 'vnet', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'hub', label: 'hub' },
		{ id: 'snet', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app' },
		{ id: 'api', kind: 'resource', resourceType: 'azurerm_linux_web_app', name: 'api', label: 'api' },
		{ id: 'vm', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'jump', label: 'jump' },
		{ id: 'far', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'far', label: 'far' },
	],
	// Service reference edges point from the resource that refers to its dependency.
	edges: [
		{ fromId: 'snet', toId: 'vnet', kind: 'reference' },
		{ fromId: 'api', toId: 'snet', kind: 'reference' },
		{ fromId: 'vm', toId: 'snet', kind: 'reference' },
		{ fromId: 'vnet', toId: 'far', kind: 'reference' },
	],
};

test('plan graph: changed resources, direct context, dependencies first', () => {
	assert.equal(resourceKey('module.dns.azurerm_dns_zone.main["a"]'), 'azurerm_dns_zone.main');
	assert.equal(resourceKey('data.azurerm_client_config.current'), undefined);
	const g = buildPlanGraph(graphPlan, archGraph, { includeContext: true, phase: 'planned' });
	const byId = new Map(g.nodes.map(n => [n.id, n]));
	assert.deepEqual([...byId.keys()].sort(), ['api', 'snet', 'vm', 'vnet'], 'reads are skipped; far (two hops) is not context');
	assert.equal(byId.get('vnet')!.action, 'context');
	assert.ok(byId.get('vnet')!.x < byId.get('snet')!.x && byId.get('snet')!.x < byId.get('api')!.x, 'dependencies sit left of what needs them');
	assert.deepEqual(byId.get('api')!.dependsOn, ['azurerm_subnet.app']);
	assert.deepEqual(byId.get('snet')!.neededBy, ['azurerm_linux_virtual_machine.jump[0]', 'azurerm_linux_web_app.api']);
	assert.equal(g.operations.find(o => o.address.startsWith('module.'))!.inGraph, false, 'module resources are listed, not drawn');
	assert.equal(g.operations.length, 4);
	const bare = buildPlanGraph(graphPlan, archGraph, { includeContext: false, phase: 'planned' });
	assert.equal(bare.nodes.some(n => n.action === 'context'), false);
	assert.equal(buildPlanGraph(graphPlan, undefined, { includeContext: true, phase: 'planned' }).nodes.length, 0, 'no graph: list only');
});

test('plan graph: live status per resource; queued until the engine reports it', () => {
	const progress = parseDeploymentProgress({ deploymentId: 'a'.repeat(32), state: 'running', durationMs: 5000, resources: [
		{ address: 'azurerm_subnet.app', action: 'create', status: 'complete' },
		{ address: 'azurerm_linux_web_app.api', action: 'create', status: 'running' },
	] })!;
	const g = buildPlanGraph(graphPlan, archGraph, { includeContext: true, phase: 'running', progress });
	const status = Object.fromEntries(g.operations.map(o => [o.address, o.status]));
	assert.equal(status['azurerm_subnet.app'], 'applied');
	assert.equal(status['azurerm_linux_web_app.api'], 'applying');
	assert.equal(status['azurerm_linux_virtual_machine.jump[0]'], 'queued');
	assert.equal(g.edges.find(e => e.target === 'api')!.active, false, 'edge animates only while its source is applying');
	const tiles = Object.fromEntries(planTiles(graphPlan, 'running', g.operations).map(t => [t.id, t.value]));
	assert.deepEqual(tiles, { applied: 1, applying: 1, queued: 2, errored: 0 });
	const events = runActivity({ phase: 'running', preparedAt: 1, startedAt: 2, progress });
	assert.deepEqual(events.map(e => e.state), ['done', 'done', 'done', 'current']);
	assert.match(events[2].title, /^Created azurerm_subnet\.app/);
});

test('deploy steps follow the phase and report failure on apply', () => {
	assert.deepEqual(deploySteps('planned').map(s => s.state), ['done', 'current', 'todo', 'todo']);
	assert.deepEqual(deploySteps('running').map(s => s.state), ['done', 'done', 'current', 'todo']);
	const failed = parseDeploymentProgress({ deploymentId: 'a'.repeat(32), state: 'failed', durationMs: 1, resources: [] })!;
	assert.deepEqual(deploySteps('finished', failed).map(s => s.state), ['done', 'done', 'failed', 'todo']);
	const ok = parseDeploymentProgress({ deploymentId: 'a'.repeat(32), state: 'succeeded', durationMs: 1, resources: [] })!;
	assert.deepEqual(deploySteps('finished', ok).map(s => s.state), ['done', 'done', 'done', 'done']);
});
