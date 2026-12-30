/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BridgeModel } from '../src/aiStudio/aiStudioModel.ts';
import { choiceGroups, CHOICES_HTML, CHOICES_SCRIPT, providerIconSvg, withFavourite, withRecent } from '../src/aiStudio/chatPickers.ts';
import { buildModelPicker, openRouterName, pickerModel } from '../src/aiStudio/modelPicker.ts';

test('a model says where it comes from, who made it and what it costs', () => {
	const facts = (more: Partial<BridgeModel>): BridgeModel => ({ key: 'k', name: 'n', maxInputTokens: 200000, maxOutputTokens: 1, ...more });
	const plain = (...args: Parameters<typeof pickerModel>) => JSON.parse(JSON.stringify(pickerModel(...args)));
	assert.deepEqual([
		plain('a', { providerID: 'cloudforge', name: 'Anthropic: Claude (beta) (OpenRouter)' }, facts({ source: 'OpenRouter', price: '$3 in, $15 out per million tokens', tools: true, local: false })),
		plain('b', { providerID: 'cloudforge', name: 'qwen3:8b (Ollama)' }, facts({ source: 'Ollama (Local)', local: true, tools: false, sizeBytes: 5e9 })),
		plain('c', { providerID: 'cloudforge', name: 'GPT (copilot)' }, facts({ source: 'copilot' })),
		plain('d', { providerID: 'claude-agent', name: 'Opus' }, undefined),
		openRouterName('Google: Gemma 4 (free)')
	], [
		{ value: 'a', source: 'OpenRouter', maker: 'Anthropic', name: 'Claude (beta)', context: 200000, price: '$3 in, $15 out per million tokens', local: false, tools: true },
		{ value: 'b', source: 'Ollama (Local)', name: 'qwen3:8b', context: 200000, local: true, tools: false, sizeBytes: 5e9 },
		{ value: 'c', source: 'GitHub Copilot', name: 'GPT', context: 200000 },
		{ value: 'd', source: 'Claude', name: 'Opus' },
		{ maker: 'Google', name: 'Gemma 4' }
	]);
});

test('the dialog groups models by maker, counts each source and escapes names', () => {
	const html = buildModelPicker('n', 'x', 'Model', [
		{ value: '1', name: 'Opus', source: 'Claude' },
		{ value: '2', name: '<b>', source: 'OpenRouter', maker: 'Meta', price: 'Free', context: 1_000_000 },
		{ value: '3', name: 'Llama', source: 'OpenRouter', maker: 'Meta', price: '$1 in, $2 out per million tokens' }
	], '1', []);
	assert.deepEqual([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map(match => match[1]), ['Claude', 'OpenRouter · Meta']);
	assert.deepEqual([...html.matchAll(/data-kind="([^"]*)".*?class="count">(\d+)/g)].map(match => match.slice(1)), [['', '3'], ['free', '1'], ['Claude', '1'], ['OpenRouter', '2']]);
	assert.deepEqual([...html.matchAll(/data-value="(\d)"[^>]*aria-selected="true"/g)].map(match => match[1]), ['1']);
	assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b>') && html.includes('1M tokens') && !html.includes('<footer>'));
});

test('favourites come first, then the recent ones, and each model stands in one place', () => {
	const choices = ['a', 'b', 'c', 'd'].map(value => ({ value, name: value, group: value < 'c' ? 'Claude' : 'OpenRouter' }));
	assert.deepEqual(choiceGroups(choices, ['c', 'gone'], ['c', 'a']).map(group => [group.name, group.rows.map(row => row.value + (row.starred ? '*' : ''))]), [['Favourites', ['c*']], ['Recent', ['a']], ['Claude', ['b']], ['OpenRouter', ['d']]]);
	assert.deepEqual(withFavourite(withFavourite(['a'], 'b'), 'a'), ['b']);
	assert.deepEqual(withRecent(['a', 'b', 'c', 'd', 'e'], 'c'), ['c', 'a', 'b', 'd', 'e']);
	assert.equal(withRecent(['a', 'b', 'c', 'd', 'e'], 'f').length, 5);
	const html = buildModelPicker('n', 'x', 'Model', [{ value: '1', name: 'Opus', source: 'Claude' }, { value: '2', name: 'GPT', source: 'ChatGPT' }], '1', [], ['2'], ['2', '1']);
	assert.deepEqual([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map(match => match[1]), ['Favourites', 'Recent', 'Claude', 'ChatGPT']);
	assert.equal(html.match(/class="star" aria-pressed="true"/g)?.length, 2);
});

test('the bottom-bar model picker includes an Orca-style provider icon rail and Free filter', () => {
	assert.ok(CHOICES_HTML.includes('id="choicesRail"'));
	assert.ok(CHOICES_HTML.includes('id="choicesFree"'));
	assert.ok(CHOICES_SCRIPT.includes('iconForProvider'));
	assert.ok(CHOICES_SCRIPT.includes('Manage providers'));
	assert.ok(providerIconSvg('openrouter').includes('<svg'));
	assert.ok(providerIconSvg('Claude').includes('<svg'));
	assert.ok(providerIconSvg('ChatGPT').includes('<svg'));
	assert.ok(providerIconSvg('Google AI Ultra').includes('<svg'));
});
