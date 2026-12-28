/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { straight, View, type Camera } from './graphCamera.ts';
import { GraphLayout } from './graphLayout.ts';
import { GraphPainter, litDots, markColours, tone, type Scene } from './graphPainter.ts';

const nodes = ['Hub', 'One', 'Two', 'Far'].map((title, at) => ({ id: String(at), title, kind: at === 3 ? 'page' : 'block', links: at ? 1 : 3 })); const graph: PageGraph = { nodes, edges: [[1, 0, false], [2, 0, false], [3, 0, false]] };
const looks = nodes.map(({ kind }) => kind === 'page' ? { label: 'Page', colour: '#b7860b', square: true } : { label: 'Network', colour: '#3b82f6' }); const near = [new Set([1, 2, 3]), new Set([0]), new Set([0]), new Set([0])];
const scene = (more: Partial<Scene> = {}): Scene => ({ graph, layout: new GraphLayout(graph), looks, near, over: -1, chosen: -1, arrows: true, names: 1, text: 1, dots: 1, lines: 1, dark: true, ...more });
/** Writes down what is drawn. */
function paint(more: Partial<Scene> = {}, camera: Partial<Camera> = {}) {
	const calls: { name: string; args: unknown[]; fill: unknown; stroke: unknown; alpha: unknown }[] = []; const state: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 55 }) };
	const context = new Proxy(state, { get: (_, name: string) => name in state ? state[name] : (...args: unknown[]) => { calls.push({ name, args, fill: state.fillStyle, stroke: state.strokeStyle, alpha: state.globalAlpha }); }, set: (_, name: string, value) => { state[name] = value; return true; } }) as unknown as CanvasRenderingContext2D;
	const shown = scene(more); const view = new View().look({ x: 0, y: 0, z: 0, zoom: 1, ...straight, ...camera }, 800, 600); view.project(shown.layout); new GraphPainter().paint(context, shown, view, 1, { text: '#fff', muted: '#999', back: '#000', chosen: '#ff3d71' }); return calls;
}

test('what the pointer is on, a way and one colour each make the rest faint, in this order', () => {
	assert.equal(litDots(scene()), undefined); assert.equal(litDots(scene({ chosen: 1 })), undefined); assert.deepEqual([...litDots(scene({ over: 1, way: [2, 0], only: 'Page' }))!], [1, 0]); assert.deepEqual([...litDots(scene({ way: [2, 0, 3] }))!], [2, 0, 3]); assert.deepEqual([...litDots(scene({ only: 'Page' }))!], [3]);
});
test('dots and lines of one colour are drawn in one go', () => {
	const calls = paint({ arrows: false }); assert.equal(calls.filter(call => call.name === 'stroke' && call.stroke !== '#000').length, 1); assert.equal(calls.filter(call => call.name === 'lineTo').length, 3);
	assert.deepEqual(calls.filter(call => call.name === 'fillText').map(call => call.args[0]).sort(), ['Far', 'Hub', 'One', 'Two']);
});
test('the chosen item and its links have the colour of a choice, and its name is written first', () => {
	const calls = paint({ chosen: 1 }); assert.ok(calls.some(call => call.name === 'stroke' && call.stroke === '#ff3d71')); assert.equal(calls.find(call => call.name === 'fillText')?.args[0], 'One');
	// The other two links stay, a little fainter.
	assert.equal(calls.filter(call => call.name === 'lineTo' && call.stroke !== '#ff3d71' && call.fill !== '#ff3d71').length >= 2, true);
});
test('nothing outside the window is drawn', () => { const layout = new GraphLayout(graph); layout.x.fill(9000); assert.deepEqual(paint({ layout }).filter(call => ['arc', 'rect', 'lineTo', 'fillText'].includes(call.name)), []); });
test('colours are lighter on a dark page and stay as they are on a light one', () => { assert.equal(tone('#000000', true), '#333333'); assert.equal(tone('#3b82f6', false), '#3b82f6'); assert.equal(tone('red', true), 'red'); });
test('names can be off, the main ones or all, and close by they say more', () => {
	const many: PageGraph = { nodes: Array.from({ length: 300 }, (_, at) => ({ id: String(at), title: `Item ${at}`, kind: 'block', links: at ? 1 : 299 })), edges: [] }; const layout = new GraphLayout(many); const same = { graph: many, layout, looks: many.nodes.map(() => looks[0]), near: many.nodes.map(() => new Set<number>()) };
	const written = (names: number, camera = {}) => paint({ ...same, names }, camera).filter(call => call.name === 'fillText').map(call => String(call.args[0])); assert.equal(written(0).length, 0); const main = written(1).length; assert.ok(main > 0 && written(3).length > main * 3, `${main} and ${written(3).length}`);
	assert.ok(!written(1).some(name => name.includes(' links'))); assert.ok(written(1, { zoom: 4, x: layout.x[0], y: layout.y[0] }).includes('Network · 299 links'));
});
test('in depth what is far away is drawn first and is fainter', () => {
	const layout = new GraphLayout(graph, undefined, undefined, true); layout.x.set([0, 60, -60, 0]); layout.y.fill(0); layout.z.set([0, -300, 300, 500]); const dots = paint({ layout, arrows: false, names: 0 }).filter(call => call.name === 'fill' && call.fill !== '#000' && call.fill !== '#fff'); const alphas = dots.map(call => Number(call.alpha));
	assert.ok(alphas.length >= 4); assert.deepEqual(alphas, [...alphas].sort((a, b) => a - b)); assert.ok(alphas[0] < .5 && alphas.at(-1)! > .9);
});

