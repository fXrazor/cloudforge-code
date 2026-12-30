/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GuidedFlow } from '../src/aiStudio/guidedFlow.ts';
import { nativeModels } from '../src/aiStudio/nativeModels.ts';
import { localContexts, OrcaRun, roles } from '../src/aiStudio/orca.ts';

const context = { id: 'local::sample', path: 'private workspace' };

function runtime() {
	const calls: string[][] = [];
	const tasks: { id: string; status: string }[] = [];
	const cli = async (args: string[]): Promise<Record<string, unknown>> => {
		calls.push(args);
		const value = (key: string) => args[args.indexOf(key) + 1];
		switch (args[1]) {
			case 'create': return { terminal: { handle: 'term_1234', worktreeId: context.id } };
			case 'close': return { close: { handle: 'term_1234', ptyKilled: true } };
			case 'run-create': return { runId: 'run_1234' };
			case 'task-create': {
				const previous = tasks.at(-1);
				if (previous) { assert.equal(value('--deps'), JSON.stringify([previous.id])); }
				const task = { id: 'task_123' + tasks.length, status: previous ? 'pending' : 'ready' };
				tasks.push(task);
				return { taskId: task.id, status: task.status };
			}
			case 'task-list': return { tasks: tasks.filter(t => t.status === 'ready'), runId: 'run_1234' };
			case 'task-update': {
				const i = tasks.findIndex(t => t.id === value('--id'));
				const task = tasks[i];
				task.status = value('--status');
				if (task.status === 'completed' && tasks[i+1]) { tasks[i+1].status = 'ready'; }
				return { taskId: task.id, status: task.status };
			}
			default: throw new Error('unexpected command');
		}
	};
	return { cli, tasks, calls };
}

test('only active local contexts are selectable and offline runtime does not fall back', async () => {
	const local = { ...context, hostId: 'local' };
	assert.deepEqual(await localContexts(async () => ({ worktrees: [local, { ...local, hostId: 'remote' }, { ...local, isArchived: true }] })), [context]);
	await assert.rejects(localContexts(async () => { throw new Error('offline'); }), /Open CloudForge Agents.*No run was started/);
});

test('Orca releases roles in order, receives no prompts and closes the owned terminal once', async () => {
	const { cli, calls, tasks } = runtime();
	const run = new OrcaRun(cli);
	const { signal } = new AbortController();
	await run.start(context, signal);
	await assert.rejects(run.ready('Builder', signal), /expected/);
	for (const role of roles) {
		await run.ready(role, signal);
		await run.complete(role, signal);
	}
	await run.close();
	await run.close();
	assert.ok(tasks.every(t => t.status === 'completed'));
	assert.equal(calls.filter(a => a[1] === 'close').length, 1);
	assert.equal(calls.at(-1)?.at(-1), 'term_1234');
	assert.deepEqual(calls.filter(a => a[1] === 'task-create').map(a => a[a.indexOf('--spec')+1]), roles);
	assert.ok(!JSON.stringify(calls).includes(context.path));
});

test('cancellation and an ambiguous ready list block provider dispatch', async () => {
	const { cli, tasks } = runtime();
	const run = new OrcaRun(cli);
	const controller = new AbortController();
	await run.start(context, controller.signal);
	tasks[1].status = 'ready';
	await assert.rejects(run.ready('Planner', controller.signal), /expected/);
	controller.abort();
	await assert.rejects(run.complete('Planner', controller.signal), /abort/i);
	await run.close();
	assert.ok(tasks.every(t => t.status === 'failed'));
});

test('unknown task mutation is never replayed and cleanup failure is visible', async () => {
	const { cli, calls } = runtime();
	const run = new OrcaRun(async args => {
		const result = await cli(args);
		if (args[1] === 'task-update') { throw new Error('unknown result'); }
		return result;
	});
	const { signal } = new AbortController();
	await run.start(context, signal);
	await assert.rejects(run.complete('Planner', signal), /unknown/);
	await assert.rejects(run.close(), /unfinished/);
	assert.equal(calls.filter(a => a[1] === 'task-update').length, 1);
	assert.equal(calls.at(-1)?.[1], 'close');
});

