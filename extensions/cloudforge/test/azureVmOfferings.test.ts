/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { parseAwsEksVersionsPayload, parseAwsInstanceTypesPayload, parseAzureAksVersionsPayload, parseAzureDiskSkusPayload, parseAzureVmImagesPayload, parseAzureVmSizesPayload } from '../src/canvas/serviceAdapters.ts';

test('requestAzureVmSizes validates location strictly and rejects shell/batch metacharacters', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureVmSizes', location: 'UKSouth' }), {
		type: 'requestAzureVmSizes',
		location: 'uksouth',
	});
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureVmSizes', location: 'eastus2', refresh: true }), {
		type: 'requestAzureVmSizes',
		location: 'eastus2',
		refresh: true,
	});
	assert.equal(parseWebviewMessage({ type: 'requestAzureVmSizes', location: 'eastus&whoami' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'requestAzureVmSizes', location: '../etc' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'requestAzureVmSizes', location: 'a' }), undefined);
});

test('parseAzureVmSizesPayload parses live SKUs, restrictions, and caps safely', () => {
	const parsed = parseAzureVmSizesPayload({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-06T23:10:00Z',
		truncated: false,
		skus: [
			{
				name: 'Standard_D2s_v5',
				family: 'standardDSv5Family',
				tier: 'Standard',
				vCpus: 2,
				memoryGb: 8,
				zones: ['1', '2', '3'],
				restricted: false,
				restrictedZones: ['3'],
				restrictionReason: 'NotAvailableForSubscription',
			},
			{ bad: true },
		],
	}, 'uksouth');
	assert.ok(parsed);
	assert.equal(parsed.status, 'ok');
	assert.equal(parsed.skus.length, 1);
	assert.equal(parsed.skus[0].name, 'Standard_D2s_v5');
	assert.deepEqual(parsed.skus[0].zones, ['1', '2', '3']);
	assert.deepEqual(parsed.skus[0].restrictedZones, ['3']);
	assert.equal(parseAzureVmSizesPayload({ status: 'unknown', skus: [] }, 'uksouth'), undefined);
});

test('requestAzureAksVersions and parseAzureAksVersionsPayload validate and normalize AKS versions', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureAksVersions', location: 'UK South'.replace(/\s/g, '') }), {
		type: 'requestAzureAksVersions',
		location: 'uksouth',
	});
	assert.equal(parseWebviewMessage({ type: 'requestAzureAksVersions', location: 'eastus|calc' }), undefined);
	const parsed = parseAzureAksVersionsPayload({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-06T23:20:00Z',
		truncated: false,
		versions: [
			{ version: '1.31.2', isDefault: true, isPreview: false, isLts: false },
			{ version: '1.30.5', isDefault: false, isPreview: false, isLts: true },
			{ bad: true },
		],
	}, 'uksouth');
	assert.ok(parsed);
	assert.equal(parsed.versions.length, 2);
	assert.equal(parsed.versions[0].version, '1.31.2');
	assert.equal(parsed.versions[0].isDefault, true);
	assert.equal(parsed.versions[1].isLts, true);
});

test('requestAzureDiskSkus/requestAzureVmImages and their adapters parse disk SKUs and popular images cleanly', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureDiskSkus', location: 'uksouth' }), { type: 'requestAzureDiskSkus', location: 'uksouth' });
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureVmImages', location: 'eastus', refresh: true }), { type: 'requestAzureVmImages', location: 'eastus', refresh: true });
	assert.equal(parseWebviewMessage({ type: 'requestAzureDiskSkus', location: 'bad;cmd' }), undefined);

	const disks = parseAzureDiskSkusPayload({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-06T23:35:00Z',
		truncated: false,
		skus: [{ name: 'Premium_LRS', tier: 'Premium', zones: ['1', '2', '3'], restricted: false }, { bad: true }],
	}, 'uksouth');
	assert.ok(disks);
	assert.equal(disks.skus.length, 1);
	assert.equal(disks.skus[0].name, 'Premium_LRS');

	const images = parseAzureVmImagesPayload({
		status: 'ok',
		location: 'uksouth',
		refreshedAt: '2026-12-06T23:35:00Z',
		truncated: false,
		images: [{ alias: 'Ubuntu2204', publisher: 'Canonical', offer: '0001-com-ubuntu-server-jammy', sku: '22_04-lts-gen2', version: 'latest' }],
	}, 'uksouth');
	assert.ok(images);
	assert.equal(images.images.length, 1);
	assert.equal(images.images[0].alias, 'Ubuntu2204');
});

test('requestAwsInstanceTypes and requestAwsEksVersions validate region strictly and parse payloads', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'requestAwsInstanceTypes', region: 'US-East-1' }), { type: 'requestAwsInstanceTypes', region: 'us-east-1' });
	assert.deepEqual(parseWebviewMessage({ type: 'requestAwsEksVersions', region: 'eu-west-2', refresh: true }), { type: 'requestAwsEksVersions', region: 'eu-west-2', refresh: true });
	assert.equal(parseWebviewMessage({ type: 'requestAwsInstanceTypes', region: 'us-east-1; whoami' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'requestAwsEksVersions', region: 'eastus' }), undefined);

	const ec2 = parseAwsInstanceTypesPayload({
		status: 'ok',
		region: 'us-east-1',
		refreshedAt: '2026-12-07T11:35:00Z',
		truncated: false,
		instanceTypes: [{ name: 't3.micro', family: 't3', zones: ['us-east-1a', 'us-east-1b'] }, { bad: true }],
	}, 'us-east-1');
	assert.ok(ec2);
	assert.equal(ec2.instanceTypes.length, 1);
	assert.equal(ec2.instanceTypes[0].name, 't3.micro');
	assert.deepEqual(ec2.instanceTypes[0].zones, ['us-east-1a', 'us-east-1b']);

	const eks = parseAwsEksVersionsPayload({
		status: 'ok',
		region: 'us-east-1',
		refreshedAt: '2026-12-07T11:35:00Z',
		truncated: false,
		versions: [{ version: '1.32', status: 'STANDARD_SUPPORT', isDefault: true, defaultPlatformVersion: 'eks.1' }],
	}, 'us-east-1');
	assert.ok(eks);
	assert.equal(eks.versions.length, 1);
	assert.equal(eks.versions[0].version, '1.32');
	assert.equal(eks.versions[0].isDefault, true);
});
