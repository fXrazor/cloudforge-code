/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHcl } from './cloudlab-core/hcl.ts';
import { sampleArchitecture } from './fixture.ts';
import { missingProjectFiles, newResourceFile, parseScaffoldInventory, variableBlock, variableTerraformEdits } from './projectFiles.ts';
import type { Architecture } from './model.ts';
import { changedFilePayloads } from './serviceAdapter.ts';

const blank = { files: ['main.tf'], blocks: [], requiredProviders: [], hasBackend: false, unparsed: [] };

test('live variable saves use the declaring file and preserve source-only and preview values', () => {
	const variable = { id: 'prefix', name: 'prefix', type: 'string' as const, description: '', sensitive: false, defaultValue: 'app' };
	const protectedVar = { ...variable, id: 'computed', name: 'computed' };
	const before = { ...sampleArchitecture(), variables: [variable, protectedVar] };
	const after = { ...before, variables: [{ ...variable, defaultValue: '${literal}' }, { ...protectedVar, defaultValue: 'edit' }, { ...variable, id: 'fresh', name: 'fresh', value: 'preview only' }] };
	const source = [{ name: 'prefix', file: 'main.tf', sensitive: false }, { name: 'computed', file: 'main.tf', sensitive: false, default: { kind: 'expression' as const, text: 'local.value' } }];
	const edits = variableTerraformEdits(before, after, source);
	assert.deepEqual([...edits.keys()], ['main.tf', 'variables.tf']);
	assert.match(edits.get('main.tf')!.base.join(''), /default = "app"/);
	assert.match(edits.get('main.tf')!.contents.join(''), /default = "\$\$\{literal\}"/);
	assert.doesNotMatch(edits.get('main.tf')!.contents.join(''), /computed/);
	assert.doesNotMatch(edits.get('variables.tf')!.contents.join(''), /preview only/);
});

test('deleting a sensitive variable removes its block, and editing one still writes nothing', () => {
	const secret = { id: 'token', name: 'token', type: 'string' as const, description: '', sensitive: true };
	const before = { ...sampleArchitecture(), variables: [secret] };
	const source = [{ name: 'token', file: 'variables.tf', sensitive: true }];
	assert.deepStrictEqual([
		variableTerraformEdits(before, { ...before, variables: [] }, source).get('variables.tf')?.removeAddresses,
		variableTerraformEdits(before, { ...before, variables: [{ ...secret, description: 'changed' }] }, source).size,
	], [['variable.token'], 0]);
});

test('Save removes a deleted variable from its file', () => {
	const variable = { id: 'spare', name: 'spare', type: 'string' as const, description: '', sensitive: false };
	const before = { ...sampleArchitecture(), variables: [variable] };
	const payloads = changedFilePayloads({ ...before, variables: [] }, undefined, before, [{ name: 'spare', file: 'variables.tf', sensitive: false }]);
	assert.deepStrictEqual(payloads.map(payload => [payload.fileName, payload.removeAddresses]), [['variables.tf', ['variable.spare']]]);
});

