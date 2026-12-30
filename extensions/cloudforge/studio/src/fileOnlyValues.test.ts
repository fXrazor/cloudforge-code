/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { architectureDiagnostics } from './diagnostics.ts';
import { resourceFormIssues } from './formDefinition.ts';
import type { Architecture } from './model.ts';
import { addressFindings } from './networkAddressing.ts';
import { formatIssue } from './providerRules.ts';
import { hydrateResourceValues, type FileBlockValues, type FileValue } from './resourceValues.ts';
import { canvasDiffersFromFiles, changedFilePayloads, projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';

const literal = (value: unknown): FileValue => ({ kind: 'literal', value } as FileValue);
const dynamic = (label: string): FileBlockValues => ({ name: 'dynamic', labels: [label], attributes: {}, blocks: [] });

/** One block as the service reads it from a file. */
async function opened(type: string, attributes: Record<string, FileValue>, blocks: FileBlockValues[], data = false): Promise<Architecture> {
	setCatalogReader(async file => JSON.parse(fs.readFileSync(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes([type]);
	const address = (data ? 'data.' : '') + type + '.main';
	const graph = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: '1', status: 'current', diagnostics: [], edges: [],
		nodes: [{ id: 'n', kind: data ? 'data' : 'resource', name: 'main', label: address, resourceType: type, hasSource: true, sourceFile: 'main.tf', line: 1 }],
	} as unknown as Parameters<typeof projectGraphSnapshotToArchitecture>[0];
	const { architecture } = projectGraphSnapshotToArchitecture(graph);
	return hydrateResourceValues(architecture, graph, [{ address, file: 'main.tf', attributes, blocks }] as unknown as Parameters<typeof hydrateResourceValues>[2]);
}
const errors = (architecture: Architecture) => [
	...resourceFormIssues(architecture.resources[0], architecture.variables, architecture),
	...architectureDiagnostics(architecture).filter(item => item.severity === 'error').map(item => item.message),
];

test('a dynamic block counts as set, and a missing one is still reported', async () => {
	const rule = { name: 'request_routing_rule', attributes: { name: literal('r'), rule_type: literal('Basic'), http_listener_name: literal('l'), backend_http_settings_name: literal('b') }, blocks: [] };
	const withDynamic = await opened('azurerm_application_gateway', {}, [dynamic('http_listener'), dynamic('backend_http_settings'), rule]);
	assert.ok(withDynamic.resources[0].setInFile?.length);
	assert.deepEqual(errors(withDynamic).filter(message => /http_listener|backend_http_settings/.test(message)), []);
	const without = await opened('azurerm_application_gateway', {}, [rule]);
	assert.equal(without.resources[0].setInFile, undefined);
	assert.ok(errors(without).some(message => /http_listener/.test(message)));
});

test('a value the service hides is not a missing value', async () => {
	const hidden = await opened('azurerm_windows_virtual_machine', { admin_password: { kind: 'redacted' } as FileValue }, []);
	assert.deepEqual(errors(hidden).filter(message => /admin_password/.test(message)), []);
	assert.ok(errors(await opened('azurerm_mssql_server', {}, [])).length);
});

test('an address pool in a dynamic block is an address range', async () => {
	const missing = (architecture: Architecture) => addressFindings(architecture).filter(item => /Address space is required/.test(item.message));
	assert.deepEqual(missing(await opened('azurerm_virtual_network', {}, [dynamic('ip_address_pool')])), []);
	assert.equal(missing(await opened('azurerm_virtual_network', {}, [])).length > 0, true);
});

test('a data source is not asked for what its resource needs', async () => {
	assert.deepEqual(errors(await opened('aws_ssm_parameter', { name: literal('/a') }, [], true)), []);
	assert.ok(errors(await opened('aws_ssm_parameter', { name: literal('/a') }, [])).some(message => /type/.test(message)));
});

test('the ARN of a policy that AWS manages has no account number', () => {
	assert.equal(formatIssue('arn:aws:iam::aws:policy/ReadOnlyAccess', { type: 'string', format: 'arn' }), undefined);
});

test('an icon or a move is not an unsaved change, an edit is', async () => {
	const baseline = await opened('azurerm_virtual_network', { address_space: literal(['10.0.0.0/16']) }, []);
	const check = (present: Architecture) => ({ present, baseline, dirty: changedFilePayloads(present, null, baseline).length > 0 });
	const [resource] = baseline.resources;
	const moved = { ...baseline, resources: [{ ...resource, positions: { ...resource.positions, visual: { x: 900, y: 900 } } }] };
	const edited = { ...baseline, resources: [{ ...resource, settings: { ...resource.settings, address_space: '["10.9.0.0/16"]' } }] };
	assert.equal(canvasDiffersFromFiles(baseline, baseline, { dirty: false }), false);
	assert.equal(canvasDiffersFromFiles(moved, baseline, { dirty: false }), true, 'not compared yet');
	assert.equal(canvasDiffersFromFiles(moved, baseline, check(moved)), false);
	assert.equal(canvasDiffersFromFiles(edited, baseline, check(moved)), true, 'a check of an earlier canvas says nothing');
	assert.equal(canvasDiffersFromFiles(edited, baseline, check(edited)), true);
});

test('an example value is not shown for an argument that the file leaves out', async () => {
	const network = await opened('azurerm_virtual_network', {}, [dynamic('ip_address_pool')]);
	assert.equal(network.resources[0].settings['Address space'], undefined);
	const workspace = await opened('azurerm_log_analytics_workspace', { retention_in_days: literal(30) }, []);
	assert.equal(workspace.resources[0].settings['Retention days'], '30');
});
