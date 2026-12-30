/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { resourceIdentity } from './resourceIdentity.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, historyReducer } from './model.ts';
import { liveSchemaAttributes, liveSchemaBlocks, liveSchemaOutputs, type HostFormSchema } from './liveSchema.ts';
import { additionalBlocks, editableFields } from './formDefinition.ts';
import { architectureDiagnostics, isStaleDiagnostic } from './diagnostics.ts';
import { sourceChanges, buildDraftSavePayload, changedFilePayloads, planSaveAllBatch, SAVE_ALL_BATCH_LIMIT, savePreviewMatchesDisk, baselineAfterEmptySavePreview, continuesArchitecture, newArchitectureFiles, refreshPrevious, adoptSavedFiles, buildHostViewState, defaultTargetTfFile, FALLBACK_ICONS, projectGraphSnapshotToArchitecture, projectHostDiagnostics, resolveProviderRegions } from './serviceAdapter.ts';
import { applyTerraformDraft, projectResourceFiles, terraformCode, terraformCode as codeFor } from './terraformProjection.ts';
import { describeMerge } from './draftSaveMerge.ts';
import { buildResourceDraft, parseSchemaPreview } from './resourceDraft.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { defaultRegionFor, placementRegionFor, resourceDefinition, sampleArchitecture as schemaSample } from './fixture.ts';
import { catalogueIconFor, recordCatalogueIcons } from './catalogue.ts';
import { boardProblems } from './boardQuality.ts';
import { draftDrawing } from './buildDraftLayout.ts';
import type { Architecture } from './model.ts';
import { explicitResourceReferences, inheritedDependencies, isResourceContainer, visualAncestors } from './resourceHierarchy.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import type { HostCloudRegionsPayload, HostEngineValidateReport, HostGraphSnapshot, HostValidationRun } from './webviewBridge.ts';

const SAMPLE_LIVE_SCHEMA: HostFormSchema = {
	kind: 'resource',
	typeName: 'azurerm_custom_firewall',
	providerSource: 'hashicorp/azurerm',
	providerVersion: '5.14.0',
	description: 'Manages an Azure Firewall with live Rust schema coverage.',
	docsUrl: 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/firewall',
	exampleHcl: 'resource "azurerm_custom_firewall" "fw" {}',
	attributes: [
		{ name: 'name', path: 'name', access: 'required', valueType: 'string', description: 'Firewall name.' },
		{ name: 'sku_tier', path: 'sku_tier', access: 'required', valueType: 'string', description: 'SKU tier.', options: ['Standard', 'Premium'] },
		{ name: 'threat_intel_mode', path: 'threat_intel_mode', access: 'optional', valueType: 'string', description: 'Threat intel mode.' },
		{ name: 'dns_servers', path: 'dns_servers', access: 'optional', valueType: 'listString', description: 'DNS servers.' },
		{ name: 'id', path: 'id', access: 'computedOnly', valueType: 'string', description: 'Resource ID.' },
	],
	blocks: [
		{
			name: 'ip_configuration',
			path: 'ip_configuration',
			minItems: 1,
			maxItems: 4,
			description: 'IP configuration for firewall.',
			attributes: [
				{ name: 'name', path: 'ip_configuration.name', access: 'required', valueType: 'string', description: 'Config name.' },
				{ name: 'subnet_id', path: 'ip_configuration.subnet_id', access: 'optional', valueType: 'string', description: 'Subnet ID.' },
			],
		},
	],
	outputs: [
		{ name: 'id', valueType: 'string', description: 'Firewall ID.', knownAtApply: true },
		{ name: 'private_ip_address', valueType: 'string', description: 'Private IP.', knownAtApply: true },
	],
};

test('live Rust FormSchema converts attributes, nested blocks, outputs, and replaces primitive-only warning', () => {
	const attrs = liveSchemaAttributes(SAMPLE_LIVE_SCHEMA);
	assert.equal(attrs.some(a => a.name === 'id'), false, 'computedOnly attributes must not be editable');
	assert.equal(attrs.find(a => a.name === 'sku_tier')?.required, true);
	assert.deepEqual(attrs.find(a => a.name === 'sku_tier')?.options, ['Standard', 'Premium']);
	assert.equal(attrs.find(a => a.name === 'dns_servers')?.type, 'list');

	const blocks = liveSchemaBlocks(SAMPLE_LIVE_SCHEMA);
	assert.equal(blocks.length, 1);
	assert.equal(blocks[0].type, 'ip_configuration');
	assert.equal(blocks[0].required, true);
	assert.equal(blocks[0].max, 4);
	assert.deepEqual(liveSchemaOutputs(SAMPLE_LIVE_SCHEMA).sort(), ['id', 'private_ip_address']);

	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-1',
		architectureName: 'Hub Firewall',
		sourceRevision: 'a'.repeat(64),
		status: 'complete',
		nodes: [{ id: 'n-fw', kind: 'resource', resourceType: 'azurerm_custom_firewall', name: 'fw_hub', label: 'fw_hub', hasSource: true }],
		edges: [],
		diagnostics: [],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const fw = architecture.resources[0];

	// Without live schema: primitive-only warning is emitted.
	const withoutLive = architectureDiagnostics(architecture);
	assert.equal(withoutLive.some(d => d.message.includes('complete nested schema is unavailable')), true);

	// With live Rust schema: warning is cleared, live required fields & required nested block are enforced!
	const liveSchemas = { azurerm_custom_firewall: SAMPLE_LIVE_SCHEMA };
	assert.equal(editableFields(fw, liveSchemas).some(f => f.name === 'sku_tier'), true);
	assert.equal(additionalBlocks(fw, liveSchemas).some(b => b.type === 'ip_configuration' && b.required), true);

	const withLive = architectureDiagnostics(architecture, liveSchemas);
	assert.equal(withLive.some(d => d.message.includes('complete nested schema is unavailable')), false);
	assert.equal(withLive.some(d => d.path === 'sku_tier' && d.severity === 'error'), true);
	assert.equal(withLive.some(d => d.path === 'ip_configuration' && d.severity === 'error'), true);

	// Phase 4A: preserve writeOnly, optionalComputed, and deprecated through liveSchema adapters
	const metaSchema: HostFormSchema = {
		...SAMPLE_LIVE_SCHEMA,
		attributes: [
			{ name: 'secret_wo', path: 'secret_wo', access: 'optional', valueType: 'string', description: 'Ephemeral secret', writeOnly: true, sensitive: true },
			{ name: 'auto_tier', path: 'auto_tier', access: 'optional', valueType: 'string', description: 'Defaulted by provider', optionalComputed: true },
			{ name: 'old_flag', path: 'old_flag', access: 'optional', valueType: 'bool', description: 'Deprecated flag', deprecated: true },
		],
		blocks: [
			{ name: 'old_block', path: 'old_block', deprecated: true, description: 'Deprecated block', attributes: [] },
		],
	};
	const metaAttrs = liveSchemaAttributes(metaSchema);
	assert.equal(metaAttrs.find(a => a.name === 'secret_wo')?.writeOnly, true);
	assert.equal(metaAttrs.find(a => a.name === 'auto_tier')?.optionalComputed, true);
	assert.equal(metaAttrs.find(a => a.name === 'old_flag')?.deprecated, true);
	const metaBlocks = liveSchemaBlocks(metaSchema);
	assert.equal(metaBlocks.find(b => b.type === 'old_block')?.deprecated, true);
});

test('source summaries suggest visual nesting, preserve reference evidence without guessed bindings, and retain positions on refresh', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-azure',
		architectureName: 'Azure Landing Zone',
		sourceRevision: '1'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'rg-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg_hub', label: 'rg_hub', hasSource: true },
			{ id: 'vnet-1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet_hub', label: 'vnet_hub', hasSource: true },
			{ id: 'snet-1', kind: 'resource', resourceType: 'azurerm_subnet', name: 'snet_app', label: 'snet_app', hasSource: true },
			{ id: 'nic-1', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'nic_app', label: 'nic_app', hasSource: true },
			{ id: 'vm-1', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'vm_app', label: 'vm_app', hasSource: true },
			{ id: 'fw-1', kind: 'resource', resourceType: 'azurerm_custom_firewall', name: 'fw_hub', label: 'fw_hub', hasSource: true },
			{ id: 'mod-1', kind: 'module', resourceType: null, name: 'monitoring', label: './modules/monitoring', hasSource: true },
		],
		edges: [
			{ fromId: 'vnet-1', toId: 'rg-1', kind: 'reference' },
			{ fromId: 'snet-1', toId: 'vnet-1', kind: 'reference' },
			{ fromId: 'nic-1', toId: 'snet-1', kind: 'reference' },
			{ fromId: 'nic-1', toId: 'rg-1', kind: 'reference' },
			{ fromId: 'vm-1', toId: 'snet-1', kind: 'reference' },
			{ fromId: 'vm-1', toId: 'nic-1', kind: 'reference' },
			{ fromId: 'fw-1', toId: 'rg-1', kind: 'reference' },
		],
		diagnostics: [],
	};

	const first = projectGraphSnapshotToArchitecture(snapshot);
	const byId = new Map(first.architecture.resources.map(r => [r.id, r]));

	assert.equal(first.hasSourceById['vm-1'], true);
	assert.equal(byId.get('rg-1')?.parentId, undefined);
	assert.equal(byId.get('vnet-1')?.visualParentId, 'rg-1');
	assert.equal(byId.get('vnet-1')?.parentId, undefined, 'a summary edge does not prove an inheritance field');
	assert.equal(byId.get('snet-1')?.visualParentId, 'vnet-1');
	assert.equal(byId.get('snet-1')?.parentId, undefined, 'a summary edge does not prove an inheritance field');
	// Most specific container (Subnet) wins over broader container (Resource Group)!
	assert.equal(byId.get('nic-1')?.visualParentId, 'snet-1');
	assert.equal(byId.get('nic-1')?.parentId, undefined, 'a summary edge does not prove an inheritance field');
	assert.equal(byId.get('vm-1')?.visualParentId, 'snet-1');
	assert.equal(byId.get('vm-1')?.parentId, undefined, 'a summary edge does not prove an inheritance field');
	assert.equal(byId.get('fw-1')?.visualParentId, 'rg-1');
	assert.equal(byId.get('fw-1')?.parentId, undefined, 'a summary edge does not prove an inheritance field');
	assert.equal(byId.get('mod-1')?.kind, 'module');

	// Sibling firewall must not overlap the expanded VNet container!
	const vnet = byId.get('vnet-1')!;
	const fw = byId.get('fw-1')!;
	const vnetRight = vnet.positions.visual.x + (vnet.containerSize?.width ?? 0);
	const vnetBottom = vnet.positions.visual.y + (vnet.containerSize?.height ?? 0);
	assert.equal(fw.positions.visual.x >= vnetRight || fw.positions.visual.y >= vnetBottom, true, 'Sibling firewall must not overlap expanded VNet container');

	// The source edge remains a reference. A typed VM NIC binding needs actual field evidence.
	const vm = byId.get('vm-1')!;
	const refs = explicitResourceReferences(first.architecture, vm);
	assert.equal(refs.length, 0);
	assert.ok(first.architecture.connections.some(link => link.origin?.edgeKind === 'reference'));
	const deps = inheritedDependencies(first.architecture);
	assert.equal(deps.length, 0, 'no guessed inheritance or field references');
	const vmHcl = terraformCode(first.architecture, 'vm-1');
	assert.doesNotMatch(vmHcl, /azurerm_network_interface\.nic_app\.id/);

	// User moves vm-1; refreshing at a new sourceRevision preserves its custom position!
	const moved = {
		...first.architecture,
		resources: first.architecture.resources.map(r => r.id === 'vm-1' ? { ...r, positions: { visual: { x: 999, y: 777 }, technical: { x: 999, y: 777 } } } : r),
	};
	const refreshed = projectGraphSnapshotToArchitecture(
		{ ...snapshot, sourceRevision: '2'.repeat(64) },
		{ previousArchitecture: moved }
	);
	const refreshedVm = refreshed.architecture.resources.find(r => r.id === 'vm-1')!;
	assert.deepEqual(refreshedVm.positions.visual, { x: 999, y: 777 });

	// Guarded draft save payload produces valid `.tf` filename + generated HCL.
	const payload = buildDraftSavePayload(refreshed.architecture);
	assert.equal(payload.fileName, 'main.tf');
	assert.match(payload.contents, /resource "azurerm_linux_virtual_machine" "vm_app"/);
});

