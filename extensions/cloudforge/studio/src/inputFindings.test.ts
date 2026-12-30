/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { INPUT_NEEDS_VALUE, INPUT_UNDECLARED, inputFindings, inputHasValue, inputOfFinding } from './inputFindings.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { terraformCode } from './terraformProjection.ts';
import { variableUses, type VariableDefinition } from './variables.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

async function windowsMachines(password: string, variables: readonly { name: string; default?: unknown }[]) {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes(['azurerm_windows_virtual_machine']);
	const sourceRevision = 'a'.repeat(64);
	const names = ['win_1', 'win_2', 'win_3'];
	const graph = {
		workspaceId: 'w', architectureId: 'a', architectureName: 'Test', sourceRevision, status: 'complete', edges: [], diagnostics: [],
		nodes: names.map((name, index) => ({ id: name, kind: 'resource', resourceType: 'azurerm_windows_virtual_machine', name, label: name, hasSource: true, sourceFile: 'main.tf', sourceLine: index + 1 })),
	} as HostGraphSnapshot;
	const values = parseResourceValues({
		sourceRevision,
		variables: variables.map(item => ({ file: 'variables.tf', type: 'string', sensitive: true, ...item })),
		resources: names.map(name => ({ address: 'azurerm_windows_virtual_machine.' + name, file: 'main.tf', blocks: [], attributes: { admin_password: { kind: 'expression', text: password } } })),
	})!;
	return { architecture: hydrateResourceValues(projectGraphSnapshotToArchitecture(graph).architecture, graph, values.resources, values.variables), fileVariables: values.variables };
}
const noFiles = { files: [], stored: [], projectBindings: [] };

test('a password that reads a declared variable does not also ask for a variable named after the field', async () => {
	const { architecture, fileVariables } = await windowsMachines('var.windows_admin_password', [{ name: 'windows_admin_password' }]);
	assert.deepEqual([...variableUses(architecture)].map(([name, ids]) => [name, ids.size]), [['windows_admin_password', 3]]);
	assert.doesNotMatch(terraformCode(architecture, undefined, 'main.tf'), /win_1_admin_password/);
	const findings = inputFindings(architecture, { inventory: noFiles, fileVariables });
	assert.deepEqual(findings.map(item => [item.code, item.severity, inputOfFinding(item), item.resourceId, item.path]), [[INPUT_NEEDS_VALUE, 'warning', 'windows_admin_password', 'win_1', 'admin_password']]);
	assert.match(findings[0].message, /2 other resources use it too/);
});

test('a password typed on the canvas is still written as an input named after the field', async () => {
	const { architecture } = await windowsMachines('var.shared', [{ name: 'shared' }]);
	const typed = { ...architecture, resources: architecture.resources.map((item, index) => index ? item : { ...item, fieldBindings: undefined, settings: { ...item.settings, admin_password: 'typed' } }) };
	assert.ok(variableUses(typed).has('win_1_admin_password'));
	assert.match(terraformCode(typed, undefined, 'main.tf'), /var\.win_1_admin_password/);
});

test('a used input that nothing declares is an error, unless some declarations could not be read', async () => {
	const { architecture, fileVariables } = await windowsMachines('var.nowhere', []);
	assert.deepEqual(inputFindings(architecture, { inventory: noFiles, fileVariables }).map(item => [item.code, item.severity, inputOfFinding(item)]), [[INPUT_UNDECLARED, 'error', 'nowhere']]);
	assert.deepEqual(inputFindings(architecture, { inventory: noFiles, fileVariables, declarationsUnknown: true }), []);
});

test('an input counts as set wherever a plan would find its value', () => {
	const variable: VariableDefinition = { id: 'v', name: 'secret', type: 'string', description: '', sensitive: true };
	const file = (name: string, autoLoaded: boolean) => ({ files: [{ file: name, names: ['secret'], autoLoaded, revision: 'r' }] });
	assert.equal(inputHasValue(variable, noFiles), false);
	assert.equal(inputHasValue(variable, { ...noFiles, stored: ['secret'] }), true);
	assert.equal(inputHasValue(variable, { ...noFiles, projectBindings: ['secret'] }), true);
	assert.equal(inputHasValue(variable, file('terraform.tfvars', true)), true);
	assert.equal(inputHasValue(variable, file('prod.tfvars', false)), false);
	assert.equal(inputHasValue(variable, file('prod.tfvars', false), [], 'prod.tfvars'), true);
	assert.equal(inputHasValue(variable, noFiles, [{ name: 'secret', file: 'variables.tf', sensitive: true, default: { kind: 'redacted' } }]), true);
	assert.equal(inputHasValue(variable, { ...noFiles, review: { rows: [{ name: 'secret', sources: ['Linked cloud account (azure.hub)'] }] } }), true);
	assert.equal(inputHasValue(variable, { ...noFiles, review: { rows: [{ name: 'secret', sources: [] }] } }), false);
});

test('nothing is said to miss a value before the engine has answered', async () => {
	const { architecture, fileVariables } = await windowsMachines('var.p', [{ name: 'p' }]);
	assert.deepEqual(inputFindings(architecture, { fileVariables }), []);
});
