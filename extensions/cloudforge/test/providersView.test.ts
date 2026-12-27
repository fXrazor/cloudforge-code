/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { BROWSE_GROUPS, OPENTOFU_REGISTRY_HOST, PROVIDER_ARTIFACT_TAXONOMY, TERRAFORM_REGISTRY_HOST, browseGroupsForRegistry, buildProvidersModel, classifyVersionConstraintFit, compareVersionsDesc, isProviderAddress, newestMatchingVersion, parseProviderLibraryMessage, parseProviderVersions, projectNextAction, projectStatusLabel, providerDocLinks, providerDocsUrl, providerGuidance, providerLogo, registryDisplayName, registryHostOf, registryPageUrl, shortProviderName, versionMatchesConstraint } from '../src/providers/model.ts';
import type { CanvasDependencyReport } from '../src/canvas/protocol.ts';

const AZ = 'registry.terraform.io/hashicorp/azurerm';
const AWS = 'registry.terraform.io/hashicorp/aws';
const RANDOM = 'registry.terraform.io/hashicorp/random';
const GOOGLE = 'registry.terraform.io/hashicorp/google';
const pkg = (address: string, version: string, platform = 'windows_amd64') => ({ key: { address, version, platform }, sizeBytes: 1000, sha256: 'a'.repeat(64), recordedAt: '2026-11-26T00:00:00Z' });
const snap = (address: string, version: string) => ({ address, version, formatVersion: '1.0', sha256: 'b'.repeat(64), resourceCount: 10, dataSourceCount: 2 });

test('the provider library only accepts named actions and exact versions for downloads and extraction', () => {
	assert.deepEqual(parseProviderLibraryMessage({ type: 'versions', address: AZ.toUpperCase(), refresh: true }), { type: 'versions', address: AZ, refresh: true });
	assert.deepEqual(parseProviderLibraryMessage({ type: 'download', address: AZ, version: '5.15.0' }), { type: 'download', address: AZ, version: '5.15.0' });
	assert.equal(parseProviderLibraryMessage({ type: 'download', address: AZ, version: 'latest' }), undefined);
	assert.equal(parseProviderLibraryMessage({ type: 'extract', address: 'https://' + AZ, version: '5.15.0' }), undefined);
	assert.equal(parseProviderLibraryMessage({ type: 'execute', address: AZ, version: '5.15.0' }), undefined);
});

const report: CanvasDependencyReport = {
	sourceRevision: 'c'.repeat(64), engine: 'terraform', engineInferred: false, lockState: 'valid',
	lockEntries: [{ address: AZ, version: '3.116.0' }, { address: AWS, version: '4.67.0' }, { address: RANDOM, version: '3.6.0' }],
	providers: [
		{ display: 'hashicorp/azurerm', address: AZ, status: 'locked', lockedVersion: '3.116.0', conflictCount: 0, requirementCount: 1 },
		{ display: 'hashicorp/aws', address: AWS, status: 'locked', lockedVersion: '4.67.0', conflictCount: 0, requirementCount: 1 },
		{ display: 'hashicorp/random', address: RANDOM, status: 'locked', conflictCount: 0, requirementCount: 1 },
		{ display: 'hashicorp/google', address: GOOGLE, status: 'unlocked', conflictCount: 0, requirementCount: 1 },
		{ display: 'hashicorp/time', status: 'conflict', conflictCount: 1, requirementCount: 2 },
	],
	unusedLockEntries: [], diagnosticCount: 0,
};

test('providers model: project rows get one status and next step each', () => {
	const model = buildProvidersModel({
		report,
		packages: [pkg(AZ, '3.116.0'), pkg(AZ, '3.116.0', 'linux_amd64'), pkg(AWS, '4.67.0', 'linux_amd64'), pkg(RANDOM, '3.6.0'), pkg(AZ, '4.12.0')],
		snapshots: [snap(RANDOM, '3.6.0'), snap(AZ, '4.12.0')],
	});
	const byName = Object.fromEntries(model.project.map(row => [row.display, row]));
	assert.equal(byName['hashicorp/azurerm'].status, 'schemaNotExtracted');
	assert.equal(byName['hashicorp/azurerm'].otherSchemaVersion, '4.12.0');
	assert.deepEqual(byName['hashicorp/azurerm'].platforms, ['linux_amd64', 'windows_amd64']);
	assert.equal(byName['hashicorp/aws'].status, 'notDownloaded', 'a linux-only package cannot give a local schema');
	assert.equal(byName['hashicorp/random'].status, 'ready', 'lock entry fills in the version');
	assert.equal(byName['hashicorp/google'].status, 'unlocked');
	assert.equal(byName['hashicorp/time'].status, 'conflict');
	assert.equal(model.attentionCount, 4);
	assert.equal(projectNextAction(byName['hashicorp/azurerm']), 'extractSchema');
	assert.equal(projectNextAction(byName['hashicorp/aws']), 'download');
	assert.equal(projectNextAction(byName['hashicorp/random']), undefined);
});

