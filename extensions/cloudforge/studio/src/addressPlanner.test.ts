/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { freeBlocks, plannerSpaces } from './addressPlanner.ts';
import { ipv4Range } from './networkAddressing.ts';
import type { Architecture, Resource } from './model.ts';

const resource = (id: string, type: string, settings: Record<string, string>, extra: Partial<Resource> = {}): Resource =>
	({ id, kind: id.startsWith('sn') ? 'subnet' : 'network', provider: 'azure', name: id, region: 'UK South', settings, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, catalogue: undefined, resourceType: type, ...extra } as unknown as Resource);

test('ipv4Range parses a CIDR', () => {
	assert.equal(ipv4Range('10.20.0.0/16')?.prefix, 16);
});

test('free /24 blocks skip the subnets already in the space', () => {
	const network = resource('net', 'azurerm_virtual_network', { address_space: JSON.stringify(['10.20.0.0/22']) });
	const subnet = resource('sn1', 'azurerm_subnet', { address_prefixes: JSON.stringify(['10.20.1.0/24']) }, { parentId: 'net' });
	const architecture = { name: 't', variables: [], resources: [network, subnet], items: [], connections: [] } as unknown as Architecture;
	const [space] = plannerSpaces(architecture, network);
	assert.equal(space?.used.length, 1);
	assert.equal(Math.round((space?.utilisation ?? 0) * 100), 25);
	assert.deepEqual(freeBlocks(space!, 24).map(block => block.cidr), ['10.20.0.0/24', '10.20.2.0/24', '10.20.3.0/24']);
});

test('a /26 block inside a used /24 is not free', () => {
	const space = { cidr: '10.0.0.0/24', range: ipv4Range('10.0.0.0/24')!, used: [ipv4Range('10.0.0.0/27')!].map(range => ({ ...range, cidr: '10.0.0.0/27' })), utilisation: 0 };
	const blocks = freeBlocks(space, 26).map(block => block.cidr);
	assert.deepEqual(blocks, ['10.0.0.64/26', '10.0.0.128/26', '10.0.0.192/26']);
});

test('no block smaller than the space itself is offered', () => {
	const space = { cidr: '10.0.0.0/24', range: ipv4Range('10.0.0.0/24')!, used: [], utilisation: 0 };
	assert.deepEqual(freeBlocks(space, 16), []);
});
