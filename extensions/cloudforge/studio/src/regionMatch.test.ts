/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { availableRegion, listedRegion, regionPatch } from './regionMatch.ts';

test('a region stored as its code maps onto the listed label', () => {
	const options = ['UK South', 'France Central', 'UK West'];
	assert.equal(listedRegion('uksouth', options), 'UK South');
	assert.equal(listedRegion('francecentral', options), 'France Central');
	assert.equal(listedRegion('France Central', options), 'France Central');
	assert.equal(listedRegion('nowhere', options), 'nowhere');
});

test('editing an imported VM region updates the Terraform location without mutating the undo snapshot', () => {
	const settings = { location: 'uksouth', size: 'Standard_B2s' };
	assert.deepEqual(regionPatch(settings, 'location', 'East US 2'), { region: 'East US 2', settings: { location: 'eastus2', size: 'Standard_B2s' } });
	assert.equal(settings.location, 'uksouth');
	assert.deepEqual(regionPatch({}, 'region', 'eu-west-2'), { region: 'eu-west-2' });
});

test('new resources never inherit an unavailable region after an account change', () => {
	const scope = { provider: 'azure' as const, source: 'authenticatedScopeApi' as const, refreshedAt: 'now', isFallback: false, stale: false,
		regions: [{ name: 'swedencentral', displayName: 'Sweden Central', availabilityZones: [] }] };
	assert.equal(availableRegion('Sweden Central', scope), 'Sweden Central');
	assert.equal(availableRegion('uksouth', scope), '');
	assert.equal(availableRegion('uksouth', { ...scope, isFallback: true }), 'uksouth');
	assert.equal(availableRegion('swedencentral', { ...scope, regions: [] }), '');
});
