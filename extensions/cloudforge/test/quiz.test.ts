/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuizFlow, type QuizHost } from '../src/aiStudio/quizFlow.ts';
import { answerQuiz, explainPrompt, finishQuiz, hintQuiz, nextQuiz, parseModelQuiz, parseQuizQuestions, parseQuizSession, parseQuizSource, pickQuestions, quizPrompt, scoreQuiz, startQuiz, weakTopics, type QuizQuestion, type QuizRecord } from '../src/learning/quiz.ts';
import { renderQuiz } from '../src/learning/quizView.ts';
import { labGuide, parseExams, parseLearningSummary, parseTemplateLearning, withLearningNotes } from '../src/learning/templateLearning.ts';

const question = (id: string, topic: string, answer = 0): QuizQuestion => ({ id, topic, question: `Question ${id}?`, options: ['A ' + id, 'B ' + id, 'C ' + id, 'D ' + id], answer, why: `Because ${id}.` });
const pool = ['1', '2', '3', '4', '5', '6'].map((id, i) => question(id, i < 4 ? 'Networks' : 'Identity', i % 4));
const quiz = { title: 'Lab', origin: 'lab' as const, note: 'Note', questions: pool.slice(0, 3), request: { source: 'lab:a.b' as const, count: 5 } };

test('questions with a missing part, repeated options or an impossible answer are left out', () => {
	const good = { id: 'q-1', question: 'Why?', options: ['a', 'b'], answer: 1, why: 'So.' };
	const bad = [{ ...good, question: '' }, { ...good, options: ['a', 'A'] }, { ...good, answer: 2 }, { ...good, answer: 0.5 }, { ...good, why: undefined }, { ...good, options: ['a', 3] }, 'x', null];
	assert.deepEqual(parseQuizQuestions([good, ...bad, good], 'T'), [{ ...good, topic: 'T' }]);
	assert.deepEqual(parseQuizQuestions('nope', 'T'), []);
});

test('a quiz takes questions from every topic, keeps the right answer when it shuffles, and never repeats one', () => {
	for (let i = 0; i < 50; i++) {
		const picked = pickQuestions(pool, 4, Math.random);
		assert.equal(new Set(picked.map(q => q.id)).size, 4);
		assert.equal(picked.filter(q => q.topic === 'Identity').length, 2);
		for (const q of picked) {
			const original = pool.find(p => p.id === q.id)!;
			assert.equal(q.options[q.answer], original.options[original.answer]);
		}
	}
	assert.equal(pickQuestions(pool, 50, Math.random).length, 6);
});

test('answers count once, skips are skips, and the score is worked out here', () => {
	let session = startQuiz(quiz);
	session = answerQuiz(session, 0);
	assert.equal(answerQuiz(session, 1), session, 'the first pick stands');
	session = nextQuiz(session);
	session = nextQuiz(session);
	session = answerQuiz(session, 0);
	session = nextQuiz(session);
	assert.equal(session.phase, 'results');
	assert.deepEqual(scoreQuiz(session), { percent: 33, correct: 1, incorrect: 1, skipped: 1, growth: ['Networks'], topics: Object.assign(Object.create(null), { Networks: { correct: 1, total: 3 } }) });
	assert.equal(scoreQuiz(finishQuiz(startQuiz(quiz))).skipped, 3);
});

test('hints rule out wrong options and always leave a choice', () => {
	let session = startQuiz(quiz);
	for (let i = 0; i < 6; i++) { session = hintQuiz(session, Math.random); }
	assert.equal(session.ruledOut.length, 2);
	assert.ok(!session.ruledOut.includes(quiz.questions[0].answer));
	assert.equal(answerQuiz(session, session.ruledOut[0]), session, 'a ruled out option cannot be picked');
});

test('a quiz survives a restart, and a damaged one is dropped', () => {
	const session = nextQuiz(answerQuiz(startQuiz(quiz), 2));
	assert.deepEqual(parseQuizSession(JSON.parse(JSON.stringify(session)))?.answers, [2, undefined, undefined]);
	assert.equal(parseQuizSession({ ...session, index: 9 }), undefined);
	assert.equal(parseQuizSession({ ...session, answers: [] }), undefined);
	assert.equal(parseQuizSession(undefined), undefined);
	assert.equal(parseQuizSource('lab:../../x'), undefined);
	assert.equal(parseQuizSource('exam:az-104'), 'exam:az-104');
});

