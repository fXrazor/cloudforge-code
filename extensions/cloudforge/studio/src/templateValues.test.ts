/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// The Basic VNet template as Dale added it (20 Dec 2026): address_space set to 10.10.0.0/16 in the
// wizard, subnets carved with cidrsubnet. The canvas must show those ranges, not palette defaults.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { addressFindings, addressHint, addressRanges } from './networkAddressing.ts';
import { terraformCode } from './terraformProjection.ts';

const node = (id: string, resourceType: string, name: string) => ({ id, kind: 'resource', resourceType, name, label: name, hasSource: true, sourceFile: 'main.tf' });
const expr = (text: string) => ({ kind: 'expression', text });

function basicVnet() {
	const snapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'NEXT Project', sourceRevision: 'f'.repeat(64), status: 'complete' as const, diagnostics: [],
		nodes: [node('rg', 'azurerm_resource_group', 'main'), node('vnet', 'azurerm_virtual_network', 'main'), node('workload', 'azurerm_subnet', 'workload'), node('services', 'azurerm_subnet', 'services')],
		edges: [{ fromId: 'vnet', toId: 'rg', kind: 'reference' }, { fromId: 'workload', toId: 'vnet', kind: 'reference' }, { fromId: 'services', toId: 'vnet', kind: 'reference' }],
	};
	const architecture = projectGraphSnapshotToArchitecture(snapshot).architecture;
	const values = parseResourceValues({
		sourceRevision: 'f'.repeat(64),
		resources: [
			{ address: 'azurerm_resource_group.main', file: 'main.tf', attributes: { name: expr('"${var.prefix}-rg"'), location: expr('var.location') }, blocks: [] },
			{ address: 'azurerm_virtual_network.main', file: 'main.tf', attributes: { name: expr('"${var.prefix}-vnet"'), address_space: expr('[var.address_space]'), location: expr('azurerm_resource_group.main.location'), resource_group_name: expr('azurerm_resource_group.main.name') }, blocks: [] },
			{ address: 'azurerm_subnet.workload', file: 'main.tf', attributes: { name: { kind: 'literal', value: 'workload' }, address_prefixes: expr('[cidrsubnet(var.address_space, 4, 1)]'), resource_group_name: expr('azurerm_resource_group.main.name'), virtual_network_name: expr('azurerm_virtual_network.main.name') }, blocks: [] },
			{ address: 'azurerm_subnet.services', file: 'main.tf', attributes: { name: { kind: 'literal', value: 'services' }, address_prefixes: expr('[cidrsubnet(var.address_space, 4, 2)]'), resource_group_name: expr('azurerm_resource_group.main.name'), virtual_network_name: expr('azurerm_virtual_network.main.name') }, blocks: [] },
		],
		variables: [
			{ name: 'prefix', file: 'variables.tf', type: 'string', sensitive: false, default: { kind: 'literal', value: 'az-101' } },
			{ name: 'location', file: 'variables.tf', type: 'string', sensitive: false, default: { kind: 'literal', value: 'uksouth' } },
			{ name: 'address_space', file: 'variables.tf', type: 'string', sensitive: false, default: { kind: 'literal', value: '10.10.0.0/16' } },
		],
	})!;
	return hydrateResourceValues(architecture, snapshot, values.resources, values.variables);
}

test('a template subnet carved from var.address_space shows the range Terraform will use', () => {
	const architecture = basicVnet();
	const byId = (id: string) => architecture.resources.find(resource => resource.id === id)!;
	assert.deepEqual(addressRanges(byId('vnet'), architecture).map(item => item.value), ['10.10.0.0/16']);
	assert.deepEqual(addressRanges(byId('workload'), architecture).map(item => item.value), ['10.10.16.0/20']);
	assert.deepEqual(addressRanges(byId('services'), architecture).map(item => item.value), ['10.10.32.0/20']);
	// No palette defaults left behind: nothing claims 10.20.x, and the two subnets do not "overlap".
	assert.doesNotMatch(JSON.stringify(architecture.resources.map(resource => resource.settings)), /10\.20\./);
	assert.deepEqual(addressFindings(architecture).filter(item => /overlap/i.test(item.message)), []);
	const hint = addressHint(architecture, byId('vnet'), 'address_space')?.text ?? '';
	assert.match(hint, /In use: 10\.10\.16\.0\/20 \(workload\), 10\.10\.32\.0\/20 \(services\)\. Next free \/24: 10\.10\.0\.0\/24\./);
});

test('the template code is written back unchanged after the canvas reads it', () => {
	const architecture = basicVnet();
	assert.match(terraformCode(architecture, 'workload'), /address_prefixes\s*=\s*\[cidrsubnet\(var\.address_space, 4, 1\)\]/);
	assert.match(terraformCode(architecture, 'vnet'), /address_space\s*=\s*\[var\.address_space\]/);
});

test('the architecture overview shows the value Terraform will use next to the expression', async () => {
	const { summaryValue } = await import('./summaryValue.ts');
	const architecture = basicVnet();
	const byId = (id: string) => architecture.resources.find(resource => resource.id === id)!;
	const subnet = byId('workload');
	const prefixKey = Object.keys(subnet.settings).find(key => /address/i.test(key))!;
	assert.deepEqual(summaryValue(subnet, { kind: 'setting', name: prefixKey }, architecture), { resolved: '10.10.16.0/20', expression: '[cidrsubnet(var.address_space, 4, 1)]' });
	const vnet = byId('vnet');
	const spaceKey = Object.keys(vnet.settings).find(key => /address/i.test(key))!;
	assert.deepEqual(summaryValue(vnet, { kind: 'setting', name: spaceKey }, architecture), { resolved: '10.10.0.0/16', expression: '[var.address_space]' });
	assert.deepEqual(summaryValue(byId('rg'), { kind: 'name' }, architecture), { resolved: 'az-101-rg', expression: '"${var.prefix}-rg"' });
});
