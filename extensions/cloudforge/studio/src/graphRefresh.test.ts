/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { openGraphRefresh } from './graphRefresh.ts';

test('a graph for the architecture already open keeps the studio where it is', () => {
	assert.deepEqual(openGraphRefresh('arch', 'arch'), { rebuild: false, restoreView: false, announce: false });
});

test('the first graph and a different architecture rebuild the studio and restore the saved view', () => {
	assert.deepEqual(openGraphRefresh(undefined, 'arch'), { rebuild: true, restoreView: true, announce: true });
	assert.equal(openGraphRefresh('arch', 'other').rebuild, true);
	assert.equal(openGraphRefresh('arch', 'other').restoreView, true);
});
