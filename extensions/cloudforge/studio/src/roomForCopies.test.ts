/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardProblems } from './boardQuality.ts';
import { applyCanvasCommand } from './canvasOperations.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';
import { copiesNeedRoom, makeRoomForDrawnCopies } from './roomForCopies.ts';
import { applyTemplateLayout, type TemplateLayout } from './templateLayout.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const block = (type: string, name: string, x: number, y: number, more: Partial<Resource> = {}): Resource => ({ id: name, kind: 'generic', provider: 'azure', name, terraformName: name, region: '', settings: {}, blocks: [], catalogue: { type, label: type, service: '', category: '', icon: '', fields: [] }, positions: at(x, y), ...more });
const twice = { meta: { forEach: 'toset(["api", "app"])' } };
const place = (architecture: Architecture, id: string) => architecture.resources.find(resource => resource.id === id)!.positions.visual;

/** The resource group of a site in the "app-gateway-waf-hub" template: rows 120 apart, for one icon each, and the network under them. */
const site = (): Architecture => {
	const group = { visualParentId: 'site' };
	return {
		name: 'x', connections: [], items: [], resources: [
			block('azurerm_resource_group', 'site', 808, 0, { kind: 'group', containerSize: { width: 812, height: 560 } }),
			block('azurerm_network_security_group', 'nsg', 840, 80, { ...group, ...twice }), block('azurerm_network_security_rule', 'from_gateway', 1020, 80, { ...group, ...twice }), block('azurerm_service_plan', 'plan', 1380, 80, { ...group, ...twice }),
			block('azurerm_resource_group_policy_assignment', 'private', 840, 200, { ...group, ...twice }), block('azurerm_resource_group_policy_assignment', 'https', 1020, 200, { ...group, ...twice }), block('azurerm_public_ip', 'one', 1380, 200, group),
			block('azurerm_virtual_network', 'net', 840, 320, { ...group, kind: 'network', containerSize: { width: 732, height: 200 } }), block('azurerm_public_ip', 'inside', 900, 400, { visualParentId: 'net' }),
			block('azurerm_storage_account', 'below', 840, 620), block('azurerm_storage_account', 'left', 100, 80),
		]
	};
};
const problems = (architecture: Architecture) => boardProblems(architecture).filter(problem => problem.kind !== 'crossed');

test('copies get their room: rows move down whole, in the same order, and boxes grow with them', () => {
	const before = site(); assert.ok(problems(before).some(problem => problem.id === 'from_gateway' && problem.with === 'https'), 'the fault from the report');
	const after = makeRoomForDrawnCopies(before);
	assert.deepEqual(problems(after), []);
	for (const id of ['site', 'nsg', 'from_gateway', 'plan', 'left']) { assert.deepEqual(place(after, id), place(before, id), id); }
	assert.equal(place(after, 'https').x, 1020); assert.ok(place(after, 'https').y > 200);
	assert.deepEqual([place(after, 'private').y, place(after, 'one').y], [place(after, 'https').y, place(after, 'https').y], 'what stood in line still does');
	assert.deepEqual([place(after, 'inside').x - place(after, 'net').x, place(after, 'inside').y - place(after, 'net').y], [60, 80], 'a box takes along what is in it');
	assert.ok(place(after, 'below').y > 620, 'and what stands under the box that grew');
	assert.equal(makeRoomForDrawnCopies(after), after, 'a second time changes nothing');
});

test('without copies nothing moves, whatever lies on what', () => {
	const plain = site(); const single: Architecture = { ...plain, resources: plain.resources.map(({ meta: _meta, ...resource }) => ({ ...resource, positions: at(0, 0) })) };
	assert.equal(makeRoomForDrawnCopies(single), single);
});

test('locked elements stay, and drawings go with the row they stand in', () => {
	const design = site(); const note = (id: string, x: number, y: number): BoardItem => ({ id, kind: 'note', text: id, width: 60, height: 40, positions: at(x, y), members: [] });
	design.resources = design.resources.map(resource => resource.id === 'one' ? { ...resource, canvasLocked: true } : resource); design.items = [note('beside', 1500, 210), note('away', 100, 20)];
	const after = makeRoomForDrawnCopies(design); const item = (id: string) => after.items.find(entry => entry.id === id)!.positions.visual;
	assert.deepEqual(place(after, 'one'), { x: 1380, y: 200 });
	assert.equal(item('beside').y - 210, place(after, 'https').y - 200); assert.deepEqual(item('away'), { x: 100, y: 20 });
});

test('a template that is added moves only its own blocks, and the canvas stays the person\'s', () => {
	const design = site(); const mine = block('azurerm_storage_account', 'mine', 0, 0); const user: Architecture = { ...design, layoutOrigin: 'user', resources: [mine, ...design.resources] };
	const layout: TemplateLayout = { schemaVersion: '1.0.0', resources: Object.fromEntries(design.resources.map(resource => [`${resource.catalogue!.type}.${resource.id}`, { position: resource.positions.visual, visualParent: resource.visualParentId ? `${design.resources.find(parent => parent.id === resource.visualParentId)!.catalogue!.type}.${resource.visualParentId}` : null, ...(resource.containerSize ? { containerSize: resource.containerSize } : {}) }])) };
	const added = applyTemplateLayout(user, layout, { placement: 'beside' });
	assert.deepEqual([added.missing, added.architecture.layoutOrigin, place(added.architecture, 'mine')], [[], 'user', { x: 0, y: 0 }]); assert.deepEqual(problems(added.architecture), []);
	assert.equal(applyTemplateLayout(design, layout, { placement: 'asIs' }).architecture.layoutOrigin, 'template');
});

test('on a canvas a person arranged it is a command, offered only when copies lie on something', () => {
	const design = site(); assert.deepEqual([copiesNeedRoom(design, ['https']), copiesNeedRoom(design, ['site']), copiesNeedRoom(design, ['left']), copiesNeedRoom(design, [])], [true, true, false, false]);
	const after = applyCanvasCommand(design, { kind: 'makeRoom' }); assert.deepEqual(problems(after), []); assert.equal(copiesNeedRoom(after, ['https']), false);
});
