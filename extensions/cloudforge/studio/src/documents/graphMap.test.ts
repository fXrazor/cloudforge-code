/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { mapAt, mapPlaces } from './graphMap.ts';

const areas = [{ x: -500, z: 0, size: 200, count: 9 }, { x: 0, z: 0, size: 0, count: 0 }, { x: 500, z: 300, size: 100, count: 3 }];
test('every area that has something fits on the map, and what is further away is higher up', () => {
	const { places } = mapPlaces(areas, 150, 108); assert.deepEqual(places.map(({ at }) => at), [0, 2]); for (const { x, y, size } of places) { assert.ok(x - size >= 13 && x + size <= 137 && y - size >= 13 && y + size <= 95); } assert.ok(places[1].y < places[0].y);
});
test('a click on the map finds the area', () => { const { places } = mapPlaces(areas, 150, 108); for (const { at, x, y } of places) { assert.equal(mapAt(areas, 150, 108, x, y), at); } assert.equal(mapAt(areas, 150, 108, 2, 2), -1); });
