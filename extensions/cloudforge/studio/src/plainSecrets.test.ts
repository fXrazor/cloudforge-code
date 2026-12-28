/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureDiagnostics } from './diagnostics.ts';
import { sampleArchitecture } from './fixture.ts';
import { inputFindings } from './inputFindings.ts';
import type { Architecture } from './model.ts';
import { changedFilePayloads, newArchitectureFiles, projectGraphSnapshotToArchitecture, projectHostDiagnostics, withoutRemovals } from './serviceAdapter.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { terraformCode } from './terraformProjection.ts';
import { rebaseSnapshot } from './historyRebase.ts';
import { exportableArchitecture, withoutPlainSecrets } from './variables.ts';
import type { HostEngineValidateReport, HostGraphSnapshot } from './webviewBridge.ts';

const KEY = JSON.stringify(['setting', 'admin_password']);
function withPassword(text: string | undefined, plain = false): Architecture {
	const architecture = sampleArchitecture();
	const vm = architecture.resources.find(resource => resource.id === 'vm')!;
	if (text !== undefined) { vm.settings = { ...vm.settings, admin_password: text }; }
	if (plain) { vm.plainSecrets = [KEY]; }
	return architecture;
}
const undeclared = (architecture: Architecture) => inputFindings(architecture, {}).filter(item => item.message.includes('admin_password'));

test('an empty password is not written and asks for no variable', () => {
	const architecture = withPassword('');
	assert.equal(terraformCode(architecture), terraformCode(withPassword(undefined)));
	assert.deepEqual(undeclared(architecture), []);
	const vm = architecture.resources.find(resource => resource.id === 'vm')!;
	vm.blocks = [...vm.blocks, { id: 'b1', type: 'additional_unattend_content', values: { admin_password: '' }, blocks: [] }];
	assert.doesNotMatch(terraformCode(architecture), /admin_password/);
});

test('typed text is only written when the person chose that, and then as text', () => {
	const windows = withPassword('typed', true);
	const machine = windows.resources.find(resource => resource.id === 'vm')!;
	machine.catalogue = { type: 'azurerm_windows_virtual_machine', label: 'Windows', icon: '', fields: [] } as unknown as typeof machine.catalogue;
	assert.match(terraformCode(windows), /admin_password\s+= "typed"/, 'also where the catalogue marks the field sensitive');
	assert.match(terraformCode(withPassword('typed ${one}')), /admin_password\s+= var\.[\w-]+_admin_password/);
	const accepted = withPassword('typed ${one} "two"', true);
	assert.match(terraformCode(accepted), /admin_password\s+= "typed \$\$\{one\} \\"two\\""/);
	assert.deepEqual(undeclared(accepted), []);
	assert.equal(architectureDiagnostics(withPassword('typed')).some(item => item.code === 'CF-SEC-002'), true);
	assert.equal(architectureDiagnostics(accepted).some(item => item.code === 'CF-SEC-002'), false, 'an accepted risk is not an issue');
});

test('only a file with an accepted secret asks the service to allow one', () => {
	const payload = (architecture: Architecture) => changedFilePayloads(architecture, null, withPassword(undefined))[0];
	assert.equal(payload(withPassword('typed', true)).allowSecrets, true);
	assert.equal(payload(withPassword('var.typed', true)).allowSecrets, undefined);
	assert.equal(payload(withPassword('typed')).allowSecrets, undefined);
});

test('a secret in the file does not travel with an export or a backup', () => {
	const accepted = withPassword('typed-by-hand', true);
	for (const copy of [exportableArchitecture(accepted), withoutPlainSecrets(accepted)]) {
		assert.doesNotMatch(JSON.stringify(copy), /typed-by-hand/);
		assert.equal(copy.resources.some(resource => resource.plainSecrets), false);
	}
	assert.doesNotMatch(newArchitectureFiles(withoutPlainSecrets(accepted))[0].contents, /admin_password/);
	assert.equal(withoutPlainSecrets(sampleArchitecture()).resources.length, sampleArchitecture().resources.length);
});

test('an engine report counts only for the files it checked, and repeats no input that Studio names', () => {
	const architecture = withPassword('var.missing_one');
	const snapshot = (sourceRevision: string): HostGraphSnapshot => ({ workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision, status: 'complete', nodes: [], edges: [], diagnostics: [] });
	const report = { sourceRevision: 'r1', engine: 'terraform', engineVersion: '1.9.0', engineInferred: false, valid: false, errorCount: 3, warningCount: 0, durationMs: 1, truncated: false, diagnostics: [
		{ severity: 'error', summary: 'Reference to undeclared input variable', detail: 'An input variable with the name "missing_one" has not been declared.' },
		{ severity: 'error', summary: 'Reference to undeclared input variable', detail: 'An input variable with the name "only_the_engine_sees" has not been declared.' },
		{ severity: 'error', summary: 'Unsupported argument', detail: 'An argument named "x" is not expected here.' },
	] } as unknown as HostEngineValidateReport;
	assert.deepEqual(projectHostDiagnostics(architecture, snapshot('r1'), null, report).map(item => item.message.split(' — ')[0]), ['Reference to undeclared input variable', 'Unsupported argument']);
	assert.deepEqual(projectHostDiagnostics(architecture, snapshot('r2'), null, report), []);
});

