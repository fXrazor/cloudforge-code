/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseItem } from './drawingItems.ts';
import { iconUrl, isOwnShape, ownShape } from './ownShapes.ts';

const icon = (text: string) => { const shape = ownShape(text); assert.ok('icon' in shape, JSON.stringify(shape)); return shape; };

test('an SVG becomes a picture of the right proportions and survives saving', () => {
	const shape = icon('<?xml version="1.0"?><svg viewBox="0 0 200 100"><path d="M0 0H200V100Z"/></svg>');
	assert.ok(isOwnShape(shape.icon)); assert.equal(iconUrl(shape.icon), shape.icon); assert.ok(Math.abs(shape.width / shape.height - 2) < 0.02);
	const at = { x: 0, y: 0 }; assert.equal(parseItem({ id: 'a', kind: 'icon', text: '', icon: shape.icon, width: shape.width, height: shape.height, positions: { visual: at, technical: at }, members: [] })?.icon, shape.icon);
});

test('scripts and links are taken out, and what is not an SVG or is too large is refused', () => {
	const text = decodeURIComponent(icon('<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><image href="https://example.com/a.png"/><path d="M0 0"/></svg>').icon);
	const plain = /base64,/.test(text) ? Buffer.from(text.split('base64,')[1], 'base64').toString() : text; assert.doesNotMatch(plain, /alert|example\.com/);
	assert.ok('problem' in ownShape('<p>hello</p>')); assert.ok('problem' in ownShape('<svg viewBox="0 0 1 1"><path d="' + 'M0 0'.repeat(30000) + '"/></svg>'));
	assert.equal(isOwnShape('data:text/html,<b>'), false); assert.equal(isOwnShape('https://example.com/a.svg'), false);
});
