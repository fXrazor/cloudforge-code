/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Milestone M7 Integrated Verification (T23 & T25):
// - T23: Cross-repo Stage 14 live-buffer projection contract (valid overlay, invalid fail-closed,
//        secret exclusion, out-of-order cancellation, STALE_SOURCE, dirty-buffer save guard).
// - T25: Deterministic Terraform vs. OpenTofu registry identity, public page vs. API host
//        separation, browse-without-download boundaries, and artifact taxonomy.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	BufferSnapshotCoordinator,
	captureBufferSnapshot,
	findDirtyTargetConflicts,
} from '../src/canvas/bufferSnapshot.ts';
import {
	buildEphemeralSnapshotRequest,
	parseEphemeralSnapshotResponse,
} from '../src/canvas/liveProjection.ts';
import {
	OPENTOFU_REGISTRY_HOST,
	PROVIDER_ARTIFACT_TAXONOMY,
	TERRAFORM_REGISTRY_HOST,
	browseGroupsForRegistry,
	isKnownRegistryHost,
	isProviderAddress,
	parseProviderLibraryMessage,
	registryDisplayName,
	registryHostOf,
	providerMarkFile,
	registryPageUrl,
} from '../src/providers/model.ts';

interface Stage14FixtureFile {
	readonly description: string;
	readonly forbiddenInResponses: readonly string[];
	readonly exchanges: readonly {
		readonly request: { readonly method: string; readonly params: Record<string, unknown> };
		readonly response: { readonly result?: Record<string, unknown>; readonly error?: { readonly code: number; readonly data?: { readonly kind?: string } } };
	}[];
}

function loadStage14Fixture(name: string): Stage14FixtureFile | undefined {
	const repo = process.env.CLOUDFORGE_REPO;
	if (!repo) {
		return undefined;
	}
	const file = join(repo, 'docs', 'protocol', 'fixtures', 'stage14', name);
	if (!existsSync(file)) {
		return undefined;
	}
	return JSON.parse(readFileSync(file, 'utf8')) as Stage14FixtureFile;
}

const FALLBACK_VALID_OVERLAY: Stage14FixtureFile = {
	description: 'Fallback Stage 14 valid overlay mirroring CloudForge-Backend 589109a',
	forbiddenInResponses: ['super-secret-value', 'C:\\Fixtures'],
	exchanges: [{
		request: {
			method: 'projectEphemeralSnapshot',
			params: {
				workspaceId: 'workspace-0123456789abcdef0123456789abcdef',
				architectureId: 'workspace-0123456789abcdef0123456789abcdef-architecture-1',
				expectedDiskSourceRevision: 'a'.repeat(64),
				generation: 3,
				clientSnapshotKey: 'b'.repeat(64),
				incomplete: false,
				omittedFiles: [],
				buffers: [],
			},
		},
		response: {
			result: {
				workspaceId: 'workspace-0123456789abcdef0123456789abcdef',
				architectureId: 'workspace-0123456789abcdef0123456789abcdef-architecture-1',
				diskSourceRevision: 'a'.repeat(64),
				ephemeralSnapshotKey: 'c'.repeat(64),
				clientSnapshotKey: 'b'.repeat(64),
				generation: 3,
				status: 'complete',
				incomplete: false,
				hasDirtyBuffers: true,
				omittedFiles: [],
				fileStates: [
					{ relativePath: 'main.tf', kind: 'hcl', origin: 'ephemeralBuffer', documentVersion: 7, dirty: true, parseStatus: 'valid', projectedInRootGraph: true, redacted: false },
					{ relativePath: 'modules/net/main.tf', kind: 'hcl', origin: 'ephemeralBuffer', documentVersion: 2, dirty: true, parseStatus: 'childModuleOnly', projectedInRootGraph: false, redacted: false },
					{ relativePath: 'prod.tfvars', kind: 'tfvars', origin: 'ephemeralBuffer', documentVersion: 4, dirty: true, parseStatus: 'metadataOnly', projectedInRootGraph: false, redacted: true },
				],
				diagnostics: [],
				graph: {
					sourceRoot: [],
					status: 'complete',
					nodes: [{
						id: 'node-1',
						kind: 'resource',
						resourceType: 'azurerm_resource_group',
						name: 'core',
						label: 'azurerm_resource_group.core',
						source: { file: 'main.tf', line: 1, column: 1, endLine: 4, endColumn: 2 },
					}],
					edges: [],
					diagnostics: [],
				},
				resourceValues: {
					resources: [{
						address: 'azurerm_resource_group.core',
						file: 'main.tf',
						attributes: {
							location: { kind: 'literal', value: 'uksouth' },
							name: { kind: 'literal', value: 'rg-core' },
						},
						blocks: [],
					}],
					variables: [],
					outputs: [],
					variableFiles: [{ file: 'prod.tfvars', kind: 'tfvars', autoLoaded: false, redacted: true }],
					truncated: false,
				},
			},
		},
	}],
};