test('projectHostDiagnostics unifies graph, Rust validation, and CLI validate -json findings with address resolution', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-1',
		architectureName: 'Net',
		sourceRevision: '3'.repeat(64),
		status: 'partial',
		nodes: [
			{ id: 'vnet-1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'hub', label: 'hub', hasSource: true },
		],
		edges: [],
		diagnostics: [{ code: 'CF_PARTIAL', severity: 'warning', message: 'Dynamic block skipped' }],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);

	const run: HostValidationRun = {
		runId: 'run-1',
		scope: 'architecture',
		targetNodeId: null,
		capturedRevision: '3'.repeat(64),
		stale: false,
		outcome: 'completed_with_warnings',
		coverage: 'partial',
		coverageNotes: [],
		nodeResults: {
			'vnet-1': {
				nodeId: 'vnet-1',
				status: 'warning',
				blockedBy: [],
				schemaCovered: true,
				findings: [{ id: 'f-1', nodeId: 'vnet-1', code: 'CF_CIDR', severity: 'warning', message: 'CIDR range is broad', remediation: 'Use a /16 or smaller block' }],
			},
		},
	};

	const cliReport: HostEngineValidateReport = {
		sourceRevision: '3'.repeat(64),
		engine: 'openTofu',
		engineVersion: '1.9.1',
		engineInferred: false,
		valid: false,
		errorCount: 1,
		warningCount: 0,
		durationMs: 142,
		diagnostics: [{ severity: 'error', summary: 'Missing required argument', detail: 'address_space is required', address: 'azurerm_virtual_network.hub', filename: 'main.tf', line: 12 }],
		truncated: false,
	};

	const diags = projectHostDiagnostics(architecture, snapshot, run, cliReport);
	assert.equal(diags.length, 3);
	assert.equal(diags.find(d => d.source === 'graph')?.code, 'CF_PARTIAL');
	assert.equal(diags.find(d => d.source === 'validation')?.remediation, 'Use a /16 or smaller block');
	const cli = diags.find(d => d.source === 'cli');
	assert.equal(cli?.resourceId, 'vnet-1');
	assert.equal(cli?.severity, 'error');
	assert.match(cli?.message ?? '', /Missing required argument/);
	assert.deepEqual(cli?.location, { fileName: 'main.tf', line: 12 });
	assert.ok(diags.every(d => d.sourceRevision === '3'.repeat(64)));
	assert.equal(diags.some(d => isStaleDiagnostic(d, architecture, '3'.repeat(64))), false);
	assert.equal(isStaleDiagnostic(cli!, architecture, '9'.repeat(64)), true, 'a newer source revision makes host findings stale');
	const validation = diags.find(d => d.source === 'validation')!;
	assert.equal(isStaleDiagnostic({ ...validation, resourceId: 'deleted-node' }, architecture, '3'.repeat(64)), true, 'a deleted target makes the finding stale');
});

test('projectHostDiagnostics places graph diagnostics at their file and line and drops the copies a validation run repeats', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-1',
		architectureName: 'Soc',
		sourceRevision: '4'.repeat(64),
		status: 'partial',
		nodes: [
			{ id: 'law', kind: 'resource', resourceType: 'azurerm_log_analytics_workspace', name: 'soc', label: 'soc', hasSource: true, sourceFile: 'main.tf', sourceLine: 10 },
		],
		edges: [],
		diagnostics: [
			{ code: 'DUPLICATE_DECLARATION', severity: 'error', message: 'This Terraform address is declared more than once.', source: { file: 'main.tf', line: 40 } },
			{ code: 'DUPLICATE_DECLARATION', severity: 'error', message: 'This Terraform address is declared more than once.', source: { file: 'extra.tf', line: 10, column: 1 } },
		],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const run: HostValidationRun = {
		runId: 'run-2', scope: 'architecture', targetNodeId: null, capturedRevision: '4'.repeat(64), stale: false,
		outcome: 'completed_with_warnings', coverage: 'partial', coverageNotes: [],
		nodeResults: { law: { nodeId: 'law', status: 'failed', blockedBy: [], schemaCovered: true, findings: [
			{ id: 'g-1', nodeId: 'law', code: 'DUPLICATE_DECLARATION', severity: 'error', message: 'This Terraform address is declared more than once.', remediation: 'Remove the copy.' },
		] } },
	};
	const diags = projectHostDiagnostics(architecture, snapshot, run, null);
	assert.equal(diags.length, 2, 'the validation run does not count the graph diagnostics a second time');
	assert.deepEqual(diags.map(d => d.location), [{ fileName: 'main.tf', line: 40 }, { fileName: 'extra.tf', line: 10, column: 1 }]);
	assert.notEqual(diags[0].id, diags[1].id);
	assert.equal(diags.some(d => isStaleDiagnostic(d, architecture, '4'.repeat(64))), false);
});

test('historyReducer replace resets undo/redo history cleanly for live workspace loads', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-1',
		architectureName: 'Initial',
		sourceRevision: '4'.repeat(64),
		status: 'complete',
		nodes: [{ id: 'rg-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg_one', label: 'rg_one', hasSource: true }],
		edges: [],
		diagnostics: [],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	let h = createHistory(architecture);
	h = historyReducer(h, { type: 'renameArchitecture', name: 'Edited' });
	assert.equal(h.past.length, 1);

	h = historyReducer(h, { type: 'replace', architecture });
	assert.equal(h.past.length, 0);
	assert.equal(h.future.length, 0);
	assert.equal(h.present.name, 'Initial');
});

test('buildHostViewState serializes positions, mode, theme, selection, and viewports cleanly', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-1',
		architectureName: 'Persist',
		sourceRevision: '5'.repeat(64),
		status: 'complete',
		nodes: [{ id: 'rg-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg_one', label: 'rg_one', hasSource: true }],
		edges: [],
		diagnostics: [],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const state = buildHostViewState({
		architecture,
		mode: 'technical',
		theme: 'dark',
		selectedId: 'rg-1',
		focusedWorkspaceOpen: true,
		inspectorOpen: true,
		libraryOpen: false,
		viewports: { technical: { x: 10, y: 20, zoom: 1.25 }, visual: { x: 0, y: 0, zoom: 99 } },
	});
	assert.equal(state.mode, 'technical');
	assert.equal(state.theme, 'dark');
	assert.equal(state.selectedId, 'rg-1');
	assert.equal(state.focusedWorkspaceOpen, true);
	assert.equal(state.inspectorOpen, true);
	assert.equal(state.listOpen, false);
	assert.deepEqual(state.viewports.technical, { x: 10, y: 20, zoom: 1.25 });
	assert.equal(state.viewports.visual, undefined, 'out-of-bounds zoom must be omitted');
	assert.equal(typeof state.nodePositions.visual?.['rg-1']?.x, 'number');
});

test('host view state reopens a mixed drawing/resource frame after the graph renumbers its resource', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws', architectureId: 'arch', architectureName: 'Workload',
		status: 'complete', sourceRevision: '1'.repeat(64), edges: [], diagnostics: [],
		nodes: [{ id: 'old', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'main', label: 'main', hasSource: true }],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const geometry = { positions: { visual: { x: 10, y: 20 }, technical: { x: 0, y: 0 } }, width: 100, height: 80 };
	architecture.items = [
		{ ...geometry, id: 'frame', kind: 'frame', text: 'Workload', members: ['old', 'note'] },
		{ ...geometry, id: 'note', kind: 'note', text: 'Review', members: [] },
	];
	const viewState = buildHostViewState({ architecture, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false, viewports: {} });
	const reopened = projectGraphSnapshotToArchitecture({ ...snapshot, nodes: [{ ...snapshot.nodes[0], id: 'new' }] }, { viewState });
	assert.deepEqual(reopened.architecture.items.find(item => item.id === 'frame')?.members, ['new', 'note']);
});

test('resolveProviderRegions merges live Rust Stage 6 cloudRegions with fallback defaults', () => {
	const azurePayload: HostCloudRegionsPayload = {
		provider: 'azure',
		source: 'authenticatedScopeApi',
		refreshedAt: '2026-11-25T12:00:00Z',
		stale: false,
		isFallback: false,
		regions: [
			{ name: 'swedencentral', displayName: 'Sweden Central', availabilityZones: ['1', '2', '3'] },
			{ name: 'uksouth', displayName: 'UK South', availabilityZones: ['1', '2', '3'] },
		],
	};
	const regions = resolveProviderRegions('azure', { azure: azurePayload });
	assert.equal(regions[0], 'Sweden Central');
	assert.equal(regions.includes('UK South'), true);
	assert.equal(regions.filter(r => r === 'UK South').length, 1, 'no duplicate regions');
	assert.equal(regions.includes('West Europe'), false, 'an account list must not inherit offline regions');
	assert.deepEqual(resolveProviderRegions('azure', { azure: { ...azurePayload, regions: [] } }), []);
	assert.ok(resolveProviderRegions('azure', { azure: { ...azurePayload, isFallback: true } }).includes('West Europe'));

	const gcpFallback = resolveProviderRegions('gcp', { azure: azurePayload });
	assert.equal(gcpFallback.includes('europe-west2'), true);
});

