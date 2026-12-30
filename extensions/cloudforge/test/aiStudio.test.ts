/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import {
	asksForChange, changeWarning, plainAnswer,
	asksForDesign,
	BRIDGE_KEY_ENV,
	BridgeStream,
	answerPermission, answerQuestion, questionAnswer, waitsForPerson,
	applyEvent,
	architectureFolder,
	bearerMatches,
	bridgeCompletion,
	bridgeModelKey,
	bridgeProviderConfig,
	emptyTranscript,
	engineCandidates,
	engineContext,
	engineLayout,
	parseBridgeRequest,
	chatMarkdown,
	groupSteps,
	parsePictures,
	stepsText,
	thoughtText,
	sessionTitle,
	toolLabel,
	toolSubject,
	type StudioEvent,
	type Transcript,
	bridgeFailure,
	bridgeUsage,
	localTools,
	modelAdvice,
	preferredModel,
	recoveryDelay,
	threadDelta
} from '../src/aiStudio/aiStudioModel.ts';
import { conversationKey } from '../src/canvas/studioAi.ts';
import { COMMANDS, QUICK_ACTIONS, buildStudioHtml, commandsFor, renderChatTitle, renderEngineState, renderStudioEmpty, renderStudioHeader, renderStudioItem } from '../src/aiStudio/aiStudioView.ts';

test('engine layout matches what the cloudforge-agent bundle step writes', () => {
	const win = engineLayout('C:\\CloudForge\\cloudforge-agent', 'win32');
	assert.ok(win.exe.endsWith('cloudforge-agent.exe'));
	const linux = engineLayout('/opt/cf/dist', 'linux');
	assert.equal(linux.exe, path.join('/opt/cf/dist', 'cloudforge-agent'));
	assert.equal(linux.studio, path.join('/opt/cf/dist', 'studio', 'cloudforge-agent-studio.cjs'));
	assert.equal(linux.plugin, path.join('/opt/cf/dist', 'plugin'));
	assert.equal(linux.contextMcp, path.join('/opt/cf/dist', 'context', 'cloudforge-context-mcp.mjs'));
	assert.deepEqual(engineCandidates('  ', '/app'), [path.join('/app', 'cloudforge-agent')]);
	assert.deepEqual(engineCandidates('/dev/dist', '/app'), ['/dev/dist', path.join('/app', 'cloudforge-agent')]);
});

