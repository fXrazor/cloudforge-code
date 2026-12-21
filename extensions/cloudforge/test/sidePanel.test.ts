/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	cloudAccountPickItems, parseCloudAccountList, buildStatusHtml, describeConnection, describeInputConflicts, describeSignInCheck, describeState, escapeHtml, parseCloudConnections, parseSignInCheck, parseStateSummary, parseStatusPageMessage, planCloudProviders, providersInUse, signInLabel, stateDrift,
} from '../src/sidePanel/model.ts';

const summary = {
	workspaceId: 'w', architectureId: 'a', sourceRevision: 'a'.repeat(64),
	backend: { type: 'azurerm', declared: true, file: 'backend.tf', settings: ['key', 'storage_account_name'] },
	initializedBackend: { type: 'local', matchesConfiguration: false },
	workspaces: ['staging'],
	localState: {
		present: true, readable: true, terraformVersion: '1.9.5', serial: 4, truncated: false,
		resources: [
			{ address: 'azurerm_resource_group.old', mode: 'managed', type: 'azurerm_resource_group', provider: 'hashicorp/azurerm', instances: 1 },
			{ address: 'azurerm_resource_group.hub', mode: 'managed', type: 'azurerm_resource_group', provider: 'hashicorp/azurerm', instances: 1 },
			{ address: 'module.net.azurerm_subnet.a', mode: 'managed', type: 'azurerm_subnet', provider: 'hashicorp/azurerm', instances: 1 },
		],
		outputs: [{ name: 'id', sensitive: true }],
	},
};

test('state summaries are parsed, described and compared with the configuration', () => {
	const state = parseStateSummary(summary);
	assert.ok(state);
	assert.equal(describeState(state), 'azurerm backend · 3 resources in state · serial 4 · run init: backend changed');
	assert.deepEqual(stateDrift(state, ['azurerm_resource_group.hub', 'azurerm_virtual_network.new']), {
		onlyInState: ['azurerm_resource_group.old'],
		notInState: ['azurerm_virtual_network.new'],
	});
	assert.equal(parseStateSummary({ ...summary, backend: null }), undefined);
	const missing = parseStateSummary({ ...summary, backend: { type: 'local', declared: false, settings: [] }, initializedBackend: null, localState: { present: false } });
	assert.equal(missing && describeState(missing), 'local state (no backend block)');
});

test('cloud connections show masked targets and which providers an architecture uses', () => {
	const rows = parseCloudConnections({
		connections: [
			{ provider: 'azure', signIn: 'Azure CLI', cliFound: true, linked: true, keyStored: false, binding: { cloud: 'AzureCloud', subscriptionId: '…eeee', label: 'Prod' } },
			{ provider: 'aws', signIn: 'AWS CLI', cliFound: false, linked: false, keyStored: false },
			{ provider: 'oracle', linked: true },
		],
	});
	assert.equal(rows?.length, 2);
	assert.equal(describeConnection(rows![0]), 'Prod · subscription …eeee');
	assert.equal(describeConnection(rows![1]), 'Not linked · AWS CLI not found — install it to link');
	// A present CLI that is not linked yet reads as ready to link.
	assert.equal(describeConnection({ provider: 'aws', signIn: 'AWS CLI', cliFound: true, linked: false, keyStored: false, aliases: [] }), 'Not linked · AWS CLI ready to link');
	assert.deepEqual(providersInUse(['aws_vpc', 'azurerm_subnet', null, 'random_id']), ['azure', 'aws']);
});

