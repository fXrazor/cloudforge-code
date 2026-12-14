/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Synthetic test data: a small Azure web stack, not a recorded deployment.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { arrangeDeployment, baseAddress, buildDeploymentModel, deploymentGrid } from './deploymentCentre.ts';
import type { HostDeploymentView } from './webviewBridge.ts';

const node = (type: string, name: string) => ({ id: type + '.' + name, kind: 'resource', resourceType: type, name, label: name, hasSource: true, sourceFile: 'main.tf' });
const { architecture } = projectGraphSnapshotToArchitecture({
	workspaceId: 'w', architectureId: 'a', architectureName: 'Web', sourceRevision: '1'.repeat(64), status: 'complete', diagnostics: [],
	nodes: [node('azurerm_virtual_network', 'main'), node('azurerm_subnet', 'app'), node('azurerm_linux_web_app', 'api'), node('azurerm_storage_account', 'assets')],
	edges: [
		{ fromId: 'azurerm_subnet.app', toId: 'azurerm_virtual_network.main', kind: 'reference' },
		{ fromId: 'azurerm_linux_web_app.api', toId: 'azurerm_subnet.app', kind: 'reference' },
	],
} as never);

const view = (patch: Partial<HostDeploymentView>): HostDeploymentView => ({
	architectureId: 'a', architectureName: 'Web', destroy: false, stage: 'applying', targets: [], planDiagnostics: [], times: { planStarted: 1, planFinished: 2, applyStarted: 3 },
	changes: [
		{ address: 'azurerm_virtual_network.main', actionKind: 'noOp' },
		{ address: 'azurerm_subnet.app', actionKind: 'create' },
		{ address: 'azurerm_linux_web_app.api', actionKind: 'create' },
		{ address: 'azurerm_storage_account.assets', actionKind: 'update' },
	],
	...patch,
});

test('strips module paths and instance keys to the Studio address', () => {
	assert.deepEqual(['module.net.azurerm_subnet.app["a"]', 'azurerm_subnet.app[0]', 'azurerm_subnet.app'].map(baseAddress), ['azurerm_subnet.app', 'azurerm_subnet.app', 'azurerm_subnet.app']);
});

test('lays out changed resources left to right by dependency with unchanged context, from engine reports only', () => {
	const model = buildDeploymentModel(view({
		progress: { deploymentId: 'a'.repeat(32), state: 'running', destroy: false, durationMs: 1, outputs: [], diagnostics: [{ severity: 'error', summary: 'Quota', address: 'azurerm_storage_account.assets' }], events: [], truncated: false,
			resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'running', startedAt: '2026-12-13T10:49:02Z' }, { address: 'azurerm_storage_account.assets', action: 'update', status: 'errored' }] },
	}), architecture);
	assert.deepEqual(model.nodes.map(node => [node.id, node.action, node.state, node.column, node.waitingOn]), [
		['azurerm_subnet.app', 'create', 'creating', 1, []],
		['azurerm_linux_web_app.api', 'create', 'pending', 2, ['azurerm_subnet.app']],
		['azurerm_storage_account.assets', 'update', 'failed', 0, []],
		['azurerm_virtual_network.main', 'context', 'unchanged', 0, []],
	]);
	assert.deepEqual(model.edges.map(edge => edge.id), ['azurerm_virtual_network.main->azurerm_subnet.app', 'azurerm_subnet.app->azurerm_linux_web_app.api']);
	assert.deepEqual({ ...model.counts }, { create: 2, update: 1, replace: 0, delete: 0, unchanged: 1, completed: 0, running: 1, failed: 1, pending: 1, total: 3 });
	assert.equal(model.nodes[2].diagnostics.length, 1);
	assert.deepEqual(model.stages.map(stage => stage.status), ['done', 'done', 'running', 'skipped']);
});

test('never shows unreported resources as deployed after the engine stops', () => {
	const failed = buildDeploymentModel(view({ stage: 'failed', progress: { deploymentId: 'a'.repeat(32), state: 'failed', destroy: false, durationMs: 1, outputs: [], diagnostics: [], events: [], truncated: false, resources: [{ address: 'azurerm_subnet.app', action: 'create', status: 'complete' }, { address: 'azurerm_storage_account.assets', action: 'update', status: 'running' }] } }), architecture);
	assert.deepEqual(failed.nodes.map(node => node.state), ['completed', 'notStarted', 'unknown', 'unchanged']);
	const lost = buildDeploymentModel(view({ stage: 'lost' }), architecture);
	assert.deepEqual(lost.nodes.map(node => node.state), ['unknown', 'unknown', 'unknown', 'unchanged']);
	assert.deepEqual(lost.stages.map(stage => stage.status), ['done', 'done', 'unknown', 'skipped']);
	const waiting = buildDeploymentModel(view({ stage: 'awaitingApproval', times: { planStarted: 1, planFinished: 2 } }), architecture);
	assert.deepEqual(waiting.stages.map(stage => stage.status), ['done', 'waiting', 'notStarted', 'skipped']);
	assert.ok(waiting.nodes.every(node => node.state === 'planned' || node.state === 'unchanged'));
});

test('groups resources into Terraform scopes, modules and services as bands over shared columns', () => {
	const model = buildDeploymentModel(view({ changes: [...view({}).changes, { address: 'module.ops.azurerm_log_analytics_workspace.main', actionKind: 'create' }] }), architecture);
	const scopes = arrangeDeployment(model, 'scope', new Set());
	assert.deepEqual(scopes.bands.map(band => [band.label, band.kind, band.memberIds]), [
		['azurerm_virtual_network.main', 'container', ['azurerm_subnet.app', 'azurerm_linux_web_app.api', 'azurerm_virtual_network.main']],
		['module.ops', 'module', ['module.ops.azurerm_log_analytics_workspace.main']],
		['Root module', 'root', ['azurerm_storage_account.assets']],
	]);
	assert.equal(new Set(scopes.bands.flatMap(band => band.memberIds)).size, model.nodes.length);
	const byService = arrangeDeployment(model, 'service', new Set());
	assert.ok(byService.bands.every(band => band.kind === 'service'));
	const collapsed = arrangeDeployment(model, 'scope', new Set([scopes.bands[0].id]));
	assert.deepEqual([...collapsed.hiddenIn.keys()].sort(), [...scopes.bands[0].memberIds].sort());
	assert.equal(collapsed.bands[0].height, deploymentGrid.collapsedHeight);
	// Every resource sits inside its step's column whatever the grouping, so the order Terraform runs in reads left to right.
	for (const arrangement of [scopes, byService, arrangeDeployment(model, 'none', new Set())]) {
		for (const node of model.nodes) {
			const wave = arrangement.waves[node.column]; const x = arrangement.positions.get(node.id)!.x;
			assert.ok(x >= wave.x && x + deploymentGrid.nodeWidth <= wave.x + wave.width, node.id);
		}
	}
});
