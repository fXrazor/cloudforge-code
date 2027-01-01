/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { Agents, type AgentsArchitecture, type AgentsHost } from '../src/aiStudio/agents.ts';
import { AGENT_COLOURS, agentCalls, agentColour, agentConfig, agentTaskLaunch, agentsLayout, buildSelectionContext, externalAgentChoices, externalAgentLabels, isDefaultOrcaWorkspaceDir, isIsolatedWorktreePath, loopbackUrl, agentInFront, agentOf, canvasMarks, canvasPlayers, mcpServerName, mergeRoom, parseLiveRoom, parseReady, parseRuntime, serverArgs, serverEnvironment, EMPTY_ROOM, withWorking, type AgentsView, type LiveRoom } from '../src/aiStudio/agentsModel.ts';
import { renderAgents, renderAgentsBar, renderAgentsUsage } from '../src/aiStudio/agentsView.ts';
import { builtInOrca, localContexts, OrcaRun } from '../src/aiStudio/orca.ts';

const HASH = 'a'.repeat(64);

test('agents: the server gets no CloudForge switches and no cloud sign-ins', () => {
	const environment = serverEnvironment({ PATH: '/bin', ANTHROPIC_API_KEY: 'kept', CLOUDFORGE_MCP_GRANT: 'x', ELECTRON_RUN_AS_NODE: '1', OPENCODE_PASSWORD: 'x', AWS_SECRET_ACCESS_KEY: 'x', AWS_REGION: 'eu-west-1', ARM_CLIENT_SECRET: 'x', TF_VAR_password: 'x', GOOGLE_CREDENTIALS: 'x' }, '/data');
	assert.deepEqual(Object.keys(environment).filter(name => !name.startsWith('ORCA')).sort(), ['ANTHROPIC_API_KEY', 'AWS_REGION', 'DO_NOT_TRACK', 'PATH']);
	assert.equal(environment.ORCAD_END_TERMINALS_ON_STOP, '1');
	const layout = agentsLayout('/app/cloudforge-agents', 'linux', ['notes', `node-${HASH}`])!;
	assert.ok(serverArgs(layout, 0).join(' ').includes('--bind 127.0.0.1 --refuse-public'));
	assert.equal(agentsLayout('/app', 'linux', []), undefined);
});

test('agents: only this computer\'s own answers are used', () => {
	assert.equal(loopbackUrl('http://127.0.0.1:4100/#a'), 'http://127.0.0.1:4100/#a');
	for (const bad of ['https://example.com/', 'http://127.0.0.1.example.com:80/', 'http://localhost:4100/', 'javascript:alert(1)', 4]) { assert.equal(loopbackUrl(bad), undefined); }
	assert.equal(parseReady('{"type":"other"}'), undefined);
	assert.equal(parseReady('{"type":"orca_server_ready","pairing":{"webClientUrl":"http://10.0.0.1:1/"}}'), undefined);
	assert.equal(parseRuntime({ authToken: 'a', pid: 1, transports: [{ kind: 'unix', endpoint: '/s' }, { kind: 'websocket', endpoint: 'ws://0.0.0.0:1' }] }), undefined);
});

test('agents: CloudForge Agent keeps the engine rules and uses connected models only', () => {
	const config = agentConfig({
		rules: { policies: [{ action: 'tool.use', resource: 'shell:tofu apply*', effect: 'deny' }] }, plugin: '/plugin', ownAgents: '/data/my-agents', scopesFile: '/scopes.json', choicesFile: '/choices.json', baseURL: 'http://127.0.0.1:1/v1', keyFile: '/key',
		models: [{ key: 'a/b', name: 'B', maxInputTokens: 1, maxOutputTokens: 1 }], subscriptions: ['claude-agent'], model: 'amazon-bedrock/x', helperModel: { providerID: 'amazon-bedrock', id: 'y' }
	}) as { policies: { action: string; resource: string; effect: string }[]; model?: string; plugins: { options: { helperModel?: unknown } }[]; providers: { cloudforge: { env?: unknown; settings: { apiKey: string } } } };
	assert.deepEqual(config.policies.map(p => `${p.action} ${p.resource} ${p.effect}`), ['tool.use shell:tofu apply* deny', 'provider.use * deny', 'provider.use cloudforge allow', 'provider.use claude-agent allow']);
	assert.equal(config.model, undefined);
	assert.equal(config.plugins[0].options.helperModel, undefined);
	assert.equal(config.providers.cloudforge.settings.apiKey, '{file:/key}');
	assert.equal(config.providers.cloudforge.env, undefined);

	const withHelper = agentConfig({
		rules: {}, plugin: '/plugin', ownAgents: '/data/my-agents', scopesFile: '/scopes.json', choicesFile: '/choices.json', baseURL: 'http://127.0.0.1:1/v1', keyFile: '/key',
		models: [{ key: 'a/b', name: 'B', maxInputTokens: 1, maxOutputTokens: 1 }], subscriptions: ['claude-agent'], helperModel: { providerID: 'claude-agent', id: 'claude-haiku' }
	}) as { plugins: { options: { helperModel?: unknown } }[] };
	assert.deepEqual(withHelper.plugins[0].options.helperModel, { providerID: 'claude-agent', id: 'claude-haiku' });
});

test('agents: opening the window puts an agent in front, and starts a chat only when there is none', () => {
	const terminal = { id: 't', type: 'terminal', isActive: true };
	assert.deepEqual([
		agentInFront('id:a', [terminal])?.params,
		agentInFront('id:a', [terminal, { id: 'c', type: 'agent-session' }, { id: 'x', type: 'terminal', launchAgent: 'claude' }])?.params,
		agentInFront('id:a', [{ id: 'x', type: 'terminal', launchAgent: 'claude', isActive: true }])
	], [{ agent: 'opencode2', target: { kind: 'existing', worktree: 'id:a' }, surface: 'chat', presentation: 'focused' }, { worktree: 'id:a', tabId: 'c' }, undefined]);
});

