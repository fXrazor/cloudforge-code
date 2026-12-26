/*---------------------------------------------------------------------------------------------
 *  Multi-object resize is one semantic step on the shared architecture.
 *--------------------------------------------------------------------------------------------*/

import { textWidth } from './drawingTextFit.ts';
import { marqueeSkips } from './selectionGeometry.ts';
import { diagramDrawing } from './diagramTemplates.ts';
import { parseItem } from './drawingItems.ts';
import type { Resource } from './model.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory, historyReducer, type Architecture, type BoardItem } from './model.ts';
import { resizeAnchorPoint, resizeAnchors } from './canvasOperations.ts';
import { dragScale, marqueeHitsContainer, scaledSelectionBounds } from './selectionGeometry.ts';

test('marquee selects container outlines and headers while leaving empty interiors transparent', () => {
	const outline = { left: 20, top: 20, right: 220, bottom: 180 };
	const header = { ...outline, bottom: 54 };
	assert.equal(marqueeHitsContainer({ x: 40, y: 70 }, { x: 180, y: 150 }, outline, header), false);
	assert.equal(marqueeHitsContainer({ x: 10, y: 80 }, { x: 55, y: 110 }, outline, header), true);
	assert.equal(marqueeHitsContainer({ x: 120, y: 52 }, { x: 55, y: 33 }, outline, header), true);
	assert.equal(marqueeHitsContainer({ x: 240, y: 70 }, { x: 280, y: 110 }, outline, header), false);
});

const item = (id: string, x: number, y: number, width: number, height: number, extra: Partial<BoardItem> = {}): BoardItem => ({ id, kind: 'shape', text: id, positions: { visual: { x, y }, technical: { x, y } }, width, height, members: [], ...extra });
const board = (items: BoardItem[]): Architecture => ({ name: 'Board', resources: [], items, connections: [] });

test('scaling a selection resizes and spaces every element about the selection origin in one undo step', () => {
	let h = createHistory(board([item('a', 100, 100, 100, 50), item('b', 300, 200, 40, 40)]));
	h = historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: ['a', 'b'], mode: 'visual', scale: 2 } });
	const [a, b] = h.present.items;
	assert.deepEqual([a.width, a.height, a.positions.visual], [200, 100, { x: 100, y: 100 }]);
	assert.deepEqual([b.width, b.height, b.positions.visual], [80, 80, { x: 500, y: 300 }]);
	assert.deepEqual(b.positions.technical, b.positions.visual, 'both renderers share the new geometry');
	assert.equal(h.past.length, 1);
	h = historyReducer(h, { type: 'undo' });
	assert.equal(h.present.items[1].width, 40);
});

test('match sizes uses the largest element, skips locked ones and ignores a single target', () => {
	let h = createHistory(board([item('a', 0, 0, 100, 50), item('b', 200, 0, 40, 90), item('c', 400, 0, 10, 10, { canvasLocked: true })]));
	h = historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: ['a', 'b', 'c'], mode: 'visual', match: 'width' } });
	assert.deepEqual(h.present.items.map(entry => entry.width), [100, 100, 10]);
	assert.deepEqual(h.present.items.map(entry => entry.height), [50, 90, 10], 'match width leaves heights alone');
	const before = h;
	h = historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: ['a'], mode: 'visual', match: 'size' } });
	assert.equal(h, before, 'matching needs at least two editable elements');
});

test('invalid or identity scales are rejected without a history step', () => {
	const h = createHistory(board([item('a', 0, 0, 100, 50), item('b', 200, 0, 40, 90)]));
	for (const scale of [1, 0, -2, 10, Number.NaN]) {
		assert.equal(historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: ['a', 'b'], mode: 'visual', scale } }), h);
	}
});

