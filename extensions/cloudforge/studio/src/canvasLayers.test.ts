/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { sanitizeResourceAppearance } from '../../src/canvas/protocol.ts';
import { applyCanvasCommand, filledFrame, sceneOrder } from './canvasOperations.ts';
import { boxAt, elementsAt, elementTitle, nextBeneath } from './canvasHit.ts';
import { designCanvasNodes } from './canvasProjection.ts';
import { presentationSvg } from './exportPresentation.ts';
import { sampleArchitecture } from './fixture.ts';
import type { Architecture, BoardItem } from './model.ts';
import { isResourceContainer, visualParentId } from './resourceHierarchy.ts';

const sample = sampleArchitecture();
const frame = (id: string, x: number, extra: Partial<BoardItem> = {}): BoardItem => ({ id, kind: 'frame', text: id, width: 300, height: 200, positions: { visual: { x, y: 0 }, technical: { x, y: 0 } }, members: [], ...extra });
const board = (...items: BoardItem[]): Architecture => ({ name: 'Layers', resources: [], connections: [], items });
const arrange = (architecture: Architecture, id: string, direction: 'front' | 'forward' | 'backward' | 'back') => applyCanvasCommand(architecture, { kind: 'arrange', ids: [id], direction });

test('frames can be put in front of and behind each other, and stay below other elements', () => {
	const start = board(frame('region', 0), frame('zone', 100), frame('far', 5000), { ...frame('note', 0), kind: 'note' });
	assert.deepEqual(sceneOrder(start), ['region', 'zone', 'far', 'note']);
	assert.deepEqual(sceneOrder(arrange(start, 'region', 'front')), ['zone', 'far', 'region', 'note']);
	assert.deepEqual(sceneOrder(arrange(start, 'zone', 'back')), ['zone', 'region', 'far', 'note']);
	const z = new Map(designCanvasNodes(arrange(start, 'region', 'front'), 'visual', []).map(node => [node.id, node.zIndex!]));
	assert.ok(z.get('zone')! < z.get('region')! && z.get('region')! < 0 && z.get('note')! > 0);
});

test('one step forward passes the nearest overlapping element, so it can always be seen', () => {
	const start = board(frame('a', 0), frame('elsewhere', 5000), frame('b', 100));
	assert.deepEqual(sceneOrder(arrange(start, 'a', 'forward')), ['elsewhere', 'b', 'a']);
	assert.deepEqual(sceneOrder(arrange(start, 'b', 'backward')), ['b', 'a', 'elsewhere']);
	assert.deepEqual(sceneOrder(arrange(start, 'elsewhere', 'forward')), ['a', 'b', 'elsewhere']);
	assert.equal(arrange(start, 'b', 'forward'), start);
});

test('a nested frame stays above its parent and travels with it', () => {
	const start = board(frame('parent', 0, { members: ['child'] }), frame('child', 20), frame('other', 50));
	assert.deepEqual(sceneOrder(arrange(start, 'child', 'back')), ['parent', 'child', 'other']);
	assert.deepEqual(sceneOrder(arrange(start, 'parent', 'front')), ['other', 'parent', 'child']);
});

test('real containers are layered as well, always above the container they are in', () => {
	const parentOf = new Map(sample.resources.filter(isResourceContainer).map(item => [item.id, visualParentId(item)]));
	for (const [id] of parentOf) {
		for (const direction of ['front', 'back'] as const) {
			const order = sceneOrder(arrange(structuredClone(sample), id, direction));
			assert.equal(new Set(order).size, order.length); assert.equal(order.length, sample.resources.length + sample.items.length);
			for (const [child, parent] of parentOf) { if (parent) { assert.ok(order.indexOf(parent) < order.indexOf(child)); } }
		}
	}
	// Greyed out for these before: the menu entries only depend on the lock.
	const menu = readFileSync(new URL('./SelectionControls.tsx', import.meta.url), 'utf8'); for (const action of ['front', 'forward', 'backward', 'back']) { assert.match(menu, new RegExp(`id: '${action}', label: '[^']+', enabled: editable,`)); }
});

