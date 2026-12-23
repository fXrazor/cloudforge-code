/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { answerText, complete, domainLevel, editOf, parseAnswer, parseProfile, profileText, questionText, quizDocument, readEdit, readKey, weakDomains, type StudyQuestion } from '../src/learning/study.ts';
import { CONCEPT_RULES, conceptHints, findConcept, readResources, solve, wordHint } from '../src/learning/conceptRules.ts';
import { checkPrompt, readCheck } from '../src/learning/studyCheck.ts';

const base = { id: 'q-1', scenario: '', tables: [], statements: [], figures: [], source: { document: 'az-104.md', importedAt: '2026-12-23T12:00:00Z' }, confidence: 100, problems: [] } as const;

/** The mandatory AZ-104 example of the Phase II brief. */
const nsg: StudyQuestion = {
	...base, kind: 'singleChoice', scenario: 'Your company has an Azure subscription named `TDSubcription1`. It contains the following resources:',
	tables: [{ header: ['Name', 'Type', 'Region', 'Resource Group'], rows: [['TDVnet1', 'Virtual Network', 'Southeast Asia', 'TD1'], ['TDVnet2', 'Virtual Network', 'Southeast Asia', 'TD2'], ['TDVnet3', 'Virtual Network', 'East Asia', 'TD3'], ['TDNSG1', 'Network Security Group', 'East Asia', 'TD4']] }],
	prompt: 'Which subnet or subnets can you associate `TDNSG1` with?',
	options: [{ id: 'A', text: 'You can associate it to the subnets of `TDVnet1` and `TDVnet2` only.' }, { id: 'B', text: 'You can associate it to the subnet of `TDVnet1` only.' }, { id: 'C', text: 'You can associate it to the subnet of `TDVnet2` only.' }, { id: 'D', text: 'You can associate it to the subnet of `TDVnet3` only.' }]
};

test('the NSG question: facts from the table, hints that give nothing away, and the answer from the rule', () => {
	assert.deepEqual(readResources(nsg).map(r => [r.name, r.kind, r.region, r.group]), [
		['TDVnet1', 'virtualNetwork', 'Southeast Asia', 'TD1'], ['TDVnet2', 'virtualNetwork', 'Southeast Asia', 'TD2'],
		['TDVnet3', 'virtualNetwork', 'East Asia', 'TD3'], ['TDNSG1', 'networkSecurityGroup', 'East Asia', 'TD4']
	]);
	const concept = findConcept(nsg)!;
	assert.equal(concept.rule.id, 'nsg-subnet');
	assert.equal(concept.distractor, 'resource group');
	assert.deepEqual(concept.candidates.map(c => [c.resource.name, c.possible]), [['TDVnet1', false], ['TDVnet2', false], ['TDVnet3', true]]);
	const hints = conceptHints(concept);
	assert.match(hints[1], /resource group/);
	assert.match(hints[2], /region of TDNSG1/);
	assert.ok(hints.every(hint => !/TDVnet\d|East Asia|\bD\b/.test(hint)), 'a hint names an answer');
	const solved = solve(nsg)!;
	assert.deepEqual(solved.answer, { type: 'options', ids: ['D'] });
	assert.match(solved.why.A, /TDVnet1 is in Southeast Asia, TDNSG1 is in East Asia/);
	assert.match(solved.note, /TDVnet3 and TDNSG1 are both in East Asia/);
	assert.equal(new URL(solved.evidence.url).hostname, 'learn.microsoft.com');
});

test('a rule keeps quiet when the question leaves something open', () => {
	const without = { ...nsg, tables: [{ header: ['Name', 'Type', 'Resource Group'], rows: nsg.tables[0].rows.map(row => [row[0], row[1], row[3]]) }] };
	assert.equal(findConcept(without)!.candidates[0].possible, undefined);
	assert.equal(solve(without), undefined);
	assert.equal(findConcept({ ...nsg, prompt: 'Which resource costs the most?' }), undefined);
	// Two options that say the same leave no single answer.
	assert.equal(solve({ ...nsg, options: [...nsg.options, { id: 'E', text: 'Only TDVnet3.' }] }), undefined);
	// Another region changes the answer, so the rule reads the table and not the letter.
	const moved = { ...nsg, tables: [{ ...nsg.tables[0], rows: nsg.tables[0].rows.map(row => row[0] === 'TDNSG1' ? [row[0], row[1], 'Southeast Asia', row[3]] : row) }] };
	assert.deepEqual(solve(moved)!.answer, { type: 'options', ids: ['A'] });
	for (const rule of CONCEPT_RULES) { assert.ok(rule.evidence.quote.length > 20 && rule.evidence.url.startsWith('https://'), rule.id); }
	assert.match(wordHint({ ...nsg, prompt: 'You need to minimize costs. What should you use?' })!, /minimize costs/);
	assert.equal(wordHint(nsg), undefined);
});

