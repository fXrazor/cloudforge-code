/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GuidedFlow } from '../src/aiStudio/guidedFlow.ts';
import {
	latestRanges,
	matchesTarget,
	scopeKey,
	sameModels,
	parseQuestion,
	parseDesign,
	reviewReady,
	editQueue
} from '../src/aiStudio/guidedDesign.ts';

test('workspace, architecture and revision isolate each session', () => {
	const scope = { workspaceId: 'a', architectureId: 'b', sourceRevision: '1' };
	for (const key of Object.keys(scope)) assert.notEqual(scopeKey(scope), scopeKey({ ...scope, [key]: 'other' }));
	assert.notEqual(scopeKey(), scopeKey(scope));
	assert.equal(sameModels(['a', 'b'], ['b', 'a']), true);
	assert.equal(sameModels(['a'], ['b']), false);
});
test('a model cannot bypass refinement or insert architecture as a question', () => {
	assert.equal(parseQuestion('Try a database'), undefined);
	assert.equal(
		parseQuestion(JSON.stringify({ question: 'Who signs in?', why: 'Access', choices: ['technical detail '.repeat(20)] })),
		undefined
	);
	const block = '\x60\x60\x60json\n{"question":"Who signs in?","why":"Access","choices":[]}\n\x60\x60\x60';
	assert.ok(parseQuestion(block + '\nNote about the answer.'));
	assert.equal(parseQuestion(block + '\n' + block), undefined);
	assert.ok(
		parseQuestion(
			'Here is the JSON response:\n\x60\x60\x60json\n{"question":"Who signs in?","why":"Controls access","choices":[]}\n\x60\x60\x60'
		)
	);
	assert.equal(parseQuestion('{"ready":true}'), undefined);
	assert.equal(parseQuestion('{"question":"Who signs in?","why":"Controls access","choices":["Staff","Customers"]}')?.choices.length, 2);
});
test('design requires a safe file, rationale and known relationship endpoints', () => {
	const file = { fileName: 'site.tf', contents: 'resource "azurerm_resource_group" "site" {}' };
	const node = { address: 'azurerm_resource_group.site', why: 'Groups the site', tradeoff: 'One lifecycle', dependsOn: [] };
	const proposal = { title: 'Site', summary: 'One group', files: [file], resources: [node], assumptions: [] };
	assert.ok(parseDesign(JSON.stringify(proposal), []));
	const multiline = JSON.stringify(proposal).replace(JSON.stringify(file.contents), '"""' + file.contents + '"""');
	assert.equal(parseDesign(multiline, [])?.files[0].contents, file.contents);
	const code = 'resource "test" "site" {\n  name = "test"\n}';
	const raw = JSON.stringify({ ...proposal, files: [{ ...file, contents: code }] }).replaceAll('\\n', '\n');
	assert.equal(parseDesign(raw, [])?.files[0].contents, code);
	for (const invalid of [
		{ files: [{ ...file, fileName: '../x.tf' }] },
		{ resources: [{ ...node, why: '' }] },
		{ resources: [{ ...node, why: 'requirement and reason' }] },
		{ resources: [{ ...node, tradeoff: 'alternative and trade-off' }] },
		{ resources: [{ ...node, dependsOn: ['unknown.node'] }] },
		{ resources: [node, node] }
	])
		assert.equal(parseDesign(JSON.stringify({ ...proposal, ...invalid }), []), undefined);
});
test('missing, skipped, stale or failed checks block submission', () => {
	const result = {
		passed: true,
		stale: false,
		errorCount: 0,
		liveSourceRevision: 'rev',
		checks: ['files', 'syntax', 'secrets', 'duplicates', 'references', 'schema'].map((id) => ({ id, status: 'pass' }))
	};
	assert.equal(reviewReady(result, 'rev'), true);
	for (const bad of [
		{ stale: true },
		{ checks: result.checks.map((c) => ({ ...c, note: c.id === 'schema' ? 'No imported provider schema' : undefined })) },
		{ checks: [] },
		{ checks: [{ status: 'skipped' }] },
		{ errorCount: 1 },
		{ liveSourceRevision: 'old' }
	])
		assert.equal(reviewReady({ ...result, ...bad }, 'rev'), false);
});
test('queue edits preserve ordering and ignore unknown positions', () => {
	assert.deepEqual(editQueue(['a', 'b'], 1, 'up'), ['b', 'a']);
	assert.deepEqual(editQueue(['a', 'b'], 0, 'remove'), ['b']);
	assert.deepEqual(editQueue(['a', 'b'], -1, 'remove'), ['a', 'b']);
});