test('engine context keeps the service graph and drops anything malformed', () => {
	const raw = {
		sourceRevision: 'a'.repeat(64),
		nodes: [
			{ id: 'n1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'hub', label: 'azurerm_virtual_network.hub', source: { file: 'network.tf', line: 3, endLine: 12 } },
			{ id: 'n2', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'azurerm_subnet.app', source: { file: 'modules/net/main.tf', line: 1 } },
			{ id: 'n3', kind: 'module', resourceType: null, name: 'net', label: 'module.net', source: { file: '../outside.tf', line: 1, endLine: 2 } },
			{ id: 'n1', kind: 'resource', resourceType: 'dupe', name: 'dupe', label: 'dupe' },
			{ id: 'n4', kind: 'provider', name: 'azurerm', label: 'provider.azurerm' },
			'nonsense'
		],
		edges: [
			{ from: 'n2', to: 'n1', kind: 'reference' },
			{ fromId: 'n3', toId: 'n2', referenceKind: 'depends_on' },
			{ from: 'n1', to: 'missing', kind: 'reference' }
		],
		diagnostics: [
			{ code: 'MISSING_REF', severity: 'error', message: 'Unknown var.x', source: { file: 'main.tf', line: 4 } },
			{ code: 'X', message: '' }
		]
	};
	const file = engineContext(raw, ' Hub ');
	assert.ok(file);
	assert.equal(file.architectureName, 'Hub');
	assert.equal(file.sourceRevision, 'a'.repeat(64));
	assert.deepEqual(file.graph.nodes.map(n => n.id), ['n1', 'n2', 'n3']);
	assert.deepEqual(file.graph.nodes[0].source, { file: 'network.tf', line: 3, endLine: 12 });
	assert.deepEqual(file.graph.nodes[1].source, { file: 'modules/net/main.tf', line: 1, endLine: 1 }, 'endLine falls back to line');
	assert.equal(file.graph.nodes[2].source, null, 'paths outside the architecture are dropped');
	assert.deepEqual(file.graph.edges, [{ from: 'n2', to: 'n1', kind: 'reference' }, { from: 'n3', to: 'n2', kind: 'explicit' }]);
	assert.equal(file.graph.diagnostics.length, 1);
	assert.equal(file.graph.diagnostics[0].severity, 'error');
	assert.equal(engineContext({ nodes: 'x' }, 'a'), undefined);
});

test('architecture folder comes from a file URI and its relative name', () => {
	assert.equal(architectureFolder('main.tf', path.join('/work', 'app', 'main.tf')), path.join('/work', 'app'));
	assert.equal(architectureFolder('modules/net/main.tf', path.join('/work', 'app', 'modules', 'net', 'main.tf')), path.join('/work', 'app'));
});

test('bridge model keys and provider config suit the engine', () => {
	assert.equal(bridgeModelKey('cloudforge', 'anthropic/claude-sonnet-4'), 'cloudforge-anthropic-claude-sonnet-4');
	assert.match(bridgeModelKey('x y', 'a:b@c'), /^[A-Za-z0-9._-]+$/);
	const config = bridgeProviderConfig('http://127.0.0.1:5000/v1', [{ key: 'k1', name: 'Model one', maxInputTokens: 200000, maxOutputTokens: 8192 }]) as Record<string, { env: string[]; settings: { baseURL: string }; models: Record<string, { name: string; capabilities: { tools: boolean } }> }>;
	assert.deepEqual(config.cloudforge.env, [BRIDGE_KEY_ENV]);
	assert.equal(config.cloudforge.settings.baseURL, 'http://127.0.0.1:5000/v1');
	assert.equal(config.cloudforge.models.k1.name, 'Model one');
	assert.equal(config.cloudforge.models.k1.capabilities.tools, true);
});

test('bridge reads OpenAI chat requests, including tool calls and results', () => {
	const request = parseBridgeRequest({
		model: 'k1',
		stream: true,
		messages: [
			{ role: 'system', content: 'Be grounded.' },
			{ role: 'user', content: [{ type: 'text', text: 'Explain ' }, { type: 'text', text: 'this' }] },
			{ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'cloudforge_brief', arguments: '{"budget":500}' } }] },
			{ role: 'tool', tool_call_id: 'c1', content: '7 resources' }
		],
		tools: [{ type: 'function', function: { name: 'cloudforge_brief', description: 'Brief', parameters: { type: 'object', properties: {} } } }]
	});
	assert.ok(typeof request !== 'string');
	assert.equal(request.stream, true);
	assert.deepEqual(request.messages[1], { role: 'user', text: 'Explain this' });
	assert.deepEqual(request.messages[2], { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'cloudforge_brief', input: { budget: 500 } }] });
	assert.deepEqual(request.messages[3], { role: 'tool', callId: 'c1', text: '7 resources' });
	assert.equal(request.tools[0].name, 'cloudforge_brief');
	assert.equal(typeof parseBridgeRequest({ model: 'k1' }), 'string');
	assert.equal(typeof parseBridgeRequest({ model: 'k1', messages: [{ role: 'wizard', content: 'x' }] }), 'string');
});

