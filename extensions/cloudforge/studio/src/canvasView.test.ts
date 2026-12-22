/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultCanvasView, gridLevels, rememberCanvasView, storedCanvasView } from './canvasView.ts';

test('grid marks keep a readable distance at every zoom and hand over without a jump', () => {
	for (const ratio of [2, 4]) {
		let last = gridLevels(0.1, ratio);
		for (let zoom = 0.1; zoom <= 20; zoom *= 1.01) {
			const now = gridLevels(zoom, ratio);
			assert.ok(now.minor * zoom >= 14 - 1e-6 && now.minor * zoom <= 14 * ratio + 1e-6, 'zoom ' + zoom);
			// A new fine level starts invisible, and the old one was already as strong as the main marks.
			if (now.minor !== last.minor) { assert.ok(now.major === last.minor && now.fade < 0.05 && last.fade > 0.95); }
			last = now;
		}
	}
	assert.equal(gridLevels(1).minor, 20);
});

test('the view choices are kept, and a damaged record falls back', () => {
	const kept = new Map<string, string>(); const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
	rememberCanvasView({ ...defaultCanvasView, grid: 'dots', minimap: true }, storage);
	assert.deepEqual(storedCanvasView(storage), { ...defaultCanvasView, grid: 'dots', minimap: true });
	assert.deepEqual(storedCanvasView({ getItem: () => '{"grid":"stars","snap":1' }), defaultCanvasView);
	assert.deepEqual(storedCanvasView({ getItem: () => '{"grid":"stars","snap":1}' }), defaultCanvasView);
});
