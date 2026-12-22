/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { clearSpot, componentName, makeComponent, parseComponent, placeComponent, readLocalComponents, writeLocalComponents } from './components.ts';
import type { Architecture, Resource } from './model.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const resource = (id: string, extra: Partial<Resource>): Resource => ({ id, kind: 'compute', provider: 'azure', name: id, region: 'UK South', settings: {}, blocks: [], positions: at(100, 100), ...extra } as Resource);
const variable = (id: string, name: string) => ({ id, name, type: 'string', description: '', sensitive: false, updatedAt: '' }) as NonNullable<Architecture['variables']>[number];

const design: Architecture = {
	name: 'Shop',
	variables: [variable('v1', 'vm_size'), variable('v2', 'unused')],
	resources: [
		resource('rg', { kind: 'group', positions: at(0, 0) }),
		resource('vm', {
			parentId: 'rg', hasSource: true, sourceFile: 'compute.tf', sourceLine: 4, positions: at(300, 200),
			settings: { 'Size': 'Standard_B2s', 'admin_password': 'hunter2' }, fieldBindings: { 'setting:Size': { variableId: 'v1' } },
			resourceRefs: { 'setting:network_interface_ids': { refs: [{ resourceId: 'nic', attribute: 'id' }, { resourceId: 'gone', attribute: 'id' }] }, 'setting:resource_group_name': { refs: [{ resourceId: 'rg', attribute: 'name' }] } },
			meta: { dependsOn: ['nic', 'rg'] },
		}),
		resource('nic', { kind: 'network', positions: at(100, 200) }),
	],
	items: [{ id: 'note', kind: 'note', text: 'Web tier', positions: at(100, 300), width: 200, height: 100, members: [] }],
	connections: [{ id: 'l', source: { kind: 'element', elementId: 'nic' }, target: { kind: 'element', elementId: 'vm' }, points: [{ x: 150, y: 150 }, { x: 250, y: 150 }] }],
};
let count = 0; const makeId = () => 'new-' + ++count;

test('a component keeps settings, variables and inner links, and leaves secrets and outside links behind', () => {
	const part = makeComponent(design, ['vm', 'nic', 'note'])!;
	const vm = part.resources.find(item => item.id === 'vm')!;
	assert.deepEqual(vm.settings, { Size: 'Standard_B2s' });
	assert.doesNotMatch(JSON.stringify(part), /hunter2|compute\.tf/);
	assert.deepEqual(vm.resourceRefs, { 'setting:network_interface_ids': { refs: [{ resourceId: 'nic', attribute: 'id' }] } });
	assert.deepEqual(vm.meta?.dependsOn, ['nic']);
	assert.equal(vm.parentId, undefined); assert.equal(vm.hasSource, undefined);
	assert.deepEqual(part.variables?.map(item => item.name), ['vm_size']);
	assert.equal(part.connections.length, 1);
	assert.equal(componentName(part), 'vm + 2 more');
	assert.equal(makeComponent(design, []), undefined);
	assert.equal(design.resources[1].settings.admin_password, 'hunter2', 'the design itself is untouched');
});

test('placed on another architecture it keeps its names, adds its variable, and lands where asked', () => {
	const part = makeComponent(design, ['vm', 'nic', 'note'])!;
	const other: Architecture = { name: 'Other', resources: [], items: [], connections: [] };
	const { ids, command } = placeComponent(part, other, { x: 1000, y: 1000 }, makeId);
	const placed = applyCanvasCommand(other, command);
	assert.deepEqual(placed.resources.map(item => item.name).sort(), ['nic', 'vm']);
	assert.equal(ids.length, 3);
	const vm = placed.resources.find(item => item.name === 'vm')!; const nic = placed.resources.find(item => item.name === 'nic')!;
	assert.equal(vm.resourceRefs?.['setting:network_interface_ids'].refs[0].resourceId, nic.id);
	assert.deepEqual(placed.variables?.map(item => item.name), ['vm_size']);
	assert.equal(vm.fieldBindings?.['setting:Size'].variableId, placed.variables![0].id);
	assert.ok(placed.items[0].positions.visual.y > 900 && vm.positions.visual.x > 900);
	assert.equal(vm.positions.visual.x - nic.positions.visual.x, 200);
	assert.deepEqual(clearSpot(part, other, { x: 5, y: 5 }), { x: 5, y: 5 });
	assert.ok(clearSpot(part, placed, { x: 1000, y: 1000 }).x > 1150, 'beside what is there');
	// Placed again: only the clashing names change, and the variable is shared.
	const twice = applyCanvasCommand(placed, placeComponent(part, placed, { x: 0, y: 0 }, makeId).command);
	assert.equal(twice.resources.length, 4); assert.equal(new Set(twice.resources.map(item => item.name)).size, 4);
	assert.equal(new Set(twice.resources.map(item => item.terraformName)).size, 4);
	assert.equal(twice.variables?.length, 1);
});

test('a design with its own variable of that name uses it', () => {
	const part = makeComponent(design, ['vm'])!;
	const other: Architecture = { name: 'Other', variables: [variable('mine', 'vm_size'), variable('v1', 'something_else')], resources: [], items: [], connections: [] };
	const placed = applyCanvasCommand(other, placeComponent(part, other, { x: 0, y: 0 }, makeId).command);
	assert.equal(placed.resources[0].fieldBindings?.['setting:Size'].variableId, 'mine');
	assert.equal(placed.variables?.length, 2);
});

test('stored components read back, and damaged ones are skipped', () => {
	const kept = new Map<string, string>();
	const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
	const component = { id: 'a', name: 'VM', createdAt: 5, architecture: makeComponent(design, ['vm', 'nic'])! };
	assert.equal(writeLocalComponents([component], storage), true);
	assert.deepEqual(readLocalComponents(storage).map(item => [item.name, item.architecture.resources.length]), [['VM', 2]]);
	assert.equal(parseComponent({ id: 'x', name: 'x', architecture: { resources: 'no' } }), undefined);
	assert.equal(parseComponent({ id: 'x', name: 'x', architecture: { resources: [], items: [], connections: [] } }), undefined);
});
