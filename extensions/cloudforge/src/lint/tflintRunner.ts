/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs TFLint (`tflint --format=json --no-color`) read-only over an architecture folder.
// Optional & external (https://github.com/terraform-linters/tflint): resolves `unavailable`
// cleanly when `tflint` is not on PATH, never downloads binaries, and never throws.

import { spawn as nodeSpawn } from 'node:child_process';
import { parseTflintReport, tflintArgs, type TflintFinding } from './tflintScan.ts';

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

/**
 * Runs TFLint over `folder`. Note: TFLint exits with code `0` (clean) or `2` (issues found)
 * when JSON output is valid; exit `1`/`3` indicates an execution error.
 */
export function lintWithTflint(
	folder: string,
	spawn: TflintSpawnLike = nodeSpawn as unknown as TflintSpawnLike,
	timeoutMs: number = DEFAULT_TIMEOUT_MS,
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
			child = spawn('tflint', tflintArgs(), { cwd: folder, windowsHide: true });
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
			// TFLint exit codes: 0 = no issues, 2 = issues found (valid JSON on stdout)
			if (code !== 0 && code !== 2) {
				const detail = stderr.trim().split(/\r?\n/)[0] || `TFLint exited with code ${code ?? 'unknown'}.`;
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