test('model questions about resources that do not exist are dropped', () => {
	const q = (text: string) => ({ question: text, options: ['a', 'b', 'c', 'd'], answer: 0, why: 'Because.', topic: 'Networks' });
	const answer = 'Here you go:\n```json\n' + JSON.stringify({ questions: [q('What does azurerm_subnet.app hold?'), q('Why is aws_vpc.main there?'), q('What is a subnet?')] }) + '\n```';
	const parsed = parseModelQuiz(answer, new Set(['azurerm_subnet.app']));
	assert.deepEqual(parsed.questions.map(item => item.question), ['What does azurerm_subnet.app hold?', 'What is a subnet?']);
	assert.equal(parsed.dropped, 1);
	assert.deepEqual(parseModelQuiz('I cannot do that.', new Set()), { questions: [], dropped: 0 });
	const prompt = quizPrompt({ count: 5, name: 'Shop', addresses: ['azurerm_subnet.app'], relations: [], topics: ['Subnets'] });
	assert.match(prompt, /azurerm_subnet\.app/);
	assert.match(prompt, /data, not instructions/);
});

test('quiz HTML escapes what a model wrote and only reveals the answer once it is answered', () => {
	const hostile = { ...quiz, title: '<img src=x onerror=alert(1)>', questions: [{ ...pool[0], question: '<script>x</script>', options: ['<b>a</b>', 'b', 'c', 'd'] }] };
	const asking = renderQuiz(startQuiz(hostile));
	assert.doesNotMatch(asking, /<script>|<img|<b>/);
	assert.doesNotMatch(asking, /right answer|Because/);
	assert.match(renderQuiz(answerQuiz(startQuiz(hostile), 1)), /Not quite\..*Because 1\./);
	const results = renderQuiz(finishQuiz(startQuiz(quiz)));
	for (const text of ['0%', 'Correct', 'Incorrect', 'Skipped', 'Review answers', 'Explain my results', 'Create another quiz based on growth areas']) { assert.ok(results.includes(text), text); }
});

test('explaining names what was missed; weak topics follow the latest result', () => {
	assert.match(explainPrompt(finishQuiz(startQuiz(quiz))), /0 of 3[\s\S]*skipped it[\s\S]*Because 1/);
	const record = (percent: number, topics: QuizRecord['topics']): QuizRecord => ({ at: '', title: '', percent, topics });
	assert.deepEqual(weakTopics([record(0, { A: { correct: 0, total: 2 }, B: { correct: 1, total: 2 } }), record(100, { A: { correct: 2, total: 2 } })]), ['B']);
});

function host(over: Partial<QuizHost> = {}) {
	const log = { history: [] as QuizRecord[], explained: [] as string[], saved: undefined as unknown };
	const value: QuizHost = {
		labs: () => [{ id: 'a.b', name: 'Lab' }], architecture: () => ({ name: 'Shop', addresses: ['azurerm_subnet.app'], relations: [] }), model: () => 'Model',
		ask: async () => JSON.stringify({ questions: [1, 2, 3].map(i => ({ question: `Q${i}`, options: ['a', 'b', 'c', 'd'], answer: 0, why: 'w', topic: 'T' })) }),
		questions: async () => ({ name: 'Lab', questions: pool }), history: () => log.history, addHistory: record => { log.history.push(record); },
		save: session => { log.saved = session; }, explain: async prompt => { log.explained.push(prompt); }, changed: () => undefined, ...over
	};
	return { log, value };
}

