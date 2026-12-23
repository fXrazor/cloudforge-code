/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardProblems } from './boardQuality.ts';
import { guidedProjection, proposedArchitecture, type ProposedNode } from './guidedProjection.ts';
import { resourceIdentity } from './resourceIdentity.ts';

const node = (address: string, ...dependsOn: string[]): ProposedNode => ({ address, change: 'Added', dependsOn });
const RG = 'azurerm_resource_group.app'; const VNET = 'azurerm_virtual_network.app'; const WEB = 'azurerm_subnet.web'; const DATA = 'azurerm_subnet.data';
const base = [node(RG), node(VNET, RG), node(WEB, VNET, RG)];
const more = [node(DATA, VNET, RG), node('azurerm_network_interface.web', WEB, RG), node('azurerm_linux_virtual_machine.web', 'azurerm_network_interface.web', RG), node('azurerm_storage_account.logs', RG)];

test('a proposed design is drawn in its networks and groups, without overlaps', () => {
	const { boxes, lines } = guidedProjection([...base, ...more]);
	const box = (address: string) => boxes.find(item => item.address === address)!;
	assert.equal(boxes.length, 7);
	assert.deepEqual([RG, VNET, WEB, 'azurerm_linux_virtual_machine.web'].map(address => [box(address).container, box(address).depth]), [[true, 0], [true, 1], [true, 2], [false, 3]]);
	// Boxes come before what they hold, so they are drawn behind it.
	assert.deepEqual(boxes.map(item => item.depth), boxes.map(item => item.depth).sort((a, b) => a - b));
	// Lying in a box says enough; only the machine and its interface need a line.
	assert.deepEqual(lines, [{ source: 'azurerm_network_interface.web', target: 'azurerm_linux_virtual_machine.web' }]);
	assert.deepEqual(boardProblems(proposedArchitecture([...base, ...more])), []);
});

test('what is on the canvas keeps its place, and the new part goes where the canvas will put it', () => {
	const before = proposedArchitecture(base);
	const moved = { ...before, resources: before.resources.map(resource => ({ ...resource, positions: { visual: { x: resource.positions.visual.x + 500, y: resource.positions.visual.y + 300 }, technical: resource.positions.technical } })) };
	const after = proposedArchitecture([...base, ...more], moved);
	for (const resource of moved.resources) {
		assert.deepEqual(after.resources.find(item => resourceIdentity(item) === resourceIdentity(resource))!.positions.visual, resource.positions.visual);
	}
	assert.equal(after.resources.length, 7);
	assert.deepEqual(boardProblems(after), []);
});

test('modules, data sources and unknown dependencies are drawn too', () => {
	const { boxes, lines } = guidedProjection([node('module.network'), node('data.azurerm_client_config.current'), node('azurerm_key_vault.main', 'data.azurerm_client_config.current', 'azurerm_subnet.gone')]);
	assert.deepEqual(boxes.map(box => [box.type, box.name]).sort(), [['azurerm_client_config', 'current'], ['azurerm_key_vault', 'main'], ['module', 'network']]);
	assert.deepEqual(lines, [{ source: 'data.azurerm_client_config.current', target: 'azurerm_key_vault.main' }]);
});
