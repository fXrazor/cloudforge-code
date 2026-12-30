/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agents: starts, stops and talks to Orca's server. Node only, so the tests can run a real one.

import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { chmod, copyFile, link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { agentLink, agentsLayout, engineStamp, loopbackUrl, parseReady, parseRuntime, serverArgs, serverEnvironment, type AgentsLayout, type RpcCall, type Runtime } from './agentsModel.ts';

const START_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 8_000;
const CALL_TIMEOUT_MS = 20_000;
/** How often a window looks whether the server of another window is still there. */
const WATCH_MS = 5_000;
/** Two windows that open together start it at the same moment. The later one waits this long for the first, then tries again. */
const JOIN_MS = 10_000;
const JOIN_TRIES = 3;
/** What the server says when another one has its data folder. */
const TAKEN = /OrcadInstanceLockError|already owns the data root/;
const MAX_REPLY = 8 * 1024 * 1024;
/** The version of Orca's task rules this client was written for. The server refuses any other. */
const ORCHESTRATION_CONTRACT = 1;

export function locateAgents(candidates: readonly string[], platform: NodeJS.Platform): AgentsLayout | undefined {
	for (const dir of candidates) {
		let runtimes: string[] = [];
		try { runtimes = readdirSync(path.join(dir, 'runtimes')); } catch { continue; }
		const layout = agentsLayout(dir, platform, runtimes);
		if (layout && existsSync(layout.node) && existsSync(layout.server) && existsSync(path.join(layout.web, 'web-index.html'))) { return layout; }
	}
	return undefined;
}

/** One request on the server's local pipe. The key in `runtime` only works for programs of the same user. */
export function rpc<T = unknown>(runtime: Runtime, method: string, params: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
	return new Promise((resolve, reject) => {
		const id = randomUUID();
		const socket = connect(runtime.endpoint);
		let received = '';
		const finish = (error?: Error, value?: T) => {
			socket.destroy();
			if (error) { reject(error); } else { resolve(value as T); }
		};
		socket.setEncoding('utf8');
		socket.setTimeout(timeoutMs, () => finish(new Error(`CloudForge Agents did not answer in time (${method}).`)));
		socket.once('error', () => finish(new Error('CloudForge Agents is not running.')));
		socket.once('close', () => finish(new Error(`CloudForge Agents closed the connection (${method}).`)));
		const contract = method.startsWith('orchestration.') ? { orchestrationContractVersion: ORCHESTRATION_CONTRACT, orchestrationRequestId: id } : {};
		socket.once('connect', () => socket.write(JSON.stringify({ id, authToken: runtime.authToken, method, params, ...contract }) + '\n'));
		socket.on('data', (chunk: string) => {
			received += chunk;
			if (received.length > MAX_REPLY) { finish(new Error(`CloudForge Agents sent too much (${method}).`)); return; }
			for (let end = received.indexOf('\n'); end >= 0; end = received.indexOf('\n')) {
				const line = received.slice(0, end);
				received = received.slice(end + 1);
				let reply: { id?: unknown; ok?: unknown; result?: T; error?: { code?: unknown; message?: unknown } };
				try { reply = JSON.parse(line); } catch { continue; }
				if (reply?.id !== id || typeof reply.ok !== 'boolean') { continue; }
				if (reply.ok) { finish(undefined, reply.result); } else { finish(new Error(`CloudForge Agents refused ${method}: ${String(reply.error?.message ?? reply.error?.code ?? 'unknown').slice(0, 200)}`)); }
				return;
			}
		});
	});
}

async function readRuntime(dataDir: string): Promise<Runtime | undefined> {
	try {
		return parseRuntime(JSON.parse(await readFile(path.join(dataDir, 'orca-runtime.json'), 'utf8')));
	} catch {
		return undefined;
	}
}

function portIsFree(port: number): Promise<boolean> {
	return new Promise(resolve => {
		const probe = createServer();
		probe.once('error', () => resolve(false));
		probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
	});
}

/** The port of last time when it is still free. The interface keeps its layout and theme per address. */
async function preferredPort(file: string): Promise<number> {
	const saved = Number(await readFile(file, 'utf8').catch(() => ''));
	return Number.isInteger(saved) && saved > 1023 && saved < 65536 && await portIsFree(saved) ? saved : 0;
}

export interface AgentsServer {
	readonly runtime: Runtime;
	/** False when another CloudForge window started it. */
	readonly owned: boolean;
	call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
	/** A fresh address for one view. Each address signs in once. */
	address(): Promise<string>;
	stop(): Promise<void>;
	/** Resolves when the server has gone, with what it last said. */
	readonly closed: Promise<string>;
}

function serverFor(runtime: Runtime, child: ChildProcess | undefined, first: string | undefined, closed: Promise<string>): AgentsServer {
	let unused = first;
	const call = <T>(method: string, params?: Record<string, unknown>) => rpc<T>(runtime, method, params);
	return {
		runtime,
		owned: !!child,
		call,
		closed,
		async address() {
			if (unused) {
				const url = unused;
				unused = undefined;
				return url;
			}
			const offer = await call<{ webClientUrl?: unknown }>('pairing.createOffer', { scope: 'runtime', address: runtime.address });
			const url = loopbackUrl(offer?.webClientUrl);
			if (!url) { throw new Error('CloudForge Agents did not give an address.'); }
			return url;
		},
		async stop() {
			if (!child) { return; }
			if (child.connected) { child.disconnect(); }
			const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
			await closed;
			clearTimeout(timer);
		}
	};
}

const answers = (runtime: Runtime) => rpc(runtime, 'status.get', {}, 3_000).then(() => true, () => false);

/** The server that another CloudForge window runs on the same data. */
async function join(dataDir: string): Promise<AgentsServer | undefined> {
	const runtime = await readRuntime(dataDir);
	return runtime && await answers(runtime) ? joinedServer(runtime) : undefined;
}

/** It ends with the window that started it, and nothing tells this window, so it looks. One missed answer is not the end. */
function joinedServer(runtime: Runtime): AgentsServer {
	let over: (said: string) => void = () => undefined;
	const closed = new Promise<string>(resolve => { over = resolve; });
	let left = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const look = (missed: number) => {
		timer = setTimeout(async () => {
			if (left) { return; }
			if (await answers(runtime)) { look(0); } else if (missed) { over(''); } else { look(1); }
		}, missed ? 1_000 : WATCH_MS);
		timer.unref();
	};
	look(0);
	return { ...serverFor(runtime, undefined, undefined, closed), async stop() { left = true; clearTimeout(timer); over(''); } };
}

/** Starts the server, or joins the one another CloudForge window already runs on the same data. */
export async function startAgents(layout: AgentsLayout, dataDir: string, base: NodeJS.ProcessEnv, timeoutMs = START_TIMEOUT_MS): Promise<AgentsServer> {
	await mkdir(dataDir, { recursive: true, mode: 0o700 });
	for (let attempt = 1; ; attempt++) {
		const running = await join(dataDir);
		if (running) { return running; }
		try {
			return await launchAgents(layout, dataDir, base, timeoutMs);
		} catch (error) {
			if (!(error instanceof Error) || !TAKEN.test(error.message)) { throw error; }
			// Another window is starting it, or still closing it after a reload.
			for (const until = Date.now() + JOIN_MS; Date.now() < until;) {
				await new Promise(resolve => setTimeout(resolve, 500));
				const other = await join(dataDir);
				if (other) { return other; }
			}
			if (attempt === JOIN_TRIES) { throw new Error('CloudForge Agents is already running, but it does not answer. Close the other CloudForge windows and try again.'); }
		}
	}
}

async function launchAgents(layout: AgentsLayout, dataDir: string, base: NodeJS.ProcessEnv, timeoutMs: number): Promise<AgentsServer> {
	// The views of the last run are gone, so nothing that signed in then may sign in now.
	await rm(path.join(dataDir, 'orca-devices.json'), { force: true });
	const portFile = path.join(dataDir, 'cloudforge-port');
	const child = spawn(layout.node, serverArgs(layout, await preferredPort(portFile)), {
		cwd: dataDir,
		env: serverEnvironment(base, dataDir),
		stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
		windowsHide: true
	});
	let said = '';
	child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { said = (said + chunk).slice(-2000); });
	const closed = new Promise<string>(resolve => child.once('exit', () => resolve(said.trim())));
	const failed = new Promise<never>((_, reject) => child.once('error', reject));
	const ready = new Promise<{ url: string; port: number }>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('CloudForge Agents did not start in time.')), timeoutMs);
		// The reader stays attached, so later output never fills the pipe.
		createInterface({ input: child.stdout! }).on('line', line => {
			const value = parseReady(line);
			if (value) { clearTimeout(timer); resolve(value); }
		});
		void closed.then(message => { clearTimeout(timer); reject(new Error(message || 'CloudForge Agents stopped while it was starting.')); });
	});
	try {
		const { url, port } = await Promise.race([ready, failed]);
		const runtime = await readRuntime(dataDir);
		if (!runtime) { throw new Error('CloudForge Agents started without its local connection.'); }
		await writeFile(portFile, String(port), 'utf8').catch(() => undefined);
		return serverFor(runtime, child, url, closed);
	} catch (error) {
		child.kill();
		throw error;
	}
}

