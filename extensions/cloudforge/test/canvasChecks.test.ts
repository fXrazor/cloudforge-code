/*---------------------------------------------------------------------------------------------
 *  The canvas's own checks reach the project and Problems: the protocol message and its limits.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

test('canvas checks pass through and malformed ones are refused', () => {
	const finding = { resourceId: 'azurerm_subnet.app', severity: 'error', message: 'address_prefixes: Enter a value.' };
	assert.deepEqual(
		[
			parseWebviewMessage({ type: 'canvasChecks', findings: [finding, { ...finding, severity: 'warning', extra: 1 }] }),
			parseWebviewMessage({ type: 'canvasChecks', findings: [] }),
			parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, severity: 'info' }] }),
			parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, message: '' }] }),
			parseWebviewMessage({ type: 'canvasChecks', findings: 'all good' }),
		],
		[
			{ type: 'canvasChecks', findings: [finding, { ...finding, severity: 'warning' }] },
			{ type: 'canvasChecks', findings: [] },
			undefined,
			undefined,
			undefined,
		],
	);
});