test('connection, questions, brief transfer and stale context never leak files or submit', async () => {
	let graph = {
		workspaceId: 'one',
		architectureId: 'two',
		sourceRevision: 'revision',
		nodes: [{ kind: 'resource', name: 'existing', resourceType: 'private_type', sourceFile: 'secret.tf' }]
	};
	let html = '';
	const prompts: string[] = [];
	const methods: string[] = [];
	const host = {
		getGraph: () => graph,
		architectureName: () => 'Example',
		setGuidedPreview: () => {},
		async callService(method: string) {
			methods.push(method);
			return { ok: false as const, error: { code: 'INVALID_STATE' } };
		}
	};
	const flow = new GuidedFlow(
		host,
		() => 'Local',
		async (prompt) => {
			prompts.push(prompt);
			return prompt.startsWith('Reply') ? 'OK' : '{"question":"Who needs access?","why":"Controls access","choices":["Staff","Guests"]}';
		},
		() => {
			html = flow.html();
		}
	);
	await flow.action('test');
	await flow.send('A <private> app using azurerm_resource_group.site');
	await flow.action('choice', '0');
	await flow.action('confirm');
	assert.match(html, /&lt;private&gt;/);
	assert.deepEqual(methods, []);
	assert.ok(prompts.every((p) => !p.includes('private_type') && !p.includes('secret.tf')));
	assert.ok(prompts[1].includes('azurerm_resource_group'));
	assert.ok(!prompts[1].includes('.site'));
	const saved = flow.saveBrief();
	assert.ok(saved);
	const reconnect = new GuidedFlow(host, () => 'Other', async (prompt) => {
		assert.equal(prompt, 'Reply with OK.');
		return 'OK';
	}, () => {}, saved);
	assert.match(reconnect.html(), /Test connection/);
	assert.doesNotMatch(reconnect.html(), /Staff/);
	await reconnect.action('test');
	assert.match(reconnect.html(), /Check your brief/);
	assert.match(reconnect.html(), /Staff/);
	assert.match(reconnect.html(), /Share and preview/);
	const resumed = new GuidedFlow(
		host,
		() => 'Local',
		async () => {
			throw Error('unexpected');
		},
		() => {}
	);
	assert.ok(resumed.restoreBrief(saved!));
	assert.match(resumed.html(), /Staff/);
	assert.equal(resumed.restoreBrief('{"answers":[]}'), false);
	await flow.action('preview');
	assert.ok(prompts.at(-1)?.includes('private_type.existing'));
	assert.ok(prompts.at(-1)?.includes('azurerm_resource_group.site'));
	assert.ok(!prompts.at(-1)?.includes('secret.tf'));
	graph = { ...graph, sourceRevision: 'new' };
	flow.contextChanged();
	await flow.action('submit');
	assert.match(html, /architecture changed/);
	assert.deepEqual(methods, ['agentDescribeSchema']);
});

test('a cancelled connection cannot advance after a late response', async () => {
	const deferred = Promise.withResolvers<string>();
	const flow = new GuidedFlow(
		{ architectureName: () => undefined } as never,
		() => 'local',
		() => deferred.promise,
		() => {}
	);
	const pending = flow.action('test');
	flow.cancel();
	deferred.resolve('OK');
	await pending;
	assert.match(flow.html(), /Connect your AI/);
});

