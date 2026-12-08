import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	AWS_AZ_RESOURCE_TYPES,
	GCP_ZONE_RESOURCE_TYPES,
	awsAzsStatusNotice,
	azureStorageSkusStatusNotice,
	filterAzureStorageSkus,
	gcpZonesStatusNotice,
} from './storageZonesOfferings.ts';

test('filterAzureStorageSkus filters by tier, kind, and query with fallback', () => {
	const skus = [
		{ name: 'Standard_LRS', tier: 'Standard', kind: 'StorageV2', replication: 'LRS', zones: [], restricted: false },
		{ name: 'Standard_ZRS', tier: 'Standard', kind: 'StorageV2', replication: 'ZRS', zones: ['1', '2', '3'], restricted: false },
		{ name: 'Premium_LRS', tier: 'Premium', kind: 'BlockBlobStorage', replication: 'LRS', zones: [], restricted: true, restrictionReason: 'NotAvailableForSubscription' },
	];
	assert.equal(filterAzureStorageSkus(skus, 'Standard', 'StorageV2', 'zrs').length, 1);
	assert.equal(filterAzureStorageSkus(skus, 'Premium', undefined, '').length, 1);
	assert.match(azureStorageSkusStatusNotice({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-08T09:40:00Z',
		skus,
		truncated: false,
	}) ?? '', /3 Storage SKUs in uksouth/);
});

test('AWS AZ and GCP zone helpers expose resource sets and honest notices', () => {
	assert.ok(AWS_AZ_RESOURCE_TYPES.has('aws_subnet'));
	assert.ok(GCP_ZONE_RESOURCE_TYPES.has('google_compute_instance'));
	assert.match(awsAzsStatusNotice({
		status: 'ok',
		region: 'us-east-1',
		refreshedAt: '2026-12-08T09:40:00Z',
		zones: [{ zoneName: 'us-east-1a', zoneId: 'use1-az1' }],
		truncated: false,
	}) ?? '', /1 available zones in us-east-1/);
	assert.match(gcpZonesStatusNotice({
		status: 'ok',
		location: 'us-central1',
		refreshedAt: '2026-12-08T09:40:00Z',
		zones: [{ name: 'us-central1-a', status: 'UP' }],
		truncated: false,
	}) ?? '', /1 zones in us-central1/);
});
