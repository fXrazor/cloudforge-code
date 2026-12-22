/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { arrowHead, headFit, lineHead, trimPath } from './arrowHeads.ts';
import { bendHandles, bendPatch, connectionPath } from './connectionGeometry.ts';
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

const loose = (x: number, y: number) => ({ kind: 'point' as const, position: { x, y } });
function drawn() { return historyReducer(createHistory({ name: 'Lines', resources: [], items: [], connections: [] } as never), { type: 'connectEndpoints', id: 'l', source: loose(0, 0), target: loose(300, 0), style: { routing: 'straight', ...bendPatch([{ x: 100, y: 50 }, { x: 200, y: 50 }]) } }); }

test('a line goes through every bend and offers one between each', () => {
	const link = drawn().present.connections[0];
	assert.equal(connectionPath(link, 0, 0, 300, 0)[0], 'M0,0 L100,50 L200,50 L300,0');
	assert.equal(bendHandles(link, { x: 0, y: 0 }, { x: 300, y: 0 }, { x: 150, y: 50 }).filter(handle => handle.add).length, 3);
	for (const bend of ['100,50', '200,50']) { assert.ok(connectionPath({ ...link, routing: 'curve' }, 0, 0, 300, 0)[0].includes(bend)); }
	assert.deepEqual(bendPatch([{ x: 1, y: 2 }]), { points: undefined, waypoint: { x: 1, y: 2 } });
});

test('moving a loose line takes its bends along; line ends reject unknown heads', () => {
	let h = historyReducer(drawn(), { type: 'moveConnection', id: 'l', dx: 10, dy: -5 });
	assert.deepEqual(h.present.connections[0].points, [{ x: 110, y: 45 }, { x: 210, y: 45 }]);
	assert.deepEqual(h.present.connections[0].target, loose(310, -5));
	h = historyReducer(h, { type: 'updateConnection', id: 'l', patch: { endHead: 'many' } });
	assert.equal(lineHead(h.present.connections[0], 'end')?.id, 'many');
	assert.equal(historyReducer(h, { type: 'updateConnection', id: 'l', patch: { endHead: 'bogus' as never } }).present, h.present);
	h = historyReducer(h, { type: 'updateConnection', id: 'l', patch: bendPatch([]) });
	assert.ok(!('points' in h.present.connections[0]) && !('waypoint' in h.present.connections[0]));
});

test('a thick line stops inside its arrowhead and the tip stays on the end point', () => {
	const fit = headFit(arrowHead('triangle'), 8);
	assert.equal(trimPath('M0,0 L100,0', 0, fit.trim), `M0,0 L${100 - fit.trim},0`);
	assert.equal(trimPath('M0,0 C0,0 100,0 100,0', 10, 10), 'M10,0 C0,0 100,0 90,0');
});
