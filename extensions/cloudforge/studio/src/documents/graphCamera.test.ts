/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { askew, between, scaleOf, shortest, straight, View, wholeGraph, type Camera } from './graphCamera.ts';
import { GraphLayout } from './graphLayout.ts';

const near = (one: object, other: object, by = 1e-3) => { for (const [key, value] of Object.entries(other)) { assert.ok(Math.abs((one as Record<string, number>)[key] - value) < by, `${key}: ${(one as Record<string, number>)[key]} is not ${value}`); } }; const camera: Camera = { x: 10, y: -20, z: 30, zoom: 1.7, turn: .8, tilt: -.4 };
const graph: PageGraph = { nodes: Array.from({ length: 300 }, (_, at) => ({ id: String(at), title: '', kind: 'block', links: 2, area: at % 4 })), edges: Array.from({ length: 296 }, (_, at) => [at + 4, at % 4, false] as const), areas: ['a', 'b', 'c', 'd'] };

test('from straight in front the graph is flat: a place times the zoom', () => {
	const view = new View().look({ x: 5, y: 6, z: 0, zoom: 2, ...straight }, 800, 600); near(view.point({ x: 15, y: 26, z: 0 })!, { x: 420, y: 340, zoom: 2 }); near(view.under(420, 340), { x: 15, y: 26, z: 0 });
	view.project({ x: Float32Array.of(15), y: Float32Array.of(26), z: Float32Array.of(0) }); near({ x: view.x[0], y: view.y[0], zoom: view.zoom[0] }, { x: 420, y: 340, zoom: 2 });
});
test('a place on the screen leads back to the place in the graph, from every side', () => {
	const view = new View().look(camera, 800, 600); const place = { x: 80, y: 40, z: -60 }; const seen = view.point(place)!; near(view.under(seen.x, seen.y, seen.depth), place, .01); view.project({ x: Float32Array.of(place.x), y: Float32Array.of(place.y), z: Float32Array.of(place.z) }); near({ x: view.x[0], y: view.y[0], zoom: view.zoom[0], depth: view.depth[0] }, seen, .01);
	const far = new View().look({ ...camera, zoom: 20 }, 800, 600); const step = far.along(0, 0, -100); assert.equal(far.point({ x: 10 + step.x, y: -20 + step.y, z: 30 + step.z }), undefined, 'behind the eye');
});
test('zooming keeps what is under the pointer in its place, and leads to a dot in depth', () => {
	const view = new View().look(camera, 800, 600); const under = view.under(620, 130); near(new View().look(view.zoomed(4, under), 800, 600).point(under)!, { x: 620, y: 130 }, .01);
	const dot = { x: 200, y: 100, z: 250 }; const close = view.zoomed(12, dot); assert.ok(Math.hypot(close.x - dot.x, close.y - dot.y, close.z - dot.z) < 45);
});
test('the whole graph fits, flat and in depth, and in depth from every side', () => {
	for (const deep of [false, true]) {
		const layout = new GraphLayout(graph, undefined, undefined, deep); for (let step = 0; step < 150; step++) { layout.step(.98 ** step); } assert.equal(layout.z.some(z => Math.abs(z) > 20), deep);
		for (const from of deep ? [askew, straight, { turn: 2, tilt: 1.2 }] : [straight]) { const at = wholeGraph(layout, 900, 500, { side: 40, right: 30, above: 40, below: 70 }, from, [.02, 1.5])!; const view = new View().look(at, 900, 500); view.project(layout); for (let dot = 0; dot < 300; dot++) { const { [dot]: x } = view.x; const { [dot]: y } = view.y; assert.ok(x > 20 && x < 850 && y > 20 && y < 450, `${deep} ${JSON.stringify(from)}: ${x}, ${y}`); } }
	}
});
test('a move takes the shorter way round, and dots grow and shrink more slowly than the picture', () => { near({ turn: shortest(6) }, { turn: 6 - Math.PI * 2 }); near(between({ ...camera, zoom: 1 }, { ...camera, zoom: 4 }, .5), { zoom: 2 }); assert.equal(scaleOf(1), 1); assert.ok(scaleOf(.25) > .25 && scaleOf(4) < 4 && scaleOf(4) > 1.5); });

test('one flies on through the graph, past what is near, and not out of it at the other side', () => {
	const row = { x: new Float32Array(40), y: new Float32Array(40), z: Float32Array.from({ length: 40 }, (_, at) => at * 100) }; const view = new View(); let now: Camera = { x: 0, y: 0, z: 0, zoom: 1, ...straight }; let passed = 0;
	for (let step = 0; step < 200; step++) { view.look(now, 800, 600).project(row); now = view.flown(.15, 400, 300, .02); passed = view.zoom.filter(zoom => !zoom).length; } assert.ok(passed > 30 && passed < 40, `${passed} of 40 are behind`);
	view.look(now, 800, 600); const before = view.eye.z; now = view.flown(-1, 400, 300, .02); assert.ok(view.look(now, 800, 600).eye.z < before - 200, 'and back');
});
test('flying goes towards the pointer, which stays on what it is on', () => { const view = new View().look({ ...camera, zoom: 1 }, 800, 600); const dot = view.under(650, 120, 1600); view.project({ x: Float32Array.of(dot.x), y: Float32Array.of(dot.y), z: Float32Array.of(dot.z) }); near(new View().look(view.flown(.4, 650, 120, .02), 800, 600).point(dot)!, { x: 650, y: 120 }, .05); });
test('a line stays while one flies past one of its ends', () => {
	const view = new View().look({ x: 0, y: 0, z: 0, zoom: 1, ...straight }, 800, 600); view.project({ x: Float32Array.of(0, 50, 50), y: Float32Array.of(0, 0, 0), z: Float32Array.of(0, -1200, -1300) }); assert.equal(view.zoom[1], 0); const line = view.line(0, 1)!; assert.deepEqual(line.slice(0, 2), [400, 300]); assert.ok(line[2] > 1000 && Math.abs(line[3] - 300) < .01); assert.equal(view.line(1, 2), undefined);
});
test('in depth a dot is as large as it is near, and what flies past the eye fades', () => { const view = new View().look({ ...camera, zoom: 1 }, 800, 600); view.real = 1; assert.equal(view.scale(3), 3); assert.equal(view.scale(1), 1); assert.ok(view.scale(.2) > .2); assert.equal(view.clear(200), 1); assert.ok(view.clear(60) < .5); assert.equal(view.clear(25), 0); });
