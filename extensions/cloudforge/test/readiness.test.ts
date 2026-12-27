/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { enoughMemory, readiness } from '../src/aiStudio/readiness.ts';

test('readiness: the button spins while a part starts, and warns only about a part that failed', () => {
	const seen = [
		readiness('starting', false, false, 'off'),
		readiness('starting', false, true, 'off'),
		readiness('ready', true, false, 'starting'),
		readiness('ready', true, false, 'ready'),
		readiness('failed', false, false, 'ready'),
		readiness('ready', true, false, 'failed'),
		readiness('missing', false, false, 'missing')
	].map(now => [now.ai, now.agents, now.tone]);
	assert.deepEqual(seen, [
		['waiting', 'waiting', 'quiet'], ['starting', 'waiting', 'busy'], ['ready', 'starting', 'busy'], ['ready', 'ready', 'quiet'],
		['failed', 'ready', 'problem'], ['ready', 'failed', 'problem'], ['missing', 'missing', 'quiet']
	]);
});

test('readiness: a computer that is short of memory waits until the AI is opened', () => {
	assert.deepEqual([enoughMemory(1.5 * 1024 ** 3, 'win32'), enoughMemory(6 * 1024 ** 3, 'win32'), enoughMemory(0.2 * 1024 ** 3, 'darwin')], [false, true, true]);
});
