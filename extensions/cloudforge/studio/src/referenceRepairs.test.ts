/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { architectureDiagnostics } from './diagnostics.ts';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer } from './model.ts';
import { ID_IN_NAME_FIELD, repointVariable, similarVariable, useNameReference } from './referenceRepairs.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { terraformCode } from './terraformProjection.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

test('a name field read from the files as .id is reported and fixed to .name in one undo step', async () => {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes(['azurerm_resource_group', 'azurerm_virtual_network', 'azurerm_subnet']);
	const revision = 'a'.repeat(64);
	const node = (id: string, resourceType: string) => ({ id, kind: 'resource' as const, resourceType, name: 'main', label: 'main', hasSource: true, sourceFile: 'main.tf' });
	const graph: HostGraphSnapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: revision, status: 'complete', edges: [], diagnostics: [], nodes: [node('rg', 'azurerm_resource_group'), node('net', 'azurerm_virtual_network'), node('sub', 'azurerm_subnet')] };
	const values = parseResourceValues({ sourceRevision: revision, variables: [], resources: [{ address: 'azurerm_subnet.main', file: 'main.tf', blocks: [], attributes: {
		name: { kind: 'literal', value: 'web' },
		resource_group_name: { kind: 'expression', text: 'azurerm_resource_group.main.id' },
		virtual_network_name: { kind: 'expression', text: 'azurerm_virtual_network.main.name' },
	} }] })!;
	const architecture = hydrateResourceValues(projectGraphSnapshotToArchitecture(graph).architecture, graph, values.resources, values.variables);
	const wrong = (value: typeof architecture) => architectureDiagnostics(value).filter(item => item.code === ID_IN_NAME_FIELD).map(item => item.path);
	assert.deepEqual(wrong(architecture), ['resource_group_name']);
	const history = historyReducer(createHistory(architecture), { type: 'applyResourceCode', resources: [useNameReference(architecture.resources.find(item => item.id === 'sub')!, 'resource_group_name')] });
	assert.deepEqual(wrong(history.present), []);
	const code = terraformCode(history.present, 'sub');
	assert.match(code, /resource_group_name\s+= azurerm_resource_group\.main\.name/);
	assert.match(code, /virtual_network_name\s+= azurerm_virtual_network\.main\.name/);
	assert.deepEqual(wrong(historyReducer(history, { type: 'undo' }).present), ['resource_group_name']);
});

test('an undeclared variable is repointed everywhere without touching longer names', () => {
	const vm = sampleArchitecture().resources.find(item => item.id === 'vm')!;
	const before = { ...vm, settings: { ...vm.settings, a: 'var.ssh-key', b: '${var.ssh-key}-x', c: 'var.ssh-key-2' }, terraformExtras: { attrs: { d: { $expr: 'trimspace(var.ssh-key)' } }, blocks: [{ type: 'admin_ssh_key', labels: [], body: { attrs: { public_key: { $expr: 'var.ssh-key' } }, blocks: [] } }] } };
	const after = repointVariable(before, 'ssh-key', 'ssh_public_key');
	assert.equal(after.settings.a, 'var.ssh_public_key');
	assert.equal(after.settings.b, '${var.ssh_public_key}-x');
	assert.equal(after.settings.c, 'var.ssh-key-2');
	assert.deepEqual(after.terraformExtras!.attrs.d, { $expr: 'trimspace(var.ssh_public_key)' });
	assert.deepEqual(after.terraformExtras!.blocks[0].body.attrs.public_key, { $expr: 'var.ssh_public_key' });
	assert.equal(repointVariable(vm, 'ssh-key', 'ssh_public_key'), vm);
});

test('only one clearly similar variable is suggested', () => {
	assert.equal(similarVariable('ssh-key', ['location', 'ssh_public_key', 'prefix']), 'ssh_public_key');
	assert.equal(similarVariable('ssh-key', ['location', 'prefix']), undefined);
	assert.equal(similarVariable('web_subnet', ['web_subnet_a', 'web_subnet_b']), undefined);
});
