/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs Trivy (`trivy config`) over a folder and parses its JSON report. Trivy is optional and
// external: when it is not installed the result is `unavailable` and the caller skips the scan
// and says so. No vscode imports; the spawn function is injectable so this is unit tested in Node.

import { spawn as nodeSpawn } from 'node:child_process';
import { parseTrivyReport, trivyConfigArgs, type TrivyFinding } from './trivyScan.ts';

export type TrivyScanResult =
	| { readonly status: 'ok'; readonly findings: readonly TrivyFinding[]; readonly truncated: boolean }
	/** Trivy is not installed (or could not be started); the caller should say so and continue. */
	| { readonly status: 'unavailable' }
	| { readonly status: 'failed'; readonly message: string };

/** The subset of a child process this runner uses, so tests can pass a fake. */
export interface ChildLike {
	readonly stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
	readonly stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
	on(event: 'error', listener: (error: NodeJS.ErrnoException) => unknown): unknown;
	on(event: 'close', listener: (code: number | null) => unknown): unknown;
	kill(): unknown;
}

export type SpawnLike = (command: string, args: readonly string[], options?: { readonly windowsHide?: boolean }) => ChildLike;

const DEFAULT_TIMEOUT_MS = 120_000;
/** stdout is capped so a pathological report cannot exhaust memory. */
const MAX_STDOUT = 8_000_000;

/**
 * Scans `folder` with Trivy. Resolves `unavailable` when Trivy is not installed, `failed` on a
 * non-zero exit or unparseable output, and `ok` with the parsed findings otherwise. Never throws.
 */
export function scanWithTrivy(
	folder: string,
	spawn: SpawnLike = nodeSpawn as unknown as SpawnLike,
	timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<TrivyScanResult> {
	return new Promise(resolve => {
		let settled = false;
		const finish = (result: TrivyScanResult) => {
			if (!settled) {
				settled = true;
				resolve(result);
			}
		};
		let child: ChildLike;
		try {
			child = spawn('trivy', trivyConfigArgs(folder), { windowsHide: true });
		} catch {
			finish({ status: 'unavailable' });
			return;
		}
		let stdout = '';
		let stderr = '';
		const timer = setTimeout(() => {
			try { child.kill(); } catch { /* ignore */ }
			finish({ status: 'failed', message: 'Trivy timed out.' });
		}, timeoutMs);
		child.stdout?.on('data', chunk => {
			stdout += chunk.toString();
			if (stdout.length > MAX_STDOUT) {
				try { child.kill(); } catch { /* ignore */ }
			}
		});
		child.stderr?.on('data', chunk => { stderr += chunk.toString(); });
		child.on('error', error => {
			clearTimeout(timer);
			finish(error && error.code === 'ENOENT' ? { status: 'unavailable' } : { status: 'failed', message: 'Could not start Trivy.' });
		});
		child.on('close', code => {
			clearTimeout(timer);
			if (code !== 0) {
				finish({ status: 'failed', message: stderr.trim().slice(0, 512) || `Trivy exited with code ${code}.` });
				return;
			}
			try {
				const report = JSON.parse(stdout) as unknown;
				const { findings, truncated } = parseTrivyReport(report);
				finish({ status: 'ok', findings, truncated });
			} catch {
				finish({ status: 'failed', message: 'Could not parse the Trivy report.' });
			}
		});
	});
}