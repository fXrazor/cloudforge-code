/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	buildCloudOpsPanelHtml,
	buildInventoryDataBlock,
	formatCheckedAge,
	formatCloudStatusBar,
	parseAwsComputeQuotasPayload,
	parseAwsSecretsPayload,
	parseAwsVpcsPayload,
	parseAzureComputeQuotasPayload,
	parseAzureKeyVaultsPayload,
	parseAzureResourceGroupsPayload,
	parseCloudOpsMessage,
	parseGcpComputeQuotasPayload,
	parseGcpNetworksPayload,
	parseGcpSecretsPayload,
	pickDefaultCloudAccount,
} from '../src/cloudOpsPanel.ts';

test('parseAzureComputeQuotasPayload and parseAwsComputeQuotasPayload validate and cap safely', () => {
	const az = parseAzureComputeQuotasPayload({
		status: 'ok',
		location: 'UKSouth',
		refreshedAt: '2026-12-08T10:15:00Z',
		truncated: false,
		quotas: [{ name: 'cores', localizedName: 'Total Regional vCPUs', currentValue: 8, limit: 10 }, { bad: true }],
	}, 'uksouth');
	assert.ok(az);
	assert.equal(az.quotas.length, 1);
	assert.equal(az.quotas[0].currentValue, 8);

	const aws = parseAwsComputeQuotasPayload({
		status: 'ok',
		region: 'US-East-1',
		refreshedAt: '2026-12-08T10:15:00Z',
		truncated: false,
		quotas: [{ name: 'Running On-Demand Standard instances', code: 'L-1216C47A', value: 64, unit: 'None', adjustable: true }],
	}, 'us-east-1');
	assert.ok(aws);
	assert.equal(aws.quotas[0].value, 64);
});

