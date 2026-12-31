/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adaptiveGridStep, buildCanvasProjection, fitRectToStage, inferProvider, orientServiceEdgesForCanvas } from '../src/canvas/layout.ts';
import { defaultCanvasViewState, parseWebviewMessage, sanitizeViewState, type CanvasGraphSnapshot } from '../src/canvas/protocol.ts';

function sampleGraph(): CanvasGraphSnapshot {
	return {
		workspaceId: 'workspace-' + 'a'.repeat(32),
		architectureId: 'arch-1',
		architectureName: 'Hub Network',
		sourceRevision: 'b'.repeat(64),
		status: 'complete',
		nodes: [
			{ id: 'n1', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'hub', label: 'azurerm_resource_group.hub', hasSource: true },
			{ id: 'n2', kind: 'resource', resourceType: 'azurerm_virtual_network', name: 'vnet', label: 'azurerm_virtual_network.vnet', hasSource: true },
			{ id: 'n3', kind: 'resource', resourceType: 'azurerm_subnet', name: 'app', label: 'azurerm_subnet.app', hasSource: true },
			{ id: 'n4', kind: 'resource', resourceType: 'azurerm_storage_account', name: 'logs', label: 'azurerm_storage_account.logs', hasSource: true },
			{ id: 'n5', kind: 'module', resourceType: null, name: 'firewall', label: 'module.firewall', hasSource: true },
		],
		edges: [
			{ fromId: 'n1', toId: 'n2', kind: 'reference' },
			{ fromId: 'n2', toId: 'n3', kind: 'reference' },
			{ fromId: 'n1', toId: 'n4', kind: 'reference' },
			{ fromId: 'n3', toId: 'n5', kind: 'reference' },
		],
		diagnostics: [],
	};
}

test('layout orders dependencies left-to-right and supports visual and technical card geometry', () => {
	const graph = sampleGraph();
	const visual = buildCanvasProjection(graph, 'visual', '', new Set());
	const technical = buildCanvasProjection(graph, 'technical', '', new Set());

	assert.equal(visual.totalNodes, 5);
	assert.equal(visual.visibleNodes, 5);
	assert.equal(visual.hiddenByFilterOrCollapse, 0);
	assert.equal(visual.visibleEdges, 4);

	const vnetV = visual.nodes.find(n => n.node.id === 'n2')!;
	const subnetV = visual.nodes.find(n => n.node.id === 'n3')!;
	assert.ok(subnetV.x > vnetV.x, 'dependent subnet should be placed to the right of its vnet');
	assert.equal(vnetV.incomingCount, 1);
	assert.equal(vnetV.outgoingCount, 1);

	const intraGroupEdge = visual.edges.find(e => e.fromId === 'n2' && e.toId === 'n3')!;
	const crossGroupVerticalEdge = visual.edges.find(e => e.fromId === 'n1' && e.toId === 'n2')!;
	assert.equal(intraGroupEdge.orientation, 'horizontal');
	assert.equal(crossGroupVerticalEdge.orientation, 'vertical');

	const vnetT = technical.nodes.find(n => n.node.id === 'n2')!;
	assert.ok(vnetT.width > vnetV.width, 'technical cards are wider than visual cards');
	assert.ok(vnetT.height > vnetV.height, 'technical cards are taller than visual cards');
});

test('layout handles dependency cycles without infinite loops', () => {
	const graph: CanvasGraphSnapshot = {
		...sampleGraph(),
		nodes: [
			{ id: 'a', kind: 'resource', resourceType: 'aws_security_group', name: 'a', label: 'aws_security_group.a', hasSource: true },
			{ id: 'b', kind: 'resource', resourceType: 'aws_security_group', name: 'b', label: 'aws_security_group.b', hasSource: true },
		],
		edges: [
			{ fromId: 'a', toId: 'b', kind: 'reference' },
			{ fromId: 'b', toId: 'a', kind: 'reference' },
		],
	};
	const projection = buildCanvasProjection(graph, 'visual', '', new Set());
	assert.equal(projection.visibleNodes, 2);
	assert.equal(projection.visibleEdges, 2);
});