export async function callAll(server: Pick<AgentsServer, 'call'>, calls: readonly RpcCall[]): Promise<void> {
	for (const { method, params } of calls) { await server.call(method, params); }
}

/** Offers the engine under the file name Orca knows. A second name for the same file where the disk allows it, else a copy. */
export async function linkEngine(exe: string, dataRoot: string, platform: NodeJS.Platform): Promise<string> {
	const target = agentLink(dataRoot, platform);
	const marker = `${target}.source`;
	const stamp = `${exe}\n${engineStamp(await stat(exe))}`;
	if (existsSync(target) && await readFile(marker, 'utf8').catch(() => '') === stamp) { return target; }
	await mkdir(path.dirname(target), { recursive: true });
	const next = `${target}.${process.pid}.new`;
	await rm(next, { force: true });
	await link(exe, next).catch(() => copyFile(exe, next));
	if (platform !== 'win32') { await chmod(next, 0o755).catch(() => undefined); }
	// An agent that still runs keeps the old file open. Then the old engine stays until it is closed.
	const moved = await rename(next, target).then(() => true, () => false);
	if (moved) { await writeFile(marker, stamp, 'utf8'); } else { await rm(next, { force: true }); }
	if (!existsSync(target)) { throw new Error('CloudForge Agent could not be prepared for CloudForge Agents.'); }
	return target;
}
