import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	awsVpcsNotice,
	azureResourceGroupsNotice,
	filterAwsVpcs,
	filterAzureResourceGroups,
	filterGcpNetworks,
	gcpNetworksNotice,
} from './inventoryOfferings.ts';

test('live inventory helpers filter and format honest read-only notices across Azure, AWS, and GCP', () => {
	const rgs = [
		{ name: 'rg-prod', location: 'uksouth', state: 'Succeeded' },
		{ name: 'rg-dev', location: 'eastus', state: 'Succeeded' },
	];
	assert.equal(filterAzureResourceGroups(rgs, 'uksouth').length, 1);
	assert.match(azureResourceGroupsNotice({ status: 'ok', refreshedAt: '2026-12-08T11:45:00Z', groups: rgs, truncated: false }) ?? '', /2 existing Resource Groups/);

	const vpcs = [
		{ vpcId: 'vpc-06cb33361dbe8e585', cidrBlock: '172.31.0.0/16', isDefault: true, state: 'available' },
		{ vpcId: 'vpc-prod', name: 'prod-vpc', cidrBlock: '10.0.0.0/16', isDefault: false, state: 'available' },
	];
	assert.equal(filterAwsVpcs(vpcs, '10.0.').length, 1);
	assert.match(awsVpcsNotice({ status: 'ok', region: 'us-east-1', refreshedAt: '2026-12-08T11:45:00Z', vpcs, truncated: false }) ?? '', /2 existing VPCs in us-east-1/);

	const nets = [
		{ name: 'default', autoCreateSubnetworks: true, routingMode: 'REGIONAL' },
		{ name: 'prod-net', autoCreateSubnetworks: false, routingMode: 'GLOBAL' },
	];
	assert.equal(filterGcpNetworks(nets, 'global').length, 1);
	assert.match(gcpNetworksNotice({ status: 'ok', refreshedAt: '2026-12-08T11:45:00Z', networks: nets, truncated: false }) ?? '', /2 existing GCP Networks/);
});
