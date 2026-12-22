/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nativeArgs, nativeFailure, nativeModels, nativeReply, requestNative } from '../src/aiStudio/nativeModels.ts';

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
		nativeFailure(codex, '', 'something secret'),
	], [
		'Claude Code was refused sign-in (401). Check the gateway token in your Claude Code settings, or run claude auth login.',
		'Codex has reached its usage limit. It resets Dec 27th, 2026 9:23 AM.',
		undefined,
	]);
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
