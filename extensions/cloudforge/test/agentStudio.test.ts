/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { runAgentTurn, type LoopEvent, type LoopMessage, type LoopModel, type ModelPart } from '../src/agent/agentLoop.ts';
import {
	MAX_VERIFY_ATTEMPTS,
	buildSystemPrompt,
	declaredAddresses,
	parseBrief,
	parseProposedChangeSet,
	parseVerification,
	renderMarkdown,
	skillTaskKind,
	toolsForMode,
	unknownAddresses,
	verificationForModel
} from '../src/agent/agentModel.ts';
import { buildAgentViewHtml, renderItem } from '../src/agent/agentView.ts';

const scope = { workspaceId: 'ws-1', architectureId: 'arch-1', sourceRevision: 'a'.repeat(64) };

const passing = {
	passed: true, errorCount: 0, warningCount: 0, changedFiles: ['network.tf'], resourceCount: 3, liveSourceRevision: 'a'.repeat(64), stale: false,
	checks: [{ id: 'schema', label: 'Provider schema', status: 'pass', findings: [] }]
};
const failing = {
	passed: false, errorCount: 1, warningCount: 0, changedFiles: ['network.tf'], resourceCount: 3, liveSourceRevision: 'a'.repeat(64), stale: false,
	checks: [{ id: 'schema', label: 'Provider schema', status: 'fail', findings: [{ level: 'error', file: 'network.tf', line: 4, address: 'azurerm_subnet.app', message: 'address_prefix is not an argument here. Did you mean: address_prefixes?' }] }]
};

/** A model that plays back one scripted reply per call and records what it was sent. */
function scriptedModel(replies: ModelPart[][]): LoopModel & { calls: { messages: readonly LoopMessage[]; tools: string[] }[] } {
	const calls: { messages: readonly LoopMessage[]; tools: string[] }[] = [];
	return {
		calls,
		async *send(_system, messages, tools) {
			calls.push({ messages: [...messages], tools: tools.map(t => t.name) });
			for (const part of replies[calls.length - 1] ?? [{ kind: 'text', text: 'done' }]) {
				yield part;
			}
		}
	};
}

function serviceStub(handlers: Record<string, (params: Record<string, unknown>) => unknown>) {
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	return {
		calls,
		async call<T>(method: string, params: Record<string, unknown>) {
			calls.push({ method, params });
			const handler = handlers[method];
			return handler ? { ok: true as const, value: handler(params) as T } : { ok: false as const, error: { code: 'INVALID_PARAMS' } };
		}
	};
}

const changeCall = (id: string, contents: string): ModelPart => ({
	kind: 'toolCall',
	call: { callId: id, name: 'propose_changes', input: { title: 'Add app subnet', summary: 'Adds a subnet', files: [{ fileName: 'network.tf', contents }] } }
});

test('ask mode never offers propose_changes; build mode does', () => {
	assert.ok(!toolsForMode('ask').some(t => t.name === 'propose_changes'));
	assert.ok(toolsForMode('build').some(t => t.name === 'propose_changes'));
});

test('system prompt carries grounding rules, skills and the engine brief', () => {
	const prompt = buildSystemPrompt({
		mode: 'build',
		architectureName: 'Hub',
		briefMarkdown: '# Architecture Brief: Hub\n- azurerm_resource_group.main',
		skills: [{ id: 'terraform-style-guide', purpose: 'Readable HCL', guidance: ['Pin provider versions.'] }]
	});
	assert.match(prompt, /Never guess a resource type or argument/);
	assert.match(prompt, /propose_changes/);
	assert.match(prompt, /terraform-style-guide: Readable HCL/);
	assert.match(prompt, /azurerm_resource_group\.main/);
	const noArch = buildSystemPrompt({ mode: 'ask', skills: [] });
	assert.match(noArch, /No architecture is open/);
});

test('skill task kind follows mode and words', () => {
	assert.equal(skillTaskKind('ask', 'how can I improve this?'), 'review');
	assert.equal(skillTaskKind('build', 'add a hub and spoke network'), 'topology');
	assert.equal(skillTaskKind('build', 'add a storage account'), 'generate');
	assert.equal(skillTaskKind('build', 'extract a module'), 'refactor');
});

test('verification is parsed defensively and summarised for the model', () => {
	const v = parseVerification(failing);
	assert.ok(v);
	assert.equal(v.passed, false);
	const text = verificationForModel(v);
	assert.match(text, /NOT VERIFIED/);
	assert.match(text, /network\.tf:4 azurerm_subnet\.app: address_prefix is not an argument/);
	assert.equal(parseVerification({ passed: true }), undefined);
	assert.equal(parseVerification({ passed: true, checks: [{ id: 'x', label: 'y', status: 'weird', findings: [] }] }), undefined);
	assert.match(verificationForModel(parseVerification(passing)!), /VERIFIED: network\.tf .* NOT applied yet/);
});

