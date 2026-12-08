import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	applyGcpSqlTierToBlocks,
	awsRdsCacheKey,
	awsRdsStatusNotice,
	azurePostgresStatusNotice,
	filterAwsRdsClasses,
	filterAzurePostgresSkus,
	filterGcpSqlTiers,
	formatAzurePostgresSkuSpecs,
	formatGcpSqlTierSpecs,
	gcpSqlTiersStatusNotice,
	normalizeAwsRdsEngine,
} from './dbOfferings.ts';

test('normalizeAwsRdsEngine allowlists engines and defaults to postgres', () => {
	assert.equal(normalizeAwsRdsEngine('MySQL'), 'mysql');
	assert.equal(normalizeAwsRdsEngine('aurora-postgresql'), 'aurora-postgresql');
	assert.equal(normalizeAwsRdsEngine('postgres; rm -rf /'), 'postgres');
	assert.equal(normalizeAwsRdsEngine(undefined), 'postgres');
	assert.equal(awsRdsCacheKey('US-East-1', 'MySQL'), 'us-east-1|mysql');
});

test('Azure PostgreSQL helpers filter, format specs, and produce honest notices', () => {
	const skus = [
		{ skuName: 'B_Standard_B1ms', tier: 'Burstable', vCores: 1, memoryGb: 2, zones: ['1'], zoneRedundantHa: false },
		{ skuName: 'GP_Standard_D2ds_v4', tier: 'GeneralPurpose', vCores: 2, memoryGb: 8, zones: ['1', '2'], zoneRedundantHa: true },
	];
	assert.equal(filterAzurePostgresSkus(skus, 'd2ds').length, 1);
	assert.equal(formatAzurePostgresSkuSpecs(skus[1]), 'GeneralPurpose · 2 vCores · 8 GB RAM · Zone-redundant HA');
	const notice = azurePostgresStatusNotice({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-08T09:00:00Z',
		skus,
		versions: ['16', '15'],
		truncated: false,
	});
	assert.match(notice ?? '', /2 PostgreSQL SKUs and 2 versions in uksouth/);
	assert.match(notice ?? '', /session-only/);
});

test('AWS RDS and GCP Cloud SQL helpers filter, format, and produce honest notices', () => {
	const classes = [
		{ name: 'db.m6g.large', multiAz: true },
		{ name: 'db.t4g.medium', multiAz: false },
	];
	assert.equal(filterAwsRdsClasses(classes, 't4g').length, 1);
	assert.match(awsRdsStatusNotice({
		status: 'ok',
		region: 'us-east-1',
		engine: 'postgres',
		refreshedAt: '2026-12-08T09:00:00Z',
		instanceClasses: classes,
		versions: ['16.3'],
		truncated: false,
	}) ?? '', /2 postgres instance classes/);

	const tiers = [
		{ name: 'db-custom-2-7680', ramBytes: 8 * 1024 * 1024 * 1024, diskQuotaBytes: 1024 * 1024 * 1024 * 1024 },
		{ name: 'db-f1-micro', ramBytes: 600 * 1024 * 1024 },
	];
	assert.equal(filterGcpSqlTiers(tiers, 'micro').length, 1);
	assert.equal(formatGcpSqlTierSpecs(tiers[0]), '8 GB RAM · 1.0 TB max disk');
	assert.match(gcpSqlTiersStatusNotice({
		status: 'ok',
		location: 'us-central1',
		refreshedAt: '2026-12-08T09:00:00Z',
		tiers,
		truncated: false,
	}) ?? '', /2 Cloud SQL tiers in us-central1/);

	const added = applyGcpSqlTierToBlocks([], 'db-custom-2-7680', 'blk-1');
	assert.equal(added.length, 1);
	assert.equal(added[0].type, 'settings');
	assert.equal(added[0].values.tier, 'db-custom-2-7680');
	const updated = applyGcpSqlTierToBlocks(added, 'db-f1-micro', 'blk-2');
	assert.equal(updated.length, 1);
	assert.equal(updated[0].values.tier, 'db-f1-micro');
});
