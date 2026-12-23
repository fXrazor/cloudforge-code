/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { darkPicture, drawnPart, framedPicture, pictureBounds, pictureFrame } from './canvasPicture.ts';

const content = { x: 0, y: 0, width: 1600, height: 1000 };

test('the picture shows the part of the design that was on screen', () => {
	assert.deepEqual(pictureFrame(content, { x: -400, y: -200, zoom: 2, width: 1600, height: 1000 }), { x: 200, y: 100, width: 800, height: 500 });
});

test('a view of everything, of nothing or of no size shows the whole design', () => {
	for (const view of [undefined, { x: 500, y: 500, zoom: 0.1, width: 1600, height: 1000 }, { x: 9000, y: 9000, zoom: 1, width: 1600, height: 1000 }, { x: 0, y: 0, zoom: 1, width: 0, height: 0 }]) {
		assert.deepEqual(pictureFrame(content, view), content);
	}
});

test('every picture has the same shape, with the subject in the middle', () => {
	assert.deepEqual(pictureFrame({ x: 0, y: 0, width: 1000, height: 1000 }, undefined), { x: -300, y: 0, width: 1600, height: 1000 });
});

test('the drawing is cropped by its view box and keeps its content', () => {
	const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000" fill="#203049"><svg width="5" height="5" viewBox="0 0 1 1"/><rect fill="white" stroke="#ff0000"/></svg>';
	assert.deepEqual(pictureBounds(svg), content);
	const framed = framedPicture(svg, { x: 10, y: 20, width: 160, height: 100 });
	assert.match(framed, /^<svg xmlns="[^"]+" width="1280" height="800" viewBox="10 20 160 100"/);
	assert.match(framed, /<svg width="5" height="5" viewBox="0 0 1 1"\/>/);
	const dark = darkPicture(svg);
	assert.doesNotMatch(dark, /fill="white"|#203049/);
	assert.match(dark, /stroke="#ff0000"/);
});

test('empty space around the design is left out', () => {
	const pixels = new Uint8Array(10 * 10 * 4).fill(255);
	pixels.fill(0, (5 * 10 + 4) * 4, (5 * 10 + 6) * 4);
	assert.deepEqual(drawnPart(pixels, 10, 10, { x: 0, y: 0, width: 1000, height: 1000 }), { x: 376, y: 476, width: 248, height: 148 });
	assert.deepEqual(drawnPart(new Uint8Array(400), 10, 10, content), content);
});