test('collapsed groups hide member nodes, preserve counts, and route summary cross-group edges', () => {
	const graph = sampleGraph();
	const collapsed = new Set(['group:azure:network']);
	const projection = buildCanvasProjection(graph, 'visual', '', collapsed);
	const networkGroup = projection.groups.find(g => g.id === 'group:azure:network')!;
	assert.equal(networkGroup.collapsed, true);
	assert.equal(networkGroup.visibleCount, 2);
	assert.equal(projection.visibleNodes, 3);
	assert.equal(projection.hiddenByFilterOrCollapse, 2);
	assert.ok(projection.edges.some(edge => edge.collapsedSummary), 'cross-group edges collapse to group summaries');
});

test('scoped search filters visible resources while keeping whole-graph counts accurate', () => {
	const graph = sampleGraph();
	const projection = buildCanvasProjection(graph, 'visual', 'storage', new Set());
	assert.equal(projection.totalNodes, 5);
	assert.equal(projection.visibleNodes, 1);
	assert.equal(projection.hiddenByFilterOrCollapse, 4);
	assert.equal(projection.nodes[0].node.id, 'n4');
});

test('provider inference classifies Azure, AWS, GCP, Kubernetes, and modules', () => {
	assert.equal(inferProvider({ id: '1', kind: 'resource', resourceType: 'azurerm_subnet', name: 'a', label: 'a', hasSource: true }), 'azure');
	assert.equal(inferProvider({ id: '2', kind: 'resource', resourceType: 'aws_vpc', name: 'a', label: 'a', hasSource: true }), 'aws');
	assert.equal(inferProvider({ id: '3', kind: 'resource', resourceType: 'google_compute_network', name: 'a', label: 'a', hasSource: true }), 'gcp');
	assert.equal(inferProvider({ id: '4', kind: 'resource', resourceType: 'kubernetes_namespace', name: 'a', label: 'a', hasSource: true }), 'kubernetes');
	assert.equal(inferProvider({ id: '5', kind: 'module', resourceType: null, name: 'm', label: 'module.m', hasSource: true }), 'module');
});

test('viewport fit and adaptive grid spacing stay bounded', () => {
	const vp = fitRectToStage({ minX: 48, minY: 48, maxX: 648, maxY: 448 }, 1200, 800);
	assert.ok(vp.zoom >= 0.15 && vp.zoom <= 1.25);
	assert.ok(Number.isFinite(vp.x) && Number.isFinite(vp.y));
	assert.ok(adaptiveGridStep(0.25) > adaptiveGridStep(2));
});

test('webview message parser accepts narrow intents and rejects untrusted payloads', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'ready' }), { type: 'ready' });
	assert.deepEqual(parseWebviewMessage({ type: 'refresh' }), { type: 'refresh' });
	assert.deepEqual(parseWebviewMessage({ type: 'selectNode', nodeId: 'node-1' }), { type: 'selectNode', nodeId: 'node-1' });
	assert.deepEqual(parseWebviewMessage({ type: 'selectNode', nodeId: null }), { type: 'selectNode', nodeId: null });
	assert.deepEqual(parseWebviewMessage({ type: 'openSource', nodeId: 'node-1' }), { type: 'openSource', nodeId: 'node-1' });

	assert.equal(parseWebviewMessage(null), undefined);
	assert.equal(parseWebviewMessage({ type: 'openFile', path: 'C:\\secret.tf' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openSource', nodeId: '' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openSource', nodeId: 'bad\ncontrol' }), undefined);
	const revision = 'b'.repeat(64);
	assert.deepEqual(parseWebviewMessage({ type: 'openSourceLocation', sourceRevision: revision, fileName: 'main.tf', line: 12, column: 3 }), { type: 'openSourceLocation', sourceRevision: revision, fileName: 'main.tf', line: 12, column: 3 });
	assert.deepEqual(parseWebviewMessage({ type: 'openSourceLocation', sourceRevision: revision, fileName: 'vars.tf.json' }), { type: 'openSourceLocation', sourceRevision: revision, fileName: 'vars.tf.json' });
	for (const bad of [
		{ fileName: '../main.tf' }, { fileName: 'sub/main.tf' }, { fileName: 'C:\\main.tf' }, { fileName: 'notes.txt' }, { fileName: '.hidden.tf' },
		{ fileName: 'main.tf', line: 0 }, { fileName: 'main.tf', column: 1.5 }, { fileName: 'main.tf', sourceRevision: 'stale' },
	]) {
		assert.equal(parseWebviewMessage({ type: 'openSourceLocation', sourceRevision: revision, ...bad }), undefined, JSON.stringify(bad));
	}
	assert.equal(parseWebviewMessage({ type: 'selectNode', nodeId: 123 }), undefined);
});

