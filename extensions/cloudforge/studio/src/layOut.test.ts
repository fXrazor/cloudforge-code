/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentOnCanvas } from './agentCanvas.ts';
import { suggestVisualContainers } from './autoLayout.ts';
import { boardProblems } from './boardQuality.ts';
import { applyCanvasCommand } from './canvasOperations.ts';
import { sampleArchitecture } from './fixture.ts';
import { canLayOut, layOut } from './layOut.ts';
import type { Architecture, BoardItem, Position, Resource } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { drawnDimensions, isResourceContainer, visualAncestors, visualDescendants } from './resourceHierarchy.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const place = (architecture: Architecture, id: string) => architecture.resources.find(item => item.id === id)!.positions.visual;
const sample = sampleArchitecture();
const boxes = sample.resources.filter(item => isResourceContainer(item) && visualDescendants(sample, item.id).some(inside => !isResourceContainer(inside)));
const outer = boxes.find(item => !visualAncestors(sample, item).length)!;
/** Everything in the box thrown on one heap. */
const heap = (): Architecture => {
	const inside = new Set(visualDescendants(sample, outer.id).map(item => item.id)); const corner = outer.positions.visual;
	return { ...sample, resources: sample.resources.map((item, index) => inside.has(item.id) ? { ...item, positions: at(corner.x + 60 + index * 7, corner.y + 90 + index * 5) } : item) };
};
const about = (architecture: Architecture, id: string) => { const mine = new Set([id, ...visualDescendants(architecture, id).map(item => item.id)]); return boardProblems(architecture).filter(problem => problem.kind !== 'crossed' && mine.has(problem.id)); };

test('one box: what is in it stands apart again, and the box stays where it was', () => {
	const messy = heap(); assert.ok(about(messy, outer.id).length > 3); const tidy = layOut(messy, [outer.id]);
	assert.deepEqual(about(tidy, outer.id), []); assert.deepEqual(place(tidy, outer.id), place(messy, outer.id));
	assert.equal(layOut(tidy, [outer.id]), tidy, 'a second time changes nothing'); assert.deepEqual(tidy.resources.map(item => item.id), messy.resources.map(item => item.id));
	assert.deepEqual(tidy.resources.map(({ positions: _positions, containerSize: _size, ...rest }) => rest), messy.resources.map(({ positions: _positions, containerSize: _size, ...rest }) => rest), 'only places change');
});

test('what stands beside a box moves aside when the box grows', () => {
	const messy = heap(); const own = drawnDimensions(messy, outer, 'visual'); const corner = outer.positions.visual; const free = (id: string, x: number, y: number): Resource => { const { visualParentId: _parent, containerSize: _size, ...rest } = sample.resources.find(item => !isResourceContainer(item))!; return { ...rest, id, name: id, label: id, inheritance: {}, visualParentId: null, positions: at(x, y) } as Resource; };
	const small: Architecture = { ...messy, items: [], connections: [], resources: [...messy.resources.map(item => item.id === outer.id ? { ...item, containerSize: { width: own.width, height: own.height } } : item), free('right', corner.x + own.width + 60, corner.y + 100), free('left', corner.x - 400, corner.y)] };
	const tidy = layOut(small, [outer.id]); const now = drawnDimensions(tidy, tidy.resources.find(item => item.id === outer.id)!, 'visual');
	assert.deepEqual(place(tidy, 'left'), place(small, 'left')); assert.equal(boardProblems(tidy).filter(problem => problem.kind === 'overlap').length, 0);
	assert.ok(place(tidy, 'right').x >= place(small, 'right').x); assert.ok(now.width <= own.width || place(tidy, 'right').x > corner.x + now.width);
});

test('several elements are arranged among themselves, and boxes keep their inside', () => {
	const parent = boxes.find(item => visualAncestors(sample, item).length)!; const group = sample.resources.filter(item => visualAncestors(sample, item)[0]?.id === visualAncestors(sample, parent)[0].id);
	assert.ok(group.length > 1); const spot = place(sample, group[0].id); let messy = sample;
	for (const [index, item] of group.entries()) { messy = applyCanvasCommand(messy, { kind: 'move', mode: 'visual', positions: { [item.id]: { x: spot.x + index * 10, y: spot.y + index * 10 } }, fit: false }); }
	const inside = (architecture: Architecture) => visualDescendants(architecture, parent.id).map(item => { const from = place(architecture, parent.id); const to = place(architecture, item.id); return { x: to.x - from.x, y: to.y - from.y } as Position; });
	const tidy = layOut(messy, group.map(item => item.id)); assert.deepEqual(inside(tidy), inside(messy)); const ids = new Set(group.map(item => item.id));
	assert.deepEqual(boardProblems(tidy).filter(problem => problem.kind === 'overlap' && ids.has(problem.id) && ids.has(problem.with)), []);
});

test('locked things stay, and one icon has nothing to lay out', () => {
	const messy = heap(); const [first] = visualDescendants(messy, outer.id); const held = { ...messy, resources: messy.resources.map(item => item.id === first.id ? { ...item, canvasLocked: true } : item) };
	assert.equal(layOut(held, [outer.id]), held); assert.equal(canLayOut(held, [outer.id]), false); const icon = sample.resources.find(item => !isResourceContainer(item))!; assert.equal(canLayOut(sample, [icon.id]), false); assert.equal(canLayOut(sample, [outer.id]), true);
});

