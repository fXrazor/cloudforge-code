/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { commentPinViews } from './canvasComments.ts';
import { sampleArchitecture } from './fixture.ts';
import { designCanvasNodes } from './canvasProjection.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import type { HostCanvasComments } from './webviewBridge.ts';

test('comment pins: one per resource, most severe first, unknown addresses ignored', () => {
	const architecture = sampleArchitecture();
	const resource = architecture.resources[0];
	const address = resourceIdentity(resource);
	const comments: HostCanvasComments = { items: [
		{ id: 'c1', target: address, text: 'Looks fine.', severity: 'info', author: 'Architect', createdAt: '2026-12-16T20:00:00Z', replies: 0 },
		{ id: 'c2', target: address, text: 'Public access is on.', severity: 'risk', author: 'Reviewer', createdAt: '2026-12-16T19:00:00Z', replies: 1, lastReply: 'user: why?' },
		{ id: 'c3', target: 'azurerm_subnet.does_not_exist', text: 'x', severity: 'warning', author: 'user', createdAt: '2026-12-16T19:00:00Z', replies: 0 },
	] };
	const pins = commentPinViews(architecture, comments);
	assert.equal(pins.size, 1);
	const pin = pins.get(resource.id);
	assert.ok(pin);
	assert.equal(pin.count, 2);
	assert.equal(pin.severity, 'risk');
	assert.equal(pin.id, 'c2');
	assert.match(pin.title, /Reviewer \(risk\): Public access is on\.\n {2}↳ user: why\?/);
	assert.equal(commentPinViews(architecture, null).size, 0);

	const nodes = designCanvasNodes(architecture, 'visual', [], { comments: pins });
	const node = nodes.find(n => n.id === resource.id);
	assert.ok(node && node.type === 'resource');
	assert.equal(node.data.comment?.id, 'c2');
	// Pins are presentation only: the model is untouched.
	assert.equal(JSON.stringify(architecture).includes('Public access is on.'), false);
});