test('visual resource icons scale within icon limits; technical cards and containers are left alone', async () => {
	const { sampleArchitecture } = await import('./fixture.ts');
	const { isResourceContainer } = await import('./resourceHierarchy.ts');
	const { resourceIconSize } = await import('./resourceGeometry.ts');
	const architecture = sampleArchitecture();
	const icons = architecture.resources.filter(resource => !isResourceContainer(resource)).slice(0, 2).map(resource => resource.id);
	assert.equal(icons.length, 2);
	const h = createHistory(architecture);
	assert.equal(historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: icons, mode: 'technical', scale: 2 } }), h, 'technical cards have fixed sizes');
	const scaled = historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: icons, mode: 'visual', scale: 4 } });
	for (const id of icons) {
		assert.equal(resourceIconSize(scaled.present.resources.find(resource => resource.id === id)!), 160, 'clamped to the icon maximum');
	}
});

test('dragging the selection corner gives a proportional scale within limits', async () => {
	const { dragScale } = await import('./selectionGeometry.ts');
	const bounds = { x: 0, y: 0, width: 200, height: 100 };
	assert.equal(dragScale(bounds, 100, 0), 1.5);
	assert.equal(dragScale(bounds, 0, 100), 2, 'the larger proportional change wins');
	assert.equal(dragScale(bounds, -500, -500), 0.25);
	assert.equal(dragScale(bounds, 5000, 0), 4);
});

function boundsOf(items: BoardItem[]) {
	const x = Math.min(...items.map(item => item.positions.visual.x)); const y = Math.min(...items.map(item => item.positions.visual.y));
	return { x, y, width: Math.max(...items.map(item => item.positions.visual.x + item.width)) - x, height: Math.max(...items.map(item => item.positions.visual.y + item.height)) - y };
}

test('every fixed corner is preserved by a grouped resize in either renderer with one Undo/Redo', () => {
	const architecture = { ...board([item('a', 100, 100, 100, 50), item('b', 300, 200, 40, 40)]), groups: [{ id: 'group', label: 'Group', members: ['a', 'b'] }] };
	const bounds = boundsOf(architecture.items);
	for (const mode of ['visual', 'technical'] as const) {
		for (const anchor of resizeAnchors) {
			let h = historyReducer(createHistory(architecture), { type: 'canvas', command: { kind: 'resize', ids: ['a'], mode, scale: 2, anchor } });
			assert.equal(h.past.length, 1);
			assert.deepEqual(resizeAnchorPoint(boundsOf(h.present.items), anchor), resizeAnchorPoint(bounds, anchor), anchor);
			assert.deepEqual(h.present.items.map(item => item.width), [200, 80]);
			for (const item of h.present.items) { assert.deepEqual(item.positions.technical, item.positions.visual); }
			const resized = h.present;
			h = historyReducer(h, { type: 'undo' });
			assert.deepEqual(h.present, architecture);
			h = historyReducer(h, { type: 'redo' });
			assert.deepEqual(h.present, resized);
		}
	}
});

test('size clamps and rounding keep the fixed corner while locked drawings remain untouched', () => {
	const locked = item('locked', 9000, 9000, 100, 100, { canvasLocked: true });
	const architecture = board([item('a', 100, 100, 3900, 2000), item('b', 4200, 2200, 100, 50), locked]);
	const before = boundsOf(architecture.items.slice(0, 2));
	for (const scale of [0.25, 1.33, 4]) {
		for (const anchor of resizeAnchors) {
			const h = historyReducer(createHistory(architecture), { type: 'canvas', command: { kind: 'resize', ids: ['a', 'b', 'locked'], mode: 'visual', scale, anchor } });
			assert.deepEqual(resizeAnchorPoint(boundsOf(h.present.items.slice(0, 2)), anchor), resizeAnchorPoint(before, anchor));
			assert.deepEqual(h.present.items[2], locked);
			assert.ok(h.present.items.every(item => item.width <= 4000 && item.height <= 4000));
		}
	}
});