test('an agent is told what is hard to read, with the edit that puts it right', () => {
	const messy = heap(); let made = 0; const setup = { makeId: () => 'n' + ++made, regions: () => ({ names: [] }), hosted: true };
	const ask = (request: Record<string, unknown>, architecture: Architecture) => agentOnCanvas(architecture, { agent: 'Codex', request }, setup);
	type Layout = { hardToRead: number; first: { problem: string; fix: string }[]; note?: string };
	const seen = ask({ op: 'look' }, messy).answer.layout as Layout; assert.ok(seen.hardToRead > 3 && seen.first.length <= 8); assert.match(seen.first[0].problem, /lies on|sticks out|covers the title/);
	const fixed = ask({ op: 'edit', note: 'Tidy', edits: [{ do: 'lay_out', on: resourceIdentity(outer) }] }, messy); assert.equal(fixed.answer.applied, true, JSON.stringify(fixed.answer)); assert.equal(fixed.answer.layout, undefined);
	// The edit it suggests can be sent as it is.
	const fix = seen.first.find(item => item.fix.startsWith('{'))!; assert.equal(ask({ op: 'edit', note: 'Fix', edits: [JSON.parse(fix.fix)] }, messy).answer.applied, true);
	const icons = sample.resources.filter(item => !isResourceContainer(item)); const over = ask({ op: 'edit', note: 'Oops', edits: [{ do: 'move', on: resourceIdentity(icons[0]), near: resourceIdentity(icons[1]), side: 'right' }, { do: 'move', on: resourceIdentity(icons[0]), right: -60 }] }, sample).answer.layout as Layout;
	assert.ok(over.hardToRead >= 1); assert.match(over.note!, /one more edit/); const note: BoardItem = { id: 'note', kind: 'note', text: 'Hi', width: 100, height: 100, positions: at(place(sample, icons[0].id).x, place(sample, icons[0].id).y), members: [] };
	assert.match(JSON.stringify(ask({ op: 'look', words: 'note' }, { ...sample, items: [note] }).answer.layout), /“Hi” \(note\) lies on/);

	// Whole-canvas lay_out (`on: "all"`) fixes overlaps without needing a container address and reports touched coords for AG-UI deltas.
	const allFixed = ask({ op: 'edit', note: 'Tidy all', edits: [{ do: 'lay_out', on: 'all' }] }, messy);
	assert.equal(allFixed.answer.applied, true, JSON.stringify(allFixed.answer));
	assert.equal(allFixed.answer.remainingHardToRead, 0);
	assert.ok(Array.isArray(allFixed.answer.now) && (allFixed.answer.now as unknown[]).length > 0);
});

test('data disks and attachments visually group into their VM subnet, and cross-container overlaps are caught', () => {
	const mk = (id: string, type: string, name: string, parentId?: string, pos = { x: 0, y: 0 }, containerSize?: { width: number; height: number }): Resource => ({
		id,
		kind: (type === 'azurerm_resource_group' ? 'azure-resource-group' : type === 'azurerm_virtual_network' ? 'azure-vnet' : type === 'azurerm_subnet' ? 'azure-subnet' : 'azure-vm') as Resource['kind'],
		catalogue: { type, label: name, service: '', category: '', icon: '', fields: [] },
		provider: 'azure',
		region: 'eastus',
		name,
		positions: { visual: pos, technical: pos },
		settings: {},
		blocks: [],
		...(parentId ? { parentId } : {}),
		...(containerSize ? { containerSize } : {})
	});
	const design: Architecture = {
		...sample,
		items: [],
		connections: [],
		resources: [
			mk('rg', 'azurerm_resource_group', 'rg', undefined, { x: 0, y: 0 }, { width: 900, height: 600 }),
			mk('vnet', 'azurerm_virtual_network', 'vnet', 'rg', { x: 30, y: 70 }, { width: 600, height: 420 }),
			mk('snet', 'azurerm_subnet', 'snet', 'vnet', { x: 60, y: 140 }, { width: 420, height: 240 }),
			mk('nic', 'azurerm_network_interface', 'nic1', 'rg', { x: 100, y: 200 }),
			mk('vm', 'azurerm_linux_virtual_machine', 'vm1', 'rg', { x: 240, y: 200 }),
			mk('attach', 'azurerm_virtual_machine_data_disk_attachment', 'attach1', undefined, { x: 240, y: 200 }),
			mk('disk', 'azurerm_managed_disk', 'disk1', 'rg', { x: 760, y: 200 }),
			// A loose resource in `rg` whose box collides directly with `snet` inside `vnet`.
			mk('loose', 'azurerm_storage_account', 'st1', 'rg', { x: 110, y: 200 })
		]
	};
	const pairs: [string, string][] = [
		['snet', 'nic'],
		['nic', 'vm'],
		['vm', 'attach'],
		['disk', 'attach']
	];
	const suggested = suggestVisualContainers(design, pairs);
	assert.equal(suggested.get('nic'), 'snet');
	assert.equal(suggested.get('vm'), 'snet');
	assert.equal(suggested.get('attach'), 'snet');
	assert.equal(suggested.get('disk'), 'snet');

	// Cross-container overlap: `loose` (parent `rg`) colliding with `snet` (parent `vnet`) is flagged.
	const overlaps = boardProblems(design).filter(p => p.kind === 'overlap');
	assert.ok(overlaps.some(p => (p.id === 'loose' && p.with === 'snet') || (p.id === 'snet' && p.with === 'loose')), JSON.stringify(overlaps));
});
