/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleArchitecture } from './fixture.ts';
import { resourceDefinition } from './fixture.ts';
import type { Architecture, Resource, ResourceKind } from './model.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';
import { projectGraphSnapshotToArchitecture, buildHostViewState } from './serviceAdapter.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { isResourceContainer, visualAncestors } from './resourceHierarchy.ts';
import { applyTemplateLayout, buildTemplateLayout, parseTemplateLayout, PLACEMENT_GAP, templateLayoutAddresses } from './templateLayout.ts';

const VNET = 'azurerm_virtual_network.vnet-production';
const SUBNET = 'azurerm_subnet.snet-applications';
const VM = 'azurerm_linux_virtual_machine.vm-application';
const NIC = 'azurerm_network_interface.nic-application';
const RG = 'azurerm_resource_group.rg-production';

function byAddress(architecture: Architecture, address: string): Resource {
	return architecture.resources.find(resource => resourceIdentity(resource) === address)!;
}

/** The same resources as the fixture, piled at the origin with nothing nested, as a fresh graph arrives. */
function freshlyLoaded(source: Architecture): Architecture {
	return {
		...source,
		items: [],
		connections: [],
		resources: source.resources.map(resource => ({ ...resource, id: 'new-' + resource.id, parentId: undefined, visualParentId: undefined, containerSize: undefined, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } })),
	};
}

test('the whole canvas becomes a layout keyed by address, moved to the origin', () => {
	const layout = buildTemplateLayout(sampleArchitecture());
	assert.equal(layout.schemaVersion, '1.0.0');
	assert.equal(Object.keys(layout.resources).length, 9);
	// The resource group is the top-left element at 20,30.
	assert.deepEqual(layout.resources[RG].position, { x: 0, y: 0 });
	assert.deepEqual(layout.resources[VNET].position, { x: 80, y: 150 });
	assert.deepEqual(layout.resources[VNET].containerSize, { width: 640, height: 570 });
	assert.equal(layout.resources[SUBNET].visualParent, VNET);
	assert.equal(layout.resources[VM].visualParent, SUBNET);
	// Both frames come along with the whole canvas; design connectors name addresses.
	assert.equal(layout.items?.length, 2);
	assert.ok(layout.connections?.some(c => c.source === VNET && c.target === SUBNET));
	assert.ok(!JSON.stringify(layout).includes('"id":"network-subnet"'), 'connector ids stay behind');
});

test('a selection keeps only its resources, its own nesting and the connectors between them', () => {
	const layout = buildTemplateLayout(sampleArchitecture(), new Set([SUBNET, VM, NIC]));
	assert.deepEqual(Object.keys(layout.resources).sort(), [NIC, SUBNET, VM].sort());
	// The subnet sat in the network, which is not kept, so it has no parent in the template.
	assert.equal(layout.resources[SUBNET].visualParent, undefined);
	assert.equal(layout.resources[VM].visualParent, SUBNET);
	// The subnet was the top-left of the selection at 135,275.
	assert.deepEqual(layout.resources[SUBNET].position, { x: 0, y: 0 });
	assert.equal(layout.items, undefined, 'frames with no members inside the selection stay behind');
	assert.equal(layout.connections, undefined);
});