test('view state sanitizer preserves valid independent theme/mode/viewports and strips invalid fields', () => {
	const sanitized = sanitizeViewState({
		mode: 'technical',
		theme: 'dark',
		grid: 'dots',
		selectedId: 'node-7',
		focusedWorkspaceOpen: true,
		inspectorOpen: false,
		listOpen: true,
		collapsedGroups: ['group:azure:network', 'group:azure:network', 'bad\x00id'],
		viewports: {
			visual: { x: 10, y: 20, zoom: 1.1 },
			technical: { x: Number.NaN, y: 0, zoom: 99 },
		},
	});
	assert.equal(sanitized.mode, 'technical');
	assert.equal(sanitized.theme, 'dark');
	assert.equal(sanitized.grid, 'dots');
	assert.equal(sanitized.selectedId, 'node-7');
	assert.equal(sanitized.focusedWorkspaceOpen, true);
	assert.deepEqual(sanitized.collapsedGroups, ['group:azure:network']);
	assert.deepEqual(sanitized.viewports, { visual: { x: 10, y: 20, zoom: 1.1 } });

	// Focused workspace cannot stay open when selectedId is null.
	const noSel = sanitizeViewState({ selectedId: null, focusedWorkspaceOpen: true });
	assert.equal(noSel.focusedWorkspaceOpen, false);
	assert.deepEqual(sanitizeViewState('corrupt'), defaultCanvasViewState());
});

test('graph presentation is stored apart from node positions and sanitised', () => {
	const sanitized = sanitizeViewState({ nodePositions: { visual: { a: { x: 1, y: 2 } } }, graph: { lens: 'security', layout: 'nope', route: 'straight', density: 'compact', overlay: 'plan', spacing: 9999, height: 150, showMembership: true, expanded: ['a', 'a', 'bad\x00'], pins: { a: { x: 500, y: 600 }, b: { x: Number.NaN, y: 0 } } } });
	assert.deepEqual(sanitized.graph, { lens: 'security', layout: 'layers', route: 'straight', density: 'compact', overlay: 'plan', spacing: 300, height: 150, showMembership: true, expanded: ['a'], pins: { a: { x: 500, y: 600 } } });
	assert.deepEqual(sanitized.nodePositions, { visual: { a: { x: 1, y: 2 } } }, 'graph pins never leak into design positions');
	assert.equal(sanitizeViewState({}).graph, undefined);
});

test('orientServiceEdgesForCanvas normalizes Rust dependent->prerequisite edges to left-to-right flow', () => {
	const rawEdges = [
		{ fromId: 'apps', toId: 'vnet_hub', kind: 'reference' },
		{ fromId: 'vnet_hub', toId: 'hub', kind: 'explicit' },
		{ fromId: 'a', toId: 'b', kind: 'custom' },
	];
	assert.deepEqual(orientServiceEdgesForCanvas(rawEdges), [
		{ fromId: 'vnet_hub', toId: 'apps', kind: 'reference' },
		{ fromId: 'hub', toId: 'vnet_hub', kind: 'explicit' },
		{ fromId: 'a', toId: 'b', kind: 'custom' },
	]);
});

test('view state keeps well-formed resource icon choices and drops unsafe ones', () => {
	const state = sanitizeViewState({
		appearance: {
			'vm-1': { icon: 'catalog-icons/azure/azure-virtual-machine.svg', iconSize: 64, iconKind: 'vm', override: { provider: 'aws', icon: 'catalog-icons/aws/aws-ec2.svg', label: 'EC2' } },
			'bad-path': { icon: '../../secret.svg' },
			'bad-url': { icon: 'https://example.com/x.svg' },
			'bad-size': { iconSize: 9999 },
			'bad-provider': { override: { provider: 'other', icon: 'x.svg', label: 'X' } },
		},
	});
	assert.deepEqual(state.appearance, {
		'vm-1': { icon: 'catalog-icons/azure/azure-virtual-machine.svg', iconSize: 64, iconKind: 'vm', override: { provider: 'aws', icon: 'catalog-icons/aws/aws-ec2.svg', label: 'EC2' } },
	});
	assert.equal(sanitizeViewState({}).appearance, undefined);
});

