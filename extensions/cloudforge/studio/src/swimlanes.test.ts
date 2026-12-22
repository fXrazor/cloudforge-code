/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import type { Architecture, BoardItem, DesignConnection } from './model.ts';
import { laneBoxes, newSwimlanes, parseLanes } from './swimlanes.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const shape = (id: string, x: number, y: number, width = 100, height = 60): BoardItem => ({ id, kind: 'shape', shape: 'rectangle', text: id, width, height, positions: at(x, y), members: [] });
const design = (items: BoardItem[], connections: DesignConnection[] = []) => ({ name: 'Test', resources: [], items, connections, groups: [], layerOrder: [] } as unknown as Architecture);
const pool = (direction: 'rows' | 'columns'): BoardItem => ({ ...shape('pool', 100, 100), kind: 'frame', shape: undefined, ...newSwimlanes(direction) });
const y = (architecture: Architecture, id: string) => architecture.items.find(item => item.id === id)!.positions.visual.y;

test('what is in a lane moves with it when lanes are moved, resized or removed', () => {
	const board = design([pool('rows'), shape('one', 200, 150), shape('three', 200, 470), shape('outside', 2000, 470)]);
	const act = (from: Architecture, edit: Parameters<typeof applyCanvasCommand>[1]) => applyCanvasCommand(from, edit);
	const moved = act(board, { kind: 'lanes', id: 'pool', edit: { op: 'move', at: 0, by: 1 } });
	assert.deepEqual(laneBoxes(moved.items[0]).map(lane => lane.title), ['Lane 2', 'Lane 1', 'Lane 3']); assert.equal(y(moved, 'one'), 310); assert.equal(y(moved, 'three'), 470);
	const sized = act(board, { kind: 'lanes', id: 'pool', edit: { op: 'size', at: 0, size: 260 } });
	assert.equal(sized.items[0].height, 580); assert.deepEqual(['one', 'three', 'outside'].map(id => y(sized, id)), [150, 570, 470]);
	const removed = act(board, { kind: 'lanes', id: 'pool', edit: { op: 'remove', at: 1 } });
	assert.equal(removed.items[0].height, 320); assert.equal(y(removed, 'three'), 310);
	const whole = act(board, { kind: 'move', mode: 'visual', positions: { pool: { x: 100, y: 200 } } });
	assert.deepEqual(['one', 'three', 'outside'].map(id => y(whole, id)), [250, 570, 470]);
});

test('a resized frame stretches its lanes, and a locked one cannot be edited', () => {
	assert.deepEqual(laneBoxes({ ...pool('columns'), width: 1440 }).map(lane => [lane.x, lane.width]), [[0, 480], [480, 480], [960, 480]]);
	const locked = design([{ ...pool('rows'), canvasLocked: true }]); assert.equal(applyCanvasCommand(locked, { kind: 'lanes', id: 'pool', edit: { op: 'add' } }), locked);
});

test('saved lanes are read back, and broken ones are dropped', () => {
	assert.deepEqual(parseLanes(JSON.parse(JSON.stringify(newSwimlanes('rows').lanes))), newSwimlanes('rows').lanes);
	assert.equal(parseLanes({ direction: 'rows', lanes: [{ title: 4 }] }), undefined); assert.equal(parseLanes({ direction: 'up', lanes: [] }), undefined);
});