test('the status page escapes text and accepts only known messages', () => {
	const state = parseStateSummary(summary)!;
	const html = buildStatusHtml({
		projectName: '<script>alert(1)</script>', architectureName: 'Hub', sourceRevision: 'a'.repeat(64),
		resourceCount: 2, errorCount: 0, warningCount: 1, declaredAddresses: ['azurerm_resource_group.hub'], providersInUse: ['azure', 'aws'],
		state, connections: parseCloudConnections({ connections: [{ provider: 'aws', signIn: 'AWS CLI', cliFound: true, linked: false, keyStored: false }] }),
	}, 'nonce123', 'vscode-resource:');
	assert.doesNotMatch(html, /<script>alert/);
	assert.match(html, /&lt;script&gt;/);
	assert.match(html, /Used by this architecture but not linked/);
	assert.match(html, /azurerm_resource_group\.old/);
	assert.match(html, /script-src 'nonce-nonce123'/);
	assert.equal(escapeHtml(`"'&`), '&quot;&#39;&amp;');
	assert.deepEqual(parseStatusPageMessage({ type: 'linkConnection', provider: 'azure' }), { type: 'linkConnection', provider: 'azure' });
	assert.equal(parseStatusPageMessage({ type: 'linkConnection', provider: 'oracle' }), undefined);
	assert.equal(parseStatusPageMessage({ type: 'runShell' }), undefined);
});

test('project overview distinguishes active, previously read, and unread architecture diagnostics', () => {
	const html = buildStatusHtml({
		projectName: 'Platform', architectureName: 'Hub', resourceCount: 4, errorCount: 0, warningCount: 1, declaredAddresses: [], providersInUse: [],
		architectures: [
			{ architectureId: 'arch-hub', name: 'Hub', active: true, diagnostics: { errors: 0, warnings: 1 } },
			{ architectureId: 'arch-test', name: 'Test', active: false, diagnostics: { errors: 2, warnings: 3 } },
			{ architectureId: 'arch-prod', name: 'Prod & DR', active: false },
		],
	}, 'nonce', 'vscode-resource:');
	assert.match(html, /Project architectures/);
	assert.match(html, /Hub<\/strong> <span class="muted">Active<\/span>/);
	assert.match(html, /class="arch-dot is-warning"[^>]*><\/span><strong>Hub/);
	assert.match(html, /class="arch-dot is-error"[^>]*><\/span><strong>Test/);
	assert.match(html, /Test<\/strong><div class="muted">Last read · 2 errors · 3 warnings/);
	assert.match(html, /class="arch-dot is-pending"[^>]*><\/span><strong>Prod &amp; DR/);
	assert.match(html, /Prod &amp; DR<\/strong><div class="muted">Graph diagnostics available after opening/);
	assert.match(html, /data-architecture="arch-prod" aria-label="Open Prod &amp; DR"/);
	assert.deepEqual(parseStatusPageMessage({ type: 'openArchitecture', architectureId: 'arch-prod' }), { type: 'openArchitecture', architectureId: 'arch-prod' });
	assert.equal(parseStatusPageMessage({ type: 'openArchitecture', architectureId: '../arch-prod' }), undefined);
});

test('the status page offers an install-CLI link when a provider CLI is missing', () => {
	const connections = parseCloudConnections({ connections: [
		{ provider: 'azure', signIn: 'Azure CLI', cliFound: false, linked: false, keyStored: false },
		{ provider: 'aws', signIn: 'AWS CLI', cliFound: true, linked: false, keyStored: false },
	] })!;
	const html = buildStatusHtml({
		resourceCount: 0, errorCount: 0, warningCount: 0, declaredAddresses: [], providersInUse: ['azure', 'aws'],
		connections,
	}, 'nonce', 'vscode-resource:');
	// Only the provider whose CLI is missing gets an Install button.
	assert.match(html, /data-message="installCli" data-provider="azure"/);
	assert.match(html, /Install Azure CLI/);
	assert.doesNotMatch(html, /data-message="installCli" data-provider="aws"/);
	// The message is parsed strictly, like the other provider-scoped messages.
	assert.deepEqual(parseStatusPageMessage({ type: 'installCli', provider: 'google' }), { type: 'installCli', provider: 'google' });
	assert.equal(parseStatusPageMessage({ type: 'installCli', provider: 'oracle' }), undefined);
	assert.equal(parseStatusPageMessage({ type: 'installCli' }), undefined);
});

