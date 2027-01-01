/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { choicesFile, installedSkills, parseAgentSwitch, plainTool, readChoices, renderAgentParts, tokenUse, toolGroups, withSwitch, writeChoices, type AgentParts, type Measured } from '../src/aiStudio/agentParts.ts';
import { buildLearningStudioHtml, parseLearningStudioMessage } from '../src/learning/model.ts';

const NOTHING_OFF = { skillsOff: [], toolsOff: [] };
const LAST: Measured = {
	used: 3000, measured: true, limit: 100000, full: 80000, off: [], model: 'Claude <x>',
	rules: [{ name: 'agent', tokens: 1000 }],
	tools: [{ name: 'cloudforge_cloudforge_build', tokens: 800 }, { name: 'cloudforge_quiz', tokens: 400 }, { name: 'new_thing', tokens: 50 }],
	talk: [{ id: 'codemode', tokens: 250, items: [{ name: 'cloudforge_skill', tokens: 200 }, { name: 'cloudforge_brief', tokens: 50 }] }]
};

test('agent parts: a switch is kept in the file the agents read, and a tool every agent needs stays on', async () => {
	const root = mkdtempSync(path.join(tmpdir(), 'cf-parts-'));
	try {
		assert.deepEqual(await readChoices(root), NOTHING_OFF);
		const off = withSwitch(withSwitch(NOTHING_OFF, { kind: 'tool', names: ['cloudforge_quiz', 'cloudforge_build'], on: false }), { kind: 'skill', names: ['cloudforge-learning-lab'], on: false });
		await writeChoices(root, off);
		assert.deepEqual(JSON.parse(readFileSync(choicesFile(root), 'utf8')), { skillsOff: ['cloudforge-learning-lab'], toolsOff: ['cloudforge_quiz'] });
		assert.deepEqual(withSwitch(await readChoices(root), { kind: 'tool', names: ['cloudforge_quiz'], on: true }).toolsOff, []);
		writeFileSync(choicesFile(root), '{ damaged');
		assert.deepEqual(await readChoices(root), NOTHING_OFF);
	} finally { rmSync(root, { recursive: true }); }
});

test('agent parts: only well-formed switches come in from the page', () => {
	assert.deepEqual(parseLearningStudioMessage({ type: 'agentSwitch', kind: 'tool', names: ['cloudforge_quiz'], on: false }), { type: 'agentSwitch', change: { kind: 'tool', names: ['cloudforge_quiz'], on: false } });
	for (const bad of [{ kind: 'model', names: ['a'], on: true }, { kind: 'tool', names: ['../x'], on: true }, { kind: 'tool', names: [], on: true }, { kind: 'tool', names: ['a'], on: 'yes' }]) { assert.equal(parseAgentSwitch(bad), undefined); }
});

test('agent parts: every installed skill is listed, on or off', async () => {
	const root = mkdtempSync(path.join(tmpdir(), 'cf-parts-'));
	try {
		for (const name of ['cloudforge-b', 'cloudforge-a']) { mkdirSync(path.join(root, 'skills', name), { recursive: true }); writeFileSync(path.join(root, 'skills', name, 'SKILL.md'), `---\r\nname: ${name}\r\ndescription: "What <it> does"\r\n---\r\ntext`); }
		mkdirSync(path.join(root, 'skills', 'empty'));
		const skills = await installedSkills(root);
		assert.deepEqual(skills.map(skill => [skill.name, skill.about]), [['cloudforge-a', 'What <it> does'], ['cloudforge-b', 'What <it> does']]);
		const page = renderAgentParts({ choices: { skillsOff: ['cloudforge-a'], toolsOff: [] }, skills });
		assert.match(page, /aria-checked="false" aria-label="A"/);
		assert.match(page, /aria-checked="true" aria-label="B"/);
		assert.match(page, /What &lt;it&gt; does/);
	} finally { rmSync(root, { recursive: true }); }
	assert.deepEqual(await installedSkills('/nowhere'), []);
});

test('agent parts: the graph adds up to the message as the switches are now', () => {
	assert.deepEqual(['cloudforge_cloudforge_build', 'cloudforge-hub-ab12_cloudforge_build', 'cloudforge_quiz', 'question'].map(plainTool), ['cloudforge_build', 'cloudforge_build', 'cloudforge_quiz', 'question']);
	const sizes = (parts: AgentParts) => Object.fromEntries(tokenUse(parts).parts.map(part => [part.id, part.tokens]));
	const all: AgentParts = { choices: NOTHING_OFF, skills: [], last: LAST };
	assert.deepEqual(sizes(all), { tools: 1250, rules: 1000, skills: 200, talk: 550 });
	assert.equal(tokenUse(all).total, LAST.used);
	const off: AgentParts = { ...all, choices: { skillsOff: [], toolsOff: ['cloudforge_quiz'] } };
	assert.deepEqual([tokenUse(off).total, tokenUse(off).saved], [2600, 400]);
	// The tool was off in the last chat already. Turned on again, it counts with its usual size.
	const quiz = 407;
	const last = { ...LAST, used: 2600, off: ['cloudforge_quiz'], tools: LAST.tools.filter(tool => tool.name !== 'cloudforge_quiz') };
	assert.equal(tokenUse({ ...all, last }).total, 2600 + quiz);
	assert.equal(tokenUse({ ...off, last }).saved, quiz);
});

test('agent parts: the page shows usual sizes before the first chat and lists a tool it does not know', () => {
	const first: AgentParts = { choices: NOTHING_OFF, skills: [] };
	assert.ok(tokenUse(first).usual && tokenUse(first).total > 5000);
	assert.match(renderAgentParts(first), /usual sizes/);
	const page = renderAgentParts({ choices: { skillsOff: [], toolsOff: ['cloudforge_comment'] }, skills: [], last: LAST });
	assert.match(page, /Other tools/);
	assert.match(page, /Claude &lt;x&gt;/);
	assert.match(page, /aria-checked="mixed" aria-label="Comments and drawing changes"[^>]*data-on="true"/);
	assert.doesNotMatch(page, /aria-label="Reading and building"/);
	assert.ok(toolGroups({ choices: NOTHING_OFF, skills: [] }).at(-1)!.always);
	const view = buildLearningStudioHtml({ activeTab: 'parts', skillCategoryFilter: 'all', skills: [], blueprints: [], grants: [], vscodeAgentEnabled: true, aiConnections: { engine: { state: 'ready' }, accounts: [], subscriptions: true, parts: first } }, 'n');
	assert.match(view, /<h1 class="rail-title">Agent settings/);
	assert.match(view, /Fast mode<\/button>/);
	// Agent settings stays pure: no old Learning/Architecture checklist links mixed into its sidebar.
	const agentRail = view.match(/<nav class="rail"[\s\S]*?<\/nav>/)?.[0] ?? '';
	assert.doesNotMatch(agentRail, /Task and notes|Suggested changes|Starter designs|Learning Studio/);
	const guide = buildLearningStudioHtml({ activeTab: 'task', skillCategoryFilter: 'all', skills: [], blueprints: [], grants: [], vscodeAgentEnabled: true }, 'n');
	assert.match(guide, /<h1 class="rail-title">Architecture Guide/);
	const guideRail = guide.match(/<nav class="rail"[\s\S]*?<\/nav>/)?.[0] ?? '';
	assert.doesNotMatch(guideRail, /Providers &amp; sign-ins|Skills and tokens|Connect other agents|Learning Studio/);
});