test('bridge streams OpenAI chunks and ends with the right finish reason', () => {
	const parse = (sse: string) => sse.split('\n\n').filter(Boolean).map(line => line.replace(/^data: /, '')).filter(line => line !== '[DONE]').map(line => JSON.parse(line));
	const text = new BridgeStream('id1', 'k1', 1);
	const chunks = parse(text.part({ kind: 'text', text: 'Hi' }) + text.part({ kind: 'text', text: '!' }) + text.end());
	assert.equal(chunks[0].choices[0].delta.role, 'assistant');
	assert.equal(chunks[0].choices[0].delta.content, 'Hi');
	assert.equal(chunks[1].choices[0].delta.role, undefined);
	assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop');
	assert.ok(text.end().endsWith('data: [DONE]\n\n'));

	const tools = new BridgeStream('id2', 'k1', 1);
	const toolChunks = parse(tools.part({ kind: 'toolCall', id: 'c1', name: 'a', input: { x: 1 } }) + tools.part({ kind: 'toolCall', id: 'c2', name: 'b', input: {} }) + tools.end());
	assert.deepEqual(toolChunks.map(c => c.choices[0].delta.tool_calls?.[0].index), [0, 1, undefined]);
	assert.equal(toolChunks[0].choices[0].delta.tool_calls[0].function.arguments, '{"x":1}');
	assert.equal(toolChunks.at(-1).choices[0].finish_reason, 'tool_calls');

	const whole = bridgeCompletion('id3', 'k1', [{ kind: 'text', text: 'Done' }]) as { choices: { message: { content: string }; finish_reason: string }[] };
	assert.equal(whole.choices[0].message.content, 'Done');
	assert.equal(whole.choices[0].finish_reason, 'stop');
});

test('bridge key check is exact', () => {
	assert.equal(bearerMatches('Bearer abc', 'abc'), true);
	assert.equal(bearerMatches('Bearer abd', 'abc'), false);
	assert.equal(bearerMatches('abc', 'abc'), false);
	assert.equal(bearerMatches(undefined, 'abc'), false);
});

test('transcript follows one session through text, tools, permissions and idle', () => {
	let t: Transcript = { ...emptyTranscript, sessionID: 's1' };
	const events: StudioEvent[] = [
		{ type: 'busy', sessionID: 's1' },
		{ type: 'tool', sessionID: 's1', id: 't1', name: 'cloudforge_brief', status: 'started' },
		{ type: 'tool', sessionID: 's1', id: 't1', status: 'running', input: { budget: 500 } },
		{ type: 'tool', sessionID: 's1', id: 't1', status: 'done', output: '7 resources' },
		{ type: 'text', sessionID: 'other', messageID: 'x', delta: 'ignored' },
		{ type: 'reasoning', sessionID: 's1', messageID: 'm1', delta: 'Look at the brief.' },
		{ type: 'text', sessionID: 's1', messageID: 'm1', delta: 'It has ' },
		{ type: 'text', sessionID: 's1', messageID: 'm1', delta: 'seven resources.' },
		{ type: 'permission', sessionID: 's1', id: 'p1', action: 'bash', resources: ['terraform fmt'] },
		{ type: 'idle', sessionID: 's1' }
	];
	for (const event of events) {
		t = applyEvent(t, event, 1000);
	}
	assert.equal(t.busy, false);
	assert.equal(t.items.length, 3);
	const tool = t.items[0];
	assert.ok(tool.kind === 'tool' && tool.name === 'cloudforge_brief' && tool.status === 'done' && tool.output === '7 resources');
	assert.deepEqual(t.items[1], { kind: 'assistant', id: 'm1', text: 'It has seven resources.', reasoning: 'Look at the brief.', began: 1000, thought: 0 });
	assert.ok(t.items[2].kind === 'permission' && t.items[2].answer === 'over', 'nobody can answer it any more');
	t = answerPermission(t, 'p1', 'reject');
	assert.ok(t.items[2].kind === 'permission' && t.items[2].answer === 'reject');
	t = applyEvent(t, { type: 'disconnected', message: 'exit 1' });
	assert.ok(t.items.at(-1)?.kind === 'notice');
	assert.equal(applyEvent(emptyTranscript, { type: 'busy', sessionID: 's1' }), emptyTranscript, 'no session, nothing changes');
});