test('multi-file Terraform projects preserve per-resource sourceFile and scope guarded draft save to the corresponding .tf file', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-multi',
		architectureName: 'Multi File Project',
		sourceRevision: '6'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'rg-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg_hub', label: 'rg_hub', hasSource: true, sourceFile: 'main.tf', sourceLine: 1 },
			{ id: 'vnet-1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet_hub', label: 'vnet_hub', hasSource: true, sourceFile: 'network.tf', sourceLine: 4 },
			{ id: 'vm-1', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'vm_app', label: 'vm_app', hasSource: true, sourceFile: 'compute.tf', sourceLine: 10 },
		],
		edges: [
			{ fromId: 'vnet-1', toId: 'rg-1', kind: 'reference' },
			{ fromId: 'vm-1', toId: 'rg-1', kind: 'reference' },
		],
		diagnostics: [],
	};
	const projected = projectGraphSnapshotToArchitecture(snapshot).architecture;
	// This test configures inheritance explicitly, as the form does. A summary reference alone
	// no longer invents a resource_group_name binding.
	const architecture = historyReducer(createHistory(projected), { type: 'placeResource', id: 'vnet-1', parentId: 'rg-1', mode: 'visual' }).present;
	assert.deepEqual(projectResourceFiles(architecture), ['main.tf', 'compute.tf', 'network.tf']);
	assert.equal(architecture.resources.find(r => r.id === 'vnet-1')?.sourceFile, 'network.tf');
	assert.equal(architecture.resources.find(r => r.id === 'vnet-1')?.sourceLine, 4);

	// Selecting vnet-1 defaults Save to network.tf and emits ONLY network.tf resources (preserving cross-file rg_hub reference)!
	assert.equal(defaultTargetTfFile(architecture, 'vnet-1'), 'network.tf');
	const networkPayload = buildDraftSavePayload(architecture, undefined, 'vnet-1');
	assert.equal(networkPayload.fileName, 'network.tf');
	assert.match(networkPayload.contents, /resource "azurerm_virtual_network" "vnet_hub"/);
	assert.match(networkPayload.contents, /azurerm_resource_group\.rg_hub\.name/);
	assert.doesNotMatch(networkPayload.contents, /resource "azurerm_linux_virtual_machine" "vm_app"/);

	// Selecting compute.tf emits ONLY vm_app!
	const computePayload = buildDraftSavePayload(architecture, 'compute.tf');
	assert.equal(computePayload.fileName, 'compute.tf');
	assert.match(computePayload.contents, /resource "azurerm_linux_virtual_machine" "vm_app"/);
	assert.doesNotMatch(computePayload.contents, /resource "azurerm_virtual_network" "vnet_hub"/);
});

test('focused save summary says what changes and what is kept', () => {
	assert.deepEqual(describeMerge({ updated: ['aws_vpc.main'], added: ['aws_subnet.a'], removed: [], unchanged: 1, preserved: 2, skipped: [] }), [
		'Updates aws_vpc.main',
		'Adds aws_subnet.a',
		'Keeps 3 other blocks exactly as written',
		'Comments and fields the canvas does not show are kept',
	]);
	assert.ok(describeMerge({ updated: [], added: [], removed: [], unchanged: 0, preserved: 0, skipped: [], renamed: [{ from: 'a.b', to: 'a.c' }] }).includes('Renames a.b to a.c and adds a moved block'));
	assert.deepEqual(describeMerge({ updated: [], added: [], removed: [], unchanged: 1, preserved: 0, skipped: ['a.b'] }), [
		'No changes to write',
		'Keeps 1 other block exactly as written',
		'Comments and fields the canvas does not show are kept',
		'Left alone because the address appears twice: a.b',
	]);
});

test('resource drafts for the Rust schema check keep literals and turn references into expressions', () => {
	const architecture = schemaSample();
	const schema = { kind: 'resource' as const, typeName: 'azurerm_virtual_network', providerSource: 'registry.terraform.io/hashicorp/azurerm', providerVersion: '4.0.0', description: '', docsUrl: '', exampleHcl: '', attributes: [], blocks: [], outputs: [] };
	const draft = buildResourceDraft(architecture, 'network', schema);
	assert.equal(draft?.typeName, 'azurerm_virtual_network');
	assert.deepEqual(draft?.body.attributes.address_space, { kind: 'literal', value: ['10.20.0.0/16'] });
	assert.deepEqual(draft?.body.attributes.location, { kind: 'expression', text: 'azurerm_resource_group.rg-production.location' });
	assert.equal(buildResourceDraft(architecture, 'network', { ...schema, typeName: 'azurerm_subnet' }), undefined);
	assert.equal(buildResourceDraft(architecture, 'network', undefined), undefined);

	const preview = parseSchemaPreview({ resourceId: 'network', hcl: 'resource "x" "y" {}\n', diagnostics: [{ path: 'location', message: 'Required', severity: 'error' }, { path: 1 }], hasErrors: false, providerVersion: '4.0.0' });
	assert.equal(preview?.hasErrors, true);
	assert.equal(preview?.diagnostics.length, 1);
	assert.equal(parseSchemaPreview({ resourceId: 'network', hcl: 3, diagnostics: [] }), undefined);
});

test('focused saves remove only blocks deleted or renamed on the canvas', () => {
	const architecture = schemaSample();
	const keep = architecture.resources.find(resource => resource.id === 'network')!;
	const node = (id: string, kind: string, resourceType: string | null, name: string, sourceFile = 'main.tf') => ({ id, kind, resourceType, name, label: name, hasSource: true, sourceFile });
	const snapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'f'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [
			node('network', 'resource', 'azurerm_virtual_network', keep.terraformName ?? keep.name),
			node('gone', 'resource', 'azurerm_subnet', 'old'),
			node('gone-data', 'data', 'azurerm_client_config', 'current'),
			node('gone-module', 'module', null, 'net'),
			node('other-file', 'resource', 'azurerm_subnet', 'x', 'other.tf'),
		],
	};
	assert.deepEqual(sourceChanges(architecture, snapshot, 'main.tf'), { removeAddresses: ['azurerm_subnet.old', 'data.azurerm_client_config.current', 'module.net'], renames: [] });
	const renamed = { ...architecture, resources: architecture.resources.map(resource => resource.id === 'network' ? { ...resource, terraformName: 'hub' } : resource) };
	assert.deepEqual(sourceChanges(renamed, snapshot, 'main.tf').renames, [{ from: 'azurerm_virtual_network.' + (keep.terraformName ?? keep.name), to: 'azurerm_virtual_network.hub' }]);
	assert.deepEqual(sourceChanges(architecture, null, 'main.tf'), { removeAddresses: [], renames: [] });
});

test('save payloads carry the load-time canvas text so the service applies only canvas edits', () => {
	const baseline = schemaSample();
	const edited = { ...baseline, resources: baseline.resources.map(resource => resource.id === 'network' ? { ...resource, name: resource.name + '-x' } : resource) };
	const payload = buildDraftSavePayload(edited, 'main.tf', 'network', null, baseline);
	assert.equal(typeof payload.baseContents, 'string');
	assert.notEqual(payload.baseContents, payload.contents);
	assert.equal(buildDraftSavePayload(baseline, 'main.tf', 'network', null, baseline).baseContents, undefined);
});

test('TF-02: single-file save of an emptied project file never dumps unrelated files, while an explicit new file exports the single-file configuration', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-tf02',
		architectureId: 'arch-tf02',
		architectureName: 'Split',
		sourceRevision: 'a'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'rg-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg_hub', label: 'rg_hub', hasSource: true, sourceFile: 'a.tf' },
			{ id: 'vnet-1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet_hub', label: 'vnet_hub', hasSource: true, sourceFile: 'b.tf' },
		],
		edges: [],
		diagnostics: [],
	};
	const baseline = projectGraphSnapshotToArchitecture(snapshot).architecture;
	// Move the last declaration out of a.tf into b.tf while b.tf contains vnet_hub.
	const moved = {
		...baseline,
		resources: baseline.resources.map(r => r.id === 'rg-1' ? { ...r, sourceFile: 'b.tf' } : r),
	};
	const emptiedPayload = buildDraftSavePayload(moved, 'a.tf', undefined, snapshot, baseline);
	assert.equal(emptiedPayload.fileName, 'a.tf');
	assert.equal(emptiedPayload.contents, '', 'emptied a.tf must not dump b.tf resources');
	assert.doesNotMatch(emptiedPayload.contents, /azurerm_virtual_network/);
	assert.match(emptiedPayload.baseContents ?? '', /azurerm_resource_group/);

	// Deleting the last declaration from a.tf also produces empty contents + removeAddresses for a.tf only.
	const deleted = {
		...baseline,
		resources: baseline.resources.filter(r => r.id !== 'rg-1'),
	};
	const deletedPayload = buildDraftSavePayload(deleted, 'a.tf', undefined, snapshot, baseline);
	assert.equal(deletedPayload.contents, '');
	assert.deepEqual(deletedPayload.removeAddresses, ['azurerm_resource_group.rg_hub']);

	// An explicitly chosen brand-new filename on a single-file architecture remains usable for creating a new file.
	const singleFile = schemaSample();
	const newFilePayload = buildDraftSavePayload(singleFile, 'brand-new.tf', undefined, null, null);
	assert.equal(newFilePayload.fileName, 'brand-new.tf');
	assert.match(newFilePayload.contents, /azurerm_virtual_network/);
});

test('save all sends only the files the canvas changed, including a file emptied by a move', () => {
	const baseline = schemaSample();
	const files = projectResourceFiles(baseline);
	assert.deepEqual(changedFilePayloads(baseline, null, baseline), []);
	assert.deepEqual(changedFilePayloads(baseline, null, null), []);
	const renamedVnet = { ...baseline, resources: baseline.resources.map(resource => resource.id === 'network' ? { ...resource, name: resource.name + '-x' } : resource) };
	const one = changedFilePayloads(renamedVnet, null, baseline);
	assert.equal(one.length, 1);
	assert.equal(one[0].fileName, files.length === 1 ? 'main.tf' : one[0].fileName);
	assert.notEqual(one[0].contents, one[0].baseContents);
	const moved = { ...baseline, resources: baseline.resources.map(resource => resource.id === 'network' ? { ...resource, sourceFile: 'network.tf' } : resource) };
	const both = changedFilePayloads(moved, null, baseline);
	assert.deepEqual(both.map(payload => payload.fileName).sort(), ['main.tf', 'network.tf'].sort());
	const added = both.find(payload => payload.fileName === 'network.tf')!;
	assert.equal(added.baseContents, '');
	assert.match(added.contents, /azurerm_virtual_network/);
});