test('a project with only resources is offered versions, providers, variables and outputs', () => {
	const architecture: Architecture = { ...sampleArchitecture(), variables: [{ id: 'v1', name: 'space', type: 'list(string)', description: 'Ranges', sensitive: false, defaultValue: ['10.0.0.0/16'] }] };
	const files = missingProjectFiles(architecture, blank);
	assert.deepEqual(files.map(file => file.fileName), ['versions.tf', 'providers.tf', 'variables.tf', 'outputs.tf']);
	const byName = Object.fromEntries(files.map(file => [file.fileName, file]));
	assert.match(byName['versions.tf'].contents, /required_providers[\s\S]*azurerm[\s\S]*hashicorp\/azurerm/);
	assert.match(byName['providers.tf'].contents, /provider "azurerm" \{[\s\S]*features \{\}/);
	assert.deepEqual(byName['variables.tf'].blocks, ['variable.azure_subscription_id', 'variable.space']);
	assert.match(byName['variables.tf'].contents, /variable "space" \{[\s\S]*type\s+= list\(string\)[\s\S]*"10\.0\.0\.0\/16"/);
	assert.ok(byName['outputs.tf'].blocks.length > 0 && byName['outputs.tf'].blocks.every(key => key.startsWith('output.')));
	for (const file of files) {
		assert.doesNotThrow(() => parseHcl(file.contents), file.fileName + ' is valid HCL');
		assert.equal(file.exists, false);
	}
});

test('only the blocks the files lack are offered, and nothing while a file does not parse', () => {
	const architecture = sampleArchitecture();
	const declared = { ...blank, files: ['main.tf', 'variables.tf'], blocks: ['terraform', 'provider.azurerm', 'variable.azure_subscription_id', 'output.x'] };
	assert.deepEqual(missingProjectFiles(architecture, declared), []);
	assert.deepEqual(missingProjectFiles(architecture, { ...blank, unparsed: ['main.tf'] }), []);
	assert.deepEqual(missingProjectFiles(architecture, undefined), []);
	assert.deepEqual(missingProjectFiles({ ...architecture, resources: [], variables: [] }, blank), [], 'an empty canvas adds nothing');
	const providersOnly = missingProjectFiles(architecture, { ...blank, files: ['main.tf', 'versions.tf'], blocks: ['terraform', 'output.x'] });
	assert.deepEqual(providersOnly.map(file => [file.fileName, file.exists]), [['providers.tf', false], ['variables.tf', false]]);
	const into = missingProjectFiles(architecture, { ...blank, files: ['main.tf', 'variables.tf'], blocks: ['terraform', 'provider.azurerm', 'output.x', 'variable.other'] });
	assert.deepEqual(into, []);
});

test('scaffold inventory is validated', () => {
	assert.equal(parseScaffoldInventory({ files: [], blocks: [], requiredProviders: [] }), undefined);
	assert.deepEqual(parseScaffoldInventory({ ...blank, files: ['main.tf', 3] }), blank);
});

test('variable blocks render types, defaults and sensitivity', () => {
	assert.equal(variableBlock({ id: 'a', name: 'key', type: 'string', description: '', sensitive: true }), 'variable "key" {\n  type        = string\n  sensitive   = true\n}');
	const text = variableBlock({ id: 'b', name: 'tags', type: 'map(string)', description: 'Tags', sensitive: false, defaultValue: { env: 'prod' } });
	assert.doesNotThrow(() => parseHcl(text));
	assert.match(text, /"env": "prod"/);
});

test('new resources follow the architecture file layout', () => {
	const base = sampleArchitecture();
	const vnet = { kind: 'network', provider: 'azure' } as const;
	const vm = { kind: 'compute', provider: 'azure' } as const;
	const only = (files: string[]): Architecture => ({ ...base, resources: base.resources.slice(0, files.length).map((resource, index) => ({ ...resource, sourceFile: files[index] })) });
	assert.equal(newResourceFile({ ...base, resources: [] }, vnet as never), 'main.tf');
	assert.equal(newResourceFile(only(['main.tf']), vnet as never), 'main.tf');
	assert.equal(newResourceFile(only(['main.tf', 'network.tf']), vnet as never), 'network.tf');
	assert.equal(newResourceFile(only(['main.tf', 'network.tf']), vm as never), 'main.tf');
	assert.equal(newResourceFile(only(['infra.tf']), vm as never), 'infra.tf');
	assert.equal(newResourceFile(only(['a.tf', 'b.tf']), vm as never), 'main.tf');
});

test('a large mixed-domain file is advised past 40 blocks and split by purpose; scope, modules, singletons and single-domain files stay quiet', async () => {
	const { organiseBlocks, proposeSplit, shouldShowSplitAdvice, splitAdvice, organiseTargets, SPLIT_ADVICE_THRESHOLD, SPLIT_READVICE_GROWTH } = await import('./projectFiles.ts');
	assert.equal(SPLIT_ADVICE_THRESHOLD, 40);
	const node = (id: string, resourceType: string | null, name: string, kind = 'resource', sourceFile = 'main.tf') => ({ id, kind, resourceType, name, label: name, hasSource: true, sourceFile });
	const nodes = [
		node('rg', 'azurerm_resource_group', 'rg'),
		...Array.from({ length: 20 }, (_, i) => node('net' + i, 'azurerm_subnet', 'snet' + i)),
		node('vnet', 'azurerm_virtual_network', 'hub'),
		...Array.from({ length: 16 }, (_, i) => node('vm' + i, 'azurerm_linux_virtual_machine', 'vm' + i)),
		node('kv', 'azurerm_key_vault', 'kv'),
		node('mod', null, 'shared', 'module'),
		node('law', 'azurerm_log_analytics_workspace', 'logs'),
		node('cfg', 'azurerm_client_config', 'current', 'data'),
	];
	const blocks = organiseBlocks(sampleArchitecture(), nodes);
	assert.equal(blocks.length, 42);
	assert.ok(blocks.some(block => block.address === 'module.shared') && blocks.some(block => block.address === 'data.azurerm_client_config.current'));
	const advice = splitAdvice(blocks);
	assert.equal(advice?.fileName, 'main.tf');
	assert.equal(advice?.count, 42);
	const plan = proposeSplit(blocks, 'main.tf');
	assert.equal(plan.get('azurerm_subnet.snet0'), 'network.tf');
	assert.equal(plan.get('azurerm_virtual_network.hub'), 'network.tf');
	assert.equal(plan.get('azurerm_linux_virtual_machine.vm0'), 'compute.tf');
	assert.equal(plan.get('azurerm_resource_group.rg'), 'main.tf', 'scope stays in main.tf');
	assert.equal(plan.get('module.shared'), 'main.tf', 'module calls stay in main.tf');
	assert.equal(plan.get('azurerm_key_vault.kv'), 'main.tf', 'a single security block does not get its own file');
	assert.equal(plan.get('azurerm_log_analytics_workspace.logs'), 'main.tf');
	// An existing purpose file takes even a single block, under its own name.
	const withFile = [...blocks, ...organiseBlocks(sampleArchitecture(), [node('x', 'azurerm_monitor_action_group', 'ag', 'resource', 'logging.tf')])];
	assert.equal(proposeSplit(withFile, 'main.tf').get('azurerm_log_analytics_workspace.logs'), 'logging.tf');
	assert.equal(splitAdvice(blocks.slice(0, 25)), undefined, '25 blocks does not trigger advice');
	assert.equal(splitAdvice(blocks.slice(0, SPLIT_ADVICE_THRESHOLD)), undefined, 'at the 40-block threshold there is no advice');
	// A dedicated single-domain root module (e.g. 42 networking blocks + 1 RG) does not nag to empty main.tf unless network.tf already exists.
	const networkOnly = organiseBlocks(sampleArchitecture(), [
		node('rg', 'azurerm_resource_group', 'rg'),
		...Array.from({ length: 42 }, (_, i) => node('net' + i, 'azurerm_subnet', 'snet' + i)),
	]);
	assert.equal(splitAdvice(networkOnly), undefined, 'single-purpose root module stays in main.tf without nagging');
	const networkWithExistingFile = [...networkOnly, ...organiseBlocks(sampleArchitecture(), [node('hub', 'azurerm_virtual_network', 'hub', 'resource', 'network.tf')])];
	assert.equal(splitAdvice(networkWithExistingFile)?.fileName, 'main.tf', 'advises when that purpose file already exists');
	const modulesPlusNetwork = [...networkOnly, ...organiseBlocks(sampleArchitecture(), [node('m1', null, 'app', 'module'), node('m2', null, 'db', 'module')])];
	assert.equal(splitAdvice(modulesPlusNetwork)?.fileName, 'main.tf', 'advises extracting network.tf when main.tf also orchestrates modules');
	// Dismissal keyed by fileName stays hidden across restarts until SPLIT_READVICE_GROWTH more blocks are added.
	assert.equal(shouldShowSplitAdvice(advice, undefined), true);
	assert.equal(shouldShowSplitAdvice(advice, { 'main.tf': 42 }), false);
	assert.equal(shouldShowSplitAdvice({ fileName: 'main.tf', count: 42 + SPLIT_READVICE_GROWTH - 1 }, { 'main.tf': 42 }), false);
	assert.equal(shouldShowSplitAdvice({ fileName: 'main.tf', count: 42 + SPLIT_READVICE_GROWTH }, { 'main.tf': 42 }), true);
	assert.deepEqual(organiseTargets(blocks).slice(0, 3), ['main.tf', 'network.tf', 'compute.tf']);
});
