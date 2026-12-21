/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { SaveReview } from '../src/canvas/saveReview.ts';

const file = { fileName: 'main.tf', created: false, removedLines: 4, addedLines: 0, findings: [] };
const scope = { previewToken: 'token', sourceRevision: 'rev' };
const empty = { ...file, ...scope, afterSha256: createHash('sha256').update('').digest('hex') };
const unexpected = async () => assert.fail('Unexpected prompt');

test('a service preview that empties main.tf requires a fresh manual decision', async () => {
	const guard = new SaveReview();
	guard.remember(empty);
	assert.equal(await guard.check('token', 'rev', 'main.tf', true, unexpected), 'pause');
	assert.equal(await guard.check('token', 'rev', 'main.tf', false, unexpected), 'stale');
	for (const accepted of [false, true]) {
		guard.remember(empty);
		assert.equal(await guard.check('token', 'rev', 'main.tf', false, async files => {
			assert.deepEqual(files, ['main.tf']);
			return accepted;
		}), accepted ? 'allow' : 'cancel');
	}
});

test('normal edits stay automatic and mismatched previews cannot authorize writes', async () => {
	const guard = new SaveReview();
	const edit = { ...empty, addedLines: 4, afterSha256: 'a'.repeat(64) };
	for (const [revision, target] of [['old', 'main.tf'], ['rev', 'other.tf'], ['rev', undefined]]) {
		guard.remember(edit);
		assert.equal(await guard.check('token', revision!, target, true, unexpected), 'stale');
	}
	guard.remember(edit);
	assert.equal(await guard.check('token', 'rev', 'main.tf', true, unexpected), 'allow');
});

test('one destructive file holds the whole batch until confirmed', async () => {
	const guard = new SaveReview();
	guard.remember({ ...scope, files: [{ ...file, changed: true }, { ...file, fileName: 'new.tf', changed: true, created: true }] });
	assert.equal(await guard.check('token', 'rev', undefined, false, async files => {
		assert.deepEqual(files, ['main.tf']);
		return false;
	}), 'cancel');
});