test('TF-03: changedFilePayloads returns all >16 changed files and planSaveAllBatch identifies deferred files beyond the 16-file batch limit', () => {
	const baseline = schemaSample();
	const template = baseline.resources[0];
	const addedResources = Array.from({ length: 18 }, (_, index) => ({
		...template,
		id: `extra-${index + 1}`,
		name: `extra-${index + 1}`,
		terraformName: `extra_${index + 1}`,
		sourceFile: `file${String(index + 1).padStart(2, '0')}.tf`,
	}));
	const manyFiles = { ...baseline, resources: [...baseline.resources, ...addedResources] };
	const payloads = changedFilePayloads(manyFiles, null, baseline);
	assert.equal(payloads.length, 18, 'changedFilePayloads must not silently truncate past 16 files');

	const batch = planSaveAllBatch(payloads, []);
	assert.equal(batch.batchFiles.length, SAVE_ALL_BATCH_LIMIT);
	assert.deepEqual(batch.deferredFileNames, ['file17.tf', 'file18.tf']);

	// 16 changed files plus 2 missing project files (1 merging into an existing file, 1 creating versions.tf -> 17 total)
	const sixteenPayloads = payloads.slice(0, 16);
	const withProjectFiles = planSaveAllBatch(sixteenPayloads, [
		{ fileName: 'FILE01.TF', contents: '# merged into file01.tf\n' },
		{ fileName: 'versions.tf', contents: 'terraform {}\n' },
	]);
	assert.equal(withProjectFiles.batchFiles.length, 16);
	assert.match(withProjectFiles.batchFiles[0].contents, /# merged into file01\.tf/);
	assert.deepEqual(withProjectFiles.deferredFileNames, ['versions.tf']);
});

test('a save preview that changes no file already matches disk', () => {
	assert.equal(savePreviewMatchesDisk(null), false);
	assert.equal(savePreviewMatchesDisk({ files: [] }), false);
	assert.equal(savePreviewMatchesDisk({ files: [{ changed: false }, { changed: false }] }), true);
	assert.equal(savePreviewMatchesDisk({ files: [{ changed: false }, { changed: true }] }), false);
});

test('an empty save adopts a replaced canvas that still generates the same Terraform', () => {
	const checked = schemaSample();
	const replaced = { ...checked, resources: checked.resources.map(resource => ({ ...resource })) };
	assert.notEqual(replaced, checked);
	assert.equal(changedFilePayloads(replaced, null, checked).length, 0);
	assert.equal(baselineAfterEmptySavePreview(replaced, checked, null), replaced);
	assert.equal(baselineAfterEmptySavePreview(checked, checked, null), checked);
	const edited = { ...checked, resources: checked.resources.map(resource => resource.id === 'network' ? { ...resource, name: resource.name + '-x' } : resource) };
	assert.equal(baselineAfterEmptySavePreview(edited, checked, null), null);
	assert.equal(baselineAfterEmptySavePreview(replaced, null, null), null);
});

test('the canvas takes literal values from the files, forgets its own for expressions and keeps secrets', () => {
	const architecture = schemaSample();
	const network = architecture.resources.find(resource => resource.id === 'network')!;
	const name = network.terraformName ?? network.name;
	const snapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'f'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [{ id: 'network', kind: 'resource', resourceType: 'azurerm_virtual_network', name, label: name, hasSource: true, sourceFile: 'main.tf' }],
	};
	const parsed = parseResourceValues({
		sourceRevision: 'f'.repeat(64),
		resources: [{
			address: 'azurerm_virtual_network.' + name, file: 'main.tf',
			attributes: { name: { kind: 'literal', value: 'vnet-from-file' }, location: { kind: 'literal', value: 'westeurope' }, address_space: { kind: 'expression', text: 'var.space' }, secret: { kind: 'redacted' } },
			blocks: [],
		}, { bad: true }],
	});
	assert.equal(parsed?.resources.length, 1);
	const hydrated = hydrateResourceValues(architecture, snapshot, parsed!.resources);
	const next = hydrated.resources.find(resource => resource.id === 'network')!;
	assert.equal(next.name, 'vnet-from-file');
	assert.equal(next.region, 'West Europe');
	// The file sets the range with an expression: the palette's own range is not what Terraform uses.
	assert.ok(network.settings['Address space']);
	assert.deepEqual(next.settings, { ...network.settings, 'Address space': '' });
	assert.match(terraformCode({ ...hydrated }, 'network'), /address_space\s*=\s*var\.space/);
	assert.equal(hydrateResourceValues(architecture, snapshot, []), architecture);
	assert.equal(parseResourceValues({ resources: [] }), undefined);
});

test('variables declared in the files become canvas variables and var. fields become bindings', () => {
	const architecture = { ...schemaSample(), variables: [] };
	const network = architecture.resources.find(resource => resource.id === 'network')!;
	const name = network.terraformName ?? network.name;
	const snapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'f'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [{ id: 'network', kind: 'resource', resourceType: 'azurerm_virtual_network', name, label: name, hasSource: true, sourceFile: 'main.tf' }],
	};
	const parsed = parseResourceValues({
		sourceRevision: 'f'.repeat(64),
		resources: [{ address: 'azurerm_virtual_network.' + name, file: 'main.tf', attributes: { address_space: { kind: 'expression', text: 'var.space' } }, blocks: [] }],
		variables: [
			{ name: 'space', file: 'variables.tf', type: 'list(string)', description: 'Ranges', sensitive: false, default: { kind: 'literal', value: ['10.0.0.0/16'] } },
			{ name: 'key', file: 'variables.tf', sensitive: true, default: { kind: 'redacted' } },
			{ name: '../bad', file: 'variables.tf', sensitive: false },
		],
	})!;
	assert.equal(parsed.variables.length, 2);
	const hydrated = hydrateResourceValues(architecture, snapshot, parsed.resources, parsed.variables);
	assert.deepEqual(hydrated.variables?.map(item => [item.name, item.type, item.sensitive, item.defaultValue]), [['space', 'list(string)', false, ['10.0.0.0/16']], ['key', 'string', true, undefined]]);
	assert.match(codeFor(hydrated, 'network'), /address_space\s*=\s*var\.space/);
});

test('a refresh is projected from the file baseline plus resources that exist only on the canvas', () => {
	const baseline = schemaSample();
	const added = { ...baseline.resources[0], id: 'canvas-only', name: 'canvas-only' };
	const edited = { ...baseline, resources: [...baseline.resources.map(resource => ({ ...resource, name: resource.name + '-edited' })), added] };
	const previous = refreshPrevious(baseline, edited);
	assert.equal(previous.resources.length, baseline.resources.length + 1);
	assert.equal(previous.resources[0].name, baseline.resources[0].name, 'file baseline wins for known resources');
	assert.equal(previous.resources.at(-1)?.id, 'canvas-only');
	assert.equal(refreshPrevious(null, edited), edited);
});

test('saving a canvas with no architecture open sends every file it would write', () => {
	const drawn = schemaSample();
	const files = newArchitectureFiles(drawn);
	assert.deepEqual(files.map(file => [file.fileName, file.contents === terraformCode(drawn, undefined, file.fileName) && file.contents.length > 0]), files.map(file => [file.fileName, true]));
	assert.equal(files[0].fileName, 'main.tf');
});

test('a reconnect that gives the same architecture new ids keeps the canvas (template layout no longer re-arranged on save)', () => {
	const shown = { workspaceId: 'ws-1', architectureName: 'web-app' };
	assert.deepEqual([
		continuesArchitecture(shown, { workspaceId: 'ws-2', architectureName: 'web-app' }),
		continuesArchitecture(shown, { workspaceId: 'ws-2', architectureName: 'other' }),
		continuesArchitecture(shown, { workspaceId: 'ws-1', architectureName: 'web-app' }),
		continuesArchitecture(null, { workspaceId: 'ws-2', architectureName: 'web-app' }),
	], [true, false, false, false]);
});

test('after a save the saved files take the canvas version in the next baseline', () => {
	const baseline = schemaSample();
	const target = baseline.resources[0];
	const saved = { ...baseline, resources: baseline.resources.map(resource => resource.id === target.id ? { ...resource, name: 'saved-name' } : resource) };
	const file = projectResourceFiles(baseline)[0];
	assert.equal(adoptSavedFiles(baseline, saved, new Set([file])).resources.find(resource => resource.id === target.id)?.name, 'saved-name');
	assert.equal(adoptSavedFiles(baseline, saved, new Set(['other.tf'])).resources.find(resource => resource.id === target.id)?.name, target.name);
	const deleted = { ...baseline, resources: baseline.resources.filter(resource => resource.id !== target.id) };
	assert.equal(adoptSavedFiles(baseline, deleted, new Set([file])).resources.some(resource => resource.id === target.id), false);
});

test('hosted snapshot icon projection never double-prefixes catalog-icons paths', () => {
	const projected = projectGraphSnapshotToArchitecture({
		workspaceId: 'ws-icon',
		architectureId: 'arch-icon',
		architectureName: 'IconCheck',
		sourceRevision: 'a'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'kv-1', kind: 'resource', resourceType: 'azurerm_key_vault', name: 'kvmain', label: 'kvmain', hasSource: true },
		],
		edges: [],
		diagnostics: [],
	});
	const kv = projected.architecture.resources.find(r => r.id === 'kv-1');
	assert.ok(kv?.catalogue?.icon);
	assert.doesNotMatch(kv.catalogue.icon, /^catalog-icons\/catalog-icons\//);
});

test('opaque Rust node ID shifts after saving a newly added resource never cross-contaminate settings or break Terraform projection', () => {
	// Before save: 8 Azure resources assigned node-1..node-8 in BTreeMap alphabetical order.
	const beforeSnapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1',
		architectureId: 'arch-test-1',
		architectureName: 'ArchitectureTest1',
		sourceRevision: '1'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_managed_disk', name: 'managed_disk_1', label: 'managed_disk_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'network_interface_1', label: 'network_interface_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-3', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'network_interface_2', label: 'network_interface_2', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-4', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'new-group-1', label: 'new-group-1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-5', kind: 'resource', resourceType: 'azurerm_subnet', name: 'snet-applications-54d6', label: 'snet-applications-54d6', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-6', kind: 'resource', resourceType: 'azurerm_subnet_network_security_group_association', name: 'assoc_1', label: 'assoc_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-7', kind: 'resource', resourceType: 'azurerm_virtual_machine', name: 'virtual_machine_1', label: 'virtual_machine_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-8', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet-production', label: 'vnet-production', hasSource: true, sourceFile: 'architecturetest1.tf' },
		],
		edges: [
			{ fromId: 'node-8', toId: 'node-4', kind: 'reference' },
			{ fromId: 'node-5', toId: 'node-8', kind: 'reference' },
			{ fromId: 'node-2', toId: 'node-5', kind: 'reference' },
			{ fromId: 'node-7', toId: 'node-2', kind: 'reference' },
		],
		diagnostics: [],
	};

	const initial = projectGraphSnapshotToArchitecture(beforeSnapshot);
	// User repositions the VM (leaf node-7 -> shifts to node-8) before adding an Application Load Balancer and saving.
	const movedBeforeSave = {
		...initial.architecture,
		resources: initial.architecture.resources.map(r => r.id === 'node-7'
			? { ...r, positions: { visual: { x: 444, y: 555 }, technical: { x: 444, y: 555 } } }
			: r),
	};

	// After save: azurerm_application_load_balancer sorts first -> EVERY existing node shifts by +1!
	// Critically, old node-8 (azurerm_virtual_network with 'Address space') shifts to node-9,
	// while azurerm_virtual_machine (generic catalogue resource) now occupies node-8!
	const afterSnapshot: HostGraphSnapshot = {
		...beforeSnapshot,
		sourceRevision: '64d0dd12'.padEnd(64, '0'),
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_application_load_balancer', name: 'application_load_balancer_1', label: 'application_load_balancer_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_managed_disk', name: 'managed_disk_1', label: 'managed_disk_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-3', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'network_interface_1', label: 'network_interface_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-4', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'network_interface_2', label: 'network_interface_2', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-5', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'new-group-1', label: 'new-group-1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-6', kind: 'resource', resourceType: 'azurerm_subnet', name: 'snet-applications-54d6', label: 'snet-applications-54d6', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-7', kind: 'resource', resourceType: 'azurerm_subnet_network_security_group_association', name: 'assoc_1', label: 'assoc_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-8', kind: 'resource', resourceType: 'azurerm_virtual_machine', name: 'virtual_machine_1', label: 'virtual_machine_1', hasSource: true, sourceFile: 'architecturetest1.tf' },
			{ id: 'node-9', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet-production', label: 'vnet-production', hasSource: true, sourceFile: 'architecturetest1.tf' },
		],
		edges: [
			{ fromId: 'node-1', toId: 'node-5', kind: 'reference' },
			{ fromId: 'node-9', toId: 'node-5', kind: 'reference' },
			{ fromId: 'node-6', toId: 'node-9', kind: 'reference' },
			{ fromId: 'node-3', toId: 'node-6', kind: 'reference' },
			{ fromId: 'node-8', toId: 'node-3', kind: 'reference' },
		],
	};

	const refreshed = projectGraphSnapshotToArchitecture(afterSnapshot, { previousArchitecture: movedBeforeSave });
	assert.equal(refreshed.idRemap['node-8'], 'node-9', 'VNet opaque ID shift is tracked');
	assert.equal(refreshed.idRemap['node-7'], 'node-8', 'VM opaque ID shift is tracked');
	assert.equal(refreshed.idRemap['node-5'], 'node-6', 'Subnet opaque ID shift is tracked');
	assert.equal(refreshed.idRemap['node-4'], 'node-5', 'RG opaque ID shift is tracked');

	const vm = refreshed.architecture.resources.find(r => r.id === 'node-8')!;
	const vnet = refreshed.architecture.resources.find(r => r.id === 'node-9')!;
	const subnet = refreshed.architecture.resources.find(r => r.id === 'node-6')!;
	assert.equal(vm.catalogue?.type, 'azurerm_virtual_machine');
	assert.equal(vm.settings['Address space'], undefined, 'VM must never inherit VNet display setting keys');
	assert.deepEqual(vm.positions.visual, { x: 444, y: 555 }, 'VM keeps its custom position across ID shift');
	assert.equal(vnet.visualParentId, 'node-5', 'VNet visualParentId remaps to new RG node ID');
	assert.equal(subnet.visualParentId, 'node-9', 'Subnet visualParentId remaps to new VNet node ID');

	// Hydrate Terraform expression attributes (which populate terraformExtras) and project HCL:
	// previously this threw an uncaught HclError inside CodePanel render and blanked Studio!
	const hydrated = hydrateResourceValues(refreshed.architecture, afterSnapshot, [
		{
			address: 'azurerm_application_load_balancer.application_load_balancer_1',
			file: 'architecturetest1.tf',
			attributes: { resource_group_name: { kind: 'expression', text: 'azurerm_resource_group.new-group-1.name' } },
			blocks: [],
		},
		{
			address: 'azurerm_virtual_machine.virtual_machine_1',
			file: 'architecturetest1.tf',
			attributes: { resource_group_name: { kind: 'expression', text: 'azurerm_resource_group.new-group-1.name' } },
			blocks: [],
		},
	]);
	const projectedHcl = terraformCode(hydrated);
	assert.match(projectedHcl, /resource "azurerm_virtual_machine" "virtual_machine_1"/);
	assert.match(projectedHcl, /resource "azurerm_virtual_network" "vnet-production"/);
	assert.doesNotMatch(projectedHcl, /"Address space"/);
});

