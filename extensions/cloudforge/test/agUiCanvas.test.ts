/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
	AgUiCanvasHub,
	agUiDiscoveryFile,
	computeStateDelta,
	formatSseEvent,
	normalizeFolderPath,
	parseAgUiCanvasCall,
	registerAgUiEndpoint,
	sameFolderPath,
	unregisterAgUiEndpoint,
	type AgUiCanvasState,
	type AgUiEvent
} from '../src/aiStudio/agUiCanvas.ts';

test('ag-ui: computeStateDelta produces minimal RFC 6902 patches for moved, added, and removed nodes', () => {
	const prev: AgUiCanvasState = {
		design: 'Hub',
		viewport: { x: 0, y: 0, width: 1200, height: 800, zoom: 1 },
		selected: ['azurerm_linux_virtual_machine.vm1'],
		hardToRead: 2,
		nodes: {
			'azurerm_linux_virtual_machine.vm1': { name: 'vm1', kind: 'resource', x: 100, y: 100, width: 64, height: 64 },
			'azurerm_managed_disk.old': { name: 'old', kind: 'resource', x: 500, y: 100, width: 48, height: 48 }
		},
		updatedAt: 1000
	};
	const next: AgUiCanvasState = {
		design: 'Hub',
		viewport: { x: 0, y: 0, width: 1200, height: 800, zoom: 1 },
		selected: ['azurerm_linux_virtual_machine.vm1'],
		hardToRead: 0,
		nodes: {
			'azurerm_linux_virtual_machine.vm1': { name: 'vm1', kind: 'resource', x: 100, y: 100, width: 64, height: 64 },
			'azurerm_managed_disk.d1': { name: 'd1', kind: 'resource', x: 200, y: 100, width: 48, height: 48 }
		},
		updatedAt: 2000
	};
	const delta = computeStateDelta(prev, next);
	assert.deepEqual(delta, [
		{ op: 'replace', path: '/hardToRead', value: 0 },
		{ op: 'remove', path: '/nodes/azurerm_managed_disk.old' },
		{ op: 'add', path: '/nodes/azurerm_managed_disk.d1', value: next.nodes['azurerm_managed_disk.d1'] },
		{ op: 'replace', path: '/updatedAt', value: 2000 }
	]);
});

test('ag-ui: hub streams RUN_STARTED, TOOL_CALL_*, STATE_SNAPSHOT, STATE_DELTA, RUN_FINISHED and enforces permissions', async () => {
	const hub = new AgUiCanvasHub();
	const events: AgUiEvent[] = [];
	const unsub = hub.subscribe(event => events.push(event));

	// External non-live edit is refused without touching the canvas.
	const refused = await hub.executeCall(
		{ agent: 'Codex', own: false, live: false, request: { op: 'edit', note: 'Tidy', edits: [{ do: 'lay_out' }] } },
		async () => { throw new Error('must not run'); }
	);
	assert.equal(refused.applied, false);
	assert.match(String(refused.reason), /Live editing is off/);

	// First `look` emits STATE_SNAPSHOT.
	const looked = await hub.executeCall(
		{ agent: 'Codex', own: false, live: true, archKey: 'hub', request: { op: 'look', words: '' } },
		async () => ({
			design: 'Hub',
			selected: [],
			layout: { hardToRead: 1 },
			elements: [{ on: 'azurerm_managed_disk.d1', name: 'd1', kind: 'resource', x: 600, y: 120, width: 48, height: 48 }]
		})
	);
	assert.equal(looked.design, 'Hub');
	assert.ok(events.some(e => e.type === 'RUN_STARTED'));
	assert.ok(events.some(e => e.type === 'TOOL_CALL_START' && e.toolCallName === 'cloudforge_live_canvas'));
	assert.ok(events.some(e => e.type === 'STATE_SNAPSHOT' && e.snapshot?.nodes['azurerm_managed_disk.d1']?.x === 600));
	assert.ok(events.some(e => e.type === 'RUN_FINISHED'));

	// Subsequent Workbench own `edit` emits incremental STATE_DELTA (not a full snapshot).
	events.length = 0;
	const edited = await hub.executeCall(
		{ agent: 'CloudForge AI Studio', own: true, live: false, archKey: 'hub', request: { op: 'edit', note: 'Move disk', edits: [{ do: 'move' }] } },
		async () => ({
			applied: true,
			remainingHardToRead: 0,
			now: [{ on: 'azurerm_managed_disk.d1', x: 240, y: 120, width: 48, height: 48 }]
		})
	);
	assert.equal(edited.applied, true);
	const deltaEvent = events.find(e => e.type === 'STATE_DELTA');
	assert.ok(deltaEvent && Array.isArray(deltaEvent.delta));
	assert.ok(deltaEvent!.delta.some(op => typeof op !== 'string' && op.path === '/nodes/azurerm_managed_disk.d1' && op.op === 'replace'));
	assert.ok(formatSseEvent(deltaEvent!).startsWith('data: '));

	// Late subscriber immediately receives the latest STATE_SNAPSHOT.
	const late: AgUiEvent[] = [];
	const unsubLate = hub.subscribe(event => late.push(event));
	assert.equal(late.length, 1);
	assert.equal(late[0].type, 'STATE_SNAPSHOT');
	assert.equal(late[0].snapshot?.nodes['azurerm_managed_disk.d1']?.x, 240);
	unsub();
	unsubLate();
});

test('ag-ui: discovery file supports multiple windows, path normalization, and payload validation', async () => {
	assert.equal(sameFolderPath('\\\\?\\E:\\Projects\\Arch 2\\', 'e:/projects/arch 2'), true);
	assert.equal(normalizeFolderPath('E:\\A\\B\\'), 'e:/a/b');
	assert.equal(parseAgUiCanvasCall({ request: { op: 'invalid' } }), undefined);
	assert.equal(parseAgUiCanvasCall({ agent: 'Codex', own: false, live: true, request: { op: 'look' } })?.agent, 'Codex');

	const root = mkdtempSync(path.join(tmpdir(), 'cf-agui-'));
	try {
		const file = agUiDiscoveryFile(root);
		await registerAgUiEndpoint(file, {
			url: 'http://127.0.0.1:41001/ag-ui/canvas/call',
			eventsUrl: 'http://127.0.0.1:41001/ag-ui/canvas/events',
			stateUrl: 'http://127.0.0.1:41001/ag-ui/canvas/state',
			token: 'token-window-one-123456',
			pid: 1001,
			folder: 'E:\\Proj\\Arch1'
		});
		await registerAgUiEndpoint(file, {
			url: 'http://127.0.0.1:41002/ag-ui/canvas/call',
			eventsUrl: 'http://127.0.0.1:41002/ag-ui/canvas/events',
			stateUrl: 'http://127.0.0.1:41002/ag-ui/canvas/state',
			token: 'token-window-two-123456',
			pid: 1002,
			folder: 'E:\\Proj\\Arch2'
		});
		await unregisterAgUiEndpoint(file, 'token-window-one-123456');
		assert.equal(existsSync(file), true);
		await unregisterAgUiEndpoint(file, 'token-window-two-123456');
		assert.equal(existsSync(file), false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
