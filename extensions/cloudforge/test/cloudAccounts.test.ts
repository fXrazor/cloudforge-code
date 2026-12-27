/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	accountMatchesBinding, aliasProviderBlock, aliasVariables, bindingForAccount, buildCloudAccountsHtml, canOpenFinding, CREDENTIAL_IGNORE_RULES, declaredAliases, describeCredentialCheck, describeCredentialFinding, parseCloudAccountList, parseCloudAccountsMessage, parseCloudConnections, parseCredentialCheck, parseProjectSecrets, parseSignInCheck, planCloudProviders,
	type CloudAccountsPageInput,
} from '../src/sidePanel/model.ts';

const SUB = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const TENANT = '11111111-2222-3333-4444-555555555555';

test('provider aliases come from the project\'s provider blocks, by cloud', () => {
	assert.deepEqual(declaredAliases(['azurerm', 'azurerm.west', 'aws.dr', 'google-beta.beta', 'random.x', 'azurerm.west', 'azurerm.bad.name', 'aws.1x']), {
		azure: ['west'], aws: ['dr'], google: ['beta'],
	});
});

test('an alias reads its account from variables the service fills, with the same names', () => {
	// The service sets TF_VAR_<alias>_subscription_id and friends; these names must match it.
	assert.deepEqual(aliasVariables('azure', 'west').map(item => item.variable), ['west_subscription_id', 'west_tenant_id']);
	assert.deepEqual(aliasVariables('aws', 'eu-west').map(item => item.variable), ['eu_west_aws_profile', 'eu_west_aws_region']);
	assert.deepEqual(aliasVariables('google', 'beta').map(item => item.variable), ['beta_google_project', 'beta_google_region']);
	const block = aliasProviderBlock('azure', 'west');
	assert.match(block, /provider "azurerm" \{\n {2}alias {11}= "west"\n {2}features \{\}\n {2}subscription_id = var\.west_subscription_id\n {2}tenant_id {7}= var\.west_tenant_id\n\}/);
	// The subscription has no default, so a plan never falls back to another subscription silently.
	assert.match(block, /variable "west_subscription_id" \{\n {2}type {8}= string\n {2}description/);
	assert.match(block, /variable "west_tenant_id" \{\n {2}type {8}= string\n {2}default {5}= null/);
	assert.doesNotMatch(aliasProviderBlock('aws', 'dr'), /features/);
});

test('a listed account becomes the binding the service stores; links match by masked id', () => {
	const list = parseCloudAccountList({ provider: 'azure', status: 'ok', accounts: [{ subscriptionId: SUB, tenantId: TENANT, name: 'Production', cloud: 'AzureCloud', isDefault: true }], truncated: false })!;
	const account = list.accounts[0];
	assert.deepEqual(bindingForAccount(account), { cloud: 'AzureCloud', tenantId: TENANT, subscriptionId: SUB, label: 'Production' });
	assert.ok(accountMatchesBinding(account, { subscriptionId: '…eeee' }));
	assert.ok(!accountMatchesBinding(account, { subscriptionId: '…ffff' }));
	assert.deepEqual(bindingForAccount({ provider: 'aws', profile: 'dr-admin' }, { region: 'eu-west-2' }), { profile: 'dr-admin', region: 'eu-west-2' });
});

test('the page accepts only known messages, with valid aliases and fixed sign-in commands', () => {
	assert.deepEqual(parseCloudAccountsMessage({ type: 'link', provider: 'azure', index: '3', alias: 'west' }), { type: 'link', provider: 'azure', index: 3, alias: 'west' });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'checkSignIn', provider: 'aws' }), { type: 'checkSignIn', provider: 'aws', alias: '' });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'signIn', provider: 'google', command: 'gcloudAdc' }), { type: 'signIn', provider: 'google', command: 'gcloudAdc' });
	assert.equal(parseCloudAccountsMessage({ type: 'signIn', provider: 'azure', command: 'rm -rf /' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'signIn', provider: 'azure', command: 'toString' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'link', provider: 'azure', index: 500 }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'link', provider: 'azure', index: 1, alias: 'west"; x' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'copyBlock', provider: 'azure', alias: '' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'storeKey', provider: 'google' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'link', provider: 'oracle', index: 0 }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'runCommand', provider: 'azure' }), undefined);
});

