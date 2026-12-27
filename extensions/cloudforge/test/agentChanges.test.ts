/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentChanges } from '../src/aiStudio/agentChanges.ts';

test('a new change lands once, and what waits is offered until it is answered', async () => {
	let architectureId = 'one', ids = ['old'];
	const landed: string[] = [];
	let offered: string[] = [];
	const changes = new AgentChanges<{ id: string }>({
		waiting: async () => ({ architectureId, changes: ids.map(id => ({ id })) }),
		inChat: id => id === 'chat',
		land: async change => { landed.push(change.id); return change.id === 'safe'; },
		offer: waiting => { offered = waiting.map(change => change.id); }
	});
	assert.equal(changes.knows('one'), false);
	await changes.look();
	assert.equal(changes.knows('one'), true);
	assert.deepEqual([landed, offered], [[], ['old']], 'what waited before is offered and never lands by itself');
	ids = ['old', 'safe', 'chat', 'removes'];
	await changes.look();
	assert.deepEqual([landed, offered], [['safe', 'removes'], ['old', 'removes']]);
	ids = ['removes'];
	await changes.look();
	assert.deepEqual([landed, offered], [['safe', 'removes'], ['removes']], 'an answered one is no longer offered, and nothing is tried twice');
	architectureId = 'two'; ids = ['elsewhere'];
	await changes.look();
	architectureId = 'one'; ids = ['while away'];
	await changes.look();
	assert.deepEqual([landed, offered], [['safe', 'removes', 'while away'], ['while away']]);
});

test('a yes in the chat is carried out once, also while the chat still works', async () => {
	let waiting: { id: string; asked?: string }[] = [{ id: 'new' }, { id: 'agreed', asked: '10:00' }];
	const did: string[] = [];
	const changes = new AgentChanges<{ id: string; asked?: string }>({
		waiting: async () => ({ architectureId: 'one', changes: waiting }),
		inChat: () => true,
		land: async change => { did.push(`land ${change.id}`); return true; },
		offer: list => { did.push(`offer ${list.length}`); },
		carryOut: async change => { did.push(`carry out ${change.id}`); }
	});
	await changes.look(true);
	await changes.look(true);
	assert.deepEqual(did, ['carry out agreed']);
	waiting = [{ id: 'agreed', asked: '10:05' }];
	await changes.look(true);
	assert.deepEqual(did, ['carry out agreed', 'carry out agreed'], 'a new yes counts again');
});
