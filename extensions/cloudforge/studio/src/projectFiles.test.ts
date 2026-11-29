/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHcl } from './cloudlab-core/hcl.ts';
import { sampleArchitecture } from './fixture.ts';
import { missingProjectFiles, newResourceFile, parseScaffoldInventory, variableBlock } from './projectFiles.ts';
import type { Architecture } from './model.ts';

const blank = { files: ['main.tf'], blocks: [], requiredProviders: [], hasBackend: false, unparsed: [] };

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
