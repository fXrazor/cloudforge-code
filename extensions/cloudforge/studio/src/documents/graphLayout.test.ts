/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { graphRanges } from '../../../src/documents/graphSettings.ts';
import type { PageGraph } from '../../../src/documents/pageViews.ts';
import { layoutGraph, stepGraph, type Forces } from './graphLayout.ts';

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
