/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { minimapClick, minimapFlowPoint } from './minimapClick.ts';

test('a minimap click is the flow point under the pointer', () => {
	assert.deepEqual(minimapFlowPoint({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, 40, 20), { x: 40, y: 20 });
	// Screen origin sits at flow (100, 50) when the map is shifted.
	assert.deepEqual(minimapFlowPoint({ a: 1, b: 0, c: 0, d: 1, e: -100, f: -50 }, 100, 50), { x: 0, y: 0 });
	// A map drawn at half size: 10 screen pixels are 20 flow pixels.
	assert.deepEqual(minimapFlowPoint({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }, 10, 4), { x: 20, y: 8 });
});

test('a small slip is still a click, and a drag is a pan', () => {
	assert.equal(minimapClick(0, 0), true);
	assert.equal(minimapClick(2, 3), true);
	assert.equal(minimapClick(6, 0), true);
	assert.equal(minimapClick(7, 0), false);
	assert.equal(minimapClick(0, -8), false);
});
