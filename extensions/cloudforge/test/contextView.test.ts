/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatDays, levelName, renderChats, renderContext, useRows, type ContextUse } from '../src/aiStudio/contextView.ts';

const use = (change: Partial<ContextUse> = {}): ContextUse => ({
	used: 20_000, measured: true, limit: 200_000, full: 160_000, rules: 2_000, tools: [{ name: 'cloudforge_check_design', tokens: 7_000 }], talk: 1_000, counted: 20_000, estimated: 18_000,
	groups: [
		{ id: 'chat', tokens: 1_000, count: 2, items: [] },
		{ id: 'codemode', tokens: 6_000, count: 2, items: [{ name: 'cloudforge_check_design', tokens: 4_000 }, { name: 'cloudforge_skill', tokens: 2_000 }] },
		{ id: 'baseline', tokens: 4_000, count: 2, items: [{ name: 'Agent prompt: architect', tokens: 4_000 }] },
		{ id: 'cm_catalog', tokens: 7_000, count: 1, items: [] }
	],
	cache: { last: 15_000, lastAll: 20_000, chat: 15_000, chatAll: 32_000 },
	steps: [{ read: 12_000, added: 12_000, cached: 0, group: 'baseline', label: 'x' }, { read: 20_000, added: 8_000, cached: 15_000, group: 'codemode', label: 'x' }],
	summaries: 0, cost: 0, ...change
});
const html = (parts: { html: string }[]) => parts.map(part => part.html).join('\n');
const idle = { busy: false, working: false, measuring: true };

test('the parts add up to what the model counted, and what is not known is said', () => {
	const { rows, total } = useRows(use());
	assert.equal(total, 20_000);
	assert.deepEqual(rows.map(row => [row.id, row.tokens]), [['tools', 7_000], ['rules', 4_000], ['skills', 2_000], ['talk', 1_000], ['results', 4_000], ['rest', 2_000]]);
	assert.equal(rows[1].items[0].name, 'Instructions of the agent');
});

test('estimates that are a little high are scaled, and ones that are far off stay', () => {
	assert.ok(Math.abs(useRows(use({ counted: 17_000 })).total - 17_000) <= 3);
	assert.equal(useRows(use({ counted: 9_000 })).total, 18_000);
	assert.equal(useRows(use({ counted: 0 })).total, 18_000);
});

test('the page says how full the chat is, and has every group, the calls and a list of them', () => {
	const page = html(renderContext(use(), { ...idle, model: 'GPT' }));
	assert.match(page, /<b>13%<\/b> full, 20k of 160k tokens/);
	assert.match(page, /GPT · 75% read again/);
	assert.match(page, /The model itself can read 200k/);
	assert.match(page, /Call 2: 8\.0k added, mostly tool results\. 20k in all, 75% read again/);
	assert.match(page, /This chat[\s\S]*Tool results[\s\S]*Goes along with every message[\s\S]*Tool descriptions/);
	assert.doesNotMatch(page, /style=/, 'the policy of the page refuses it');
	assert.match(html(renderContext(use(), { ...idle, busy: true })), /data-action="compactChat" disabled/);
});

test('a chat without numbers says what will be here', () => {
	assert.match(html(renderContext(undefined, { ...idle, measuring: false })), /After the first answer/);
	assert.match(html(renderContext(undefined, idle)), /Measuring/);
});

test('names from outside cannot add to the page', () => {
	const page = html(renderContext(use({ groups: [{ id: 'files', tokens: 18_000, count: 1, items: [{ name: '<img src=x>', tokens: 18_000 }] }] }), { ...idle, model: '<b>' }));
	assert.doesNotMatch(page, /<img|<b><b>|<b> ·/);
	assert.match(html(renderChats([{ id: '"><i>', title: '<i>x</i>', updated: 1, elsewhere: false }], { search: '', busy: false }, 2)), /&lt;i&gt;x/);
});

test('chats are grouped by the day on the clock', () => {
	const now = new Date(2026, 11, 28, 9).getTime();
	const chat = (id: string, updated: number) => ({ id, title: id, updated, elsewhere: id === 'late' });
	const chats = [chat('old', new Date(2026, 10, 2).getTime()), chat('late', new Date(2026, 11, 27, 23, 59).getTime()), chat('now', now), chat('week', new Date(2026, 11, 22, 1).getTime())];
	assert.deepEqual(chatDays(chats, now).map(day => [day.name, day.chats.map(item => item.id)]), [['Today', ['now']], ['Yesterday', ['late']], ['Last 7 days', ['week']], ['Older', ['old']]]);
	const page = html(renderChats(chats, { search: '', busy: false, current: 'now' }, now));
	assert.match(page, /data-id="now" aria-current="true"/);
	assert.match(page, />late<\/span><span class="pill"/);
		assert.doesNotMatch(page, /chatsEverywhere|class="dot new"/);
	const all = html(renderChats([{ ...chat('far', now), where: 'Bank / Hub', unread: true }, chat('near', now)], { search: '', busy: false, architecture: 'Shop', everywhere: true }, now));
	assert.match(all, /data-action="chatsEverywhere" aria-pressed="true"[^]*class="dot new"[^]*Bank \/ Hub/);
	assert.deepEqual([...all.matchAll(/data-action="deleteChat" data-id="(\w+)"/g)].map(found => found[1]), ['near'], 'only a chat of the open architecture');
	assert.match(html(renderChats([], { search: 'x', busy: false })), /No chat matches/);
	assert.match(html(renderChats(undefined, { search: '', busy: false })), /Looking up/);
});

test('thinking levels have plain names, also ones that are not known', () => {
	assert.deepEqual(['high', 'ultra'].map(levelName), ['Much thinking', 'Ultra']);
});
