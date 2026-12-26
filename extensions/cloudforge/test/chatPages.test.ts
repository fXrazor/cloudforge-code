/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { taggedElements } from '../src/aiStudio/chatContext.ts';
import { applyEvent, chatFill, emptyTranscript } from '../src/aiStudio/aiStudioModel.ts';
import { buildStudioHtml } from '../src/aiStudio/aiStudioView.ts';
import { mentionAt, mentionsFor, parseCanvasTagList, parseCanvasTags } from '../src/canvas/studioAi.ts';
import { Meaning, nearness } from '../src/documents/meaning.ts';
import { PassageFinder, passagesText, type Passage, type PassagePage } from '../src/documents/passages.ts';

const meaning = new Meaning(readFileSync(new URL('../search/potion-base-8M.bin', import.meta.url)));

test('Words with the same meaning are near each other', () => {
	const near = (a: string, b: string) => nearness(meaning.of(a)!, meaning.of(b)!); assert.ok(near('cost', 'spend') > near('cost', 'network') + .1); assert.equal(meaning.of(''), undefined);
	assert.throws(() => new Meaning(new Uint8Array(40)));
});

test('A page that says it in other words is found by meaning, and not by words', () => {
	const page = (path: string, text: string): PassagePage => ({ path, title: path, text });
	const pages = [page('docs/a.md', '# Spend\n\nMonthly spend is too high. Buy reserved instances to lower the bill.'), page('docs/b.md', '# Subnets\n\nEach region has two subnets.'), page('docs/c.md', '# Naming\n\nStorage accounts start with st.')];
	const question = 'How do we make this cheaper?'; assert.deepEqual(new PassageFinder().find(pages, question), []); assert.equal(new PassageFinder().find(pages, question, { meaning })[0]?.path, 'docs/a.md');
	assert.deepEqual(new PassageFinder().find(pages, 'What is the capital of France?', { meaning }), []);
});

test('A page somebody added goes along whole, and does not push out the rest', () => {
	const part = (path: string, text: string, score: number): Passage => ({ path, title: path, heading: '', line: 1, text, score }); const text = passagesText([part('found.md', 'found', 1), part('added.md', 'x'.repeat(9000), Infinity), part('long.md', 'y'.repeat(20_000), Infinity)])!;
	assert.ok(text.includes('x'.repeat(9000)) && text.includes('found')); assert.match(text, /cut here, read the file/); assert.ok(!text.includes('y'.repeat(12_001)));
});

test('"@" looks for pages while words follow it', () => {
	assert.deepEqual(mentionAt('see @rest', 9), { from: 4, words: 'rest' }); assert.deepEqual(mentionAt('@', 1), { from: 0, words: '' }); assert.equal(mentionAt('me@example.com', 14), undefined); assert.equal(mentionAt('look @ this', 11), undefined); assert.equal(mentionAt('see @rest now', 3), undefined);
	const all = [{ ref: 'page:docs/Old restore.md', name: 'Old restore', kind: 'Note' }, { ref: 'page:docs/Restore.md', name: 'Restore', kind: 'Runbook' }, { ref: 'azurerm_storage_account.main', name: 'main', kind: 'Storage' }];
	assert.deepEqual(mentionsFor(all, 'rest').map(tag => tag.name), ['Restore', 'Old restore']); assert.equal(mentionsFor(all, 'runbook')[0].name, 'Restore'); assert.equal(mentionsFor(all, '').length, 3);
	assert.equal(parseCanvasTags(all)?.length, 3); assert.equal(parseCanvasTagList([...all, { ref: 'x\n', name: '', kind: '' }]).length, 3);
	const told = taggedElements([all[1], all[2]])!; assert.match(told, /docs\/Restore\.md/); assert.ok(told.indexOf('docs/Restore.md') < told.indexOf('azurerm_storage_account.main')); assert.doesNotMatch(taggedElements([all[1]])!, /canvas/);
});

test('A chat says how full it is before its start is summed up', () => {
	assert.equal(chatFill(undefined), undefined); assert.deepEqual([chatFill({ used: 40_000, limit: 200_000, full: 160_000 })!.percent, chatFill({ used: 40_000, limit: 200_000, full: 160_000 })!.near], [25, false]); assert.equal(chatFill({ used: 130_000, limit: 200_000, full: 160_000 })!.near, true); assert.equal(chatFill({ used: 999, limit: 1, full: 1 })!.percent, 100);
	const after = applyEvent({ ...emptyTranscript, sessionID: 's' }, { type: 'compacted', sessionID: 's' }); assert.match(JSON.stringify(after.items), /summed up/);
});

test('The script of the side panel is whole', () => {
	const html = buildStudioHtml('n', 'x'); for (const [, script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) { new Function(script); }
});