test('parseCloudOpsMessage validates locations/regions strictly and formatCloudStatusBar summarizes sign-in', () => {
	assert.deepEqual(parseCloudOpsMessage({ type: 'checkAzureQuotas', location: 'UKSouth' }), { type: 'checkAzureQuotas', location: 'uksouth' });
	assert.equal(parseCloudOpsMessage({ type: 'checkAzureQuotas', location: 'uksouth;calc' }), undefined);
	assert.deepEqual(parseCloudOpsMessage({ type: 'checkAwsQuotas', region: 'US-East-1' }), { type: 'checkAwsQuotas', region: 'us-east-1' });
	assert.equal(parseCloudOpsMessage({ type: 'checkAwsQuotas', region: 'useast1' }), undefined);
	assert.deepEqual(parseCloudOpsMessage({ type: 'openTerminal', provider: 'azure' }), { type: 'openTerminal', provider: 'azure' });
	assert.equal(parseCloudOpsMessage({ type: 'openTerminal', provider: 'oracle' }), undefined);

	const status = formatCloudStatusBar({
		projectOpen: true,
		connections: [{ provider: 'azure', signIn: 'az', cliFound: true, linked: true, keyStored: false, aliases: [] }],
		signInChecks: {
			azure: { provider: 'azure', status: 'ok', detail: 'Signed in', targetName: 'Prod Sub' },
			aws: { provider: 'aws', status: 'notSignedIn', detail: 'Sign in required' },
		},
	});
	assert.equal(status.text, '$(shield) PROD · Azure ✓ · AWS !');
	assert.equal(status.isProduction, true);
	assert.match(status.tooltip, /Prod Sub/);
	assert.match(status.tooltip, /Production cloud account linked/);

	const html = buildCloudOpsPanelHtml({
		projectOpen: true,
		projectName: 'Demo',
		terminalEnabled: true,
		connections: [{ provider: 'azure', signIn: 'az', cliFound: true, linked: true, keyStored: false, aliases: [] }],
		signInChecks: { azure: { provider: 'azure', status: 'ok', detail: 'ok', targetName: 'Prod Sub' } },
		checking: [],
		defaultAzureLocation: 'uksouth',
		defaultAwsRegion: 'us-east-1',
	}, 'nonce123');
	assert.match(html, /CloudForge Cloud Operations/);
	assert.match(html, /Signed in/);
	assert.match(html, /never exported to terminals/);

	// V7 inventory & GCP quota parsers and message validators
	assert.deepEqual(parseCloudOpsMessage({ type: 'checkGcpQuotas', location: 'US-Central1' }), { type: 'checkGcpQuotas', location: 'us-central1' });
	assert.deepEqual(parseCloudOpsMessage({ type: 'listAzureResourceGroups' }), { type: 'listAzureResourceGroups' });
	assert.deepEqual(parseCloudOpsMessage({ type: 'listAwsVpcs', region: 'US-East-1' }), { type: 'listAwsVpcs', region: 'us-east-1' });
	assert.deepEqual(parseCloudOpsMessage({ type: 'listGcpNetworks' }), { type: 'listGcpNetworks' });
	assert.equal(parseCloudOpsMessage({ type: 'listAwsVpcs', region: 'us-east-1;calc' }), undefined);

	const gq = parseGcpComputeQuotasPayload({ status: 'ok', location: 'us-central1', refreshedAt: '2026-12-08T10:20:00Z', truncated: false, quotas: [{ metric: 'CPUS', usage: 4, limit: 24 }] }, 'us-central1');
	assert.equal(gq?.quotas[0].metric, 'CPUS');
	const rgs = parseAzureResourceGroupsPayload({ status: 'ok', refreshedAt: '2026-12-08T10:20:00Z', truncated: false, groups: [{ name: 'rg-prod', location: 'uksouth', state: 'Succeeded' }] });
	assert.equal(rgs?.groups[0].name, 'rg-prod');
	const vpcs = parseAwsVpcsPayload({ status: 'ok', region: 'us-east-1', refreshedAt: '2026-12-08T10:20:00Z', truncated: false, vpcs: [{ vpcId: 'vpc-123', cidrBlock: '10.0.0.0/16', isDefault: false, name: 'prod' }] }, 'us-east-1');
	assert.equal(vpcs?.vpcs[0].vpcId, 'vpc-123');
	const nets = parseGcpNetworksPayload({ status: 'ok', refreshedAt: '2026-12-08T10:20:00Z', truncated: false, networks: [{ name: 'default', autoCreateSubnetworks: true, routingMode: 'REGIONAL' }] });
	assert.equal(nets?.networks[0].name, 'default');

	// V8 copyText & copyDataBlock validation and Terraform data source formatting
	assert.deepEqual(parseCloudOpsMessage({ type: 'copyText', text: 'rg-prod', label: 'Resource group name' }), { type: 'copyText', text: 'rg-prod', label: 'Resource group name' });
	assert.deepEqual(parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'awsVpc', id: 'vpc-06cb33361dbe8e585' }), { type: 'copyDataBlock', kind: 'awsVpc', id: 'vpc-06cb33361dbe8e585' });
	assert.equal(parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'awsVpc', id: 'vpc-123"; whoami' }), undefined);
	assert.match(buildInventoryDataBlock('azureRg', 'rg-prod'), /data "azurerm_resource_group" "rg_prod"/);
	assert.match(buildInventoryDataBlock('awsVpc', 'vpc-06cb33361dbe8e585'), /data "aws_vpc" "vpc_06cb33361dbe8e585"/);
	assert.match(buildInventoryDataBlock('gcpNetwork', 'default'), /data "google_compute_network" "default"/);

	// Freshness and "Used here" chip
	assert.equal(formatCheckedAge(1000, 1020), 'just now');
	assert.equal(formatCheckedAge(1000, 1300), '5m ago');
	assert.equal(formatCheckedAge(1000, 8200), '2h ago');
	const usedHtml = buildCloudOpsPanelHtml({
		projectOpen: true,
		terminalEnabled: true,
		usedProviders: ['azure'],
		signInChecks: { azure: { provider: 'azure', status: 'ok', detail: 'ok', checkedAt: 1000 } },
		checking: [],
		defaultAzureLocation: 'uksouth',
		defaultAwsRegion: 'us-east-1',
		nowSec: 1240,
	}, 'nonce456');
	assert.match(usedHtml, /Used here/);
	assert.match(usedHtml, /Checked 4m ago/);
	assert.match(usedHtml, /CLI Sign-In/);

	// Phase 4A: status bar Not linked / CLI ready, linkDefault parsing, pickDefaultCloudAccount & 1-click Link button
	assert.equal(formatCloudStatusBar({ projectOpen: true, connections: [], signInChecks: {} }).text, '$(cloud) Cloud: Not linked');
	assert.equal(formatCloudStatusBar({
		projectOpen: true,
		connections: [{ provider: 'azure', signIn: 'az', cliFound: true, linked: false, keyStored: false, aliases: [] }],
		signInChecks: { azure: { provider: 'azure', status: 'ok', detail: 'Signed in (unlinked)' } },
	}).text, '$(cloud) Cloud: CLI ready');
	assert.deepEqual(parseCloudOpsMessage({ type: 'linkDefault', provider: 'azure' }), { type: 'linkDefault', provider: 'azure' });
	assert.equal(parseCloudOpsMessage({ type: 'linkDefault', provider: 'oracle' }), undefined);

	const pickedAz = pickDefaultCloudAccount([
		{ provider: 'azure', subscriptionId: 'sub-1', name: 'Dev', isDefault: false },
		{ provider: 'azure', subscriptionId: 'sub-2', name: 'Main Sub', isDefault: true },
	]);
	assert.equal(pickedAz?.label, 'Main Sub');
	const pickedAws = pickDefaultCloudAccount([
		{ provider: 'aws', profile: 'staging' },
		{ provider: 'aws', profile: 'default' },
	]);
	assert.equal(pickedAws?.label, 'default');
	const pickedGcp = pickDefaultCloudAccount([
		{ provider: 'google', projectId: 'proj-1', name: 'My GCP' },
	]);
	assert.equal(pickedGcp?.label, 'My GCP');

	const linkHtml = buildCloudOpsPanelHtml({
		projectOpen: true,
		terminalEnabled: true,
		connections: [{ provider: 'azure', signIn: 'az', cliFound: true, linked: false, keyStored: false, aliases: [] }],
		signInChecks: {},
		defaultAccounts: { azure: { label: 'Main Sub' } },
		checking: [],
		defaultAzureLocation: 'uksouth',
		defaultAwsRegion: 'us-east-1',
	}, 'nonce789');
	assert.match(linkHtml, /data-action="linkDefault"/);
	assert.match(linkHtml, /Link Main Sub/);
});

