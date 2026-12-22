/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { createHistory, historyReducer } from './model.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { terraformCode } from './terraformProjection.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

test('a reference and a variable read from the files survive deleting the resource and bringing it back', async () => {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes(['azurerm_network_interface', 'azurerm_linux_virtual_machine']);
	const revision = 'a'.repeat(64);
	const node = (id: string, resourceType: string, name: string) => ({ id, kind: 'resource' as const, resourceType, name, label: name, hasSource: true, sourceFile: 'main.tf' });
	const graph: HostGraphSnapshot = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: revision, status: 'complete', edges: [], diagnostics: [],
		nodes: [node('nic-1', 'azurerm_network_interface', 'nic'), node('vm-1', 'azurerm_linux_virtual_machine', 'vm')],
	};
	const values = parseResourceValues({
		sourceRevision: revision,
		variables: [{ name: 'admin', file: 'variables.tf', type: 'string', sensitive: false }],
		resources: [{
			address: 'azurerm_linux_virtual_machine.vm', file: 'main.tf', blocks: [], attributes: {
				network_interface_ids: { kind: 'expression', text: '[azurerm_network_interface.nic.id]' },
				admin_username: { kind: 'expression', text: 'var.admin' },
			},
		}],
	})!;
	const projected = projectGraphSnapshotToArchitecture(graph).architecture;
	let history = createHistory(hydrateResourceValues(projected, graph, values.resources, values.variables));
	history = historyReducer(history, { type: 'delete', id: 'vm-1' });
	history = historyReducer(history, { type: 'undo' });
	const code = terraformCode(history.present, 'vm-1');
	assert.match(code, /network_interface_ids\s+= \[azurerm_network_interface\.nic\.id\]/);
	assert.match(code, /admin_username\s+= var\.admin/);
});
