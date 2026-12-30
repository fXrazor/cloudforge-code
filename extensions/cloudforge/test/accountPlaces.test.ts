/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { enrichAccountList, parseAwsAccountAlias, parseAzurePlaces, parseGoogleParents } from '../src/sidePanel/accountPlaces.ts';
import { buildCloudAccountsHtml, parseCloudAccountList, parseCloudConnections, type CloudAccountsPageInput } from '../src/sidePanel/model.ts';

const SUB = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeee1111';
const TENANT = '11111111-2222-3333-4444-555555552222';
const MG = 'bbbbbbbb-cccc-dddd-eeee-ffff00001111';

test('azure place names are kept and ids are not', () => {
	const places = parseAzurePlaces({
		value: [
			{ id: `/providers/Microsoft.Management/managementGroups/${MG}`, type: 'Microsoft.Management/managementGroups', name: MG, displayName: 'Platform' },
			{ id: `/providers/Microsoft.Management/managementGroups/${MG}/subscriptions/${SUB}`, type: 'Microsoft.Management/managementGroups/subscriptions', name: SUB, displayName: 'Dev', parent: { id: `/providers/Microsoft.Management/managementGroups/${MG}` } },
			{ type: 'Microsoft.Management/managementGroups', name: 'secret', displayName: TENANT },
		],
	}, [{ tenantId: TENANT, displayName: 'Contoso' }, { tenantId: '22222222-2222-2222-2222-222222222222', displayName: 'Other' }], [{ id: SUB, tenantId: TENANT }]);
	assert.equal(places.groups[SUB], 'Platform');
	assert.equal(places.tenant, 'Contoso');
	assert.equal(JSON.stringify(places).includes(TENANT), false);
	assert.equal(JSON.stringify(Object.values(places.groups)).includes(MG), false);
	assert.equal(parseAwsAccountAlias({ AccountAliases: ['contoso-prod'] }), 'contoso-prod');
	assert.equal(parseAwsAccountAlias({ AccountAliases: ['not an alias'] }), undefined);
	const google = parseGoogleParents(
		[{ projectId: 'contoso-app-1', parent: { type: 'organization', id: '123456789012' } }, { projectId: 'other-app-123', parent: { type: 'folder', id: '99' } }],
		[{ organizationId: '123456789012', displayName: 'Contoso' }],
	);
	assert.deepEqual(google, { home: 'Contoso', parents: { 'contoso-app-1': 'Contoso' } });
});

test('the page fills the editor and shows a place name without the id', () => {
	const list = parseCloudAccountList({ provider: 'azure', status: 'ok', accounts: [{ subscriptionId: SUB, tenantId: TENANT, name: 'Dev', cloud: 'AzureCloud', isDefault: true }], truncated: false })!;
	const enriched = { ...list, home: 'Contoso', accounts: [{ ...list.accounts[0], group: 'Platform' }] };
	const connections = parseCloudConnections({ connections: [{ provider: 'azure', signIn: 'Azure CLI', cliFound: true, linked: true, keyStored: false, binding: { subscriptionId: '…1111', label: 'Dev' } }] })!;
	const input: CloudAccountsPageInput = {
		provider: 'azure', projectOpen: true, projectName: 'One', connections, usedProviders: ['azure'], target: '', checks: {}, checking: [],
		accounts: enriched,
		logos: { azure: 'a', aws: 'b', awsDark: 'c', google: 'd' },
		marks: { azureSubscription: 'sub.svg', awsAccount: 'aws-account.svg', googleProject: 'google-project.svg' },
	};
	const html = buildCloudAccountsHtml(input, 'n', 'vscode-resource:');
	assert.match(html, /height: 100%/);
	assert.doesNotMatch(html, /max-width:\s*980px/);
	assert.match(html, /src="sub\.svg"/);
	assert.match(html, /4 subscriptions in Contoso|1 subscriptions in Contoso|1 subscription in Contoso/);
	assert.match(html, /management group Platform/);
	assert.equal(html.includes(SUB), false);
	assert.equal(html.includes(TENANT), false);
	assert.match(html, /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
});

test('a failed CLI lookup leaves the account list unchanged', async () => {
	const list = parseCloudAccountList({ provider: 'aws', status: 'ok', accounts: [{ profile: 'default' }], truncated: false })!;
	const same = await enrichAccountList(list, async () => undefined);
	assert.equal(same.home, undefined);
	assert.deepEqual(same.accounts, list.accounts);
});