test('agents: two architectures with one name have their own tools', () => {
	assert.equal(mcpServerName('Hub & Spoke', 'arch_01HXAB'), 'cloudforge-hub-spoke-hxab');
	assert.notEqual(mcpServerName('Hub', 'arch_0001'), mcpServerName('Hub', 'arch_0002'));
	assert.equal(mcpServerName(undefined, 'arch_0001'), 'cloudforge-0001');
});

const room = (sequence: number, ...events: number[]): LiveRoom => parseLiveRoom({
	sequence, agents: [{ id: '1', name: '<b>Codex</b>', doing: '', claims: [{ address: 'azurerm_subnet.app', until: 'x' }], recent: [] }],
	events: events.map(n => ({ sequence: n, at: '2026-12-23T12:00:00Z', agent: 'Codex', kind: 'edited', text: `change ${n}`, addresses: [], renamed: [] }))
})!;

test('agents: the list of changes grows without repeats and starts again with a new service', () => {
	const first = mergeRoom(EMPTY_ROOM, room(2, 1, 2));
	const second = mergeRoom(first, room(3, 2, 3));
	assert.deepEqual(second.events.map(e => e.sequence), [1, 2, 3]);
	assert.deepEqual(mergeRoom(second, room(1, 1)).events.map(e => e.sequence), [1]);
	assert.equal(parseLiveRoom({ sequence: 'x' }), undefined);
});

test('agents: while they run the window shows nothing but their interface, except what went wrong', () => {
	const view: AgentsView = { state: 'ready', generation: 1, message: '', searched: [], architecture: 'A<i>', live: true, shared: false };
	assert.equal(renderAgents(view), '');
	const said = renderAgents({ ...view, message: '<b>No' });
	assert.ok(said.includes('&lt;b&gt;No') && said.includes('data-action="agentsDismiss"'));
	assert.ok(renderAgents({ ...view, state: 'off' }).includes('Start agents on A&lt;i&gt;'));
});

interface Bench { readonly agents: Agents; readonly root: string; readonly service: [string, Record<string, unknown>][]; open: AgentsArchitecture; sent(): [string, Record<string, unknown>][]; confirm: boolean }