test('damaged frames that contain each other still all have a place', () => {
	assert.deepEqual([...sceneOrder(board(frame('a', 0, { members: ['b'] }), frame('b', 0, { members: ['a'] })))].sort(), ['a', 'b']);
});

test('a click inside picks the innermost box, and Alt+click goes one deeper each time', () => {
	const architecture = board(frame('outer', 0, { members: ['inner'] }), frame('inner', 20), frame('icon', 20, { containerStyle: 'icon' }));
	const boxes = new Map(architecture.items.map(item => [item.id, { ...item.positions.visual, width: item.width, height: item.height }]));
	const under = elementsAt(architecture, boxes, { x: 40, y: 40 }); assert.deepEqual(under, ['icon', 'inner', 'outer']);
	assert.equal(boxAt(architecture, under), 'inner'); assert.deepEqual(elementsAt(architecture, boxes, { x: 5, y: 5 }), ['outer']); assert.equal(boxAt(architecture, []), undefined);
	assert.equal(nextBeneath(under, undefined), 'inner'); assert.equal(nextBeneath(under, 'inner'), 'outer'); assert.equal(nextBeneath(under, 'outer'), 'icon'); assert.equal(nextBeneath([], 'x'), undefined);
	assert.deepEqual(elementTitle(architecture, 'inner'), { name: 'inner', kind: 'Frame' });
});

test('only a frame whose colour can be seen is solid', () => {
	assert.equal(filledFrame(frame('a', 0)), false); assert.equal(filledFrame(frame('a', 0, { fill: 'transparent' })), false); assert.equal(filledFrame(frame('a', 0, { fill: '#ffd6e7', opacity: 0.25 })), false);
	assert.equal(filledFrame(frame('a', 0, { fill: '#ffd6e7' })), true);
});

test('container colours are kept with the canvas, shown in exports and never touch an ordinary resource', async t => {
	t.mock.method(globalThis, 'fetch', async () => new Response('<svg/>'));
	(globalThis as { FileReader?: unknown }).FileReader ??= class { onload?: () => void; result = 'data:image/svg+xml;base64,'; readAsDataURL() { queueMicrotask(() => this.onload?.()); } };
	const box = sample.resources.find(isResourceContainer)!; const vm = sample.resources.find(item => !isResourceContainer(item))!;
	const next = applyCanvasCommand(sample, { kind: 'style', ids: [box.id, vm.id], patch: { fill: '#d0ebff', strokeColor: '#1f6feb' } });
	const coloured = next.resources.find(item => item.id === box.id)!; assert.equal(coloured.containerFill, '#d0ebff'); assert.equal(coloured.containerBorder, '#1f6feb');
	assert.equal(next.resources.find(item => item.id === vm.id), vm);
	assert.ok((await presentationSvg(next)).toLowerCase().includes('#1f6feb'));
	const cleared = applyCanvasCommand(next, { kind: 'style', ids: [box.id], patch: { fill: 'transparent' } }).resources.find(item => item.id === box.id)!;
	assert.equal('containerFill' in cleared, false); assert.equal(cleared.containerBorder, '#1f6feb');
	assert.deepEqual(sanitizeResourceAppearance({ a: { containerFill: '#d0ebff', containerBorder: '#1f6feb' }, b: { containerFill: 'url(x)' } }), { a: { containerFill: '#d0ebff', containerBorder: '#1f6feb' } });
});

test('the canvas is the direct child of its right-click menu', () => {
	// The menu hands its handler to that child. A context provider in between dropped it, and the menu never opened.
	assert.match(readFileSync(new URL('./DesignCanvas.tsx', import.meta.url), 'utf8'), /<CanvasActionMenu [^\n]*>\r?\n\s*<main /);
});

test('no picture on the canvas starts a browser drag', () => {
	// Dragging a locked element dragged its picture instead, and the canvas took the drop as a new icon.
	for (const [picture] of readFileSync(new URL('./ResourceNode.tsx', import.meta.url), 'utf8').matchAll(/<img [^\n]*?\/>/g)) { assert.match(picture, /draggable=\{false\}/); }
});
