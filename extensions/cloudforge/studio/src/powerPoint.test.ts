/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { createHistory, historyReducer, type Architecture, type BoardItem } from './model.ts';
import { buildPowerPoint, powerPointSlides, readPath } from './powerPoint.ts';
import { shapeDefinitions } from './shapes.ts';
import { slideBox, slideFrames } from './slideFrames.ts';
import { readZip } from './zipArchive.ts';

const at = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });
const item = (id: string, kind: BoardItem['kind'], x: number, y: number, width: number, height: number, extra: Partial<BoardItem> = {}): BoardItem => ({ id, kind, text: id, positions: at(x, y), width, height, members: [], ...extra });
const slide = (id: string, x: number, y: number) => item(id, 'frame', x, y, 960, 540, { slide: true });
const design = (items: BoardItem[], connections: Architecture['connections'] = [], resources: Architecture['resources'] = []): Architecture => ({ name: 'Design & plan', resources, items, connections });
const vm = { id: 'vm', kind: 'compute', provider: 'azure', name: 'web', region: 'uksouth', settings: {}, blocks: [], positions: at(100, 100) } as unknown as Architecture['resources'][number];

test('slides run left to right, then down, however unevenly they are placed', () => {
	assert.deepEqual(slideFrames(design([slide('d', 0, 700), slide('b', 1000, -30), slide('a', 0, 20), slide('c', 2000, 60)])).map(frame => frame.id), ['a', 'b', 'c', 'd']);
});

test('turning a frame into a slide makes it 16:9 around the same centre, and back keeps its size', () => {
	const before = design([item('f', 'frame', 100, 100, 600, 600)]);
	const made = applyCanvasCommand(before, { kind: 'slide', ids: ['f'], on: true });
	const frame = made.items[0];
	assert.equal(frame.slide, true);
	assert.equal(frame.width, 1067); assert.equal(frame.height, 600);
	assert.equal(frame.positions.visual.x + frame.width / 2 - 400 < 1, true);
	assert.equal('slide' in applyCanvasCommand(made, { kind: 'slide', ids: ['f'], on: false }).items[0], false);
	assert.deepEqual(slideBox({ x: 0, y: 0, width: 960, height: 540 }), { x: 0, y: 0, width: 960, height: 540 });
});

test('moving a slide takes what is on it along; resizing it from a corner does not', () => {
	const before = design([slide('s', 0, 0), item('on', 'note', 50, 50, 200, 120), item('off', 'note', 1200, 50, 200, 120)], [], [vm]);
	const moved = applyCanvasCommand(before, { kind: 'move', mode: 'visual', positions: { s: { x: 10, y: 20 } } });
	assert.deepEqual(moved.items.find(entry => entry.id === 'on')!.positions.visual, { x: 60, y: 70 });
	assert.deepEqual(moved.items.find(entry => entry.id === 'off')!.positions.visual, { x: 1200, y: 50 });
	assert.deepEqual(moved.resources[0].positions.visual, { x: 110, y: 120 });
	const resized = historyReducer(createHistory(before), { type: 'resizeItem', id: 's', mode: 'visual', position: { x: -96, y: -54 }, width: 1056, height: 594 }).present;
	assert.deepEqual(resized.items.find(entry => entry.id === 'on')!.positions.visual, { x: 50, y: 50 });
	assert.equal(resized.items[0].width, 1056);
});

test('each slide holds only what is on it, and without slides the whole design is one', () => {
	const board = design([slide('one', 0, 0), slide('two', 1000, 0), item('left note', 'note', 50, 50, 200, 120), item('right note', 'note', 1100, 50, 200, 120), item('loose', 'note', 0, 2000, 200, 120)],
		[{ id: 'l', label: 'calls', source: { kind: 'element', elementId: 'left note' }, target: { kind: 'point', position: { x: 600, y: 300 } }, routing: 'straight' }], [vm]);
	const slides = powerPointSlides(board).map(entry => entry.xml);
	assert.equal(slides.length, 2);
	assert.match(slides[0], /left note/); assert.doesNotMatch(slides[0], /right note|loose/); assert.match(slides[0], /<p:cxnSp>/); assert.match(slides[0], /calls/); assert.match(slides[0], /web/);
	assert.match(slides[1], /right note/); assert.doesNotMatch(slides[1], /left note|<p:cxnSp>/);
	const whole = powerPointSlides({ ...board, items: board.items.filter(entry => !entry.slide) });
	assert.equal(whole.length, 1); assert.match(whole[0].xml, /loose/);
	assert.equal(powerPointSlides(design([])).length, 1);
});

test('every shape outline is readable, and arcs end where the shape says', () => {
	for (const shape of shapeDefinitions) {
		const segments = readPath(shape.path);
		assert.equal(segments[0].type, 'M', shape.id);
		assert.ok(segments.every(segment => segment.points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y) && point.x > -40 && point.x < 140 && point.y > -40 && point.y < 140)), shape.id);
	}
	const half = readPath('M0 50A50 50 0 0 1 100 50');
	assert.equal(half.length, 3);
	assert.deepEqual(half[2].points[2], { x: 100, y: 50 });
	assert.ok(Math.abs(half[1].points[2].x - 50) < 1e-9 && Math.abs(half[1].points[2].y) < 1e-9, 'goes over the top');
});

test('the file has every part PowerPoint needs, and text cannot break the markup', async () => {
	const board = design([slide('A <b> & "c"\u0007', 0, 0), item('note', 'note', 10, 10, 200, 150, { text: 'x < y & z\nsecond', tags: [{ label: 'Risk', color: '#fca5a5' }] })], [], [vm]);
	const drawn: string[] = [];
	const files = new Map((await readZip(await buildPowerPoint(board, async icon => { drawn.push(icon); return new Uint8Array([1]); }), { maxEntries: 50, maxEntryBytes: 1e7, maxTotalBytes: 1e8 })).map(entry => [entry.path, new TextDecoder().decode(entry.data)]));
	for (const part of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/theme/theme1.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/slides/slide1.xml', 'ppt/slides/_rels/slide1.xml.rels', 'ppt/media/image1.png']) { assert.ok(files.has(part), part); }
	assert.equal(drawn.length, 1);
	const page = files.get('ppt/slides/slide1.xml')!;
	assert.match(page, /name="A &lt;b&gt; &amp; &quot;c&quot;"/); assert.match(page, /x &lt; y &amp; z/); assert.match(page, /Risk/);
	const ids = [...page.matchAll(/cNvPr id="(\d+)"/g)].map(match => match[1]);
	assert.equal(new Set(ids).size, ids.length);
});
