/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StudyFlow, type StudyHost } from '../src/aiStudio/studyFlow.ts';
import { renderStudy } from '../src/aiStudio/studyView.ts';
import { fakeStudy } from './fixtures/fakeStudy.ts';
import { fakeWriter, PAGE, QUOTE } from './fixtures/fakeWriter.ts';

const NSG = {
	question: 'Which subnet or subnets can you associate `TDNSG1` with?', scenario: 'Your company has an Azure subscription named `TDSubcription1`. It contains the following resources:\n\n[[table 1]]',
	tables: [{ header: ['Name', 'Type', 'Region', 'Resource Group'], rows: [['TDVnet1', 'Virtual Network', 'Southeast Asia', 'TD1'], ['TDVnet2', 'Virtual Network', 'Southeast Asia', 'TD2'], ['TDVnet3', 'Virtual Network', 'East Asia', 'TD3'], ['TDNSG1', 'Network Security Group', 'East Asia', 'TD4']] }],
	options: ['You can associate it to the subnets of `TDVnet1` and `TDVnet2` only.', 'You can associate it to the subnet of `TDVnet1` only.', 'You can associate it to the subnet of `TDVnet2` only.', 'You can associate it to the subnet of `TDVnet3` only.'], answer: 'D'
};
const OTHER = { question: 'What is <img src=x onerror=alert(1)>?', options: ['<script>1</script>', 'A tag'], answer: 'B', explanation: 'KEY-WORDS explain it.' };

function setup(over: Partial<StudyHost> = {}) {
	const service = fakeStudy();
	const log = { calls: [] as string[], asked: [] as string[], tutor: [] as string[], confirmed: [] as string[], profile: undefined as unknown, open: undefined as unknown };
	const host: StudyHost = {
		call: async (op, params) => { log.calls.push(op); return service({ op, ...params }) as never; },
		importFile: async () => service({ op: 'importText', name: 'bank.pdf', text: JSON.stringify({ questions: [NSG, OTHER] }) }) as never,
		pages: async () => [{ title: 'Tags', url: 'https://learn.microsoft.com/tags', text: 'A tag is a name and a value that you add to a resource.' }],
		confirm: async message => { log.confirmed.push(message); return true; }, model: () => 'Model',
		ask: async prompt => { log.asked.push(prompt); return JSON.stringify({ answer: { type: 'options', ids: ['B'] }, why: 'It is a tag.', quote: 'A tag is a name and a value that you add to a resource.', url: 'https://learn.microsoft.com/tags' }); },
		labs: () => [], architecture: () => undefined, lab: async () => ({ name: 'Lab: Vault', about: 'azurerm_key_vault.lab: Holds secrets.', exam: 'az-104' }), tutor: async message => { log.tutor.push(message); },
		profile: () => log.profile, saveProfile: profile => { log.profile = profile; }, open: () => log.open, keepOpen: value => { log.open = value; }, changed: () => undefined, ...over
	};
	const flow = new StudyFlow(host, () => 0.4);
	const html = () => renderStudy(flow.state).parts.map(part => part.html).join('\n');
	return { log, flow, html };
}

async function start(mode: 'guided' | 'practice' | 'exam', over: Partial<StudyHost> = {}) {
	const s = setup(over);
	await s.flow.open();
	await s.flow.action('studyImport', undefined);
	await s.flow.action('studySaveImport', undefined, { name: 'Bank', certification: 'az-104' });
	await s.flow.action('studyMode', mode);
	await s.flow.action('studyBegin', undefined, { mode, pick: 'all', count: '0' });
	return s;
}