test('external cloud secrets metadata parsers, message validation, data blocks, and HTML tables', () => {
	assert.deepEqual(parseCloudOpsMessage({ type: 'loadAzureKeyVaults' }), { type: 'loadAzureKeyVaults' });
	assert.deepEqual(parseCloudOpsMessage({ type: 'loadAwsSecrets', region: 'EU-West-2' }), { type: 'loadAwsSecrets', region: 'eu-west-2' });
	assert.equal(parseCloudOpsMessage({ type: 'loadAwsSecrets', region: 'eu-west-2;calc' }), undefined);
	assert.deepEqual(parseCloudOpsMessage({ type: 'loadGcpSecrets' }), { type: 'loadGcpSecrets' });

	assert.deepEqual(
		parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'azureKeyVault', id: 'kv-prod-01', secondary: 'rg-prod' }),
		{ type: 'copyDataBlock', kind: 'azureKeyVault', id: 'kv-prod-01', secondary: 'rg-prod' },
	);
	assert.equal(parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'azureKeyVault', id: 'kv-prod-01' }), undefined);
	assert.deepEqual(
		parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'awsSecret', id: 'prod/db/password' }),
		{ type: 'copyDataBlock', kind: 'awsSecret', id: 'prod/db/password' },
	);
	assert.equal(parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'awsSecret', id: 'prod"; whoami' }), undefined);
	assert.deepEqual(
		parseCloudOpsMessage({ type: 'copyDataBlock', kind: 'gcpSecret', id: 'api-token' }),
		{ type: 'copyDataBlock', kind: 'gcpSecret', id: 'api-token' },
	);

	assert.equal(
		buildInventoryDataBlock('azureKeyVault', 'kv-prod-01', 'rg-prod'),
		'data "azurerm_key_vault" "kv_prod_01" {\n  name                = "kv-prod-01"\n  resource_group_name = "rg-prod"\n}\n',
	);
	assert.equal(
		buildInventoryDataBlock('awsSecret', 'prod/db/password'),
		'data "aws_secretsmanager_secret_version" "prod_db_password" {\n  secret_id = "prod/db/password"\n}\n',
	);
	assert.equal(
		buildInventoryDataBlock('gcpSecret', 'api-token'),
		'data "google_secret_manager_secret_version" "api_token" {\n  secret = "api-token"\n}\n',
	);

	const kv = parseAzureKeyVaultsPayload({
		status: 'ok',
		truncated: false,
		items: [
			{ name: 'kv-prod-01', resourceGroup: 'rg-prod', location: 'uksouth', vaultUri: 'https://kv-prod-01.vault.azure.net/' },
			{ name: 'bad-missing-rg' },
		],
	});
	assert.ok(kv);
	assert.equal(kv.items.length, 1);
	assert.equal(kv.items[0].vaultUri, 'https://kv-prod-01.vault.azure.net/');

	const aws = parseAwsSecretsPayload({
		status: 'ok',
		region: 'US-East-1',
		truncated: false,
		items: [
			{ name: 'prod/db/password', arn: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:prod/db/password-AbCdEf', description: 'Primary DB' },
		],
	}, 'us-east-1');
	assert.ok(aws);
	assert.equal(aws.region, 'us-east-1');
	assert.equal(aws.items[0].name, 'prod/db/password');

	const gcp = parseGcpSecretsPayload({
		status: 'ok',
		truncated: false,
		items: [
			{ name: 'api-token', fullName: 'projects/123456/secrets/api-token', createTime: '2026-12-01T12:00:00Z' },
		],
	});
	assert.ok(gcp);
	assert.equal(gcp.items[0].fullName, 'projects/123456/secrets/api-token');

	const html = buildCloudOpsPanelHtml({
		projectOpen: true,
		terminalEnabled: true,
		signInChecks: {},
		checking: [],
		defaultAzureLocation: 'uksouth',
		defaultAwsRegion: 'us-east-1',
		azureKeyVaults: { loading: false, data: kv },
		awsSecrets: { loading: false, data: aws },
		gcpSecrets: { loading: false, data: gcp },
	}, 'nonce-secrets');
	assert.match(html, /data-action="loadAzureKeyVaults"/);
	assert.match(html, /data-action="loadAwsSecrets"/);
	assert.match(html, /data-action="loadGcpSecrets"/);
	assert.match(html, /https:\/\/kv-prod-01\.vault\.azure\.net\//);
	assert.match(html, /data-kind="azureKeyVault" data-id="kv-prod-01" data-secondary="rg-prod"/);
	assert.match(html, /arn:aws:secretsmanager:us-east-1:123456789012:secret:prod\/db\/password-AbCdEf/);
	assert.match(html, /data-kind="awsSecret" data-id="prod\/db\/password"/);
	assert.match(html, /projects\/123456\/secrets\/api-token/);
	assert.match(html, /data-kind="gcpSecret" data-id="api-token"/);
});