test('view state keeps resource addresses so renumbered node ids can be followed', () => {
	const state = sanitizeViewState({
		addresses: {
			'node-1': 'azurerm_resource_group.rg',
			'node-2': 'module.network',
			'node-3': 'not an address',
			'node-4': 'azurerm_vm.${evil}',
			'node-5': 42,
		},
	});
	assert.deepEqual(state.addresses, { 'node-1': 'azurerm_resource_group.rg', 'node-2': 'module.network' });
	assert.equal(sanitizeViewState({}).addresses, undefined);
});

test('openJsonGraph accepts JSON for a resource argument and rejects anything else', () => {
	const content = JSON.stringify({ Version: '2012-10-17', Statement: [] });
	assert.deepEqual(parseWebviewMessage({ type: 'openJsonGraph', title: 'IAM policy · app', content, nodeId: 'n1', attribute: 'policy' }), { type: 'openJsonGraph', title: 'IAM policy · app', content, nodeId: 'n1', attribute: 'policy' });
	assert.deepEqual(parseWebviewMessage({ type: 'openJsonGraph', title: 'Graph', content: '[1, 2]' }), { type: 'openJsonGraph', title: 'Graph', content: '[1, 2]' });
	assert.equal(parseWebviewMessage({ type: 'openJsonGraph', title: 'Bad', content: '{ not json' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openJsonGraph', title: 'Bad', content, nodeId: 'n1', attribute: '../policy' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openJsonGraph', title: 'Bad', content, nodeId: 'n1' }), undefined);
	assert.equal(parseWebviewMessage({ type: 'openJsonGraph', title: 'x'.repeat(201), content }), undefined);
});

test('Studio input requests reject paths, unreviewed writes and secret bytes from a webview', () => {
	const environment = { type: 'studioInput', requestId: '1234', sourceRevision: 'a'.repeat(64), name: 'inputs' };
	for (const action of ['inventory', 'store', 'forget', 'claimState']) {
		assert.deepEqual(parseWebviewMessage({ ...environment, action, file: 'dev.tfvars' }), { ...environment, action, file: 'dev.tfvars' }, action + ' names the environment');
		assert.equal(parseWebviewMessage({ ...environment, action, file: '../dev.tfvars' }), undefined);
		assert.equal(parseWebviewMessage({ ...environment, action, file: 'dev.tfvars', value: true }), undefined, 'the host asks, so the canvas never sends an answer or a secret');
	}
	assert.equal(parseWebviewMessage({ ...environment, action: 'claimState' }), undefined);
	const request = { type: 'studioInput', requestId: '1234', sourceRevision: 'a'.repeat(64), action: 'read', name: 'region', file: 'terraform.tfvars' };
	assert.deepEqual(parseWebviewMessage(request), request);
	assert.equal(parseWebviewMessage({ ...request, file: '../other.tfvars' }), undefined);
	assert.equal(parseWebviewMessage({ ...request, action: 'set', value: 'north' }), undefined);
	// A value typed in a field may come along to be sealed. Nothing else can carry one.
	assert.deepEqual(parseWebviewMessage({ ...request, action: 'store', value: 'typed in the form' }), { ...request, action: 'store', value: 'typed in the form' });
	for (const value of ['', ' ', 'a\0b', 'x'.repeat(1801), 24, { value: 'x' }]) { assert.equal(parseWebviewMessage({ ...request, action: 'store', value }), undefined); }
	for (const action of ['forget', 'inventory', 'copy']) { assert.equal(parseWebviewMessage({ ...request, action, value: 'forbidden' }), undefined); }
	assert.ok(parseWebviewMessage({ ...request, action: 'set', value: false, revision: 'missing' }));
	const many = { ...request, file: 'prod.tfvars', action: 'setMany', revision: 'missing', values: { region: 'north', replicas: 3 } };
	assert.deepEqual(parseWebviewMessage(many), many);
	const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEdRmj7LnglOhpaMZ5hMGpV+o7bBYaeY9j9l8/41ywU6 web_vm';
	const made = { type: 'studioInput', requestId: '1234', sourceRevision: 'a'.repeat(64), name: 'db_password' };
	for (const accepted of [{ action: 'generate', value: 24 }, { action: 'generate', value: 32, file: 'dev.tfvars' }, { action: 'copy' }, { action: 'copy', file: 'dev.tfvars' }, { action: 'sshKey', value: 'ed25519' }, { action: 'sshKey', value: 'rsa4096' }, { action: 'saveSshKey', value: key }]) {
		assert.deepEqual(parseWebviewMessage({ ...made, ...accepted }), { ...made, ...accepted });
	}
	for (const refused of [{ action: 'generate', value: 'my own' }, { action: 'generate', value: 8 }, { action: 'generate' }, { action: 'generate', value: 24, file: '../dev.tfvars' }, { action: 'copy', value: 'x' }, { action: 'sshKey', value: 'dsa' }, { action: 'sshKey', value: 'ed25519', name: 'x'.repeat(65) }, { action: 'saveSshKey', value: '-----BEGIN OPENSSH PRIVATE KEY-----' }, { action: 'saveSshKey', value: key, file: 'dev.tfvars' }]) {
		assert.equal(parseWebviewMessage({ ...made, ...refused }), undefined, JSON.stringify(refused));
	}
	for (const wrong of [{ values: {} }, { values: { '../x': 1 } }, { values: { region: null } }, { values: ['north'] }, { revision: undefined }, { file: 'main.tf' }]) { assert.equal(parseWebviewMessage({ ...many, ...wrong }), undefined); }
});

