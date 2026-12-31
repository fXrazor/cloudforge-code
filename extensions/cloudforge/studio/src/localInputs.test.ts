import test from 'node:test';
import assert from 'node:assert/strict';
import { inputAccess, inputPatch, validInput } from './localInputs.ts';
import type { Resource } from './model.ts';
import type { HostModuleInspection } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';

const source = './modules/nic';
const resource: Resource = {
	id: 'r1', kind: 'module', provider: 'azure', name: 'network', region: '', settings: { Source: source },
	positions: { visual: { x: 1, y: 2 }, technical: { x: 1, y: 2 } }, blocks: [],
};
const field = { name: 'subnet', typeExpr: 'string', required: true, sensitive: false, hasDefault: false };
const binding = { address: 'azurerm_network_interface.nic', path: 'ip_configuration.subnet_id', input: 'subnet' };
const graph = { workspaceId: 'ws', architectureId: 'arch', architectureName: 'Lab', sourceRevision: 'child', status: 'complete' as const, nodes: [], edges: [], diagnostics: [] };
const inspection: HostModuleInspection = {
	source, modulePath: ['network'], variables: [field], passedInputs: [], outputs: [], childModules: [], graph,
	sourceKind: 'local', status: 'local', moduleRevision: 'child', callerRevision: 'parent', directBindings: [binding],
};
const caller: FileResourceValues = { address: 'module.network', file: 'network.tf', attributes: { source: { kind: 'literal', value: source } }, blocks: [] };
const access = (patch: Partial<HostModuleInspection> = {}, file = caller) =>
	inputAccess(resource, { ...inspection, ...patch }, 'parent', file, field);

test('direct use of an exposed input edits only the caller, even when names differ', () => {
	assert.equal(access(), undefined);
	const snapshot = JSON.stringify({ resource, inspection, caller });
	const patch = inputPatch(resource, field.name, 'outside');
	assert.deepEqual(patch.localModuleEdits?.values, { subnet: 'outside' });
	assert.equal(JSON.stringify({ resource, inspection, caller }), snapshot);
	assert.equal(inputPatch({ ...resource, ...patch }, field.name, undefined).localModuleEdits, undefined);
});

test('older services, unavailable sources and stale or unrelated calls are read-only', () => {
	for (const patch of [{ directBindings: undefined }, { variables: [] }, { source: '../other' }, { modulePath: ['other'] },
		{ graph: null }, { callerRevision: 'old' }, { moduleRevision: 'old' }, { directBindings: [] }, { directBindings: [{ ...binding, path: 'admin_password' }] },
		{ directBindings: [binding, { ...binding, address: 'azurerm_network_interface.second' }] }]) {
		assert.ok(access(patch));
	}
	assert.ok(access({}, { ...caller, address: 'module.other' }));
});

test('caller expressions, protected fields and undeclared arguments are never treated as plain text', () => {
	for (const name of ['source', 'count', 'password', 'name.x', '__proto__', 'for_each']) { assert.equal(validInput(name), false); }
	for (const value of [{ kind: 'expression' as const, text: 'var.subnet' }, { kind: 'redacted' as const }, { kind: 'literal' as const, value: null }]) {
		assert.ok(access({}, { ...caller, attributes: { ...caller.attributes, subnet: value } }));
	}
	assert.ok(inputAccess(resource, inspection, 'parent', caller, { ...field, name: 'private' }));
	const sensitive = { ...field, sensitive: true };
	assert.ok(inputAccess(resource, { ...inspection, variables: [sensitive] }, 'parent', caller, sensitive));
});