test('once the file holds the secret, the form says so and forgets the text, also after the next refresh', () => {
	const node = { id: 'node-1', kind: 'resource', name: 'one', label: 'one', resourceType: 'azurerm_windows_virtual_machine', provider: 'azurerm', sourceFile: 'main.tf', sourceLine: 1, hasSource: true };
	const snapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'r1', status: 'complete', nodes: [node], edges: [], diagnostics: [] } as unknown as HostGraphSnapshot;
	const values = parseResourceValues({ sourceRevision: 'r1', truncated: false, resources: [{ address: 'azurerm_windows_virtual_machine.one', file: 'main.tf', attributes: { admin_password: { kind: 'redacted' } }, blocks: [] }], variables: [] })!;
	const typed = projectGraphSnapshotToArchitecture(snapshot).architecture;
	typed.resources[0] = { ...typed.resources[0], settings: { ...typed.resources[0].settings, admin_password: 'typed-by-hand' }, plainSecrets: [KEY] };
	const read = hydrateResourceValues(typed, snapshot, values.resources);
	const refreshed = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: read }).architecture;
	for (const [resource] of [read.resources, refreshed.resources]) {
		assert.equal(resource.settings.admin_password, '');
		assert.deepEqual(resource.setInFile, [KEY]);
	}
	assert.equal(architectureDiagnostics(refreshed).some(item => item.message.includes('admin_password')), false);
});

test('a live save that leaves a deletion for review does not send the deleted block as the old text', () => {
	const block = (name: string) => `resource "azurerm_subnet" "${name}" {\n  name = "a } b"\n  nested {\n    x = 1\n  }\n}`;
	const payload = { fileName: 'main.tf', contents: block('kept'), baseContents: [block('gone'), block('kept'), 'variable "gone" {\n  default = {}\n}'].join('\n\n'), removeAddresses: ['azurerm_subnet.gone', 'variable.gone'], renames: [] };
	const sent = withoutRemovals(payload);
	assert.deepEqual(sent.removeAddresses, []);
	assert.equal(sent.baseContents!.trim(), block('kept'));
	const nothing = { ...payload, removeAddresses: [] };
	assert.equal(withoutRemovals(nothing), nothing);
});

test('a refresh after a save keeps the name that is being typed and a deletion that waits for review', () => {
	const node = (id: string, name: string, sourceLine: number) => ({ id, kind: 'resource', name, label: name, resourceType: 'azurerm_network_interface', provider: 'azurerm', sourceFile: 'main.tf', sourceLine, hasSource: true });
	const graph = (line: number) => ({ workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'r' + line, status: 'complete', nodes: [node('node-1', 'one', 1), node('node-2', 'two', line)], edges: [], diagnostics: [] }) as unknown as HostGraphSnapshot;
	const values = (name: unknown) => parseResourceValues({ sourceRevision: 'r', truncated: false, resources: [{ address: 'azurerm_network_interface.one', file: 'main.tf', attributes: name ? { name } : {}, blocks: [] }, { address: 'azurerm_network_interface.two', file: 'main.tf', attributes: { name: { kind: 'literal', value: 'nic-two' } }, blocks: [] }], variables: [] })!.resources;
	const first = values({ kind: 'literal', value: 'nic-one' });
	const base = hydrateResourceValues(projectGraphSnapshotToArchitecture(graph(9)).architecture, graph(9), first);
	const mine = { ...base, resources: base.resources.filter(resource => resource.id === 'node-1').map(resource => ({ ...resource, name: 'nic-one-longer' })) };
	const incoming = projectGraphSnapshotToArchitecture(graph(11), { previousArchitecture: base }).architecture;
	assert.deepEqual(incoming.resources.map(resource => resource.name), ['nic-one', 'nic-two']);
	assert.deepEqual(rebaseSnapshot(mine, base, incoming, { preserveConflicts: true }).resources.map(resource => resource.name), ['nic-one-longer']);
	const without = hydrateResourceValues(incoming, graph(11), values(undefined), [], { resources: first, variables: [] });
	assert.equal(without.resources[0].name, 'one', 'a name that left the file leaves the Terraform name');
	const edited = { ...incoming, resources: incoming.resources.map(resource => resource.id === 'node-2' ? { ...resource, settings: { ...resource.settings, edge_zone: 'x' } } : resource) };
	assert.equal(rebaseSnapshot(mine, base, edited, { preserveConflicts: true }).resources.length, 2, 'a block that somebody changed in the file comes back for a new decision');
});
