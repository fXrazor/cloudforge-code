/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { newArchitectureFiles } from '../src/history/newArchitecture.ts';

const one = (name: string, text: string) => newArchitectureFiles(new Map([[name, text]]));

test('where Terraform keeps its state never comes along, everything else does', () => {
	const result = one('providers.tf', 'terraform {\n  required_version = ">= 1.6"\n  backend "azurerm" {\n    container_name = "state"\n    key            = "prod.tfstate"\n  }\n  required_providers {\n    azurerm = { source = "hashicorp/azurerm" }\n  }\n}\n\nresource "azurerm_x" "backend" {}\n');
	assert.equal(result.files[0].contents, 'terraform {\n  required_version = ">= 1.6"\n  required_providers {\n    azurerm = { source = "hashicorp/azurerm" }\n  }\n}\n\nresource "azurerm_x" "backend" {}\n');
	assert.deepEqual(result.stateSettingsRemoved, ['providers.tf']);
});

test('HCP Terraform, one-line blocks, Windows line ends and several terraform blocks', () => {
	assert.equal(one('a.tf', 'terraform {\r\n  cloud {\r\n    organization = "x"\r\n  }\r\n}\r\n').files[0].contents, 'terraform {\r\n}\r\n');
	assert.equal(one('a.tf', 'terraform { backend "local" {} }\nterraform {\n  backend "s3" {}\n}\n').files[0].contents, 'terraform {  }\nterraform {\n}\n');
});

test('the JSON form too, and a file without such a setting keeps its exact text', () => {
	assert.deepEqual(JSON.parse(one('a.tf.json', '{"terraform":[{"backend":{"s3":{}},"required_version":">= 1"}],"output":{}}').files[0].contents), { terraform: [{ required_version: '>= 1' }], output: {} });
	const text = '{"resource": {}}';
	assert.equal(one('a.tf.json', text).files[0].contents, text);
	assert.deepEqual(one('main.tf', '# backend "s3" {}\n').stateSettingsRemoved, []);
});

test('local modules are named, registry modules are not', () => {
	assert.deepEqual(one('main.tf', 'module "a" {\n  source = "./modules/a"\n}\nmodule "b" {\n  source = "Azure/naming/azurerm"\n}\n').localModules, ['./modules/a']);
});