test('a schema snapshot does not satisfy the Windows package required by Get Ready', () => {
	const snapshots = [snap(RANDOM, '3.6.0')];
	for (const packages of [[], [pkg(RANDOM, '3.6.0', 'linux_amd64')], [pkg(RANDOM, '3.7.0')]]) {
		const model = buildProvidersModel({ report, packages, snapshots });
		const row = model.project.find(entry => entry.address === RANDOM)!;
		assert.equal(row.version, '3.6.0');
		assert.equal(row.status, 'notDownloaded');
		assert.equal(projectStatusLabel(row), 'Schema ready · Windows package missing');
		assert.equal(projectNextAction(row), 'download');
		assert.equal(model.attentionCount, model.project.length);
	}
});

test('providers model: downloaded section groups versions newest first', () => {
	const model = buildProvidersModel({
		report,
		packages: [pkg(AZ, '3.116.0'), pkg(AZ, '3.116.0', 'linux_amd64'), pkg(AZ, '4.12.0'), pkg(AZ, '3.9.0')],
		snapshots: [snap(AZ, '4.12.0'), snap(RANDOM, '3.6.0')],
	});
	const azurerm = model.installed.find(row => row.address === AZ)!;
	assert.deepEqual(azurerm.versions.map(row => row.version), ['4.12.0', '3.116.0', '3.9.0']);
	const locked = azurerm.versions.find(row => row.version === '3.116.0')!;
	assert.equal(locked.usedByProject, true);
	assert.equal(locked.sizeBytes, 2000);
	assert.deepEqual(locked.platforms, ['linux_amd64', 'windows_amd64']);
	assert.equal(azurerm.versions[0].hasSchema, true);
	const random = model.installed.find(row => row.address === RANDOM)!;
	assert.equal(random.versions[0].schemaOnly, true);
});

test('providers model: works without an open architecture', () => {
	const model = buildProvidersModel({ packages: [pkg(AZ, '4.12.0')], snapshots: [] });
	assert.equal(model.hasArchitecture, false);
	assert.equal(model.project.length, 0);
	assert.equal(model.attentionCount, 0);
	assert.equal(model.installed.length, 1);
});

test('providers helpers', () => {
	assert.equal(shortProviderName(AZ), 'hashicorp/azurerm');
	assert.deepEqual(['3.9.0', '4.0.0-beta1', '3.116.0', '4.0.0'].sort(compareVersionsDesc), ['4.0.0', '4.0.0-beta1', '3.116.0', '3.9.0']);
});

test('provider address validation', () => {
	assert.equal(isProviderAddress('registry.terraform.io/hashicorp/azurerm'), true);
	assert.equal(isProviderAddress('hashicorp/azurerm'), false);
	assert.equal(isProviderAddress('registry.terraform.io/../azurerm'), false);
	assert.equal(isProviderAddress('localhost/a/b'), false);
});

test('browse list and registry version parsing', () => {
	const addresses = BROWSE_GROUPS.flatMap(group => group.providers.map(provider => provider.address));
	assert.equal(new Set(addresses).size, addresses.length, 'no duplicates');
	assert.ok(addresses.every(isProviderAddress));
	assert.ok(addresses.every(address => address === address.toLowerCase()));
	assert.deepEqual(parseProviderVersions({ versions: ['4.12.0', '3.116.0', '../bad', 7], stale: true, refreshedAt: '2026-11-26T00:00:00Z' }), { versions: ['4.12.0', '3.116.0'], stale: true, refreshedAt: '2026-11-26T00:00:00Z' });
	assert.equal(parseProviderVersions({ versions: 'x', stale: false }), undefined);
	assert.equal(parseProviderVersions(null), undefined);
});