test('a question is answered by a click, by own words or not at all, and never outlives its turn', () => {
	const region = { key: 'q0', title: 'Region', text: 'Which <region>?', options: [{ value: 'UK South', label: 'UK South', description: 'London' }, { value: 'West Europe', label: 'West Europe' }], multiple: false };
	const zones = { key: 'q1', text: 'Which zones?', options: [{ value: '1', label: '1' }, { value: '2', label: '2' }], multiple: true };
	assert.deepEqual(questionAnswer([region], { q0: 'UK South' }), { q0: 'UK South' });
	assert.deepEqual(questionAnswer([region], { q0: 'UK South', 'q0-own': ' France ' }), { q0: 'France' }, 'own words win over the option');
	assert.equal(questionAnswer([region], { q0: 'Mars', 'q0-own': ' ' }), undefined, 'only an offered option counts');
	assert.deepEqual(questionAnswer([region, zones], { q1: ['1', '2'], 'q1-own': '3' }), { q1: ['1', '2', '3'] });
	const asked = applyEvent({ ...emptyTranscript, sessionID: 's1', busy: true }, { type: 'question', sessionID: 's1', askedBy: 's2', id: 'f"1', questions: [region] });
	assert.ok(waitsForPerson(asked));
	const card = renderStudioItem(asked.items[0]);
	assert.ok(card.includes('Which &lt;region&gt;?') && card.includes('data-answer="West Europe"') && !card.includes('f"1') && /own answer/.test(card));
	assert.match(renderStudioItem({ kind: 'question', id: 'f', questions: [region, zones], state: 'waiting' }), /type="radio"[^]*type="checkbox"[^>]*data-many/);
	const answered = applyEvent(answerQuestion(asked, 'f"1', { q0: 'UK South' }), { type: 'answered', sessionID: 's1', id: 'f"1', skipped: false });
	assert.ok(!waitsForPerson(answered) && /Answered/.test(renderStudioItem(answered.items[0])) && renderStudioItem(answered.items[0]).includes('<strong>UK South</strong>'));
	const stopped = applyEvent(applyEvent(asked, { type: 'permission', sessionID: 's1', id: 'p', action: 'shell', resources: [] }), { type: 'idle', sessionID: 's1' });
	assert.ok(!waitsForPerson(stopped) && stopped.items.every(item => !renderStudioItem(item).includes('data-action')), 'nothing left to press after the turn');
});

test('a model on this computer is offered what the chat needs, and a coding agent keeps everything', () => {
	const names = (tools: string[], live: boolean) => localTools(tools.map(name => ({ name })), live).map(tool => tool.name);
	const architect = ['question', 'read', 'shell', 'subagent', 'cloudforge_brief', 'cloudforge_path', 'cloudforge_cloudforge_submit_proposal', 'cloudforge_cloudforge_search_docs', 'cloudforge_cloudforge_get_guide', 'cloudforge_cloudforge_live_edit'];
	assert.deepEqual(names(architect, false), ['question', 'read', 'cloudforge_brief', 'cloudforge_cloudforge_submit_proposal', 'cloudforge_cloudforge_search_docs']);
	assert.ok(names(architect, true).includes('cloudforge_cloudforge_live_edit'), 'the Agents tab edits live');
	assert.deepEqual(names([...architect, 'edit'], false), [...architect, 'edit']);
});

test('tool labels read as plain English, MCP prefixes included', () => {
	assert.equal(toolLabel('cloudforge_search'), 'Searched the architecture');
	assert.equal(toolLabel('cloudforge_cloudforge_submit_proposal'), 'Sent a change for review');
	assert.equal(toolLabel('cloudforge_cloudforge_explore'), 'Looked it up in the project');
	assert.equal(toolLabel('cloudforge_preview_provider_upgrade'), 'Preview provider upgrade');
	assert.equal(toolSubject({ query: 'hub network\nmore' }), 'hub network');
	assert.equal(toolSubject('x'), undefined);
	assert.equal(sessionTitle('  Explain\nthis'), 'Explain');
	assert.equal(sessionTitle('x'.repeat(80)).length, 58);
});

