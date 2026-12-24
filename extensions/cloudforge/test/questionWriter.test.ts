/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreed, keyOf, objectsWith, onlyKnown, pickShapes, pickSubject, readWritten, secondLookPrompt, writePrompt, writtenDocument, type Assignment } from '../src/learning/questionWriter.ts';
import type { Certification } from '../src/learning/study.ts';
import { fakeWriter, PAGE, question, QUOTE } from './fixtures/fakeWriter.ts';

const work: Assignment = { about: 'NAT gateways', pages: [PAGE], domains: ['Networking'], topics: ['nat gateway'], level: 'exam', before: ['An older question'], shapes: ['singleChoice', 'ordering'] };
const reply = (...questions: object[]) => JSON.stringify({ questions });
const read = (...questions: object[]) => readWritten(reply(...questions), work, Math.random);

test('the model is asked for a situation, a sentence from the page, and nothing it wrote before', () => {
	const prompt = writePrompt(work, () => 0.2);
	for (const part of [/Write 2 new practice questions/, /Never ask what a service is/, /copied exactly from the page/, /An older question/, /Subjects: nat gateway/, /"kind":"ordering"/, /It is zonal/]) { assert.match(prompt, part); }
	assert.doesNotMatch(writePrompt({ ...work, pages: [], before: [] }, Math.random), /"quote" is that sentence|exist already/);
	assert.match(writePrompt({ ...work, material: 'Resources: azurerm_subnet.app' }, Math.random), /invent no other resources[^]*azurerm_subnet\.app/);
});

test('options change places and the key goes with them, in every form', () => {
	for (let i = 0; i < 30; i++) {
		const [one, two, order, match, facts] = read(
			question(), question({ kind: 'multipleChoice', options: ['A. right 1', 'B. no', 'C. right 2', 'D. never', 'E. nope'], answer: 'C, A' }), question({ kind: 'ordering', options: ['third', 'first', 'second'], answer: ['B', 'C', 'A'] }),
			question({ kind: 'matching', statements: ['needs x', 'needs y'], options: ['y', 'x', 'z'], answer: '1: B, 2: A' }), question({ kind: 'statements', options: undefined, statements: ['s1', 's2'], answer: '1: yes, 2: No' })
		);
		const at = (q: typeof one, letter: string) => q.options[letter.charCodeAt(0) - 65];
		assert.equal(at(one, one.answer), 'right');
		assert.deepEqual(two.answer.split(', ').map(letter => at(two, letter)).sort(), ['right 1', 'right 2']);
		assert.match(two.question, /Choose two\.$/);
		assert.deepEqual(order.answer.split(', ').map(letter => at(order, letter)), ['first', 'second', 'third']);
		assert.deepEqual(match.answer.split(', ').map(pair => at(match, pair.slice(3))), ['x', 'y']);
		assert.equal(facts.answer, '1: Yes, 2: No');
		assert.deepEqual(keyOf(facts), { type: 'pairs', pairs: { 1: 'yes', 2: 'no' } });
		assert.deepEqual(keyOf(one), { type: 'options', ids: [one.answer] });
	}
});

test('a question without proof, with a key that does not fit, or cut off halfway is left out', () => {
	assert.equal(read(question())[0].evidence?.quote, QUOTE);
	assert.equal(read(question({ quote: 'A NAT gateway is always free of charge.' }), question({ quote: 'one virtual network' }), question({ answer: 'E' }), question({ answer: 'A, B' }), question({ scenario: '' }), question({ options: ['same', 'Same', 'x'] }), question({ explanation: undefined })).length, 0);
	const cut = reply(question(), question());
	assert.equal(readWritten(cut.slice(0, -40), work, Math.random).length, 1);
	assert.equal(readWritten('I "cannot" do that.', work, Math.random).length, 0);
	assert.equal(readWritten(reply(question({ quote: undefined })), { pages: [] }, Math.random).length, 1, 'without pages there is nothing to prove');
	assert.equal(objectsWith('{"a":{"question":"x"}}', 'question').length, 1);
});

test('the second look has no key in it, and only what it answers the same way stays', () => {
	const written = read(question(), question(), question());
	const prompt = secondLookPrompt(written, [PAGE]);
	assert.doesNotMatch(prompt, /The rule decides/);
	assert.equal(agreed(fakeWriter()(prompt), written).length, 3);
	assert.deepEqual(agreed(fakeWriter(undefined, (letter, n) => n === 1 ? letter : null)(prompt), written), [written[0]]);
	assert.equal(agreed('no idea', written).length, 0);
});

test('forms and subjects vary, and what went badly comes up more often', () => {
	const shapes = pickShapes(10, Math.random);
	assert.equal(shapes.filter(kind => kind === 'singleChoice').length, 6);
	const certification = { id: 'x', domains: [{ name: 'Good', min: 50, topics: ['a', 'b', 'c', 'd'] }, { name: 'Weak', min: 50, topics: ['e'] }] } as unknown as Certification;
	const done = (name: string, right: number) => ({ name, questions: 10, tried: 10, answers: 10, right, first: right, helped: 0, known: 0 });
	const picks = Array.from({ length: 2000 }, () => pickSubject(certification, [{ id: 'x', domains: [done('Good', 10), done('Weak', 0)] }], Math.random)!);
	const weak = picks.filter(pick => pick.domain === 'Weak').length;
	assert.ok(weak > 1350 && weak < 1650, `${weak} of 2000`);
	assert.ok(picks.every(pick => pick.topics.length === (pick.domain === 'Weak' ? 1 : 3)));
});

test('a question about a resource that is not there is known, and a sentence from a document goes into the explanation', () => {
	const [mine, other] = read(question({ scenario: 'azurerm_subnet.app is full.' }), question({ scenario: 'aws_vpc.main is full.' }));
	assert.deepEqual([mine, other].map(q => onlyKnown(q, new Set(['azurerm_subnet.app']))), [true, false]);
	const saved = (url: string) => (JSON.parse(writtenDocument([{ ...mine, evidence: { title: 'Page 3 of notes.pdf', url, quote: QUOTE } }])) as { questions: { explanation: string; evidence?: unknown }[] }).questions[0];
	assert.equal(saved('document:2').explanation, `The rule decides.\n\nPage 3 of notes.pdf: "${QUOTE}"`);
	assert.equal(saved('https://learn.microsoft.com/x').explanation, 'The rule decides.');
	assert.ok(!('evidence' in saved('document:2')));
});