test('sign-in checks are parsed strictly and shown without secrets', () => {
	assert.equal(parseSignInCheck({ provider: 'azure', status: 'weird', detail: 'x' }), undefined);
	assert.equal(parseSignInCheck({ provider: 'oracle', status: 'ok', detail: 'x' }), undefined);
	const ok = parseSignInCheck({ provider: 'azure', status: 'ok', detail: 'Signed in.', signedInAs: 'd…@contoso.com', accountType: 'user', targetName: 'Prod', checkedAt: 1764000000, stderr: 'token=abc' });
	assert.deepEqual(ok, { provider: 'azure', status: 'ok', detail: 'Signed in.', signedInAs: 'd…@contoso.com', accountType: 'user', targetName: 'Prod', checkedAt: 1764000000 });
	assert.equal(describeSignInCheck(ok!), 'Signed in as d…@contoso.com · Prod');
	const expired = parseSignInCheck({ provider: 'aws', status: 'expired', detail: 'Run aws sso login for this profile.' })!;
	assert.equal(signInLabel(expired.status), 'Sign-in expired');
	assert.equal(signInLabel('timedOut'), 'Sign-in timed out');
	assert.deepEqual(parseStatusPageMessage({ type: 'checkSignIn', provider: 'aws' }), { type: 'checkSignIn', provider: 'aws' });
	assert.equal(parseStatusPageMessage({ type: 'checkSignIn', provider: 'az login' }), undefined);

	const connections = parseCloudConnections({ connections: [
		{ provider: 'azure', signIn: 'Azure CLI', cliFound: true, linked: true, keyStored: false, binding: { cloud: 'AzureCloud', tenantId: '…aaaa', subscriptionId: '…eeee' } },
		{ provider: 'aws', signIn: 'AWS CLI', cliFound: true, linked: true, keyStored: false, binding: { profile: 'dev' } },
	] });
	const html = buildStatusHtml({
		resourceCount: 0, errorCount: 0, warningCount: 0, declaredAddresses: [], providersInUse: ['azure'],
		connections, signInChecks: { azure: ok!, aws: { ...expired, detail: '<img src=x>' } },
	}, 'nonce', 'vscode-resource:');
	assert.match(html, /data-message="checkSignIn" data-provider="azure"/);
	assert.match(html, /Signed in as d…@contoso.com · Prod/);
	assert.match(html, /Sign-in expired/);
	assert.ok(!html.includes('<img src=x>'));
	assert.match(html, /&lt;img src=x&gt;/);

	const checkingHtml = buildStatusHtml({
		resourceCount: 0, errorCount: 0, warningCount: 0, declaredAddresses: [], providersInUse: ['azure'],
		connections, checking: ['azure'],
	}, 'nonce', 'vscode-resource:');
	assert.match(checkingHtml, /data-message="checkSignIn" data-provider="azure" disabled aria-busy="true">Checking…<\/button>/);
	assert.match(checkingHtml, /Checking CLI sign-in…/);
});

