/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDeploymentProgress, parsePreparedDeployment, type DeploymentEvent, type PreparedDeployment } from '../src/deploy/deployment.ts';
import { buildRunExport, diagnosticViews, jobStatus, logEntries, mergeEvents, progressFromEvents, redact, resourceTimings, stageTimeline } from '../src/deploy/deployObservability.ts';
import { applyLockNotice, cancelledRun, canPlan, failedPlanRun, forgetArchitectureRuns, forgetRun, groupChanges, groupTargetDestinations, isDestructive, lostRunFromSavedActive, MAX_DETAILED_RUNS, MAX_RUNS, parseDeploymentCenterMessage, parseRunHistory, planMayStart, type RunRecord, readinessChecks, recordRun, renameArchitectureRuns, runFromProgress, runsForArchitecture, secondsLeft, targetStatusBadge, type DeploymentCenterState, type ReviewedPlan } from '../src/deploy/deploymentCenterModel.ts';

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

import { buildPlanGraph, COMPACT, countCrossings, MAX_GRAPH_NODES, deploySteps, moduleOf, planTiles, resourceKey, runActivity, serviceOf } from '../src/deploy/deployPlanModel.ts';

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
	const dns = 'change:module.dns.azurerm_dns_zone.main';
	assert.deepEqual([...byId.keys()].sort(), ['api', dns, 'snet', 'vm', 'vnet'], 'reads are skipped; far (two hops) is not context');
	assert.equal(byId.get('vnet')!.action, 'context');
	assert.ok(byId.get('vnet')!.x < byId.get('snet')!.x && byId.get('snet')!.x < byId.get('api')!.x, 'dependencies sit left of what needs them');
	assert.deepEqual(byId.get('api')!.dependsOn, ['azurerm_subnet.app']);
	assert.deepEqual(byId.get('snet')!.neededBy, ['azurerm_linux_virtual_machine.jump[0]', 'azurerm_linux_web_app.api']);
	assert.equal(byId.get(dns)!.offCanvas, 'module', 'a resource inside a module has no node on the canvas');
	assert.equal(g.operations.find(o => o.address.startsWith('module.'))!.node, dns);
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

// ---- Live observability (13 Dec) ------------------------------------------------------------

test('poll reply: live events parse strictly and merge by sequence', () => {
	const reply = parseDeploymentProgress({
		deploymentId: 'a'.repeat(32), state: 'running', durationMs: 12000, startedAtUnixMs: 1_700_000_000_000, nextSeq: 3, cursorGap: false,
		resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'running' }],
		events: [
			{ seq: 1, atMs: 0, kind: 'stage', stage: 'applying', status: 'started' },
			{ seq: 2, atMs: 900, kind: 'resource', address: 'azurerm_subnet.app', action: 'create', status: 'running' },
			{ seq: 3, atMs: 10900, kind: 'progress', address: 'azurerm_subnet.app', action: 'create', status: 'running', elapsedSeconds: 10 },
			{ seq: 4, atMs: 1, kind: 'made-up' },
			{ seq: 0, atMs: 1, kind: 'stage' },
		],
	})!;
	assert.equal(reply.events!.length, 3, 'unknown kinds and bad sequence numbers are dropped');
	assert.equal(reply.nextSeq, 3);
	assert.equal(reply.startedAtUnixMs, 1_700_000_000_000);
	const merged = mergeEvents(reply.events!.slice(0, 2), reply.events!);
	assert.deepEqual(merged.map(e => e.seq), [1, 2, 3], 'no duplicates on overlap');
	assert.equal(mergeEvents([], reply.events!, 2).length, 2, 'bounded');
});

const liveEvents: DeploymentEvent[] = [
	{ seq: 1, atMs: 0, kind: 'stage', stage: 'applying', status: 'started' },
	{ seq: 2, atMs: 1000, kind: 'resource', address: 'azurerm_subnet.app', action: 'create', status: 'running' },
	{ seq: 3, atMs: 11000, kind: 'progress', address: 'azurerm_subnet.app', action: 'create', status: 'running', elapsedSeconds: 10 },
	{ seq: 4, atMs: 14000, kind: 'resource', address: 'azurerm_subnet.app', action: 'create', status: 'complete', elapsedSeconds: 13 },
	{ seq: 5, atMs: 15000, kind: 'resource', address: 'azurerm_linux_web_app.api', action: 'create', status: 'running' },
	{ seq: 6, atMs: 20000, kind: 'resource', address: 'azurerm_linux_web_app.api', action: 'create', status: 'errored' },
	{ seq: 7, atMs: 20001, kind: 'diagnostic', diagnostic: { severity: 'error', summary: 'Operation failed: QuotaExceeded for cores', address: 'azurerm_linux_web_app.api' } },
	{ seq: 8, atMs: 20500, kind: 'stage', stage: 'applying', status: 'failed' },
];

test('resource timings and the structured log come only from reported events', () => {
	const timings = resourceTimings(liveEvents);
	const subnet = timings.get('azurerm_subnet.app')!;
	assert.deepEqual([subnet.status, subnet.startedAtMs, subnet.endedAtMs, subnet.elapsedSeconds], ['complete', 1000, 14000, 13]);
	assert.equal(timings.get('azurerm_linux_web_app.api')!.status, 'errored');
	assert.equal(timings.has('azurerm_linux_virtual_machine.jump[0]'), false, 'nothing for a resource the engine never mentioned');
	const log = logEntries(liveEvents);
	assert.equal(log.length, 8);
	assert.match(log[3].text, /^Created azurerm_subnet\.app after 13 s$/);
	assert.equal(log.filter(e => e.level === 'error').length, 3);
	assert.deepEqual(progressFromEvents(liveEvents).map(r => r.status), ['complete', 'errored']);
});

test('diagnostics keep the engine text apart from suggestions; redaction masks secrets', () => {
	const [view] = diagnosticViews([{ severity: 'error', summary: 'QuotaExceeded: cores', detail: 'subscription 0b1f6471-1bf0-4dda-aec3-111122223333 password=hunter2' }]);
	assert.equal(view.summary, 'QuotaExceeded: cores');
	assert.match(view.suggestion!, /quota/i);
	assert.ok(!view.detail!.includes('hunter2') && !view.detail!.includes('0b1f6471'), view.detail);
	assert.equal(diagnosticViews([{ severity: 'warning', summary: 'Deprecated attribute' }])[0].suggestion, undefined, 'no suggestion on warnings');
	assert.equal(redact('AccountKey=abc123;x'), '[redacted];x');
	assert.equal(redact('token: "eyJabc"'), 'token:[redacted]');
	// Quoted values with spaces, JSON keys and values escaped inside JSON text are masked whole.
	assert.equal(redact('password = "abc def" next'), 'password =[redacted] next');
	assert.equal(redact("sas='a b';x"), 'sas=[redacted];x');
	assert.equal(redact(JSON.stringify({ client_secret: 's3cr3t', ok: 1 })), '{"client_secret":[redacted],"ok":1}');
	const nested = redact(JSON.stringify({ message: 'password = "abc def" here' }));
	assert.ok(!nested.includes('abc') && !nested.includes('def') && nested.includes('here'), nested);
	const exported = buildRunExport({ architectureName: 'A', destroy: false, status: 'failed', target: 'azure: 0b1f6471-1bf0-4dda-aec3-111122223333', operations: [], diagnostics: [], events: [{ seq: 1, atMs: 0, kind: 'diagnostic', diagnostic: { severity: 'error', summary: 'client_secret=abc' } }] });
	const text = JSON.stringify(exported);
	assert.ok(!text.includes('abc"') && !text.includes('0b1f6471'), text);
});

