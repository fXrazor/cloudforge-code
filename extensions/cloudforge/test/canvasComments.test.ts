/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { addComment, canvasComments, commentsFileFor, nodeAddress, readComments, replyToComment, resolveComment } from '../src/aiStudio/canvasComments.ts';
import { renderComments } from '../src/aiStudio/aiStudioView.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

test('canvas comments: add, reply, resolve and draw only open ones', () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'cf-comments-'));
	const file = commentsFileFor(dir, 'arch/1');
	assert.equal(path.basename(file), 'arch_1.json');
	const first = addComment(file, { target: 'azurerm_subnet.app', text: '  No NSG on this subnet.  ', severity: 'warning', author: 'Architect', sourceFile: 'network.tf', line: 12 });
	assert.ok(first);
	assert.equal(first.text, 'No NSG on this subnet.');
	assert.equal(addComment(file, { target: 'azurerm_subnet.app', text: '   ', author: 'user' }), undefined);
	const second = addComment(file, { target: 'azurerm_storage_account.logs', text: 'Why LRS?', author: 'user' });
	assert.ok(second);
	assert.ok(replyToComment(file, first.id, { text: 'Added in the proposal.', author: 'Architect' }));
	assert.ok(resolveComment(file, second.id));
	assert.equal(resolveComment(file, 'cnope', true), false);
	const stored = readComments(file);
	assert.equal(stored.length, 2);
	const drawn = canvasComments(stored);
	assert.deepEqual(drawn.items.map(i => i.target), ['azurerm_subnet.app']);
	assert.equal(drawn.items[0].replies, 1);
	assert.equal(drawn.items[0].lastReply, 'Architect: Added in the proposal.');
	// The agent engine writes the same format (cloudforge-context comments.ts).
	assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 1);
	writeFileSync(file, '{ broken');
	assert.deepEqual(readComments(file), []);
	rmSync(dir, { recursive: true, force: true });
});

test('canvas comments: addresses, panel cards and the pin message', () => {
	assert.equal(nodeAddress({ kind: 'resource', resourceType: 'azurerm_subnet', name: 'app' }), 'azurerm_subnet.app');
	assert.equal(nodeAddress({ kind: 'data', resourceType: 'azurerm_client_config', name: 'current' }), 'data.azurerm_client_config.current');
	assert.equal(nodeAddress({ kind: 'module', resourceType: null, name: 'network' }), 'module.network');
	assert.equal(nodeAddress({ kind: 'variable', resourceType: null, name: 'location' }), undefined);
	const html = renderComments([{ id: 'cabc', target: 'azurerm_subnet.app', text: '<b>x</b>', severity: 'risk', author: 'Reviewer', replies: [] }], 'cabc');
	assert.match(html, /Canvas comments \(1\)/);
	assert.match(html, /data-action="commentResolve" data-id="cabc"/);
	assert.match(html, /class="comment sev-risk focused"/);
	assert.ok(!html.includes('<b>x</b>'));
	assert.equal(renderComments([]), '');
	assert.deepEqual(parseWebviewMessage({ type: 'canvasComment', action: 'ask', id: 'cabc123' }), { type: 'canvasComment', action: 'ask', id: 'cabc123' });
	assert.equal(parseWebviewMessage({ type: 'canvasComment', action: 'delete', id: 'cabc' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'canvasComment', action: 'open', id: '../x' }), undefined);
});

test('subscriptions: only connected, problem-free accounts add models; env providers never do', async () => {
	const { allowedModels, modelLabel } = await import('../src/aiStudio/aiStudioModel.ts');
	const { renderAccounts, renderEngineState } = await import('../src/aiStudio/aiStudioView.ts');
	const models = [
		{ providerID: 'cloudforge', id: 'a', name: 'Bridge' },
		{ providerID: 'claude-agent', id: 'opus', name: 'Opus 5.5' },
		{ providerID: 'openai', id: 'gpt', name: 'GPT' },
		{ providerID: 'amazon-bedrock', id: 'x', name: 'Bedrock' },
	];
	const accounts = [
		{ id: 'claude' as const, providerID: 'claude-agent', name: 'Claude', connected: true },
		{ id: 'chatgpt' as const, providerID: 'openai', name: 'ChatGPT (Codex)', connected: false },
	];
	assert.deepEqual(allowedModels(models, accounts, true).map(m => m.id), ['a', 'opus']);
	assert.deepEqual(allowedModels(models, accounts, false).map(m => m.id), ['a']);
	assert.deepEqual(allowedModels(models, [{ ...accounts[0], problem: { message: 'Not logged in' } }], true).map(m => m.id), ['a']);
	assert.equal(modelLabel(models[1]), 'Claude · Opus 5.5');
	assert.equal(modelLabel(models[0]), 'Bridge');
	const html = renderAccounts(accounts);
	assert.match(html, /account ok/);
	assert.match(html, /data-action="signInChatGPT"/);
	assert.match(renderEngineState({ state: 'ready' }, false, html), /Use your Claude or ChatGPT subscription/);
});
