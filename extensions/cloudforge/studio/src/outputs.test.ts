/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Architecture, type OutputDefinition } from './model.ts';
import { attributeExpression, exportedAttributes, followResourceChanges, outputBlock, outputFindings, outputNameFor, outputsFor, reconcileFileOutputs } from './outputs.ts';
import { terraformCode } from './terraformProjection.ts';
import { buildDraftSavePayload, changedFilePayloads } from './serviceAdapter.ts';
import { hydrateResourceValues, metaFromFile, parseResourceValues } from './resourceValues.ts';
import { missingProjectFiles, parseScaffoldInventory } from './projectFiles.ts';
import { rebaseSnapshot } from './historyRebase.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { providerConfigIssue } from './metaArguments.ts';
import { applyTerraformDraft } from './terraformProjection.ts';

const network = (architecture: Architecture) => architecture.resources.find(resource => resource.id === 'network')!;
const withOutputs = (architecture: Architecture, outputs: OutputDefinition[]): Architecture => ({ ...architecture, outputs });

test('file outputs become canvas outputs; deleted ones leave, canvas-only ones stay, sensitive literals are left alone', () => {
	const files = [
		{ name: 'vnet_id', file: 'outputs.tf', value: 'azurerm_virtual_network.hub.id', description: 'Hub', sensitive: false },
		{ name: 'secret', file: 'outputs.tf', sensitive: true },
	];
	const first = reconcileFileOutputs(undefined, files, undefined)!;
	assert.deepEqual(first, [{ id: 'output.vnet_id', name: 'vnet_id', value: 'azurerm_virtual_network.hub.id', file: 'outputs.tf', description: 'Hub' }]);
	assert.equal(reconcileFileOutputs(first, files, files), undefined);
	const canvasOnly: OutputDefinition = { id: 'output.new', name: 'new', value: 'azurerm_virtual_network.hub.name' };
	const kept = reconcileFileOutputs([...first, canvasOnly], [], files)!;
	assert.deepEqual(kept.map(output => output.name), ['new']);
	// A canvas output named like an unmanaged file output gives way to the file.
	assert.deepEqual(reconcileFileOutputs([{ id: 'x', name: 'secret', value: '1' }], files, undefined)!.map(output => output.name), ['vnet_id']);
	const parsed = parseResourceValues({ sourceRevision: 'r', resources: [], outputs: [...files, { name: '1bad', file: 'x.tf' }] });
	assert.equal(parsed?.outputs?.length, 2);
	assert.equal(parseResourceValues({ sourceRevision: 'r', resources: [] })?.outputs, undefined);
});

