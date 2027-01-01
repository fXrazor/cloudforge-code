/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, win32 } from 'node:path';

export const nativeModels = [
	{ value: 'native:claude', label: 'Claude Code', command: 'claude' },
	{ value: 'native:codex', label: 'Codex', command: 'codex' },
] as const;
export type NativeModel = Omit<typeof nativeModels[number], 'label'> & { readonly label: string; readonly modelId?: string };

export function codexModelId(value: unknown): string | undefined {
	if (value === undefined || value === '') { return undefined; }
	if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(value)) {
		throw new Error('Check the Codex model ID in Studio AI settings.');
	}
	return value;
}

export function nativeArgs(model: NativeModel): string[] {
	return model.command === 'claude'
		? ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--disable-slash-commands',
			'--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', 'user',
			'--system-prompt', 'Answer the cloud architecture request directly. Return only the requested text or JSON. Never use tools.']
		: ['exec', '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only', '--skip-git-repo-check', ...(model.modelId ? ['--model', codexModelId(model.modelId)!] : []),
			'--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'plugins', '--disable', 'hooks', '-c', 'web_search="disabled"', '-'];
}

export function nativeReply(model: NativeModel, stdout: string): string {
	if (model.command === 'codex') { return stdout.trim(); }
	try {
		const value = JSON.parse(stdout);
		if (value?.type === 'result' && !value.is_error && typeof value.result === 'string') {
			return value.result.trim();
		}
	} catch { /* Never display raw CLI output or credentials. */ }
	return '';
}

/** Why a CLI refused, as a fixed sentence. Raw CLI output is never shown: it can carry credentials. */
export function nativeFailure(model: NativeModel, stdout: string, stderr: string): string | undefined {
	let text = stderr;
	if (model.command === 'claude') {
		try { const value = JSON.parse(stdout); text = value?.is_error && typeof value.result === 'string' ? value.result : ''; } catch { return undefined; }
	}
	if (/usage limit|rate limit|\b429\b/i.test(text)) {
		const until = /try again at ([A-Z][a-z]{2} \d{1,2}(?:st|nd|rd|th)?, \d{4} \d{1,2}:\d{2} [AP]M)/.exec(text)?.[1];
		return model.label + ' has reached its usage limit.' + (until ? ' It resets ' + until + '.' : ' Try again later.');
	}
	if (/\b401\b|failed to authenticate|invalid (bearer token|api key)/i.test(text)) {
		return model.label + ' was refused sign-in (401). ' + 'Check the account in the agent settings.';
	}
	if (model.command === 'claude' && /ECONNREFUSED|connection refused/i.test(text)) {
		return model.label + ' could not connect. If its settings name a gateway on this computer (ANTHROPIC_BASE_URL), start that gateway and try again, or choose another model.';
	}
	return undefined;
}

export interface NativeLaunch { readonly file: string; readonly args: readonly string[]; readonly env?: Readonly<Record<string, string>> }

/** The program an npm or pnpm command file (`codex.cmd`) starts, as a path relative to that file. */
export function shimTarget(text: string): string | undefined {
	const targets = [...text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:js|cjs|mjs|exe))"/gi)].map(match => match[1]);
	return targets.findLast(target => !/^node\.exe$/i.test(target));
}

/**
 * How to start a command-line tool on Windows. `claude` or `codex` from npm is a `.cmd` file, which Windows starts only
 * through a shell, and a shell would read the arguments again. So the program behind it is started instead. A tool that
 * was installed after CloudForge started is not on its PATH yet, so the usual install folders are searched as well.
 */
export function windowsLaunch(command: string, environment: NodeJS.ProcessEnv, home: string, exists: (file: string) => boolean, read: (file: string) => string): NativeLaunch | undefined {
	const value = (name: string) => Object.entries(environment).find(([key]) => key.toUpperCase() === name)?.[1] ?? '';
	const folders = [
		...value('PATH').split(';').map(folder => folder.trim().replace(/^"|"$/g, '')),
		win32.join(home, '.local', 'bin'),
		value('APPDATA') && win32.join(value('APPDATA'), 'npm'),
		value('LOCALAPPDATA') && win32.join(value('LOCALAPPDATA'), 'Microsoft', 'WinGet', 'Links')
	].filter(folder => win32.isAbsolute(folder));
	for (const folder of folders) {
		const exe = win32.join(folder, `${command}.exe`);
		if (exists(exe)) { return { file: exe, args: [] }; }
		const shim = win32.join(folder, `${command}.cmd`);
		if (!exists(shim)) { continue; }
		const target = shimTarget(read(shim));
		const program = target && win32.resolve(folder, target);
		if (!program || !exists(program)) { continue; }
		return /\.exe$/i.test(program) ? { file: program, args: [] } : { file: process.execPath, args: [program], env: { ELECTRON_RUN_AS_NODE: '1' } };
	}
	return undefined;
}

const onWindows = (command: string) => process.platform === 'win32' ? windowsLaunch(command, process.env, homedir(), existsSync, file => readFileSync(file, 'utf8')) : undefined;

function nativeLaunch(command: string): NativeLaunch {
	return onWindows(command) ?? { file: command, args: [] };
}

/** Tells the AI engine where Claude Code is on Windows, where it cannot start the command file that npm installs. */
export function claudeLocation(): Record<string, string> {
	const found = process.env.OPENCODE_CLAUDE_PATH ? undefined : onWindows('claude');
	return found ? { OPENCODE_CLAUDE_PATH: found.args[0] ?? found.file } : {};
}

/** The Claude account that was chosen in CloudForge Agents, so that the chat uses the same one. Nothing for the usual one of this computer. */
export function claudeAccount(dataRoot: string): Record<string, string> {
	try {
		const folder = readFileSync(join(dataRoot, 'agents', 'claude-profiles', 'selected-host'), 'utf8').trim();
		return isAbsolute(folder) && existsSync(folder) ? { CLAUDE_CONFIG_DIR: folder } : {};
	} catch { return {}; }
}

export async function requestNative(model: NativeModel, prompt: string, signal: AbortSignal, account: Readonly<Record<string, string>> = {}): Promise<string> {
	signal.throwIfAborted();
	const cwd = await mkdtemp(join(tmpdir(), 'cloudforge-guide-'));
	try {
		signal.throwIfAborted();
		return await new Promise<string>((resolve, reject) => {
			const launch = nativeLaunch(model.command);
			const child = execFile(launch.file, [...launch.args, ...nativeArgs(model)], {
				cwd, env: { ...process.env, ...account, ...launch.env }, windowsHide: true, timeout: 150_000, maxBuffer: 1024 * 1024, encoding: 'utf8',
			}, (error, stdout, stderr) => {
				signal.removeEventListener('abort', cancel);
				if (signal.aborted) { reject(signal.reason); return; }
				const answer = !error && nativeReply(model, stdout);
				if (answer) { resolve(answer); return; }
				if (error?.code === 'ENOENT') {
					reject(new Error(model.label + ' was not found on this computer. Install it, or choose another model.'));
					return;
				}
				const reason = nativeFailure(model, stdout, stderr);
				if (reason) { reject(new Error(reason)); return; }
				reject(new Error(model.label + (error?.killed ? ' timed out.' : ' did not respond successfully.') +
					' Check the account in the agent settings, then try again.'));
			});
			const cancel = () => { child.kill(); };
			signal.addEventListener('abort', cancel, { once: true });
			child.stdin?.on('error', cancel);
			child.stdin?.end('Do not use tools or access files. ' + prompt);
		});
	} finally {
		await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
	}
}
