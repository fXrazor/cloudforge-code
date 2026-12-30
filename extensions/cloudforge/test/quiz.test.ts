/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAgentQuiz, parseQuizQuestions, parseQuizSource } from '../src/learning/quiz.ts';
import { labGuide, learningText, parseExams, parseLearningSummary, parseTemplateLearning, withLearningNotes } from '../src/learning/templateLearning.ts';

test('questions with a missing part, repeated options or an impossible answer are left out', () => {
	const good = { id: 'q-1', question: 'Why?', options: ['a', 'b'], answer: 1, why: 'So.' };
	const bad = [{ ...good, question: '' }, { ...good, options: ['a', 'A'] }, { ...good, answer: 2 }, { ...good, answer: 0.5 }, { ...good, why: undefined }, { ...good, options: ['a', 3] }, 'x', null];
	assert.deepEqual(parseQuizQuestions([good, ...bad, good], 'T'), [{ ...good, topic: 'T' }]);
	assert.deepEqual(parseQuizQuestions('nope', 'T'), []);
});

test('an agent\'s quiz says who wrote it and is limited; only known sources are opened', () => {
	const raw = { title: 'Subnets', author: 'Teach', questions: Array.from({ length: 30 }, (_, i) => ({ question: `Q${i}`, options: ['a', 'b', 'c'], answer: 1, why: 'w' })) };
	const quiz = parseAgentQuiz(raw, Math.random)!;
	assert.equal(quiz.questions.length, 15);
	assert.ok(quiz.questions.every(q => q.options[q.answer] === 'b'));
	assert.match(quiz.note, /Written by Teach.*can be wrong/);
	assert.equal(parseAgentQuiz({ questions: [] }, Math.random), undefined);
	assert.equal(parseQuizSource('lab:../../x'), undefined);
	assert.equal(parseQuizSource('exam:az-104'), 'exam:az-104');
	assert.equal(parseQuizSource('topic'), 'topic');
});

const LEARNING = {
	scenario: 'A password is in Git.', objectives: ['Store a secret'], readiness: 'deployable', prerequisites: [], permissions: ['Contributor'],
	estimate: { deployMinutes: 3, costExposure: 'minimal', estimatedAt: '2026-12-23' }, decisions: [{ title: 'Roles', detail: 'One model.' }], security: [],
	exercises: [{ id: 'ex-1', title: 'Store it', detail: 'Use the CLI.', expected: 'It is saved.' }],
	quiz: [{ id: 'q-1', question: 'Why?', options: ['a', 'b'], answer: 0, why: 'So.' }], notes: { 'azurerm_key_vault.lab': 'Holds secrets.', '../x': 'no' },
	certifications: [{ exam: 'az-305', skills: ['Design'] }], links: [{ title: 'Docs', url: 'https://learn.microsoft.com/x', checkedAt: '2026-12-23' }, { title: 'Bad', url: 'http://x.test' }]
};

test('learning is read part by part, and unsafe links and addresses are dropped', () => {
	const learning = parseTemplateLearning(LEARNING)!;
	assert.ok(!('quiz' in learning), 'the questions in a template are not used');
	assert.match(learningText(learning, 'A vault.'), /^A vault\.\nA password is in Git\.\nGoal: Store a secret\n[^]*azurerm_key_vault\.lab: Holds secrets\.\nExercise: Store it\. Use the CLI\. Result: It is saved\.$/);
	assert.deepEqual(Object.keys(learning.notes), ['azurerm_key_vault.lab']);
	assert.equal(learning.links.length, 1);
	assert.equal(parseTemplateLearning({ readiness: 'free!' })?.readiness, 'needs-configuration');
	assert.equal(parseTemplateLearning(undefined), undefined);
	assert.deepEqual(parseLearningSummary({ readiness: 'deployable', deployMinutes: 3, costExposure: 'huge', exerciseCount: 3, questionCount: 3 }), { readiness: 'deployable', deployMinutes: 3, exerciseCount: 3 });
	assert.deepEqual(parseExams([{ id: 'az-104', name: 'AZ-104', url: 'javascript:alert(1)' }]), []);
});

test('notes and one guide card join the layout, existing pages win, and the guide does not give answers away', () => {
	const learning = parseTemplateLearning(LEARNING)!;
	const layout = { schemaVersion: '1.0.0', resources: { 'azurerm_key_vault.lab': { position: { x: 100, y: 0 } }, 'azurerm_resource_group.lab': { position: { x: 0, y: 0 }, containerSize: { width: 400, height: 300 }, doc: { kind: 'adr', body: 'Mine' } } } };
	const taught = withLearningNotes(layout, { ...learning, notes: { ...learning.notes, 'azurerm_resource_group.lab': 'Theirs' } }, { title: 'Lab: Key Vault' }) as { resources: Record<string, { doc?: { body: string } }>; items: { id: string; position: { x: number }; doc: { body: string } }[] };
	assert.equal(taught.resources['azurerm_key_vault.lab'].doc?.body, 'Holds secrets.');
	assert.equal(taught.resources['azurerm_resource_group.lab'].doc?.body, 'Mine');
	assert.equal(taught.items.length, 1);
	assert.ok(taught.items[0].position.x >= 400);
	assert.match(labGuide(learning), /- \[ \] \*\*Store it\*\*/);
	assert.doesNotMatch(labGuide(learning), /It is saved/);
	assert.equal((withLearningNotes(taught, learning, { title: 'x' }) as typeof taught).items.length, 1, 'no second card');
	assert.equal(withLearningNotes(layout, undefined, { title: 'x' }), layout);
});