for (const failure of ['provider', 'stale', 'rejected', 'offline']) {
	test('guided Orca stops on ' + failure + ' without falling back or writing', async () => {
		const { cli, tasks, calls } = runtime();
		const graph = { workspaceId: 'w', architectureId: 'a', sourceRevision: '1'.repeat(64), nodes: [] };
		const providers: string[] = [];
		const service: string[] = [];
		const flow = new GuidedFlow({
			getGraph: () => graph, architectureName: () => 'Example',
			callService: async (method: string) => {
				if (method === 'agentArchitectureBrief') { return { ok: true, value: { sourceRevision: graph.sourceRevision } }; }
				service.push(method);
				return { ok: true, value: { block: { requiredArguments: [{ name: 'location' }] } } };
			}
		} as never, () => 'Codex', async prompt => {
			if (prompt.startsWith('Reply')) { return 'OK'; }
			if (prompt.startsWith('Ask')) { return '{"question":"Where?","why":"Region","choices":["East US"]}'; }
			throw new Error('Unexpected fallback');
		}, () => {}, undefined, {
			current: () => nativeModels[1], models: nativeModels,
			pick: async choices => choices[0],
			cli: async args => {
				if (args[0] === 'worktree') { return { worktrees: [{ ...context, hostId: 'local' }] }; }
				if (failure === 'offline') { throw new Error('offline'); }
				return cli(args);
			},
			request: async (provider, prompt) => {
				if (prompt.startsWith('Reply')) { return 'OK'; }
				providers.push(provider.command);
				if (failure === 'provider') { throw new Error('provider failed'); }
				if (failure === 'stale') { graph.sourceRevision = '2'.repeat(64); }
				if (prompt.includes('architecture planner')) { return '{"addresses":["azurerm_resource_group.lab"]}'; }
				if (prompt.includes('independent architecture reviewer')) {
					return '{"complete":false,"reason":"Missing constraint"}';
				}
				return JSON.stringify({ title: 'Lab', summary: 'Test', assumptions: [],
					files: [{ fileName: 'guided.tf', contents: 'resource "azurerm_resource_group" "lab" {}' }],
					resources: [{ address: 'azurerm_resource_group.lab', why: 'Isolate', tradeoff: 'More groups', dependsOn: [] }] });
			}
		});
		await flow.action('test');
		await flow.send('Create a secret-example group');
		await flow.send('East US');
		await flow.action('confirm');
		await flow.action('orca');
		await flow.action('role', 'Reviewer');
		assert.match(flow.html(), /Share and run with CloudForge Agents/);
		await flow.action('team');
		assert.deepEqual(providers, failure === 'offline' ? [] : failure === 'rejected' ? ['codex', 'codex', 'claude'] : ['codex']);
		assert.deepEqual(service, failure === 'rejected' ? ['agentDescribeSchema'] : []);
		assert.ok(tasks.every(t => ['completed', 'failed'].includes(t.status)));
		assert.doesNotMatch(JSON.stringify(calls), /secret-example|East US|azurerm/);
		assert.doesNotMatch(flow.html(), /Confirm and send|Unexpected fallback/);
		assert.match(flow.html(), /role="alert"/);
	});
}

test('a dropped selection rechecks only the original IDs and refuses a different saved revision', async () => {
	const graph = { workspaceId: 'w', architectureId: 'a', sourceRevision: '1'.repeat(64), nodes: [] };
	const methods: string[] = [];
	let listed = false;
	const flow = new GuidedFlow({
		getGraph: () => graph, architectureName: () => 'Example',
		callService: async (method: string, params: unknown) => {
			methods.push(method);
			assert.deepEqual(params, { workspaceId: 'w', architectureId: 'a' });
			if (methods.length === 1) { return { ok: false, error: { code: 'INVALID_STATE' } }; }
			return { ok: true, value: { sourceRevision: '2'.repeat(64) } };
		}
	} as never, () => 'Codex', async prompt => prompt.startsWith('Reply') ? 'OK' : '{"question":"Where?","why":"Region","choices":["East US"]}', () => {}, undefined, {
		current: () => nativeModels[1], models: nativeModels,
		pick: async () => undefined,
		cli: async () => { listed = true; return {}; },
		request: async () => assert.fail('No role should be called')
	});
	await flow.action('test');
	await flow.send('New group');
	await flow.send('East US');
	await flow.action('confirm');
	await flow.action('orca');
	assert.deepEqual(methods, ['agentArchitectureBrief', 'selectArchitecture', 'agentArchitectureBrief']);
	assert.equal(listed, false);
	assert.match(flow.html(), /Refresh the architecture/);
});
