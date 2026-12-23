/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StudyFlow, type StudyHost } from '../src/aiStudio/studyFlow.ts';
import { renderStudy } from '../src/aiStudio/studyView.ts';
import { studyLab } from '../src/learning/studyLab.ts';
import { fakeStudy } from './fixtures/fakeStudy.ts';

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
		labs: () => [], architecture: () => undefined, templateQuestions: async () => ({ name: 'Lab', questions: [] }), tutor: async message => { log.tutor.push(message); },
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
	assert.match(html(), /AZ-104[^]*Suggested from the questions/);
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

test('the practice architecture has the answer in it only once that was shown, and not every question has one', async () => {
	const built: { name: string; code: string }[] = [];
	const { flow, html } = await start('guided', { build: async (question, shown, exam) => { const lab = studyLab(question, shown, exam)!; built.push({ name: lab.name, code: lab.files[0].contents }); return true; } });
	assert.match(html(), /See it on the canvas/);
	await flow.action('studyBuild', undefined);
	assert.match(html(), /open on the canvas\. Nothing was deployed/);
	await flow.action('studySubmit', undefined, { answer: { type: 'options', ids: ['A'] } });
	assert.match(html(), /Build it on the canvas/);
	await flow.action('studyBuild', undefined);
	assert.deepEqual(built.map(lab => [lab.name.startsWith('AZ-104'), /association"/.test(lab.code)]), [[true, false], [true, true]]);
	await flow.action('studyNext', undefined);
	assert.doesNotMatch(html(), /on the canvas/);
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
	await none.flow.action('studyQuick', undefined, { source: 'architecture' });
	assert.match(none.html(), /Connect a model first/);
	const cancelled = setup({ importFile: async () => undefined });
	await cancelled.flow.open();
	await cancelled.flow.action('studyImport', undefined);
	assert.doesNotMatch(cancelled.html(), /notice warning/);
});
