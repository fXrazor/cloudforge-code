/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { elementEndpoint } from './connectionEndpoints.ts';
import { lineCrossings, withJumps } from './lineJumps.ts';
import type { Architecture, BoardItem, DesignConnection } from './model.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const shape = (id: string, x: number, y: number, width = 100, height = 60): BoardItem => ({ id, kind: 'shape', shape: 'rectangle', text: id, width, height, positions: at(x, y), members: [] });
const design = (items: BoardItem[], connections: DesignConnection[] = []) => ({ name: 'Test', resources: [], items, connections, groups: [], layerOrder: [] } as unknown as Architecture);
const cross = (jumps: [boolean, boolean]) => design([shape('a', 0, 100), shape('b', 400, 100), shape('c', 200, -100), shape('d', 200, 300)], [
	{ id: 'across', source: elementEndpoint('a', 'output'), target: elementEndpoint('b', 'input'), routing: 'straight', ...(jumps[0] ? { jumps: true } : {}) },
	{ id: 'down', source: elementEndpoint('c', 'bottom'), target: elementEndpoint('d', 'top'), routing: 'straight', ...(jumps[1] ? { jumps: true } : {}) },
]);

test('only the line that jumps hops, and only one of two that both do', () => {
	assert.equal(lineCrossings(cross([false, false])).size, 0);
	const points = lineCrossings(cross([true, false])); assert.deepEqual([...points.keys()], ['across']); assert.deepEqual(points.get('across')!.map(point => [Math.round(point.x), Math.round(point.y)]), [[250, 130]]);
	assert.deepEqual([...lineCrossings(cross([true, true])).keys()], ['down']);
});

test('a hop is an arc on the line, up or to the right whichever way the line was drawn', () => {
	assert.equal(withJumps('M0,0 L100,0', [{ x: 50, y: 0 }]), 'M0,0 L44,0 A6,6 0 0 1 56,0 L100,0');
	assert.match(withJumps('M100,0 L0,0', [{ x: 50, y: 0 }]), /A6,6 0 0 0 44,0/);
	assert.match(withJumps('M0,0 L0,100', [{ x: 0, y: 50 }]), /A6,6 0 0 1 0,56/);
	assert.equal(withJumps('M0,0 L100,0', [{ x: 50, y: 9 }]), 'M0,0 L100,0');
});

test('a shape put on a line sits in its middle and splits it in two, keeping the look', () => {
	const before = design([shape('a', 0, 0), shape('b', 600, 0)], [{ id: 'line', source: elementEndpoint('a', 'output'), target: elementEndpoint('b', 'input'), routing: 'elbow', stroke: '#ff0000', label: 'yes', startArrow: true }]);
	const after = applyCanvasCommand(before, { kind: 'insertOnLine', connectionId: 'line', newConnectionId: 'second', item: shape('new', 0, 0) });
	const { x, y } = after.items.find(item => item.id === 'new')!.positions.visual; assert.deepEqual([x, y], [300, 0]);
	assert.deepEqual(after.connections.map(({ id, source, target, stroke, label, startArrow }) => ({ id, source, target, stroke, label, startArrow })), [
		{ id: 'line', source: elementEndpoint('a', 'output'), target: elementEndpoint('new', 'input'), stroke: '#ff0000', label: 'yes', startArrow: true },
		{ id: 'second', source: elementEndpoint('new', 'output'), target: elementEndpoint('b', 'input'), stroke: '#ff0000', label: undefined, startArrow: undefined },
	]);
	const tight = applyCanvasCommand(design([shape('a', 0, 0), shape('b', 180, 0)], before.connections as DesignConnection[]), { kind: 'insertOnLine', connectionId: 'line', newConnectionId: 'second', item: shape('new', 0, 0) });
	assert.ok(tight.items.at(-1)!.width < 100);
	assert.equal(applyCanvasCommand(before, { kind: 'insertOnLine', connectionId: 'gone', newConnectionId: 'x', item: shape('new', 0, 0) }), before);
});
