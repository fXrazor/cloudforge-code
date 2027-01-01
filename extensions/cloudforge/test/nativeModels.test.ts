/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeAccount, nativeArgs, nativeFailure, nativeModels, nativeReply, requestNative, shimTarget, windowsLaunch } from '../src/aiStudio/nativeModels.ts';

const [claude, codex] = nativeModels;

test('guided CLI invocations keep prompts out of arguments and disable workspace tools', () => {
	const args = nativeArgs(claude);
	assert.ok(args.includes('--no-session-persistence'));
	assert.ok(args.includes('--strict-mcp-config'));
	assert.equal(args[args.indexOf('--tools') + 1], '');
	const flags = nativeArgs(codex);
	assert.equal(flags.at(-1), '-');
	assert.ok(flags.includes('--ephemeral'));
	assert.ok(flags.includes('--ignore-user-config'));
	assert.equal(flags[flags.indexOf('--sandbox') + 1], 'read-only');
	assert.ok(flags.includes('shell_tool'));
});

test('Claude errors cannot masquerade as answers, and Codex preserves design JSON', () => {
	const result = { type: 'result', subtype: 'success', result: 'OK' };
	assert.equal(nativeReply(claude, JSON.stringify(result)), 'OK');
	assert.equal(nativeReply(claude, JSON.stringify({ ...result, is_error: true })), '');
	assert.equal(nativeReply(claude, 'unexpected diagnostic'), '');
	assert.equal(nativeReply(codex, '  {"question":"Where?"}  '), '{"question":"Where?"}');
});

test('a refused request says why without repeating CLI output', () => {
	assert.deepEqual([
		nativeFailure(claude, JSON.stringify({ is_error: true, result: 'Failed to authenticate. API Error: 401 Invalid bearer token' }), ''),
		nativeFailure(codex, '', 'ERROR: You’ve hit your usage limit. Upgrade or try again at Dec 27th, 2026 9:23 AM.'),
		nativeFailure(claude, JSON.stringify({ is_error: true, result: 'API Error: Connection refused (ECONNREFUSED) http://127.0.0.1:1/secret' }), ''),
		nativeFailure(codex, '', 'something secret'),
	], [
		'Claude Code was refused sign-in (401). Check the account in the agent settings.',
		'Codex has reached its usage limit. It resets Dec 27th, 2026 9:23 AM.',
		'Claude Code could not connect. If its settings name a gateway on this computer (ANTHROPIC_BASE_URL), start that gateway and try again, or choose another model.',
		undefined,
	]);
});

test('on Windows the program behind an npm command file is started, without a shell', () => {
	const npm = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';
	const pnpm = '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\..\\global\\codex.js" %*\r\n)';
	const claudeShim = '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*';
	assert.equal(shimTarget(npm), 'node_modules\\@openai\\codex\\bin\\codex.js');
	assert.equal(shimTarget(pnpm), '..\\global\\codex.js');
	assert.equal(shimTarget('echo hello'), undefined);
	const files: Record<string, string> = {
		'C:\\tools\\codex.cmd': npm, 'C:\\tools\\node_modules\\@openai\\codex\\bin\\codex.js': '',
		'C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd': claudeShim, 'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe': ''
	};
	const find = (command: string, environment: NodeJS.ProcessEnv) => windowsLaunch(command, environment, 'C:\\Users\\a', file => file in files, file => files[file]);
	const environment = { Path: 'relative;"C:\\tools";C:\\Windows', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' };
	assert.deepEqual(find('codex', environment), { file: process.execPath, args: ['C:\\tools\\node_modules\\@openai\\codex\\bin\\codex.js'], env: { ELECTRON_RUN_AS_NODE: '1' } });
	assert.deepEqual(find('claude', environment), { file: 'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe', args: [] });
	assert.equal(find('claude', { Path: 'C:\\tools' }), undefined);
	files['C:\\Users\\a\\.local\\bin\\claude.exe'] = '';
	assert.equal(find('claude', {})?.file, 'C:\\Users\\a\\.local\\bin\\claude.exe');
});

test('cancellation before dispatch starts neither CLI', async () => {
	for (const model of nativeModels) {
		await assert.rejects(requestNative(model, 'unused', AbortSignal.abort()), { name: 'AbortError' });
	}
});

test('explicit smaller Codex models use one fixed argument and reject flags', () => {
	const args = nativeArgs({ ...codex, modelId: 'gpt-6-luna' });
	assert.equal(args[args.indexOf('--model') + 1], 'gpt-6-luna');
	assert.throws(() => nativeArgs({ ...codex, modelId: '--sandbox' }));
	assert.ok(!nativeArgs(codex).includes('--model'));
});

test('the chat uses the Claude account that was chosen in CloudForge Agents', () => {
	const root = mkdtempSync(join(tmpdir(), 'cf-account-'));
	const folder = join(root, 'agents', 'claude-profiles');
	mkdirSync(join(folder, 'work', 'home'), { recursive: true });
	assert.deepEqual(claudeAccount(root), {});
	writeFileSync(join(folder, 'selected-host'), '');
	assert.deepEqual(claudeAccount(root), {}, 'the usual account of this computer');
	writeFileSync(join(folder, 'selected-host'), join(folder, 'work', 'home'));
	assert.deepEqual(claudeAccount(root), { CLAUDE_CONFIG_DIR: join(folder, 'work', 'home') });
	writeFileSync(join(folder, 'selected-host'), join(folder, 'gone'));
	assert.deepEqual(claudeAccount(root), {});
});