test('stage timeline shows only observed times and the job status', () => {
	const prepared = { ...graphPlan, durationMs: 42000 };
	const planned = stageTimeline({ phase: 'planned', plan: prepared, planStartedAt: 1000, preparedAt: 43000, now: 50000 });
	assert.deepEqual(planned.map(s => s.status), ['done', 'current', 'notRun', 'notRun']);
	assert.equal(planned[0].durationMs, 42000);
	assert.equal(planned[2].startedAt, undefined);
	const failed = parseDeploymentProgress({ deploymentId: 'a'.repeat(32), state: 'failed', durationMs: 20500, startedAtUnixMs: 60000, finishedAtUnixMs: 80500, resources: [{ address: 'x.y', action: 'create', status: 'errored' }], diagnostics: [{ severity: 'error', summary: 'boom' }] })!;
	const done = stageTimeline({ phase: 'finished', plan: prepared, preparedAt: 43000, startedAt: 59000, progress: failed, events: liveEvents, finalState: 'failed', now: 90000 });
	assert.deepEqual(done.map(s => s.status), ['done', 'done', 'failed', 'failed']);
	assert.deepEqual([done[2].startedAt, done[2].endedAt, done[2].durationMs, done[2].errors], [60000, 80500, 20500, 1], 'a failed resource and its diagnostic count once');
	assert.equal(done[1].durationMs, 16000);
	assert.equal(jobStatus('planned'), 'awaitingApproval');
	assert.equal(jobStatus('finished', 'succeeded'), 'completed');
	assert.equal(jobStatus('finished', 'lost'), 'interrupted');
	assert.equal(jobStatus('idle', 'cancelled'), 'cancelled');
	assert.equal(jobStatus('idle'), undefined);
});

test('layout: barycenter sweeps remove avoidable crossings; groups collapse into one node', () => {
	// Two chains a1→b1, a2→b2, sorted so the first ordering would cross them.
	const crossPlan = parsePreparedDeployment({ status: 'ready', deploymentId: 'b'.repeat(32), engine: 'terraform', engineVersion: '1.9', summary: { create: 4 },
		resourceChanges: [
			{ address: 'aws_vpc.a1', actionKind: 'delete' }, { address: 'aws_vpc.a2', actionKind: 'create' },
			{ address: 'aws_subnet.b1', actionKind: 'create' }, { address: 'aws_subnet.b2', actionKind: 'delete' },
		] })!;
	const crossGraph = {
		nodes: ['a1', 'a2'].map(n => ({ id: n, kind: 'resource', resourceType: 'aws_vpc', name: n, label: n })).concat(['b1', 'b2'].map(n => ({ id: n, kind: 'resource', resourceType: 'aws_subnet', name: n, label: n }))),
		edges: [{ fromId: 'b1', toId: 'a1', kind: 'reference' }, { fromId: 'b2', toId: 'a2', kind: 'reference' }],
	};
	const laid = buildPlanGraph(crossPlan, crossGraph, { includeContext: false, phase: 'planned' });
	assert.equal(countCrossings(laid), 0);

	assert.equal(moduleOf('module.net.module.sub.azurerm_subnet.app[0]'), 'module.net.module.sub');
	assert.equal(moduleOf('azurerm_subnet.app'), 'root');
	assert.equal(serviceOf('azurerm_subnet'), 'Network');
	assert.equal(serviceOf('aws_db_instance'), 'Data');
	const grouped = buildPlanGraph(graphPlan, archGraph, { includeContext: true, phase: 'planned', groupBy: 'service', collapsed: new Set(['Network']) });
	const group = grouped.nodes.find(n => n.action === 'group')!;
	assert.equal(group.id, 'group:Network');
	assert.equal(group.members, 3, 'subnet, vnet and the DNS zone of the module');
	assert.ok(grouped.groups.find(g => g.key === 'Network')!.collapsed);
	assert.ok(grouped.edges.every(e => e.source !== e.target), 'no self edges inside a group');
	assert.ok(grouped.edges.some(e => e.source === 'group:Network' && e.target === 'api'));
});

test('plan graph: copies share a node with the state of the worst one, and removed resources are drawn', () => {
	const addresses = [0, 1, 2].map(index => `azurerm_linux_virtual_machine.jump[${index}]`);
	const plan = parsePreparedDeployment({ status: 'ready', deploymentId: 'd'.repeat(32), engine: 'openTofu', engineVersion: '1.13.9', summary: { update: 3, delete: 1 },
		resourceChanges: [...addresses.map(address => ({ address, actionKind: 'update' })), { address: 'azurerm_storage_account.old', actionKind: 'delete' }] })!;
	const progress = { deploymentId: 'd'.repeat(32), state: 'running' as const, durationMs: 1, resources: [
		{ address: addresses[0], action: 'update' as const, status: 'complete' as const }, { address: addresses[1], action: 'update' as const, status: 'errored' as const }], diagnostics: [] };
	const g = buildPlanGraph(plan, archGraph, { includeContext: false, phase: 'running', progress });
	const vm = g.nodes.find(n => n.id === 'vm')!;
	assert.deepEqual([vm.address, vm.addresses, vm.status], ['azurerm_linux_virtual_machine.jump', addresses, 'errored']);
	assert.deepEqual(vm.tally, { total: 3, done: 1, running: 0, failed: 1 });
	assert.ok(addresses.every(address => g.operations.find(op => op.address === address)!.node === 'vm'));
	assert.equal(g.nodes.find(n => n.address === 'azurerm_storage_account.old')!.offCanvas, 'removed');
});

test('plan graph: a large plan is compact, its blocks do not overlap and what is risky always fits', () => {
	const groups = Array.from({ length: 20 }, (_, index) => ({ id: 'g' + index, kind: 'resource', resourceType: 'azurerm_resource_group', name: 'g' + index, label: 'g' + index }));
	const machines = Array.from({ length: 700 }, (_, index) => ({ id: 'm' + index, kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'm' + index, label: 'm' + index }));
	const large = { nodes: [...groups, ...machines], edges: machines.map((machine, index) => ({ fromId: machine.id, toId: 'g' + index % 20, kind: 'reference' })) };
	const plan = (count: number) => parsePreparedDeployment({ status: 'ready', deploymentId: 'e'.repeat(32), engine: 'openTofu', engineVersion: '1.13.9', summary: { create: count },
		resourceChanges: machines.slice(0, count).map((machine, index) => ({ address: `${machine.resourceType}.${machine.name}`, actionKind: index === count - 1 ? 'delete' : 'create' })) })!;
	const g = buildPlanGraph(plan(400), large, { includeContext: true, phase: 'planned' });
	assert.ok(g.compact && g.levels === 0 && g.nodes.length === 420);
	const across = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
	g.lanes.forEach((lane, index) => assert.ok(g.lanes.slice(index + 1).every(other => !across(lane, other)), lane.label));
	const cards = g.nodes.map(node => ({ ...node, width: COMPACT.width, height: COMPACT.height }));
	cards.forEach((card, index) => assert.ok(cards.slice(index + 1).every(other => !across(card, other)), card.id));
	for (const node of cards) {
		const lane = g.lanes.find(item => item.key === node.group)!;
		assert.ok(node.x >= lane.x && node.x + node.width <= lane.x + lane.width && node.y >= lane.y && node.y + node.height <= lane.y + lane.height, node.id);
	}
	const height = Math.max(...g.lanes.map(lane => lane.y + lane.height));
	assert.ok(g.width / height > 1 && g.width / height < 3, 'about the shape of a screen');
	const capped = buildPlanGraph({ ...plan(1), changes: machines.map(({ resourceType, name }, index) => ({ address: `${resourceType}.${name}`, actionKind: index === 699 ? 'delete' : 'create' })) }, large, { includeContext: false, phase: 'planned' });
	assert.equal(capped.nodes.length, MAX_GRAPH_NODES);
	assert.ok(capped.nodes.some(node => node.action === 'delete'));
	assert.equal(capped.operations.filter(op => !op.inGraph).length, 100);
});

