/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { buildCloudAccountsHtml, parseCloudAccountsMessage, parseCloudConnections, type CloudAccountsPageInput } from '../src/sidePanel/model.ts';

const sourceRevision = 'a'.repeat(64);

test('an import is read first, and added by the id of its review', () => {
	const read = { type: 'importFromCloud', requestId: 'r1', sourceRevision, request: { provider: 'aws', region: 'eu-west-2', items: [{ type: 'aws_vpc', id: 'vpc-1', name: 'Shop' }] } };
	assert.deepEqual(parseWebviewMessage(read), read);
	const add = { type: 'addCloudImport', requestId: 'r2', sourceRevision, reviewId: 'ab'.repeat(12) };
	assert.deepEqual(parseWebviewMessage({ ...add, terraform: 'resource "x" "y" {}' }), add);
	assert.equal(parseWebviewMessage({ ...add, reviewId: '../x' }), undefined);
	assert.equal(parseWebviewMessage({ ...add, sourceRevision: 'old' }), undefined);
});

test('a linked account offers its resources, when an architecture is open to take them', () => {
	assert.deepEqual(parseCloudAccountsMessage({ type: 'importResources', provider: 'azure' }), { type: 'importResources', provider: 'azure' });
	const connections = parseCloudConnections({
		connections: ['azure', 'aws', 'google'].map(provider => ({ provider, linked: provider === 'aws', binding: provider === 'aws' ? { profile: 'dev' } : undefined, keyStored: false, cliFound: true, aliases: [] })),
	});
	assert.ok(connections);
	const page: CloudAccountsPageInput = {
		provider: 'aws', projectName: 'Shop', projectOpen: true, connections, usedProviders: [], target: '', checks: {}, checking: [],
		logos: { azure: 'a', aws: 'b', awsDark: 'c', google: 'd' }, architectureName: 'Hub',
	};
	assert.match(buildCloudAccountsHtml(page, 'n', 'c'), /data-message="importResources" data-provider="aws"/);
	assert.doesNotMatch(buildCloudAccountsHtml({ ...page, provider: 'azure' }, 'n', 'c'), /importResources/);
	assert.doesNotMatch(buildCloudAccountsHtml({ ...page, architectureName: undefined }, 'n', 'c'), /importResources/);
});
