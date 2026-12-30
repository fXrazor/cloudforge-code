/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from 'prosemirror-state';
import { asPage, linkInstead, tagBlocks, tagName, tagsIn } from './pageMoves.ts';
import { pageDocument, pageMarkdown } from './pageSchema.ts';

const page = (text: string) => EditorState.create({ doc: pageDocument(text) });
const blocks = (state: EditorState, first: number, last: number) => { let from = 0; for (let at = 0; at < first; at++) { from += state.doc.child(at).nodeSize; } let to = from; for (let at = first; at <= last; at++) { to += state.doc.child(at).nodeSize; } return [from, to] as const; };

test('a tag goes behind every chosen block, once, and comes off again', () => {
	let state = page('First\n\n- one\n- two #cost\n\n```hcl\nx = 1\n```\n\nLast'); state = state.apply(tagBlocks(state, 0, 3, 'cost')!);
	assert.equal(pageMarkdown(state.doc), 'First #cost\n\n- one\n- two #cost\n\n```hcl\nx = 1\n```\n\nLast #cost');
	state = state.apply(tagBlocks(state, 0, 3, 'cost')!); assert.equal(pageMarkdown(state.doc), 'First\n\n- one\n- two\n\n```hcl\nx = 1\n```\n\nLast');
	assert.equal(tagBlocks(state, 2, 2, 'cost'), undefined);
});
test('a heading stays clean, and a tag is no part of a title', () => {
	const state = page('## Steps\n\nStop the shop #ops'); assert.equal(pageMarkdown(state.apply(tagBlocks(state, 0, 1, 'night')!).doc), '## Steps\n\nStop the shop #ops #night'); assert.equal(asPage(state, ...blocks(state, 1, 1))!.title, 'Stop the shop');
});
test('what somebody types becomes a tag the documents can find', () => {
	assert.equal(tagName('  #Data base! '), 'Data-base'); assert.equal(tagName('2026'), undefined); assert.equal(tagName('team/ops'), 'team/ops'); assert.deepEqual(tagsIn('a #ops b #cost\n#ops [x](#here)'), ['ops', 'cost']);
});
test('blocks become a page with a title, and a link stays behind', () => {
	const state = page('Before\n\n## Restore\n\n1. Stop\n2. Start\n\nAfter'); const [from, to] = blocks(state, 1, 2); const made = asPage(state, from, to)!;
	assert.equal(made.title, 'Restore'); assert.equal(made.body, '1. Stop\n2. Start'); const next = state.apply(linkInstead(state, made.part, made.title, 'wiki/Restore')); assert.equal(pageMarkdown(next.doc), 'Before\n\n[Restore](#wiki/Restore)\n\nAfter');
	const words = page('A plain line that says what it is about'); assert.deepEqual([asPage(words, ...blocks(words, 0, 0))!.title, asPage(words, ...blocks(words, 0, 0))!.body], ['A plain line that says what it is about', 'A plain line that says what it is about']);
	const empty = page(''); assert.equal(asPage(empty, ...blocks(empty, 0, 0)), undefined);
});