test('version constraints match like the Rust engine report', () => {
	assert.equal(versionMatchesConstraint('5.14.2', '~> 5.14'), true);
	assert.equal(versionMatchesConstraint('6.0.0', '~> 5.14'), false);
	assert.equal(versionMatchesConstraint('5.15.0', '~> 5.14.0'), false);
	assert.equal(versionMatchesConstraint('5.14.9', '~> 5.14.0'), true);
	assert.equal(versionMatchesConstraint('3.116.0', '>= 3.0, < 4.0, != 3.115.0'), true);
	assert.equal(versionMatchesConstraint('3.115.0', '>= 3.0, < 4.0, != 3.115.0'), false);
	assert.equal(versionMatchesConstraint('4.0.0-beta1', '>= 3.0'), false, 'prereleases need an exact pin');
	assert.equal(versionMatchesConstraint('4.0.0-beta1', '= 4.0.0-beta1'), true);
	assert.equal(versionMatchesConstraint('2.1.0', '2.1.0'), true, 'a bare version is an exact pin');
	assert.equal(versionMatchesConstraint('2.1.0', 'nonsense'), false);
});

test('newest matching version picks the highest release that fits', () => {
	const versions = ['3.117.1', '4.1.0', '4.0.0-beta2', '3.116.0', '2.99.0'];
	assert.equal(newestMatchingVersion(versions, '~> 3.100'), '3.117.1');
	assert.equal(newestMatchingVersion(versions, '< 3.117.0'), '3.116.0');
	assert.equal(newestMatchingVersion(versions, undefined), '4.1.0');
	assert.equal(newestMatchingVersion(versions, '>= 5.0'), undefined);
});

test('unlocked project rows carry their constraint', () => {
	const report: CanvasDependencyReport = {
		sourceRevision: 'c'.repeat(64), engine: 'terraform', engineInferred: false, lockState: 'absent', lockEntries: [],
		providers: [{ display: 'hashicorp/aws', address: AWS, status: 'unlocked', conflictCount: 0, requirementCount: 1, constraint: '~> 5.0' }],
		unusedLockEntries: [], diagnosticCount: 0,
	};
	const model = buildProvidersModel({ report, packages: [], snapshots: [] });
	assert.equal(model.project[0].status, 'unlocked');
	assert.equal(model.project[0].constraint, '~> 5.0');
});

test('registry host helpers identify Terraform, OpenTofu, and custom registries', () => {
	assert.equal(TERRAFORM_REGISTRY_HOST, 'registry.terraform.io');
	assert.equal(OPENTOFU_REGISTRY_HOST, 'registry.opentofu.org');
	assert.equal(registryHostOf('registry.terraform.io/hashicorp/azurerm'), 'registry.terraform.io');
	assert.equal(registryHostOf('registry.opentofu.org/hashicorp/azurerm'), 'registry.opentofu.org');
	assert.equal(registryHostOf('registry.example.internal/acme/widget'), 'registry.example.internal');
	assert.equal(registryHostOf('hashicorp/azurerm'), undefined);
	assert.equal(registryDisplayName('registry.terraform.io/hashicorp/azurerm'), 'Terraform Registry');
	assert.equal(registryDisplayName('registry.opentofu.org/hashicorp/azurerm'), 'OpenTofu Registry');
	assert.equal(registryDisplayName('registry.opentofu.org'), 'OpenTofu Registry');
	assert.equal(registryDisplayName('registry.example.internal/acme/widget'), 'registry.example.internal');
});

test('curated browse groups project cleanly for both Terraform and OpenTofu registries', () => {
	const tfGroups = browseGroupsForRegistry(TERRAFORM_REGISTRY_HOST);
	const tofuGroups = browseGroupsForRegistry(OPENTOFU_REGISTRY_HOST);
	const tfAddresses = tfGroups.flatMap(group => group.providers.map(provider => provider.address));
	const tofuAddresses = tofuGroups.flatMap(group => group.providers.map(provider => provider.address));
	assert.equal(tfAddresses.length, 18);
	assert.equal(tofuAddresses.length, 18);
	assert.equal(new Set(tfAddresses).size, tfAddresses.length);
	assert.equal(new Set(tofuAddresses).size, tofuAddresses.length);
	assert.ok(tfAddresses.every(address => address.startsWith('registry.terraform.io/') && isProviderAddress(address) && address === address.toLowerCase()));
	assert.ok(tofuAddresses.every(address => address.startsWith('registry.opentofu.org/') && isProviderAddress(address) && address === address.toLowerCase()));
	assert.ok(tofuGroups.every(group => group.providers.every(provider => (provider.purpose ?? '').length > 10)));
});

test('provider guidance distinguishes AzureRM, AzAPI, and Microsoft Entra ID boundaries without fabricating unknown providers', () => {
	const azurerm = providerGuidance('registry.terraform.io/hashicorp/azurerm');
	const azapi = providerGuidance('registry.opentofu.org/azure/azapi');
	const azuread = providerGuidance('registry.opentofu.org/hashicorp/azuread');
	assert.ok(azurerm?.purpose && azapi?.purpose && azuread?.purpose);
	assert.notEqual(azurerm.purpose, azuread.purpose);
	assert.notEqual(azapi.purpose, azuread.purpose);
	assert.match(azuread.studioSupportNote ?? '', /visual.*form|HCL/i);
	assert.equal(providerGuidance('registry.opentofu.org/acme/unknown-widget'), undefined);
});