test('the page shows the default and alias links masked, and explains what linking is for', () => {
	const connections = parseCloudConnections({
		connections: [
			{
				provider: 'azure', signIn: 'Azure CLI', cliFound: true, linked: true, keyStored: false, binding: { cloud: 'AzureCloud', subscriptionId: '…eeee', tenantId: '…5555', label: 'Prod' },
				aliases: [
					{ alias: 'west', binding: { subscriptionId: '…ffff', label: 'DR' }, variables: [{ argument: 'subscription_id', variable: 'west_subscription_id' }] },
					{ alias: 'bad alias', binding: {} },
				],
			},
			{ provider: 'aws', signIn: 'AWS CLI', cliFound: false, linked: false, keyStored: false },
			{ provider: 'google', signIn: 'Google Cloud CLI', cliFound: true, linked: false, keyStored: false },
		],
	})!;
	assert.equal(connections[0].aliases.length, 1);
	const accounts = parseCloudAccountList({ provider: 'azure', status: 'ok', accounts: [{ subscriptionId: SUB, tenantId: TENANT, name: '<b>Prod</b>', cloud: 'AzureCloud', isDefault: true }], truncated: false })!;
	const input: CloudAccountsPageInput = {
		provider: 'azure', projectName: '<script>x</script>', projectOpen: true, connections, usedProviders: ['azure', 'aws'],
		declaredAliases: { azure: ['hub'], aws: [], google: [] }, pendingAliases: { azure: [], aws: [], google: [] },
		accounts, target: 'west', checks: { 'azure:west': parseSignInCheck({ provider: 'azure', alias: 'west', status: 'ok', detail: '', signedInAs: 'd…@contoso.com' })! }, checking: [],
		logos: { azure: 'https://x/azure.svg', aws: 'https://x/aws.svg', awsDark: 'https://x/aws-dark.svg', google: 'https://x/google.svg' },
	};
	const google = buildCloudAccountsHtml({ ...input, provider: 'google', accounts: undefined, target: '', connections: connections.map(row => row.provider === 'google' ? { ...row, linked: true, keyStored: true } : row) }, 'n', 'c');
	assert.match(google, /DPAPI/);
	assert.match(google, /data-message="deleteKey"/);
	assert.doesNotMatch(google, /data-message="storeKey"/);
	assert.deepEqual(parseCloudAccountsMessage({ type: 'deleteKey', provider: 'google' }), { type: 'deleteKey', provider: 'google' });
	const html = buildCloudAccountsHtml(input, 'n0nce', 'vscode-resource:');
	assert.ok(!html.includes('<script>x</script>'));
	assert.ok(!html.includes('<b>Prod</b>'));
	assert.ok(!html.includes(SUB) && !html.includes(TENANT), 'full IDs never reach the page');
	assert.match(html, /img-src vscode-resource:;/);
	// Default, the declared alias and the linked alias are all listed.
	assert.match(html, /<code>azurerm<\/code> <span class="tag">Default<\/span>/);
	assert.match(html, /<code>azurerm\.hub<\/code>/);
	assert.match(html, /<code>azurerm\.west<\/code>/);
	// A linked alias whose block is not in the files says so; the declared one does not.
	assert.match(html, /alias = "west"<\/code> in this project yet/);
	assert.match(html, /Signed in as d…@contoso\.com|signed in as d…@contoso\.com/i);
	assert.match(html, /Linked to azurerm<\/span>/);
	assert.match(html, /Link to <code>azurerm\.west<\/code>/);
	assert.match(html, /You do not need a link to design, save or validate Terraform/);
	assert.match(html, /AWS[\s\S]*Used here, not linked/);
	assert.match(html, /How CloudForge keeps your credentials safe/);
	// Without a project, the page explains and offers sign-in only.
	const closed = buildCloudAccountsHtml({ ...input, projectOpen: false, connections: undefined, accounts: undefined }, 'n', 'c');
	assert.match(closed, /Open a CloudForge project to link Azure accounts/);
	assert.doesNotMatch(closed, /Accounts your sign-in can use/);
});

