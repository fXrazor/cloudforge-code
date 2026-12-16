/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configAddress, placementsFromInputs, regionOfAwsZone } from '../src/deploy/deployPlacements.ts';
import { parseCostInputs } from '../src/finops/inputs.ts';

const lit = (value: unknown) => ({ kind: 'literal', value });
const expr = (text: string) => ({ kind: 'expression', text });

test('placements read the region, the resource group location, zones and the linked account region', () => {
	const parsed = parseCostInputs({
		sourceRevision: 'r1',
		variables: [{ name: 'location', sensitive: false, default: lit('westeurope') }],
		resources: [
			{ address: 'azurerm_resource_group.rg', attributes: { location: lit('UK South') } },
			{ address: 'azurerm_linux_virtual_machine.vm', attributes: { location: expr('azurerm_resource_group.rg.location'), zone: lit('2') } },
			{ address: 'azurerm_storage_account.sa', attributes: { location: expr('var.location') } },
			{ address: 'aws_instance.web', attributes: { availability_zone: lit('us-east-1b') } },
			{ address: 'aws_s3_bucket.logs', attributes: {} },
			{ address: 'google_compute_instance.vm', attributes: { zone: lit('europe-west2-a') } },
			{ address: 'kubernetes_namespace.app', attributes: {} },
		],
	})!;
	const placements = placementsFromInputs(parsed.inputs, { aws: 'eu-west-2' });
	assert.deepEqual(placements['azurerm_resource_group.rg'], { region: 'uksouth', from: 'resource' });
	assert.deepEqual(placements['azurerm_linux_virtual_machine.vm'], { region: 'uksouth', zone: '2', from: 'resourceGroup' });
	assert.equal(placements['azurerm_storage_account.sa'].region, 'westeurope');
	assert.deepEqual(placements['aws_instance.web'], { region: 'us-east-1', zone: 'us-east-1b', from: 'zone' });
	assert.deepEqual(placements['aws_s3_bucket.logs'], { region: 'eu-west-2', from: 'account' });
	assert.equal(placements['google_compute_instance.vm'].region, 'europe-west2');
	assert.equal(placements['kubernetes_namespace.app'], undefined);
	assert.equal(placementsFromInputs(parsed.inputs)['aws_s3_bucket.logs'].from, 'missing');
});

test('zone and instance helpers', () => {
	assert.equal(regionOfAwsZone('eu-west-2c'), 'eu-west-2');
	assert.equal(regionOfAwsZone('eu-west-2'), undefined);
	assert.equal(configAddress('module.net.aws_subnet.a["x"]'), 'module.net.aws_subnet.a');
});