test('version constraint fit distinguishes matching, outside, and unconstrained releases', () => {
	assert.equal(classifyVersionConstraintFit('5.14.2', '~> 5.14'), 'fits');
	assert.equal(classifyVersionConstraintFit('6.0.0', '~> 5.14'), 'outside');
	assert.equal(classifyVersionConstraintFit('5.14.2', undefined), 'none');
	assert.equal(classifyVersionConstraintFit('5.14.2', '   '), 'none');
	assert.equal(classifyVersionConstraintFit('4.0.0-beta1', '>= 3.0'), 'outside');
});

test('browseOther message strictly validates optional registry host', () => {
	assert.deepEqual(parseProviderLibraryMessage({ type: 'browseOther' }), { type: 'browseOther' });
	assert.deepEqual(parseProviderLibraryMessage({ type: 'browseOther', registry: 'registry.opentofu.org' }), { type: 'browseOther', registry: 'registry.opentofu.org' });
	assert.deepEqual(parseProviderLibraryMessage({ type: 'browseOther', registry: 'REGISTRY.TERRAFORM.IO' }), { type: 'browseOther', registry: 'registry.terraform.io' });
	assert.equal(parseProviderLibraryMessage({ type: 'browseOther', registry: 'evil.example' }), undefined);
	assert.equal(parseProviderLibraryMessage({ type: 'browseOther', registry: 'https://registry.opentofu.org' }), undefined);
});

test('artifact taxonomy separates providers, schemas, modules, and templates', () => {
	assert.deepEqual(PROVIDER_ARTIFACT_TAXONOMY.map(item => item.id), ['provider', 'schema', 'module', 'template']);
	assert.ok(PROVIDER_ARTIFACT_TAXONOMY.every(item => item.label.length > 0 && item.summary.length > 10 && item.boundary.length > 10));
});

test('registryPageUrl maps Terraform and OpenTofu providers to their official public pages', () => {
	assert.equal(registryPageUrl('registry.terraform.io/hashicorp/azurerm', '5.14.0'), 'https://registry.terraform.io/providers/hashicorp/azurerm/5.14.0');
	assert.equal(registryPageUrl('registry.terraform.io/hashicorp/azurerm'), 'https://registry.terraform.io/providers/hashicorp/azurerm/latest');
	assert.equal(registryPageUrl('registry.opentofu.org/hashicorp/azurerm', '5.14.0'), 'https://search.opentofu.org/provider/hashicorp/azurerm/v5.14.0');
	assert.equal(registryPageUrl('registry.opentofu.org/hashicorp/azurerm'), 'https://search.opentofu.org/provider/hashicorp/azurerm');
	assert.equal(registryPageUrl('registry.opentofu.org/hashicorp/azurerm', '../bad'), 'https://search.opentofu.org/provider/hashicorp/azurerm');
	assert.equal(registryPageUrl('registry.example.internal/acme/widget', '1.0.0'), undefined);
});

test('every provider has documentation links, and a listed logo is a file that ships', () => {
	assert.equal(providerDocsUrl(AZ), 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs');
	assert.equal(providerDocsUrl(AZ, '5.15.0'), 'https://registry.terraform.io/providers/hashicorp/azurerm/5.15.0/docs');
	assert.equal(providerDocsUrl(OPENTOFU_REGISTRY_HOST + '/hashicorp/aws'), 'https://search.opentofu.org/provider/hashicorp/aws/latest');
	assert.equal(providerDocsUrl(OPENTOFU_REGISTRY_HOST + '/hashicorp/aws', '6.27.0'), 'https://search.opentofu.org/provider/hashicorp/aws/v6.27.0');
	assert.deepEqual(providerDocLinks('registry.example.com/acme/widgets'), []);
	for (const host of [TERRAFORM_REGISTRY_HOST, OPENTOFU_REGISTRY_HOST] as const) {
		for (const provider of browseGroupsForRegistry(host).flatMap(group => group.providers)) {
			assert.ok(provider.docs?.length, provider.address);
			assert.ok(provider.docs.every(doc => doc.url.startsWith('https://')));
			const logo = providerLogo(provider.address);
			assert.ok(!logo || existsSync(new URL(`../resources/providers/logos/${logo}.svg`, import.meta.url)), logo);
		}
	}
});