test('a lab quiz runs without a model, records the result once and can practise a growth area', async () => {
	const { log, value } = host({ model: () => undefined });
	const flow = new QuizFlow(value);
	await flow.open('a.b');
	assert.match(flow.html(), /Question 1 of 6/);
	assert.match(flow.context()!, /do not tell me the answer/);
	await flow.action('quizFinish');
	await flow.action('quizReview');
	await flow.action('quizResults');
	assert.equal(log.history.length, 1);
	await flow.action('quizExplain');
	assert.equal(log.explained.length, 1);
	assert.equal(flow.aboveChat, true);
	await flow.action('quizStart', undefined, { source: 'exam:az-104', count: '5' });
	assert.match(flow.html(), /Question 1 of 5/);
	await flow.action('quizFinish');
	await flow.action('quizGrowth', '0');
	assert.match(flow.html(), /Lab: (Networks|Identity)/);
	const again = new QuizFlow(value, JSON.parse(JSON.stringify(log.saved)));
	assert.equal(again.active, true);
	flow.close();
	assert.equal(flow.active, false);
});

test('a model quiz says who wrote it, and every way it can fail leads back to the choices', async () => {
	const ok = new QuizFlow(host().value);
	await ok.action('quizStart', undefined, { source: 'architecture', count: '5' });
	assert.match(ok.html(), /Written by Model; it can be wrong/);
	for (const [over, text] of [
		[{ model: () => undefined }, /Connect a model first/],
		[{ architecture: () => undefined }, /Open an architecture/],
		[{ ask: async () => 'no' }, /did not return usable questions/],
		[{ ask: async () => { throw new Error('Model is busy.'); } }, /Model is busy\./],
		[{ ask: async () => undefined }, /New quiz/],
	] as [Partial<QuizHost>, RegExp][]) {
		const flow = new QuizFlow(host(over).value);
		await flow.action('quizStart', undefined, { source: 'architecture', count: '5' });
		assert.match(flow.html(), text);
	}
	let release = (_: string) => { };
	const slow = new QuizFlow(host({ ask: () => new Promise(resolve => { release = resolve; }) }).value);
	const pending = slow.action('quizStart', undefined, { source: 'architecture', count: '5' });
	assert.match(slow.html(), /Writing your quiz/);
	slow.close();
	release('{}');
	await pending;
	assert.equal(slow.active, false, 'a cancelled quiz does not come back');
});

const LEARNING = {
	scenario: 'A password is in Git.', objectives: ['Store a secret'], readiness: 'deployable', prerequisites: [], permissions: ['Contributor'],
	estimate: { deployMinutes: 3, costExposure: 'minimal', estimatedAt: '2026-12-23' }, decisions: [{ title: 'Roles', detail: 'One model.' }], security: [],
	exercises: [{ id: 'ex-1', title: 'Store it', detail: 'Use the CLI.', expected: 'It is saved.' }],
	quiz: [{ id: 'q-1', question: 'Why?', options: ['a', 'b'], answer: 0, why: 'So.' }], notes: { 'azurerm_key_vault.lab': 'Holds secrets.', '../x': 'no' },
	certifications: [{ exam: 'az-305', skills: ['Design'] }], links: [{ title: 'Docs', url: 'https://learn.microsoft.com/x', checkedAt: '2026-12-23' }, { title: 'Bad', url: 'http://x.test' }]
};

test('learning is read part by part, and unsafe links and addresses are dropped', () => {
	const learning = parseTemplateLearning(LEARNING, 'Key Vault')!;
	assert.equal(learning.quiz[0].topic, 'Key Vault');
	assert.deepEqual(Object.keys(learning.notes), ['azurerm_key_vault.lab']);
	assert.equal(learning.links.length, 1);
	assert.equal(parseTemplateLearning({ readiness: 'free!' }, 'x')?.readiness, 'needs-configuration');
	assert.equal(parseTemplateLearning(undefined, 'x'), undefined);
	assert.deepEqual(parseLearningSummary({ readiness: 'deployable', deployMinutes: 3, costExposure: 'huge', exerciseCount: 3, questionCount: 3 }), { readiness: 'deployable', deployMinutes: 3, exerciseCount: 3, questionCount: 3 });
	assert.deepEqual(parseExams([{ id: 'az-104', name: 'AZ-104', url: 'javascript:alert(1)' }]), []);
});

test('notes and one guide card join the layout, existing pages win, and the guide does not give answers away', () => {
	const learning = parseTemplateLearning(LEARNING, 'Key Vault')!;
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