test('history keeps events and operations for recent runs and records cancelled plans', () => {
	const reviewed: ReviewedPlan = { plan: graphPlan, architectureId: 'arch', architectureName: 'Arch', preparedAt: 1000 };
	const progress = parseDeploymentProgress({ deploymentId: 'a'.repeat(32), state: 'failed', durationMs: 20500, resources: [], diagnostics: [{ severity: 'error', summary: 'boom' }] })!;
	const run = runFromProgress(reviewed, 2000, 'azure: Dev', progress, 30000, liveEvents);
	assert.equal(run.events!.length, liveEvents.length);
	assert.equal(run.operations!.length, 4);
	const back = parseRunHistory(JSON.parse(JSON.stringify([run])));
	assert.deepEqual(back[0].events, run.events);
	assert.deepEqual(back[0].operations, run.operations);
	const cancelled = cancelledRun({ ...reviewed, plan: { ...graphPlan, deploymentId: 'c'.repeat(32) } }, 'azure: Dev', 5000);
	assert.equal(parseRunHistory([cancelled])[0].state, 'cancelled');
	let history: RunRecord[] = [];
	for (let i = 0; i < MAX_DETAILED_RUNS + 2; i++) { history = recordRun(history, { ...run, id: i.toString(16).padStart(32, '0') }); }
	assert.equal(history.filter(r => r.events).length, MAX_DETAILED_RUNS, 'older runs keep only the summary');
});

test('scope blocks: resource group, nearest container, module, provider; ambiguous stays in the provider block', () => {
	const plan = parsePreparedDeployment({ status: 'ready', deploymentId: 'c'.repeat(32), engine: 'openTofu', engineVersion: '1.13.9', summary: { create: 6 },
		resourceChanges: ['azurerm_resource_group.main', 'azurerm_virtual_network.hub', 'azurerm_subnet.app', 'azurerm_key_vault.kv', 'azurerm_monitor_diagnostic_setting.diag', 'module.dns.azurerm_dns_zone.zone']
			.map(address => ({ address, actionKind: 'create' })) })!;
	const node = (id: string, resourceType: string, name: string) => ({ id, kind: 'resource', resourceType, name, label: name });
	const graph = {
		nodes: [node('rg', 'azurerm_resource_group', 'main'), node('shared', 'azurerm_resource_group', 'shared'), node('vnet', 'azurerm_virtual_network', 'hub'), node('snet', 'azurerm_subnet', 'app'),
			node('kv', 'azurerm_key_vault', 'kv'), node('diag', 'azurerm_monitor_diagnostic_setting', 'diag')],
		edges: [['vnet', 'rg'], ['snet', 'vnet'], ['kv', 'shared'], ['diag', 'vnet'], ['diag', 'kv']].map(([fromId, toId]) => ({ fromId, toId, kind: 'reference' })),
	};
	const g = buildPlanGraph(plan, graph, { includeContext: true, phase: 'planned' });
	const groupOf = (id: string) => g.nodes.find(n => n.id === id)?.group;
	assert.equal(groupOf('rg'), 'scope:rg', 'a resource group is its own block');
	assert.equal(groupOf('vnet'), 'scope:rg', 'direct reference');
	assert.equal(groupOf('snet'), 'scope:rg', 'nearest container through the virtual network');
	assert.equal(groupOf('kv'), 'scope:shared');
	assert.equal(groupOf('diag'), 'provider:azure', 'two containers equally near: no guess');
	assert.equal(groupOf('change:module.dns.azurerm_dns_zone.zone'), 'module.dns', 'a resource inside a module belongs to the module');
	const lanes = new Map(g.lanes.map(l => [l.key, l]));
	assert.equal(lanes.get('scope:rg')!.kind, 'resourceGroup');
	assert.equal(lanes.get('scope:rg')!.label, 'Resource group · main');
	assert.equal(lanes.get('module.dns')!.kind, 'module');
	assert.equal(lanes.get('provider:azure')!.kind, 'provider');
	// Blocks do not overlap and every node sits inside its block.
	const ordered = [...g.lanes].sort((a, b) => a.y - b.y);
	ordered.slice(1).forEach((lane, i) => assert.ok(lane.y >= ordered[i].y + ordered[i].height));
	for (const n of g.nodes) {
		const lane = lanes.get(n.group!)!;
		assert.ok(n.y >= lane.y && n.y < lane.y + lane.height, n.id);
	}

	const collapsed = buildPlanGraph(plan, graph, { includeContext: true, phase: 'planned', collapsed: new Set(['scope:rg']) });
	const summary = collapsed.nodes.find(n => n.id === 'group:scope:rg')!;
	assert.equal(summary.members, 3);
	assert.equal(summary.label, 'Resource group · main');
	assert.ok(collapsed.lanes.find(l => l.key === 'scope:rg')!.collapsed);
});