test('terraformCode does not throw when a generic resource has a spaced setting key alongside terraformExtras', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-safe',
		architectureId: 'arch-safe',
		architectureName: 'SafeHcl',
		sourceRevision: 'c'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_virtual_machine', name: 'vm_1', label: 'vm_1', hasSource: true },
		],
		edges: [],
		diagnostics: [],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const corrupted = {
		...architecture,
		resources: architecture.resources.map(r => ({
			...r,
			settings: { ...r.settings, 'Address space': '10.0.0.0/16' },
			terraformExtras: { attrs: { resource_group_name: { $expr: 'azurerm_resource_group.rg.name' } }, blocks: [] },
		})),
	};
	assert.doesNotThrow(() => terraformCode(corrupted));
	const hcl = terraformCode(corrupted);
	assert.match(hcl, /resource "azurerm_virtual_machine" "vm_1"/);
});

test('a type in the bundled icon map is projected with that icon and does not stay on the neutral fallback', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-seed', architectureId: 'arch-seed', architectureName: 'Seed', sourceRevision: '8'.repeat(64), status: 'complete', edges: [], diagnostics: [],
		nodes: [
			{ id: 'vault', kind: 'resource', resourceType: 'azurerm_key_vault', name: 'vault', label: 'vault', hasSource: true },
			{ id: 'key', kind: 'resource', resourceType: 'aws_kms_key', name: 'key', label: 'key', hasSource: true },
		],
	};
	const resources = projectGraphSnapshotToArchitecture(snapshot).architecture.resources;
	const vault = resources.find(resource => resource.id === 'vault')!;
	const key = resources.find(resource => resource.id === 'key')!;
	assert.equal(catalogueIconFor('azurerm_key_vault'), 'catalog-icons/azure/azure-key-vaults.svg');
	assert.equal(catalogueIconFor('aws_kms_key'), 'catalog-icons/aws/aws-key-management-service.svg');
	assert.equal(vault.catalogue?.icon, catalogueIconFor('azurerm_key_vault'));
	assert.equal(key.catalogue?.icon, catalogueIconFor('aws_kms_key'));
	assert.notEqual(vault.catalogue?.iconMatch, 'fallback');
	assert.notEqual(key.catalogue?.iconMatch, 'fallback');
	assert.equal(resourceDefinition(vault).icon, vault.catalogue?.icon);
	assert.equal(resourceDefinition(key).icon, key.catalogue?.icon);
});

test('uncatalogued resources keep their Library icon through reload, and placeholders pick up the catalogue icon', async () => {
	const { registerCatalogueIcons } = await import('./coreIcons.ts');
	const { withCatalogueIcons } = await import('./catalogue.ts');
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-icons', architectureId: 'arch-icons', architectureName: 'Icons', sourceRevision: '7'.repeat(64), status: 'complete', edges: [], diagnostics: [],
		nodes: [
			{ id: 'vm-legacy', kind: 'resource', resourceType: 'azurerm_virtual_machine', name: 'vm_legacy', label: 'vm_legacy', hasSource: true },
			{ id: 'aks', kind: 'resource', resourceType: 'azurerm_kubernetes_cluster', name: 'aks', label: 'aks', hasSource: true },
		],
	};
	const first = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const vm = first.resources.find(resource => resource.id === 'vm-legacy')!;
	// The Library placed it with its own icon; a reload must not reset it to the resource-group placeholder.
	const placed = { ...first, resources: first.resources.map(resource => resource.id === vm.id ? { ...resource, catalogue: { ...resource.catalogue!, icon: 'catalog-icons/azure/azure-virtual-machine.svg' } } : resource) };
	const reloaded = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: placed }).architecture;
	assert.equal(reloaded.resources.find(resource => resource.id === vm.id)?.catalogue?.icon, 'catalog-icons/azure/azure-virtual-machine.svg');
	// A resource that only has the placeholder gets its catalogue icon once that catalogue has loaded.
	const aks = reloaded.resources.find(resource => resource.id === 'aks')!;
	if (aks.catalogue?.icon.endsWith('azure-resource-groups.svg')) {
		registerCatalogueIcons([{ type: 'azurerm_kubernetes_cluster', icon: 'catalog-icons/azure/azure-kubernetes-services.svg' }]);
		assert.equal(withCatalogueIcons(reloaded).resources.find(resource => resource.id === 'aks')?.catalogue?.icon, 'catalog-icons/azure/azure-kubernetes-services.svg');
	}
	const staleIcon = { ...reloaded, resources: reloaded.resources.map(resource => resource.id === vm.id ? { ...resource, catalogue: { ...resource.catalogue!, icon: 'catalog-icons/azure/removed-virtual-machine.svg' } } : resource) };
	registerCatalogueIcons([{ type: 'azurerm_virtual_machine', icon: 'catalog-icons/azure/azure-virtual-machine.svg' }]);
	assert.equal(withCatalogueIcons(staleIcon).resources.find(resource => resource.id === vm.id)?.catalogue?.icon, 'catalog-icons/azure/azure-virtual-machine.svg', 'current catalogue metadata repairs a stale saved icon path');
	assert.equal(withCatalogueIcons(withCatalogueIcons(reloaded)), withCatalogueIcons(reloaded), 'idempotent');

	// Reopening the project (no previous model in memory) restores icon choices from the saved view state.
	const chosen = { ...placed, resources: placed.resources.map(resource => resource.id === 'aks' ? { ...resource, iconSize: 72, iconOverride: { provider: 'azure' as const, icon: 'catalog-icons/azure/azure-container-instances.svg', label: 'Container instances' } } : resource) };
	const viewState = buildHostViewState({ architecture: chosen, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: true, libraryOpen: true });
	const reopened = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	assert.equal(reopened.resources.find(resource => resource.id === vm.id)?.catalogue?.icon, 'catalog-icons/azure/azure-virtual-machine.svg');
	const reopenedAks = reopened.resources.find(resource => resource.id === 'aks')!;
	assert.equal(reopenedAks.iconSize, 72);
	assert.deepEqual(reopenedAks.iconOverride, { provider: 'azure', icon: 'catalog-icons/azure/azure-container-instances.svg', label: 'Container instances' });
});

test('an attribute or variable deleted in a code editor leaves the canvas after the refresh', () => {
	const rev = (c: string) => c.repeat(64);
	const snapshot = (revision: string) => ({ workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: revision, status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [{ id: 'n1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet', label: 'vnet', hasSource: true, sourceFile: 'main.tf' }] });
	const values = (revision: string, extra: Record<string, unknown>, variables: unknown[]) => parseResourceValues({ sourceRevision: revision, variables, resources: [{ address: 'azurerm_virtual_network.vnet', file: 'main.tf', attributes: { name: { kind: 'literal', value: 'vnet-a' }, location: { kind: 'literal', value: 'westeurope' }, ...extra }, blocks: [] }] })!;
	const first = snapshot(rev('a'));
	const projected = projectGraphSnapshotToArchitecture(first, {}).architecture;
	const read1 = values(rev('a'), { dns_servers: { kind: 'literal', value: ['1.1.1.1'] } }, [
		{ name: 'space', file: 'variables.tf', type: 'string', description: 'Old', sensitive: false, default: { kind: 'literal', value: 'x' } },
		{ name: 'gone', file: 'variables.tf', sensitive: false },
	]);
	const base1 = hydrateResourceValues(projected, first, read1.resources, read1.variables);
	assert.match(codeFor(base1, base1.resources[0].id), /dns_servers/);
	let history = historyReducer(createHistory(projected), { type: 'rebase', architecture: base1, base: projected });
	// The user deletes dns_servers and the `gone` variable in the .tf files and edits `space`.
	const second = snapshot(rev('b'));
	const refreshed = projectGraphSnapshotToArchitecture(second, { previousArchitecture: refreshPrevious(base1, history.present) }).architecture;
	history = historyReducer(history, { type: 'rebase', architecture: refreshed, base: base1 });
	const read2 = values(rev('b'), {}, [{ name: 'space', file: 'variables.tf', type: 'number', description: 'New', sensitive: true, default: { kind: 'literal', value: 3 } }]);
	const base2 = hydrateResourceValues(refreshed, second, read2.resources, read2.variables, read1);
	history = historyReducer(history, { type: 'rebase', architecture: base2, base: refreshed });
	assert.doesNotMatch(codeFor(history.present, history.present.resources[0].id), /dns_servers/);
	assert.deepEqual(history.present.variables?.map(item => [item.name, item.type, item.description, item.sensitive, item.defaultValue]), [['space', 'number', 'New', true, 3]]);
	// Without the previous read nothing is removed: a first read never deletes canvas values.
	assert.match(codeFor(hydrateResourceValues(refreshed, second, read2.resources, read2.variables), refreshed.resources[0].id), /dns_servers/);
});