test('one section stands out, with a colour in it, and lines that have nothing to do with it are left out', () => {
	const within = new Set([0, 1]); assert.deepEqual([...litDots(scene({ within }))!], [0, 1]); assert.deepEqual([...litDots(scene({ within, only: 'Page' }))!], []); assert.deepEqual([...litDots(scene({ within, over: 3 }))!], [3, 0]);
	const lines = (more: Partial<Scene>) => paint({ arrows: false, ...more }).filter(call => call.name === 'lineTo').length; assert.equal(lines({}), 3); assert.equal(lines({ within: new Set([1]) }), 1);
});
test('small lights run along the lines: all of them in depth, only the ones looked at on the flat graph', () => {
	const shown = (real: number, more: Partial<Scene> = {}, now = 0) => {
		let count = 0; const state: Record<string, unknown> = {}; const context = new Proxy(state, { get: (_, name: string) => name in state ? state[name] : () => { if (name === 'arc') { count++; } }, set: (_, name: string, value) => { state[name] = value; return true; } }) as unknown as CanvasRenderingContext2D;
		const on = scene(more); const view = new View().look({ x: 0, y: 0, z: 0, zoom: 1, ...straight }, 800, 600); view.real = real; view.project(on.layout); new GraphPainter().lights(context, on, view, 1, { text: '#fff', muted: '#999', back: '#000', chosen: '#ff3d71' }, now); return count;
	};
	const most = (real: number, more: Partial<Scene> = {}) => Math.max(...Array.from({ length: 80 }, (_, at) => shown(real, more, at * 100))); assert.equal(most(0), 0); assert.ok(most(1) > 0); assert.equal(most(0, { over: 1 }), 1); assert.equal(most(1, { over: 1 }), 1, 'the others rest while something is pointed at');
});
test('the ground and the name of an area can be found on the screen', () => {
	const own: PageGraph = { nodes: nodes.map((node, at) => ({ ...node, area: at % 2 })), edges: [], areas: ['Shop', 'Bank'] }; const layout = new GraphLayout(own); const view = new View().look({ x: layout.x[0], y: layout.y[0], z: 0, zoom: 1, ...straight }, 800, 600); view.project(layout);
	const state: Record<string, unknown> = { measureText: () => ({ width: 200 }) }; const context = new Proxy(state, { get: (_, name: string) => name in state ? state[name] : () => undefined, set: (_, name: string, value) => { state[name] = value; return true; } }) as unknown as CanvasRenderingContext2D; const painter = new GraphPainter(); painter.paint(context, scene({ graph: own, layout }), view, 1, { text: '#fff', muted: '#999', back: '#000', chosen: '#ff3d71' });
	assert.equal(painter.areaAt(400, 300), -1); assert.equal(painter.areaAt(400, 300, true), 0); assert.equal(painter.areas.length, 2);
});
test('an error and a warning have signs of their own at the corner, and a very large graph draws them in one go', () => {
	const signs = (more: Partial<Scene>) => paint({ arrows: false, names: 0, ...more }).filter(call => call.name === 'fill' && (call.fill === markColours.error || call.fill === markColours.warning)); const marks = new Map([[1, 'error'], [2, 'warning']] as const);
	assert.deepEqual(signs({ marks }).map(call => [call.fill, call.alpha]), [[markColours.warning, 1], [markColours.error, 1]], 'errors on top');
	assert.deepEqual(signs({ marks, within: new Set([1]), picked: true }).map(call => call.alpha), [.3, 1]); assert.equal(signs({}).length, 0);
	const many = Array.from({ length: 900 }, (_, at) => ({ id: String(at), title: `N${at}`, kind: 'block', links: 0 })); const large: PageGraph = { nodes: many, edges: [] };
	assert.equal(paint({ graph: large, layout: new GraphLayout(large), looks: many.map(() => looks[0]), near: many.map(() => new Set<number>()), names: 0, marks: new Map(many.map((_, at) => [at, at % 2 ? 'error' : 'warning'])) }, { zoom: .1 }).filter(call => call.name === 'fill' && call.fill === markColours.error).length, 1);
});
