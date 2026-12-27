/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { graphRanges } from '../../../src/documents/graphSettings.ts';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { areaMiddles, layoutGraph, stepGraph, type Forces } from './graphLayout.ts';

const wheel: PageGraph = { nodes: Array.from({ length: 13 }, (_, at) => ({ id: String(at), title: String(at), kind: 'note', links: at ? 1 : 12 })), edges: Array.from({ length: 12 }, (_, at) => [0, at + 1, false] as const) };
const settle = (forces: Forces) => { const spots = layoutGraph(wheel, new Map(), '0'); for (let step = 0; step < 400; step++) { stepGraph(wheel, spots, Math.max(.05, .985 ** step), forces); } return spots; };
const meanLength = (forces: Forces) => { const spots = settle(forces); const { x, y } = spots.get('0')!; return [...spots.values()].slice(1).reduce((sum, spot) => sum + Math.hypot(spot.x - x, spot.y - y), 0) / 12; };

test('longer links and a stronger push spread the graph out', () => {
	const usual = { distance: 85, push: 1, pull: 1, middle: 1 }; const start = meanLength(usual); assert.ok(meanLength({ ...usual, distance: 200 }) > start * 1.4); assert.ok(meanLength({ ...usual, push: 3 }) > start); assert.ok(meanLength({ ...usual, middle: 3 }) < start);
});
test('no setting makes the dots fly away', () => {
	const [ends, pushes, pulls, middles] = [graphRanges.distance, graphRanges.push, graphRanges.pull, graphRanges.middle];
	for (const distance of ends.slice(0, 2)) { for (const push of pushes.slice(0, 2)) { for (const pull of pulls.slice(0, 2)) { for (const middle of middles.slice(0, 2)) { for (const { x, y } of settle({ distance, push, pull, middle }).values()) { assert.ok(Math.hypot(x, y) < 3000, JSON.stringify({ distance, push, pull, middle, x, y })); } } } } }
});
test('each area keeps to itself, and one item more does not move the others', () => {
	const areas = [40, 25, 25, 9, 3]; const nodes = areas.flatMap((count, area) => Array.from({ length: count }, (_, at) => ({ id: `${area}/${at}`, title: '', kind: 'block', links: 2, area }))); const start = areas.map((_, area) => nodes.findIndex(node => node.area === area));
	const graph: PageGraph = { nodes, edges: nodes.flatMap((node, at) => at === start[node.area] ? [] : [[at, start[node.area], false] as const]), areas: areas.map(String) }; const middles = areaMiddles(graph);
	const spots = layoutGraph(graph, new Map()); for (let step = 0; step < 300; step++) { stepGraph(graph, spots, Math.max(.05, .98 ** step)); }
	const boxes = areas.map((_, area) => { const own = nodes.filter(node => node.area === area).map(node => spots.get(node.id)!); return { x: own.reduce((sum, spot) => sum + spot.x, 0) / own.length, y: own.reduce((sum, spot) => sum + spot.y, 0) / own.length, size: Math.max(...own.map(spot => Math.hypot(spot.x - middles[area].x, spot.y - middles[area].y))) }; });
	boxes.forEach(({ x, y }, area) => assert.ok(Math.hypot(x - middles[area].x, y - middles[area].y) < 45, `${area} is around its middle`));
	boxes.forEach((one, a) => boxes.forEach((other, b) => assert.ok(a >= b || Math.hypot(middles[a].x - middles[b].x, middles[a].y - middles[b].y) > (one.size + other.size) * .85, `${a} and ${b} are apart`)));
	assert.deepEqual(areaMiddles({ ...graph, nodes: [...nodes, { id: 'new', title: '', kind: 'block', links: 0, area: 4 }] }), middles);
});
