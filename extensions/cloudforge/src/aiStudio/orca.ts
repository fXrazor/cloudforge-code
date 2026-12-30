/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { join, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import type { NativeModel } from './nativeModels.ts';

export const roles = ['Planner', 'Builder', 'Reviewer'] as const;
export type Role = typeof roles[number];
export interface Coordinator { id: string; path: string }
export interface OrcaOptions {
	models: readonly NativeModel[];
	current: () => NativeModel | undefined;
	pick: (choices: Coordinator[]) => Promise<Coordinator | undefined>;
	request: (model: NativeModel, prompt: string, signal: AbortSignal) => Promise<string>;
	cli?: typeof localOrca;
}

function invalid(): never {
	throw new Error('CloudForge Agents returned an unexpected response. Check the local run before trying again.');
}

export function localOrca(args: string[]): Promise<Record<string, unknown>> {
	const exe = process.env.ORCA_CLI_COMMAND || (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'));
	if (!exe || !isAbsolute(exe)) { throw new Error('CloudForge Agents is not installed. It ships with the CloudForge installer.'); }
	return new Promise((resolve, reject) => {
		// Do not abort a mutation mid-flight. Wait for its receipt so we can clean up the owned terminal.
		execFile(exe, [...args, '--environment', 'local', '--json'], {
			windowsHide: true, cwd: tmpdir(), timeout: 15000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8'
		}, (error, stdout) => {
			try {
				const reply = JSON.parse(stdout);
				if (!error && reply?.ok === true && reply.result && typeof reply.result === 'object') {
					resolve(reply.result);
					return;
				}
			} catch { /* Do not expose raw terminal output. */ }
			reject(new Error('CloudForge Agents did not confirm ' + args.slice(0, 2).join(' ') + '. Check CloudForge Agents for unfinished work before retrying.'));
		});
	});
}

type Call = (method: string, params: Record<string, unknown>) => Promise<unknown>;

/** The same commands, answered by the server that ships with CloudForge. No separate Orca is needed. */
export function builtInOrca(call: Call): typeof localOrca {
	return async args => {
		const [noun, verb, ...rest] = args;
		const flag = (name: string) => {
			const at = rest.indexOf('--' + name);
			return at < 0 ? undefined : rest[at + 1];
		};
		const ask = async (method: string, params: Record<string, unknown>) => {
			const result = await call(method, params);
			if (!result || typeof result !== 'object') { invalid(); }
			return result as Record<string, Record<string, unknown>>;
		};
		const owner = { run: flag('run'), callerTerminalHandle: flag('from') };
		switch (noun + ' ' + verb) {
			case 'worktree list': return ask('worktree.list', {});
			case 'terminal create': return ask('terminal.create', { worktree: flag('worktree'), title: flag('title') });
			case 'terminal close': return ask('terminal.close', { terminal: flag('terminal') });
			case 'orchestration run-create': return { runId: (await ask('orchestration.runCreate', { objective: flag('objective'), from: flag('from') })).run?.id };
			case 'orchestration task-create': {
				const { task } = await ask('orchestration.taskCreate', { spec: flag('spec'), deps: flag('deps'), ...owner });
				return { taskId: task?.id, status: task?.status };
			}
			case 'orchestration task-list': return ask('orchestration.taskList', { ready: rest.includes('--ready') || undefined, ...owner });
			case 'orchestration task-update': {
				const { task } = await ask('orchestration.taskUpdate', { id: flag('id'), status: flag('status'), ...owner });
				return { taskId: task?.id, status: task?.status };
			}
			default: throw new Error('Unknown CloudForge Agents command.');
		}
	};
}

export async function localContexts(cli = localOrca): Promise<Coordinator[]> {
	let worktrees: unknown;
	try {
		({ worktrees } = await cli(['worktree', 'list']));
	} catch {
		throw new Error('Could not list local workspaces. Open CloudForge Agents and try again. No run was started.');
	}
	if (!Array.isArray(worktrees)) { invalid(); }
	const choices = worktrees.filter(w => w?.hostId === 'local' && !w.isArchived && !w.isBare &&
		typeof w.id === 'string' && w.id && typeof w.path === 'string' && w.path).map(w => ({ id: w.id, path: w.path }));
	if (!choices.length) { throw new Error('Open an architecture in CloudForge Agents first.'); }
	return choices;
}

function identifier(value: unknown, prefix: string): string {
	if (typeof value !== 'string' || !value.startsWith(prefix + '_') || !/^[a-z]+_[a-z0-9-]{4,100}$/i.test(value)) { invalid(); }
	return value;
}

/** One owned terminal and run. Only role names and status cross the local Orca boundary. */
export class OrcaRun {
	private terminal = '';
	private run = '';
	private readonly tasks: string[] = [];
	private index = 0;
	private uncertain = false;
	private readonly cli: typeof localOrca;
	constructor(cli = localOrca) { this.cli = cli; }

	get id() { return this.run; }

	private async command(action: string, ...args: string[]) {
		return this.cli(['orchestration', action, ...args, '--from', this.terminal, ...(this.run ? ['--run', this.run] : [])]);
	}

	async start(context: Coordinator, signal: AbortSignal) {
		signal.throwIfAborted();
		const { terminal } = await this.cli(['terminal', 'create', '--worktree', 'id:' + context.id, '--title', 'CloudForge Studio']);
		if (!terminal || typeof terminal !== 'object' || !('handle' in terminal)) { invalid(); }
		this.terminal = identifier(terminal.handle, 'term');
		if (!('worktreeId' in terminal) || terminal.worktreeId !== context.id) { invalid(); }
		signal.throwIfAborted();
		this.run = identifier((await this.command('run-create', '--objective', 'CloudForge Studio design')).runId, 'run');
		for (const role of roles) {
			signal.throwIfAborted();
			const deps = this.tasks.length ? ['--deps', JSON.stringify(this.tasks.slice(-1))] : [];
			const task = await this.command('task-create', '--spec', role, ...deps);
			const id = identifier(task.taskId, 'task');
			if (this.tasks.includes(id) || task.status !== (this.tasks.length ? 'pending' : 'ready')) { invalid(); }
			this.tasks.push(id);
		}
	}

	async ready(role: Role, signal: AbortSignal) {
		signal.throwIfAborted();
		const { tasks, runId } = await this.command('task-list', '--ready');
		signal.throwIfAborted();
		if (runId !== this.run || roles[this.index] !== role || !Array.isArray(tasks) || tasks.length !== 1 ||
			tasks[0]?.id !== this.tasks[this.index] || tasks[0]?.status !== 'ready') {
			throw new Error('CloudForge Agents did not release the expected ' + role + ' task. Check the run in CloudForge Agents.');
		}
	}

	private async update(id: string, status: 'completed' | 'failed') {
		this.uncertain = true;
		const result = await this.command('task-update', '--id', id, '--status', status);
		if (result.taskId !== id || result.status !== status) { invalid(); }
		this.uncertain = false;
	}

	async complete(role: Role, signal: AbortSignal) {
		signal.throwIfAborted();
		if (roles[this.index] !== role || !this.tasks[this.index]) { invalid(); }
		await this.update(this.tasks[this.index], 'completed');
		this.index++;
		signal.throwIfAborted();
	}

	async close() {
		if (!this.terminal) { return; }
		let incomplete = this.uncertain;
		try {
			if (!incomplete) {
				for (const task of this.tasks.slice(this.index).reverse()) { await this.update(task, 'failed'); }
			}
		} catch { incomplete = true; }
		const handle = this.terminal;
		this.terminal = '';
		try {
			const { close } = await this.cli(['terminal', 'close', '--terminal', handle]);
			if (!close || typeof close !== 'object' || !('handle' in close) || close.handle !== handle || !('ptyKilled' in close) || close.ptyKilled !== true) { incomplete = true; }
		} catch { incomplete = true; }
		if (incomplete) { throw new Error('Check CloudForge Agents for unfinished tasks or a remaining CloudForge Studio terminal. Run ' + this.run); }
	}
}
