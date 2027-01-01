/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftPlayers, inDrawingOrder, playerPlaces, walkRoundKey, type PlayerPlace } from './agentPlayers.ts';
import { sampleArchitecture } from './fixture.ts';
import { resourceIdentity } from './resourceIdentity.ts';

test('a helper of a team build stands at the block it finished last, and all leave when the writing ends', () => {
	const nodes = [{ address: 'net', by: 'network' }, { address: 'subnet', by: 'network' }, { address: 'vm', by: 'compute' }, { address: 'x' }].map(node => ({ ...node, dependsOn: [] }));
	const team = ['network', 'compute', 'security'];
	assert.deepEqual(draftPlayers({ nodes, team, state: 'writing' }).map(player => [player.agent, player.colour, player.at]), [['network', 0, ['subnet']], ['compute', 1, ['vm']], ['security', 2, []]]);
	assert.deepEqual([draftPlayers({ nodes, team, state: 'checking' }), draftPlayers({ nodes, state: 'writing' })], [[], []]);
});

test('what an agent changed is shown with containers first, and what is not on the canvas is left out', () => {
	const place = (depth: number, x: number): PlayerPlace => ({ id: '', depth, x, y: 0, width: 1, height: 1 });
	assert.deepEqual(inDrawingOrder(['vm', 'gone', 'subnet', 'group', 'disk'], new Map([['vm', place(2, 50)], ['disk', place(2, 10)], ['subnet', place(1, 0)], ['group', place(0, 0)]])), ['group', 'subnet', 'disk', 'vm']);
	const design = sampleArchitecture();
	assert.deepEqual([...playerPlaces(design).keys()], [...design.resources.map(resourceIdentity), ...design.items.map(item => item.id)]);
});

test('moving blocks on the canvas does not change the agent cursor walk round key', () => {
	const place = (depth: number, x: number): PlayerPlace => ({ id: '', depth, x, y: 0, width: 1, height: 1 });
	const before = inDrawingOrder(['vm1', 'vm2', 'disk1'], new Map([['vm1', place(1, 10)], ['vm2', place(1, 100)], ['disk1', place(1, 200)]]));
	const afterMove = inDrawingOrder(['vm1', 'vm2', 'disk1'], new Map([['vm1', place(1, 300)], ['vm2', place(1, 100)], ['disk1', place(1, 200)]]));
	assert.notDeepEqual(before, afterMove, 'moving a block changes spatial drawing order');
	assert.equal(walkRoundKey(before), walkRoundKey(afterMove), 'walk round key must stay identical so AgentCursor does not replay');
	assert.notEqual(walkRoundKey(before), walkRoundKey([...before, 'vm3']), 'adding a newly touched block starts a fresh walk round');
});
