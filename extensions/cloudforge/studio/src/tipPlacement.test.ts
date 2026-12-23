/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeTip } from './tipPlacement.ts';

const view = { width: 1000, height: 700 }; const tip = { width: 100, height: 24 };

test('a tooltip is centred on its control', () => {
	assert.deepEqual(placeTip({ left: 400, top: 300, width: 30, height: 30 }, tip, view, 'above'), { left: 365, top: 268, side: 'above' });
	assert.deepEqual(placeTip({ left: 20, top: 300, width: 32, height: 32 }, tip, view, 'right'), { left: 60, top: 304, side: 'right' });
});

test('a tooltip without room moves to the other side and stays on the screen', () => {
	assert.equal(placeTip({ left: 400, top: 10, width: 30, height: 30 }, tip, view, 'above').side, 'below');
	assert.equal(placeTip({ left: 400, top: 660, width: 30, height: 30 }, tip, view, 'below').side, 'above');
	assert.equal(placeTip({ left: 960, top: 300, width: 30, height: 30 }, tip, view, 'above').left, 892);
	assert.equal(placeTip({ left: 0, top: 300, width: 30, height: 30 }, tip, view, 'above').left, 8);
	assert.equal(placeTip({ left: 940, top: 300, width: 30, height: 30 }, tip, view, 'right').side, 'above');
});
