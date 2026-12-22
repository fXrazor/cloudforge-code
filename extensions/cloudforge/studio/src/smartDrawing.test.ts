/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { cutInk, inkPoints, inkTouches, smoothStroke, strokeToInk } from './ink.ts';
import { createHistory, historyReducer, type BoardItem, type Position } from './model.ts';
import { HIGHLIGHTER_OPACITY, normalisePenSettings, penStyle } from './penSettings.ts';
import { insideLasso, recogniseStroke } from './smartDrawing.ts';

/** A hand that shakes the same way every run. */
const shaky = (index: number) => Math.sin(index * 12.9898) * 1.4;
const loop = (corners: Position[], steps = 16) => corners.slice(1).flatMap((to, leg) => Array.from({ length: steps }, (_, step) => { const from = corners[leg]; const t = step / (steps - 1); const at = leg * steps + step; return { x: from.x + (to.x - from.x) * t + shaky(at), y: from.y + (to.y - from.y) * t + shaky(at + 7) }; }));
const circle = Array.from({ length: 60 }, (_, index) => ({ x: 200 + 60 * Math.cos(index / 59 * Math.PI * 2) + shaky(index), y: 200 + 60 * Math.sin(index / 59 * Math.PI * 2) + shaky(index + 3) }));

function stroke(points: Position[]): BoardItem {
	const ink = strokeToInk(points, 3)!;
	return { id: 'ink', kind: 'ink', text: '', path: ink.path, strokeWidth: 3, width: ink.width, height: ink.height, positions: { visual: ink.position, technical: ink.position }, members: [] };
}

test('a shaky stroke becomes a few smooth curves that stay close to what was drawn', () => {
	const wave = Array.from({ length: 160 }, (_, index) => ({ x: index * 3 + shaky(index), y: 60 * Math.sin(index / 25) + shaky(index + 5) }));
	const curves = smoothStroke(wave);
	assert.ok(curves.length >= 2 && curves.length < 16, String(curves.length));
	const drawn = inkPoints(stroke(wave));
	for (const point of wave) { assert.ok(Math.min(...drawn.map(other => Math.hypot(other.x - point.x, other.y - point.y))) < 6); }
	// Curves meet in line with each other: no visible kinks.
	for (let index = 1; index < curves.length; index++) {
		const [, , handle, end] = curves[index - 1]; const [start, next] = curves[index];
		const cos = ((end.x - handle.x) * (next.x - start.x) + (end.y - handle.y) * (next.y - start.y)) / (Math.hypot(end.x - handle.x, end.y - handle.y) * Math.hypot(next.x - start.x, next.y - start.y));
		assert.ok(cos > 0.98, String(cos));
	}
});

test('a sharp corner stays a corner', () => {
	const drawn = inkPoints(stroke(loop([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 150 }])));
	assert.ok(Math.min(...drawn.map(point => Math.hypot(point.x - 150, point.y))) < 5);
});

test('smart drawing recognises the everyday shapes, lines and arrows', () => {
	const kind = (points: Position[]) => { const found = recogniseStroke(points); return found?.kind === 'shape' ? found.shape : found ? found.arrow ? 'arrow' : 'line' : undefined; };
	assert.equal(kind(circle), 'ellipse');
	assert.equal(kind(loop([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }, { x: 0, y: 3 }])), 'rectangle');
	assert.equal(kind(loop([{ x: 100, y: 0 }, { x: 200, y: 80 }, { x: 100, y: 160 }, { x: 0, y: 80 }, { x: 98, y: 2 }])), 'diamond');
	assert.equal(kind(loop([{ x: 100, y: 0 }, { x: 200, y: 160 }, { x: 0, y: 160 }, { x: 98, y: 2 }])), 'triangle');
	assert.equal(kind(loop([{ x: 0, y: 0 }, { x: 200, y: 40 }])), 'line');
	assert.equal(kind(loop([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 178, y: -16 }])), 'arrow');
	assert.equal(kind(Array.from({ length: 90 }, (_, index) => ({ x: index * 3, y: 50 * Math.sin(index / 6) }))), undefined);
});

test('the precision eraser splits a stroke in one undo step and the eraser finds it', () => {
	const item = stroke(loop([{ x: 0, y: 0 }, { x: 300, y: 0 }], 60)); const trail = [{ x: 150, y: -40 }, { x: 150, y: 40 }];
	assert.ok(inkTouches(item, trail, 10)); assert.ok(!inkTouches(item, [{ x: 150, y: 100 }], 10));
	const pieces = cutInk(item, trail, 10, () => 'piece')!;
	assert.deepEqual(pieces.map(piece => piece.id), ['ink', 'piece']);
	assert.equal(cutInk(item, [{ x: 150, y: 100 }], 10, () => 'x'), undefined);
	let h = createHistory({ name: 'Ink', resources: [], items: [], connections: [] } as never);
	h = historyReducer(h, { type: 'addItem', item });
	h = historyReducer(h, { type: 'canvas', command: { kind: 'cutInk', pieces: { ink: pieces } } });
	assert.equal(h.present.items.length, 2); assert.ok(h.present.items.every(piece => piece.width < 160));
	h = historyReducer(h, { type: 'undo' }); assert.deepEqual(h.present.items, [item]);
	h = historyReducer(h, { type: 'canvas', command: { kind: 'cutInk', pieces: { ink: [] } } }); assert.equal(h.present.items.length, 0);
});

test('the lasso takes what is inside the loop', () => {
	assert.ok(insideLasso({ x: 200, y: 200 }, circle)); assert.ok(!insideLasso({ x: 10, y: 10 }, circle));
});

test('pen settings survive bad saved values, and the highlighter is see-through', () => {
	assert.deepEqual(normalisePenSettings({ tool: 'laser', chosen: { pen: 9 }, presets: { pen: [1, 2] } }), normalisePenSettings(undefined));
	assert.equal(penStyle({ ...normalisePenSettings(undefined), tool: 'highlighter' }).opacity, HIGHLIGHTER_OPACITY);
	assert.equal(penStyle(normalisePenSettings(undefined)).strokeColor, undefined);
});
