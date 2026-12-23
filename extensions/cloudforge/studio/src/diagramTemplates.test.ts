/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionElementIds, endpointElementId } from './connectionEndpoints.ts';
import { diagramDrawing, diagramGroups, diagramTemplates, findDiagrams, isDiagram } from './diagramTemplates.ts';
import { resizeGuides, alignmentGuides } from './alignmentGuides.ts';
import { rememberLineWidth, storedLineWidth } from './lineLook.ts';
import { createHistory, historyReducer, type Architecture } from './model.ts';

const empty = { name: 'Board', resources: [], items: [], connections: [], groups: [], layerOrder: [] } as unknown as Architecture;

test('every diagram is whole, editable and survives being added', () => {
	assert.equal(new Set(diagramTemplates.map(item => item.id)).size, diagramTemplates.length);
	for (const template of diagramTemplates) {
		let serial = 0; const { items, connections } = diagramDrawing(template.id, () => template.id + ++serial)!;
		assert.ok((items.length >= 3 || items[0].kanban) && diagramGroups.includes(template.group), template.id);
		const ids = new Set(items.map(item => item.id)); assert.equal(ids.size, items.length, template.id);
		for (const item of items) { assert.ok(item.width > 0 && item.height > 0 && [item.positions.visual.x, item.positions.visual.y].every(Number.isFinite), template.id); }
		for (const line of connections) { assert.ok(connectionElementIds(line).every(id => ids.has(id)) && endpointElementId(line.source) !== endpointElementId(line.target), template.id); }
		const added = historyReducer(createHistory(empty), { type: 'canvas', command: { kind: 'addItems', items } }).present;
		assert.equal(added.items.length, items.length, template.id + ' is added in full');
	}
	assert.ok(['mind-map', 'flowchart'].every(isDiagram), 'the library shows these as tiles'); assert.equal(diagramDrawing('nothing', () => 'x'), undefined);
});

test('diagrams are found by what people call them', () => {
	assert.equal(findDiagrams('crows foot')[0].id, 'erd'); assert.equal(findDiagrams('ishikawa')[0].id, 'fishbone'); assert.equal(findDiagrams('uml').length, 4); assert.equal(findDiagrams('zzz').length, 0);
});

test('resizing snaps the dragged edge to a neighbour, matches its size and leaves the other edge alone', () => {
	const other = { id: 'b', x: 300, y: 0, width: 120, height: 90 }; const from = { x: 0, y: 0, width: 100, height: 60 };
	const edge = resizeGuides([{ id: 'a', ...from, height: 87 }, other], 'a', from, 1);
	assert.deepEqual(edge.box, { x: 0, y: 0, width: 100, height: 90 }); assert.ok(edge.lines.some(line => line.y1 === 90 && line.y2 === 90));
	const size = resizeGuides([{ id: 'a', ...from, width: 117 }, other], 'a', from, 1); assert.equal(size.box.width, 120); assert.ok(size.lines.some(line => line.kind === 'spacing'));
	const left = resizeGuides([{ id: 'a', x: 296, y: 200, width: 104, height: 60 }, other], 'a', { x: 310, y: 200, width: 90, height: 60 }, 1); assert.deepEqual([left.box.x, left.box.width], [300, 100]);
	const fixed = resizeGuides([{ id: 'a', ...from, height: 87 }, other], 'a', from, 1, true); assert.equal(fixed.box.height, 87); assert.equal(fixed.lines.length, 0);
});

test('with the grid in charge guides show what lines up and move nothing; every match gets a line', () => {
	const boxes = [{ id: 'a', x: 0, y: 200, width: 100, height: 60 }, { id: 'b', x: 0, y: 0, width: 100, height: 60 }, { id: 'c', x: 0, y: 400, width: 100, height: 60 }];
	const lined = alignmentGuides(boxes, ['a'], 1, true); assert.deepEqual([lined.dx, lined.dy], [0, 0]); assert.equal(lined.lines.filter(line => line.x1 === line.x2 && !line.kind).length, 2, 'both edges; the centre goes without saying');
	assert.ok(lined.lines.every(line => line.kind || (line.y1 <= 0 && line.y2 >= 460)), 'a line runs past everything that lines up');
	const off = alignmentGuides([{ ...boxes[0], x: 3 }, boxes[1]], ['a'], 1, true); assert.equal(off.dx, 0); assert.equal(off.lines.length, 0);
});

test('new lines start with the last chosen thickness', () => {
	const kept = new Map<string, string>(); const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
	assert.equal(storedLineWidth(storage), 2); rememberLineWidth(5, storage); assert.equal(storedLineWidth(storage), 5); kept.set('cloudforge.lineWidth', '900'); assert.equal(storedLineWidth(storage), 2);
});