test('panel HTML escapes model and tool text', () => {
	const html = renderStudioItem({ kind: 'tool', id: 't', name: '<b>', status: 'failed', input: { query: '<script>' }, output: '</pre><img src=x>' });
	assert.ok(!html.includes('<script>') && !html.includes('<img'));
	const user = renderStudioItem({ kind: 'user', id: 'u', text: '<i>hi</i>' });
	assert.ok(user.includes('&lt;i&gt;'));
	const permission = renderStudioItem({ kind: 'permission', id: 'p"1', action: 'bash', resources: ['rm -rf <x>'] });
	assert.ok(permission.includes('run a command') && permission.includes('&lt;x&gt;') && !permission.includes('p"1'));
	const asks = (action: string) => /wants to ([^<]+)</.exec(renderStudioItem({ kind: 'permission', id: 'p', action, resources: [] }))![1];
	assert.deepEqual([asks('shell'), asks('cloudforge_cloudforge_submit_proposal'), asks('other_tool')], ['run a command', 'use CloudForge: submit proposal', 'use other tool']);
	// A chat never explains a connection problem itself. It links to the agent settings.
	for (const state of [{ state: 'missing', searched: ['<dir>'] }, { state: 'failed', message: 'port 1 refused' }, { state: 'ready' }] as const) {
		const html = renderEngineState(state, false);
		assert.match(html, /data-action="configureModels"/);
		assert.doesNotMatch(html, /dir|refused|subscription|sign in with|Test connection|scan/i);
	}
	assert.equal(renderEngineState({ state: 'ready' }, true), '');
	const page = buildStudioHtml('NONCE', 'vscode-resource:');
	assert.ok(page.includes("script-src 'nonce-NONCE'") && !page.includes('unsafe-inline'));
	assert.match(page, /comments\.dataset\.watched = '1'/);
	assert.match(page, /e\.target\.id === 'side-ask'/);
	// The page is put together from several files: one name used twice stops all of it.
	for (const [, script] of page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) { assert.doesNotThrow(() => new Function(script)); }
});

test('only a request to change something counts as one', () => {
	for (const text of ['add a subnet', 'Please connect the VM to the database', 'yes, do it', 'Yes.', 'can you remove the public IP?', 'ok now make it private']) { assert.ok(asksForChange(text), text); }
	for (const text of ['what is a subnet?', 'why add a firewall?', 'how do I connect a VM?', 'explain this', 'yes but why?', 'is it safe to remove the gateway?']) { assert.ok(!asksForChange(text), text); }
});

test('quick actions show only with an architecture and name real agents', () => {
	const withArch = renderStudioEmpty(true);
	for (const action of QUICK_ACTIONS) {
		assert.ok(withArch.includes(`data-id="${action.id}"`));
		assert.ok(['architect', 'teach'].includes(action.agent));
	}
	assert.ok(!renderStudioEmpty(false).includes('data-action="quick"'));
	assert.equal(toolLabel('cloudforge_review'), 'Ran the CloudForge rule packs');
});

test('AI Studio is the only architecture conversation view', () => {
	const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
	const [studio, legacy] = manifest.contributes.views['cloudforge-agent'];
	assert.equal(studio.id, 'cloudforge.aiStudio');
	assert.equal(studio.visibility ?? 'visible', 'visible');
	assert.equal(legacy, undefined);
});