const FALLBACK_INVALID_OVERLAY: Stage14FixtureFile = {
	description: 'Fallback Stage 14 invalid syntax fail-closed fixture mirroring CloudForge-Backend 589109a',
	forbiddenInResponses: ['super-secret-password', 'C:\\Fixtures'],
	exchanges: [{
		request: { method: 'projectEphemeralSnapshot', params: {} },
		response: {
			result: {
				workspaceId: 'workspace-0123456789abcdef0123456789abcdef',
				architectureId: 'workspace-0123456789abcdef0123456789abcdef-architecture-1',
				diskSourceRevision: 'a'.repeat(64),
				ephemeralSnapshotKey: 'd'.repeat(64),
				generation: 4,
				status: 'invalid',
				incomplete: false,
				hasDirtyBuffers: true,
				omittedFiles: [],
				fileStates: [{
					relativePath: 'main.tf',
					kind: 'hcl',
					origin: 'ephemeralBuffer',
					documentVersion: 8,
					dirty: true,
					parseStatus: 'invalid',
					projectedInRootGraph: false,
					redacted: false,
				}],
				diagnostics: [{
					code: 'INVALID_TERRAFORM',
					severity: 'error',
					message: 'A Terraform declaration could not be analyzed.',
					origin: 'ephemeralBuffer',
					documentVersion: 8,
					source: { file: 'main.tf', line: 3, column: 1, endLine: 3, endColumn: 1 },
				}],
				graph: null,
				resourceValues: null,
			},
		},
	}],
};

