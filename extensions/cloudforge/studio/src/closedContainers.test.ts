/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { editArchitecture, type Architecture } from './model.ts';
import { closedExtent, containerAfterDrag, resourceById, resourceDimensions, visualParentId } from './resourceHierarchy.ts';
import { alongOneAxis } from './shiftKey.ts';

const find = (architecture: Architecture, name: string) => architecture.resources.find(item => item.name === name)!;
const style = (architecture: Architecture, id: string, icon: boolean) => editArchitecture(architecture, { type: 'canvas', command: { kind: 'containerStyle', ids: [id], icon } });
const drop = (architecture: Architecture, id: string, at: { x: number; y: number }, under?: string) => {
	const into = containerAfterDrag(architecture, resourceById(architecture, id)!, under);
	return editArchitecture(architecture, { type: 'placeResource', id, parentId: into, visualParentId: into ?? null, mode: 'visual', positions: { [id]: at } });
};

test('a resource dragged out of a closed resource group stays in it, and the icon stays put', () => {
	const open = sampleArchitecture(); const group = find(open, 'rg-production'); const storage = find(open, 'stplatformdata');
	const closed = style(open, group.id, true); const before = resourceById(closed, group.id)!;
	const moved = drop(closed, storage.id, { x: -900, y: -700 });
	const after = resourceById(moved, storage.id)!;
	assert.equal(after.positions.visual.x, -900); assert.equal(visualParentId(after), visualParentId(storage)); assert.equal(after.parentId, storage.parentId);
	assert.deepEqual(resourceById(moved, group.id)!.positions, before.positions);
	const border = closedExtent(moved, resourceById(moved, group.id)!); const at = before.positions.visual;
	assert.ok(at.x + border.x <= -900 && at.y + border.y <= -700, 'the hidden border goes round it');
	const reopened = style(moved, group.id, false); const box = resourceById(reopened, group.id)!; const size = resourceDimensions(reopened, box, 'visual');
	assert.ok(box.positions.visual.x <= -900 && box.positions.visual.y <= -700 && box.positions.visual.x + size.width > at.x, 'the opened box holds it');
});

test('a closed container lets go only to another container', () => {
	const open = sampleArchitecture(); const group = find(open, 'rg-production'); const network = find(open, 'vnet-production'); const vm = find(open, 'vm-application');
	assert.equal(containerAfterDrag(open, vm), undefined, 'an open box can be left');
	const closed = style(open, network.id, true); const inside = resourceById(closed, vm.id)!;
	assert.equal(containerAfterDrag(closed, inside), network.id);
	assert.equal(containerAfterDrag(closed, inside, group.id), network.id, 'the box around the closed container does not take it');
	assert.equal(containerAfterDrag(closed, resourceById(closed, find(open, 'stplatformdata').id)!, network.id), network.id);
});

test('making a container smaller never detaches what is in it', () => {
	const open = sampleArchitecture(); const group = find(open, 'rg-production');
	const small = editArchitecture(open, { type: 'resizeContainer', id: group.id, position: group.positions.visual, width: 280, height: 180 });
	assert.deepEqual(small.resources.map(visualParentId), open.resources.map(visualParentId));
});

test('Shift keeps a drag on the axis it moved furthest on', () => {
	const from = new Map([['a', { x: 0, y: 0 }], ['b', { x: 50, y: 50 }]]);
	const nodes = [{ id: 'a', position: { x: 90, y: 12 } }, { id: 'b', position: { x: 140, y: 62 } }, { id: 'c', position: { x: 5, y: 5 } }];
	assert.deepEqual(alongOneAxis(nodes, ['a', 'b'], from).map(node => node.position), [{ x: 90, y: 0 }, { x: 140, y: 50 }, { x: 5, y: 5 }]);
	assert.deepEqual(alongOneAxis([{ id: 'a', position: { x: 3, y: 40 } }], ['a'], from)[0].position, { x: 0, y: 40 });
});
