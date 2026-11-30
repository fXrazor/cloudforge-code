/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Architecture, BoardItem } from './model.ts';
import type { HostGraphSnapshot, HostNodeSummary } from './webviewBridge.ts';
import { buildHostViewState, projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { resourceDimensions, visualParentId } from './resourceHierarchy.ts';
import { serialiseBoard } from './boardState.ts';

const node = (id: string, resourceType: string, name: string): HostNodeSummary => ({ id, kind: 'resource', resourceType, name, label: resourceType + '.' + name, hasSource: true, sourceFile: 'main.tf', sourceLine: 1 });
const ref = (fromId: string, toId: string) => ({ fromId, toId, kind: 'reference' });

function snapshot(nodes: HostNodeSummary[], edges: { fromId: string; toId: string; kind: string }[]): HostGraphSnapshot {
	return { workspaceId: 'w', architectureId: 'a', architectureName: 'Hub', sourceRevision: 'r'.repeat(64), status: 'complete', nodes, edges, diagnostics: [] };
}

const hubNodes = [
	node('node-1', 'azurerm_resource_group', 'hub'),
	node('node-2', 'azurerm_virtual_network', 'hub'),
	node('node-3', 'azurerm_subnet', 'bastion'),
	node('node-4', 'azurerm_public_ip', 'bastion'),
	node('node-5', 'azurerm_bastion_host', 'hub'),
	node('node-6', 'azurerm_subnet', 'endpoints'),
	node('node-7', 'azurerm_private_endpoint', 'vault'),
	node('node-8', 'azurerm_network_security_group', 'hub'),
];
const hubEdges = [
	ref('node-2', 'node-1'), ref('node-3', 'node-1'), ref('node-3', 'node-2'), ref('node-4', 'node-1'),
	ref('node-5', 'node-1'), ref('node-5', 'node-3'), ref('node-5', 'node-4'),
	ref('node-6', 'node-1'), ref('node-6', 'node-2'), ref('node-7', 'node-1'), ref('node-7', 'node-6'), ref('node-8', 'node-1'),
];

const viewState = (architecture: Architecture) => buildHostViewState({ architecture, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });

function inside(architecture: Architecture, childId: string, parentId: string): boolean {
	const child = architecture.resources.find(item => item.id === childId)!;
	const parent = architecture.resources.find(item => item.id === parentId)!;
	const c = child.positions.visual; const p = parent.positions.visual;
	const cs = resourceDimensions(architecture, child, 'visual'); const ps = resourceDimensions(architecture, parent, 'visual');
	return visualParentId(child) === parentId && c.x >= p.x && c.y >= p.y && c.x + cs.width <= p.x + ps.width && c.y + cs.height <= p.y + ps.height;
}

const note: BoardItem = { id: 'note-1', kind: 'note', text: 'Bastion is only for break-glass access', width: 180, height: 120, fill: '#fff3bf', positions: { visual: { x: 900, y: 80 }, technical: { x: 900, y: 80 } }, members: [] };

test('drawings, drawn connectors, groups, sizes and labels survive a reopen, following resources by address', () => {
	const first = projectGraphSnapshotToArchitecture(snapshot(hubNodes, hubEdges)).architecture;
	const drawn: Architecture = {
		...first,
		items: [note],
		connections: [...first.connections, { id: 'link-1', source: { kind: 'element', elementId: 'note-1' }, target: { kind: 'element', elementId: 'node-5', port: 'top' }, label: 'why', pattern: 'dashed' }],
		groups: [{ id: 'g1', label: 'Access', members: ['node-4', 'node-5'] }],
		resources: first.resources.map(resource => resource.id === 'node-8' ? { ...resource, label: 'Hub NSG' } : resource),
	};
	const saved = viewState(drawn);
	assert.equal(saved.board?.items.length, 1);
	assert.ok(saved.board?.connections.some(connection => connection.id === 'link-1'));
	assert.ok(!saved.board?.connections.some(connection => connection.origin?.kind === 'service'), 'unstyled derived lines come back from the graph, not the board');

	// The service renumbers: a block was added before the bastion host, so every later id shifts by one.
	const renumbered = [...hubNodes.slice(0, 4), node('node-5', 'azurerm_public_ip', 'extra'), ...hubNodes.slice(4).map((item, index) => ({ ...item, id: 'node-' + (index + 6) }))];
	const shift = (id: string) => Number(id.slice(5)) >= 5 ? 'node-' + (Number(id.slice(5)) + 1) : id;
	const reopened = projectGraphSnapshotToArchitecture(snapshot(renumbered, hubEdges.map(edge => ({ ...edge, fromId: shift(edge.fromId), toId: shift(edge.toId) }))), { viewState: saved }).architecture;
	assert.deepEqual(reopened.items.map(item => item.text), [note.text]);
	const link = reopened.connections.find(connection => connection.id === 'link-1');
	assert.deepEqual(link?.target, { kind: 'element', elementId: 'node-6', port: 'top' }, 'the drawn link follows the bastion host to its new id');
	assert.equal(link?.pattern, 'dashed');
	assert.deepEqual(reopened.groups?.[0].members, ['node-4', 'node-6']);
	assert.equal(reopened.resources.find(resource => resource.id === 'node-9')?.label, 'Hub NSG');
});

test('a drawn link to a resource that left the files is dropped, not re-attached to the block that took its id', () => {
	const first = projectGraphSnapshotToArchitecture(snapshot(hubNodes, hubEdges)).architecture;
	const saved = viewState({ ...first, items: [note], connections: [...first.connections, { id: 'link-1', source: { kind: 'element', elementId: 'note-1' }, target: { kind: 'element', elementId: 'node-8' } }] });
	const withoutNsg = hubNodes.slice(0, 7);
	const reopened = projectGraphSnapshotToArchitecture(snapshot(withoutNsg, hubEdges.filter(edge => edge.fromId !== 'node-8')), { viewState: saved }).architecture;
	assert.equal(reopened.items.length, 1);
	assert.ok(!reopened.connections.some(connection => connection.id === 'link-1'));
});

test('resources added to an arranged canvas go inside the subnets they attach to, and containers grow to hold them', () => {
	const existing = projectGraphSnapshotToArchitecture(snapshot(hubNodes.slice(0, 1), [])).architecture;
	const refreshed = projectGraphSnapshotToArchitecture(snapshot(hubNodes, hubEdges), { previousArchitecture: existing }).architecture;
	assert.ok(inside(refreshed, 'node-5', 'node-3'), 'bastion host sits inside its subnet');
	assert.ok(inside(refreshed, 'node-7', 'node-6'), 'private endpoint sits inside its subnet');
	assert.ok(inside(refreshed, 'node-3', 'node-2'), 'subnet sits inside its network');
	assert.ok(inside(refreshed, 'node-2', 'node-1'), 'network sits inside its resource group');
	assert.ok(inside(refreshed, 'node-8', 'node-1'), 'NSG sits inside its resource group');
});

test('a canvas reopened from saved positions still nests resources in their subnets', () => {
	const existing = projectGraphSnapshotToArchitecture(snapshot(hubNodes.slice(0, 1), [])).architecture;
	const refreshed = projectGraphSnapshotToArchitecture(snapshot(hubNodes, hubEdges), { previousArchitecture: existing }).architecture;
	const reopened = projectGraphSnapshotToArchitecture(snapshot(hubNodes, hubEdges), { viewState: viewState(refreshed) }).architecture;
	assert.ok(inside(reopened, 'node-5', 'node-3'));
	assert.ok(inside(reopened, 'node-7', 'node-6'));
});

test('an empty canvas saves no board, and positions past the 512th resource are kept', () => {
	const many = Array.from({ length: 600 }, (_, index) => node('node-' + (index + 1), 'azurerm_public_ip', 'ip' + index));
	const architecture = projectGraphSnapshotToArchitecture(snapshot(many, [])).architecture;
	assert.equal(serialiseBoard({ ...architecture, resources: [] }), undefined);
	const saved = viewState(architecture);
	assert.equal(Object.keys(saved.nodePositions.visual ?? {}).length, 600);
});
