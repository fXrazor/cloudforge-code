/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs TFLint (`tflint --format=json --no-color`) read-only over an architecture folder.
// Optional & external (https://github.com/terraform-linters/tflint): resolves `unavailable`
// cleanly when TFLint is not installed, never downloads binaries, and never throws.

import { execFile, spawn as nodeSpawn } from 'node:child_process';
import * as path from 'node:path';
import { parseTflintReport, tflintArgs, tflintRefusal, type TflintFinding } from './tflintScan.ts';

export type TflintRunResult =
	| { readonly status: 'ok'; readonly findings: readonly TflintFinding[]; readonly truncated: boolean }
	| { readonly status: 'unavailable' }
	| { readonly status: 'failed'; readonly message: string };

export interface TflintChildLike {
	readonly stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
	readonly stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
	on(event: 'error', listener: (error: NodeJS.ErrnoException) => unknown): unknown;
	on(event: 'close', listener: (code: number | null) => unknown): unknown;
	kill(): unknown;
}

export type TflintSpawnLike = (
	command: string,
	args: readonly string[],
	options?: { readonly cwd?: string; readonly windowsHide?: boolean },
) => TflintChildLike;

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_STDOUT = 8_000_000;

/** Fetches the rulesets that `configFile` names. Resolves with what went wrong, or undefined. Only on request. */
export function initTflint(command: string, configFile: string): Promise<string | undefined> {
	return new Promise(resolve => {
		execFile(command, ['--init', '--no-color', '--config=' + configFile], { cwd: path.dirname(configFile), windowsHide: true, timeout: 300_000 }, (error, _stdout, stderr) =>
			resolve(error ? (stderr.trim().split(/\r?\n/)[0] || error.message).slice(0, 300) : undefined));
	});
}

/**
 * Runs TFLint over `folder`. It exits with `0` (clean), `2` (issues found) or `1` (an error). With `1` it
 * prints JSON too: the place in a file that it could not read, or why it could not run at all.
 */
export function lintWithTflint(
	folder: string,
	spawn: TflintSpawnLike = nodeSpawn as unknown as TflintSpawnLike,
	timeoutMs: number = DEFAULT_TIMEOUT_MS,
	options: { readonly command?: string; readonly configFile?: string } = {},
): Promise<TflintRunResult> {
	return new Promise(resolve => {
		let settled = false;
		const finish = (result: TflintRunResult) => {
			if (!settled) {
				settled = true;
				resolve(result);
			}
		};
		let child: TflintChildLike;
		try {
			child = spawn(options.command ?? 'tflint', tflintArgs(options.configFile), { cwd: folder, windowsHide: true });
		} catch {
			finish({ status: 'unavailable' });
			return;
		}
		let stdout = '';
		let stderr = '';
		let overflowed = false;
		const timer = setTimeout(() => {
			try { child.kill(); } catch { /* ignore */ }
			finish({ status: 'failed', message: 'TFLint timed out.' });
		}, timeoutMs);

		child.stdout?.on('data', chunk => {
			if (overflowed) { return; }
			stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
			if (stdout.length > MAX_STDOUT) {
				overflowed = true;
				try { child.kill(); } catch { /* ignore */ }
				clearTimeout(timer);
				finish({ status: 'failed', message: 'TFLint output exceeded the 8 MiB safety cap.' });
			}
		});
		child.stderr?.on('data', chunk => {
			if (stderr.length < 4096) {
				stderr += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
			}
		});
		child.on('error', error => {
			clearTimeout(timer);
			if (error.code === 'ENOENT') {
				finish({ status: 'unavailable' });
				return;
			}
			finish({ status: 'failed', message: error.message || 'Could not start TFLint.' });
		});
		child.on('close', code => {
			clearTimeout(timer);
			if (settled) { return; }
			const refusal = code === 1 ? tflintRefusal(stdout) : undefined;
			if (code !== 0 && code !== 2 && (code !== 1 || !stdout.trim() || refusal)) {
				const detail = refusal || stderr.trim().split(/\r?\n/)[0] || `TFLint exited with code ${code ?? 'unknown'}.`;
				finish({ status: 'failed', message: detail });
				return;
			}
			try {
				const parsed = JSON.parse(stdout || '{}');
				const { findings, truncated } = parseTflintReport(parsed);
				finish({ status: 'ok', findings, truncated });
			} catch {
				finish({ status: 'failed', message: 'TFLint did not return readable JSON.' });
			}
		});
	});
}