test('a layout lands beside what is already on the canvas and nests by address', () => {
	const sample = sampleArchitecture();
	const layout = buildTemplateLayout(sample, new Set([VNET, SUBNET, VM, NIC]));
	// Leave room for the NIC's label on the left of the icon.
	layout.resources[NIC].position!.x += 20;
	const existing: Architecture = {
		name: 'Target', items: [], connections: [],
		resources: [{ id: 'old', kind: 'storage', provider: 'azure', name: 'st-old', region: 'UK South', settings: {}, blocks: [], positions: { visual: { x: 40, y: 60 }, technical: { x: 40, y: 60 } }, containerSize: { width: 300, height: 200 } }],
	};
	const added = freshlyLoaded({ ...sample, resources: sample.resources.filter(r => ['network', 'subnet', 'vm', 'nic'].includes(r.id)) });
	const canvas: Architecture = { ...existing, resources: [...existing.resources, ...added.resources] };
	let n = 0;
	const result = applyTemplateLayout(canvas, layout, { placement: 'beside', newId: () => 'id-' + n++ });
	assert.equal(result.placed, 4);
	assert.deepEqual(result.missing, []);
	const vnet = byAddress(result.architecture, VNET);
	assert.deepEqual(vnet.positions.visual, { x: 40 + 300 + PLACEMENT_GAP, y: 60 });
	assert.deepEqual(vnet.containerSize, { width: 640, height: 570 });
	assert.equal(byAddress(result.architecture, SUBNET).visualParentId, vnet.id);
	assert.equal(byAddress(result.architecture, VM).visualParentId, byAddress(result.architecture, SUBNET).id);
	// The resource that was already there does not move.
	assert.deepEqual(result.architecture.resources.find(r => r.id === 'old')!.positions.visual, { x: 40, y: 60 });
});

test('an authored box contains its children even without a Terraform container type or saved size', () => {
	const source = sampleArchitecture();
	const sample = freshlyLoaded({ ...source, resources: source.resources.filter(resource => resource.id === 'nic' || resource.id === 'vm') });
	const result = applyTemplateLayout(sample, {
		schemaVersion: '1.0.0',
		resources: {
			[NIC]: { position: { x: 0, y: 0 }, visualParent: null },
			[VM]: { position: { x: 40, y: 60 }, visualParent: NIC },
		},
	}, { placement: 'asIs' }).architecture;
	const parent = byAddress(result, NIC);
	const child = byAddress(result, VM);
	assert.ok(isResourceContainer(parent));
	assert.equal(visualAncestors(result, child)[0]?.id, parent.id);
	assert.equal(child.parentId, undefined);
	assert.ok(child.positions.visual.x > parent.positions.visual.x);
	assert.ok(child.positions.visual.y > parent.positions.visual.y);
	assert.ok(child.positions.visual.x + 48 < parent.positions.visual.x + parent.containerSize!.width);
	assert.ok(child.positions.visual.y + 48 < parent.positions.visual.y + parent.containerSize!.height);
});

test('remapped addresses, drawings, connectors and groups follow the template', () => {
	const sample = sampleArchitecture();
	const withGroup: Architecture = { ...sample, groups: [{ id: 'g1', label: 'App', members: ['vm', 'nic'] }], items: [...sample.items, { id: 'note', kind: 'note', text: 'Patch window', positions: { visual: { x: 425, y: 300 }, technical: { x: 425, y: 300 } }, width: 120, height: 60, members: ['vm'] }] };
	const layout = parseTemplateLayout(JSON.parse(JSON.stringify(buildTemplateLayout(withGroup))))!;
	const loaded = freshlyLoaded(sample);
	// Adding renamed the VM because the architecture already had one with that name.
	const renamed = loaded.resources.map(r => r.id === 'new-vm' ? { ...r, terraformName: 'vm-application_2' } : r);
	const remaps = { [VM]: 'azurerm_linux_virtual_machine.vm-application_2' };
	assert.ok(templateLayoutAddresses(layout, remaps).includes('azurerm_linux_virtual_machine.vm-application_2'));
	let n = 0;
	const result = applyTemplateLayout({ ...loaded, resources: renamed }, layout, { placement: 'asIs', remaps, newId: () => 'id-' + n++ });
	assert.equal(result.placed, 9);
	const vm = result.architecture.resources.find(r => r.id === 'new-vm')!;
	assert.equal(vm.visualParentId, 'new-subnet');
	assert.equal(result.architecture.items.length, 3);
	assert.deepEqual(result.architecture.items.find(i => i.text === 'Patch window')!.members, ['new-vm']);
	assert.equal(result.architecture.connections.length, 5);
	assert.deepEqual(result.architecture.groups?.[0].members, ['new-vm', 'new-nic']);
});

