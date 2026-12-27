/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { GraphLayout } from './graphLayout.ts';
import { GraphPainter, litDots, tone, type Scene } from './graphPainter.ts';

const nodes = ['Hub', 'One', 'Two', 'Far'].map((title, at) => ({ id: String(at), title, kind: at === 3 ? 'page' : 'block', links: at ? 1 : 3 })); const graph: PageGraph = { nodes, edges: [[1, 0, false], [2, 0, false], [3, 0, false]] };
const looks = nodes.map(({ kind }) => kind === 'page' ? { label: 'Page', colour: '#b7860b', ring: true } : { label: 'Network', colour: '#3b82f6' }); const near = [new Set([1, 2, 3]), new Set([0]), new Set([0]), new Set([0])];
const scene = (more: Partial<Scene> = {}): Scene => ({ graph, layout: new GraphLayout(graph), looks, near, over: -1, chosen: -1, arrows: true, names: 1, dots: 1, lines: 1, dark: true, ...more });
/** Writes down what is drawn. */
function paint(more: Partial<Scene> = {}) {
	const calls: { name: string; args: unknown[]; fill: unknown; stroke: unknown; alpha: unknown }[] = []; const state: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 55 }) };
	const context = new Proxy(state, { get: (_, name: string) => name in state ? state[name] : (...args: unknown[]) => { calls.push({ name, args, fill: state.fillStyle, stroke: state.strokeStyle, alpha: state.globalAlpha }); }, set: (_, name: string, value) => { state[name] = value; return true; } }) as unknown as CanvasRenderingContext2D;
	new GraphPainter().paint(context, scene(more), { x: 0, y: 0, zoom: 1 }, 800, 600, 1, { text: '#fff', back: '#000', chosen: '#ff3d71' }); return calls;
}

test('what the pointer is on, a way and one colour each make the rest faint, in this order', () => {
	assert.equal(litDots(scene()), undefined); assert.equal(litDots(scene({ chosen: 1 })), undefined); assert.deepEqual([...litDots(scene({ over: 1, way: [2, 0], only: 'Page' }))!], [1, 0]); assert.deepEqual([...litDots(scene({ way: [2, 0, 3] }))!], [2, 0, 3]); assert.deepEqual([...litDots(scene({ only: 'Page' }))!], [3]);
});
test('dots and lines of one colour are drawn in one go', () => {
	const calls = paint({ arrows: false }); assert.equal(calls.filter(call => call.name === 'stroke').length, 1); assert.equal(calls.filter(call => call.name === 'lineTo').length, 3);
	assert.deepEqual(calls.filter(call => call.name === 'fillText').map(call => call.args[0]).sort(), ['Far', 'Hub', 'One', 'Two']);
});
test('the chosen item and its links have the colour of a choice, and its name is written first', () => {
	const calls = paint({ chosen: 1 }); assert.ok(calls.some(call => call.name === 'stroke' && call.stroke === '#ff3d71')); assert.equal(calls.find(call => call.name === 'fillText')?.args[0], 'One');
	// The other two links stay, a little fainter.
	assert.equal(calls.filter(call => call.name === 'lineTo' && call.stroke !== '#ff3d71' && call.fill !== '#ff3d71').length >= 2, true);
});
test('nothing outside the window is drawn', () => { const layout = new GraphLayout(graph); layout.x.fill(9000); assert.deepEqual(paint({ layout }).filter(call => ['arc', 'rect', 'lineTo', 'fillText'].includes(call.name)), []); });
test('colours are lighter on a dark page and stay as they are on a light one', () => { assert.equal(tone('#000000', true), '#333333'); assert.equal(tone('#3b82f6', false), '#3b82f6'); assert.equal(tone('red', true), 'red'); });
