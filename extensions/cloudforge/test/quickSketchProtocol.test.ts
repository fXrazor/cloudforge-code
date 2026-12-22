/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

const canvas = { name: 'Untitled', resources: [], items: [{ id: 'note' }], connections: [] };
const id = '0123456789abcdef';

test('sketch messages carry only a sketch id and a canvas model', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'sketchSave', architecture: canvas }), { type: 'sketchSave', architecture: canvas });
	assert.deepEqual(parseWebviewMessage({ type: 'sketchSave', sketchId: id, close: true, architecture: canvas }), { type: 'sketchSave', sketchId: id, close: true, architecture: canvas });
	assert.deepEqual(parseWebviewMessage({ type: 'sketchSave', name: 'Hub', architecture: canvas }), { type: 'sketchSave', name: 'Hub', architecture: canvas });
	assert.equal(parseWebviewMessage({ type: 'sketchSave', sketchId: '../x', architecture: canvas }), undefined);
	assert.equal(parseWebviewMessage({ type: 'sketchSave', architecture: { name: 'x' } }), undefined);
	assert.equal(parseWebviewMessage({ type: 'sketchSave', close: 'yes', architecture: canvas }), undefined);
	assert.deepEqual(parseWebviewMessage({ type: 'sketchOpen', sketchId: id }), { type: 'sketchOpen', sketchId: id });
	assert.deepEqual(parseWebviewMessage({ type: 'sketchDelete', sketchId: id }), { type: 'sketchDelete', sketchId: id });
	assert.deepEqual(parseWebviewMessage({ type: 'sketchRestore', sketchId: id }), { type: 'sketchRestore', sketchId: id });
	assert.equal(parseWebviewMessage({ type: 'sketchOpen', sketchId: 'C:\\\\x' }), undefined);
	assert.deepEqual(parseWebviewMessage({ type: 'sketchRename', sketchId: id, name: 'Shop' }), { type: 'sketchRename', sketchId: id, name: 'Shop' });
	assert.equal(parseWebviewMessage({ type: 'sketchRename', sketchId: id, name: '  ' }), undefined);
	assert.deepEqual(parseWebviewMessage({ type: 'sketchSave', key: 7, keep: true, architecture: canvas }), { type: 'sketchSave', key: 7, keep: true, architecture: canvas });
	assert.deepEqual(parseWebviewMessage({ type: 'sketchSave', file: 'as', architecture: canvas }), { type: 'sketchSave', file: 'as', architecture: canvas });
	assert.equal(parseWebviewMessage({ type: 'sketchSave', file: 'C:\\x.cfsketch', architecture: canvas }), undefined, 'a page never names a path');
	assert.equal(parseWebviewMessage({ type: 'sketchSave', key: 'x', architecture: canvas }), undefined);
	assert.equal(parseWebviewMessage({ type: 'sketchSave', keep: 'yes', architecture: canvas }), undefined);
	assert.deepEqual(parseWebviewMessage({ type: 'sketchClose' }), { type: 'sketchClose' });
});

test('the setup page sends a folder name and a location word, never a path', () => {
	const ok = parseWebviewMessage({ type: 'createProjectFromSetup', setup: { name: ' Shop platform ', location: 'documents', startFrom: 'blank', files: [{ fileName: 'versions.tf', contents: 'terraform {}\n' }] } });
	assert.deepEqual(ok, { type: 'createProjectFromSetup', setup: { name: 'Shop platform', location: 'documents', startFrom: 'blank', files: [{ fileName: 'versions.tf', contents: 'terraform {}\n' }] } });
	const sketch = parseWebviewMessage({ type: 'createProjectFromSetup', setup: { name: 'Shop', location: 'choose', startFrom: 'sketch', sketchId: id, layout: { version: 1 } } });
	assert.equal(sketch?.type, 'createProjectFromSetup');
	for (const setup of [
		{ name: 'C:\\\\Windows', location: 'documents', startFrom: 'blank' },
		{ name: '..', location: 'documents', startFrom: 'blank' },
		{ name: 'con', location: 'documents', startFrom: 'blank' },
		{ name: 'Shop', location: 'D:\\\\Projects', startFrom: 'blank' },
		{ name: 'Shop', location: 'documents', startFrom: 'everything' },
		{ name: 'Shop', location: 'documents', startFrom: 'blank', files: [{ fileName: '../evil.tf', contents: 'x' }] },
	]) {
		assert.equal(parseWebviewMessage({ type: 'createProjectFromSetup', setup }), undefined, JSON.stringify(setup));
	}
});