test('addresses that are not on the canvas yet are reported, and bad layouts are refused', () => {
	const layout = buildTemplateLayout(sampleArchitecture());
	const result = applyTemplateLayout({ name: 'Empty', resources: [], items: [], connections: [] }, layout, { placement: 'beside' });
	assert.equal(result.placed, 0);
	assert.equal(result.missing.length, 9);
	assert.equal(parseTemplateLayout({ resources: {} }), undefined);
	assert.equal(parseTemplateLayout({ schemaVersion: '2.0.0', resources: {} }), undefined);
	const cleaned = parseTemplateLayout({ schemaVersion: '1.0.0', resources: { 'bad address!': { position: { x: 1, y: 2 } }, 'aws_vpc.main': { position: { x: 'a' }, containerSize: { width: -1, height: 5 } } } })!;
	assert.deepEqual(Object.keys(cleaned.resources), ['aws_vpc.main']);
	assert.deepEqual(cleaned.resources['aws_vpc.main'], {});
});

test('a template-created subnet stays inside its VNet after a canvas refresh', () => {
	// Apply a template that nests the subnet in the VNet, then refresh the canvas from a fresh
	// graph snapshot (the live-refresh path). The subnet must keep its VNet container.
	const sample = sampleArchitecture();
	const layout = buildTemplateLayout(sample, new Set([VNET, SUBNET, VM, NIC]));
	const added = freshlyLoaded({ ...sample, resources: sample.resources.filter(r => ['network', 'subnet', 'vm', 'nic'].includes(r.id)) });
	let n = 0;
	const applied = applyTemplateLayout({ name: 'T', items: [], connections: [], resources: added.resources }, layout, { placement: 'asIs', newId: () => 'tpl-' + n++ }).architecture;
	const subnetBefore = byAddress(applied, SUBNET);
	const vnetBefore = byAddress(applied, VNET);
	assert.equal(subnetBefore.visualParentId, vnetBefore.id, 'the template nested the subnet in the VNet');

	// A refresh rebuilds resources from the graph; the previous architecture carries the template layout.
	const nodes = applied.resources.map(resource => ({ id: resource.id, kind: 'resource' as const, resourceType: resourceDefinition(resource).type, name: resource.name, label: resource.name, hasSource: true }));
	const snapshot: HostGraphSnapshot = { workspaceId: 'ws-tpl', architectureId: 'arch-tpl', architectureName: 'T', sourceRevision: 'd'.repeat(64), status: 'complete', nodes, edges: [], diagnostics: [] };
	const refreshed = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: applied }).architecture;
	const subnetAfter = refreshed.resources.find(resource => resource.id === subnetBefore.id)!;
	const vnetAfter = refreshed.resources.find(resource => resource.id === vnetBefore.id)!;
	assert.equal(subnetAfter.visualParentId, vnetAfter.id, 'the subnet stays in its VNet across the refresh');
	assert.equal(visualAncestors(refreshed, subnetAfter)[0]?.id, vnetAfter.id);
});

test('a template that nests a new subnet in an already-present VNet keeps the container', () => {
	const sample = sampleArchitecture();
	const vnet = byAddress(sample, VNET);
	// The VNet is already on the canvas; the template adds only the subnet into it. A template
	// authored to extend an existing network names the VNet address as the subnet's parent even
	// though the VNet is not part of the placement set.
	const existing: Architecture = {
		name: 'T', items: [], connections: [],
		resources: [{ ...vnet, id: 'vnet-live', visualParentId: null, containerSize: { width: 640, height: 570 }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } }],
	};
	const added = freshlyLoaded({ ...sample, resources: sample.resources.filter(r => r.id === 'subnet') });
	const layout = parseTemplateLayout({
		schemaVersion: '1.0.0',
		resources: { [SUBNET]: { position: { x: 40, y: 40 }, visualParent: VNET } },
	})!;
	assert.equal(layout.resources[SUBNET].visualParent, VNET);
	let n = 0;
	const result = applyTemplateLayout({ ...existing, resources: [...existing.resources, ...added.resources] }, layout, { placement: 'asIs', newId: () => 'sub-' + n++ }).architecture;
	const subnet = byAddress(result, SUBNET);
	assert.equal(subnet.visualParentId, 'vnet-live', 'the subnet nests in the pre-existing VNet');
});

