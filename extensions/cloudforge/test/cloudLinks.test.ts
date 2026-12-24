/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudPage } from '../src/deploy/cloudLinks.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

test('a resource opens in its own portal, and its log says who changed it', () => {
	const vm = '/subscriptions/0-1/resourceGroups/rg one/providers/Microsoft.Compute/virtualMachines/vm';
	assert.equal(cloudPage(vm, 'resource'), 'https://portal.azure.com/#resource/subscriptions/0-1/resourceGroups/rg%20one/providers/Microsoft.Compute/virtualMachines/vm');
	assert.ok(cloudPage(vm, 'activity')!.endsWith('/virtualMachines/vm/eventlogs'));
	const instance = 'arn:aws:ec2:eu-west-2:123456789012:instance/i-0abc';
	assert.equal(cloudPage(instance, 'resource'), 'https://console.aws.amazon.com/go/view?arn=arn%3Aaws%3Aec2%3Aeu-west-2%3A123456789012%3Ainstance%2Fi-0abc');
	assert.equal(cloudPage(instance, 'activity'), 'https://eu-west-2.console.aws.amazon.com/cloudtrailv2/home?region=eu-west-2#/events?ResourceName=i-0abc');
	assert.equal(cloudPage('arn:aws:s3:::logs', 'activity', 'eu-west-1'), 'https://eu-west-1.console.aws.amazon.com/cloudtrailv2/home?region=eu-west-1#/events?ResourceName=logs');
	assert.equal(cloudPage('arn:aws:s3:::logs', 'activity'), undefined);
	const google = cloudPage('projects/shop/zones/europe-west2-a/instances/web', 'activity')!;
	assert.ok(google.startsWith('https://console.cloud.google.com/logs/query;query=') && google.endsWith('?project=shop'));
	assert.equal(cloudPage('projects/shop/zones/europe-west2-a/instances/web', 'resource'), undefined);
	for (const id of ['', 'javascript:alert(1)', 'https://example.com/projects/x/y', '/subscriptions/', 'arn:other']) {
		assert.equal(cloudPage(id, 'resource'), undefined, id);
		assert.equal(cloudPage(id, 'activity'), undefined, id);
	}
});

test('the page names a resource by its address, never by a link', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'openCloudResource', address: 'module.net["eu"].aws_vpc.main', page: 'activity', url: 'https://example.com' }), { type: 'openCloudResource', address: 'module.net["eu"].aws_vpc.main', page: 'activity' });
	assert.equal(parseWebviewMessage({ type: 'openCloudResource', address: '', page: 'activity' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openCloudResource', address: 'aws_vpc.main', page: 'delete' }), undefined);
});