test('change sets need a title and whole files', () => {
	assert.equal(typeof parseProposedChangeSet({ files: [] }), 'string');
	assert.equal(typeof parseProposedChangeSet({ title: 'x', files: [{ fileName: 'a.tf' }] }), 'string');
	const ok = parseProposedChangeSet({ title: ' Add ', files: [{ fileName: ' a.tf ', contents: 'x' }] });
	assert.deepEqual(ok, { title: 'Add', summary: 'Add', files: [{ fileName: 'a.tf', contents: 'x' }] });
});

test('evidence check flags addresses that do not exist', () => {
	const known = new Set(['azurerm_subnet.app', 'module.network']);
	assert.deepEqual(unknownAddresses('Use `azurerm_subnet.app`, `module.network` and `azurerm_subnet.db`. Also `var.x`.', known), ['azurerm_subnet.db']);
	assert.deepEqual([...declaredAddresses([{ contents: 'resource "aws_vpc" "main" {}\ndata "aws_ami" "base" {}\nmodule "net" {}' }])].sort(), ['aws_vpc.main', 'data.aws_ami.base', 'module.net']);
});

test('brief parsing keeps addresses for the evidence check', () => {
	const brief = parseBrief({ architectureName: 'Hub', sourceRevision: 'b'.repeat(64), markdown: '# Brief', resourceCount: 1, resources: [{ address: 'azurerm_resource_group.main' }], providers: [{ name: 'azurerm' }], diagnostics: [{}] });
	assert.ok(brief);
	assert.ok(brief.addresses.has('azurerm_resource_group.main'));
	assert.deepEqual(brief.providers, ['azurerm']);
	assert.equal(brief.problemCount, 1);
});

test('markdown renderer escapes HTML and marks unknown addresses', () => {
	const html = renderMarkdown('# Title\n<script>alert(1)</script>\n- `azurerm_subnet.db` is **new**\n```\n<b>x</b>\n```', new Set(['azurerm_subnet.db']));
	assert.doesNotMatch(html, /<script>/);
	assert.match(html, /&lt;script&gt;/);
	assert.match(html, /<code class="unknown"[^>]*>azurerm_subnet\.db<\/code>/);
	assert.match(html, /<strong>new<\/strong>/);
	assert.match(html, /<pre><code>&lt;b&gt;x&lt;\/b&gt;<\/code><\/pre>/);
});

