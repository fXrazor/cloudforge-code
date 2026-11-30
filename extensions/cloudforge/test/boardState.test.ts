/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_BOARD_CHARS, sanitizeBoardState } from '../src/canvas/boardState.ts';
import { sanitizeViewState } from '../src/canvas/protocol.ts';

const at = { visual: { x: 10, y: 20 }, technical: { x: 10, y: 20 } };

test('the board keeps drawings, connectors, groups and container sizes the webview sends', () => {
	const board = sanitizeBoardState({
		items: [
			{ id: 'n1', kind: 'note', text: 'Break-glass only', width: 180, height: 120, fill: '#fff3bf', bold: true, positions: at, members: [] },
			{ id: 'i1', kind: 'icon', icon: 'icon-library/thesvg/kubernetes.svg', text: 'Cluster', width: 64, height: 64, positions: at, members: [] },
			{ id: 'k1', kind: 'ink', path: 'M0 0Q10 10 20 20L100 100', text: '', width: 40, height: 40, strokeColor: 'var(--accent)', positions: at, members: [] },
			{ id: 'f1', kind: 'frame', text: 'Hub', width: 600, height: 400, positions: at, members: ['node-1', 'n1'] },
		],
		connections: [{ id: 'c1', source: { kind: 'element', elementId: 'n1' }, target: { kind: 'element', elementId: 'node-2', port: 'top', anchor: { x: 0.5, y: 0 } }, label: 'why', pattern: 'dashed', width: 2 }],
		groups: [{ id: 'g1', label: 'Access', members: ['node-1', 'node-2'] }],
		layerOrder: ['f1', 'n1'],
		dependencyStyles: { '*': { routing: 'elbow', stroke: '#336699' } },
		resources: { 'node-1': { containerSize: { width: 800, height: 500 }, label: 'Hub RG', visualParentId: null } },
	});
	assert.equal(board?.items.length, 4);
	assert.equal(board?.items[0].bold, true);
	assert.deepEqual(board?.connections[0].target, { kind: 'element', elementId: 'node-2', port: 'top', anchor: { x: 0.5, y: 0 } });
	assert.deepEqual(board?.groups, [{ id: 'g1', label: 'Access', members: ['node-1', 'node-2'] }]);
	assert.deepEqual(board?.dependencyStyles, { '*': { routing: 'elbow', stroke: '#336699' } });
	assert.deepEqual(board?.resources?.['node-1'], { containerSize: { width: 800, height: 500 }, label: 'Hub RG', visualParentId: null });
});

test('the board drops unknown keys, unsafe colours, icons outside the library and malformed items', () => {
	const board = sanitizeBoardState({
		items: [
			{ id: 'n1', kind: 'note', text: 'x', width: 100, height: 100, positions: at, members: [], fill: 'red;background:url(x)', onclick: 'alert(1)' },
			{ id: 'i1', kind: 'icon', icon: '../../secrets.svg', text: '', width: 64, height: 64, positions: at, members: [] },
			{ id: 'k1', kind: 'ink', path: '<script>', text: '', width: 10, height: 10, positions: at, members: [] },
			{ id: 'bad', kind: 'video', text: '', width: 10, height: 10, positions: at, members: [] },
			{ id: 'nan', kind: 'note', text: '', width: Number.NaN, height: 10, positions: at, members: [] },
		],
		connections: [{ id: 'c1', source: { kind: 'element', elementId: 'n1' }, target: { kind: 'file', path: 'C:/x' } }],
	});
	assert.equal(board?.items.length, 1);
	assert.equal(board?.items[0].fill, undefined);
	assert.equal((board?.items[0] as Record<string, unknown>).onclick, undefined);
	assert.equal(board?.connections.length, 0);
});

test('an empty board is not stored, and one over the size cap is dropped whole', () => {
	assert.equal(sanitizeBoardState({ items: [], connections: [] }), undefined);
	const ink = 'M0 0' + 'L1 1'.repeat(5000);
	const items = Array.from({ length: 60 }, (_, index) => ({ id: 'k' + index, kind: 'ink', path: ink, text: '', width: 10, height: 10, positions: at, members: [] }));
	assert.ok(JSON.stringify(items).length > MAX_BOARD_CHARS);
	assert.equal(sanitizeBoardState({ items, connections: [] }), undefined);
});

test('the view state carries the board through the host sanitiser', () => {
	const state = sanitizeViewState({ board: { items: [{ id: 'n1', kind: 'text', text: 'Hello', width: 100, height: 40, positions: at, members: [] }], connections: [] } });
	assert.equal(state.board?.items[0].text, 'Hello');
	assert.equal(sanitizeViewState({}).board, undefined);
});
