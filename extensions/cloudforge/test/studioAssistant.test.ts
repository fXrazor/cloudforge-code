/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { architectureContext } from '../src/aiStudio/architectureContext.ts';
import { parseAssessment, parseBlueprint } from '../src/aiStudio/guidedDesign.ts';
import { GuidedFlow } from '../src/aiStudio/guidedFlow.ts';

const graph = {
	workspaceId: 'w', architectureId: 'a', sourceRevision: '1'.repeat(64),
	nodes: Array.from({ length: 1000 }, (_, i) => ({ id: String(i), resourceType: 'azurerm_subnet', name: 'training_' + i, sourceFile: 'private.tf' })),
	edges: [{ fromId: '999', toId: '998', kind: 'reference' }], diagnostics: [{ message: 'private diagnostic' }]
};

test('context prioritises late selections and dependencies while bounding a thousand resources', () => {
	const context = architectureContext(graph, '999', 'azurerm_subnet.training_852');
	const data = JSON.parse(context.text);
	assert.equal(data.focus, 'azurerm_subnet.training_999');
	assert.equal(data.addresses[1], 'azurerm_subnet.training_852');
	assert.ok(data.addresses.includes('azurerm_subnet.training_998'));
	assert.equal(data.links.length, 1);
	assert.equal(data.omitted, 976);
	assert.ok(context.tokens <= 900);
	assert.doesNotMatch(context.text, /private/);
});

test('canvas only accepts bounded scoped Studio requests', () => {
	const message = { type: 'studioRequest', scope: 'x', version: 1, action: 'send', value: 'test' };
	assert.deepEqual(parseWebviewMessage(message), message);
	// Buttons that the conversation shows on the canvas too.
	assert.deepEqual(['chooseModel', 'changeUndo', 'changeApply', 'retry'].filter(action => !parseWebviewMessage({ ...message, action })), []);
	for (const change of [{ value: 'x'.repeat(8001) }, { version: NaN }, { action: 'agentsStart' }, { fields: { a: 1 } }, { answer: 3 }, { scope: null }]) {
		assert.equal(parseWebviewMessage({ ...message, ...change }), undefined);
	}
});

test('team plans reject duplicates, unsupported syntax and negative or ambiguous assessments', () => {
	const plan = ['azurerm_resource_group.rg', 'azurerm_virtual_network.lab', 'azurerm_subnet.web', 'azurerm_subnet.data'];
	assert.deepEqual(parseBlueprint(JSON.stringify({ addresses: plan })), plan);
	for (const addresses of [[], ['bad'], [...plan, plan[0]], ['type.label;command']]) {
		assert.equal(parseBlueprint(JSON.stringify({ addresses })), undefined);
	}
	assert.throws(() => parseAssessment('{"complete":false,"reason":"Missing network"}'), /Missing network/);
	assert.throws(() => parseAssessment('{"complete":"true"}'));
	assert.throws(() => parseAssessment('{"complete":false}'), /rejected/);
	assert.equal(parseAssessment('{"complete":true,"reason":"Four resources"}'), 'Four resources');
});

test('chat escapes output, limits carryover, restores history and clears it when switching revisions', async () => {
	let current = graph;
	const calls: string[] = [];
	const flow = new GuidedFlow({ getGraph: () => current, architectureName: () => 'Lab' } as never, () => 'Codex',
		async prompt => { calls.push(prompt); return prompt.startsWith('Reply') ? 'OK' : '<script>unsafe</script>'; }, () => {});
	await flow.action('test');
	flow.selectResource('999');
	await flow.action('chat');
	for (let i = 0; i < 5; i++) { await flow.send('question-' + i); }
	assert.doesNotMatch(calls.at(-1)!, /question-0|private/);
	assert.match(calls.at(-1)!, /question-1/);
	assert.doesNotMatch(flow.html(), /<script>/);
	const id = flow.history[0].id;
	await flow.action('new');
	assert.doesNotMatch(flow.html(), /question-4/);
	await flow.action('thread', id);
	assert.match(flow.html(), /question-4/);
	current = { ...graph, sourceRevision: '2'.repeat(64) };
	flow.contextChanged();
	assert.equal(flow.history.length, 0);
	assert.equal(flow.chatting, false);
});

for (const retry of ['planner', 'builder', 'reviewer', 'none']) {
	const accepted = retry === 'planner' || retry === 'reviewer';
	test('team retry at ' + retry + (accepted ? ' checks for filename collisions' : ' stops at negative review'), async () => {
		const calls: string[] = [];
		const roles: string[] = [];
		const flow = new GuidedFlow({
			getGraph: () => graph,
			architectureName: () => 'Lab',
			callService: async (method: string, params: { fileName: string }) => {
				calls.push(method);
				if (method === 'agentReadFile') {
					if (calls.length === 2) { assert.equal(params.fileName, 'guided.tf'); }
					else { assert.match(params.fileName, /^guided-[a-f0-9]{12}[.]tf$/); }
					return { ok: true, value: { found: true, contents: 'existing' } };
				}
				return { ok: true, value: { block: { requiredArguments: [{ name: 'address_prefixes' }] } } };
			}
		} as never, () => 'test', async prompt => {
			if (prompt.startsWith('Reply')) { return 'OK'; }
			if (prompt.startsWith('Ask')) { return '{"question":"Where?","why":"Location","choices":["East US"]}'; }
			if (prompt.includes('architecture planner')) {
				roles.push('planner');
				if (retry === 'planner' && roles.length === 1) { return '{}'; }
				return '{"addresses":["azurerm_subnet.web","azurerm_subnet.data"]}';
			}
			if (prompt.includes('independent architecture reviewer')) {
				assert.doesNotMatch(prompt, /training_0|omittedLinks/);
				roles.push('reviewer');
				if (retry === 'reviewer' && roles.length === 3) { return '{}'; }
				return accepted ? '{"complete":true,"reason":"OK"}' : '{"complete":false,"reason":"Missing network"}';
			}
			roles.push('builder');
			assert.match(prompt, /address_prefixes/);
			if (retry === 'builder' && roles.length === 2) { return '{}'; }
			return JSON.stringify({
				title: 'Network', summary: 'Subnets', assumptions: [],
				files: [{ fileName: 'guided.tf', contents: 'resource "azurerm_subnet" "web" {}' }],
				resources: ['web', 'data'].map(name => ({ address: 'azurerm_subnet.' + name, why: 'Separate users', tradeoff: 'More routes', dependsOn: [] }))
			});
		}, () => {});
		await flow.action('test');
		await flow.send('Web and data subnets');
		await flow.send('East US');
		await flow.action('confirm');
		await flow.action('team');
		assert.deepEqual(roles, ['planner', 'builder', 'reviewer'].flatMap(role => role === retry ? [role, role] : [role]));
		assert.deepEqual(calls, accepted ? ['agentDescribeSchema', 'agentReadFile', 'agentReadFile'] : ['agentDescribeSchema']);
		assert.match(flow.html(), accepted ? /Could not verify a new Terraform filename/ : /Missing network/);
		assert.doesNotMatch(flow.html(), /Confirm and send/);
	});
}
