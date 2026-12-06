/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../resources/templates/library.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../resources/templates/library.js', import.meta.url), 'utf8');

test('template wizard CSS prevents flex-shrink input height collapse inside scrolling modal body', () => {
	assert.match(css, /\.m-body\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/);
	assert.match(css, /\.field\s+\.input,\s*\.field\s+select\.input\s*\{[^}]*height:\s*32px[^}]*min-height:\s*32px[^}]*flex-shrink:\s*0/);
	assert.match(css, /\.m-confirm-close\s*\{/);
});

test('template wizard guards accidental backdrop click, close button, and Escape when progress exists', () => {
	assert.match(js, /function modalHasProgress\(\)/);
	assert.match(js, /function requestCloseModal\(\)/);
	assert.match(js, /function confirmCloseBarHtml\(\)/);
	assert.match(js, /if \(d\.scrim !== undefined\)\s*\{\s*if \(e\.target === el\)\s*\{\s*requestCloseModal\(\);/);
	assert.match(js, /if \(d\.closeModal !== undefined\)\s*\{\s*requestCloseModal\(\);/);
	assert.match(js, /data-keep-modal/);
	assert.match(js, /data-discard-modal/);
});
