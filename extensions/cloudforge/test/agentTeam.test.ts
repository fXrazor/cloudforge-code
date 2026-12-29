/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matesNote, namedMates, teamMoves } from '../src/aiStudio/agentTeam.ts';
import { applyEvent, chatMarkdown, groupSteps, localTools, type TeamMember, type Transcript } from '../src/aiStudio/aiStudioModel.ts';
import { renderStudioItem } from '../src/aiStudio/aiStudioView.ts';

const mates = [{ id: 'reviewer', name: 'Reviewer' }, { id: 'cost-helper', name: 'Cost helper' }, { id: 'writer', name: 'Writer' }];
const names = (text: string, refs: string[] = []) => namedMates(text, refs.map(ref => ({ ref, name: 'x', kind: 'x' })), mates).map(mate => mate.id);

test('agents: a message names one with "@", by name or id, or picks it on the canvas', () => {
	assert.deepEqual(names('let @reviewer look, then (@Cost helper) count'), ['reviewer', 'cost-helper']);
	assert.deepEqual(names('@cost-helper: what costs most?'), ['cost-helper']);
	assert.deepEqual(names('mail me@reviewer.com, @Reviewers and the writer'), []);
	assert.deepEqual(names('check this', ['agent:writer', 'azurerm_subnet.app']), ['writer']);
	assert.equal(matesNote([]), undefined);
	assert.match(matesNote([mates[0], mates[2]])!, /Reviewer \(agent "reviewer"\) and Writer \(agent "writer"\).*each its part/);
});

const member = (next: Partial<TeamMember>): TeamMember => ({ agent: 'reviewer', name: 'Reviewer', task: 'Check <b>azurerm_subnet.app</b>', state: 'working', ...next });

test('agents: the canvas shows each one at the block it is about, until its last task is done', () => {
	const known = new Set(['azurerm_subnet.app', 'azurerm_key_vault.main']);
	const both = [member({}), member({ task: 'Then the vault', state: 'waiting', after: [1] })];
	assert.deepEqual(teamMoves(undefined, both, known), [{ name: 'Reviewer', doing: 'Check <b>azurerm_subnet.app</b>', at: ['azurerm_subnet.app'] }]);
	const second = [member({ state: 'done' }), member({ task: 'Then the vault', doing: { tool: 'cloudforge_node', about: 'azurerm_key_vault.main' } })];
	assert.deepEqual(teamMoves(both, second, known), [{ name: 'Reviewer', doing: 'Reading a block: azurerm_key_vault.main', at: ['azurerm_key_vault.main'] }]);
	const done = second.map(item => ({ ...item, state: 'done' as const }));
	assert.deepEqual(teamMoves(second, done, known), [{ name: 'Reviewer', at: [] }]);
	assert.deepEqual(teamMoves(done, done, known), []);
});

test('agents: the card survives a stop, a report and the conversation as a page', () => {
	const at = (team: TeamMember[], status: 'running' | 'done' = 'running') => ({ type: 'tool' as const, sessionID: 's', id: 't', name: 'cloudforge_ask_agents', status, team });
	const start: Transcript = { sessionID: 's', busy: true, items: [] };
	const working = applyEvent(start, at([member({}), member({ agent: 'writer', name: 'Writer', state: 'waiting', after: [1] })]));
	const html = renderStudioItem(working.items[0]);
	assert.match(html, /2 agents at work/);
	assert.match(html, /Waits for Reviewer/);
	assert.doesNotMatch(html, /<b>/);
	assert.doesNotMatch(html, /style=/, 'the page allows no styles on elements');
	const over = renderStudioItem(applyEvent(working, { type: 'idle', sessionID: 's' }).items[0]);
	assert.match(over, /2 of 2 did not finish/);
	assert.match(over, /It was stopped/);
	const done = applyEvent(working, at([member({ state: 'done', report: 'No NSG.\n<script>x</script>' })], 'done'));
	assert.match(renderStudioItem(done.items[0]), /Reviewer reported.*Read the report.*No NSG/s);
	assert.doesNotMatch(renderStudioItem(done.items[0]), /<script>/);
	assert.doesNotMatch(renderStudioItem(done.items[0], true), /Read the report/, 'the canvas gets the whole chat with every change');
	const step = (id: string) => ({ kind: 'tool' as const, id, name: 'cloudforge_node', status: 'done' as const });
	assert.deepEqual(groupSteps([step('a'), step('b'), step('c'), done.items[0]]).map(item => item.kind), ['steps', 'tool']);
	assert.match(chatMarkdown('Chat', done.items), /_Reviewer: Check .*_\n\n> No NSG/);
	assert.deepEqual(localTools([{ name: 'cloudforge_ask_agents' }, { name: 'cloudforge_node' }], false).map(tool => tool.name), ['cloudforge_node']);
});
