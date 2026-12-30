/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasFocusMode, parseFocusState } from '../src/canvas/focusState.ts';

test('each canvas follows the window that it is in', () => {
	const zen = parseFocusState({ zen: true, fromCanvas: false, columns: [1, 2] });
	assert.deepEqual([1, 2, 3, undefined].map(column => hasFocusMode(zen, column)), [true, true, false, true]);
	const ownWindow = parseFocusState({ zen: false, fromCanvas: false, columns: [3] });
	assert.deepEqual([1, 3, undefined].map(column => hasFocusMode(ownWindow, column)), [false, true, false]);
});

test('without an answer from the workbench there is no focus mode', () => {
	assert.deepEqual(parseFocusState(undefined), { zen: false, fromCanvas: false, columns: [] });
	assert.deepEqual(parseFocusState({ zen: false, fromCanvas: true, columns: ['1'] }), { zen: false, fromCanvas: false, columns: [] });
});