test('a resource placed from the palette keeps its icon, place and links after its first save', () => {
	const vmIcon = 'catalog-icons/azure/azure-virtual-machine.svg';
	const previous: Architecture = {
		name: 'Hub',
		resources: [
			{ id: 'canvas-rg', kind: 'group', provider: 'azure', name: 'hub_rg', terraformName: 'hub_rg', region: 'UK South', settings: {}, blocks: [], positions: { visual: { x: 40, y: 40 }, technical: { x: 40, y: 40 } } },
			{
				id: 'canvas-vm', kind: 'generic', provider: 'azure', name: 'vm_1', terraformName: 'vm_1', region: 'UK South', settings: {}, blocks: [], iconKind: 'compute', iconSize: 64,
				catalogue: { type: 'azurerm_virtual_machine', label: 'Virtual Machine', service: 'Compute', category: 'Compute', icon: vmIcon, fields: [], iconMatch: 'type' },
				positions: { visual: { x: 900, y: 300 }, technical: { x: 900, y: 300 } },
			},
		],
		items: [],
		connections: [{ id: 'drawn-1', source: { kind: 'element', elementId: 'canvas-vm' }, target: { kind: 'element', elementId: 'canvas-rg' } }],
		groups: [{ id: 'g1', label: 'Pair', members: ['canvas-vm', 'canvas-rg'] }],
	};
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Hub', sourceRevision: '2'.repeat(64), status: 'complete',
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'hub_rg', label: 'hub_rg', hasSource: true },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_unknown_resource', name: 'peer_1', label: 'peer_1', hasSource: true },
			{ id: 'node-3', kind: 'resource', resourceType: 'azurerm_virtual_machine', name: 'vm_1', label: 'vm_1', hasSource: true },
		],
		edges: [],
		diagnostics: [],
	};
	const projected = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: previous });
	const byId = new Map(projected.architecture.resources.map(resource => [resource.id, resource]));
	assert.deepEqual(projected.idRemap, { 'canvas-rg': 'node-1', 'canvas-vm': 'node-3' });
	const vm = byId.get('node-3');
	assert.equal(vm?.catalogue?.icon, vmIcon);
	assert.equal(vm?.iconKind, 'compute');
	assert.equal(vm?.iconSize, 64);
	assert.deepEqual(vm?.positions.visual, { x: 900, y: 300 });
	const drawn = projected.architecture.connections.find(connection => connection.id === 'drawn-1');
	assert.deepEqual(drawn?.source, { kind: 'element', elementId: 'node-3' });
	assert.deepEqual(drawn?.target, { kind: 'element', elementId: 'node-1' });
	assert.deepEqual(projected.architecture.groups?.[0]?.members, ['node-3', 'node-1']);

	// A type no loaded catalogue knows yet gets a neutral icon, never the resource group one,
	// and shows the palette icon once the provider catalogue has loaded.
	const peering = byId.get('node-2')!;
	assert.equal(peering.catalogue?.iconMatch, 'fallback');
	assert.notEqual(peering.catalogue?.icon, 'azure-resource-groups.svg');
	assert.equal(peering.catalogue?.icon, FALLBACK_ICONS.azure);
	recordCatalogueIcons([{ type: 'azurerm_unknown_resource', icon: 'catalog-icons/azure/azure-virtual-networks.svg' }]);
	assert.equal(resourceDefinition(peering).icon, 'catalog-icons/azure/azure-virtual-networks.svg');
});

test('node ids that shift after a save do not swap one resource for another', () => {
	const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
	const previous: Architecture = {
		name: 'Net',
		resources: [
			{ id: 'node-1', kind: 'network', provider: 'azure', name: 'core', terraformName: 'core', region: 'UK South', settings: {}, blocks: [], positions: at(10, 10) },
			{ id: 'node-2', kind: 'subnet', provider: 'azure', name: 'app', terraformName: 'app', region: 'UK South', settings: {}, blocks: [], positions: at(500, 500) },
		],
		items: [],
		connections: [],
	};
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Net', sourceRevision: '3'.repeat(64), status: 'complete',
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'added', label: 'added', hasSource: true },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'core', label: 'core', hasSource: true },
			{ id: 'node-3', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app', hasSource: true },
		],
		edges: [],
		diagnostics: [],
	};
	const projected = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: previous });
	const byId = new Map(projected.architecture.resources.map(resource => [resource.id, resource]));
	assert.equal(byId.get('node-1')?.kind, 'group');
	assert.deepEqual(byId.get('node-2')?.positions.visual, { x: 10, y: 10 });
	assert.deepEqual(byId.get('node-3')?.positions.visual, { x: 500, y: 500 });

	// A block renamed in the file keeps its place: same id, same type, new name.
	const renamed = projectGraphSnapshotToArchitecture({
		...snapshot,
		nodes: [{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'core_renamed', label: 'core_renamed', hasSource: true }],
	}, { previousArchitecture: previous });
	assert.deepEqual(renamed.architecture.resources[0]?.positions.visual, { x: 10, y: 10 });
});

test('a template added to an open architecture sits beside the icons already on the canvas', () => {
	const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
	const names = ['sa_a', 'sa_b', 'sa_c', 'sa_d'];
	const opened = projectGraphSnapshotToArchitecture({
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Hub', sourceRevision: '4'.repeat(64), status: 'complete', diagnostics: [], edges: [],
		nodes: names.map(name => ({ id: name, kind: 'resource' as const, resourceType: 'azurerm_storage_account', name, label: name, hasSource: true })),
	}).architecture;
	// Design mode draws these as a tight icon cluster. A card-width row would still walk every one.
	const packed: Architecture = {
		...opened,
		resources: opened.resources.map((resource, index) => ({
			...resource,
			positions: at(80 + (index % 2) * 160, 90 + Math.floor(index / 2) * 150),
		})),
	};
	const added = projectGraphSnapshotToArchitecture({
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Hub', sourceRevision: '5'.repeat(64), status: 'complete', diagnostics: [], edges: [],
		nodes: [
			...names.map(name => ({ id: name, kind: 'resource' as const, resourceType: 'azurerm_storage_account', name, label: name, hasSource: true })),
			{ id: 'sa_new', kind: 'resource' as const, resourceType: 'azurerm_storage_account', name: 'sa_new', label: 'sa_new', hasSource: true },
		],
	}, { previousArchitecture: packed }).architecture;
	for (const name of names) {
		const before = packed.resources.find(resource => resource.id === name)!;
		const after = added.resources.find(resource => resource.id === name)!;
		assert.deepEqual(after.positions.visual, before.positions.visual, name + ' stays where the canvas had it');
	}
	const fresh = added.resources.find(resource => resource.id === 'sa_new')!;
	const right = Math.max(...packed.resources.map(resource => resource.positions.visual.x + resourceIconSize(resource)));
	const top = Math.min(...packed.resources.map(resource => resource.positions.visual.y));
	const gap = fresh.positions.visual.x - right;
	assert.ok(gap > 40 && gap < 400, 'new template is ' + gap + 'px to the right of the existing icons');
	assert.ok(Math.abs(fresh.positions.visual.y - top) < 80, 'new template lines up with the top of the existing diagram');
});

test('a template resource nested in an existing container sits next to that container\'s icons', () => {
	const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
	const base = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Hub', sourceRevision: '6'.repeat(64), status: 'complete' as const, diagnostics: [],
		nodes: [
			{ id: 'rg-1', kind: 'resource' as const, resourceType: 'azurerm_resource_group', name: 'rg_hub', label: 'rg_hub', hasSource: true },
			{ id: 'sa-1', kind: 'resource' as const, resourceType: 'azurerm_storage_account', name: 'sa_app', label: 'sa_app', hasSource: true },
		],
		edges: [{ fromId: 'sa-1', toId: 'rg-1', kind: 'reference' as const }],
	};
	const opened = projectGraphSnapshotToArchitecture(base).architecture;
	const placed: Architecture = {
		...opened,
		resources: opened.resources.map(resource => resource.id === 'rg-1'
			? { ...resource, positions: at(500, 200), containerSize: { width: 420, height: 320 } }
			: { ...resource, positions: at(560, 300) }),
	};
	const added = projectGraphSnapshotToArchitecture({
		...base,
		sourceRevision: '7'.repeat(64),
		nodes: [...base.nodes, { id: 'sa-2', kind: 'resource' as const, resourceType: 'azurerm_storage_account', name: 'sa_new', label: 'sa_new', hasSource: true }],
		edges: [...base.edges, { fromId: 'sa-2', toId: 'rg-1', kind: 'reference' as const }],
	}, { previousArchitecture: placed }).architecture;
	const kept = added.resources.find(resource => resource.id === 'sa-1')!;
	const fresh = added.resources.find(resource => resource.id === 'sa-2')!;
	const group = added.resources.find(resource => resource.id === 'rg-1')!;
	assert.equal(fresh.visualParentId, 'rg-1');
	assert.deepEqual(kept.positions.visual, { x: 560, y: 300 });
	assert.equal(group.positions.visual.x, 500);
	assert.equal(group.positions.visual.y, 200);
	// More of the same goes under what is there, in the same column.
	const gap = fresh.positions.visual.y - (kept.positions.visual.y + resourceIconSize(kept));
	assert.ok(gap > 40 && gap < 200, 'nested template resource is ' + gap + 'px from the icon already in the container');
	assert.equal(fresh.positions.visual.x, kept.positions.visual.x);
});

test('more machines in a subnet stand under the first, each in the column of its kind', () => {
	const node = (id: string, resourceType: string) => ({ id, kind: 'resource' as const, resourceType, name: id, label: id, hasSource: true });
	const edge = (fromId: string, toId: string) => ({ fromId, toId, kind: 'reference' as const });
	const base = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Hub', sourceRevision: '6'.repeat(64), status: 'complete' as const, diagnostics: [],
		nodes: [node('rg', 'azurerm_resource_group'), node('net', 'azurerm_virtual_network'), node('app', 'azurerm_subnet'), node('nic', 'azurerm_network_interface'), node('vm', 'azurerm_linux_virtual_machine')],
		edges: [edge('rg', 'net'), edge('net', 'app'), edge('app', 'nic'), edge('nic', 'vm')],
	};
	let now = projectGraphSnapshotToArchitecture(base).architecture; let graph = base;
	const place = (id: string) => now.resources.find(resource => resource.id === id)!.positions.visual;
	const first = { nic: place('nic'), vm: place('vm') };
	for (const at of [2, 3]) {
		graph = { ...graph, nodes: [...graph.nodes, node(`nic${at}`, 'azurerm_network_interface'), node(`vm${at}`, 'azurerm_linux_virtual_machine')], edges: [...graph.edges, edge('app', `nic${at}`), edge(`nic${at}`, `vm${at}`)] };
		now = projectGraphSnapshotToArchitecture(graph, { previousArchitecture: now }).architecture;
	}
	assert.deepEqual([place('nic2').x, place('nic3').x, place('vm2').x, place('vm3').x], [first.nic.x, first.nic.x, first.vm.x, first.vm.x]);
	assert.ok(first.vm.y < place('vm2').y && place('vm2').y < place('vm3').y); assert.deepEqual(boardProblems(now), []); assert.deepEqual([place('nic'), place('vm')], [first.nic, first.vm]);
	// The preview shows it in the same place, with the boxes that grow.
	const drawing = draftDrawing([{ address: 'azurerm_network_interface.nic4', dependsOn: ['azurerm_subnet.app'] }], now);
	assert.deepEqual(drawing.grown.map(box => box.address), ['azurerm_resource_group.rg', 'azurerm_virtual_network.net', 'azurerm_subnet.app']);
});