test('the link picker keeps only accounts that make a valid link, default and current first', () => {
	const azure = parseCloudAccountList({
		provider: 'azure', status: 'ok', truncated: false,
		accounts: [
			{ subscriptionId: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', tenantId: '11111111-2222-3333-4444-555555555555', name: 'Prod', cloud: 'AzureCloud', isDefault: true },
			{ subscriptionId: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee', tenantId: '11111111-2222-3333-4444-555555555555', name: 'Dev', cloud: 'AzureCloud', isDefault: false },
			{ subscriptionId: 'not-a-guid', tenantId: '11111111-2222-3333-4444-555555555555', name: 'Bad', cloud: 'AzureCloud' },
			{ subscriptionId: 'cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee', tenantId: '11111111-2222-3333-4444-555555555555', name: 'Gov', cloud: 'MarsCloud' },
		],
	})!;
	assert.equal(azure.accounts.length, 2);
	assert.equal(azure.accounts[0].provider === 'azure' && azure.accounts[0].subscriptionId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
	const rows = cloudAccountPickItems(azure, { subscriptionId: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee' });
	assert.deepEqual(rows.map(row => row.label), ['Dev', 'Prod']);
	assert.equal(rows[0].description, 'subscription …eeee · tenant …5555 · linked now');
	assert.match(rows[1].description, /CLI default/);

	const aws = parseCloudAccountList({ provider: 'aws', status: 'ok', accounts: [{ profile: 'prod' }, { profile: 'default' }, { profile: 'bad name' }] })!;
	assert.deepEqual(cloudAccountPickItems(aws).map(row => row.label), ['default', 'prod']);

	const google = parseCloudAccountList({ provider: 'google', status: 'ok', accounts: [{ projectId: 'my-proj-123', name: 'My project' }, { projectId: 'Bad_Id' }] })!;
	assert.deepEqual(cloudAccountPickItems(google).map(row => [row.label, row.description]), [['My project', 'my-proj-123']]);

	assert.equal(parseCloudAccountList({ provider: 'azure', status: 'notSignedIn', accounts: [] })?.accounts.length, 0);
	assert.equal(parseCloudAccountList({ provider: 'oracle', status: 'ok', accounts: [] }), undefined);
	assert.equal(parseCloudAccountList({ provider: 'azure', status: 'hacked', accounts: [] }), undefined);
});

test('plans use linked cloud accounts only for providers the graph uses', () => {
	const connections = parseCloudConnections({
		connections: [
			{ provider: 'azure', signIn: 'az', cliFound: true, linked: true, keyStored: false },
			{ provider: 'aws', signIn: 'aws', cliFound: true, linked: false, keyStored: false },
			{ provider: 'google', signIn: 'gcloud', cliFound: true, linked: true, keyStored: false },
		],
	}) ?? [];
	assert.deepStrictEqual(planCloudProviders(['azurerm_resource_group', 'aws_vpc', null, 'random_id'], connections), ['azure']);
	assert.deepStrictEqual(planCloudProviders(['google_compute_network', 'azapi_resource'], connections), ['azure', 'google']);
	assert.deepStrictEqual(planCloudProviders(['aws_vpc'], connections), []);
	assert.deepStrictEqual(planCloudProviders([], connections), []);
	// azuread_* counts as Azure for planning, matching providersInUse (the status view).
	assert.deepStrictEqual(planCloudProviders(['azuread_user', 'azuread_group'], connections), ['azure']);
	assert.deepStrictEqual(providersInUse(['azuread_user']), ['azure']);
	const aliasOnly = parseCloudConnections({
		connections: [
			{ provider: 'azure', signIn: 'az', cliFound: true, linked: false, keyStored: false, aliases: [{ alias: 'west', binding: { label: 'DR' }, variables: [{ argument: 'subscription_id', variable: 'west_subscription_id' }] }] },
			{ provider: 'aws', signIn: 'aws', cliFound: true, linked: false, keyStored: false },
			{ provider: 'google', signIn: 'gcloud', cliFound: true, linked: false, keyStored: false },
		],
	}) ?? [];
	assert.deepStrictEqual(planCloudProviders(['azurerm_resource_group'], aliasOnly), ['azure']);
	assert.deepStrictEqual(planCloudProviders(['random_id'], aliasOnly), []);
	assert.deepStrictEqual(describeInputConflicts({
		conflicts: ['west_subscription_id'],
		rows: [{ name: 'west_subscription_id', sources: ['Linked account', 'west.tfvars'] }, { name: 'region', sources: ['terraform.tfvars'] }],
	}), ['west_subscription_id (Linked account, west.tfvars)']);
});

test('each cloud provider has an activity-bar icon that opens its account', () => {
	const root = join(import.meta.dirname, '..');
	const contribution = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
		contributes: {
			viewsContainers: { activitybar: { id: string; icon: string }[] };
			views: Record<string, { id: string }[]>;
		};
	};
	const containers = contribution.contributes.viewsContainers.activitybar;
	for (const [id, icon] of [
		['cloudforge-account-azure', 'resources/cloud/azure-activitybar.svg'],
		['cloudforge-account-aws', 'resources/cloud/aws.svg'],
		['cloudforge-account-google', 'resources/cloud/google.svg'],
	] as const) {
		const container = containers.find(item => item.id === id);
		assert.equal(container?.icon, icon);
		assert.equal(existsSync(join(root, icon)), true);
		const viewId = id.replace('cloudforge-account-', 'cloudforge.account.');
		assert.equal(contribution.contributes.views[id]?.[0]?.id, viewId);
	}
});
