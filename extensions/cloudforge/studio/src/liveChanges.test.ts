/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentRef } from './agentCanvas.ts';
import { agentNews, changedLines, codeBefore, followEdits } from './liveChanges.ts';
import { proposedArchitecture } from './guidedProjection.ts';

test('live changes name each agent and what can be opened', () => {
	const architecture = proposedArchitecture([{ address: 'azurerm_subnet.app', change: 'Added', dependsOn: [] }]);
	const address = agentRef(architecture, architecture.resources[0].id)!;
	const mark = (at: string, agent: string, state: 'working' | 'changed') => ({ address: at, agent, colour: 0, state });
	const news = agentNews(architecture, [mark(address, 'Claude Code', 'working'), mark('var.region', 'Codex', 'changed'), mark('azurerm_subnet.gone', 'Codex', 'changed')]);
	assert.deepEqual(news.map(line => [line.agent, line.state]), [['Codex', 'changed'], ['Claude Code', 'working']]);
	assert.deepEqual(news[0].items.map(item => [item.label, item.shown]), [['gone', false], ['var.region', true]]);
	assert.equal(news[1].items[0].shown, true);
	assert.deepEqual(agentNews(architecture, []), []);
});

test('a change stays listed after its mark is gone, with the code as it was before', () => {
	const before = proposedArchitecture([{ address: 'azurerm_subnet.app', change: 'Added', dependsOn: [] }, { address: 'azurerm_subnet.db', change: 'Added', dependsOn: [] }]);
	const [app, db] = before.resources.map(item => agentRef(before, item.id));
	const mark = (address: string, state: 'working' | 'changed') => ({ address, agent: 'Codex', colour: 0, state });
	const after = { ...before, resources: before.resources.map((item, i) => i ? item : { ...item, settings: { ...item.settings, address_prefixes: '10.0.9.0/24', cidr: '10.0.9.0/24' } }) };
	let edits = followEdits([], [mark(app, 'working'), mark(db, 'working')], before);
	assert.equal(followEdits(edits, [mark(app, 'working'), mark(db, 'working')], before), edits, 'nothing new, nothing drawn again');
	edits = followEdits(edits, [mark(app, 'changed')], after);
	assert.deepEqual(edits.map(edit => [edit.address, edit.state]), [[app, 'changed']], 'a block that was only held leaves the list');
	edits = followEdits(edits, [], after);
	assert.deepEqual(edits.map(edit => edit.state), ['changed']);
	const old = codeBefore(edits, after, after.resources[0].id);
	assert.equal(old?.agent, 'Codex');
	assert.equal(codeBefore(edits, after, after.resources[1].id), undefined);
	assert.match(old!.after, /10\.0\.9\.0\/24/);
	assert.doesNotMatch(old!.code, /10\.0\.9\.0\/24/);
	assert.notEqual(changedLines(old!.code, old!.after).length, 0);
});

test('changed lines are the ones that were not there before', () => {
	assert.deepEqual(changedLines('a\nb\nc', 'a\nB\nc\nd'), [2, 4]);
	assert.deepEqual(changedLines('a\nb', 'a'), []);
	assert.deepEqual(changedLines('a\nb', 'x\n\na\nb'), [1]);
	assert.deepEqual(changedLines('same', 'same'), []);
});