test('review aids: plan check, risky-change gate, design impact and run stats use only recorded data', async () => {
	const { planCheck, reviewGate, riskyChanges, runStats } = await import('../src/deploy/deploymentCenterModel.ts');
	const { riskImpact } = await import('../src/deploy/deployPlanModel.ts');
	const p = plan();
	assert.equal(planCheck(p).matches, true);
	assert.equal(planCheck(plan({ summary: { create: 3, update: 1, replace: 1, delete: 0 } })).matches, false, 'a list that misses a change is flagged');
	const listed = planCheck(p).listed;
	assert.match(planCheck(plan({ summary: { ...listed, create: listed.create + 200 } })).note!, /^This plan makes \d+ changes and \d+ of them are listed\. Everything it destroys or replaces is listed\.$/);
	assert.match(planCheck(plan({ summary: { ...listed, delete: listed.delete + 1 } })).note!, /Some of what it destroys or replaces is not listed/);
	assert.deepEqual(riskyChanges(p), ['azurerm_linux_virtual_machine.vm']);
	assert.deepEqual(reviewGate(p, new Set()).pending, ['azurerm_linux_virtual_machine.vm']);
	assert.equal(reviewGate(p, new Set(['azurerm_linux_virtual_machine.vm'])).pending.length, 0);
	assert.deepEqual(riskyChanges(plan({ destroy: true })), [], 'destroy plans have their own flow');
	const graph = {
		nodes: [
			{ id: 'vm', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'vm', label: 'vm' },
			{ id: 'ext', kind: 'resource', resourceType: 'azurerm_virtual_machine_extension', name: 'ext', label: 'ext' },
			{ id: 'alert', kind: 'resource', resourceType: 'azurerm_monitor_metric_alert', name: 'cpu', label: 'cpu' },
			{ id: 'vnet', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'main', label: 'main' },
		],
		// reference edges point from the resource that refers to the one it needs
		edges: [{ fromId: 'ext', toId: 'vm', kind: 'reference' }, { fromId: 'alert', toId: 'ext', kind: 'reference' }, { fromId: 'vm', toId: 'vnet', kind: 'reference' }],
	};
	const [impact] = riskImpact(p, graph);
	assert.equal(impact.address, 'azurerm_linux_virtual_machine.vm');
	assert.deepEqual(impact.dependents, ['azurerm_virtual_machine_extension.ext', 'azurerm_monitor_metric_alert.cpu'], 'transitive dependents, not what it needs');
	assert.deepEqual(impact.untouched, impact.dependents);
	const run = (state: RunRecord['state'], startedAt: number, durationMs: number): RunRecord => ({ id: String(startedAt).padStart(32, '0'), architectureId: 'a', architectureName: 'a', kind: 'deploy', state, startedAt, durationMs, engine: 'tofu', add: 0, change: 0, remove: 0, errors: 0, target: '' });
	const stats = runStats([run('succeeded', 1, 60_000), run('failed', 2, 5_000), run('succeeded', 3, 120_000), run('cancelled', 4, 0), run('succeeded', 5, 90_000)]);
	assert.deepEqual({ ...stats }, { runs: 5, succeeded: 3, failed: 1, cancelled: 1, medianMs: 90_000, lastSuccessAt: 5 });
	assert.deepEqual({ ...runStats([]) }, { runs: 0, succeeded: 0, failed: 0, cancelled: 0 });
});

test('the sidebar holds Deploy until each risky change is reviewed', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const base: DeploymentCenterState = { phase: 'planned', architectureId: 'arch', now: 0, history: [], checks: [], reviewed: { plan: plan(), architectureId: 'arch', architectureName: 'web', preparedAt: 0 } };
	const pending = buildDeploymentCenterHtml(base, 'n', 'c');
	assert.match(pending, /data-action="confirm" disabled/);
	assert.match(pending, /1 left to review/);
	assert.match(pending, /data-ack="azurerm_linux_virtual_machine\.vm"/);
	assert.match(pending, /the same number the engine reported/);
	const done = buildDeploymentCenterHtml({ ...base, acknowledged: ['azurerm_linux_virtual_machine.vm'] }, 'n', 'c');
	assert.doesNotMatch(done, /data-action="confirm" disabled/);
	assert.match(done, />Deploy…</);
});

test('target verification readiness distinguishes verified, no account needed and not verified, and blocks unverified cloud runs', () => {
	assert.equal(targetStatusBadge('verified'), 'Verified');
	assert.equal(targetStatusBadge('localOnly'), 'No cloud account needed');
	assert.equal(targetStatusBadge('unresolved'), 'Not verified');
	assert.equal(targetStatusBadge(undefined), 'Not verified');

	const base = { architectureName: 'hub', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: [], unlinkedClouds: [] };
	const unresolvedChecks = readinessChecks({
		...base,
		targetSummary: { status: 'unresolved', destinations: [], blockers: [{ code: 'missingLink', message: 'Link azure.west first.' }] },
	});
	assert.equal(canPlan(unresolvedChecks), false);
	assert.match(unresolvedChecks.find(c => c.id === 'accounts')!.label, /not verified/);

	const localChecks = readinessChecks({
		...base,
		linkedAccountsDisabled: true,
		targetSummary: { status: 'localOnly', destinations: [{ provider: 'local', providerType: 'random', locations: [], status: 'localOnly', blockers: [] }], blockers: [] },
	});
	assert.equal(canPlan(localChecks), true, 'proven local-only roots remain usable even when links are disabled');
	assert.equal(localChecks.find(c => c.id === 'accounts')!.label, 'No cloud account needed');

	const disabledCloudChecks = readinessChecks({
		...base,
		linkedAccountsDisabled: true,
		targetSummary: { status: 'verified', destinations: [{ provider: 'azure', providerType: 'azurerm', locations: ['eastus'], status: 'verified', blockers: [] }], blockers: [] },
	});
	assert.equal(canPlan(disabledCloudChecks), false, 'cloud roots are blocked when linked accounts are disabled');
});

test('groups provider configurations into expandable Deployment Center rows with keyboard actions, varFile picker and focus restoration', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const verification = {
		status: 'unresolved' as const,
		destinations: [
			{
				provider: 'azure', providerType: 'azurerm', alias: 'west', targetName: 'West DR', directoryOrRole: 'tenant …5555',
				locations: ['westus2'], operationCount: 2, sourceFile: 'providers.tf', sourceLine: 4, status: 'verified' as const, blockers: [],
			},
			{
				provider: 'aws', providerType: 'aws', alias: 'dr', locations: ['us-west-2'], sourceFile: 'aws.tf', sourceLine: 10,
				status: 'unresolved' as const,
				blockers: [{ code: 'missingLink', message: 'Cloud target aws.dr is not linked.', sourceFile: 'aws.tf', sourceLine: 10, provider: 'aws', alias: 'dr' }],
			},
		],
		blockers: [{ code: 'missingLink', message: 'Cloud target aws.dr is not linked.', sourceFile: 'aws.tf', sourceLine: 10, provider: 'aws', alias: 'dr' }],
	};
	const groups = groupTargetDestinations(verification);
	assert.deepEqual(groups.map(g => [g.label, g.statusBadge, g.rowId]), [
		['azurerm.west', 'Verified', 'target-row-azurerm-west'],
		['aws.dr', 'Not verified', 'target-row-aws-dr'],
	]);

	const state: DeploymentCenterState = {
		phase: 'idle', architectureId: 'arch', now: 0, history: [],
		checks: readinessChecks({ architectureName: 'hub', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: ['Azure (west): West DR'], unlinkedClouds: ['AWS (dr)'], targetSummary: verification }),
		targetVerification: verification,
		inputSummary: { environment: 'staging', selectedFile: 'west.tfvars', autoFiles: ['terraform.tfvars'] },
		varFiles: [{ file: 'terraform.tfvars', autoLoaded: true }, { file: 'west.tfvars', autoLoaded: false }],
		selectedVarFile: 'west.tfvars',
		focusRowId: 'target-row-aws-dr',
	};
	const html = buildDeploymentCenterHtml(state, 'n0nce', 'vscode-resource:');
	assert.match(html, /<details class="target-row" data-row-id="target-row-azurerm-west"/);
	assert.match(html, /<details class="target-row" data-row-id="target-row-aws-dr" open>/);
	assert.match(html, /data-focus-row="target-row-aws-dr"/);
	assert.match(html, /data-action="openFile" data-file="aws\.tf" data-line="10" data-row-id="target-row-aws-dr"/);
	assert.match(html, /data-action="openCloudAccounts" data-provider="aws" data-row-id="target-row-aws-dr"/);
	assert.match(html, /Values are also read from [\s\S]*terraform\.<wbr>tfvars/);
	assert.match(html, /data-action="selectVarFile"[\s\S]*<option value="west\.tfvars" selected>west<\/option>/);
	assert.match(html, /Verified/);
	assert.match(html, /Not verified/);
	assert.doesNotMatch(html, /local providers only/i);

	assert.deepEqual(parseDeploymentCenterMessage({ type: 'selectVarFile', varFile: 'west.tfvars' }), { type: 'selectVarFile', varFile: 'west.tfvars' });
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'selectVarFile', varFile: '' }), { type: 'selectVarFile' });
	assert.equal(parseDeploymentCenterMessage({ type: 'selectVarFile', varFile: '../secret.tfvars' }), undefined);
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'openFile', file: 'aws.tf', line: 10, rowId: 'target-row-aws-dr' }), { type: 'openFile', file: 'aws.tf', line: 10, rowId: 'target-row-aws-dr' });
	assert.equal(parseDeploymentCenterMessage({ type: 'openFile', file: '../etc/passwd' }), undefined);
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'openCloudAccounts', provider: 'aws', rowId: 'target-row-aws-dr' }), { type: 'openCloudAccounts', provider: 'aws', rowId: 'target-row-aws-dr' });
	assert.equal(parseDeploymentCenterMessage({ type: 'openCloudAccounts', provider: 'oracle' }), undefined);
});

