/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { addedSummary, detectAddedIds } from './blockAdded.ts';
import { viewToShow } from './fitCanvas.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';

const resource = (id: string, type: string, label: string, name: string, parentId?: string): Resource => ({
	id, kind: 'generic', provider: 'azure',
	catalogue: { type, label, service: 'Network', category: 'Network', icon: '', fields: [] },
	name, region: 'uksouth', settings: {}, blocks: [], parentId,
	positions: { visual: { x: 100, y: 100 }, technical: { x: 100, y: 100 } },
});

const note = (id: string, text = ''): BoardItem => ({
	id, kind: 'note', text, width: 220, height: 140, members: [],
	positions: { visual: { x: 50, y: 50 }, technical: { x: 50, y: 50 } },
});

test('detectAddedIds finds newly added resources and drawings without false positives on host rekeys', () => {
	const vnet = resource('node-1', 'azurerm_virtual_network', 'Virtual network', 'main');
	const before: Architecture = { name: 'A', resources: [vnet], items: [], connections: [] };

	// Host refresh renumbers node-1 -> node-2 for the same Terraform address: nothing was added.
	const rekeyed: Architecture = { name: 'A', resources: [{ ...vnet, id: 'node-2' }], items: [], connections: [] };
	assert.deepEqual(detectAddedIds(before, rekeyed), []);

	// Real add: a subnet joins the virtual network.
	const subnet = resource('sub-1', 'azurerm_subnet', 'Subnet', 'app', 'node-1');
	const withSubnet: Architecture = { name: 'A', resources: [vnet, subnet], items: [], connections: [] };
	assert.deepEqual(detectAddedIds(before, withSubnet), ['sub-1']);

	// Deleting a resource adds nothing.
	assert.deepEqual(detectAddedIds(withSubnet, before), []);

	// Many blocks at once return every new id in one batch.
	const batch: Architecture = {
		name: 'A',
		resources: [vnet, subnet, resource('r2', 'azurerm_storage_account', 'Storage account', 'st1')],
		items: [note('n1'), note('n2'), note('n3'), note('n4')],
		connections: [],
	};
	assert.equal(detectAddedIds(before, batch).length, 6);
});

test('addedSummary describes what was added and where in plain words', () => {
	const vnet = resource('vnet-1', 'azurerm_virtual_network', 'Virtual network', 'main');
	const subnet = resource('sub-1', 'azurerm_subnet', 'Subnet', 'app', 'vnet-1');
	const st = resource('st-1', 'azurerm_storage_account', 'Storage account', 'data');
	const frame: BoardItem = { id: 'f-1', kind: 'frame', text: 'DMZ', width: 500, height: 300, members: ['n-1'], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } };
	const sticky = note('n-1');
	const looseSticky = note('n-2');
	const arch: Architecture = { name: 'A', resources: [vnet, subnet, st], items: [frame, sticky, looseSticky], connections: [] };

	assert.equal(addedSummary(arch, ['sub-1']), 'Subnet added to Virtual network main');
	assert.equal(addedSummary(arch, ['st-1']), 'Storage account added');
	assert.equal(addedSummary(arch, ['n-1']), 'Sticky note added to frame DMZ');
	assert.equal(addedSummary(arch, ['n-2']), 'Sticky note added');
	assert.equal(addedSummary(arch, ['sub-1', 'st-1', 'n-1', 'n-2', 'f-1', 'vnet-1']), '6 blocks added');
	assert.equal(addedSummary(arch, ['sub-1', 'st-1'], 'Claude'), '2 blocks added by Claude');
	assert.equal(addedSummary(arch, []), '');
});

test('canvas stays still when a new block lands in view and pans minimally when out of view', () => {
	const pane = { width: 1200, height: 800 };
	const view = { x: 0, y: 0, zoom: 1 };
	assert.equal(viewToShow({ x: 300, y: 200, width: 120, height: 96 }, view, pane), undefined, 'in view: no jump');
	const panned = viewToShow({ x: 1600, y: 200, width: 120, height: 96 }, view, pane);
	assert.ok(panned, 'out of view: pans to show');
	assert.equal(panned.zoom, 1, 'keeps zoom when block fits');
	assert.equal(panned.y, 0, 'only moves along the axis needed');
});