test('only bounded provider region names survive the architecture view state boundary', () => {
	const state = sanitizeViewState({ libraryProvider: 'gcp', defaultRegions: { azure: 'Sweden Central', gcp: 'europe-north1', aws: '../not-region', other: 'unknown' } });
	assert.equal(state.libraryProvider, 'gcp');
	assert.equal(sanitizeViewState({ libraryProvider: 'unknown' }).libraryProvider, undefined);
	assert.deepEqual(state.defaultRegions, { azure: 'Sweden Central', gcp: 'europe-north1' });
	assert.equal(sanitizeViewState({ defaultRegions: { azure: 'x'.repeat(150) } }).defaultRegions, undefined);
});

test('organise files dismissals survive viewState sanitization and layout restores', async () => {
	const { restoredViewState } = await import('../src/canvas/protocol.ts');
	const state = sanitizeViewState({
		organiseDismissed: {
			'main.tf': 45,
			'compute.tf': 52.9,
			'../bad.tf': 50,
			'.hidden.tf': 50,
			'notes.md': 50,
			'negative.tf': -1,
			'huge.tf': 999_999,
		},
	});
	assert.deepEqual(state.organiseDismissed, { 'main.tf': 45, 'compute.tf': 52 });
	assert.equal(sanitizeViewState({ organiseDismissed: { '../bad.tf': 50 } }).organiseDismissed, undefined);
	const restored = restoredViewState(state as unknown as Record<string, unknown>, { addresses: { a: 'azurerm_resource_group.rg' } });
	assert.deepEqual(restored.organiseDismissed, { 'main.tf': 45, 'compute.tf': 52 });
});

test('pasted Terraform crosses the webview boundary only with a revision and a bounded size', () => {
	const request = { type: 'addTerraform', requestId: '1234', sourceRevision: 'a'.repeat(64), text: 'resource "a" "b" {}' };
	assert.deepEqual(parseWebviewMessage({ ...request, files: ['main.tf'] }), request);
	for (const wrong of [{ text: ' ' }, { text: 'x'.repeat(200_001) }, { text: 1 }, { sourceRevision: 'old' }, { requestId: '../1' }]) { assert.equal(parseWebviewMessage({ ...request, ...wrong }), undefined); }
});

test('a save says which file may hold a secret, and only a plain yes counts', () => {
	const file = { fileName: 'main.tf', contents: '' };
	const allowed = (message: unknown) => { const parsed = parseWebviewMessage(message); return parsed?.type === 'requestDraftSavePreview' ? parsed.allowSecrets : parsed?.type === 'requestSaveAllPreview' ? parsed.files.map(item => item.allowSecrets) : 'refused'; };
	assert.equal(allowed({ type: 'requestDraftSavePreview', ...file, allowSecrets: true }), true);
	assert.equal(allowed({ type: 'requestDraftSavePreview', ...file, allowSecrets: 'yes' }), undefined);
	assert.deepEqual(allowed({ type: 'requestSaveAllPreview', files: [{ ...file, allowSecrets: true }, { ...file, fileName: 'other.tf' }] }), [true, undefined]);
});
