/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Architecture, BoardItem } from './model.ts';
import { buildHostViewState, projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { earlierCanvasName, resourceTitle } from './resourceNaming.ts';
import { sanitizeViewState } from '../../src/canvas/protocol.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

const node = (id: string, name: string) => ({ id, kind: 'resource' as const, resourceType: 'azurerm_storage_account', name, label: name, hasSource: true });
const snapshot = (nodes: HostGraphSnapshot['nodes'], edges: HostGraphSnapshot['edges'] = []): HostGraphSnapshot => ({ workspaceId: 'ws', architectureId: 'arch', architectureName: 'Design', sourceRevision: 'a'.repeat(64), status: 'complete', diagnostics: [], nodes, edges });
const drawing = (id: string, extra: Partial<BoardItem>): BoardItem => ({ id, kind: 'note', text: id, positions: { visual: { x: 10, y: 20 }, technical: { x: 10, y: 20 } }, width: 200, height: 120, members: [], ...extra });

/** Closed and reopened: through the extension host's own check, with no copy left in the window. */
const reopen = (architecture: Architecture, next: HostGraphSnapshot) => {
	const state = buildHostViewState({ architecture, mode: 'visual', theme: 'light', selectedId: '', focusedWorkspaceOpen: false, inspectorOpen: false, libraryOpen: false });
	const viewState = sanitizeViewState(JSON.parse(JSON.stringify(state)));
	return projectGraphSnapshotToArchitecture(next, { viewState: viewState as unknown as typeof state }).architecture;
};

test('drawings, lines, groups and layers are all still there after closing and reopening', () => {
	const open = projectGraphSnapshotToArchitecture(snapshot([node('n1', 'logs'), node('n2', 'data')], [{ fromId: 'n1', toId: 'n2', kind: 'dependsOn' }])).architecture;
	const drawn: Architecture = {
		...open,
		items: [drawing('note', { tags: [{ label: 'Risk', color: '#f16c7f' }] }), drawing('frame', { kind: 'frame', members: ['n1'], containerStyle: 'icon' })],
		connections: [
			...open.connections.map(line => ({ ...line, stroke: '#123456' })),
			{ id: 'line', source: { kind: 'element', elementId: 'note' }, target: { kind: 'element', elementId: 'n2' }, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], endHead: 'diamond' },
		] as Architecture['connections'],
		groups: [{ id: 'g', label: 'Group', members: ['note', 'n1'] }],
		layerOrder: ['n2', 'note', 'frame', 'n1'],
	};
	// The service numbered the resources the other way round this time.
	const again = reopen(drawn, snapshot([node('n1', 'data'), node('n2', 'logs')], [{ fromId: 'n2', toId: 'n1', kind: 'dependsOn' }]));
	assert.deepEqual(again.items[0], drawn.items[0]);
	assert.deepEqual(again.items[1].members, ['n2'], 'follows its resource to the new id');
	assert.equal(again.items[1].containerStyle, 'icon');
	const line = again.connections.find(connection => connection.id === 'line')!;
	assert.equal(line.target.kind === 'element' && line.target.elementId, 'n1');
	assert.deepEqual(line.points, [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
	assert.equal(line.endHead, 'diamond');
	assert.equal(again.connections.length, drawn.connections.length);
	if (open.connections.length) { assert.equal(again.connections.find(connection => connection.id === 'n2->n1')?.stroke, '#123456'); }
	assert.deepEqual(again.groups, [{ id: 'g', label: 'Group', members: ['note', 'n2'] }]);
	assert.deepEqual(again.layerOrder, ['n1', 'note', 'frame', 'n2']);
});

test('a line to a resource that has gone is dropped, and a damaged board is ignored', () => {
	const open = projectGraphSnapshotToArchitecture(snapshot([node('n1', 'logs'), node('n2', 'data')])).architecture;
	const drawn: Architecture = { ...open, items: [drawing('note', {})], connections: [{ id: 'line', source: { kind: 'element', elementId: 'note' }, target: { kind: 'element', elementId: 'n2' } }] as Architecture['connections'] };
	const again = reopen(drawn, snapshot([node('n1', 'logs')]));
	assert.equal(again.items.length, 1);
	assert.equal(again.connections.length, 0);
	assert.equal(sanitizeViewState({ board: { items: 'x' } }).board, undefined);
	assert.equal(sanitizeViewState({ board: { items: [{ text: 'x'.repeat(2_000_000) }], connections: [] } }).board, undefined);
});

test('the canvas shows the resource name, not the address the service sends, and an earlier canvas name survives', () => {
	const sent = { ...node('n1', 'logs'), label: 'azurerm_storage_account.logs' };
	const open = projectGraphSnapshotToArchitecture(snapshot([sent])).architecture;
	assert.equal(resourceTitle(open.resources[0], open), 'logs');
	assert.equal(open.resources[0].label, undefined);
	const typed: Architecture = { ...open, resources: open.resources.map(resource => ({ ...resource, label: 'Audit logs' })) };
	const again = reopen(typed, snapshot([sent]));
	assert.equal(resourceTitle(again.resources[0], again), 'logs');
	assert.equal(earlierCanvasName(again.resources[0], again), 'Audit logs');
	assert.equal(projectGraphSnapshotToArchitecture(snapshot([sent]), { previousArchitecture: typed }).architecture.resources[0].label, 'Audit logs', 'and a refresh');
});