test('a new output is written to outputs.tf and reaches Save; a renamed one keeps its place', () => {
	const baseline = sampleArchitecture();
	const vnet = network(baseline);
	const attribute = 'id';
	const output: OutputDefinition = { id: 'output.x', name: outputNameFor(baseline, vnet, attribute), value: attributeExpression(vnet, attribute), description: 'Hub network id.' };
	assert.equal(output.value, resourceIdentity(vnet) + '.id');
	assert.equal(outputBlock(output), 'output "' + output.name + '" {\n  description = "Hub network id."\n  value       = ' + output.value + '\n}');
	const next = withOutputs(baseline, [output]);
	assert.equal(terraformCode(next, undefined, 'outputs.tf'), outputBlock(output) + '\n');
	const payloads = changedFilePayloads(next, null, baseline);
	const file = payloads.find(payload => payload.fileName === 'outputs.tf')!;
	assert.equal(file.baseContents, '');
	assert.match(file.contents, /^output "/);
	const renamed = withOutputs(baseline, [{ ...output, name: 'hub_id' }]);
	const rename = changedFilePayloads(renamed, null, next).find(payload => payload.fileName === 'outputs.tf')!;
	assert.deepEqual(rename.renames, [{ from: 'output.' + output.name, to: 'output.hub_id' }]);
	assert.deepEqual(buildDraftSavePayload(renamed, 'outputs.tf', undefined, null, next).renames, [{ from: 'output.' + output.name, to: 'output.hub_id' }]);
	// Outputs written beside resources in main.tf stay there, after the resources.
	const inMain = withOutputs(baseline, [{ ...output, file: 'main.tf' }]);
	assert.match(terraformCode(inMain, undefined, 'main.tf'), /resource "azurerm_virtual_network"[\s\S]*\n\noutput "/);
	// With canvas outputs, Save does not also offer a generated outputs.tf.
	const inventory = parseScaffoldInventory({ files: ['main.tf'], blocks: [], requiredProviders: [], hasBackend: false, unparsed: [], providerConfigs: ['azurerm', 'azurerm.west', 'bad name'] })!;
	assert.deepEqual(inventory.providerConfigs, ['azurerm', 'azurerm.west']);
	assert.ok(missingProjectFiles(baseline, inventory).some(file => file.fileName === 'outputs.tf'));
	assert.ok(!missingProjectFiles(next, inventory).some(file => file.fileName === 'outputs.tf'));
});

test('outputs follow a renamed resource and leave with a deleted one', () => {
	const architecture = sampleArchitecture();
	const vnet = network(architecture);
	const address = resourceIdentity(vnet);
	let history = createHistory(withOutputs(architecture, [
		{ id: 'a', name: 'vnet_id', value: address + '.id' },
		{ id: 'b', name: 'summary', value: '{ id = ' + address + '.id, other = ' + address + 'x.id }' },
	]));
	history = historyReducer(history, { type: 'update', id: vnet.id, patch: { terraformName: 'hub' } });
	const type = address.split('.')[0];
	assert.deepEqual(history.present.outputs!.map(output => output.value), [type + '.hub.id', '{ id = ' + type + '.hub.id, other = ' + address + 'x.id }']);
	assert.equal(outputsFor(history.present, history.present.resources.find(resource => resource.id === vnet.id)!).length, 2);
	history = historyReducer(history, { type: 'delete', id: vnet.id });
	assert.deepEqual(history.present.outputs!.map(output => output.name), ['summary']);
	assert.equal(followResourceChanges(history.present, history.present), history.present);
});

test('a Terraform rename follows into the fields that name that resource, and a longer name stays', () => {
	const architecture = sampleArchitecture();
	const vnet = network(architecture);
	const address = resourceIdentity(vnet);
	const prepared: Architecture = {
		...architecture,
		resources: architecture.resources.map(resource => resource.id === 'subnet' ? {
			...resource,
			settings: { ...resource.settings, virtual_network_name: address + '.name', note: 'keep-me' },
			blocks: [{ id: 'b', type: 'delegation', values: { service: address + '.id' }, blocks: [] }],
			meta: { count: address + '.id != null ? 1 : 0', provider: 'azurerm.west' },
			terraformExtras: { attrs: { virtual_network_name: { $expr: 'trimspace(' + address + '.name)' }, other: { $expr: address + 'x.id' } }, blocks: [{ type: 'x', labels: [], body: { attrs: { id: { $expr: address + '.id' } }, blocks: [] } }] },
		} : resource),
	};
	const history = historyReducer(createHistory(prepared), { type: 'update', id: vnet.id, patch: { terraformName: 'hub' } });
	const next = history.present.resources.find(resource => resource.id === 'subnet')!;
	const hub = address.split('.')[0] + '.hub';
	assert.equal(next.settings.virtual_network_name, hub + '.name');
	assert.equal(next.settings.note, 'keep-me');
	assert.equal(next.blocks[0].values.service, hub + '.id');
	assert.equal(next.meta?.count, hub + '.id != null ? 1 : 0');
	assert.equal(next.meta?.provider, 'azurerm.west');
	assert.deepEqual(next.terraformExtras!.attrs.virtual_network_name, { $expr: 'trimspace(' + hub + '.name)' });
	assert.deepEqual(next.terraformExtras!.attrs.other, { $expr: address + 'x.id' });
	assert.deepEqual(next.terraformExtras!.blocks[0].body.attrs.id, { $expr: hub + '.id' });
});

test('two Terraform renames in one edit do not chain into each other', () => {
	const before = sampleArchitecture();
	const named: Architecture = {
		...before,
		resources: before.resources.map(resource => {
			if (resource.id === 'network') { return { ...resource, terraformName: 'main' }; }
			if (resource.id === 'subnet') { return { ...resource, terraformName: 'core', settings: { ...resource.settings, virtual_network_name: 'azurerm_virtual_network.main.name', other: 'azurerm_subnet.core.id' } }; }
			return resource;
		}),
	};
	const after = followResourceChanges(named, {
		...named,
		resources: named.resources.map(resource => resource.id === 'network' ? { ...resource, terraformName: 'core' } : resource.id === 'subnet' ? { ...resource, terraformName: 'platform' } : resource),
	});
	const next = after.resources.find(resource => resource.id === 'subnet')!;
	assert.equal(next.settings.virtual_network_name, 'azurerm_virtual_network.core.name');
	assert.equal(next.settings.other, 'azurerm_subnet.platform.id');
});

test('output checks: duplicates, sensitive attributes, repeated resources and missing addresses', () => {
	const architecture = sampleArchitecture();
	const vnet = network(architecture);
	const address = resourceIdentity(vnet);
	const findings = outputFindings(withOutputs(architecture, [
		{ id: 'a', name: 'dup', value: address + '.id' },
		{ id: 'b', name: 'dup', value: address + '.name' },
		{ id: 'c', name: 'key', value: address + '.primary_access_key' },
		{ id: 'd', name: 'gone', value: 'azurerm_subnet.nowhere.id' },
		{ id: 'e', name: 'bad', value: 'azurerm_subnet.a.id +' },
	]));
	assert.equal(findings.filter(finding => /same name/.test(finding.message)).length, 2);
	assert.ok(findings.some(finding => finding.outputId === 'c' && /sensitive = true/.test(finding.message)));
	assert.ok(findings.some(finding => finding.outputId === 'd' && finding.severity === 'warning' && /not on the canvas/.test(finding.message)));
	assert.ok(findings.some(finding => finding.outputId === 'e' && finding.severity === 'error'));
	const counted = { ...architecture, resources: architecture.resources.map(resource => resource.id === vnet.id ? { ...resource, meta: { count: '2' } } : resource) };
	assert.ok(outputFindings(withOutputs(counted, [{ id: 'a', name: 'x', value: address + '.id' }])).some(finding => /count/.test(finding.message)));
	assert.deepEqual(outputFindings(withOutputs(counted, [{ id: 'a', name: 'x', value: address + '[*].id' }])), []);
	assert.equal(attributeExpression(counted.resources.find(resource => resource.id === vnet.id)!, 'id'), address + '[*].id');
	const exported = exportedAttributes(vnet);
	assert.equal(exported[0].name, 'id');
	assert.ok(exported.some(item => item.name === 'address_space' && !item.computed));
});

test('a refresh after saving a canvas output does not double it up', () => {
	const architecture = sampleArchitecture();
	const canvas: OutputDefinition = { id: 'output.n#2', name: 'n', value: 'azurerm_virtual_network.x.id' };
	const base = withOutputs(architecture, []);
	const present = withOutputs(architecture, [canvas]);
	const incoming = withOutputs(architecture, [{ id: 'output.n', name: 'n', value: canvas.value, file: 'outputs.tf' }]);
	assert.deepEqual(rebaseSnapshot(present, base, incoming).outputs!.map(output => output.id), ['output.n']);
	// An unsaved canvas output with another name survives the same refresh.
	const other = withOutputs(architecture, [canvas, { id: 'output.m', name: 'm', value: '1' }]);
	assert.deepEqual(rebaseSnapshot(other, base, incoming).outputs!.map(output => output.id).sort(), ['output.m', 'output.n']);
});

test('provider aliases: read from the file, written to the code, taken from the code editor, and checked', () => {
	const architecture = sampleArchitecture();
	const vnet = network(architecture);
	assert.deepEqual(metaFromFile({ attributes: { provider: { kind: 'expression', text: 'azurerm.west' } }, blocks: [] }, new Map()), { provider: 'azurerm.west' });
	const aliased = { ...architecture, resources: architecture.resources.map(resource => resource.id === vnet.id ? { ...resource, meta: { provider: 'azurerm.west' } } : resource) };
	const code = terraformCode(aliased, vnet.id);
	assert.match(code, /\n {2}provider = azurerm\.west\n/);
	const [applied] = applyTerraformDraft(architecture, code, vnet.id, { allowAdditional: true });
	assert.equal(applied.meta?.provider, 'azurerm.west');
	const target = aliased.resources.find(resource => resource.id === vnet.id)!;
	assert.match(providerConfigIssue(target, ['azurerm'])!, /no provider block/);
	assert.equal(providerConfigIssue(target, ['azurerm', 'azurerm.west']), undefined);
	// Hydrating a file that sets provider reaches the canvas.
	const name = vnet.terraformName ?? vnet.name;
	const snapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'r', status: 'complete' as const, edges: [], diagnostics: [], nodes: [{ id: vnet.id, kind: 'resource', resourceType: 'azurerm_virtual_network', name, label: name, hasSource: true, sourceFile: 'main.tf' }] };
	const hydrated = hydrateResourceValues(architecture, snapshot, [{ address: 'azurerm_virtual_network.' + name, file: 'main.tf', attributes: { provider: { kind: 'expression', text: 'azurerm.west' } }, blocks: [] }], [], undefined, [{ name: 'vnet_id', file: 'outputs.tf', value: 'azurerm_virtual_network.' + name + '.id', sensitive: false }]);
	assert.equal(network(hydrated).meta?.provider, 'azurerm.west');
	assert.equal(hydrated.outputs?.[0].name, 'vnet_id');
});