test('local state readiness highlights reuse, blocks conflicts/unattributed/reconciliation, and renders state summary in HTML', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const base = { architectureName: 'hub', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: ['Azure: Dev'], unlinkedClouds: [] };

	const newChecks = readinessChecks({
		...base,
		stateSummary: {
			stateLabel: 'local · workspace default · terraform.tfstate · #1111aaaa',
			workspace: 'default',
			ownershipStatus: 'new',
			stateRevision: 'absent',
			blockers: [],
		},
	});
	assert.equal(canPlan(newChecks), true);
	const newRow = newChecks.find(c => c.id === 'state')!;
	assert.equal(newRow.tone, 'ok');
	assert.match(newRow.label, /Nothing is deployed yet/);
	assert.match(newRow.detail!, /Other environments/i);

	const ownedState = {
		stateLabel: 'local · workspace prod · terraform.tfstate · #2222bbbb',
		workspace: 'prod',
		ownershipStatus: 'owned' as const,
		stateRevision: 'a'.repeat(64),
		blockers: [],
	};
	const ownedChecks = readinessChecks({ ...base, stateSummary: ownedState });
	assert.equal(canPlan(ownedChecks), true, 'owned state reuse warns clearly without blocking planning');
	const ownedRow = ownedChecks.find(c => c.id === 'state')!;
	assert.equal(ownedRow.tone, 'warn');
	assert.match(ownedRow.label, /Updates what is already deployed/);
	assert.match(ownedRow.detail!, /Environment prod\. Other environments .*not touched/);

	for (const [ownershipStatus, code, message, expectedLabel] of [
		['conflict', 'ownershipConflict', 'This local state belongs to a different CloudForge root or project.', /belongs to another architecture/],
		['unattributed', 'unattributedState', 'Existing local state has no verified CloudForge ownership record and cannot be auto-adopted.', /did not create this state/],
		['reconciliationRequired', 'reconciliationRequired', 'Previous deployment on this state did not finish cleanly; reconcile the state before planning or applying again.', /did not finish cleanly/],
		['blocked', 'remoteBackend', 'This architecture declares a remote backend. CloudForge deploys with local state only.', /cannot be used yet/],
	] as const) {
		const blockedChecks = readinessChecks({
			...base,
			stateSummary: {
				stateLabel: ownershipStatus === 'blocked' ? 'unavailable' : 'local · workspace prod · terraform.tfstate · #3333cccc',
				workspace: ownershipStatus === 'blocked' ? 'unresolved' : 'prod',
				ownershipStatus,
				stateRevision: ownershipStatus === 'blocked' ? 'unavailable' : 'b'.repeat(64),
				blockers: [{ code, message }],
			},
		});
		assert.equal(canPlan(blockedChecks), false, `${ownershipStatus} must block planning`);
		const row = blockedChecks.find(c => c.id === 'state')!;
		assert.equal(row.tone, 'block');
		assert.match(row.label, expectedLabel);
		assert.ok(row.detail!.includes(message));
	}

	// Render Target + Reviewed Plan with owned state and check workspace, stateLabel, engine, freshness, and reuse wording.
	const reviewedPlan = plan({ stateSummary: ownedState, expiresInSeconds: 900 });
	const plannedHtml = buildDeploymentCenterHtml({
		phase: 'planned',
		architectureId: 'arch',
		now: 60_000,
		history: [],
		checks: ownedChecks,
		stateSummary: ownedState,
		engineLabel: 'OpenTofu 1.13.9',
		acknowledged: ['azurerm_linux_virtual_machine.vm'],
		reviewed: {
			plan: reviewedPlan,
			architectureId: 'arch',
			architectureName: 'hub',
			preparedAt: 0,
			stateSummary: ownedState,
		},
	}, 'n0nce', 'vscode-resource:');
	assert.match(plannedHtml, /local · workspace prod · terraform\.<wbr>tfstate · #2222bbbb/);
	assert.match(plannedHtml, /OpenTofu 1\.13\.9/);
	assert.match(plannedHtml, /Other environments/i);
	assert.match(plannedHtml, /Reuses existing local state/);
	assert.match(plannedHtml, /Plan valid for 14 min 00 s/);
	assert.match(plannedHtml, /data-action="confirm">Deploy…/);

	// Blocked state escapes HTML, renders blockers, and disables confirm even if a reviewed plan is present.
	const blockedState = {
		stateLabel: 'local · workspace <script> · terraform.tfstate · #4444dddd',
		workspace: 'prod',
		ownershipStatus: 'reconciliationRequired' as const,
		stateRevision: 'c'.repeat(64),
		blockers: [{ code: 'reconciliationRequired', message: 'Reconcile <state> before retrying.' }],
	};
	const blockedHtml = buildDeploymentCenterHtml({
		phase: 'planned',
		architectureId: 'arch',
		now: 0,
		history: [],
		checks: readinessChecks({ ...base, stateSummary: blockedState }),
		stateSummary: blockedState,
		acknowledged: ['azurerm_linux_virtual_machine.vm'],
		reviewed: { plan: plan({ stateSummary: blockedState }), architectureId: 'arch', architectureName: 'hub', preparedAt: 0, stateSummary: blockedState },
	}, 'n0nce', 'vscode-resource:');
	assert.doesNotMatch(blockedHtml, /<script>/);
	assert.match(blockedHtml, /Reconcile &lt;state&gt; before retrying\./);
	assert.match(blockedHtml, /data-action="confirm" disabled/);
});

// ---- Stage 13 Shared Runs (App-Wide) -------------------------------------------------------

