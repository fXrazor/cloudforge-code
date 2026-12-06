import test from 'node:test';
import assert from 'node:assert/strict';
import { listedRegion } from './regionMatch.ts';

test('a region stored as its code maps onto the listed label', () => {
	const options = ['UK South', 'France Central', 'UK West'];
	assert.equal(listedRegion('uksouth', options), 'UK South');
	assert.equal(listedRegion('francecentral', options), 'France Central');
	assert.equal(listedRegion('France Central', options), 'France Central');
	assert.equal(listedRegion('nowhere', options), 'nowhere');
});