test('invalid resize anchors do not consume history', () => {
	const h = createHistory(board([item('a', 0, 0, 100, 50)]));
	assert.equal(historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: ['a'], mode: 'visual', scale: 2, anchor: 'centre' as never } }), h);
});

test('corner drag previews keep the opposite corner fixed for growth and shrink', () => {
	const bounds = { x: 20, y: 40, width: 200, height: 100 };
	for (const corner of resizeAnchors) {
		const anchor = resizeAnchors.find(value => value.startsWith(corner.startsWith('top') ? 'bottom' : 'top') && value.endsWith(corner.endsWith('left') ? 'right' : 'left'))!;
		const dx = corner.endsWith('right') ? 100 : -100; const dy = corner.startsWith('bottom') ? 50 : -50;
		assert.equal(dragScale(bounds, dx, dy, corner), 1.5);
		assert.equal(dragScale(bounds, -dx, -dy, corner), 0.5);
		for (const scale of [0.5, 1.5]) { assert.deepEqual(resizeAnchorPoint(scaledSelectionBounds(bounds, scale, anchor), anchor), resizeAnchorPoint(bounds, anchor)); }
	}
});

test('a marquee takes a closed group as an icon, but not a frame whose box is only hidden', () => {
	const group = { containerSize: { width: 440, height: 300 }, containerStyle: 'icon' } as unknown as Resource;
	const frame = { kind: 'frame', containerStyle: 'icon' } as unknown as BoardItem;
	assert.deepStrictEqual([marqueeSkips(group, 'visual'), marqueeSkips(group, 'technical'), marqueeSkips(frame, 'visual')], [false, true, true]);
});

test('wide fonts are estimated wider than the default face', () => {
	assert.ok(textWidth('resource group', 20, 'Arial Black') > textWidth('resource group', 20));
});

const mapBounds = (items: BoardItem[]) => boundsOf(items);
const tree = (id: string) => { let count = 0; const drawing = diagramDrawing(id, () => id + '-' + ++count)!; return drawing; };

test('a tree diagram grows as a whole: text, boxes and the room between them, from every corner', () => {
	for (const id of ['work-breakdown', 'logic-tree', 'mind-map']) {
		const { items } = tree(id); const ids = items.map(entry => entry.id); const before = mapBounds(items);
		for (const anchor of resizeAnchors) {
			for (const scale of [0.5, 2, 4]) {
				const start = createHistory(board(items)); const h = historyReducer(start, { type: 'canvas', command: { kind: 'resize', ids, mode: 'visual', scale, anchor } }); const after = mapBounds(h.present.items);
				assert.ok(Math.abs(after.width / before.width - scale) < scale * 0.02 && Math.abs(after.height / before.height - scale) < scale * 0.02, `${id} × ${scale}: ${after.width / before.width} by ${after.height / before.height}`);
				const [want, got] = [resizeAnchorPoint(before, anchor), resizeAnchorPoint(after, anchor)]; assert.ok(Math.abs(want.x - got.x) < 0.2 && Math.abs(want.y - got.y) < 0.2, `${id} keeps its ${anchor} corner`);
				h.present.items.forEach((entry, at) => assert.equal(entry.fontSize, (items[at].fontSize ?? 20) * scale));
				assert.equal(h.past.length, 1); assert.deepEqual(historyReducer(h, { type: 'undo' }).present.items, items);
			}
		}
	}
});

test('a resized tree keeps its size when it is edited, saved or added to', () => {
	const { items } = tree('work-breakdown'); const root = items[0];
	let h = historyReducer(createHistory(board(items)), { type: 'canvas', command: { kind: 'resize', ids: items.map(entry => entry.id), mode: 'visual', scale: 2 } });
	const big = h.present.items;
	h = historyReducer(h, { type: 'canvas', command: { kind: 'mind', edit: { op: 'tidy', id: root.id } } });
	assert.deepEqual(h.present.items, big, 'tidying has nothing to do');
	assert.deepEqual(big.map(entry => parseItem(JSON.parse(JSON.stringify(entry)))), big, 'the size survives a save');
	h = historyReducer(h, { type: 'canvas', command: { kind: 'mind', edit: { op: 'add', id: 'new', of: items[2].id, as: 'sibling' } } });
	const added = h.present.items.find(entry => entry.id === 'new')!;
	assert.deepEqual([added.mind?.scale, added.fontSize], [2, big[2].fontSize]);
});

