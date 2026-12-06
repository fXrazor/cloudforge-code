/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Resource } from './model.ts';
import { reservedSubnetFindings } from './reservedSubnets.ts';

const subnet = (name: string, prefixes: string): Resource => ({
	id: 's', kind: 'subnet', provider: 'azure', name: 'snet', region: 'UK South', settings: { name: JSON.stringify(name), address_prefixes: JSON.stringify([prefixes]) }, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
} as unknown as Resource);

test('a gateway subnet smaller than /27 is reported', () => {
	assert.deepEqual(reservedSubnetFindings(subnet('GatewaySubnet', '10.0.1.0/28')), ['GatewaySubnet must be /27 or larger; 10.0.1.0/28 is too small for it.']);
});

test('reserved subnets at the minimum size are accepted', () => {
	assert.deepEqual(reservedSubnetFindings(subnet('GatewaySubnet', '10.0.1.0/27')), []);
	assert.deepEqual(reservedSubnetFindings(subnet('AzureFirewallSubnet', '10.0.2.0/26')), []);
	assert.deepEqual(reservedSubnetFindings(subnet('AzureBastionSubnet', '10.0.3.0/25')), []);
});

test('a firewall subnet at /27 is too small', () => {
	assert.equal(reservedSubnetFindings(subnet('AzureFirewallSubnet', '10.0.2.0/27')).length, 1);
});

test('ordinary subnet names are not checked', () => {
	assert.deepEqual(reservedSubnetFindings(subnet('app', '10.0.1.0/28')), []);
});
