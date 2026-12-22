/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
		return model.label + ' was refused sign-in (401). ' + (model.command === 'claude'
			? 'Check the gateway token in your Claude Code settings, or run claude auth login.'
			: 'Run codex login in a terminal.');
	}
	return undefined;
}

export async function requestNative(model: NativeModel, prompt: string, signal: AbortSignal): Promise<string> {
	signal.throwIfAborted();
	const cwd = await mkdtemp(join(tmpdir(), 'cloudforge-guide-'));
	try {
		signal.throwIfAborted();
		return await new Promise<string>((resolve, reject) => {
			const child = execFile(model.command, nativeArgs(model), {
				cwd, windowsHide: true, timeout: 150_000, maxBuffer: 1024 * 1024, encoding: 'utf8',
			}, (error, stdout, stderr) => {
				signal.removeEventListener('abort', cancel);
				if (signal.aborted) { reject(signal.reason); return; }
				const answer = !error && nativeReply(model, stdout);
				if (answer) { resolve(answer); return; }
				if (error?.code === 'ENOENT') {
					reject(new Error('Install ' + model.label + ' on PATH and restart CloudForge.'));
					return;
				}
				const login = model.command === 'claude' ? 'claude auth login' : 'codex login';
				const reason = nativeFailure(model, stdout, stderr);
				if (reason) { reject(new Error(reason)); return; }
				reject(new Error(model.label + (error?.killed ? ' timed out.' : ' did not respond successfully.') +
					' Check your configured provider or gateway, or sign in with ' + login + ' in a terminal and retry.'));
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