test('markdown renderer draws tables and colours commands and Terraform, all of it escaped', () => {
	const table = renderMarkdown('Look:\n| Name | Region |\n|---|:-:|\n| `TDVnet3` | <East> Asia |\n| Only |\nAfter');
	assert.match(table, /<th>Name<\/th><th>Region<\/th>.*<td><code>TDVnet3<\/code><\/td><td>&lt;East&gt; Asia<\/td><\/tr><tr><td>Only<\/td><td><\/td><\/tr>.*<p>After<\/p>/);
	const code = renderMarkdown('```hcl\nresource "azurerm_subnet" "a" { # <b>\n  name = "x"\n}\n```\n```bash\naz network nsg show --name "a&b"\n```');
	assert.match(code, /<span class="hl-k">resource<\/span> <span class="hl-s">&quot;azurerm_subnet&quot;<\/span>/);
	assert.match(code, /<span class="hl-c"># &lt;b&gt;<\/span>/);
	assert.match(code, /<span class="hl-k">az<\/span> network nsg show <span class="hl-f">--name<\/span> <span class="hl-s">&quot;a&amp;b&quot;<\/span>/);
	assert.doesNotMatch(code, /<b>/);
});

test('panel HTML uses a nonce CSP and escapes items', () => {
	const html = buildAgentViewHtml('NONCE', 'vscode-resource:');
	assert.match(html, /script-src 'nonce-NONCE'/);
	assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
	const user = renderItem({ kind: 'user', id: 'u1', text: '<img src=x onerror=1>' });
	assert.doesNotMatch(user, /<img/);
	const card = renderItem({ kind: 'verification', id: 'v1', title: 'T', summary: 'S', files: [{ fileName: 'a.tf', lines: 3 }], verification: parseVerification(passing)!, state: 'ready' });
	assert.match(card, /data-action="submit" data-id="v1"/);
	const failed = renderItem({ kind: 'verification', id: 'v2', title: 'T', summary: 'S', files: [], verification: parseVerification(failing)!, state: 'failed' });
	assert.doesNotMatch(failed, /data-action="submit"/);
});

test('loop: reads, verifies, retries on failure and keeps the verified change set', async () => {
	const model = scriptedModel([
		[{ kind: 'toolCall', call: { callId: 'c1', name: 'read_file', input: { fileName: 'main.tf' } } }],
		[changeCall('c2', 'bad')],
		[changeCall('c3', 'resource "azurerm_subnet" "app" {}')],
		[{ kind: 'text', text: 'Added `azurerm_subnet.app` next to `azurerm_resource_group.main`, and `azurerm_subnet.ghost`.' }]
	]);
	const service = serviceStub({
		agentReadFile: () => ({ found: true, fileName: 'main.tf', contents: 'resource "azurerm_resource_group" "main" {}' }),
		agentVerifyChangeSet: params => ((params.files as { contents: string }[])[0].contents === 'bad' ? failing : passing)
	});
	const events: LoopEvent[] = [];
	const result = await runAgentTurn(
		{ mode: 'build', system: 'sys', history: [], prompt: 'Add an app subnet', scope, knownAddresses: new Set(['azurerm_resource_group.main']) },
		model, service, e => events.push(e), new AbortController().signal
	);
	assert.equal(model.calls.length, 4);
	assert.deepEqual(service.calls.map(c => c.method), ['agentReadFile', 'agentVerifyChangeSet', 'agentVerifyChangeSet']);
	assert.equal(service.calls[1].params.baseSourceRevision, scope.sourceRevision);
	// The failed findings went back to the model as a tool result.
	const toolResult = model.calls[2].messages.find(m => m.role === 'tool' && m.callId === 'c2');
	assert.ok(toolResult && toolResult.role === 'tool' && /NOT VERIFIED/.test(toolResult.text));
	assert.ok(result.verified);
	assert.equal(result.verified.changeSet.title, 'Add app subnet');
	// Proposed addresses count as known; invented ones are flagged.
	const evidence = events.find(e => e.kind === 'evidence');
	assert.deepEqual(evidence && evidence.kind === 'evidence' ? evidence.unknown : [], ['azurerm_subnet.ghost']);
	assert.equal(events.at(-1)?.kind, 'stopped');
});

test('loop: stops after repeated verification failures', async () => {
	const model = scriptedModel(Array.from({ length: MAX_VERIFY_ATTEMPTS + 2 }, (_, i) => [changeCall(`c${i}`, 'bad')]));
	const service = serviceStub({ agentVerifyChangeSet: () => failing });
	const events: LoopEvent[] = [];
	const result = await runAgentTurn({ mode: 'build', system: 's', history: [], prompt: 'x', scope, knownAddresses: new Set() }, model, service, e => events.push(e), new AbortController().signal);
	assert.equal(result.verified, undefined);
	assert.equal(service.calls.length, MAX_VERIFY_ATTEMPTS);
	const stop = events.at(-1);
	assert.ok(stop && stop.kind === 'stopped' && stop.reason === 'verifyLimit');
});

test('loop: ask mode refuses propose_changes without calling the service', async () => {
	const model = scriptedModel([[changeCall('c1', 'x')], [{ kind: 'text', text: 'Switch to Build mode.' }]]);
	const service = serviceStub({});
	await runAgentTurn({ mode: 'ask', system: 's', history: [], prompt: 'x', scope, knownAddresses: new Set() }, model, service, () => { }, new AbortController().signal);
	assert.equal(service.calls.length, 0);
	assert.ok(!model.calls[0].tools.includes('propose_changes'));
	const result = model.calls[1].messages.find(m => m.role === 'tool');
	assert.ok(result && result.role === 'tool' && /Ask mode cannot change files/.test(result.text));
});

test('loop: no open architecture blocks architecture tools but allows schema lookups', async () => {
	const model = scriptedModel([
		[{ kind: 'toolCall', call: { callId: 'c1', name: 'read_resource', input: { address: 'a.b' } } }, { kind: 'toolCall', call: { callId: 'c2', name: 'describe_resource_type', input: { typeName: 'azurerm_subnet' } } }],
		[{ kind: 'text', text: 'ok' }]
	]);
	const service = serviceStub({ agentDescribeSchema: () => ({ found: true }) });
	await runAgentTurn({ mode: 'ask', system: 's', history: [], prompt: 'x', scope: undefined, knownAddresses: new Set() }, model, service, () => { }, new AbortController().signal);
	assert.deepEqual(service.calls.map(c => c.method), ['agentDescribeSchema']);
});

test('loop: cancelling stops before the next model call', async () => {
	const controller = new AbortController();
	const model: LoopModel = {
		async *send() {
			controller.abort();
			yield { kind: 'toolCall', call: { callId: 'c1', name: 'read_architecture_brief', input: {} } };
		}
	};
	const events: LoopEvent[] = [];
	await runAgentTurn({ mode: 'ask', system: 's', history: [], prompt: 'x', scope, knownAddresses: new Set() }, model, serviceStub({ agentArchitectureBrief: () => ({ markdown: 'b' }) }), e => events.push(e), controller.signal);
	const stop = events.at(-1);
	assert.ok(stop && stop.kind === 'stopped' && stop.reason === 'cancelled');
});