test('saved visual boxes and parent overrides reload by address after graph ids change', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Policy', sourceRevision: '9'.repeat(64), status: 'complete', diagnostics: [], edges: [],
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_firewall_policy', name: 'hub', label: 'hub', hasSource: true },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_firewall_policy_rule_collection_group', name: 'rules', label: 'rules', hasSource: true },
		],
	};
	const original = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const architecture: Architecture = { ...original, resources: [
		{ ...original.resources[0], visualParentId: null, containerSize: { width: 400, height: 300 }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } },
		{ ...original.resources[1], visualParentId: 'node-1', positions: { visual: { x: 100, y: 100 }, technical: { x: 100, y: 100 } } },
	] };
	const viewState = buildHostViewState({ architecture, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
	const restored = projectGraphSnapshotToArchitecture({ ...snapshot, nodes: snapshot.nodes.map((node, i) => ({ ...node, id: 'new-' + i })) }, { viewState }).architecture;
	assert.deepEqual(restored.resources[0].containerSize, { width: 400, height: 300 });
	assert.equal(restored.resources[0].visualParentId, null);
	assert.equal(restored.resources[1].visualParentId, 'new-0');
	assert.equal(restored.resources[1].parentId, undefined);
	assert.equal(visualAncestors(restored, restored.resources[1])[0]?.id, 'new-0');
	assert.deepEqual(restored.resources[1].positions, architecture.resources[1].positions);
});

test('a subnet nested by its Terraform parent stays in its VNet after reopen without reference edges', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Net', sourceRevision: '7'.repeat(64), status: 'complete', diagnostics: [], edges: [],
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'rg', label: 'rg', hasSource: true },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet', label: 'vnet', hasSource: true },
			{ id: 'node-3', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app', hasSource: true },
		],
	};
	const original = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const architecture: Architecture = { ...original, resources: [
		{ ...original.resources[0], containerSize: { width: 700, height: 500 }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } },
		{ ...original.resources[1], parentId: 'node-1', containerSize: { width: 500, height: 300 }, positions: { visual: { x: 40, y: 60 }, technical: { x: 40, y: 60 } } },
		{ ...original.resources[2], parentId: 'node-2', positions: { visual: { x: 80, y: 120 }, technical: { x: 80, y: 120 } } },
	] };
	const viewState = buildHostViewState({ architecture, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
	const restored = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	const byName = new Map(restored.resources.map(resource => [resource.name, resource]));
	assert.equal(visualAncestors(restored, byName.get('app')!)[0]?.id, 'node-2');
	assert.equal(visualAncestors(restored, byName.get('vnet')!)[0]?.id, 'node-1');
});

test('reopening a saved layout never rearranges it, even a template-origin one', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-layout', architectureId: 'arch-layout', architectureName: 'Legacy layout', sourceRevision: '8'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'rg', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'main', label: 'main', hasSource: true },
			{ id: 'vnet', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'main', label: 'main', hasSource: true },
			{ id: 'subnet', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app', hasSource: true },
			{ id: 'vm', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'app', label: 'app', hasSource: true },
		],
		edges: [
			{ fromId: 'vnet', toId: 'rg', kind: 'reference' },
			{ fromId: 'subnet', toId: 'vnet', kind: 'reference' },
			{ fromId: 'vm', toId: 'subnet', kind: 'reference' },
		],
	};
	const original = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const positions = [{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 80 }, { x: 900, y: 700 }];
	const stale = {
		...original,
		// Q21: only a template-origin saved layout is eligible for auto-repair on reopen.
		layoutOrigin: 'template' as const,
		resources: original.resources.map((resource, index) => ({
			...resource,
			positions: { visual: positions[index], technical: positions[index] },
			...(index < 3 ? { containerSize: { width: 220, height: 160 } } : {}),
			...(resource.id === 'vm' ? { visualParentId: 'rg' } : {}),
		})),
	};
	const viewState = buildHostViewState({ architecture: stale, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
	const restored = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	assert.equal(restored.resources.find(resource => resource.id === 'vm')?.visualParentId, 'rg');
	assert.deepEqual(restored.resources.find(resource => resource.id === 'vm')!.positions.visual, positions[3]);
	for (const savedDrawing of [
		{ frames: [{ id: 'frame', title: 'Workload', x: 800, y: 600, width: 400, height: 300 }] },
		{ annotations: [{ id: 'note', text: 'Review this workload', x: 900, y: 800 }] },
	]) {
		const annotated = projectGraphSnapshotToArchitecture(snapshot, { viewState: { ...viewState, ...savedDrawing } }).architecture;
		assert.deepEqual(annotated.resources.find(resource => resource.id === 'vm')!.positions.visual, positions[3], 'saved drawing coordinates must not be detached from their resources by automatic layout');
	}
	const partial = projectGraphSnapshotToArchitecture({ ...snapshot, status: 'partial' }, { viewState }).architecture;
	assert.deepEqual(partial.resources.find(resource => resource.id === 'vm')!.positions.visual, positions[3], 'an incomplete graph cannot justify replacing saved positions');
});

test('Q21: reopening a user-arranged or unmarked layout never auto-reorders it', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-layout', architectureId: 'arch-layout', architectureName: 'User layout', sourceRevision: '9'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'rg', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'main', label: 'main', hasSource: true },
			{ id: 'vnet', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'main', label: 'main', hasSource: true },
			{ id: 'subnet', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app', hasSource: true },
			{ id: 'vm', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'app', label: 'app', hasSource: true },
		],
		edges: [
			{ fromId: 'vnet', toId: 'rg', kind: 'reference' },
			{ fromId: 'subnet', toId: 'vnet', kind: 'reference' },
			{ fromId: 'vm', toId: 'subnet', kind: 'reference' },
		],
	};
	const original = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const positions = [{ x: 0, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 80 }, { x: 900, y: 700 }];
	for (const layoutOrigin of ['user', undefined] as const) {
		const arranged: Architecture = {
			...original,
			...(layoutOrigin ? { layoutOrigin } : {}),
			resources: original.resources.map((resource, index) => ({
				...resource,
				positions: { visual: positions[index], technical: positions[index] },
				...(index < 3 ? { containerSize: { width: 220, height: 160 } } : {}),
				...(resource.id === 'vm' ? { visualParentId: 'rg' } : {}),
			})),
		};
		const viewState = buildHostViewState({ architecture: arranged, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
		const restored = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
		assert.equal(restored.resources.find(resource => resource.id === 'vm')?.visualParentId, 'rg', `layoutOrigin=${layoutOrigin} is not repaired`);
		assert.deepEqual(restored.resources.find(resource => resource.id === 'vm')!.positions.visual, positions[3], `layoutOrigin=${layoutOrigin} keeps its saved position`);
	}
});

test('Kubernetes namespace boxes follow metadata and stay within the same provider configuration', () => {
	const definitions = [
		['ns', 'kubernetes_namespace_v1', 'apps'], ['other', 'kubernetes_namespace', 'apps'],
		['deploy', 'kubernetes_deployment_v1', 'api'], ['service', 'kubernetes_service_v1', 'api'],
		['config', 'kubernetes_config_map_v1', 'config'], ['cluster-role', 'kubernetes_cluster_role_binding_v1', 'admin'],
		['unrelated', 'kubernetes_deployment_v1', 'other'], ['mismatch', 'kubernetes_service_v1', 'mismatch'],
	];
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'Kubernetes', sourceRevision: '3'.repeat(64), status: 'complete', diagnostics: [],
		nodes: definitions.map(([id, resourceType, name]) => ({ id, resourceType, name, kind: 'resource', label: name, hasSource: true })),
		edges: ['deploy', 'cluster-role', 'unrelated', 'mismatch'].map(fromId => ({ fromId, toId: 'ns', kind: 'reference' })),
	};
	const initial = projectGraphSnapshotToArchitecture(snapshot).architecture;
	assert.ok(isResourceContainer(initial.resources[0]));
	assert.ok(isResourceContainer(initial.resources[1]));
	assert.equal(initial.resources.find(resource => resource.id === 'unrelated')?.visualParentId, undefined);
	const literal = (value: string) => ({ kind: 'literal' as const, value });
	const expression = (text: string) => ({ kind: 'expression' as const, text });
	const values = parseResourceValues({ sourceRevision: snapshot.sourceRevision, resources: [
		{ address: 'kubernetes_namespace_v1.apps', file: 'main.tf', blocks: [{ name: 'metadata', attributes: { name: literal('apps') } }] },
		{ address: 'kubernetes_namespace.apps', file: 'main.tf', attributes: { provider: expression('kubernetes.secondary') }, blocks: [{ name: 'metadata', attributes: { name: literal('apps') } }] },
		{ address: 'kubernetes_deployment_v1.api', file: 'main.tf', blocks: [{ name: 'metadata', attributes: { namespace: expression('kubernetes_namespace_v1.apps.metadata[0].name') } }] },
		{ address: 'kubernetes_service_v1.api', file: 'main.tf', attributes: { provider: expression('kubernetes.secondary') }, blocks: [{ name: 'metadata', attributes: { namespace: literal('apps') } }] },
		{ address: 'kubernetes_config_map_v1.config', file: 'main.tf', blocks: [{ name: 'metadata', attributes: { namespace: literal('apps') } }] },
		{ address: 'kubernetes_cluster_role_binding_v1.admin', file: 'main.tf', blocks: [{ name: 'metadata', attributes: { namespace: literal('apps') } }] },
		{ address: 'kubernetes_deployment_v1.other', file: 'main.tf', blocks: [{ name: 'metadata', attributes: { namespace: literal('other') } }] },
		{ address: 'kubernetes_service_v1.mismatch', file: 'main.tf', attributes: { provider: expression('kubernetes.secondary') }, blocks: [{ name: 'metadata', attributes: { namespace: expression('kubernetes_namespace_v1.apps.metadata.0.name') } }] },
	] })!.resources;
	const placed = hydrateResourceValues(initial, snapshot, values);
	const resource = (id: string) => placed.resources.find(item => item.id === id)!;
	assert.equal(resource('deploy').catalogue?.icon, 'icon-library/thesvg/k8s-deployment.svg');
	assert.equal(resource('ns').catalogue?.icon, 'icon-library/thesvg/k8s-namespace.svg');
	assert.equal(resource('deploy').visualParentId, 'ns');
	assert.equal(resource('service').visualParentId, 'other');
	assert.equal(resource('config').visualParentId, 'ns');
	assert.equal(resource('deploy').parentId, undefined);
	for (const id of ['cluster-role', 'unrelated', 'mismatch']) { assert.equal(resource(id).visualParentId, undefined, id); }
	const box = resource('ns');
	const child = resource('deploy');
	assert.ok(child.positions.visual.x >= box.positions.visual.x);
	assert.ok(child.positions.visual.y + 48 <= box.positions.visual.y + box.containerSize!.height);
	const explicit = { ...initial, resources: initial.resources.map(item => item.id === 'deploy' ? { ...item, visualParentId: null } : item) };
	assert.equal(hydrateResourceValues(explicit, snapshot, values).resources.find(item => item.id === 'deploy')?.visualParentId, null);
});

test('the first resources of a new architecture go into main.tf, not a file named after it', () => {
	assert.equal(defaultTargetTfFile({ name: 'projectone', resources: [], items: [], connections: [] }), 'main.tf');
});