test('T23: Backend Stage 14 valid-overlay and invalid-syntax fixtures parse cleanly with fail-closed secrecy', () => {
	const validFixture = loadStage14Fixture('valid-overlay.json') ?? FALLBACK_VALID_OVERLAY;
	const validRaw = validFixture.exchanges[0].response.result;
	const validParsed = parseEphemeralSnapshotResponse(validRaw, 'Core');
	assert.ok(validParsed, 'valid Stage 14 overlay must parse');
	assert.equal(validParsed.status, 'live');
	assert.equal(validParsed.generation, 3);
	assert.equal(validParsed.diskSourceRevision, 'a'.repeat(64));
	assert.deepEqual(validParsed.dirtyFiles, ['main.tf', 'modules/net/main.tf', 'prod.tfvars']);
	assert.ok(validParsed.graph);
	assert.equal(validParsed.graph.nodes.length, 1);
	assert.equal(validParsed.graph.sourceRevision, 'a'.repeat(64));
	const rv = validParsed.resourceValues as {
		sourceRevision?: string;
		variableFiles?: readonly { file: string; kind: string; redacted: boolean }[];
	};
	assert.equal(rv.sourceRevision, 'a'.repeat(64));
	assert.deepEqual(rv.variableFiles, [{ file: 'prod.tfvars', kind: 'tfvars', autoLoaded: false, redacted: true }]);
	const validSerialized = JSON.stringify(validParsed);
	for (const secret of validFixture.forbiddenInResponses) {
		assert.equal(validSerialized.includes(secret), false, `forbidden token ${secret} leaked into valid projection`);
	}

	const invalidFixture = loadStage14Fixture('invalid-syntax-fails-closed.json') ?? FALLBACK_INVALID_OVERLAY;
	const invalidRaw = invalidFixture.exchanges[0].response.result;
	const invalidParsed = parseEphemeralSnapshotResponse(invalidRaw, 'Core');
	assert.ok(invalidParsed, 'invalid Stage 14 overlay must still return a typed invalid result');
	assert.equal(invalidParsed.status, 'invalid');
	assert.equal(invalidParsed.graph, undefined, 'invalid syntax must never publish a graph');
	assert.equal(invalidParsed.resourceValues, undefined, 'invalid syntax must never publish resource values');
	assert.equal(invalidParsed.diagnostics.length, 1);
	assert.equal(invalidParsed.diagnostics[0].code, 'INVALID_TERRAFORM');
	assert.equal(invalidParsed.diagnostics[0].documentVersion, 8);
	const invalidSerialized = JSON.stringify(invalidParsed);
	for (const secret of invalidFixture.forbiddenInResponses) {
		assert.equal(invalidSerialized.includes(secret), false, `forbidden token ${secret} leaked into invalid diagnostic`);
	}

	const rejectedFixture = loadStage14Fixture('rejected-inputs.json');
	if (rejectedFixture) {
		const kinds = rejectedFixture.exchanges.map(exchange => exchange.response.error?.data?.kind);
		assert.deepEqual(kinds, ['STALE_SOURCE', 'SCOPE_DENIED', 'INVALID_PARAMS']);
	}
});

test('T23: capture + coordinator enforce tfvars redaction, dirty save guard, cancellation, and newest-only delivery', async () => {
	const rootFsPath = 'C:\\workspace\\architectures\\core';
	const scope = {
		workspaceId: 'workspace-0123456789abcdef0123456789abcdef',
		architectureId: 'workspace-0123456789abcdef0123456789abcdef-architecture-1',
		diskSourceRevision: 'a'.repeat(64),
		rootFsPath,
	};

	const snap1 = captureBufferSnapshot(scope, [
		{ scheme: 'file', fsPath: `${rootFsPath}\\main.tf`, version: 1, dirty: true, text: 'resource "azurerm_resource_group" "rg" { name = "v1" }' },
		{ scheme: 'file', fsPath: `${rootFsPath}\\prod.tfvars`, version: 1, dirty: true, text: 'db_password = "never-leave-extension-host"' },
	], 1);
	const req1 = buildEphemeralSnapshotRequest(snap1);
	const req1Json = JSON.stringify(req1);
	assert.equal(req1Json.includes('never-leave-extension-host'), false, '.tfvars text must never enter RPC payload');
	assert.deepEqual(findDirtyTargetConflicts(snap1, ['main.tf']), ['main.tf']);
	assert.deepEqual(findDirtyTargetConflicts(snap1, ['network.tf']), []);

	const snap2 = captureBufferSnapshot(scope, [
		{ scheme: 'file', fsPath: `${rootFsPath}\\main.tf`, version: 2, dirty: true, text: 'resource "azurerm_resource_group" "rg" { name = "v2" }' },
	], 2);

	const aborted: number[] = [];
	const coordinator = new BufferSnapshotCoordinator<number>({
		debounceMs: 5,
		async transport(snapshot, signal) {
			signal.addEventListener('abort', () => aborted.push(snapshot.generation));
			// Make generation 1 return slower than generation 2 to simulate out-of-order IPC
			await new Promise(resolve => setTimeout(resolve, snapshot.generation === 1 ? 40 : 5));
			return { ok: true, value: snapshot.generation };
		},
	});

	const p1 = coordinator.schedule(snap1);
	await new Promise(resolve => setTimeout(resolve, 12));
	const p2 = coordinator.schedule(snap2);
	const [o1, o2] = await Promise.all([p1, p2]);

	assert.deepEqual(aborted, [1], 'superseded generation 1 must be aborted');
	assert.equal(o1.status === 'superseded' || o1.status === 'cancelled', true, `expected superseded/cancelled for gen 1, got ${o1.status}`);
	assert.equal(o2.status, 'current');
	if (o2.status === 'current') {
		assert.equal(o2.value, 2, 'only newest matching generation 2 may update Studio');
	}
});