test('the credential check is parsed strictly and shown as where to look, never a value', () => {
	const raw = {
		workspaceId: 'w', architectureId: 'a', sourceRevision: 'a'.repeat(64), checkedFiles: 4, inGit: true, truncated: false,
		counts: { high: 2, warning: 2, notice: 0 },
		findings: [
			{ code: 'PROVIDER_CREDENTIAL', severity: 'high', file: 'providers.tf', line: 3, subject: 'azurerm.client_secret' },
			{ code: 'TFVARS_SECRET', severity: 'high', file: 'prod.tfvars', line: 1 },
			{ code: 'LOCAL_STATE', severity: 'warning', file: 'terraform.tfstate', subject: 'terraform.tfstate' },
			{ code: 'GIT_NOT_IGNORED', severity: 'warning', file: '.gitignore', subject: '<b>x</b>' },
		],
	};
	const check = parseCredentialCheck(raw)!;
	assert.equal(check.findings.length, 4);
	assert.equal(describeCredentialCheck(check), '2 to fix · 2 to review');
	assert.ok(canOpenFinding(check.findings[0]) && canOpenFinding(check.findings[1]));
	assert.ok(!canOpenFinding(check.findings[2]) && !canOpenFinding(check.findings[3]));
	assert.match(describeCredentialFinding(check.findings[0]).advice, /CLI sign-in/);
	// Unknown codes, paths and values in place of a finding are refused whole.
	assert.equal(parseCredentialCheck({ ...raw, findings: [{ code: 'SECRET_VALUE', severity: 'high', file: 'main.tf' }] }), undefined);
	assert.equal(parseCredentialCheck({ ...raw, findings: [{ code: 'KEY_FILE', severity: 'high', file: '..' }] }), undefined);
	assert.equal(parseCredentialCheck({ ...raw, findings: [{ code: 'KEY_FILE', severity: 'high', file: 'C:\\keys\\a.pem' }] }), undefined);
	assert.equal(parseCredentialCheck({ ...raw, findings: [{ code: 'KEY_FILE', severity: 'urgent', file: 'a.pem' }] }), undefined);
	assert.equal(parseCredentialCheck({ ...raw, counts: { high: -1, warning: 0, notice: 0 } }), undefined);
	assert.equal(describeCredentialCheck({ ...check, findings: [], counts: { high: 0, warning: 0, notice: 0 } }), 'No problems found');
	assert.match(CREDENTIAL_IGNORE_RULES, /^\*\.tfstate$/m);
	assert.match(CREDENTIAL_IGNORE_RULES, /^\*\.tfvars$/m);

	assert.deepEqual(parseCloudAccountsMessage({ type: 'openFinding', index: '2' }), { type: 'openFinding', index: 2 });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'checkCredentials' }), { type: 'checkCredentials' });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'copyIgnoreRules' }), { type: 'copyIgnoreRules' });
	assert.equal(parseCloudAccountsMessage({ type: 'openFinding', index: 200 }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'openFinding', index: -1 }), undefined);

	const base: CloudAccountsPageInput = {
		provider: 'azure', projectOpen: true, connections: [], usedProviders: [], target: '', checks: {}, checking: [],
		logos: { azure: 'a', aws: 'b', awsDark: 'c', google: 'd' }, architectureName: 'Hub',
	};
	const html = buildCloudAccountsHtml({ ...base, credentials: check }, 'n', 'c');
	assert.match(html, /Credential check · Hub/);
	assert.match(html, /<code>providers\.tf:3<\/code>/);
	assert.match(html, /data-message="openFinding" data-index="0"/);
	assert.doesNotMatch(html, /data-message="openFinding" data-index="2"/);
	assert.match(html, /Copy \.gitignore rules/);
	assert.ok(!html.includes('<b>x</b>'));
	assert.match(html, /href="#credentials"/);
	assert.match(buildCloudAccountsHtml({ ...base, credentials: 'checking' }, 'n', 'c'), /Checking the project files/);
	const clean = buildCloudAccountsHtml({ ...base, credentials: { ...check, findings: [], counts: { high: 0, warning: 0, notice: 0 } } }, 'n', 'c');
	assert.match(clean, /No secrets, key files or unprotected state found in 4 files, and Git ignores state/);
	assert.doesNotMatch(buildCloudAccountsHtml(base, 'n', 'c'), /id="credentials"/);
});

