/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { graphRanges } from '../../../src/documents/graphSettings.ts';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { areaMiddles, dotSize, GraphLayout, type Forces } from './graphLayout.ts';

const wheel: PageGraph = { nodes: Array.from({ length: 13 }, (_, at) => ({ id: String(at), title: String(at), kind: 'note', links: at ? 1 : 12 })), edges: Array.from({ length: 12 }, (_, at) => [0, at + 1, false] as const) };
const spotsOf = (layout: GraphLayout) => layout.graph.nodes.map((_, at) => ({ x: layout.x[at], y: layout.y[at] }));
const settle = (forces: Forces) => { const layout = new GraphLayout(wheel, undefined, '0'); for (let step = 0; step < 400; step++) { layout.step(Math.max(.05, .985 ** step), forces); } return spotsOf(layout); };
const meanLength = (forces: Forces) => { const spots = settle(forces); const { x, y } = spots[0]; return spots.slice(1).reduce((sum, spot) => sum + Math.hypot(spot.x - x, spot.y - y), 0) / 12; };

test('longer links and a stronger push spread the graph out', () => {
	const usual = { distance: 85, push: 1, pull: 1, middle: 1 }; const start = meanLength(usual); assert.ok(meanLength({ ...usual, distance: 200 }) > start * 1.4); assert.ok(meanLength({ ...usual, push: 3 }) > start); assert.ok(meanLength({ ...usual, middle: 3 }) < start);
});
test('no setting makes the dots fly away', () => {
	const [ends, pushes, pulls, middles] = [graphRanges.distance, graphRanges.push, graphRanges.pull, graphRanges.middle];
	for (const distance of ends.slice(0, 2)) { for (const push of pushes.slice(0, 2)) { for (const pull of pulls.slice(0, 2)) { for (const middle of middles.slice(0, 2)) { for (const { x, y } of settle({ distance, push, pull, middle })) { assert.ok(Math.hypot(x, y) < 3000, JSON.stringify({ distance, push, pull, middle, x, y })); } } } } }
});
test('each area keeps to itself, and one item more does not move the others', () => {
	const areas = [40, 25, 25, 9, 3]; const nodes = areas.flatMap((count, area) => Array.from({ length: count }, (_, at) => ({ id: `${area}/${at}`, title: '', kind: 'block', links: 2, area }))); const start = areas.map((_, area) => nodes.findIndex(node => node.area === area));
	const graph: PageGraph = { nodes, edges: nodes.flatMap((node, at) => at === start[node.area] ? [] : [[at, start[node.area], false] as const]), areas: areas.map(String) }; const middles = areaMiddles(graph);
	const layout = new GraphLayout(graph); for (let step = 0; step < 300; step++) { layout.step(Math.max(.05, .98 ** step)); } const spots = spotsOf(layout);
	const boxes = areas.map((_, area) => { const own = spots.filter((_, at) => nodes[at].area === area); return { x: own.reduce((sum, spot) => sum + spot.x, 0) / own.length, y: own.reduce((sum, spot) => sum + spot.y, 0) / own.length, size: Math.max(...own.map(spot => Math.hypot(spot.x - middles[area].x, spot.y - middles[area].y))) }; });
	boxes.forEach(({ x, y }, area) => assert.ok(Math.hypot(x - middles[area].x, y - middles[area].y) < 45, `${area} is around its middle`));
	boxes.forEach((one, a) => boxes.forEach((other, b) => assert.ok(a >= b || Math.hypot(middles[a].x - middles[b].x, middles[a].y - middles[b].y) > (one.size + other.size) * .85, `${a} and ${b} are apart`)));
	assert.deepEqual(areaMiddles({ ...graph, nodes: [...nodes, { id: 'new', title: '', kind: 'block', links: 0, area: 4 }] }), middles);
});
test('what was there keeps its place, and something new starts beside what it is linked to', () => {
	const before = new GraphLayout(wheel, undefined, '0'); for (let step = 0; step < 200; step++) { before.step(.98 ** step); }
	const graph: PageGraph = { nodes: [{ id: 'new', title: '', kind: 'note', links: 1 }, ...wheel.nodes], edges: [[0, 6, false], ...wheel.edges.map(([a, b, both]) => [a + 1, b + 1, both] as const)] }; const after = new GraphLayout(graph, before, '0');
	assert.equal(after.fresh, 1); wheel.nodes.forEach((node, at) => { assert.equal(after.x[after.placeOf(node.id)], before.x[at]); assert.equal(after.y[after.placeOf(node.id)], before.y[at]); });
	const friend = after.placeOf('5'); assert.ok(Math.abs(Math.hypot(after.x[0] - after.x[friend], after.y[0] - after.y[friend]) - 58) < .1);
});
test('the parts of an area lie together', () => {
	const nodes = Array.from({ length: 60 }, (_, at) => ({ id: String(at), title: '', kind: 'block', links: 1, area: 0, part: at % 3 })); const graph: PageGraph = { nodes, edges: nodes.slice(3).map((_, at) => [at + 3, at % 3, false] as const), areas: ['one'], parts: ['a', 'b', 'c'] };
	const layout = new GraphLayout(graph); for (let step = 0; step < 300; step++) { layout.step(.98 ** step); } const middles = [0, 1, 2].map(part => { const own = nodes.flatMap((node, at) => node.part === part ? [at] : []); return { x: own.reduce((sum, at) => sum + layout.x[at], 0) / own.length, y: own.reduce((sum, at) => sum + layout.y[at], 0) / own.length }; });
	const home = nodes.filter((node, at) => { const away = middles.map(({ x, y }) => Math.hypot(layout.x[at] - x, layout.y[at] - y)); return away[node.part] === Math.min(...away); }); assert.ok(home.length >= 54, `${home.length} of 60 are nearest to their own part`);
});
test('one item far away from all others is no trouble, and nothing becomes not a number', () => {
	const nodes = Array.from({ length: 200 }, (_, at) => ({ id: String(at), title: '', kind: 'note', links: 0 })); const layout = new GraphLayout({ nodes, edges: [] }); layout.x[7] = 5e6; layout.y[7] = -4e6; layout.x[8] = layout.x[9]; layout.y[8] = layout.y[9];
	const start = performance.now(); for (let step = 0; step < 100; step++) { layout.step(1); } assert.ok(performance.now() - start < 2000); assert.ok(layout.x.every(Number.isFinite) && layout.y.every(Number.isFinite)); assert.ok(Math.hypot(layout.x[8] - layout.x[9], layout.y[8] - layout.y[9]) > 1);
});
test('what much is connected to is larger, up to a limit', () => { assert.ok(dotSize(0) < dotSize(1) && dotSize(1) < dotSize(20)); assert.equal(dotSize(1000), dotSize(5000)); });
test('in depth the areas keep apart too, and every direction is used', () => {
	const nodes = [60, 40, 40, 20].flatMap((count, area) => Array.from({ length: count }, (_, at) => ({ id: `${area}/${at}`, title: '', kind: 'block', links: 1, area }))); const graph: PageGraph = { nodes, edges: [], areas: ['a', 'b', 'c', 'd'] }; const middles = areaMiddles(graph, true); const layout = new GraphLayout(graph, undefined, undefined, true); for (let step = 0; step < 250; step++) { layout.step(.98 ** step); }
	const home = nodes.filter((node, at) => { const away = middles.map(({ x, y, z }) => Math.hypot(layout.x[at] - x, layout.y[at] - y, layout.z[at] - z)); return away[node.area] === Math.min(...away); }); assert.ok(home.length > nodes.length * .95, `${home.length} of ${nodes.length}`); assert.ok(Math.max(...layout.z) - Math.min(...layout.z) > 150);
});