test('T25: Terraform vs OpenTofu registry hosts, public pages, browse guard, and taxonomy stay strictly separated', () => {
	assert.equal(isKnownRegistryHost(TERRAFORM_REGISTRY_HOST), true);
	assert.equal(isKnownRegistryHost(OPENTOFU_REGISTRY_HOST), true);
	assert.equal(isKnownRegistryHost('search.opentofu.org'), false, 'public website host must not be conflated with provider registry API host');
	assert.equal(isKnownRegistryHost('evil.example'), false);

	const tfAddr = 'registry.terraform.io/hashicorp/azurerm';
	const tofuAddr = 'registry.opentofu.org/hashicorp/azurerm';
	assert.equal(registryHostOf(tfAddr), TERRAFORM_REGISTRY_HOST);
	assert.equal(registryHostOf(tofuAddr), OPENTOFU_REGISTRY_HOST);
	assert.equal(registryDisplayName(tfAddr), 'Terraform Registry');
	assert.equal(registryDisplayName(tofuAddr), 'OpenTofu Registry');
	assert.equal(providerMarkFile(tfAddr), 'terraform');
	assert.equal(providerMarkFile(tofuAddr), 'opentofu');
	assert.equal(providerMarkFile('random_id'), 'terraform');

	assert.equal(registryPageUrl(tfAddr, '4.12.0'), 'https://registry.terraform.io/providers/hashicorp/azurerm/4.12.0');
	assert.equal(registryPageUrl(tofuAddr, '4.12.0'), 'https://search.opentofu.org/provider/hashicorp/azurerm/v4.12.0');
	assert.equal(registryPageUrl('registry.example.internal/acme/widget', '1.0.0'), undefined, 'unapproved hosts must not receive public registry links');

	// Curated browse lists stay host-scoped and valid
	for (const host of [TERRAFORM_REGISTRY_HOST, OPENTOFU_REGISTRY_HOST] as const) {
		const groups = browseGroupsForRegistry(host);
		assert.ok(groups.length > 0);
		for (const provider of groups.flatMap(group => group.providers)) {
			assert.equal(isProviderAddress(provider.address), true);
			assert.equal(registryHostOf(provider.address), host);
		}
	}

	// Webview message boundary rejects implicit downloads / unpinned versions / shell actions
	assert.deepEqual(parseProviderLibraryMessage({ type: 'versions', address: tofuAddr, refresh: false }), { type: 'versions', address: tofuAddr, refresh: false });
	assert.equal(parseProviderLibraryMessage({ type: 'download', address: tofuAddr, version: 'latest' }), undefined);
	assert.equal(parseProviderLibraryMessage({ type: 'download', address: 'hashicorp/azurerm', version: '4.12.0' }), undefined);
	assert.equal(parseProviderLibraryMessage({ type: 'install', address: tofuAddr, version: '4.12.0' }), undefined);

	// Package taxonomy explicitly keeps provider packages, schemas, modules, and templates separate
	const ids = new Set(PROVIDER_ARTIFACT_TAXONOMY.map(item => item.id));
	assert.equal(ids.has('provider'), true);
	assert.equal(ids.has('schema'), true);
	assert.equal(ids.has('module'), true);
	assert.equal(ids.has('template'), true);
});
