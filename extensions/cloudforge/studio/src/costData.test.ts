/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseCollectionOutcome, parseCostRecord } from './costData.ts';

const catalogueRecord = () => ({
	kind: 'catalogue-price',
	unitPrice: { value: '0.00000000000000000001', currency: 'USD' },
	unit: { status: 'canonical', id: 'gigabyte-month' },
	source: {
		provider: 'aws',
		sourceKind: 'public-catalogue',
		catalogueId: 'aws-public',
		serviceId: 'AmazonEC2',
		skuId: 'EC2-ABCDE',
		region: 'us-east-1',
		retrievedAt: '2026-12-01T10:00:00Z',
		freshness: 'current'
	},
	effectivePeriod: {
		granularity: 'month',
		startDate: '2026-12-01',
		endDateExclusive: '2027-01-01'
	}
});

const estimateRecord = () => ({
	kind: 'estimate',
	amount: { value: '12.5', currency: 'USD' },
	period: {
		granularity: 'month',
		startDate: '2026-12-01',
		endDateExclusive: '2027-01-01'
	},
	assumptions: [{
		name: 'storage-capacity',
		value: '10',
		unit: { status: 'canonical', id: 'gigabyte' },
		origin: 'user'
	}],
	source: {
		provider: 'azure',
		sourceKind: 'public-catalogue',
		catalogueId: 'azure-public',
		serviceId: 'storage',
		skuId: 'standard-lrs',
		retrievedAt: '2026-12-01T10:00:00Z',
		freshness: 'unknown'
	},
	attribution: {
		status: 'verified',
		resourceId: 'resource-123',
		confidence: 'verified'
	}
});

const observedRecord = () => ({
	kind: 'observed-cost',
	netAmount: { value: '-0.01', currency: 'USD' },
	usagePeriod: {
		granularity: 'hour',
		startAt: '2026-12-01T09:00:00+02:00',
		endAtExclusive: '2026-12-01T08:00:00Z'
	},
	source: {
		provider: 'google',
		sourceKind: 'billing-export',
		scopeRef: 'scope-00000000-0000-4000-8000-000000000001',
		nativeMetricId: 'cost-type/net',
		semanticBasis: 'actual-net-non-amortized',
		derivation: 'reported-components',
		retrievedAt: '2026-12-01T10:00:00Z',
		freshness: 'stale',
		finality: 'provisional'
	},
	components: {
		status: 'reported',
		items: [{
			category: 'credit',
			amount: { value: '-0.01', currency: 'USD' },
			includedInNet: true
		}]
	},
	attribution: { status: 'unmatched' }
});

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

test('cost record variants preserve exact amounts and distinct semantics', () => {
	for (const expected of [catalogueRecord(), estimateRecord(), observedRecord()]) {
		assert.deepEqual(parseCostRecord(expected), expected);
	}
});

test('record validation rejects malformed money, units, and periods', () => {
	const invalidValues = [
		{ ...catalogueRecord(), unitPrice: { value: '1e2', currency: 'USD' } },
		{ ...catalogueRecord(), unitPrice: { value: '1.230', currency: 'USD' } },
		{ ...catalogueRecord(), unitPrice: { value: '-0', currency: 'USD' } },
		{ ...catalogueRecord(), unitPrice: { value: '1', currency: 'ZZZ' } },
		{ ...catalogueRecord(), unit: { status: 'canonical', id: 'C:\\Users\\dale' } },
		{ ...catalogueRecord(), unit: { status: 'unrecognized', providerUnit: 'GB/../month' } },
		{
			...catalogueRecord(),
			effectivePeriod: {
				granularity: 'day',
				startDate: '2026-02-30',
				endDateExclusive: '2026-03-01'
			}
		}
	];
	for (const value of invalidValues) {
		assert.throws(() => parseCostRecord(value));
	}
});

test('estimate and observed records reject impossible or untrusted fields', () => {
	const negativeTotal = clone(estimateRecord());
	negativeTotal.amount.value = '-0.01';

	const accountIdentifier = clone(catalogueRecord());
	accountIdentifier.source.catalogueId = '123456789012';

	const accountIdAsResource = clone(estimateRecord());
	accountIdAsResource.attribution.resourceId = '123456789012';

	const observed = clone(observedRecord());
	const secretField = {
		...observed,
		source: { ...observed.source, accountId: 'synthetic-account-id' }
	};

	const invalidSemantic = clone(observedRecord());
	invalidSemantic.source.semanticBasis = 'amortized';

	const reversedPeriod = clone(observedRecord());
	reversedPeriod.usagePeriod.startAt = '2026-12-01T08:00:00Z';
	reversedPeriod.usagePeriod.endAtExclusive = '2026-12-01T10:00:00+02:00';

	for (const value of [negativeTotal, accountIdentifier, accountIdAsResource, secretField, invalidSemantic, reversedPeriod]) {
		assert.throws(() => parseCostRecord(value));
	}
});

test('collection outcomes distinguish complete empty from partial and unavailable', () => {
	assert.deepEqual(
		parseCollectionOutcome({ status: 'complete', records: [], issues: [] }),
		{ status: 'complete', records: [], issues: [] }
	);
	assert.throws(() => parseCollectionOutcome({ status: 'partial', records: [], issues: [] }));
	assert.throws(() => parseCollectionOutcome({ status: 'unavailable', issues: [] }));

	assert.equal(parseCollectionOutcome({
		status: 'partial',
		records: [observedRecord()],
		issues: [{ code: 'SOURCE_UNAVAILABLE', retryable: true }]
	}).status, 'partial');
	assert.equal(parseCollectionOutcome({
		status: 'unavailable',
		issues: [{ code: 'AUTHORIZATION_REQUIRED', retryable: false }]
	}).status, 'unavailable');
});

test('paired valid fixtures preserve every contract variant and collection state', () => {
	const fixture = JSON.parse(readFileSync(new URL('./fixtures/costData/valid.json', import.meta.url), 'utf8')) as {
		records: unknown[];
		outcomes: unknown[];
	};

	for (const expected of fixture.records) {
		assert.deepEqual(parseCostRecord(expected), expected);
	}
	for (const expected of fixture.outcomes) {
		assert.deepEqual(parseCollectionOutcome(expected), expected);
	}
});

test('paired invalid fixtures reject malformed and sensitive contract records', () => {
	const fixture = JSON.parse(readFileSync(new URL('./fixtures/costData/invalid.json', import.meta.url), 'utf8')) as {
		cases: { name: string; record: unknown }[];
	};

	for (const item of fixture.cases) {
		assert.throws(() => parseCostRecord(item.record), /Invalid cost data:/, item.name);
	}
});
