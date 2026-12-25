/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { addComment, askAboutCanvas, canvasComments, commentsFileFor, dropEdits, nodeAddress, onlyDraws, parseAnswer, parseEdits, readComments, replyToComment, resolveComment } from '../src/aiStudio/canvasComments.ts';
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
});

test('canvas comments: a question keeps the comment and the proposed edits, and says when it fails', async () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'cf-comments-'));
	const file = commentsFileFor(dir, 'arch');
	let changes = 0;
	const changed = () => { changes++; };
	const edits = [{ do: 'rename', on: 'this', to: 'web' }];
	const model = { label: 'Codex', request: async (prompt: string) => prompt === 'fail' ? Promise.reject(new Error('No access.')) : 'Sure:\n```json\n' + JSON.stringify({ say: 'I would rename it.', edits }) + '\n```' };
	const first = await askAboutCanvas(file, { requestId: 1, target: 'canvas:note-1', text: 'Rename this to web', prompt: 'question' }, {}, model, changed);
	assert.ok(first.id && !first.problem && changes === 2);
	const drawn = canvasComments(readComments(file), 'Codex');
	assert.equal(drawn.model, 'Codex');
	assert.deepEqual(drawn.items[0].edits, edits);
	assert.deepEqual(drawn.items[0].thread, [{ author: 'Codex', text: 'I would rename it.' }]);
	await askAboutCanvas(file, { requestId: 2, target: 'canvas:note-1', text: '', id: first.id, prompt: 'question' }, {}, model, changed);
	assert.equal(readComments(file)[0].replies.length, 1, 'an answer put right replaces the first one');
	const again = await askAboutCanvas(file, { requestId: 2, target: 'canvas:note-1', text: '', id: first.id, prompt: 'fail' }, {}, model, changed);
	assert.deepEqual(again, { requestId: 2, id: first.id, problem: 'No access.' });
	assert.equal((await askAboutCanvas(file, { requestId: 3, target: 'canvas:note-1', text: 'x', prompt: 'question' }, {}, undefined, changed)).problem, 'Choose a model first. The comment is saved.');
	assert.equal((await askAboutCanvas(file, { requestId: 4, target: 'canvas:note-1', text: 'x', id: 'cgone' }, {}, model, changed)).problem, 'That comment is no longer there.');
	dropEdits(file, first.id);
	assert.equal(readComments(file)[0].edits, undefined);
	assert.deepEqual(parseAnswer('It holds {the} logs.'), { say: 'It holds {the} logs.' });
	assert.deepEqual(parseAnswer('{"say":"ok","edits":["x"]}'), { say: 'ok' });
	assert.equal(parseEdits(Array.from({ length: 61 }, () => ({}))), undefined);
	rmSync(dir, { recursive: true, force: true });
});

test('canvas comments: what the canvas may ask is checked', () => {
	const ask = { type: 'canvasAsk', requestId: 1, target: 'azurerm_subnet.app', text: ' Rename this ', prompt: 'q' };
	assert.deepEqual(parseWebviewMessage(ask), { ...ask, text: 'Rename this' });
	assert.ok(parseWebviewMessage({ ...ask, target: 'canvas:3f0c-11', prompt: undefined }));
	assert.ok(parseWebviewMessage({ ...ask, text: '', id: 'c1' }));
	for (const wrong of [{ text: '' }, { text: 'x'.repeat(2001) }, { prompt: 'x'.repeat(60_001) }, { id: '../x' }, { target: 'a b' }, { requestId: 1.5 }]) { assert.equal(parseWebviewMessage({ ...ask, ...wrong }), undefined, JSON.stringify(wrong).slice(0, 60)); }
	assert.ok(parseWebviewMessage({ type: 'canvasComment', action: 'applied', id: 'c1' }));
	assert.equal(parseWebviewMessage({ type: 'canvasComment', action: 'delete', id: 'c1' }), undefined);
});

test('only a new comment of an agent that just draws goes onto the canvas by itself', () => {
	const comment = { id: 'c1', target: 'azurerm_subnet.app', text: 'The risks', severity: 'info' as const, author: 'Architect', createdAt: '', resolved: false, replies: [], edits: [{ do: 'add_diagram', mermaid: 'mindmap' }, { do: 'add_board', as: 'b' }, { do: 'edit_board', on: 'b', change: 'change card' }, { do: 'edit_board', on: 'Plan', change: 'add card' }] };
	const cases = [comment, { ...comment, edits: undefined }, { ...comment, edits: [...comment.edits, { do: 'add_resource' }] }, { ...comment, edits: [{ do: 'edit_board', on: 'b', change: 'delete card' }] }, { ...comment, edits: [null] }, { ...comment, author: 'user' }, { ...comment, resolved: true }];
	assert.deepEqual(cases.map(onlyDraws), [true, false, false, false, false, false, false]);
});