test('Q: a subnet whose VNet parent id went stale after reload is re-nested, not dropped to top level', () => {
	// The subnet was inside the VNet, but a reload renumbered the VNet's opaque id and the saved
	// appearance still points at the old one. Edge-based detection cannot help (the vnet link is a
	// literal name). The schema makes the VNet the subnet's authoritative container, so recovery
	// re-nests it instead of leaving it outside.
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-contain', architectureId: 'arch-contain', architectureName: 'Contain',
		sourceRevision: 'c'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'vnet', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'hub', label: 'hub', hasSource: true },
			{ id: 'subnet', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'app', hasSource: true },
		],
		edges: [], // no reference edge: the subnet's vnet link is a literal name
	};
	// The saved view state places the subnet in the VNet, but under the VNet's OLD id 'vnet-old'.
	const staleViewState = buildHostViewState({
		architecture: {
			name: 'Contain', resources: [
				{ ...projectGraphSnapshotToArchitecture(snapshot).architecture.resources[0], id: 'vnet-old', visualParentId: null, containerSize: { width: 400, height: 300 }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } },
				{ ...projectGraphSnapshotToArchitecture(snapshot).architecture.resources[1], visualParentId: 'vnet-old', positions: { visual: { x: 100, y: 100 }, technical: { x: 100, y: 100 } } },
			], items: [], connections: [],
		},
		mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false,
	});
	const projected = projectGraphSnapshotToArchitecture(snapshot, { viewState: staleViewState }).architecture;
	const subnet = projected.resources.find(resource => resource.id === 'subnet')!;
	const vnet = projected.resources.find(resource => resource.id === 'vnet')!;
	assert.equal(subnet.visualParentId, 'vnet', 'the schema-authoritative VNet container recovers the subnet');
	assert.equal(visualAncestors(projected, subnet)[0]?.id, 'vnet');
	assert.ok(subnet.positions.visual.x >= vnet.positions.visual.x, 'subnet x is within the VNet box');
	assert.ok(subnet.positions.visual.y >= vnet.positions.visual.y, 'subnet y is within the VNet box');
});

test('data sources preserve blockKind, stay leaf nodes, match across refreshes, and project as data blocks', () => {
	const first: HostGraphSnapshot = {
		workspaceId: 'ws-data', architectureId: 'arch-data', architectureName: 'Data',
		sourceRevision: 'd'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'node-1', kind: 'data', resourceType: 'azurerm_resource_group', name: 'existing', label: 'existing', hasSource: true, sourceFile: 'main.tf' },
			{ id: 'node-2', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'existing', label: 'existing', hasSource: true, sourceFile: 'main.tf' },
		],
		edges: [],
	};
	const initial = projectGraphSnapshotToArchitecture(first).architecture;
	const dataRg = initial.resources.find(r => r.id === 'node-1')!;
	const managedRg = initial.resources.find(r => r.id === 'node-2')!;

	assert.equal(dataRg.blockKind, 'data');
	assert.equal(dataRg.kind, 'generic');
	assert.equal(isResourceContainer(dataRg), false, 'data source must not become a container group');
	assert.equal(managedRg.blockKind, undefined);
	assert.equal(managedRg.kind, 'group');
	assert.equal(isResourceContainer(managedRg), true);

	const hcl = terraformCode(initial);
	assert.match(hcl, /data "azurerm_resource_group" "existing" \{/);
	assert.match(hcl, /resource "azurerm_resource_group" "existing" \{/);

	// Refresh where opaque IDs swap: data source must still match its previous position & identity.
	const movedData = {
		...initial,
		resources: initial.resources.map(r => r.id === 'node-1'
			? { ...r, positions: { visual: { x: 640, y: 320 }, technical: { x: 640, y: 320 } } }
			: r),
	};
	const second: HostGraphSnapshot = {
		...first,
		sourceRevision: 'e'.repeat(64),
		nodes: [
			{ id: 'node-1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'existing', label: 'existing', hasSource: true, sourceFile: 'main.tf' },
			{ id: 'node-2', kind: 'data', resourceType: 'azurerm_resource_group', name: 'existing', label: 'existing', hasSource: true, sourceFile: 'main.tf' },
		],
	};
	const refreshed = projectGraphSnapshotToArchitecture(second, { previousArchitecture: movedData });
	const refreshedData = refreshed.architecture.resources.find(r => r.id === 'node-2')!;
	assert.equal(refreshedData.blockKind, 'data');
	assert.deepEqual(refreshedData.positions.visual, { x: 640, y: 320 });
	assert.equal(refreshed.idRemap['node-1'], 'node-2');
	assert.equal(refreshed.idRemap['node-2'], 'node-1');
});

test('third-party utility providers inherit dominant cloud provider and use neutral fallback icons', () => {
	const awsSnap: HostGraphSnapshot = {
		workspaceId: 'ws-aws', architectureId: 'arch-aws', architectureName: 'AWS Stack',
		sourceRevision: 'a'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'vpc', kind: 'resource', resourceType: 'aws_vpc', name: 'main', label: 'main', hasSource: true },
			{ id: 'pwd', kind: 'resource', resourceType: 'random_password', name: 'db_pass', label: 'db_pass', hasSource: true },
			{ id: 'key', kind: 'resource', resourceType: 'tls_private_key', name: 'ssh', label: 'ssh', hasSource: true },
			{ id: 'chart', kind: 'resource', resourceType: 'helm_release', name: 'ingress', label: 'ingress', hasSource: true },
		],
		edges: [],
	};
	const awsArch = projectGraphSnapshotToArchitecture(awsSnap).architecture;
	for (const id of ['pwd', 'key', 'chart']) {
		assert.equal(awsArch.resources.find(r => r.id === id)!.provider, 'aws', `${id} should inherit aws`);
	}
	assert.equal(awsArch.resources.find(r => r.id === 'pwd')!.catalogue?.icon, 'icon-library/thesvg/terraform.svg');
	assert.equal(awsArch.resources.find(r => r.id === 'key')!.catalogue?.icon, 'icon-library/thesvg/terraform.svg');
	assert.equal(awsArch.resources.find(r => r.id === 'chart')!.catalogue?.icon, 'icon-library/thesvg/helm.svg');

	const gcpSnap: HostGraphSnapshot = {
		workspaceId: 'ws-gcp', architectureId: 'arch-gcp', architectureName: 'GCP Stack',
		sourceRevision: 'g'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'net', kind: 'resource', resourceType: 'google_compute_network', name: 'main', label: 'main', hasSource: true },
			{ id: 'pwd', kind: 'resource', resourceType: 'random_password', name: 'db_pass', label: 'db_pass', hasSource: true },
			{ id: 'key', kind: 'resource', resourceType: 'tls_private_key', name: 'ssh', label: 'ssh', hasSource: true },
		],
		edges: [],
	};
	const gcpArch = projectGraphSnapshotToArchitecture(gcpSnap).architecture;
	assert.equal(gcpArch.resources.find(r => r.id === 'pwd')!.provider, 'gcp');
	assert.equal(gcpArch.resources.find(r => r.id === 'key')!.provider, 'gcp');
});

test('hydrateResourceValues hydrates uncatalogued resources using liveSchemas', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-live', architectureId: 'arch-live', architectureName: 'Live',
		sourceRevision: 'f'.repeat(64), status: 'complete', diagnostics: [],
		nodes: [
			{ id: 'fw', kind: 'resource', resourceType: 'azurerm_custom_firewall', name: 'edge', label: 'edge', hasSource: true, sourceFile: 'main.tf' },
		],
		edges: [],
	};
	const arch = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const parsed = parseResourceValues({
		sourceRevision: snapshot.sourceRevision,
		resources: [
			{
				address: 'azurerm_custom_firewall.edge',
				file: 'main.tf',
				attributes: {
					name: { kind: 'literal', value: 'edge-fw' },
					sku_tier: { kind: 'literal', value: 'Premium' },
					threat_intel_mode: { kind: 'literal', value: 'Deny' },
				},
				blocks: [
					{
						name: 'ip_configuration',
						attributes: {
							name: { kind: 'literal', value: 'cfg-1' },
						},
						blocks: [],
					},
				],
			},
		],
	})!;
	const withoutSchema = hydrateResourceValues(arch, snapshot, parsed.resources);
	assert.equal(withoutSchema.resources[0].settings.sku_tier, undefined);

	const hydrated = hydrateResourceValues(arch, snapshot, parsed.resources, [], undefined, undefined, {
		azurerm_custom_firewall: SAMPLE_LIVE_SCHEMA,
	});
	const fw = hydrated.resources[0];
	assert.equal(fw.name, 'edge-fw');
	assert.equal(fw.settings.sku_tier, 'Premium');
	assert.equal(fw.settings.threat_intel_mode, 'Deny');
	assert.equal(fw.blocks.length, 1);
	assert.equal(fw.blocks[0].type, 'ip_configuration');
	assert.equal(fw.blocks[0].values.name, 'cfg-1');
});

test('new resources follow the architecture region on refresh and reopen without leaking to another project', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-a', architectureName: 'Network', sourceRevision: 'b'.repeat(64),
		status: 'complete', nodes: [], edges: [], diagnostics: [],
	};
	const architecture = { ...schemaSample(), defaultRegions: { azure: 'Sweden Central', aws: 'us-west-2' } };
	const viewState = buildHostViewState({ architecture, libraryProvider: 'aws', mode: 'visual', theme: 'light', selectedId: '', inspectorOpen: true, libraryOpen: true, focusedWorkspaceOpen: false });
	assert.equal(viewState.libraryProvider, 'aws');
	const reopened = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	const refreshed = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: reopened }).architecture;
	assert.equal(defaultRegionFor(refreshed, 'azure'), 'Sweden Central');
	assert.equal(placementRegionFor(refreshed, 'aws'), 'us-west-2');
	assert.equal(defaultRegionFor(projectGraphSnapshotToArchitecture({ ...snapshot, architectureId: 'arch-b' }).architecture, 'azure'), '');
});

test('a sole project region is suggested and changing a provider region in Terraform round trips', () => {
	const sample = schemaSample();
	const group = { ...sample.resources.find(resource => resource.kind === 'group')!, region: 'Sweden Central' };
	const architecture = { ...sample, resources: [group] };
	assert.equal(defaultRegionFor(architecture, 'azure'), 'Sweden Central');
	const code = terraformCode(architecture, group.id);
	assert.ok(code.includes('"swedencentral"'));
	const resources = applyTerraformDraft(architecture, code.replace('"swedencentral"', '"australiaeast"'), group.id);
	assert.ok(terraformCode({ ...architecture, resources }, group.id).includes('"australiaeast"'));
	assert.equal(defaultRegionFor({ ...architecture, resources: [group, { ...group, id: 'other', region: 'Canada Central' }] }, 'azure'), '');
});

test('a Windows VM keeps its own Terraform type, so layouts, issues and links find it', () => {
	const { architecture } = projectGraphSnapshotToArchitecture({
		workspaceId: 'ws', architectureId: 'a', architectureName: 'A', sourceRevision: '1'.repeat(64), status: 'complete', edges: [], diagnostics: [],
		nodes: [{ id: 'vm', kind: 'resource', resourceType: 'azurerm_windows_virtual_machine', name: 'web', label: 'web', hasSource: true }],
	});
	assert.equal(resourceIdentity(architecture.resources[0]), 'azurerm_windows_virtual_machine.web');
});

test('a reloaded virtual machine has one size setting, not the display name beside the argument', () => {
	const snapshot: HostGraphSnapshot = {
		workspaceId: 'ws-1', architectureId: 'arch-1', architectureName: 'Vm', sourceRevision: '4'.repeat(64), status: 'complete', edges: [], diagnostics: [],
		nodes: [{ id: 'vm-1', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'vm', label: 'vm', hasSource: true }],
	};
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot);
	const placed = { ...architecture, resources: architecture.resources.map(item => ({ ...item, settings: { size: 'Standard_B2s' } })) };
	assert.deepEqual(projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: placed }).architecture.resources[0].settings, { size: 'Standard_B2s' });
});
