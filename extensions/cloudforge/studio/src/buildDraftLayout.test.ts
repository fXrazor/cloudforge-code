/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { draftDrawing, draftView } from './buildDraftLayout.ts';
import type { Architecture } from './model.ts';

const empty = { resources: [], connections: [] } as unknown as Architecture;

test('A design that is still being written is drawn with its blocks and lines', () => {
	const drawing = draftDrawing([
		{ address: 'azurerm_resource_group.main', dependsOn: [] },
		{ address: 'azurerm_virtual_network.main', dependsOn: ['azurerm_resource_group.main'] },
		{ address: 'azurerm_subnet.app', dependsOn: ['azurerm_virtual_network.main'] }
	] as Parameters<typeof draftDrawing>[0], empty);
	assert.deepEqual(drawing.boxes.map(box => box.address).sort(), ['azurerm_resource_group.main', 'azurerm_subnet.app', 'azurerm_virtual_network.main']);
	assert.ok(drawing.boxes.every(box => box.isNew && Number.isFinite(box.x) && Number.isFinite(box.y)));
	assert.ok(drawing.lines.every(line => line.from && line.to));
	assert.equal(draftDrawing([{ address: 'azurerm_linux_virtual_machine.vm', dependsOn: [], copies: 5 }], empty).boxes[0].copies, 5);
});

test('An empty draft draws nothing', () => {
	assert.deepEqual(draftDrawing([], empty), { boxes: [], grown: [], lines: [] });
});

test('The design stays clear of the chat, beside it or above it', () => {
	const boxes = [{ x: 100, y: 50, width: 900, height: 600 }] as unknown as Parameters<typeof draftView>[0];
	const pane = { left: 300, top: 0, right: 1440, bottom: 900 };
	const beside = draftView(boxes, pane, { left: 1026, top: 100, right: 1426, bottom: 840 });
	assert.ok(300 + beside.x + 1000 * beside.zoom <= 1026 && beside.x + 100 * beside.zoom >= 80);
	const above = draftView(boxes, pane, { left: 400, top: 500, right: 1010, bottom: 880 });
	assert.ok(above.y + 650 * above.zoom <= 500 && above.y + 50 * above.zoom >= 129);
	assert.equal(draftView([{ x: 0, y: 0, width: 100, height: 60 }] as unknown as Parameters<typeof draftView>[0], pane).zoom, 1);
});