test('parseDeploymentCenterMessage validates all 6 coordinator actions and rejects malformed/path-leaking inputs', () => {
	const digest = 'c'.repeat(64);
	assert.equal(parseDeploymentCenterMessage({ type: 'startSharedRun' }), 'startSharedRun');
	assert.equal(parseDeploymentCenterMessage({ type: 'refreshSharedRuns' }), 'refreshSharedRuns');
	assert.equal(parseDeploymentCenterMessage({ type: 'chooseEngine' }), 'chooseEngine');
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'selectSharedRun', runId: 'deployment-run-1' }), { type: 'selectSharedRun', runId: 'deployment-run-1' });
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'loadMoreSharedOps', runId: 'deployment-run-1', cursor: 'operation-cursor-1' }), { type: 'loadMoreSharedOps', runId: 'deployment-run-1', cursor: 'operation-cursor-1' });
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'approveSharedRun', runId: 'deployment-run-1', planDigest: digest }), { type: 'approveSharedRun', runId: 'deployment-run-1', planDigest: digest });
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'cancelSharedRun', runId: 'deployment-run-1' }), { type: 'cancelSharedRun', runId: 'deployment-run-1' });

	assert.equal(parseDeploymentCenterMessage({ type: 'selectSharedRun', runId: '' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'selectSharedRun', runId: 'C:\\Windows\\run' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'loadMoreSharedOps', runId: 'deployment-run-1', cursor: '../bad' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'approveSharedRun', runId: 'deployment-run-1', planDigest: 'short' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'approveSharedRun', runId: 'deployment-run-1', planDigest: 'C'.repeat(64) }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'cancelSharedRun', runId: 'bad\nrun' }), undefined);
});