test('a model only verifies an answer with a sentence that is on the page', () => {
	const pages = [{ title: 'Subnets', url: 'https://learn.microsoft.com/a', text: 'You can associate one.\nThe **NSG** must exist in the same\nsubscription and [location](x) as the virtual network.' }];
	const prompt = checkPrompt(nsg, pages);
	assert.ok(prompt.includes('TDVnet3') && !/answer key|imported/i.test(prompt));
	const reply = (quote: string, answer: unknown = { type: 'options', ids: ['D'] }) => 'Here: ' + JSON.stringify({ answer, quote, url: pages[0].url, why: 'Same region.' });
	assert.equal(readCheck(reply('The NSG must exist in the same subscription and location as the virtual network.'), nsg, pages)!.evidence[0].url, pages[0].url);
	assert.deepEqual(readCheck(reply('An NSG works in every region of the subscription.'), nsg, pages)!.evidence, []);
	assert.deepEqual(readCheck(reply('the virtual network'), nsg, pages)!.evidence, []);
	assert.equal(readCheck(reply('', null), nsg, pages)!.answer, undefined);
	assert.equal(readCheck(reply('x', { type: 'options', ids: ['Z'] }), nsg, pages), undefined);
	assert.equal(readCheck('I think D.', nsg, pages), undefined);
});

test('answers fit their question, and read well in words', () => {
	assert.equal(parseAnswer({ type: 'options', ids: ['A', 'A'] }, nsg), undefined);
	assert.equal(parseAnswer({ type: 'order', ids: ['A'] }, nsg), undefined);
	const several = { ...nsg, kind: 'multipleChoice', pick: 2 } as const;
	assert.equal(complete(several, parseAnswer({ type: 'options', ids: ['A'] }, several)), false);
	assert.equal(complete(several, parseAnswer({ type: 'options', ids: ['A', 'D'] }, several)), true);
	const grid: StudyQuestion = { ...base, kind: 'statements', prompt: 'For each, select Yes or No.', statements: [{ id: '1', text: 'VM1 can move.' }, { id: '2', text: 'VM2 can move.' }], options: [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }] };
	const half = parseAnswer({ type: 'pairs', pairs: { 1: 'yes', 9: 'no', 2: 'maybe' } }, grid)!;
	assert.deepEqual(half, { type: 'pairs', pairs: { 1: 'yes' } });
	assert.equal(complete(grid, half), false);
	assert.equal(answerText(grid, half), 'VM1 can move.: Yes');
	assert.equal(answerText(nsg, { type: 'options', ids: ['D'] }), 'D. You can associate it to the subnet of `TDVnet3` only.');
	assert.match(questionText(nsg), /\| TDNSG1 \| Network Security Group \| East Asia \| TD4 \|[\s\S]*Which subnet[\s\S]*D\. You can/);
	assert.equal(JSON.parse(quizDocument([{ id: 'a', question: 'Q?', options: ['x', 'y'], answer: 1, why: 'w', topic: 't' }])).questions[0].answer, 'B');
});

test('the profile holds only what was filled in, and one right answer is not mastery', () => {
	assert.deepEqual(parseProfile({ certification: 'az-104', experience: 'expert', goal: 'exam', hints: 'yes', extra: 1 }), { certification: 'az-104', goal: 'exam', hints: true });
	assert.equal(profileText({}), undefined);
	assert.match(profileText({ goal: 'exam', hints: true, tool: 'cli' })!, /exam\. Give me hints before answers\. Show commands in the cloud CLI\./);
	const domain = { name: 'Networking', questions: 20, tried: 1, answers: 1, right: 1, first: 1, helped: 0, known: 0 };
	assert.equal(domainLevel(domain), 'learning');
	assert.equal(domainLevel({ ...domain, tried: 20, answers: 40, right: 40, known: 18 }), 'solid');
	assert.deepEqual(weakDomains([{ id: 'az-104', domains: [{ ...domain, right: 0 }, { ...domain, name: 'Storage', answers: 4, right: 1 }] }]).map(w => w.name), ['Storage']);
});

test('a question goes through the edit form unchanged, and a correction is checked', () => {
	const same = readEdit({ ...editOf(nsg), key: 'd' }, nsg);
	assert.deepEqual(same, { question: nsg, key: { type: 'options', ids: ['D'] } });
	const fixed = readEdit({ ...editOf(nsg), options: 'TDVnet1\nTDVnet3', key: 'B' }, nsg);
	assert.ok('question' in fixed && fixed.question.options[1].id === 'B' && fixed.question.options[1].text === 'TDVnet3');
	assert.deepEqual(readEdit({ ...editOf(nsg), key: 'F' }, nsg), { problem: 'The answer does not match the options. Use their letters, such as A or A, C.' });
	assert.ok('problem' in readEdit({ ...editOf(nsg), options: 'A. x\na) y' }, nsg));
	assert.deepEqual(readKey('AC', { ...nsg, kind: 'multipleChoice' }), { type: 'options', ids: ['A', 'C'] });
});
