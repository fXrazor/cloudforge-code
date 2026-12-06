/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { parseAzureAksVersionsPayload, parseAzureVmSizesPayload } from '../src/canvas/serviceAdapters.ts';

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
