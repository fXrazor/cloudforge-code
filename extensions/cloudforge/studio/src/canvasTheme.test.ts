/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTheme, workbenchTheme } from './canvasTheme.ts';

const look = (...classes: string[]) => workbenchTheme({ contains: name => classes.includes(name) });

test('the look of the workbench, also in high contrast', () => {
	assert.deepEqual([look('vscode-light'), look('vscode-dark'), look('vscode-high-contrast'), look('vscode-high-contrast', 'vscode-high-contrast-light')], ['light', 'dark', 'dark', 'light']);
});

test('the canvas follows the workbench again once its own choice is the same', () => {
	assert.equal(chooseTheme('light', 'dark'), 'light');
	assert.equal(chooseTheme('dark', 'dark'), 'workbench');
});
