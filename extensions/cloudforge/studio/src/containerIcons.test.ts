/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { designCanvasNodes } from './canvasProjection.ts';
import { connectionAnchor, elementBox } from './designConnections.ts';
import { presentationSvg } from './exportPresentation.ts';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer } from './model.ts';
import { closedExtent, isResourceContainer, visualParentId } from './resourceHierarchy.ts';
import { sanitizeResourceAppearance } from '../../src/canvas/protocol.ts';

const show = (icon: boolean, ids?: string[]) => ({ type: 'canvas' as const, command: { kind: 'containerStyle' as const, icon, ...(ids ? { ids } : {}) } });

test('containers switch to their icon and back in one step, with everything inside left alone', () => {
	const before = createHistory(sampleArchitecture()); const containers = before.present.resources.filter(isResourceContainer);
	const plain = historyReducer(before, show(true)); const arch = plain.present;
	assert.ok(containers.length > 1 && arch.resources.filter(isResourceContainer).every(item => item.containerStyle === 'icon'));
	assert.deepEqual(arch.resources.map(item => [item.positions, visualParentId(item)]), before.present.resources.map(item => [item.positions, visualParentId(item)]));
	assert.equal(plain.past.length, 1);
	assert.equal(historyReducer(plain, show(true)), plain);
	assert.deepEqual(historyReducer(plain, show(false)).present, before.present);
	const one = historyReducer(before, show(true, [containers[0].id])).present;
	assert.deepEqual(one.resources.filter(item => item.containerStyle).map(item => item.id), [containers[0].id]);
});

test('lines attach to the icon, and the technical graph still shows the box', () => {
	const arch = historyReducer(createHistory(sampleArchitecture()), show(true)).present; const container = arch.resources.find(isResourceContainer)!;
	const at = container.positions.visual;
	assert.deepEqual(elementBox(arch, container.id, 'visual'), { ...at, width: 40, height: 40 });
	assert.deepEqual(connectionAnchor(arch, { kind: 'element', elementId: container.id, port: 'output' }, 'source', 'visual'), { x: at.x + 40, y: at.y + 20 });
	assert.ok(elementBox(arch, container.id, 'technical')!.width > 200);
	const node = designCanvasNodes(arch, 'visual', []).find(item => item.id === container.id)!;
	assert.equal(node.style!.width, 40); assert.ok(node.type === 'resource' && node.data.extent!.width > 200);
});

test('a container added while boxes are off has no box either', () => {
	const plain = historyReducer(createHistory(sampleArchitecture()), show(true)); const model = plain.present.resources.find(isResourceContainer)!;
	const { containerStyle: _style, ...fresh } = model;
	const next = historyReducer(plain, { type: 'add', resource: { ...fresh, id: 'new-container', name: 'new' } });
	assert.equal(next.present.resources.at(-1)!.containerStyle, 'icon');
});

test('the export draws the icon without a box, and the choice is kept with the project', async t => {
	t.mock.method(globalThis, 'fetch', async () => new Response('<svg/>'));
	(globalThis as { FileReader?: unknown }).FileReader ??= class { onload?: () => void; result = 'data:image/svg+xml;base64,'; readAsDataURL() { queueMicrotask(() => this.onload?.()); } };
	const boxed = await presentationSvg(sampleArchitecture()); const plain = await presentationSvg(historyReducer(createHistory(sampleArchitecture()), show(true)).present);
	assert.ok(boxed.includes('fill="#f8faff"') && !plain.includes('fill="#f8faff"'));
	assert.deepEqual(sanitizeResourceAppearance({ a: { containerStyle: 'icon' }, b: { containerStyle: 'none' } }), { a: { containerStyle: 'icon' } });
});

test('a container opens to the outline it showed while closed', () => {
	const id = sampleArchitecture().resources.find(isResourceContainer)!.id;
	let history = historyReducer(createHistory(sampleArchitecture()), show(true, [id]));
	const child = history.present.resources.find(item => item.parentId === id)!;
	history = historyReducer(history, { type: 'move', id: child.id, mode: 'visual', position: { x: child.positions.visual.x + 900, y: child.positions.visual.y + 700 } });
	const container = () => history.present.resources.find(item => item.id === id)!;
	const outline = closedExtent(history.present, container()); const at = container().positions.visual;
	history = historyReducer(history, show(false, [id]));
	assert.deepEqual({ ...container().positions.visual, ...container().containerSize }, { x: at.x + outline.x, y: at.y + outline.y, width: outline.width, height: outline.height });
});
