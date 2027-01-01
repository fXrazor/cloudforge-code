/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { arrangeArchitecture, LAYOUT } from './autoLayout.ts';
import { isResourceContainer, resourceDimensions, visualParentId } from './resourceHierarchy.ts';
import { createHistory, historyReducer, type Architecture } from './model.ts';
import { designEdgePresentation } from './designEdgePresentation.ts';
import { resourceIconSize } from './resourceGeometry.ts';

const node = (type: string, name: string) => ({ id: type + '.' + name, kind: 'resource', resourceType: type, name, label: name, hasSource: true, sourceFile: 'main.tf' });
const uses = (from: string, ...to: string[]) => to.map(target => ({ fromId: target, toId: from, kind: 'reference' }));

function hubSpoke() {
	const nodes = [
		node('azurerm_resource_group', 'hub'), node('azurerm_virtual_network', 'hub'), node('azurerm_subnet', 'firewall'),
		node('azurerm_public_ip', 'firewall'), node('azurerm_firewall_policy', 'hub'), node('azurerm_firewall', 'hub'),
		node('azurerm_firewall_policy_rule_collection_group', 'egress'), node('azurerm_log_analytics_workspace', 'platform'),
		node('azurerm_monitor_diagnostic_setting', 'firewall'),
		node('azurerm_resource_group', 'spoke'), node('azurerm_virtual_network', 'spoke'), node('azurerm_subnet', 'workload'),
		node('azurerm_network_security_group', 'workload'), node('azurerm_subnet_network_security_group_association', 'workload'),
		node('azurerm_network_interface', 'app'), node('azurerm_linux_virtual_machine', 'app'),
	];
	const edges = [
		...uses('azurerm_virtual_network.hub', 'azurerm_resource_group.hub'),
		...uses('azurerm_subnet.firewall', 'azurerm_virtual_network.hub', 'azurerm_resource_group.hub'),
		...uses('azurerm_public_ip.firewall', 'azurerm_resource_group.hub'),
		...uses('azurerm_firewall_policy.hub', 'azurerm_resource_group.hub'),
		...uses('azurerm_firewall.hub', 'azurerm_resource_group.hub', 'azurerm_subnet.firewall', 'azurerm_public_ip.firewall', 'azurerm_firewall_policy.hub'),
		// The rule lists the spoke subnet's address range: it is not deployed into that subnet.
		...uses('azurerm_firewall_policy_rule_collection_group.egress', 'azurerm_firewall_policy.hub', 'azurerm_subnet.workload'),
		...uses('azurerm_log_analytics_workspace.platform', 'azurerm_resource_group.hub'),
		...uses('azurerm_monitor_diagnostic_setting.firewall', 'azurerm_firewall.hub', 'azurerm_log_analytics_workspace.platform'),
		...uses('azurerm_virtual_network.spoke', 'azurerm_resource_group.spoke'),
		...uses('azurerm_subnet.workload', 'azurerm_virtual_network.spoke', 'azurerm_resource_group.spoke'),
		...uses('azurerm_network_security_group.workload', 'azurerm_resource_group.spoke'),
		...uses('azurerm_subnet_network_security_group_association.workload', 'azurerm_subnet.workload', 'azurerm_network_security_group.workload'),
		...uses('azurerm_network_interface.app', 'azurerm_resource_group.spoke', 'azurerm_subnet.workload'),
		...uses('azurerm_linux_virtual_machine.app', 'azurerm_resource_group.spoke', 'azurerm_network_interface.app'),
	];
	return { workspaceId: 'w', architectureId: 'a', architectureName: 'Hub and spoke', sourceRevision: '1'.repeat(64), status: 'complete' as const, nodes, edges, diagnostics: [] };
}

