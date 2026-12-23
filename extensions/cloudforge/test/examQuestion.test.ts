/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attach, examSteps, isExamQuestion, parseFoundPages, withoutAttached } from '../src/aiStudio/examQuestion.ts';

const user = (text: string) => ({ kind: 'user' as const, id: text, text });

test('only a question with lettered options is an exam question', () => {
	for (const text of ['Which one?\nA. One\nB. Two', 'You need to restore a file.\nA) Backup\nB) Snapshot\nC) Copy', 'Pick one?\n (A) x\n (B) y']) {
		assert.equal(isExamQuestion(text), true, text);
	}
	for (const text of ['What is an NSG?', 'Steps:\nA. First\nB. Then', 'Which?\nB. Two\nC. Three', 'What does A. mean?', '']) {
		assert.equal(isExamQuestion(text), false, text);
	}
});

test('the next steps stay through the person\'s pick and end with another question', () => {
	const exam = user('Which one?\nA. One\nB. Two');
	const ids = (...texts: string[]) => examSteps([exam, ...texts.map(user)]).map(step => step.id);
	assert.deepEqual(ids(), ['answer', 'build', 'quiz']);
	assert.deepEqual(ids('B'), ['answer', 'build', 'quiz']);
	assert.deepEqual(ids('b.', 'Show the answer and why.'), ['build', 'quiz']);
	assert.deepEqual(ids('Tell me about storage'), []);
	assert.deepEqual(examSteps([]), []);
});

test('what CloudForge adds can be taken off again', () => {
	assert.equal(attach('Hi', [undefined, undefined]), 'Hi');
	const sent = attach('Hi', ['one', undefined, 'two']);
	assert.ok(sent.endsWith('one\n\ntwo'));
	assert.equal(withoutAttached(sent), 'Hi');
	assert.equal(withoutAttached('Hi'), 'Hi');
});

test('odd search results are left out', () => {
	for (const value of [undefined, null, {}, { results: [] }, { results: [null, 5, { title: 'x' }] }]) {
		assert.equal(parseFoundPages(value), undefined);
	}
	assert.match(parseFoundPages({ results: [{ title: 'T"', url: 'https://a.b/c', text: 'x', state: 'similar' }] })!.text, /title="T\\"" url="https:\/\/a\.b\/c" state="may be out of date"/);
});
