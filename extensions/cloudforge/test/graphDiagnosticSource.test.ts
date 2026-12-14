/*---------------------------------------------------------------------------------------------
 *  Graph diagnostics keep the file and line the service found them at.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDiagnosticSource } from '../src/canvas/protocol.ts';

test('a diagnostic source keeps a safe .tf file and line and drops anything else', () => {
	assert.deepEqual(parseDiagnosticSource({ file: 'main.tf', line: 40, column: 1, endLine: 52 }), { file: 'main.tf', line: 40, column: 1 });
	assert.deepEqual(parseDiagnosticSource({ file: 'network.tf.json', line: 3, column: 0 }), { file: 'network.tf.json', line: 3 });
	for (const bad of [undefined, null, 'main.tf', { file: '../main.tf', line: 1 }, { file: 'C:\\x\\main.tf', line: 1 }, { file: '.hidden.tf', line: 1 }, { file: 'notes.md', line: 1 }, { file: 'main.tf', line: 0 }, { file: 'main.tf', line: 1.5 }, { file: 'main.tf' }]) {
		assert.equal(parseDiagnosticSource(bad), undefined, JSON.stringify(bad));
	}
});
