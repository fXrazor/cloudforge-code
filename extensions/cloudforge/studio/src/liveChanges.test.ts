/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentRef } from './agentCanvas.ts';
import { agentNews } from './liveChanges.ts';
import { proposedArchitecture } from './guidedProjection.ts';

test('live changes name each agent and what can be opened', () => {
	const architecture = proposedArchitecture([{ address: 'azurerm_subnet.app', change: 'Added', dependsOn: [] }]);
	const address = agentRef(architecture, architecture.resources[0].id)!;
	const mark = (at: string, agent: string, state: 'working' | 'changed') => ({ address: at, agent, colour: 0, state });
	const news = agentNews(architecture, [mark(address, 'Claude Code', 'working'), mark('var.region', 'Codex', 'changed'), mark('azurerm_subnet.gone', 'Codex', 'changed')]);
	assert.deepEqual(news.map(line => [line.agent, line.state]), [['Codex', 'changed'], ['Claude Code', 'working']]);
	assert.deepEqual(news[0].items.map(item => [item.label, item.shown]), [['var.region', true], ['gone', false]]);
	assert.equal(news[1].items[0].shown, true);
	assert.deepEqual(agentNews(architecture, []), []);
});
