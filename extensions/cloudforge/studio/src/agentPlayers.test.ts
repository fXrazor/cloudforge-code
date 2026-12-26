/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftPlayers, inDrawingOrder, playerPlaces, type PlayerPlace } from './agentPlayers.ts';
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
