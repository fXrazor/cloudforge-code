/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentChanges } from '../src/aiStudio/agentChanges.ts';

test('a new change lands or is offered once, an old one and one of the chat are left alone', async () => {
	let architectureId = 'one', ids = ['old'];
	const did: string[] = [];
	const changes = new AgentChanges({
		waiting: async () => ({ architectureId, changes: ids.map(id => ({ id, title: id, agent: 'CloudForge Heron', ours: true })) }),
		inChat: id => id === 'chat',
		land: async change => { did.push(`land ${change.id}`); return change.id === 'safe'; },
		offer: change => { did.push(`offer ${change.id}`); }
	});
	await changes.look();
	ids = ['old', 'safe', 'chat', 'removes'];
	await changes.look();
	await changes.look();
	architectureId = 'two'; ids = ['elsewhere'];
	await changes.look();
	architectureId = 'one'; ids = ['old', 'while away'];
	await changes.look();
	assert.deepEqual(did, ['land safe', 'land removes', 'offer removes', 'land while away', 'offer while away']);
});
