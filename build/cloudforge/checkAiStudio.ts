/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Starts AI Studio's two programs from a packaged application folder and lets each do its work once:
//
//   node build/cloudforge/checkAiStudio.ts <resources/app> [--require engine,agents]
//
//   engine   CloudForge Agent starts, loads CloudForge's agents and tools, and the Architect answers a message.
//   agents   The Agents tab's server starts, serves its page and answers a call.
//
// The files being there is not enough: a server that ships as CommonJS did not start at all inside this application,
// whose package.json says "type": "module". No model is needed. A stand-in on this computer answers.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { bridgeProviderConfig, engineLayout, BRIDGE_KEY_ENV, BRIDGE_PROVIDER_ID } from '../../extensions/cloudforge/src/aiStudio/aiStudioModel.ts';
import { locateAgents, startAgents } from '../../extensions/cloudforge/src/aiStudio/agentsServer.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { require: { type: 'string', default: '' } } });
const app = path.resolve(positionals[0] ?? '');
const required = values.require.split(',').filter(Boolean);
const LIMIT_MS = 90_000;
const REPLY = 'The stand-in model answered.';

function within<T>(what: string, work: Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout;
	return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${LIMIT_MS / 1000} seconds.`)), LIMIT_MS); })]).finally(() => clearTimeout(timer));
}

async function until<T>(what: string, read: () => Promise<T | undefined>): Promise<T> {
	for (const end = Date.now() + LIMIT_MS; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 200))) {
		const value = await read();
		if (value !== undefined) { return value; }
	}
	throw new Error(`${what} did not happen within ${LIMIT_MS / 1000} seconds.`);
}

/** An OpenAI-compatible model that asks for one CloudForge tool, then answers. */
async function standInModel() {
	const requests: { tools: string[]; roles: string[] }[] = [];
	const server = createServer(async (req, res) => {
		let body = '';
		for await (const chunk of req) { body += chunk; }
		const request = JSON.parse(body || '{}') as { stream?: boolean; messages?: { role: string }[]; tools?: { function: { name: string } }[] };
		const tools = (request.tools ?? []).map(tool => tool.function.name);
		const roles = (request.messages ?? []).map(message => message.role);
		if (tools.length) { requests.push({ tools, roles }); }
		const brief = tools.find(name => name.endsWith('cloudforge_brief'));
		const message = brief && !roles.includes('tool')
			? { role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: brief, arguments: '{}' } }] }
			: { role: 'assistant', content: REPLY };
		const finish = 'tool_calls' in message ? 'tool_calls' : 'stop';
		if (!request.stream) {
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }] }));
			return;
		}
		res.writeHead(200, { 'content-type': 'text/event-stream' });
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`;
		res.end(`${chunk(message, null)}${chunk({}, finish)}data: [DONE]\n\n`);
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	return { requests, baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, close: () => { server.closeAllConnections(); server.close(); } };
}

interface StudioEvent { readonly type: string; readonly sessionID?: string; readonly delta?: string; readonly name?: string; readonly status?: string; readonly message?: string; readonly output?: string }

async function checkEngine(work: string): Promise<string> {
	const layout = engineLayout(path.join(app, 'cloudforge-agent'), process.platform);
	const { Engine, Studio } = createRequire(layout.studio)(layout.studio);
	const project = path.join(work, 'architecture');
	await mkdir(project, { recursive: true });
	await writeFile(path.join(project, 'main.tf'), 'resource "azurerm_resource_group" "app" {\n  name     = "rg-app"\n  location = "uksouth"\n}\n');
	const model = await standInModel();
	const running = await within('The AI engine', Engine.start({
		command: [layout.exe], dataRoot: path.join(work, 'engine'), cwd: project, base: { ...process.env, [BRIDGE_KEY_ENV]: 'check' },
		extras: {
			plugin: { dir: layout.plugin, options: { cache: path.join(work, 'graph.json') } },
			providers: bridgeProviderConfig(model.baseURL, [{ key: 'stand-in', name: 'Stand-in', maxInputTokens: 32768, maxOutputTokens: 4096 }])
		}
	})) as { stop(): Promise<void> };
	const abort = new AbortController();
	try {
		const connection = Studio.connect(running, project);
		await until('Loading CloudForge\'s agents', async () => ((await connection.agents()) as { id: string }[]).some(agent => agent.id === 'architect') || undefined);
		const chosen = await until('Loading the model', async () => ((await connection.models()).models as { providerID: string; id: string }[]).find(item => item.providerID === BRIDGE_PROVIDER_ID));
		let text = '';
		const tools: string[] = [];
		const finished = new Promise<void>((resolve, reject) => {
			void connection.events((event: StudioEvent) => {
				if (event.type === 'text') { text += event.delta ?? ''; }
				if (event.type === 'tool' && event.status === 'done') { tools.push(event.output ?? ''); }
				if (event.type === 'failed') { reject(new Error(`The Architect failed: ${event.message}`)); }
				if (event.type === 'idle' && text) { resolve(); }
			}, abort.signal).catch((error: unknown) => { if (!abort.signal.aborted) { reject(error); } });
		});
		finished.catch(() => undefined);
		const { id } = await connection.create({ agent: 'architect', model: chosen, title: 'Check' });
		await connection.prompt(id, 'What is in this architecture?');
		await within('The Architect\'s answer', finished);
		assert.equal(text, REPLY);
		assert.ok(tools.some(output => output.includes('azurerm_resource_group')), 'The Architect did not read the architecture through CloudForge\'s tools.');
		return `${model.requests[0].tools.length} tools, the Architect read the architecture and answered`;
	} finally {
		abort.abort();
		await running.stop();
		model.close();
	}
}

async function checkAgents(work: string): Promise<string> {
	const layout = locateAgents([path.join(app, 'cloudforge-agents')], process.platform);
	assert.ok(layout, 'The Agents tab\'s files are not complete.');
	const server = await within('The Agents server', startAgents(layout, path.join(work, 'agents'), process.env));
	try {
		const page = await fetch((await server.address()).split('#')[0]);
		assert.equal(page.status, 200);
		assert.match(await page.text(), /<script/);
		assert.ok(Array.isArray((await server.call<{ worktrees: unknown[] }>('worktree.list', {})).worktrees));
		return 'its page opens and it answers';
	} finally {
		await server.stop();
	}
}

const has = (folder: string, file: string) => readFile(path.join(app, folder, file)).then(() => true, () => false);
const work = await mkdtemp(path.join(tmpdir(), 'cloudforge-check-'));
let failed = false;
for (const [name, folder, manifest, check] of [
	['engine', 'cloudforge-agent', 'cloudforge-agent.json', checkEngine],
	['agents', 'cloudforge-agents', 'cloudforge-agents.json', checkAgents]
] as const) {
	if (!await has(folder, manifest)) {
		failed ||= required.includes(name);
		console.log(`${required.includes(name) ? 'FAILED' : 'skipped'} ${name}: ${folder} is not in this application.`);
		continue;
	}
	const started = Date.now();
	try {
		console.log(`ok ${name}: ${await check(path.join(work, name))} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
	} catch (error) {
		failed = true;
		console.error(`FAILED ${name}: ${error instanceof Error ? error.message : String(error)}`);
	}
}
await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined);
process.exit(failed ? 1 : 0);