test('credential findings become Problems-panel entries grouped by file, without values', async () => {
	const { credentialProblems } = await import('../src/sidePanel/model.ts');
	const problems = credentialProblems({
		findings: [
			{ code: 'PROVIDER_CREDENTIAL', severity: 'high', file: 'main.tf', line: 4, subject: 'client_secret' },
			{ code: 'LOCAL_STATE', severity: 'warning', file: 'terraform.tfstate' },
			{ code: 'VARIABLE_NOT_SENSITIVE', severity: 'notice', file: 'main.tf', line: 9, subject: 'db_password' },
		],
		counts: { high: 1, warning: 1, notice: 1 },
		checkedFiles: 3,
		inGit: false,
		truncated: false,
	});
	assert.deepEqual([...problems.keys()], ['main.tf', 'terraform.tfstate']);
	const main = problems.get('main.tf')!;
	assert.equal(main[0].line, 3);
	assert.equal(main[0].severity, 'warning');
	assert.match(main[0].message, /provider block \(client_secret\)\. Delete it/);
	assert.equal(main[1].severity, 'information');
	assert.equal(problems.get('terraform.tfstate')![0].line, 0);
});

test('credential problems are sorted by line within a file', async () => {
	const { credentialProblems } = await import('../src/sidePanel/model.ts');
	const problems = credentialProblems({
		findings: [
			{ code: 'VARIABLE_NOT_SENSITIVE', severity: 'notice', file: 'main.tf', line: 20, subject: 'b' },
			{ code: 'PROVIDER_CREDENTIAL', severity: 'high', file: 'main.tf', line: 3, subject: 'a' },
			{ code: 'SECRET_SHAPE', severity: 'high', file: 'main.tf', line: 11, subject: 'token' },
		],
		counts: { high: 2, warning: 0, notice: 1 },
		checkedFiles: 1,
		inGit: false,
		truncated: false,
	});
	assert.deepEqual(problems.get('main.tf')!.map(p => p.line), [2, 10, 19]);
});