test('Shared Runs renders cross-window list, duplicate-apply block, revision drift, paginated plan review, active progress, and reconciliation warnings', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const revCaptured = 'a'.repeat(64);
	const revLive = 'd'.repeat(64);
	const digest = 'c'.repeat(64);
	const readyChecks = readinessChecks({ architectureName: 'sandbox', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: ['Azure: Dev'], unlinkedClouds: [] });

	// 1. Plan review (awaitingApproval) + duplicate-apply disabling + captured-vs-live drift + paginated operations
	const reviewHtml = buildDeploymentCenterHtml({
		phase: 'idle',
		architectureId: 'architecture-1',
		now: Date.parse('2026-12-01T10:02:00Z'),
		history: [],
		checks: readyChecks,
		coordinator: {
			currentSourceRevision: revLive,
			runs: [
				{
					type: 'run',
					runId: 'deployment-run-1',
					architectureId: 'architecture-1',
					displayName: 'sandbox',
					status: 'awaitingApproval',
					createdAt: '2026-12-01T10:00:00Z',
					updatedAt: '2026-12-01T10:00:05Z',
				},
				{
					type: 'run',
					runId: 'deployment-run-2',
					architectureId: 'architecture-other',
					displayName: 'network-<other>',
					status: 'applying',
					createdAt: '2026-12-01T10:01:00Z',
					updatedAt: '2026-12-01T10:01:30Z',
				},
			],
			selectedRun: {
				runId: 'deployment-run-1',
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				sourceRevision: revCaptured,
				capturedInputDigest: 'b'.repeat(64),
				status: 'awaitingApproval',
				cancelRequested: false,
				stage: 'planning',
				target: {
					terraformWorkspace: 'default',
					variableFiles: ['environments/dev.tfvars'],
					cloudProviders: [{ provider: 'azure', alias: 'west' }],
				},
				engine: { name: 'terraform', version: '1.10.0' },
				createdAt: '2026-12-01T10:00:00Z',
				updatedAt: '2026-12-01T10:00:05Z',
				plan: {
					planDigest: digest,
					capturedInputDigest: 'b'.repeat(64),
					summary: { create: 2, update: 1, replace: 0, delete: 1, read: 0, noOp: 0, total: 4 },
				},
			},
			operations: [
				{
					resourceRef: 'resource-ref-1',
					type: 'azurerm_resource_group',
					label: 'sandbox',
					action: 'create',
					changedAttributePaths: ['location', 'name'],
					hasSensitiveAttributes: true,
					status: 'planned',
				},
			],
			nextOperationCursor: 'operation-cursor-1',
			events: [],
		},
	}, 'n0nce', 'vscode-resource:');

	assert.match(reviewHtml, /Shared runs/);
	assert.match(reviewHtml, /data-action="startSharedRun" disabled/, 'duplicate apply must disable Start shared run');
	assert.match(reviewHtml, /Open active run \(awaitingApproval\)/);
	assert.match(reviewHtml, /network-&lt;other&gt;/, 'escapes cross-window run displayName');
	assert.match(reviewHtml, /Workspace changed after capture/);
	assert.match(reviewHtml, /newer edits will apply in a later run/);
	assert.match(reviewHtml, /Proposed plan, not deployed state/);
	assert.match(reviewHtml, /environments\/dev\.tfvars/);
	assert.match(reviewHtml, /azure \(west\)/);
	assert.match(reviewHtml, /Terraform 1\.10\.0/);
	assert.match(reviewHtml, new RegExp(digest.slice(0, 12)));
	assert.match(reviewHtml, /data-action="loadMoreSharedOps" data-run-id="deployment-run-1" data-cursor="operation-cursor-1"/);
	assert.match(reviewHtml, new RegExp(`data-action="approveSharedRun" data-run-id="deployment-run-1" data-plan-digest="${digest}"`));
	assert.match(reviewHtml, /Sensitive/);

	// 2. Active apply progress: indeterminate spinner, no made-up ETA/percentage, non-rollback notice, event timeline
	const applyingHtml = buildDeploymentCenterHtml({
		phase: 'idle',
		architectureId: 'architecture-1',
		now: Date.parse('2026-12-01T10:02:00Z'),
		history: [],
		checks: readyChecks,
		coordinator: {
			runs: [
				{
					type: 'run',
					runId: 'deployment-run-1',
					architectureId: 'architecture-1',
					displayName: 'sandbox',
					status: 'applying',
					createdAt: '2026-12-01T10:00:00Z',
					updatedAt: '2026-12-01T10:00:09Z',
				},
			],
			selectedRun: {
				runId: 'deployment-run-1',
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				sourceRevision: revCaptured,
				status: 'applying',
				cancelRequested: false,
				stage: 'applying',
				target: { terraformWorkspace: 'default', variableFiles: [], cloudProviders: [{ provider: 'azure' }] },
				engine: { name: 'terraform', version: '1.10.0' },
				createdAt: '2026-12-01T10:00:00Z',
				updatedAt: '2026-12-01T10:00:09Z',
			},
			operations: [
				{ resourceRef: 'resource-ref-1', type: 'azurerm_resource_group', label: 'rg', action: 'create', changedAttributePaths: ['name'], hasSensitiveAttributes: false, status: 'applied' },
				{ resourceRef: 'resource-ref-2', type: 'azurerm_storage_account', label: 'st', action: 'create', changedAttributePaths: ['sku'], hasSensitiveAttributes: false, status: 'active' },
				{ resourceRef: 'resource-ref-3', type: 'azurerm_subnet', label: 'sub', action: 'create', changedAttributePaths: [], hasSensitiveAttributes: false, status: 'queued' },
			],
			events: [
				{ sequence: 1, kind: 'stageChanged', stage: 'applying', status: 'applying', at: '2026-12-01T10:00:06Z' },
				{ sequence: 2, kind: 'operationChanged', resourceRef: 'resource-ref-1', operationStatus: 'applied', at: '2026-12-01T10:00:09Z' },
			],
		},
	}, 'n0nce', 'vscode-resource:');

	assert.match(applyingHtml, /Stage: applying \(in progress\)/);
	assert.match(applyingHtml, /class="spinner"/);
	assert.match(applyingHtml, /Cancellation does not roll back already-applied resources/);
	assert.match(applyingHtml, /data-action="cancelSharedRun" data-run-id="deployment-run-1"/);
	assert.match(applyingHtml, /op-applied">Applied</);
	assert.match(applyingHtml, /op-active">Active</);
	assert.match(applyingHtml, /op-queued">Queued</);
	const applyingMain = applyingHtml.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? '';
	assert.doesNotMatch(applyingMain, /\bETA\b|\d+%/);
	assert.match(applyingHtml, /#2 · operationChanged · resource-ref-1 · applied/);

	// 3. Interrupted terminal run shows reconciliation warning
	const interruptedHtml = buildDeploymentCenterHtml({
		phase: 'idle',
		architectureId: 'architecture-1',
		now: Date.parse('2026-12-01T10:05:00Z'),
		history: [],
		checks: readyChecks,
		coordinator: {
			runs: [
				{
					type: 'run',
					runId: 'deployment-run-1',
					architectureId: 'architecture-1',
					displayName: 'sandbox',
					status: 'interrupted',
					createdAt: '2026-12-01T10:00:00Z',
					updatedAt: '2026-12-01T10:01:00Z',
				},
			],
			selectedRun: {
				runId: 'deployment-run-1',
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				sourceRevision: revCaptured,
				status: 'interrupted',
				cancelRequested: true,
				stage: 'applying',
				target: { terraformWorkspace: 'default', variableFiles: [], cloudProviders: [] },
				createdAt: '2026-12-01T10:00:00Z',
				updatedAt: '2026-12-01T10:01:00Z',
			},
			operations: [],
			events: [],
		},
	}, 'n0nce', 'vscode-resource:');

	assert.match(interruptedHtml, /Reconciliation required \(interrupted\)/);
	assert.match(interruptedHtml, /Cancellation does not roll back already-applied resources/);
	assert.match(interruptedHtml, /data-action="startSharedRun">Start shared run/, 'terminal run no longer blocks starting a new run');
	assert.match(interruptedHtml, /data-action="closeSharedRun">Close/);
	assert.doesNotMatch(interruptedHtml, /shared-run-item"/, 'a finished run is in the run history, not in the panel');
});

test('the panel keeps past runs out and leads to the run history', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const shared = { type: 'run', runId: 'deployment-run-2', architectureId: 'a', displayName: 'NEXT Project', status: 'succeeded', createdAt: '2026-12-21T10:00:00Z', updatedAt: '2026-12-21T10:01:00Z' } as const;
	const html = buildDeploymentCenterHtml({ phase: 'idle', now: Date.parse('2026-12-26T10:00:00Z'), history: [], checks: [], coordinator: { runs: [shared], operations: [], events: [] } } as unknown as DeploymentCenterState, 'n0nce', 'vscode-resource:');
	assert.doesNotMatch(html, /NEXT Project/);
	assert.match(html, /data-action="history"[^>]*>Run history \(1\)/);
	assert.match(html, /<details data-keep="shared"><summary>Shared runs<\/summary>/, 'closed while nothing is going on');
	assert.equal(parseDeploymentCenterMessage({ type: 'history' }), 'history');
});

// ---- Stage 13 Shared Batches ---------------------------------------------------------------

test('parseDeploymentCenterMessage validates batch actions and rejects self-dependency, unknown dependency, duplicates, and cycles', () => {
	assert.deepEqual(
		parseDeploymentCenterMessage({ type: 'selectSharedBatch', batchId: 'deployment-batch-1' }),
		{ type: 'selectSharedBatch', batchId: 'deployment-batch-1' },
	);
	assert.deepEqual(
		parseDeploymentCenterMessage({ type: 'cancelSharedBatch', batchId: 'deployment-batch-1' }),
		{ type: 'cancelSharedBatch', batchId: 'deployment-batch-1' },
	);
	assert.deepEqual(
		parseDeploymentCenterMessage({
			type: 'startSharedBatch',
			children: [
				{ architectureId: 'arch-network' },
				{ architectureId: 'arch-app', dependsOn: 'arch-network' },
			],
		}),
		{
			type: 'startSharedBatch',
			children: [
				{ architectureId: 'arch-network' },
				{ architectureId: 'arch-app', dependsOn: 'arch-network' },
			],
		},
	);

	// Reject malformed ids and invalid batch graphs
	assert.equal(parseDeploymentCenterMessage({ type: 'selectSharedBatch', batchId: '' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'selectSharedBatch', batchId: 'C:\\Windows\\batch' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'cancelSharedBatch', batchId: '../bad' }), undefined);
	assert.equal(parseDeploymentCenterMessage({ type: 'startSharedBatch', children: [] }), undefined);
	assert.equal(parseDeploymentCenterMessage({
		type: 'startSharedBatch',
		children: [{ architectureId: 'arch-a', dependsOn: 'arch-a' }],
	}), undefined, 'rejects self-dependency');
	assert.equal(parseDeploymentCenterMessage({
		type: 'startSharedBatch',
		children: [{ architectureId: 'arch-a', dependsOn: 'arch-missing' }],
	}), undefined, 'rejects unknown dependency');
	assert.equal(parseDeploymentCenterMessage({
		type: 'startSharedBatch',
		children: [{ architectureId: 'arch-a' }, { architectureId: 'arch-a' }],
	}), undefined, 'rejects duplicate architectures');
	assert.equal(parseDeploymentCenterMessage({
		type: 'startSharedBatch',
		children: [
			{ architectureId: 'arch-a', dependsOn: 'arch-b' },
			{ architectureId: 'arch-b', dependsOn: 'arch-a' },
		],
	}), undefined, 'rejects dependency cycle');
});

test('Shared Runs renders batch list entries, collapsible batch composer, selected batch detail with blockers/dependsOn/per-child open buttons, and cancel non-rollback notice', async () => {
	const { buildDeploymentCenterHtml } = await import('../src/deploy/deploymentCenterHtml.ts');
	const readyChecks = readinessChecks({ architectureName: 'network', saveInFlight: false, canvasUnsaved: false, editorsUnsaved: false, linkedAccounts: ['Azure: Dev'], unlinkedClouds: [] });

	const html = buildDeploymentCenterHtml({
		phase: 'idle',
		architectureId: 'arch-network',
		now: Date.parse('2026-12-01T11:01:00Z'),
		history: [],
		checks: readyChecks,
		coordinator: {
			runs: [],
			batches: [
				{
					type: 'batch',
					batchId: 'deployment-batch-1',
					status: 'running',
					createdAt: '2026-12-01T11:00:00Z',
					updatedAt: '2026-12-01T11:00:05Z',
					children: [
						{ childKey: 'network', runId: 'deployment-run-network', architectureId: 'arch-network', displayName: 'network', status: 'succeeded' },
						{ childKey: 'application', runId: 'deployment-run-application', architectureId: 'arch-app', displayName: 'app-<prod>', status: 'queued' },
					],
				},
			],
			batchArchitectures: [
				{ architectureId: 'arch-network', displayName: 'network' },
				{ architectureId: 'arch-app', displayName: 'application' },
			],
			selectedBatch: {
				batchId: 'deployment-batch-1',
				status: 'running',
				cancelRequested: false,
				createdAt: '2026-12-01T11:00:00Z',
				updatedAt: '2026-12-01T11:00:05Z',
				children: [
					{
						childKey: 'network',
						runId: 'deployment-run-network',
						architectureId: 'arch-network',
						displayName: 'network',
						status: 'succeeded',
						dependsOn: [],
						blockers: [],
					},
					{
						childKey: 'application',
						runId: 'deployment-run-application',
						architectureId: 'arch-app',
						displayName: 'app-<prod>',
						status: 'queued',
						dependsOn: ['network'],
						blockers: ['WAITING_ON_DEPENDENCY'],
					},
				],
			},
			selectedBatchEvents: [
				{ sequence: 41, kind: 'childStateChanged', runId: 'deployment-run-application', status: 'applying', at: '2026-12-01T11:00:05Z' },
			],
			selectedBatchCursorGap: true,
			operations: [],
			events: [],
		},
	}, 'n0nce', 'vscode-resource:');

	// Batch list entry & HTML escaping
	assert.match(html, /Batch · 2 architectures/);
	assert.match(html, /data-action="selectSharedBatch" data-batch-id="deployment-batch-1"/);
	assert.match(html, /app-&lt;prod&gt;/);
	assert.doesNotMatch(html, /app-<prod>/);

	// Collapsible batch composer (closed by default) + explicit per-child approval wording
	assert.match(html, /<details class="batch-composer"><summary>Start architecture batch/);
	assert.match(html, /Dependent architectures plan only after prerequisites succeed\. Each architecture requires its own exact-plan approval — there is no batch-level approval\./);
	assert.match(html, /data-action="startSharedBatch">Start shared batch/);

	// Selected batch detail: per-child approval reminder, cancel button + non-rollback notice, dependsOn, blockers, Open run / review plan buttons, activity events
	assert.match(html, /Cancellation stops queued and active work and does not roll back already-applied resources/);
	assert.match(html, /data-action="cancelSharedBatch" data-batch-id="deployment-batch-1">Cancel Batch/);
	assert.match(html, /Depends on:[\s\S]*network/);
	assert.match(html, /WAITING_ON_DEPENDENCY/);
	assert.match(html, /data-action="selectSharedRun" data-run-id="deployment-run-network">Open run \/ review plan/);
	assert.match(html, /data-action="selectSharedRun" data-run-id="deployment-run-application">Open run \/ review plan/);
	assert.match(html, /#41 · childStateChanged · deployment-run-application · status=applying/);
	assert.match(html, /Earlier events were pruned; batch state was resynchronized/);
});

test('stored runs hold masked error text, including runs saved before masking', () => {
	const leak = { severity: 'error' as const, summary: 'Login failed: password="hunter2 secret"', detail: 'subscription 11111111-2222-3333-4444-555555555555' };
	const reviewed: ReviewedPlan = { plan: plan(), architectureId: 'arch', architectureName: 'web', preparedAt: 0 };
	const progress = parseDeploymentProgress({ deploymentId: id, state: 'failed', durationMs: 5, resources: [], diagnostics: [leak] })!;
	const event = { seq: 1, atMs: 1, kind: 'diagnostic', diagnostic: leak } as DeploymentEvent;
	const run = runFromProgress(reviewed, 5, 'azure: EXN-Dev', progress, 99, [event]);
	const old = parseRunHistory(JSON.parse(JSON.stringify([{ ...run, events: [event], diagnostics: [leak] }])));
	for (const stored of [run, old[0]]) {
		assert.doesNotMatch(JSON.stringify(stored), /hunter2|11111111-2222/);
		assert.match(stored.diagnostics![0].summary, /^Login failed: password=\[redacted\]/);
		assert.equal(stored.events!.length, 1);
	}
});

test('a run stays visible after the service mints a new architecture id', () => {
	const run: RunRecord = { id, architectureId: 'old-id', architectureName: 'az104-vm4-1', kind: 'deploy', state: 'failed', startedAt: 1, durationMs: 2, engine: 'terraform', add: 3, change: 0, remove: 0, errors: 1, target: 'azure: EXN-Dev' };
	const other: RunRecord = { ...run, id: 'b'.repeat(32), architectureId: 'other', architectureName: 'other-arch' };
	const visible = runsForArchitecture([run, other], { architectureId: 'new-id', architectureName: 'az104-vm4-1' });
	assert.deepEqual(visible.map(item => item.id), [id]);
	assert.deepEqual(runsForArchitecture([run], { architectureId: 'old-id' }).map(item => item.id), [id]);
});

test('removing one run is optional and leaves the others', () => {
	const keep: RunRecord = { id, architectureId: 'a', architectureName: 'web', kind: 'deploy', state: 'succeeded', startedAt: 1, durationMs: 2, engine: '', add: 0, change: 0, remove: 0, errors: 0, target: '' };
	const drop: RunRecord = { ...keep, id: 'b'.repeat(32), state: 'failed' };
	assert.deepEqual(forgetRun([keep, drop], drop.id).map(item => item.id), [id]);
	assert.equal(forgetRun([keep], 'missing').length, 1);
});

test('deleting an architecture removes its runs, including ones stored under an older id', () => {
	const gone: RunRecord = { id, architectureId: 'old-id', architectureName: 'web', kind: 'deploy', state: 'failed', startedAt: 1, durationMs: 2, engine: '', add: 0, change: 0, remove: 0, errors: 1, target: '' };
	const stays: RunRecord = { ...gone, id: 'b'.repeat(32), architectureId: 'other', architectureName: 'api' };
	const left = forgetArchitectureRuns([gone, stays], { architectureId: 'new-id', architectureName: 'web' });
	assert.deepEqual(left.map(item => item.architectureName), ['api']);
});

test('renaming an architecture keeps its deployment runs under the new name', () => {
	const run: RunRecord = { id, architectureId: 'a', architectureName: 'old', kind: 'deploy', state: 'failed', startedAt: 1, durationMs: 2, engine: '', add: 0, change: 0, remove: 0, errors: 0, target: '' };
	assert.equal(renameArchitectureRuns([run], 'old', 'new')[0].architectureName, 'new');
	assert.equal(renameArchitectureRuns([run], 'other', 'new')[0].architectureName, 'old');
});

test('a window that closed during an apply still keeps a lost run', () => {
	const saved = { workspaceId: 'w', startedAt: 1_000, reviewed: { architectureId: 'arch', architectureName: 'web', plan: { deploymentId: id, destroy: false } } };
	const lost = lostRunFromSavedActive(saved, 5_000);
	assert.equal(lost?.state, 'lost');
	assert.equal(lost?.architectureName, 'web');
	assert.equal(lost?.durationMs, 4_000);
	assert.equal(lostRunFromSavedActive({ reviewed: {} }, 1), undefined);
});

test('a failed plan is kept, and a new plan waits until the apply that holds the lock has finished', () => {
	const failed = failedPlanRun({ id, architectureId: 'arch', architectureName: 'web', destroy: false, startedAt: 10, now: 40, summary: 'Virtual machine size is not available' });
	assert.equal(failed.state, 'failed');
	assert.equal(failed.diagnostics?.[0]?.summary, 'Virtual machine size is not available');
	assert.equal(planMayStart('running'), false);
	assert.equal(planMayStart('finished'), true);
	assert.match(applyLockNotice('running') ?? '', /state lock/);
	assert.match(applyLockNotice('finished', 'failed') ?? '', /Plan again/);
	assert.equal(applyLockNotice('finished', 'completed'), undefined);
	assert.deepEqual(parseDeploymentCenterMessage({ type: 'forgetRun', runId: id }), { type: 'forgetRun', runId: id });
	assert.equal(parseDeploymentCenterMessage({ type: 'forgetRun', runId: 'nope' }), undefined);
});