type Box = { x: number; y: number; width: number; height: number };
function footprint(architecture: Architecture, id: string): Box {
	const resource = architecture.resources.find(item => item.id === id)!;
	const { x, y } = resource.positions.visual;
	if (isResourceContainer(resource)) { const size = resourceDimensions(architecture, resource, 'visual'); return { x, y, ...size }; }
	// An icon with its two-line label underneath.
	const icon = resourceIconSize(resource);
	return { x: x - (140 - icon) / 2, y, width: 140, height: icon + 8 + 32 };
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (inner: Box, outer: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

function assertTidy(architecture: Architecture) {
	const groups = new Map<string | undefined, string[]>();
	for (const resource of architecture.resources) { const parent = visualParentId(resource); groups.set(parent, [...(groups.get(parent) ?? []), resource.id]); }
	for (const [parent, ids] of groups) {
		for (const [index, a] of ids.entries()) {
			for (const b of ids.slice(index + 1)) { assert.ok(!overlaps(footprint(architecture, a), footprint(architecture, b)), a + ' overlaps ' + b); }
			if (parent) { assert.ok(inside(footprint(architecture, a), footprint(architecture, parent)), a + ' sticks out of ' + parent); }
		}
	}
}

test('a first open places resources in the subnets they attach to, without overlaps', () => {
	const { architecture } = projectGraphSnapshotToArchitecture(hubSpoke());
	const parent = (id: string) => visualParentId(architecture.resources.find(resource => resource.id === id)!);
	assert.equal(parent('azurerm_firewall.hub'), 'azurerm_subnet.firewall');
	// Supporting resources sit with the resource they configure.
	assert.equal(parent('azurerm_monitor_diagnostic_setting.firewall'), 'azurerm_subnet.firewall');
	assert.equal(parent('azurerm_subnet_network_security_group_association.workload'), 'azurerm_subnet.workload');
	assert.equal(parent('azurerm_linux_virtual_machine.app'), 'azurerm_subnet.workload');
	// A loose firewall rule that only mentions a spoke subnet stays with its policy in the hub.
	assert.notEqual(parent('azurerm_firewall_policy_rule_collection_group.egress'), 'azurerm_subnet.workload');
	assert.equal(parent('azurerm_firewall_policy_rule_collection_group.egress'), 'azurerm_resource_group.hub');
	// Inheritance is untouched: only the visual container changed.
	assert.equal(architecture.resources.find(resource => resource.id === 'azurerm_firewall.hub')!.parentId, undefined);
	assertTidy(architecture);
	// What a resource uses sits to its left: the public IP is left of the network that holds the firewall.
	const x = (id: string) => architecture.resources.find(resource => resource.id === id)!.positions.visual.x;
	assert.ok(x('azurerm_public_ip.firewall') < x('azurerm_virtual_network.hub'));
	assert.ok(x('azurerm_network_interface.app') < x('azurerm_linux_virtual_machine.app'));
	// Containers fit their contents with room for the title row.
	const subnet = architecture.resources.find(resource => resource.id === 'azurerm_subnet.firewall')!;
	const firewall = architecture.resources.find(resource => resource.id === 'azurerm_firewall.hub')!;
	assert.ok(firewall.positions.visual.y - subnet.positions.visual.y >= LAYOUT.padTop);
});

test('adding a subnet workload refines its visual parent even when the canvas already has content', () => {
	const snapshot = hubSpoke();
	const first = projectGraphSnapshotToArchitecture({ ...snapshot, nodes: snapshot.nodes.slice(0, 1), edges: [] }).architecture;
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: first });
	const firewall = architecture.resources.find(resource => resource.id === 'azurerm_firewall.hub')!;
	assert.equal(visualParentId(firewall), 'azurerm_subnet.firewall');
	assert.equal(firewall.parentId, undefined);
	assert.deepEqual(architecture.resources[0].positions, first.resources[0].positions);
	assertTidy(architecture);
});

test('a peering stands in the network it starts from, not in the one it leads to', () => {
	const hub = hubSpoke();
	const peering = projectGraphSnapshotToArchitecture({ ...hub, nodes: [...hub.nodes, node('azurerm_virtual_network_peering', 'spoke_to_hub')], edges: [...hub.edges, ...uses('azurerm_virtual_network_peering.spoke_to_hub', 'azurerm_virtual_network.hub', 'azurerm_virtual_network.spoke', 'azurerm_resource_group.spoke')] }).architecture.resources.at(-1)!;
	assert.equal(visualParentId(peering), 'azurerm_virtual_network.spoke');
});

test('arranging new resources keeps locked resources still', () => {
	const { architecture } = projectGraphSnapshotToArchitecture(hubSpoke());
	const locked: Architecture = { ...architecture, resources: architecture.resources.map(resource => resource.id === 'azurerm_resource_group.spoke' ? { ...resource, canvasLocked: true } : resource) };
	const arranged = arrangeArchitecture(locked);
	const spoke = (value: Architecture) => value.resources.find(resource => resource.id === 'azurerm_resource_group.spoke')!.positions.visual;
	assert.deepEqual(spoke(arranged), spoke(locked));
});