test('a template-created subnet stays inside its VNet after close and reopen', () => {
	// Apply a template nesting the subnet in the VNet, persist the view state, then reopen from a
	// fresh graph with renumbered ids (no in-memory previous architecture). The subnet must keep
	// its VNet container by following the saved addresses.
	const sample = sampleArchitecture();
	const layout = buildTemplateLayout(sample, new Set([VNET, SUBNET, VM, NIC]));
	const added = freshlyLoaded({ ...sample, resources: sample.resources.filter(r => ['network', 'subnet', 'vm', 'nic'].includes(r.id)) });
	let n = 0;
	const applied = applyTemplateLayout({ name: 'T', items: [], connections: [], resources: added.resources }, layout, { placement: 'asIs', newId: () => 'tpl-' + n++ }).architecture;
	const subnetBefore = byAddress(applied, SUBNET);
	const vnetBefore = byAddress(applied, VNET);
	assert.equal(subnetBefore.visualParentId, vnetBefore.id);

	const viewState = buildHostViewState({ architecture: applied, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
	// Reopen: the service renumbers every node id; only the saved addresses carry identity across.
	const nodes = applied.resources.map((resource, i) => ({ id: 're-' + i, kind: 'resource' as const, resourceType: resourceDefinition(resource).type, name: resource.name, label: resource.name, hasSource: true }));
	const snapshot: HostGraphSnapshot = { workspaceId: 'ws-tpl', architectureId: 'arch-tpl', architectureName: 'T', sourceRevision: 'e'.repeat(64), status: 'complete', nodes, edges: [], diagnostics: [] };
	const reopened = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	const subnetAfter = reopened.resources.find(resource => resourceIdentity(resource) === SUBNET)!;
	const vnetAfter = reopened.resources.find(resource => resourceIdentity(resource) === VNET)!;
	assert.equal(subnetAfter.visualParentId, vnetAfter.id, 'the subnet stays in its VNet across close/reopen');
	assert.equal(visualAncestors(reopened, subnetAfter)[0]?.id, vnetAfter.id);
});

test('the existing-container nesting fix is provider-generic (AWS subnet→VPC, GCP subnetwork→network)', () => {
	const res = (id: string, kind: ResourceKind, type: string, name: string, provider: Resource['provider']): Resource => ({
		id, kind, provider, name, terraformName: name, region: 'r', settings: {}, blocks: [],
		catalogue: { type, label: name, service: type, category: 'Network', icon: 'catalog-icons/other.svg', fields: [] },
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
	});
	const cases: { parentType: string; parentName: string; childType: string; childName: string; provider: Resource['provider'] }[] = [
		{ provider: 'aws', parentType: 'aws_vpc', parentName: 'main', childType: 'aws_subnet', childName: 'app' },
		{ provider: 'gcp', parentType: 'google_compute_network', parentName: 'main', childType: 'google_compute_subnetwork', childName: 'app' },
	];
	for (const test of cases) {
		const parentAddress = `${test.parentType}.${test.parentName}`;
		const childAddress = `${test.childType}.${test.childName}`;
		const existing: Architecture = {
			name: 'T', items: [], connections: [],
			resources: [{ ...res('parent-live', 'network', test.parentType, test.parentName, test.provider), id: 'parent-live', visualParentId: null, containerSize: { width: 640, height: 570 } }],
		};
		const child = freshlyLoaded({ name: 'c', items: [], connections: [], resources: [res('child-new', 'subnet', test.childType, test.childName, test.provider)] });
		const layout = parseTemplateLayout({ schemaVersion: '1.0.0', resources: { [childAddress]: { position: { x: 40, y: 40 }, visualParent: parentAddress } } })!;
		let n = 0;
		const result = applyTemplateLayout({ ...existing, resources: [...existing.resources, ...child.resources] }, layout, { placement: 'asIs', newId: () => `${test.provider}-` + n++ }).architecture;
		const placed = result.resources.find(resource => resourceIdentity(resource) === childAddress)!;
		assert.equal(placed.visualParentId, 'parent-live', `${childAddress} nests in the pre-existing ${parentAddress}`);
	}
});

test('template positions stay exact (0px shift) across restart (renumbered ids) and in-session refresh', () => {
	const sample = sampleArchitecture();
	const layout = buildTemplateLayout(sample, new Set([VNET, SUBNET, VM, NIC]));
	const added = freshlyLoaded({ ...sample, resources: sample.resources.filter(r => ['network', 'subnet', 'vm', 'nic'].includes(r.id)) });
	let n = 0;
	const applied = applyTemplateLayout({ name: 'T', items: [], connections: [], resources: added.resources }, layout, { placement: 'asIs', newId: () => 'tpl-' + n++ }).architecture;
	const viewState = buildHostViewState({ architecture: applied, mode: 'visual', theme: 'dark', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });

	// Simulate restart with renumbered graph ids from the Rust service.
	const nodes = applied.resources.map((resource, i) => ({ id: 'restart-' + i, kind: 'resource' as const, resourceType: resourceDefinition(resource).type, name: resource.name, label: resource.name, hasSource: true }));
	const snapshot: HostGraphSnapshot = { workspaceId: 'ws-tpl', architectureId: 'arch-tpl', architectureName: 'T', sourceRevision: 'f'.repeat(64), status: 'complete', nodes, edges: [], diagnostics: [] };
	const reopened = projectGraphSnapshotToArchitecture(snapshot, { viewState }).architecture;
	for (const before of applied.resources) {
		const addr = resourceIdentity(before);
		const after = reopened.resources.find(r => resourceIdentity(r) === addr)!;
		assert.deepEqual(after.positions.visual, before.positions.visual, `${addr} visual position stays exact on restart`);
	}

	// Simulate an in-session refresh while the architecture is already open.
	const refreshed = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: reopened, viewState }).architecture;
	for (const before of reopened.resources) {
		const addr = resourceIdentity(before);
		const after = refreshed.resources.find(r => resourceIdentity(r) === addr)!;
		assert.deepEqual(after.positions.visual, before.positions.visual, `${addr} visual position stays exact on refresh`);
	}
});

test('a resource page travels with the template, and one the user wrote is kept', () => {
	const source = sampleArchitecture();
	const written = { ...source, resources: source.resources.map(resource => resourceIdentity(resource) === VM ? { ...resource, doc: { kind: 'note' as const, body: 'Runs the app.' } } : resource) };
	const layout = parseTemplateLayout(JSON.parse(JSON.stringify(buildTemplateLayout(written))))!;
	assert.deepEqual(layout.resources[VM].doc, { kind: 'note', body: 'Runs the app.' });
	assert.equal(byAddress(applyTemplateLayout(freshlyLoaded(source), layout, { placement: 'asIs' }).architecture, VM).doc?.body, 'Runs the app.');
	const own = freshlyLoaded(source);
	own.resources = own.resources.map(resource => resourceIdentity(resource) === VM ? { ...resource, doc: { kind: 'runbook', body: 'Mine.' } } : resource);
	assert.equal(byAddress(applyTemplateLayout(own, layout, { placement: 'asIs' }).architecture, VM).doc?.body, 'Mine.');
	assert.equal(parseTemplateLayout({ schemaVersion: '1.0.0', resources: { [VM]: { doc: { kind: 'evil', body: 'x' } } } })!.resources[VM].doc, undefined);
});