test('Claude and Codex can launch the scoped context server', () => {
	const source = readFileSync(new URL('../src/aiStudio/aiStudio.ts', import.meta.url), 'utf8');
	const share = source.slice(source.indexOf('private async shareContext()'), source.indexOf('private async guidedRequest('));
	assert.match(share, /new McpStdioServerDefinition\('cloudforge_architecture',/);
	assert.match(share, /'--root', dir, '--engine', file/);
	assert.match(share, /'--lease', file/);
	assert.doesNotMatch(share, /server\.cwd\s*=/);
});

test('Studio identifies the active sharing scope and clears it on revoke', () => {
	const header = { engine: { state: 'ready' } as const, architecture: { name: 'Lab', blocks: 1, problems: 0 }, agents: [], models: [] };
	assert.match(renderStudioHeader(header), /1 block</);
	assert.doesNotMatch(renderStudioHeader(header), /Sharing|revokeContext/);
	assert.match(renderStudioHeader({ ...header, sharing: 'graph' }), /Sharing graph only/);
	assert.match(renderStudioHeader({ ...header, sharing: 'comments' }), /Sharing graph and comments/);
});

test('the conversation follows the architecture, not one saved revision of it', () => {
	const scope = { workspaceId: 'w', architectureId: 'a', sourceRevision: '1' };
	assert.equal(conversationKey(scope), conversationKey({ ...scope, sourceRevision: '2' } as typeof scope));
	assert.notEqual(conversationKey(scope), conversationKey({ ...scope, architectureId: 'b' }));
	assert.equal(conversationKey(undefined), 'scratch');
});

test('a crashed engine is started again a few times, then left alone', () => {
	const delays = [1, 2, 3, 4].map(recoveryDelay);
	assert.ok(delays[0]! < delays[1]! && delays[1]! < delays[2]!);
	assert.equal(delays[3], undefined);
});

test('only new and changed parts of the thread are sent', () => {
	const first = threadDelta(new Map(), [{ key: 'a', html: '1' }, { key: 'b', html: '2' }]);
	assert.deepEqual(first.changed, { a: '1', b: '2' });
	const second = threadDelta(first.next, [{ key: 'b', html: '2' }, { key: 'c', html: '3' }]);
	assert.deepEqual(second.order, ['b', 'c']);
	assert.deepEqual(second.changed, { c: '3' });
});

test('a turn that ends badly stops its spinners and can be tried again', () => {
	const start = { sessionID: 's', busy: true, items: [{ kind: 'tool' as const, id: 't', name: 'read', status: 'running' as const }] };
	for (const event of [{ type: 'failed', sessionID: 's', message: 'x' }, { type: 'disconnected', message: 'x' }] as const) {
		const after = applyEvent(start, event);
		assert.equal(after.busy, false);
		assert.equal((after.items[0] as { status: string }).status, 'failed');
		assert.match(renderStudioItem(after.items[1]), /data-action="retry"[^]*data-action="chooseModel"/);
	}
	assert.doesNotMatch(renderStudioItem(applyEvent({ ...start, busy: false }, { type: 'disconnected', message: 'x' }).items[1]), /retry/, 'nothing was being answered');
});

test('the first model is one that can do the work', () => {
	const facts = new Map([
		{ key: 'small', local: true, tools: true, sizeBytes: 3e9 }, { key: 'good', local: true, tools: true, sizeBytes: 9e9 }, { key: 'huge', local: true, tools: true, sizeBytes: 40e9 },
		{ key: 'mute', local: true, tools: false, sizeBytes: 10e9 }, { key: 'cloud', local: false, tools: true }
	].map(m => [m.key, { ...m, name: m.key, maxInputTokens: 1, maxOutputTokens: 1 }]));
	const pick = (...ids: string[]) => preferredModel(ids.map(id => ({ providerID: id === 'claude' ? 'claude-agent' : 'cloudforge', id })), facts)?.id;
	assert.equal(pick('mute', 'small', 'huge', 'good'), 'good');
	assert.equal(pick('small', 'good', 'cloud'), 'cloud');
	assert.equal(pick('cloud', 'claude'), 'claude');
	assert.equal(pick('mute'), 'mute');
	assert.equal(pick(), undefined);
	assert.match(modelAdvice(facts.get('mute'))!, /cannot use tools/);
	assert.match(modelAdvice(facts.get('small'))!, /small model/);
	assert.equal(modelAdvice(facts.get('cloud')), undefined);
	assert.equal(modelAdvice(undefined), undefined);
});

test('the engine hears thinking and is told to wait, and neither is taken for an answer', () => {
	const stream = new BridgeStream('id', 'm', 1);
	assert.match(stream.waiting(), /^: .*\n\n$/);
	assert.match(stream.part({ kind: 'thinking', text: 'Hm' }), /"delta":\{"role":"assistant","reasoning_content":"Hm"\}/);
	assert.match(JSON.stringify(bridgeCompletion('id', 'm', [{ kind: 'thinking', text: 'Hm' }, { kind: 'text', text: 'Yes' }])), /"content":"Yes"/);
});

test('the bridge reports how full the model is, and failures the engine can act on', () => {
	const request = { model: 'k', stream: true, messages: [{ role: 'user' as const, text: 'x'.repeat(3500) }], tools: [] };
	const usage = bridgeUsage(request, [{ kind: 'text', text: 'y'.repeat(350) }]);
	assert.ok(usage.prompt_tokens >= 1000 && usage.prompt_tokens < 1100);
	assert.equal(usage.completion_tokens, 100);
	const last = new BridgeStream('i', 'k', 1).end(usage);
	assert.match(last, /"usage":\{"prompt_tokens":10/);
	assert.match(new BridgeStream('i', 'k', 1).error({ status: 429, message: 'Busy' }), /"error":\{"message":"Busy","code":429\}/);
	const status = (message: string, code?: string) => bridgeFailure(Object.assign(new Error(message), code ? { code } : {})).status;
	assert.equal(status('OpenAI is limiting requests. (HTTP 429)'), 429);
	assert.equal(status('Quota exceeded'), 429);
	assert.equal(status("This model's maximum context length is 8192 tokens"), 400);
	assert.equal(status('No', 'NoPermissions'), 403);
	assert.equal(status('Boom'), 502);
});

test('a request to build is told apart from a question about building', () => {
	for (const text of ['Build me a web shop', 'please create a hub and spoke network', 'Hi, can you design a landing zone?', 'I want you to set up an app with a database', "let's build a data platform"]) { assert.ok(asksForDesign(text), text); }
	for (const text of ['How do I build a VPN?', 'What is a subnet?', 'Create a quiz about networks', 'Make me a list of regions', 'My build fails', 'Buildings']) { assert.ok(!asksForDesign(text), text); }
});

test('changes: a bare yes or no is an answer, anything longer goes to the agent', () => {
	for (const text of ['yes', 'Yes, please.', 'ok go ahead', 'apply it', 'Please apply the change', 'do it!', 'put it on the canvas']) { assert.equal(plainAnswer(text), 'yes', text); }
	for (const text of ['no', 'No thanks', 'discard it', "don't apply this"]) { assert.equal(plainAnswer(text), 'no', text); }
	for (const text of ['yes but make it bigger', 'no public IP', 'apply it to the web subnet', 'what does it take out?', '']) { assert.equal(plainAnswer(text), undefined, text); }
	assert.equal(changeWarning({ removes: ['a.1', 'a.2', 'a.3', 'a.4', 'a.5'] }), 'It takes out a.1, a.2, a.3 and 2 more.');
	assert.equal(changeWarning({}), '');
});

test('pictures come through the bridge, and their bytes are not counted as words', () => {
	const uri = `data:image/png;base64,${'A'.repeat(40_000)}`;
	const read = parseBridgeRequest({ model: 'k', messages: [{ role: 'user', content: [{ type: 'text', text: 'Build this' }, { type: 'image_url', image_url: { url: uri } }, { type: 'image_url', image_url: { url: 'https://example.com/x.png' } }] }] });
	assert.ok(typeof read !== 'string');
	const [message] = read.messages;
	assert.ok(message.role === 'user' && message.text === 'Build this' && message.pictures?.length === 1 && message.pictures[0].mime === 'image/png', 'an address is never fetched');
	const tokens = bridgeUsage(read, []).prompt_tokens;
	assert.ok(tokens > 1000 && tokens < 2000, String(tokens));
	const input = (pictures?: boolean) => (bridgeProviderConfig('http://x', [{ key: 'k', name: 'K', maxInputTokens: 8000, maxOutputTokens: 1000, pictures }]) as { cloudforge: { models: { k: { capabilities: { input: string[] } } } } }).cloudforge.models.k.capabilities.input;
	assert.deepEqual([input(true), input()], [['text', 'image'], ['text']]);
	const good = { uri: 'data:image/png;base64,AAAA', name: 'a' };
	assert.deepEqual(parsePictures([good, { uri: 'data:image/svg+xml;base64,AAAA' }, { uri: 'file:///etc/hosts' }, { uri: 'data:image/png;base64,"><b>' }, 1]), [good]);
	assert.equal(parsePictures(Array(9).fill(good)).length, 4);
	const shown = { kind: 'user' as const, id: 'u', text: 'x', pictures: [{ uri: good.uri, name: '"><i>' }] };
	assert.match(renderStudioItem(shown), /<img src="data:image\/png;base64,AAAA" alt="&quot;&gt;&lt;i&gt;"/);
	assert.doesNotMatch(renderStudioItem(shown, true), /<img/);
});

test('finished steps in a row become one line, and what still runs or matters stays on its own', () => {
	const tool = (id: string, name: string, status: 'done' | 'failed' | 'running' = 'done') => ({ kind: 'tool' as const, id, name, status });
	const thinks = (id: string) => ({ kind: 'assistant' as const, id, text: '', reasoning: 'Hm.', thought: 26_400 });
	const says = { kind: 'assistant' as const, id: 'a', text: 'Done.', reasoning: '' };
	const grouped = groupSteps([thinks('r1'), tool('1', 'cloudforge_search'), thinks('r2'), tool('2', 'cloudforge_search'), tool('3', 'cloudforge_node', 'failed'), thinks('r3'), says, tool('4', 'read'), tool('5', 'read'), tool('6', 'read', 'running')]);
	assert.deepEqual(grouped.map(item => `${item.kind}:${item.id}`), ['steps:r1', 'assistant:r3', 'assistant:a', 'tool:4', 'tool:5', 'tool:6']);
	assert.ok(grouped[0].kind === 'steps' && stepsText(grouped[0].steps) === 'Searched the architecture 2 times, read a block');
	assert.match(renderStudioItem(grouped[0]), /1 did not work[^]*Thought for 26 s/);
	assert.deepEqual([thoughtText(undefined), thoughtText(1200), thoughtText(74_000)], ['Thinking', 'Thought for 1 s', 'Thought for 1 min 14 s']);
	assert.equal(chatMarkdown('Hub', [{ kind: 'user', id: 'u', text: 'Hi' }, tool('1', 'read'), says]), '# Hub\n\n## You\n\nHi\n\n_Read a file_\n\n## CloudForge AI\n\nDone.\n');
});

test('"/" finds commands, and the title of a chat cannot add to the page', () => {
	const names = (text: string, chat = true) => commandsFor(COMMANDS, text, chat)?.map(item => item.name);
	assert.deepEqual(names('/re'), ['rename', 'rewind', 'review']);
	assert.deepEqual(names('/earlier'), ['chats', 'rewind']);
	assert.ok(names('/')!.includes('fork') && !names('/', false)!.includes('fork'));
	assert.equal(names('/new thing'), undefined);
	assert.equal(names('a/b'), undefined);
	assert.equal(renderChatTitle(undefined), '');
	assert.doesNotMatch(renderChatTitle({ id: '"><b>', title: '<b>x</b>', architecture: '<b>', busy: true }), /<b>/);
});
