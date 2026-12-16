/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_REGIONS, providerOf, resolveRegion, zoneOf } from './cloudRegions.ts';
import { buildGlobeModel, providerFocus, shortTypeLabel, worstStatus } from './globeModel.ts';

test('every region has a unique code per provider and sane coordinates', () => {
	const seen = new Set<string>();
	for (const region of CLOUD_REGIONS) {
		const key = region.provider + ':' + region.code;
		assert.ok(!seen.has(key), key);
		seen.add(key);
		assert.ok(Math.abs(region.lat) <= 90 && Math.abs(region.lng) <= 180, key);
	}
	assert.ok(CLOUD_REGIONS.filter(r => r.provider === 'aws').length >= 30);
	assert.ok(CLOUD_REGIONS.filter(r => r.provider === 'azure').length >= 50);
	assert.ok(CLOUD_REGIONS.filter(r => r.provider === 'gcp').length >= 40);
});

test('regions resolve from codes, Azure display names and zones', () => {
	assert.equal(resolveRegion('azure', 'UK South')?.region.code, 'uksouth');
	assert.equal(resolveRegion('azure', 'uksouth')?.region.city, 'London');
	assert.deepEqual(resolveRegion('aws', 'us-east-1a') && { code: resolveRegion('aws', 'us-east-1a')!.region.code, zone: resolveRegion('aws', 'us-east-1a')!.zone }, { code: 'us-east-1', zone: 'a' });
	assert.equal(resolveRegion('gcp', 'europe-west2-b')?.zone, 'b');
	assert.equal(resolveRegion('gcp', 'europe-west2')?.region.name, 'London');
	assert.equal(resolveRegion('aws', 'var.region'), undefined);
	assert.equal(resolveRegion('aws', 'global'), undefined);
	assert.equal(providerOf('google_compute_instance'), 'gcp');
	assert.equal(providerOf('azurerm_subnet'), 'azure');
	const uk = resolveRegion('azure', 'uksouth')!.region;
	assert.equal(zoneOf(uk, '["2"]'), '2');
	assert.equal(zoneOf(uk, 'z'), undefined);
});

test('resources group by provider region with a type breakdown and the worst status', () => {
	const model = buildGlobeModel([
		{ id: '1', address: 'aws_instance.web', type: 'aws_instance', label: 'web', provider: 'aws', region: 'eu-west-2', zone: 'eu-west-2a', status: 'planned' },
		{ id: '2', address: 'aws_instance.api', type: 'aws_instance', label: 'api', provider: 'aws', region: 'eu-west-2', zone: 'eu-west-2b', status: 'deploying' },
		{ id: '3', address: 'aws_vpc.main', type: 'aws_vpc', label: 'main', provider: 'aws', region: 'eu-west-2' },
		{ id: '4', address: 'azurerm_resource_group.rg', type: 'azurerm_resource_group', label: 'rg', provider: 'azure', region: 'UK South' },
		{ id: '5', address: 'aws_s3_bucket.replica', type: 'aws_s3_bucket', label: 'replica', provider: 'aws', region: 'us-east-1' },
		{ id: '6', address: 'aws_cloudfront_distribution.cdn', type: 'aws_cloudfront_distribution', label: 'cdn', provider: 'aws', region: 'global' },
		{ id: '7', address: 'aws_instance.x', type: 'aws_instance', label: 'x', provider: 'aws', region: 'var.region' },
		{ id: '8', address: 'kubernetes_namespace.app', type: 'kubernetes_namespace', label: 'app', provider: 'kubernetes' },
	], [{ source: '3', target: '5' }, { source: '1', target: '3' }]);
	const london = model.regions.find(r => r.key === 'aws:eu-west-2')!;
	assert.equal(london.resources.length, 3);
	assert.deepEqual(london.breakdown[0], { label: 'EC2', count: 2 });
	assert.equal(london.status, 'deploying');
	assert.deepEqual(london.zones.map(z => z.label), ['eu-west-2a', 'eu-west-2b']);
	assert.equal(london.regional, 1);
	// London is shared by AWS and Azure, so the pins are nudged apart.
	const azure = model.regions.find(r => r.key === 'azure:uksouth')!;
	assert.notEqual(azure.lng, london.lng);
	assert.equal(model.arcs.length, 1);
	assert.equal(model.arcs[0].kind, 'reference');
	assert.deepEqual(model.unplaced.map(u => u.reason), ['global', 'unknown-region', 'other-provider']);
	assert.deepEqual(model.providers, ['aws', 'azure']);
	assert.ok(providerFocus(model, 'azure'));
	assert.equal(providerFocus(model, 'gcp'), undefined);
});

test('cross-region replication links read as replication arcs', () => {
	const model = buildGlobeModel([
		{ id: 'a', address: 'azurerm_mssql_database.primary', type: 'azurerm_mssql_database', label: 'p', provider: 'azure', region: 'westeurope' },
		{ id: 'b', address: 'azurerm_mssql_failover_group.fg', type: 'azurerm_mssql_failover_group', label: 'f', provider: 'azure', region: 'northeurope' },
	], [{ source: 'a', target: 'b' }]);
	assert.equal(model.arcs[0].kind, 'failover');
});

test('labels and status ranking', () => {
	assert.equal(shortTypeLabel('aws_db_instance'), 'RDS');
	assert.equal(shortTypeLabel('azurerm_app_service_plan'), 'App service plan');
	assert.equal(worstStatus(['active', 'error', 'planned']), 'error');
});