test('folded nodes grow with the tree, and one branch can be made larger by itself', () => {
	const { items } = tree('work-breakdown'); const main = items.find(entry => entry.mind?.parent === items[0].id)!; const below = items.filter(entry => entry.mind?.parent === main.id);
	let h = historyReducer(createHistory(board(items)), { type: 'canvas', command: { kind: 'mind', edit: { op: 'collapse', id: main.id, on: true } } });
	h = historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: items.filter(entry => !below.includes(entry)).map(entry => entry.id), mode: 'visual', scale: 2 } });
	h = historyReducer(h, { type: 'canvas', command: { kind: 'mind', edit: { op: 'collapse', id: main.id, on: false } } });
	assert.ok(Math.abs(mapBounds(h.present.items).width / mapBounds(items).width - 2) < 0.04);
	const branch = historyReducer(createHistory(board(items)), { type: 'canvas', command: { kind: 'resize', ids: [main.id, ...below.map(entry => entry.id)], mode: 'visual', scale: 2 } }).present.items;
	assert.deepEqual(branch[0].positions, items[0].positions, 'the centre stays where it is');
	assert.ok(branch.find(entry => entry.id === main.id)!.height > main.height * 1.9);
	assert.equal(branch.find(entry => entry.id !== main.id && entry.mind?.parent === items[0].id)!.height, items.find(entry => entry.id !== main.id && entry.mind?.parent === items[0].id)!.height);
});

test('several diagrams resized together keep their places, with text, line labels and bends', () => {
	const first = tree('org-chart'); const second = tree('data-flow'); const move = (at: { x: number; y: number }) => ({ x: at.x + 1200, y: at.y + 100 });
	const items = [...first.items, ...second.items.map(entry => ({ ...entry, positions: { visual: move(entry.positions.visual), technical: move(entry.positions.technical) } }))];
	const connections = second.connections.map((link, at) => at ? link : { ...link, waypoint: { x: 1400, y: 90 } }); const before = mapBounds(items);
	const { present } = historyReducer(createHistory({ ...board(items), connections }), { type: 'canvas', command: { kind: 'resize', ids: items.map(entry => entry.id), mode: 'visual', scale: 2 } });
	const place = (x: number, from: number) => from + (x - from) * 2;
	present.items.slice(first.items.length).forEach((entry, at) => {
		const was = items[first.items.length + at]; assert.ok(Math.abs(entry.positions.visual.x - place(was.positions.visual.x, before.x)) <= 1 && Math.abs(entry.positions.visual.y - place(was.positions.visual.y, before.y)) <= 1); assert.equal(entry.fontSize, was.fontSize! * 2);
	});
	const map = mapBounds(present.items.slice(0, first.items.length)); const wasMap = mapBounds(first.items); assert.ok(Math.abs(map.x - place(wasMap.x, before.x)) < 1 && Math.abs(map.y - place(wasMap.y, before.y)) < 1);
	assert.deepEqual(present.connections[0].waypoint, { x: Math.round(place(1400, before.x)), y: Math.round(place(90, before.y)) });
	assert.equal(present.connections[0].labelFontSize, 22);
});

test('matching sizes leaves mind-map nodes alone instead of shifting them', () => {
	const { items } = tree('work-breakdown'); const h = createHistory(board(items));
	assert.equal(historyReducer(h, { type: 'canvas', command: { kind: 'resize', ids: items.map(entry => entry.id), mode: 'visual', match: 'size' } }), h);
});