test('latest explicit address range supersedes a previous answer', () => {
	assert.deepEqual(latestRanges(['10.20.0.0/16', 'Change to 10.42.0.0/16']), ['10.42.0.0/16']);
});
test('a detached view cannot authorize a different architecture or model', () => {
	const target = { scope: 'first', modelKey: 'local', session: 'one' };
	assert.ok(matchesTarget(target, target));
	for (const key of Object.keys(target)) assert.ok(!matchesTarget({ ...target, [key]: 'different' }, target));
});
test('a pending proposal must match the current draft, its revision and all six checks', async () => {
	const graph = { workspaceId: 'ws', architectureId: 'arch', sourceRevision: 'a'.repeat(64), nodes: [] };
	const resources = [{ address: 'test_service.app', why: 'Private app', tradeoff: 'One region', dependsOn: [] }];
	let proposal = 0;
	let sequence = 0;
	let visible = false;
	const calls: string[] = [];
	const service = async (method: string) => {
		calls.push(method);
		switch (method) {
			case 'agentReadFile':
				return { found: false };
			case 'agentVerifyChangeSet':
				return {
					passed: true,
					stale: false,
					errorCount: 0,
					warningCount: 0,
					liveSourceRevision: graph.sourceRevision,
					checks: ['files', 'syntax', 'secrets', 'duplicates', 'references', 'schema'].map((id) => ({
						id,
						label: id,
						status: 'pass',
						findings: []
					}))
				};
			case 'projectEphemeralSnapshot':
				return {
					...graph,
					generation: 1,
					diskSourceRevision: graph.sourceRevision,
					ephemeralSnapshotKey: 'b'.repeat(64),
					incomplete: false,
					hasDirtyBuffers: true,
					status: 'complete',
					fileStates: [],
					omittedFiles: [],
					diagnostics: [],
					graph: {
						status: 'complete',
						nodes: [
							{
								id: 'app',
								kind: 'resource',
								name: 'app',
								label: 'test_service.app',
								resourceType: 'test_service',
								source: { file: 'guided.tf', line: 1 }
							}
						],
						edges: [],
						diagnostics: []
					}
				};
			case 'submitProposal':
				proposal++;
				return { proposalId: 'pending-1', status: 'pending' };
			default:
				throw Error(method);
		}
	};
	const flow = new GuidedFlow(
		{
			getGraph: () => graph,
			architectureName: () => 'Example',
			onDidChangeGraph: () => ({ dispose() {} }),
			callService: async <T>(method: string) => ({ ok: true, value: (await service(method)) as T }),
			setGuidedPreview: (_, data) => {
				visible = !!data;
			}
		},
		() => 'Local',
		async (prompt) => {
			if (prompt.startsWith('Reply')) {
				return 'OK';
			}
			if (prompt.startsWith('Ask')) {
				return JSON.stringify({ question: 'Who signs in?', why: 'Access', choices: ['Staff'] });
			}
			return JSON.stringify({
				title: 'Private app',
				summary: 'Test',
				resources,
				assumptions: [],
				files: [{ fileName: 'guided.tf', contents: 'resource "test_service" "app" { size = ' + ++sequence + ' }' }]
			});
		},
		() => {}
	);
	const draftId = () => flow.html().match(/data-action="guide-submit" data-id="([^"]+)"/)?.[1];
	await flow.action('test');
	await flow.send('A test application');
	await flow.send('Staff');
	await flow.action('confirm');
	await flow.action('preview');
	assert.ok(visible, flow.html());
	const first = draftId();
	assert.ok(first);
	await flow.send('Use a larger tier');
	await flow.action('preview');
	assert.match(flow.html(), /Changed since last draft/);
	const second = draftId();
	assert.notEqual(first, second);
	await flow.action('submit', first);
	assert.equal(proposal, 0);
	await Promise.all([flow.action('submit', second), flow.action('submit', second)]);
	assert.equal(proposal, 1);
	assert.equal(visible, false);
	assert.deepEqual(calls.slice(-2), ['agentVerifyChangeSet', 'submitProposal']);
	assert.match(flow.html(), /pending-1/);
});

test('guided connection names both CLIs and refuses a nonempty error as a successful probe', async () => {
	const flow = new GuidedFlow(
		{ architectureName: () => undefined } as never,
		() => 'Claude Code',
		async prompt => {
			assert.equal(prompt, 'Reply with OK.');
			return 'Authentication failed';
		},
		() => {}
	);
	assert.match(flow.html(), /native:claude/);
	assert.match(flow.html(), /native:codex/);
	await flow.action('test');
	assert.match(flow.html(), /Expected OK/);
	assert.equal(flow.acceptsText, false);
});