test('project secrets metadata is parsed strictly, rendered without values, and accepts only valid actions', () => {
	const secrets = parseProjectSecrets({
		secrets: [
			{ secretId: 'sec-01', varName: 'db_password', label: 'Primary DB <b>pwd</b>', secretType: 'password', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-10T14:00:00Z', available: true, value: 'MUST_NEVER_APPEAR' },
			{ secretId: 'sec-02', varName: 'api_key', label: 'Partner API', secretType: 'apiKey', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-03T10:00:00Z', available: false },
			{ secretId: 'sec-bad-prefix', varName: 'TF_VAR_oops', label: 'Bad', secretType: 'password', createdAt: '', updatedAt: '', available: true },
			{ secretId: 'sec-bad-type', varName: 'good_name', label: 'Bad', secretType: 'plaintext', createdAt: '', updatedAt: '', available: true },
		],
	});
	assert.ok(secrets);
	assert.equal(secrets.length, 2);
	assert.equal('value' in secrets[0], false);
	assert.equal(secrets[0].available, true);
	assert.equal(secrets[1].available, false);

	assert.deepEqual(parseCloudAccountsMessage({ type: 'addProjectSecret' }), { type: 'addProjectSecret' });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'replaceProjectSecret', secretId: 'sec-01' }), { type: 'replaceProjectSecret', secretId: 'sec-01' });
	assert.deepEqual(parseCloudAccountsMessage({ type: 'deleteProjectSecret', secretId: 'sec-02' }), { type: 'deleteProjectSecret', secretId: 'sec-02' });
	assert.equal(parseCloudAccountsMessage({ type: 'deleteProjectSecret', secretId: 'bad\nid' }), undefined);
	assert.equal(parseCloudAccountsMessage({ type: 'replaceProjectSecret', secretId: '' }), undefined);

	const base: CloudAccountsPageInput = {
		provider: 'azure', projectOpen: true, connections: [], usedProviders: [], target: '', checks: {}, checking: [],
		logos: { azure: 'a', aws: 'b', awsDark: 'c', google: 'd' }, projectSecrets: secrets,
	};
	const html = buildCloudAccountsHtml(base, 'n', 'c');
	assert.match(html, /Project Secrets \(Encrypted Local Store\)/);
	assert.match(html, /Encrypted in your Windows profile \(DPAPI\)/);
	assert.match(html, /<code>var\.db_password<\/code>/);
	assert.match(html, /Primary DB &lt;b&gt;pwd&lt;\/b&gt;/);
	assert.match(html, />Ready<\/span>/);
	assert.match(html, />Missing<\/span>/);
	assert.match(html, /data-message="addProjectSecret"/);
	assert.match(html, /data-message="replaceProjectSecret" data-secret-id="sec-01"/);
	assert.match(html, /data-message="deleteProjectSecret" data-secret-id="sec-02"/);
	assert.ok(!html.includes('MUST_NEVER_APPEAR'));
	assert.match(html, /data-message="copyProjectSecret" data-secret-id="sec-01"/);

	const publicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEdRmj7LnglOhpaMZ5hMGpV+o7bBYaeY9j9l8/41ywU6 web_vm';
	const sshKey = { secretId: 'sec-03', varName: 'web_vm', label: 'web_vm', secretType: 'sshKey', createdAt: '', updatedAt: '', available: true, publicKey, privateKey: 'MUST_NEVER_APPEAR' };
	const keys = parseProjectSecrets({ secrets: [sshKey, { ...sshKey, publicKey: '-----BEGIN OPENSSH PRIVATE KEY-----' }, { ...sshKey, publicKey: undefined }] })!;
	assert.equal(keys.length, 1);
	assert.equal(keys[0].publicKey, publicKey);
	assert.equal('privateKey' in keys[0], false);
	const keyHtml = buildCloudAccountsHtml({ ...base, projectSecrets: keys }, 'n', 'c');
	assert.match(keyHtml, /data-message="copyPublicKey" data-secret-id="sec-03"/);
	assert.match(keyHtml, /data-message="saveSshKey" data-secret-id="sec-03"/);
	assert.doesNotMatch(keyHtml, /var\.web_vm|replaceProjectSecret|copyProjectSecret/);
	for (const type of ['generateSshKey', 'addSecretScripts']) { assert.deepEqual(parseCloudAccountsMessage({ type }), { type }); assert.match(html, new RegExp('data-message="' + type + '"')); }

	const closed = buildCloudAccountsHtml({ ...base, projectOpen: false }, 'n', 'c');
	assert.doesNotMatch(closed, /id="project-secrets"/);
});

test('azurerm.west alias-only root plans with its linked alias without requiring a default link', () => {
	const connections = parseCloudConnections({
		connections: [
			{
				provider: 'azure', signIn: 'Azure CLI', cliFound: true, linked: false, keyStored: false,
				aliases: [
					{ alias: 'west', binding: { subscriptionId: '…eeee', tenantId: '…5555', label: 'West DR' }, variables: [{ argument: 'subscription_id', variable: 'west_subscription_id' }] },
					{ alias: 'unused', binding: { subscriptionId: '…9999', label: 'Expired Unused' }, variables: [{ argument: 'subscription_id', variable: 'unused_subscription_id' }] },
				],
			},
			{ provider: 'aws', signIn: 'AWS CLI', cliFound: true, linked: false, keyStored: false, aliases: [] },
			{ provider: 'google', signIn: 'Google Cloud CLI', cliFound: true, linked: false, keyStored: false, aliases: [] },
		],
	})!;
	assert.deepEqual(
		planCloudProviders(['azurerm_resource_group'], connections, [{ provider: 'azure', alias: 'west' }]),
		['azure'],
	);
	assert.deepEqual(
		planCloudProviders(['azurerm_resource_group'], connections, [{ provider: 'azure' }]),
		[],
		'default azure destination is NOT satisfied by an alias-only link',
	);
	assert.deepEqual(
		planCloudProviders(['azurerm_resource_group'], connections),
		['azure'],
		'fallback without target destinations still recognises linked aliases',
	);
	assert.deepEqual(
		declaredAliases(['azurerm.west', 'azapi.west', 'azuread.corp', 'awscc.dr']),
		{ azure: ['west', 'corp'], aws: ['dr'], google: [] },
	);
});
