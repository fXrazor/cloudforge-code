/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCloudImportRequest, parseCloudInventory, parseGeneratedImport } from '../../src/canvas/cloudInventory.ts';
import { alsoUsed, cloudFacets, cloudGroups, cloudProblem, cloudRows, cloudTypeLabel, importable, needsLink, noFilters } from './cloudImport.ts';

const answer = {
	status: 'ok', provider: 'aws', region: 'eu-west-2', refreshedAt: '2026-12-24T20:00:00Z', unsupported: 0, unreadable: 1, truncated: false,
	resources: [
		{ id: 'sg-1', type: 'aws_security_group', name: 'web', group: 'vpc-1', location: 'eu-west-2' },
		{ id: 'vpc-1', type: 'aws_vpc', name: 'Shop', group: 'vpc-1', location: 'eu-west-2', managed: true },
		{ id: 'vpc-2', type: 'aws_vpc', name: 'vpc-2', group: 'vpc-2', owner: 'AWS (default network)' },
		{ id: 'jobs', type: 'aws_sqs_queue', name: 'jobs' },
		{ id: 'bad"id', type: 'aws_vpc', name: 'x' },
	],
};

test('lists what can be imported, together with what it belongs to', () => {
	const inventory = parseCloudInventory(answer, 'aws')!;
	assert.equal(inventory.resources.length, 4);
	assert.equal(parseCloudInventory(answer, 'azure'), undefined);
	const rows = cloudRows(inventory, { query: '', owned: false });
	assert.deepEqual(cloudGroups(inventory, rows).map(group => [group.label, group.rows.map(row => row.id)]), [['Shop', ['vpc-1', 'sg-1']], [cloudTypeLabel('aws_sqs_queue'), ['jobs']]]);
	assert.deepEqual(cloudRows(inventory, { query: '', owned: true }).map(row => row.id), ['sg-1', 'vpc-1', 'vpc-2', 'jobs']);
	assert.deepEqual(cloudRows(inventory, { query: 'security WEB', owned: false }).map(row => row.id), ['sg-1']);
});

test('says what to do when there is no list', () => {
	const inventory = parseCloudInventory({ ...answer, status: 'unlinked', resources: [] }, 'aws')!;
	assert.deepEqual([cloudProblem(inventory)?.link, cloudProblem({ ...inventory, status: 'ok' })], [true, undefined]);
	assert.deepEqual([needsLink(inventory), needsLink({ ...inventory, status: 'throttled' })], [true, false]);
	assert.equal(importable(parseCloudInventory(answer, 'aws')!), 2);
	assert.equal(parseCloudInventory({ ...answer, account: 'Contoso Dev' }, 'aws')!.account, 'Contoso Dev');
	assert.match(cloudProblem({ ...inventory, status: 'something new' })!.text, /could not list/);
});

test('checks what the window asks for and what the service answers', () => {
	const item = { type: 'aws_vpc', id: 'vpc-1', name: 'Shop' };
	assert.deepEqual(parseCloudImportRequest({ provider: 'aws', region: 'eu-west-2', items: [{ ...item, extra: 1 }] }), { provider: 'aws', region: 'eu-west-2', items: [item] });
	assert.equal(parseCloudImportRequest({ provider: 'azure', region: 'eu-west-2', items: [item] }), undefined);
	assert.equal(parseCloudImportRequest({ provider: 'aws', items: [{ ...item, id: '${x}' }] }), undefined);
	assert.equal(parseCloudImportRequest({ provider: 'aws', items: Array(501).fill(item) }), undefined);
	const generated = parseGeneratedImport({ status: 'ok', terraform: 'x', resources: [{ address: 'aws_vpc.shop', name: 'Shop', changes: ['tags'], secrets: [] }], leftOut: [{ name: 'q', type: 'aws_sqs_queue', reason: 'gone' }] })!;
	assert.deepEqual([generated.resources[0].changes, generated.leftOut[0].reason], [['tags'], 'gone']);
	assert.equal(parseGeneratedImport({ status: 'ok' }), undefined);
});

test('a large account is narrowed down by group, type, region and tag', () => {
	const row = (n: number, type: string, group: string, env: string) => ({ id: `/subscriptions/s/resourceGroups/${group}/x/${n}`, type, name: `n${n}`, group, location: n % 2 ? 'uksouth' : 'ukwest', tags: { env } });
	const inventory = parseCloudInventory({
		status: 'ok', provider: 'azure', refreshedAt: '', unsupported: 1, unreadable: 0, truncated: false,
		unsupportedKinds: [{ kind: 'microsoft.a/b', count: 3 }, { count: 1 }], elsewhere: [{ name: 'Production', count: 812 }],
		resources: Array.from({ length: 4000 }, (_, n) => row(n, n % 4 ? 'azurerm_public_ip' : 'azurerm_virtual_network', `rg-${n % 40}`, n % 3 ? 'dev' : 'prod')),
	}, 'azure')!;
	assert.equal(inventory.resources.length, 4000);
	assert.deepEqual(inventory.unsupportedKinds, [{ kind: 'microsoft.a/b', count: 3 }]);
	assert.deepEqual(inventory.elsewhere, [{ name: 'Production', count: 812 }]);
	const filters = { ...noFilters, group: new Set(['rg-1', 'rg-4']), tag: new Set(['env: prod']) };
	const rows = cloudRows(inventory, { query: '', owned: false, filters });
	assert.ok(rows.length > 0 && rows.every(item => ['rg-1', 'rg-4'].includes(item.group!) && item.tags!.env === 'prod'));
	const facets = Object.fromEntries(cloudFacets(inventory, { query: '', owned: false, filters }).map(item => [item.facet, item.values]));
	// The other groups can still be added to the choice.
	assert.equal(facets.group.length, 40);
	assert.equal(facets.type.reduce((sum, item) => sum + item.count, 0), rows.length);
	assert.deepEqual(cloudGroups(inventory, rows, 'place').map(group => group.label), ['uksouth', 'ukwest']);
	assert.equal(cloudRows(inventory, { query: 'prod n3', owned: false }).every(item => item.tags!.env === 'prod'), true);
});

test('names what the chosen resources use, but only by an ID that is certain', () => {
	const net = '/subscriptions/s/resourceGroups/shop/providers/Microsoft.Network/virtualNetworks/net';
	const inventory = parseCloudInventory({
		status: 'ok', provider: 'azure', refreshedAt: '', resources: [
			{ id: net, type: 'azurerm_virtual_network', name: 'net', group: 'Shop' },
			{ id: net + '/subnets/web', type: 'azurerm_subnet', name: 'web', group: 'Shop' },
			{ id: '/subscriptions/s/resourceGroups/Shop', type: 'azurerm_resource_group', name: 'Shop', group: 'Shop' },
			{ id: 'web', type: 'azurerm_public_ip', name: 'web', group: 'Shop' },
		],
	}, 'azure')!;
	const terraform = `resource "azurerm_subnet" "web" {\n  name = "web"\n  resource_group_name = "shop"\n  x = "${net.toUpperCase()}"\n}`;
	assert.deepEqual(alsoUsed(inventory, terraform, new Map([[net + '/subnets/web', 1]])).map(row => row.name), ['net', 'Shop']);
});