test('an import is reviewed first: what was read, what is left out, and no answers unless asked for', async () => {
	const { flow, html, log } = setup();
	await flow.open();
	await flow.action('studyImport', undefined);
	assert.match(html(), /Save 2 questions/);
	assert.match(html(), /AZ-104[^]*Suggested from the document/);
	assert.ok(!log.calls.includes('importKeys') && !html().includes('Answer key'), 'the keys stay hidden');
	assert.doesNotMatch(html(), /<script>|<img src=x/);
	assert.doesNotMatch(html(), /\[\[table/);
	await flow.action('studySkip', 'd-2');
	assert.match(html(), /Save 1 question</);
	await flow.action('studyKeys', undefined);
	assert.match(html(), /Answer key: D/);
	await flow.action('studySaveImport', undefined, { name: 'Bank', certification: 'az-104' });
	assert.match(html(), /1 question saved\. 1 answer was checked/);
	assert.equal((log.profile as { certification: string }).certification, 'az-104');
	assert.equal(log.asked.length, 0, 'a rule needs no model');
});

test('guided study: hints in steps, the tutor never has an answer that is not on the screen', async () => {
	const { flow, html, log } = await start('guided');
	const secret = () => /right answer is|TDVnet3 and TDNSG1 are both/.test(flow.context()!) || /Right answer|TDVnet3 and TDNSG1 are both/.test(html());
	assert.match(html(), /1 of 2/);
	assert.match(html(), /<th scope="col">Region<\/th>/);
	assert.ok(!secret());
	for (const text of [/what has to match/, /resource group/, /region of TDNSG1/]) {
		await flow.action('studyHint', undefined);
		assert.match(html(), text);
		assert.ok(!secret());
	}
	assert.match(flow.context()!, /used 3 of 3 hints[^]*Do not tell me which option/);
	await flow.action('studyAsk', 'hint');
	assert.deepEqual(log.tutor, ['Give me a hint.']);
	await flow.action('studySubmit', undefined, {});
	assert.match(html(), /Answer every part first/);
	await flow.action('studySubmit', undefined, { answer: { type: 'options', ids: ['A'] }, sure: 3 });
	assert.match(html(), /Not right[^]*D\. You can associate[^]*same subscription and location/);
	assert.match(html(), /Confirmed by an official page/);
	assert.match(flow.context()!, /I answered: A\.[^]*The right answer is: D\./);
	await flow.action('studyNext', undefined);
	assert.doesNotMatch(flow.context()!, /KEY-WORDS|right answer is/, 'the next question starts closed');
	assert.doesNotMatch(flow.lookup!, /KEY-WORDS/);
	await flow.action('studyReveal', undefined);
	assert.match(html(), /KEY-WORDS/);
	await flow.action('studyFinish', undefined);
	assert.match(html(), /0 of 2 right[^]*Certain, but not right[^]*TDNSG1/);
	await flow.action('studyAsk', 'results');
	assert.match(log.tutor[1], /0 of 2 right[^]*I answered: A[^]*Right: D/);
	await flow.action('studyRetry', undefined);
	assert.match(html(), /1 of 2/);
});

test('the interactive scenario builds for any question and reveals the solution only after answering', async () => {
	const built: { question: string; shown: boolean }[] = [];
	const { flow, html } = await start('guided', {
		build: async (question, shown) => {
			built.push({ question: question.prompt, shown });
			return {
				id: 'scn-test',
				bankId: 'bank-1',
				questionId: question.id,
				title: 'NSG Region Match',
				provider: 'azurerm',
				beforeFiles: [{ fileName: 'main.tf', contents: 'resource "azurerm_virtual_network" "tdvnet3" {}' }],
				afterFiles: [{ fileName: 'main.tf', contents: 'resource "azurerm_subnet_network_security_group_association" "fix" {}' }],
				annotations: [
					{ id: 'n1', targetAddress: 'azurerm_virtual_network.tdvnet3', tone: 'clue', title: 'TDVnet3', body: 'East Asia', visibleIn: 'both' },
					{ id: 'n2', tone: 'fixed', title: 'Solution', body: 'Same region match', visibleIn: 'after' }
				],
				connections: [],
				layout: { version: 1, state: shown ? 'after' : 'before', resources: {}, items: [], connections: [] },
				walkthrough: { conceptTitle: 'NSG Regional Binding', clueSummary: 'Compare regions.', mechanismSteps: [], madeUpAssumptions: [], options: [], verifyCommands: [] }
			};
		}
	});
	assert.match(html(), /See it on the canvas/);
	await flow.action('studyBuild', undefined);
	assert.match(html(), /open on the canvas/);
	assert.match(html(), /NSG Regional Binding/);
	assert.doesNotMatch(html(), /Same region match/, 'before-state must never leak after-only spoilers');
	await flow.action('studySubmit', undefined, { answer: { type: 'options', ids: ['A'] } });
	assert.match(html(), /Build it on the canvas/);
	await flow.action('studyBuild', undefined);
	assert.deepEqual(built.map(b => b.shown), [false, true]);
	await flow.action('studyNext', undefined);
	assert.match(html(), /See it on the canvas/, 'universal scenario builder is available on every question');
});

test('an exam gives no hints, no tutor and no answers until it is finished', async () => {
	const { flow, html, log } = await start('exam');
	assert.equal(flow.examining, true);
	assert.equal(renderStudy(flow.state).tutor, false);
	assert.doesNotMatch(html(), /studyHint|studyReveal|studyAsk|studyDocs|studySubmit/);
	assert.match(flow.context()!, /Do not help me/);
	assert.doesNotMatch(flow.context()!, /TDNSG1/);
	assert.equal(flow.lookup, undefined);
	await flow.action('studyAsk', 'hint');
	await flow.action('studyDocs', undefined);
	assert.deepEqual(log.tutor, []);
	await flow.action('studyDraft', undefined, { answer: { type: 'options', ids: ['A'] } });
	await flow.action('studyDraft', undefined, { answer: { type: 'options', ids: ['D'] }, sure: 2 });
	assert.doesNotMatch(html(), /class="option (right|wrong)/);
	await flow.action('studyFinish', undefined);
	assert.match(log.confirmed.at(-1)!, /1 question has no answer yet/);
	assert.equal(flow.examining, false);
	assert.match(html(), /1 of 2 right/);
	await flow.action('studyGo', '0');
	assert.match(html(), /class="option right/);
});

test('a session is there again after a restart, on the same question', async () => {
	const first = await start('practice');
	await first.flow.action('studyNext', undefined);
	const { open } = first.log;
	const again = new StudyFlow({ ...(first.flow as unknown as { host: StudyHost }).host, open: () => open });
	await again.open();
	const { screen } = again.state;
	assert.ok(screen.at === 'session' && screen.index === 1);
});

test('an answer is checked against a page, after asking, without sending the key', async () => {
	const { flow, html, log } = await start('practice');
	await flow.action('studyNext', undefined);
	await flow.action('studyCheck', undefined);
	assert.equal(log.asked.length, 0, 'not while the question is open');
	await flow.action('studySubmit', undefined, { answer: { type: 'options', ids: ['B'] } });
	await flow.action('studyCheck', undefined);
	assert.match(log.confirmed.at(-1)!, /to Model\? The answer key is not sent/);
	assert.doesNotMatch(log.asked[0], /KEY-WORDS/);
	assert.match(html(), /Confirmed by an official page/);
	assert.doesNotMatch(html(), /<img src=x|<script>/);
});

test('what goes wrong is said on the page', async () => {
	const gone = setup({ call: async () => { throw new Error('The CloudForge service did not answer.'); } });
	await gone.flow.open();
	assert.match(gone.html(), /The CloudForge service did not answer\./);
	const none = setup({ model: () => undefined, architecture: () => ({ name: 'Shop', addresses: ['azurerm_subnet.app'], relations: [] }) });
	await none.flow.open();
	await none.flow.action('studyWrite', undefined, { source: 'architecture' });
	assert.match(none.html(), /Connect a model first/);
	const cancelled = setup({ importFile: async () => undefined });
	await cancelled.flow.open();
	await cancelled.flow.action('studyImport', undefined);
	assert.doesNotMatch(cancelled.html(), /notice warning/);
});

const writing = (over: Partial<StudyHost> = {}, answer = fakeWriter()) => {
	const asked: string[] = [];
	return { ...setup({ pages: async () => [PAGE], ask: async prompt => { asked.push(prompt); return answer(prompt); }, ...over }), asked };
};

test('new questions are written, checked, saved with their proof and opened', async () => {
	const s = writing();
	await s.flow.open();
	assert.doesNotMatch(s.html(), /CloudForge's own|written by CloudForge/i);
	await s.flow.action('studyWrite', undefined, { source: 'exam:az-104', topic: '', count: '10', level: 'exam' });
	assert.equal(s.asked.length, 4, 'two times five, each looked at again');
	assert.match(s.asked[0], /AZ-104[^]*Subjects: (subnet; nat gateway|nat gateway; subnet)/);
	assert.match(s.asked[2], /exist already[^]*Situation/);
	assert.equal(s.log.calls.filter(op => op === 'check').length, 10);
	const { screen, banks } = s.flow.state;
	assert.ok(screen.at === 'session' && screen.session.items.length === 10);
	assert.deepEqual(banks.map(bank => [bank.name, bank.certification]), [['AZ-104: written by AI', 'az-104']]);
	assert.equal(s.log.confirmed.length, 0, 'nothing of the person was sent');
	await s.flow.action('studyHome', undefined);
	await s.flow.action('studyWrite', undefined, { source: 'exam:az-104', topic: 'NAT', count: '5' });
	assert.equal(s.flow.state.banks.length, 1, 'the next ones join the same bank');
	assert.match(s.asked[4], /exist already[^]*Subjects|Subjects: NAT/);
});

test('questions the second look disagrees with are dropped, and a model that cannot do it is not asked for ever', async () => {
	const half = writing({}, fakeWriter(undefined, (letter, n) => n <= 2 ? letter : null));
	await half.flow.open();
	await half.flow.action('studyWrite', undefined, { source: 'topic', topic: 'NAT gateways', count: '5' });
	assert.equal(half.flow.state.banks[0].questions, 5);
	const none = writing({}, () => 'Sorry.');
	await none.flow.open();
	await none.flow.action('studyWrite', undefined, { source: 'topic', topic: 'NAT gateways', count: '5' });
	assert.match(none.html(), /wrote no question that held up/);
	assert.equal(none.asked.length, 3);
	let calls = 0;
	const broken = writing({ ask: async () => { calls++; throw new Error('The model did not respond.'); } });
	await broken.flow.open();
	await broken.flow.action('studyWrite', undefined, { source: 'topic', topic: 'x', count: '40' });
	assert.match(broken.html(), /The model did not respond\./);
	assert.equal(calls, 2);
});

test('Stop keeps what is written', async () => {
	const answer = fakeWriter();
	const s = writing({ ask: async prompt => { if (/exist already/.test(prompt)) { void s.flow.action('studyStop', undefined); } return answer(prompt); } });
	await s.flow.open();
	await s.flow.action('studyWrite', undefined, { source: 'topic', topic: 'NAT', count: '20' });
	assert.equal(s.flow.state.banks[0].questions, 5);
});

test('an architecture is asked about with its addresses only, after asking', async () => {
	const s = writing({ architecture: () => ({ name: 'Shop', addresses: ['azurerm_subnet.app'], relations: [] }) }, fakeWriter(n => n ? { scenario: `azurerm_subnet.app is full, ${n}.` } : { scenario: 'aws_vpc.main is full.' }));
	await s.flow.open();
	await s.flow.action('studyWrite', undefined, { source: 'architecture', count: '5' });
	assert.match(s.log.confirmed[0], /names and connections of Shop to Model/);
	assert.ok(s.flow.state.screen.at === 'session' && s.flow.state.screen.session.items.every(item => !item.question!.scenario.includes('aws_vpc')));
});

test('a document without questions becomes a bank, after asking, with the page in the explanation', async () => {
	const notes = [`Intro. ${QUOTE}`, `Second part. ${QUOTE}`].join('\n\n');
	const service = fakeStudy();
	const s = writing({ call: async (op, params) => service({ op, ...params }) as never, importFile: async () => service({ op: 'importText', name: 'notes.pdf', text: notes }) as never }, fakeWriter(() => ({ url: undefined })));
	await s.flow.open();
	await s.flow.action('studyImport', undefined);
	assert.match(s.html(), /no questions in this document, but there is text/);
	await s.flow.action('studyWriteFrom', undefined, { name: 'My notes', certification: '', count: '5', level: 'harder' });
	assert.match(s.log.confirmed[0], /Send parts of notes\.pdf to Model/);
	assert.match(s.asked[0], /the hardest questions[^]*Second part/);
	const { screen, banks } = s.flow.state;
	assert.deepEqual([banks[0].name, banks[0].questions, screen.at], ['My notes', 5, 'session']);
	await s.flow.action('studyReveal', undefined);
	assert.match(s.html(), /Page [12] of notes\.pdf: /);
});

test('questions found in a document stay for saving when new ones are written from it', async () => {
	const s = writing();
	const found = s.flow;
	await found.open();
	await found.action('studyImport', undefined);
	const { screen } = found.state;
	assert.ok(screen.at === 'review' && screen.draft.passages === 0);
	assert.doesNotMatch(s.html(), /studyWriteFrom/);
	await found.action('studyHome', undefined);
	assert.equal(found.state.screen.at, 'home');
});

test('the old built-in questions are never shown on the Learning Home screen', async () => {
	const service = fakeStudy();
	const { importId } = service({ op: 'importText', name: 'Written by CloudForge', text: JSON.stringify({ questions: [OTHER] }) }) as { importId: string };
	service({ op: 'saveImport', importId, name: 'CloudForge questions: AZ-104' });
	const s = setup({ call: async (op, params) => service({ op, ...params }) as never });
	await s.flow.open();
	assert.doesNotMatch(s.html(), /CloudForge questions: AZ-104/);
	await s.flow.action('studyRemoveOld', undefined);
	assert.equal(s.log.confirmed.length, 1);
});
