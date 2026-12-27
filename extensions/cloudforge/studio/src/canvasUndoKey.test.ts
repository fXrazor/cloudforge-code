/*---------------------------------------------------------------------------------------------
 *  Ctrl+Z reaches the canvas stack unless a text field already owns the key.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { canvasUndoFromKey } from './canvasUndoKey.ts';

const down = { defaultPrevented: false, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'z', inField: false, readOnlyCanvas: false };

test('Ctrl+Z undoes an unsaved canvas edit', () => {
	assert.equal(canvasUndoFromKey(down), 'undo');
	assert.equal(canvasUndoFromKey({ ...down, ctrlKey: false, metaKey: true }), 'undo');
	assert.equal(canvasUndoFromKey({ ...down, key: 'Z' }), 'undo');
});

test('Ctrl+Shift+Z and Ctrl+Y redo', () => {
	assert.equal(canvasUndoFromKey({ ...down, shiftKey: true }), 'redo');
	assert.equal(canvasUndoFromKey({ ...down, key: 'y' }), 'redo');
});

test('a text field and a read-only canvas keep the key', () => {
	assert.equal(canvasUndoFromKey({ ...down, inField: true }), undefined);
	assert.equal(canvasUndoFromKey({ ...down, readOnlyCanvas: true }), undefined);
	assert.equal(canvasUndoFromKey({ ...down, defaultPrevented: true }), undefined);
	assert.equal(canvasUndoFromKey({ ...down, altKey: true }), undefined);
	assert.equal(canvasUndoFromKey({ ...down, key: 'y', inField: true }), undefined);
});
