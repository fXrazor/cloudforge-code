/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { blockArrowBox, lineToolStyle } from './lineTools.ts';
import { createHistory, historyReducer } from './model.ts';
import { shapeDefaults, shapeDefinitions } from './shapes.ts';

test('a drawn line keeps the kind of line that was picked', () => {
	const sample = sampleArchitecture();
	const at = (x: number, y = 0) => ({ kind: 'point' as const, position: { x, y } });
	const line = (id: string, tool: 'line' | 'curve') => ({ type: 'connectEndpoints' as const, id, source: at(0), target: at(100, id === 'a' ? 0 : 50), style: lineToolStyle[tool] });
	const next = historyReducer(historyReducer(createHistory(sample), line('a', 'line')), line('b', 'curve')).present;
	const added = next.connections.slice(sample.connections.length);
	assert.deepEqual(added.map(item => [item.routing, item.endArrow, item.stroke]), [['straight', false, undefined], ['curve', undefined, undefined]]);
});

test('a block arrow runs from where the drag began to where it ended', () => {
	const box = blockArrowBox({ x: 100, y: 100 }, { x: 100, y: 300 });
	assert.equal(box.width, 200); assert.equal(Math.round(box.rotation), 90);
	assert.deepEqual([box.position.x + box.width / 2, box.position.y + box.height / 2], [100, 200]);
});

test('shape ids are unique and block arrows default to the ink colour', () => {
	assert.equal(new Set(shapeDefinitions.map(shape => shape.id)).size, shapeDefinitions.length);
	assert.equal(shapeDefaults('block-arrow', '#123456').fill, '#123456');
	assert.notEqual(shapeDefaults('rectangle', '#123456').fill, '#123456');
});