function bench(environment: NodeJS.ProcessEnv = {}, root = mkdtempSync(path.join(tmpdir(), 'cf-agents-'))): Bench {
	const service: Bench['service'] = [];
	const layout = { dir: '', node: process.execPath, server: path.join(import.meta.dirname, 'fixtures', 'fakeAgentsServer.cjs'), web: '' };
	const self: Bench = { root, service, confirm: true, open: { workspaceId: 'ws', architectureId: 'arch_0001', name: 'Hub', project: 'Shop' }, agents: undefined!, sent: () => readFileSync(path.join(root, 'agents', 'calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) };
	let grants = 0;
	const host: AgentsHost = {
		dataRoot: root, environment: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...environment },
		locate: () => ({ layout, searched: [] }), engine: () => undefined, architecture: () => self.open,
		prepare: async () => ({ folder: path.join(root, 'hub'), engineFile: 'e', commentsFile: 'c' }),
		share: async () => ({ grantId: `grant${++grants}`, launch: { command: 'service', args: ['--mcp'], env: {} } }),
		call: async (method, params) => { service.push([method, params]); return { ok: true, value: method === 'readLiveAgents' ? { sequence: 0, agents: [], events: [] } : {} }; },
		models: async () => ({ baseURL: '', key: '', models: [] }), subscriptions: () => [], model: () => undefined,
		confirmLive: async () => self.confirm, changed: () => undefined
	};
	return Object.assign(self, { agents: new Agents(host) });
}

test('agents: the canvas marks what an agent holds, and for a moment what it changed', () => {
	const at = '2026-12-23T12:00:00Z';
	const known = parseLiveRoom({
		sequence: 2,
		agents: [{ id: '1', name: 'Planner', claims: [{ address: 'azurerm_subnet.app' }] }, { id: '2', name: 'Builder', claims: [] }],
		events: [{ sequence: 1, at, agent: 'Builder', kind: 'edited', addresses: ['azurerm_subnet.app', 'azurerm_subnet.db'] }, { sequence: 2, at, agent: 'Builder', kind: 'refused', addresses: ['azurerm_subnet.x'] }]
	})!;
	const given = new Map<string, number>();
	const [first, second] = [agentColour('Planner', given), agentColour('Builder', given)];
	assert.notEqual(first, second);
	assert.deepEqual(canvasMarks(known, Date.parse(at) + 5000, given).map(m => [m.address, m.agent, m.state, m.colour]), [['azurerm_subnet.app', 'Planner', 'working', first], ['azurerm_subnet.db', 'Builder', 'changed', second]]);
	assert.deepEqual(canvasMarks(known, Date.parse(at) + 60_000, given).map(m => m.address), ['azurerm_subnet.app']);
});

test('agents: on the canvas an agent stands where it was last, and one that only passed by goes again', () => {
	const at = '2026-12-23T12:00:00Z', then = Date.parse(at), until = (minutes: number) => then + (10 + minutes) * 60_000;
	const room = parseLiveRoom({
		sequence: 3,
		agents: [
			{ name: 'Editor', doing: 'Subnets', claims: [{ address: 'a.claimed', until: until(-1) }] },
			{ name: 'Claimer', claims: [{ address: 'b.claimed', until: until(1) }] },
			{ name: 'Reader', claims: [] }
		],
		events: ['Editor', 'Claimer', 'Visitor'].map((agent, index) => ({ sequence: index + 1, at, agent, kind: 'edited', addresses: [agent + '.edited'] }))
	})!;
	const players = (after: number) => canvasPlayers(room, then + after, new Map()).map(player => [player.agent, player.at]);
	const here = [['Editor', ['Editor.edited']], ['Claimer', ['b.claimed']], ['Reader', []]];
	assert.deepEqual([players(5000), players(60_000)], [[...here, ['Visitor', ['Visitor.edited']]], here]);
});

test('agents: every agent has its own colour, and a proposal says who made it', () => {
	const given = new Map<string, number>();
	const names = Array.from({ length: AGENT_COLOURS.length }, (_, index) => `Claude ${index}`);
	assert.equal(new Set(names.map(name => agentColour(name, given))).size, AGENT_COLOURS.length);
	assert.equal(agentColour('Claude 3', given), given.get('Claude 3'));
	assert.ok(agentColour('One more', given) < AGENT_COLOURS.length);
	assert.deepEqual(['mcp:Claude Otter', 'blueprint', ''].map(agentOf), ['Claude Otter', undefined, undefined]);
	// The Studio is another bundle with its own list.
	const css = readFileSync(new URL('../studio/src/styles.css', import.meta.url), 'utf8');
	assert.deepEqual([...css.matchAll(/\.agent-news > div, \.agent-name\)\.colour-\d+ \{ --agent: (?<colour>#\w+)/g)].map(match => match.groups!.colour), [...AGENT_COLOURS]);
});

test('agents: start, share, live editing and stop leave nothing behind', async () => {
	const b = bench();
	try {
		// The person opens another architecture while CloudForge Agents starts.
		const hub = b.open;
		b.open = { ...hub, architectureId: 'arch_0000', name: 'Old' };
		const shown = b.agents.show();
		b.open = hub;
		await shown;
		assert.deepEqual(b.sent().filter(([method]) => method === 'repo.add').map(([, p]) => p.displayName), ['Hub']);
		assert.equal(b.agents.view.message, '');
		assert.equal(b.agents.view.state, 'ready');
		assert.equal(await b.agents.address(), 'http://127.0.0.1:4100/web-index.html#pairing=first');
		assert.equal(await b.agents.address(), 'http://127.0.0.1:4100/web-index.html#pairing=again');
		assert.ok(b.sent().some(([method, p]) => method === 'settings.mutateAgentLaunch' && p.choice === 'ask'), 'agents ask before they act');
		assert.ok(b.sent().some(([, p]) => p.agent === 'opencode' && p.name === 'OPENCODE_DB'), 'chats with an installed OpenCode stay out of its own list');
		assert.ok(!b.sent().some(([, p]) => p.type === 'availability'), 'and it stays on offer');
		assert.ok(b.sent().some(([method, p]) => method === 'worktree.activate' && p.worktree === 'id:tree'));
		assert.deepEqual([await b.agents.chosenFolder('tree'), await b.agents.chosenFolder('other')], [undefined, 'C:\\other']);

		b.confirm = false;
		await b.agents.setLive(true);
		assert.equal(b.agents.view.live, false);
		assert.deepEqual(b.service, []);
		b.confirm = true;
		await b.agents.setLive(true);
		assert.equal(b.agents.view.live, true);
		assert.deepEqual(b.service[0], ['setMcpGrantLive', { grantId: 'grant1', live: true }]);

		// Another architecture never inherits the switch.
		b.open = { workspaceId: 'ws', architectureId: 'arch_0002', name: 'Spoke', project: 'Shop' };
		assert.equal(b.agents.view.elsewhere, 'Hub');
		// Asked twice at once, for example by a click and by the canvas.
		await Promise.all([b.agents.show(), b.agents.show()]);
		assert.equal(b.sent().filter(([method]) => method === 'mcpServers.add').length, 2);
		assert.deepEqual(b.sent().filter(([method]) => method.startsWith('projectGroup.') && method !== 'projectGroup.list').map(([method, p]) => [method, p.name ?? p.groupId]), [['projectGroup.create', 'Shop'], ...Array(3).fill(['projectGroup.moveProject', 'group:Shop'])]);
		assert.equal(b.agents.view.live, false);
		assert.equal(b.agents.view.elsewhere, undefined);

		await b.agents.stop();
		assert.equal(b.agents.view.state, 'off');
		assert.deepEqual(b.service.filter(([method]) => method === 'revokeMcpGrant').map(([, p]) => p.grantId).sort(), ['grant1', 'grant2']);
		assert.deepEqual(b.sent().filter(([method]) => method === 'mcpServers.remove').length, 2);
		assert.ok(b.sent().some(([method]) => method === 'terminal.sleep'));
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: the canvas carries out what agents ask for once, in order, and says when it is closed', async () => {
	const b = bench();
	const asked: string[] = [];
	const host = (b.agents as unknown as { host: AgentsHost }).host;
	const waiting = [1, 2].map(id => ({ id, agent: 'Codex', request: { op: 'edit', note: `step ${id}` } }));
	const call = host.call;
	host.call = async (method, params) => method === 'readLiveAgents' ? { ok: true, value: { sequence: 0, agents: [], events: [], canvas: waiting } } : call(method, params);
	host.canvas = async (_architecture, { request }) => {
		asked.push(`${request.note} starts`);
		await new Promise(resolve => setTimeout(resolve, 10));
		asked.push(`${request.note} ends`);
		return request.note === 'step 1' ? { applied: true } : undefined;
	};
	try {
		await b.agents.show();
		await b.agents.setLive(true);
		await b.agents.sync();
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 60));
		assert.deepEqual(asked, ['step 1 starts', 'step 1 ends', 'step 2 starts', 'step 2 ends']);
		const answers = b.service.filter(([method]) => method === 'answerLiveCanvas').map(([, p]) => p);
		assert.deepEqual(answers[0], { workspaceId: 'ws', architectureId: 'arch_0001', id: 1, answer: { applied: true } });
		assert.match(JSON.stringify(answers[1]), /not open on the canvas/);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: after half a day a running agent keeps the same access, and gets new access when that is refused', async () => {
	const b = bench();
	const host = (b.agents as unknown as { host: AgentsHost }).host;
	const call = host.call;
	let renews = true;
	host.call = async (method, params) => { const result = await call(method, params); return method === 'renewMcpGrant' && !renews ? { ...result, ok: false } as Awaited<ReturnType<AgentsHost['call']>> : result; };
	const file = path.join(b.root, 'agents-setup', 'shared.json');
	const later = () => {
		const all = JSON.parse(readFileSync(file, 'utf8'));
		all.arch_0001.at -= 13 * 60 * 60 * 1000;
		writeFileSync(file, JSON.stringify(all));
	};
	const calls = (name: string) => b.service.filter(([method]) => method === name).map(([, p]) => p);
	try {
		await b.agents.show();
		await b.agents.setLive(true);
		later();
		await b.agents.renewAll();
		await b.agents.renewAll();
		assert.deepEqual(calls('renewMcpGrant'), [{ grantId: 'grant1', ttlMinutes: 1440 }]);
		later();
		await b.agents.show();
		assert.equal(calls('renewMcpGrant').length, 2);
		assert.deepEqual([calls('revokeMcpGrant'), calls('setMcpGrantLive')], [[], [{ grantId: 'grant1', live: true }]]);

		// A week after it was given, or with an older service: new access, and live editing stays on.
		renews = false;
		later();
		await b.agents.show();
		assert.equal(b.agents.view.live, true);
		assert.deepEqual(calls('revokeMcpGrant'), [{ grantId: 'grant1' }]);
		assert.deepEqual(calls('setMcpGrantLive'), [{ grantId: 'grant1', live: true }, { grantId: 'grant2', live: true }]);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: a second window joins the running server and does not end it', async () => {
	const first = bench();
	const second = bench({}, first.root);
	try {
		await first.agents.show();
		await second.agents.show();
		assert.deepEqual([first.agents.view.shared, second.agents.view.shared], [false, true]);
		await second.agents.stop();
		assert.deepEqual(second.service, []);
		await first.agents.show();
		assert.equal(first.agents.view.message, '');
	} finally { await second.agents.stop(); await first.agents.stop(); rmSync(first.root, { recursive: true, force: true }); }
});

test('agents: two windows that open together share one server, and the one left over takes it on', async () => {
	const first = bench();
	const second = bench({}, first.root);
	try {
		assert.ok((await Promise.all([first.agents.start(), second.agents.start()])).every(Boolean));
		// One process here, so one after the other: the names of half-written files differ by process.
		await first.agents.getReady();
		await second.agents.getReady();
		assert.deepEqual([first.agents.view.shared, second.agents.view.shared].sort(), [false, true]);
		assert.deepEqual(first.sent().filter(([method]) => method === 'repo.add').map(([, p]) => p.displayName), ['Hub', 'Hub']);
		assert.ok(!first.sent().some(([method]) => method === 'mcpServers.add' || method === 'agent.launch' || method === 'worktree.activate'), 'getting ready shares nothing and opens nothing');
		const [owner, other] = first.agents.view.shared ? [second, first] : [first, second];
		await owner.agents.stop();
		for (let i = 0; i < 100 && (other.agents.view.shared || !other.agents.running); i++) { await new Promise(resolve => setTimeout(resolve, 100)); }
		assert.deepEqual([other.agents.view.state, other.agents.view.shared, other.agents.view.message], ['ready', false, '']);
	} finally { await second.agents.stop(); await first.agents.stop(); rmSync(first.root, { recursive: true, force: true }); }
});

test('agents: an entry that a crash left behind does not block the architecture', async () => {
	const first = bench();
	const second = bench({}, first.root);
	try {
		await first.agents.show();
		writeFileSync(path.join(first.root, 'agents-setup', 'shared.json'), '{}');
		await second.agents.show();
		assert.equal(second.agents.view.message, '');
		assert.equal(second.sent().filter(([method]) => method === 'mcpServers.add').length, 2);
	} finally { await second.agents.stop(); await first.agents.stop(); rmSync(first.root, { recursive: true, force: true }); }
});

test('agents: a server that cannot start says why', async () => {
	const b = bench({ FAKE_AGENTS_FAIL: '1' });
	try {
		await b.agents.show();
		assert.equal(b.agents.view.state, 'failed');
		assert.equal(b.agents.view.message, 'The port is taken.');
	} finally { rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: a coordinated run works on the built-in server', async () => {
	const tasks: { id: string; status: string }[] = [];
	const cli = builtInOrca(async (method, params) => {
		switch (method) {
			case 'worktree.list': return { worktrees: [{ id: 'w1', path: '/hub', hostId: 'local', isBare: false }] };
			case 'terminal.create': return { terminal: { handle: 'term_abcd', worktreeId: String(params.worktree).slice(3) } };
			case 'terminal.close': return { close: { handle: params.terminal, ptyKilled: true } };
			case 'orchestration.runCreate': return { run: { id: 'run_abcd' } };
			case 'orchestration.taskCreate': { const task = { id: `task_000${tasks.length}`, status: tasks.length ? 'pending' : 'ready' }; tasks.push(task); return { task }; }
			case 'orchestration.taskList': return { runId: params.run, tasks: tasks.filter(t => t.status === 'ready') };
			case 'orchestration.taskUpdate': { const at = tasks.findIndex(t => t.id === params.id); tasks[at].status = String(params.status); if (tasks[at + 1]) { tasks[at + 1].status = 'ready'; } return { task: { ...tasks[at] } }; }
			default: throw new Error(method);
		}
	});
	const signal = new AbortController().signal;
	const [context] = await localContexts(cli);
	const run = new OrcaRun(cli);
	await run.start(context, signal);
	for (const role of ['Planner', 'Builder', 'Reviewer'] as const) { await run.ready(role, signal); await run.complete(role, signal); }
	await run.close();
	assert.equal(run.id, 'run_abcd');
	assert.deepEqual(tasks.map(t => t.status), ['completed', 'completed', 'completed']);
});

test('agents: one that began on a message is on the canvas before it changed anything', () => {
	const now = Date.parse('2026-12-23T12:01:00Z');
	assert.deepEqual(canvasPlayers(withWorking(room(1), new Map([['Otter', { doing: 'build a shop', at: ['azurerm_subnet.app'] }], ['<b>Codex</b>', { doing: 'fix it' }]])), now, new Map()).map(({ agent, doing, at }) => [agent, doing, at]),
		[['<b>Codex</b>', 'fix it', ['azurerm_subnet.app']], ['Otter', 'build a shop', ['azurerm_subnet.app']]]);
});

test('agents: externalAgentLabels maps known CLIs and omits bundled opencode2 and agent teams', () => {
	assert.deepEqual(
		externalAgentLabels(['opencode2', 'claude', 'claude-agent-teams', 'codex', 'antigravity', 'opencode', 'claude', 'custom-cli', '']),
		['Claude Code', 'Codex', 'Antigravity', 'OpenCode', 'custom-cli']
	);
	assert.deepEqual(externalAgentLabels(null), []);
});

test('agents: agentCalls forwards OPENCODE_CLAUDE_PATH without overriding CloudForge config', () => {
	const calls = agentCalls('/bin/opencode2', '/data/engine.json', '/data', { OPENCODE_CLAUDE_PATH: 'C:\\claude\\cli.js', OPENCODE_CONFIG: '/evil.json' });
	const env = new Map(calls.filter(c => c.params.type === 'environment-set').map(c => [String(c.params.name), String(c.params.value)]));
	assert.equal(env.get('OPENCODE_CLAUDE_PATH'), 'C:\\claude\\cli.js');
	assert.equal(env.get('OPENCODE_CONFIG'), '/data/engine.json');
});

test('agents: a joined window does not overwrite the owning window engine.json or model-key', async () => {
	const first = bench();
	const second = bench({}, first.root);
	let secondModels = 0;
	const origSecond = (second.agents as unknown as { host: AgentsHost }).host;
	const engineStub = { exe: process.execPath, plugin: '/plugin', rules: {} };
	(first.agents as unknown as { host: AgentsHost }).host = { ...((first.agents as unknown as { host: AgentsHost }).host), engine: () => engineStub, models: async () => ({ baseURL: 'http://127.0.0.1:41001/v1', key: 'owner-key', models: [] }) };
	(second.agents as unknown as { host: AgentsHost }).host = { ...origSecond, engine: () => engineStub, models: async () => { secondModels++; return { baseURL: 'http://127.0.0.1:41002/v1', key: 'joined-key', models: [] }; } };
	try {
		await first.agents.show();
		await second.agents.show();
		await second.agents.writeEngineConfig();
		assert.equal(secondModels, 0);
		assert.equal(readFileSync(path.join(first.root, 'agents-setup', 'model-key'), 'utf8'), 'owner-key');
		assert.ok(readFileSync(path.join(first.root, 'agents-setup', 'engine.json'), 'utf8').includes('http://127.0.0.1:41001/v1'));
	} finally { await second.agents.stop(); await first.agents.stop(); rmSync(first.root, { recursive: true, force: true }); }
});

test('agents: quick task builder and contextual Agents bar render cleanly and escape untrusted text', () => {
	assert.equal(agentTaskLaunch('id:wt', 'selectedBlock', { architecture: 'Hub' }), undefined);
	assert.deepEqual(agentTaskLaunch('id:wt', 'selectedBlock', { architecture: 'Hub', selected: 'azurerm_subnet.app' }), {
		method: 'agent.launch',
		params: {
			agent: 'opencode2',
			target: { kind: 'existing', worktree: 'id:wt' },
			surface: 'chat',
			presentation: 'focused',
			prompt: { text: 'Working on azurerm_subnet.app in Hub: ', delivery: 'draft' }
		}
	});
	const fix = agentTaskLaunch('id:wt', 'fixIssues', { architecture: 'Hub', issueCount: 3 })!;
	assert.equal((fix.params.prompt as { delivery: string }).delivery, 'submit');
	assert.match((fix.params.prompt as { text: string }).text, /3 reported/);
	assert.match((fix.params.prompt as { text: string }).text, /cloudforge_review/);
	const tidy = agentTaskLaunch('id:wt', 'tidyCanvas', { architecture: 'Hub' })!;
	assert.match((tidy.params.prompt as { text: string }).text, /suggestedEdits/);
	assert.match((tidy.params.prompt as { text: string }).text, /remainingHardToRead/);
	const organize = agentTaskLaunch('id:wt', 'organizeFiles', { architecture: 'Hub' })!;
	assert.equal((organize.params.prompt as { delivery: string }).delivery, 'submit');
	assert.match((organize.params.prompt as { text: string }).text, /op "move"/);
	const team = agentTaskLaunch('id:wt', 'architectureTeam', { architecture: 'Hub' })!;
	assert.equal((team.params.prompt as { delivery: string }).delivery, 'submit');
	assert.match((team.params.prompt as { text: string }).text, /cloudforge_policies/);

	assert.equal(renderAgentsBar({ running: false, live: false, activeAgents: 0, pendingChanges: 2, issueCount: 1, hasArchitecture: true }), '');
	const html = renderAgentsBar({ running: true, live: true, activeAgents: 2, pendingChanges: 3, issueCount: 4, selected: 'azurerm_subnet.<app>', hasArchitecture: true });
	assert.match(html, /data-action="agentsLiveOff"[^>]*>.*Live editing · 2 active/);
	assert.match(html, /data-action="agentsReviewChanges"[^>]*>3 changes waiting/);
	assert.match(html, /Ask about azurerm_subnet\.&lt;app&gt;/);
	assert.match(html, /Fix issues \(4\)/);
	assert.match(html, /Organize \.tf files/);
	assert.match(html, /Run Architecture Team/);
	assert.match(html, /data-action="agentsCanvas"/);
});

test('agents: read-only canvas look runs while live editing is off, edit stays refused, and launchTask calls native agent.launch', async () => {
	const b = bench();
	const host = (b.agents as unknown as { host: AgentsHost }).host;
	const waiting = [
		{ id: 10, agent: 'Codex', request: { op: 'look', words: '' } },
		{ id: 11, agent: 'Codex', request: { op: 'edit', note: 'Move', edits: [{ do: 'move' }] } }
	];
	const call = host.call;
	host.call = async (method, params) => method === 'readLiveAgents' ? { ok: true, value: { sequence: 0, agents: [], events: [], canvas: waiting } } : call(method, params);
	host.canvas = async (_architecture, { request }) => ({ looked: request.op === 'look' });
	try {
		await b.agents.show();
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 40));
		const answers = b.service.filter(([method]) => method === 'answerLiveCanvas').map(([, p]) => p);
		assert.deepEqual(answers[0], { workspaceId: 'ws', architectureId: 'arch_0001', id: 10, answer: { looked: true } });
		assert.match(JSON.stringify(answers[1]), /Live editing is off/);
		assert.equal(await b.agents.launchTask('review'), true);
		const launched = b.sent().findLast(([method]) => method === 'agent.launch');
		assert.ok(launched);
		assert.equal((launched![1].prompt as { delivery: string }).delivery, 'submit');
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: agent picker stays fresh-install-safe, rich selection context includes neighbours, and workspace wipe refuses protected folders', async () => {
	// Fresh install (no external CLIs): only CloudForge Agent is offered.
	assert.deepEqual(externalAgentChoices(null), [{ id: 'opencode2', label: 'CloudForge Agent' }]);
	assert.deepEqual(
		externalAgentChoices(['opencode2', 'claude', 'claude-agent-teams', 'codex', 'gemini']),
		[
			{ id: 'opencode2', label: 'CloudForge Agent' },
			{ id: 'claude', label: 'Claude Code' },
			{ id: 'codex', label: 'Codex' },
			{ id: 'gemini', label: 'Gemini' }
		]
	);

	// Rich selection context carries Terraform address, file:line and connected neighbours.
	const ctx = buildSelectionContext({
		nodes: [
			{ id: 'n1', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', sourceFile: 'network.tf', sourceLine: 18 },
			{ id: 'n2', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'main' },
			{ id: 'n3', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'vm_nic' }
		],
		edges: [
			{ fromId: 'n1', toId: 'n2', kind: 'reference' },
			{ fromId: 'n3', toId: 'n1', kind: 'reference' }
		]
	}, 'n1');
	assert.equal(ctx?.address, 'azurerm_subnet.app');
	assert.match(ctx!.summary, /network\.tf:18/);
	assert.match(ctx!.summary, /azurerm_virtual_network\.main/);
	assert.match(ctx!.summary, /azurerm_network_interface\.vm_nic/);
	const launchedTask = agentTaskLaunch('id:wt', 'selectedBlock', { architecture: 'Hub', selected: ctx!.address, selectionSummary: ctx!.summary, agent: 'codex' })!;
	assert.equal(launchedTask.params.agent, 'codex');
	assert.match((launchedTask.params.prompt as { text: string }).text, /network\.tf:18/);

	// Agents bar renders agent picker only when >1 agent exists, plus Split canvas & Workspaces actions.
	const barHtml = renderAgentsBar({
		running: true, live: false, activeAgents: 0, pendingChanges: 0, issueCount: 0, hasArchitecture: true,
		agents: [{ id: 'opencode2', label: 'CloudForge Agent' }, { id: 'codex', label: 'Codex' }],
		usage: { open: true, percent: 28 }
	});
	assert.match(barHtml, /quick-combo has-agent/);
	assert.match(barHtml, /data-agent-pick/);
	assert.match(barHtml, /data-pick-agent="codex"/);
	assert.match(barHtml, /data-run-task="architectureTeam"/);
	assert.match(barHtml, /data-task-agent-hint>CloudForge Agent</);
	assert.match(barHtml, /data-action="agentsSplit"/);
	assert.match(barHtml, /data-action="agentsSkills"/);
	assert.match(barHtml, /data-action="agentsWorkspaces"/);
	assert.match(barHtml, /data-action="agentsUsage"[^>]*>Usage · 28%/);

	assert.equal(renderAgentsUsage({ open: false, measuring: false, sessions: [] }), '');
	const usageHtml = renderAgentsUsage({
		open: true, measuring: false, selected: 's1',
		sessions: [{ id: 's1', title: 'Build <VNet>', active: true }],
		use: {
			used: 24000, measured: true, limit: 200000, full: 160000,
			rules: [{ name: 'Agent prompt', tokens: 2000 }], tools: [{ name: 'cloudforge_build', tokens: 1200 }], talk: [],
			counted: 24000, estimated: 24000,
			groups: [{ id: 'cm_catalog', tokens: 1200, count: 1, items: [] }, { id: 'chat', tokens: 22800, count: 4, items: [] }],
			cache: { last: 18000, lastAll: 24000, chat: 18000, chatAll: 24000 },
			steps: [{ read: 24000, added: 6000, cached: 18000, label: 'Call 1' }],
			summaries: 0, cost: 0.04
		}
	});
	assert.match(usageHtml, /Usage &amp; Context/);
	assert.match(usageHtml, /Build &lt;VNet&gt; \(active\)/);
	assert.match(usageHtml, /data-chart="added"/);
	assert.match(usageHtml, /data-action="agentsSkills"/);

	// Workspace isolation & safe disk wipe guards.
	const home = path.join('C:', 'Users', 'dale');
	assert.equal(isDefaultOrcaWorkspaceDir(undefined, home), true);
	assert.equal(isDefaultOrcaWorkspaceDir(path.join(home, 'orca', 'workspaces'), home), true);
	assert.equal(isDefaultOrcaWorkspaceDir(path.join('E:', 'custom', 'ws'), home), false);

	const b = bench();
	try {
		await b.agents.show();
		assert.ok(b.sent().some(([method, p]) => method === 'settings.update' && p.workspaceDir === b.agents.workspacesDir), 'isolated workspaceDir configured on first start');
		const mcpAdd = b.sent().find(([method]) => method === 'mcpServers.add');
		const mcpEnv = ((mcpAdd?.[1]?.config as { env?: { key: string; value: string }[] })?.env ?? []);
		assert.equal(mcpEnv.find(entry => entry.key === 'CLOUDFORGE_AGENT_CHOICES_FILE')?.value, path.join(b.root, 'agent-choices.json'));
		const archFolder = path.join(b.root, 'hub');
		const isolatedWt = path.join(b.agents.workspacesDir, 'wolffish');
		mkdirSync(isolatedWt, { recursive: true });
		writeFileSync(path.join(isolatedWt, 'note.txt'), 'temp');
		assert.equal(isIsolatedWorktreePath(b.agents.workspacesDir, b.agents.workspacesDir, [archFolder]), false);
		assert.equal(isIsolatedWorktreePath(archFolder, b.agents.workspacesDir, [archFolder]), false);
		assert.equal(isIsolatedWorktreePath(path.join(b.agents.workspacesDir, '..', 'hub'), b.agents.workspacesDir, [archFolder]), false);
		assert.equal(isIsolatedWorktreePath(isolatedWt, b.agents.workspacesDir, [archFolder]), true);

		const refused = await b.agents.wipeWorktree({ id: 'tree', path: archFolder }, [archFolder]);
		assert.deepEqual([refused.removed, refused.wiped], [false, false]);

		const wiped = await b.agents.wipeWorktree({ id: 'wf', path: isolatedWt }, [archFolder]);
		assert.deepEqual([wiped.removed, wiped.wiped], [true, true]);
		assert.equal(existsSync(isolatedWt), false);
		assert.ok(b.sent().some(([method, p]) => method === 'worktree.rm' && p.worktree === 'id:wf' && p.force === true));

		// Live room accepts handoff and created events, and notifies host once per created architecture event.
		const createdSeen: string[][] = [];
		const host = (b.agents as unknown as { host: AgentsHost }).host;
		host.onArchitecturesCreated = names => { createdSeen.push([...names]); };
		const origCall = host.call;
		host.call = async (method, params) => method === 'readLiveAgents'
			? {
				ok: true,
				value: {
					sequence: 2,
					agents: [],
					events: [
						{ sequence: 1, at: '2026-12-29T22:00:00Z', agent: 'Codex', kind: 'handoff', text: 'Network ready', addresses: ['azurerm_subnet.app'] },
						{ sequence: 2, at: '2026-12-29T22:01:00Z', agent: 'Codex', kind: 'created', text: 'Created Shop', addresses: ['Shop', 'Data'] }
					]
				}
			}
			: origCall(method, params);
		host.canvas = async () => ({});
		await b.agents.sync();
		await b.agents.sync();
		assert.deepEqual(createdSeen, [['Shop', 'Data']]);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: switching architectures resets room state and never collides on canvas call id 1', async () => {
	const b = bench();
	try {
		const archA = { workspaceId: 'w', architectureId: 'arch-a', name: 'Arch A' };
		const archB = { workspaceId: 'w', architectureId: 'arch-b', name: 'Arch B' };
		let active = archA;
		const host = (b.agents as unknown as { host: AgentsHost }).host;
		host.architecture = () => active;
		const answers: { arch: string; id: number }[] = [];
		const createdSeen: string[][] = [];
		host.onArchitecturesCreated = names => { createdSeen.push([...names]); };
		host.canvas = async () => ({ design: active.name });
		const origCall = host.call;
		host.call = async (method, params) => {
			if (method === 'readLiveAgents') {
				const archId = String(params.architectureId);
				if (archId === 'arch-a') {
					return {
						ok: true,
						value: {
							sequence: 50,
							agents: [],
							events: [{ sequence: 50, at: '2026-12-30T10:00:00Z', agent: 'Codex', kind: 'created', text: 'Created A2', addresses: ['A2'] }],
							canvas: [{ id: 1, agent: 'Codex', request: { op: 'look', words: '' } }]
						}
					};
				}
				return {
					ok: true,
					value: {
						sequence: 1,
						agents: [],
						events: [{ sequence: 1, at: '2026-12-30T10:01:00Z', agent: 'Codex', kind: 'created', text: 'Created B2', addresses: ['B2'] }],
						canvas: [{ id: 1, agent: 'Codex', request: { op: 'look', words: '' } }]
					}
				};
			}
			if (method === 'answerLiveCanvas') {
				answers.push({ arch: String(params.architectureId), id: Number(params.id) });
				return { ok: true, value: { taken: true } };
			}
			return origCall(method, params);
		};
		await b.agents.show();
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 30));
		active = archB;
		await b.agents.show();
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 30));
		assert.deepEqual(answers, [{ arch: 'arch-a', id: 1 }, { arch: 'arch-b', id: 1 }]);
		assert.deepEqual(createdSeen, [['A2'], ['B2']]);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: watchActive answers Workbench own canvas edits without Agents open and retries failed answerLiveCanvas', async () => {
	const b = bench();
	try {
		const arch = { workspaceId: 'w', architectureId: 'arch-wb', name: 'Workbench Arch' };
		const host = (b.agents as unknown as { host: AgentsHost }).host;
		const answers: { id: number; answer: unknown }[] = [];
		let failFirstReply = true;
		host.canvas = async (_a, { request }) => ({ applied: true, op: request.op });
		const origCall = host.call;
		host.call = async (method, params) => {
			if (method === 'readLiveAgents') {
				return {
					ok: true,
					value: {
						sequence: 1,
						agents: [],
						events: [],
						canvas: [
							{ id: 1, agent: 'CloudForge AI Studio', own: true, request: { op: 'edit', note: 'Tidy', edits: [{ do: 'lay_out', on: 'azurerm_resource_group.rg' }] } },
							{ id: 2, agent: 'Codex', own: false, request: { op: 'edit', note: 'External', edits: [{ do: 'lay_out', on: 'azurerm_resource_group.rg' }] } }
						]
					}
				};
			}
			if (method === 'answerLiveCanvas') {
				if (params.id === 1 && failFirstReply) {
					failFirstReply = false;
					return { ok: false, error: { code: 'METHOD_NOT_FOUND' } };
				}
				answers.push({ id: Number(params.id), answer: params.answer });
				return { ok: true, value: { taken: true } };
			}
			return origCall(method, params);
		};
		// Never called show() or setLive(true): Workbench Chat still gets canvas look/edit answered.
		b.agents.watchActive(arch);
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 40));
		// Call 1 failed reply the first time so canvasTaken was cleared and retried on the next sync.
		await b.agents.sync();
		await new Promise(resolve => setTimeout(resolve, 40));
		assert.deepEqual(answers.find(entry => entry.id === 1)?.answer, { applied: true, op: 'edit' });
		assert.match(JSON.stringify(answers.find(entry => entry.id === 2)?.answer), /Live editing is off/);
	} finally { b.agents.watchActive(undefined); await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: registerArchitecture adds agent-created architectures to the running server without stealing focus', async () => {
	const b = bench();
	try {
		const fresh = { workspaceId: 'w', architectureId: 'arch-new', name: 'New Stack', project: 'My Project' };
		assert.equal(await b.agents.registerArchitecture(fresh), false, 'returns false cleanly before server starts');
		await b.agents.show();
		assert.equal(await b.agents.registerArchitecture(fresh), true);
		const added = b.sent().filter(([method, params]) => method === 'repo.add' && params.displayName === 'New Stack');
		assert.equal(added.length, 1);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});

test('agents: dropped MCP catalog entry is re-registered automatically, reconnect restores live editing, and setLive auto-heals', async () => {
	const b = bench();
	try {
		await b.agents.show();
		assert.equal(b.agents.isShared(b.open.architectureId), true);
		assert.equal(b.sent().filter(([method]) => method === 'mcpServers.add').length, 1);

		// Simulate Orca losing the MCP server entry while shared.json still looks fresh.
		const server = (b.agents as unknown as { server: { call(method: string, params?: Record<string, unknown>): Promise<unknown> } }).server;
		const sharedBefore = JSON.parse(readFileSync(path.join(b.root, 'agents-setup', 'shared.json'), 'utf8'));
		await server.call('mcpServers.remove', { id: sharedBefore[b.open.architectureId].serverId });

		// Next show() sees it dropped out of Orca's catalog and re-adds it automatically.
		await b.agents.show();
		assert.equal(b.sent().filter(([method]) => method === 'mcpServers.add').length, 2);

		// setLive(true) auto-heals if the first setMcpGrantLive fails on a stale grant.
		const host = (b.agents as unknown as { host: AgentsHost }).host;
		const origCall = host.call;
		let failFirstLive = true;
		host.call = async (method, params) => {
			if (method === 'setMcpGrantLive' && params.live === true && failFirstLive) {
				failFirstLive = false;
				return { ok: false, error: { code: 'NOT_FOUND' } };
			}
			return origCall(method, params);
		};
		await b.agents.setLive(true);
		assert.equal(b.agents.view.live, true, 'setLive auto-healed stale grant');
		assert.equal(b.sent().filter(([method]) => method === 'mcpServers.add').length, 3);

		// Explicit reconnect() force-rebinds MCP and keeps live editing turned on.
		const outcome = await b.agents.reconnect();
		assert.equal(outcome.reconnected, true);
		assert.equal(outcome.liveRestored, true);
		assert.equal(outcome.serverName, mcpServerName(b.open.name, b.open.architectureId));
		assert.equal(b.sent().filter(([method]) => method === 'mcpServers.add').length, 4);
		assert.equal(b.agents.view.live, true);

		// Reconnect pill is offered in the Agents toolbar.
		const bar = renderAgentsBar({ running: true, live: true, activeAgents: 1, pendingChanges: 0, issueCount: 0, hasArchitecture: true });
		assert.match(bar, /data-action="agentsReconnect"/);
	} finally { await b.agents.stop(); rmSync(b.root, { recursive: true, force: true }); }
});
