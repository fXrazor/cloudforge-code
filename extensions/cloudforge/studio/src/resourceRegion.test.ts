/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { before, test } from 'node:test';
import { pickedValuePatch } from './additionalTerraform.ts';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { createHistory, historyReducer, type Architecture } from './model.ts';
import { regionSource, resourceRegion } from './resourceRegion.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { summaryValue } from './summaryValue.ts';
import { projectTechnicalGraph } from './technicalGraph.ts';
import { terraformCode } from './terraformProjection.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

const revision = 'a'.repeat(64);
const code = (text: string) => ({ kind: 'expression', text });
const text = (value: string) => ({ kind: 'literal', value });
type Values = Record<string, ReturnType<typeof code> | ReturnType<typeof text>>;

before(async () => {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes(['azurerm_resource_group', 'azurerm_linux_virtual_machine', 'azurerm_virtual_network', 'azurerm_subnet']);
});

/** A design read from Terraform files, as the app opens it. `parent` is the box a resource stands in. */
function open(resources: Record<string, { attributes: Values; parent?: string }>, variables: Record<string, string | undefined> = {}): Architecture {
	const nodes = Object.keys(resources).map(address => {
		const [resourceType, name] = address.split('.').slice(-2);
		return { id: address, kind: address.startsWith('data.') ? 'data' as const : 'resource' as const, resourceType, name, label: name, hasSource: true, sourceFile: 'main.tf' };
	});
	const graph: HostGraphSnapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: revision, status: 'complete', edges: [], diagnostics: [], nodes };
	const values = parseResourceValues({
		sourceRevision: revision,
		variables: Object.entries(variables).map(([name, value]) => ({ name, file: 'variables.tf', type: 'string', sensitive: false, ...(value === undefined ? {} : { default: text(value) }) })),
		resources: Object.entries(resources).map(([address, item]) => ({ address, file: 'main.tf', blocks: [], attributes: item.attributes })),
	})!;
	const architecture = hydrateResourceValues(projectGraphSnapshotToArchitecture(graph).architecture, graph, values.resources, values.variables);
	return { ...architecture, resources: architecture.resources.map(item => ({ ...item, parentId: resources[item.id].parent ?? item.parentId })) };
}
const find = (architecture: Architecture, id: string) => architecture.resources.find(item => item.id === id)!;
const group = 'azurerm_resource_group.main';
const vm = 'azurerm_linux_virtual_machine.vm';
const fromGroup = { location: code('azurerm_resource_group.main.location'), resource_group_name: code('azurerm_resource_group.main.name') };

test('a VM that takes its location from its resource group has the region of the group', () => {
	const architecture = open({ [group]: { attributes: { name: text('new-group-1'), location: text('australiaeast') } }, [vm]: { attributes: fromGroup } });
	assert.equal(find(architecture, vm).region, '', 'the VM itself holds no region: the case that hid every live list');
	assert.equal(resourceRegion(architecture, find(architecture, vm)).replace(/\s/g, '').toLowerCase(), 'australiaeast');
	assert.equal(regionSource(architecture, find(architecture, vm))?.id, group);
	assert.equal(summaryValue(find(architecture, vm), { kind: 'region' }, architecture)?.resolved?.replace(/\s/g, '').toLowerCase(), 'australiaeast');
	assert.ok(projectTechnicalGraph(architecture).nodes.find(node => node.id === vm)!.region.known, 'the globe and the graph place it too');
});

test('the region is followed through a variable, and stays unknown when the variable has no value', () => {
	const resources = { [group]: { attributes: { name: text('g'), location: code('var.location') } }, [vm]: { attributes: fromGroup } };
	const known = open(resources, { location: 'swedencentral' });
	assert.equal(resourceRegion(known, find(known, vm)), 'swedencentral');
	const unknown = open(resources, { location: undefined });
	assert.equal(resourceRegion(unknown, find(unknown, vm)), '');
	assert.equal(regionSource(unknown, find(unknown, vm))?.id, group, 'the form can say where to set it');
});

test('a resource inherits the region of the box it stands in, unless it sets its own', () => {
	const boxed = open({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: {}, parent: group } });
	assert.match(resourceRegion(boxed, find(boxed, vm)), /^uk ?south$/i);
	const own = open({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: { location: text('westeurope') } } });
	assert.match(resourceRegion(own, find(own, vm)), /^west ?europe$/i);
	const subnet = open({ 'azurerm_virtual_network.net': { attributes: { location: text('uksouth') } }, 'azurerm_subnet.app': { attributes: {}, parent: 'azurerm_virtual_network.net' } });
	assert.match(resourceRegion(subnet, find(subnet, 'azurerm_subnet.app')), /^uk ?south$/i, 'a subnet is where its network is');
});

test('an existing resource group read from Azure gives its region once the account list knows it', () => {
	const architecture = open({ 'data.azurerm_resource_group.main': { attributes: { name: text('rg-live') } }, [vm]: { attributes: { location: code('data.azurerm_resource_group.main.location') } } });
	assert.equal(resourceRegion(architecture, find(architecture, vm)), '');
	assert.equal(resourceRegion(architecture, find(architecture, vm), item => item.settings.name === 'rg-live' ? 'northeurope' : undefined), 'northeurope');
});

test('references that go round in a circle do not hang', () => {
	const architecture = open({ 'azurerm_resource_group.a': { attributes: { location: code('azurerm_resource_group.b.location') } }, 'azurerm_resource_group.b': { attributes: { location: code('azurerm_resource_group.a.location') } } });
	assert.equal(resourceRegion(architecture, find(architecture, 'azurerm_resource_group.a')), '');
});

test('a value picked from a live list replaces the variable or expression, in one undo step', () => {
	const architecture = open({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: { ...fromGroup, size: code('var.vm_size') } } }, { vm_size: 'Standard_D4s_v5' });
	assert.match(terraformCode(architecture, vm), /size\s+= var\.vm_size/);
	const setting = Object.keys(find(architecture, vm).settings).find(name => name.toLowerCase() === 'size')!;
	let history = createHistory(architecture);
	history = historyReducer(history, { type: 'update', id: vm, patch: pickedValuePatch(find(architecture, vm), setting, 'Standard_B2s_v2') });
	assert.match(terraformCode(history.present, vm), /size\s+= "Standard_B2s_v2"/);
	history = historyReducer(history, { type: 'update', id: vm, patch: pickedValuePatch(find(history.present, vm), 'resource_group_name', 'rg-live') });
	assert.match(terraformCode(history.present, vm), /resource_group_name\s+= "rg-live"/);
	assert.match(terraformCode(history.present, vm), /location\s+= azurerm_resource_group\.main\.location/, 'other expressions stay');
	history = historyReducer(historyReducer(history, { type: 'undo' }), { type: 'undo' });
	assert.match(terraformCode(history.present, vm), /size\s+= var\.vm_size/);
});