test('light lines: container lines and a shared service\'s lines show only while an end is selected', () => {
	const service = (id: string, source: string, target: string) => ({ id, source: { kind: 'element' as const, elementId: source }, target: { kind: 'element' as const, elementId: target }, origin: { kind: 'service' as const, edgeKind: 'reference' } });
	const connections = [
		service('vm->rg', 'vm', 'rg'), service('vm->nic', 'vm', 'nic'),
		...['a', 'b', 'c', 'd', 'e'].map(name => service(name + '->law', name, 'law')),
	];
	const options = { showConnections: true, allDependencies: true, isContainer: (id: string) => id === 'rg' };
	const idle = designEdgePresentation({ connections }, [], { ...options, selectedIds: [] });
	assert.equal(idle.connections.get('vm->nic')?.visible, true);
	assert.equal(idle.connections.get('vm->rg')?.visible, false);
	assert.equal(idle.connections.get('a->law')?.visible, false);
	const picked = designEdgePresentation({ connections }, [], { ...options, selectedIds: ['rg'] });
	assert.equal(picked.connections.get('vm->rg')?.visible, true);
	assert.equal(picked.connections.get('vm->rg')?.flowing, true);
	assert.equal(designEdgePresentation({ connections }, [], { ...options, selectedIds: ['law'] }).connections.get('c->law')?.visible, true);
});

test('multi-VM stacks (NIC -> VM -> Disk -> Attachment) lay out in clean aligned horizontal rows on Turn 1', () => {
	const count = 6;
	const nodes = [
		node('azurerm_resource_group', 'rg'),
		node('azurerm_virtual_network', 'vnet'),
		node('azurerm_subnet', 'snet'),
		...Array.from({ length: count }, (_, i) => {
			const n = i + 1;
			return [
				node('azurerm_network_interface', `nic_${n}`),
				node('azurerm_linux_virtual_machine', `vm_${n}`),
				node('azurerm_managed_disk', `disk_${n}`),
				node('azurerm_virtual_machine_data_disk_attachment', `attach_${n}`),
			];
		}).flat(),
	];
	const edges = [
		...uses('azurerm_virtual_network.vnet', 'azurerm_resource_group.rg'),
		...uses('azurerm_subnet.snet', 'azurerm_virtual_network.vnet', 'azurerm_resource_group.rg'),
		...Array.from({ length: count }, (_, i) => {
			const n = i + 1;
			return [
				...uses(`azurerm_network_interface.nic_${n}`, 'azurerm_resource_group.rg', 'azurerm_subnet.snet'),
				...uses(`azurerm_linux_virtual_machine.vm_${n}`, 'azurerm_resource_group.rg', `azurerm_network_interface.nic_${n}`),
				...uses(`azurerm_managed_disk.disk_${n}`, 'azurerm_resource_group.rg'),
				...uses(`azurerm_virtual_machine_data_disk_attachment.attach_${n}`, `azurerm_linux_virtual_machine.vm_${n}`, `azurerm_managed_disk.disk_${n}`),
			];
		}).flat(),
	];
	const { architecture } = projectGraphSnapshotToArchitecture({
		workspaceId: 'w', architectureId: 'a', architectureName: 'Six VMs', sourceRevision: '2'.repeat(64),
		status: 'complete', nodes, edges, diagnostics: [],
	});
	assertTidy(architecture);
	const pos = (id: string) => architecture.resources.find(r => r.id === id)!.positions.visual;
	const nicXs = new Set<number>(), vmXs = new Set<number>(), diskXs = new Set<number>(), attachXs = new Set<number>();
	for (let n = 1; n <= count; n++) {
		const nic = pos(`azurerm_network_interface.nic_${n}`);
		const vm = pos(`azurerm_linux_virtual_machine.vm_${n}`);
		const disk = pos(`azurerm_managed_disk.disk_${n}`);
		const attach = pos(`azurerm_virtual_machine_data_disk_attachment.attach_${n}`);
		assert.ok(nic.x < vm.x && vm.x < disk.x && disk.x < attach.x, `row ${n} must flow NIC -> VM -> Disk -> Attachment: ${JSON.stringify({ nic, vm, disk, attach })}`);
		assert.equal(nic.y, vm.y, `row ${n} NIC and VM must share the same row`);
		assert.equal(vm.y, disk.y, `row ${n} VM and Disk must share the same row`);
		assert.equal(disk.y, attach.y, `row ${n} Disk and Attachment must share the same row`);
		nicXs.add(nic.x); vmXs.add(vm.x); diskXs.add(disk.x); attachXs.add(attach.x);
	}
	// All 6 rows sit in 4 single clean vertical columns (no 3+3 sub-column wrapping that crosses lines).
	assert.deepEqual([nicXs.size, vmXs.size, diskXs.size, attachXs.size], [1, 1, 1, 1]);
});
