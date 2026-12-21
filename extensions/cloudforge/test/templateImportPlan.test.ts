/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isArchitectureSourceName, planTemplateImport, setVariableDefault, templateDraftFiles } from '../src/templates/importPlan.ts';

const EXISTING = [
	{
		fileName: 'main.tf',
		contents: `terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.14" }
  }
}

variable "location" {
  type    = string
  default = "uksouth"
}

resource "azurerm_resource_group" "network" {
  name     = "rg-hub"
  location = var.location
}

resource "azurerm_virtual_network" "hub" {
  name                = "vnet-hub"
  address_space       = ["10.0.0.0/16"]
  location            = azurerm_resource_group.network.location
  resource_group_name = azurerm_resource_group.network.name
}

resource "azurerm_subnet" "apps" {
  name                 = "snet-apps"
  resource_group_name  = azurerm_resource_group.network.name
  virtual_network_name = azurerm_virtual_network.hub.name
  address_prefixes     = ["10.0.1.0/24"]
}
`,
	},
	{
		fileName: 'variables.tf',
		contents: `variable "prefix" {
  type    = string
  default = "hub"
}
`,
	},
];

const TEMPLATE = [
	{
		fileName: 'versions.tf',
		contents: `terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.14" }
  }
}

provider "azurerm" {
  features {}
}
`,
	},
	{
		fileName: 'network.tf',
		contents: `variable "location" {
  type    = string
  default = "westeurope"
}

variable "spoke_cidr" {
  type    = string
  default = "10.1.0.0/16"
}

resource "azurerm_resource_group" "network" {
  name     = "rg-spoke"
  location = var.location
}

resource "azurerm_virtual_network" "spoke" {
  name                = "vnet-spoke"
  address_space       = [var.spoke_cidr]
  location            = azurerm_resource_group.network.location
  resource_group_name = azurerm_resource_group.network.name
}

resource "azurerm_subnet" "apps" {
  name                 = "snet-spoke-apps"
  resource_group_name  = azurerm_resource_group.network.name
  virtual_network_name = azurerm_virtual_network.spoke.name
  address_prefixes     = ["10.0.1.0/24"]
}
`,
	},
];

/** The part of a planned file the add appends, after the template's section comment. */
function added(result: { files: readonly { fileName: string; contents: string }[] }, fileName: string): string {
	const file = result.files.find(item => item.fileName === fileName);
	assert.ok(file, fileName + ' is planned');
	const at = file.contents.lastIndexOf('(template ');
	return at < 0 ? file.contents : file.contents.slice(file.contents.lastIndexOf('\n#', at) + 1);
}

function plan(existing = EXISTING, template = TEMPLATE) {
	return planTemplateImport({
		architectureName: 'hub-network',
		templateId: 'cloudforge.azure.secure-spoke',
		templateName: 'Azure Secure Spoke',
		templateVersion: '2.0.0',
		existing,
		template,
	});
}

test('import planner reuses matching variables, renames colliding resources and merges into the standard files', () => {
	const result = plan();
	assert.equal(result.architectureName, 'hub-network');
	assert.deepEqual(result.addressRemaps.map(item => [item.from, item.to]), [
		['azurerm_resource_group.network', 'azurerm_resource_group.network_2'],
		['azurerm_subnet.apps', 'azurerm_subnet.apps_2'],
	]);
	const location = result.variables.find(item => item.from === 'location');
	assert.equal(location?.action, 'reuse');
	assert.equal(location?.to, 'location');
	const spokeCidr = result.variables.find(item => item.from === 'spoke_cidr');
	assert.equal(spokeCidr?.action, 'add');
	assert.equal(spokeCidr?.to, 'spoke_cidr');
	assert.equal(result.addedResources, 3);
	assert.deepEqual(result.files.map(file => [file.fileName, file.change]), [['main.tf', 'update'], ['variables.tf', 'update']]);
	assert.ok(!result.files.some(file => /^template-|versions\.tf/.test(file.fileName)));
	const main = result.files.find(file => file.fileName === 'main.tf')!.contents;
	assert.ok(main.startsWith(EXISTING[0].contents.trimEnd() + '\n\n# Azure Secure Spoke (template cloudforge.azure.secure-spoke 2.0.0)\n'));
	const resources = added(result, 'main.tf');
	assert.match(resources, /resource "azurerm_resource_group" "network_2"/);
	assert.match(resources, /resource "azurerm_subnet" "apps_2"/);
	assert.match(resources, /azurerm_resource_group\.network_2\.location/);
	assert.match(resources, /azurerm_virtual_network\.spoke\.name/);
	assert.doesNotMatch(resources, /resource "azurerm_resource_group" "network"/);
	assert.doesNotMatch(resources, /\bterraform\b/);
	assert.doesNotMatch(resources, /provider "azurerm"/);
	assert.doesNotMatch(resources, /variable "/);
	assert.match(resources, /var\.location/);
	const variables = added(result, 'variables.tf');
	assert.doesNotMatch(variables, /variable "location"/);
	assert.match(variables, /variable "spoke_cidr"/);
	assert.ok(result.cidrConflicts.some(item => item.from === '10.0.1.0/24' && item.to === '10.0.2.0/24'));
	assert.match(resources, /address_prefixes\s*=\s*\["10\.0\.2\.0\/24"\]/);
});

test('fresh template drafts sort blocks into versions, providers, main, variables and outputs files', () => {
	const files = templateDraftFiles([
		{ fileName: 'main.tf', contents: 'terraform {\n  required_version = ">= 1.6"\n}\n\nprovider "azurerm" {\n  features {}\n}\n\n# Network\nresource "azurerm_virtual_network" "hub" {\n  address_space = [var.address_space]\n}\n\nvariable "address_space" {\n  type = string\n}\n\noutput "vnet_id" {\n  value = azurerm_virtual_network.hub.id\n}\n' },
		{ fileName: 'outputs.tf', contents: 'output "name" { value = azurerm_virtual_network.hub.name }\n' },
		{ fileName: 'config_override.tf', contents: '# Terraform loads overrides separately\n' },
		{ fileName: 'terraform.tfvars', contents: 'location = "uksouth"\n' },
		{ fileName: 'modules/vnet/main.tf', contents: '# Child module\n' },
	]);
	assert.deepEqual(files.map(file => file.fileName), ['versions.tf', 'providers.tf', 'main.tf', 'variables.tf', 'outputs.tf', 'config_override.tf', 'terraform.tfvars', 'modules/vnet/main.tf']);
	const byName = Object.fromEntries(files.map(file => [file.fileName, file.contents]));
	assert.match(byName['main.tf'], /^# Network\nresource "azurerm_virtual_network" "hub"/);
	assert.doesNotMatch(byName['main.tf'], /variable|output|terraform \{|provider "/);
	assert.match(byName['variables.tf'], /^variable "address_space"/);
	assert.match(byName['outputs.tf'], /output "vnet_id"[\s\S]*output "name"/);
	assert.equal(byName['terraform.tfvars'], 'location = "uksouth"\n');
});

test('fresh template drafts keep resources in the purpose file the template chose', () => {
	const files = templateDraftFiles([
		{ fileName: 'network.tf', contents: 'resource "azurerm_virtual_network" "hub" {}\nvariable "cidr" {}\n' },
		{ fileName: 'variables.tf', contents: 'resource "azurerm_resource_group" "rg" {}\n' },
	]);
	assert.deepEqual(files.map(file => file.fileName), ['main.tf', 'variables.tf', 'network.tf']);
	assert.match(files[0].contents, /azurerm_resource_group/);
	assert.match(files[1].contents, /variable "cidr"/);
});

test('add to an empty or scaffold-only architecture uses main.tf', () => {
	for (const existing of [[], [{ fileName: 'versions.tf', contents: 'terraform { required_version = ">= 1.0" }' }]]) {
		const result = planTemplateImport({
			architectureName: 'new', templateId: 'test.network', templateName: 'Network', templateVersion: '1', existing,
			template: [{ fileName: 'template-network.tf', contents: 'resource "azurerm_virtual_network" "hub" {}' }],
		});
		assert.equal(result.files[0].fileName, 'main.tf');
		assert.equal(result.files[0].change, 'create');
	}
});

test('import planner keeps free names and does not invent remaps', () => {
	const result = planTemplateImport({
		architectureName: 'empty',
		templateId: 'cloudforge.azure.basic-vnet',
		templateName: 'Basic VNet',
		templateVersion: '1.1.0',
		existing: [{ fileName: 'main.tf', contents: 'output "ready" { value = true }\n' }],
		template: [{
			fileName: 'network.tf',
			contents: `resource "azurerm_resource_group" "network" {
  name     = "rg"
  location = "uksouth"
}
resource "azurerm_virtual_network" "hub" {
  name          = "vnet"
  address_space = ["10.20.0.0/16"]
}
`,
		}],
	});
	assert.equal(result.addressRemaps.length, 0);
	assert.equal(result.cidrConflicts.length, 0);
	assert.equal(result.addedResources, 2);
	assert.equal(result.files[0].fileName, 'main.tf');
	assert.equal(result.files[0].change, 'update');
	assert.match(result.files[0].contents, /^output "ready" \{ value = true \}\n\n# Basic VNet \(template cloudforge\.azure\.basic-vnet 1\.1\.0\)\nresource "azurerm_resource_group" "network"/);
});

test('import planner renames a colliding variable when the types differ', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.aws.two-tier-vpc',
		templateName: 'Two-tier VPC',
		templateVersion: '1.1.0',
		existing: [{ fileName: 'variables.tf', contents: 'variable "cidr" { type = number }\n' }],
		template: [{
			fileName: 'vpc.tf',
			contents: `variable "cidr" {
  type    = string
  default = "10.0.0.0/16"
}
resource "aws_vpc" "main" { cidr_block = var.cidr }
`,
		}],
	});
	const cidr = result.variables.find(item => item.from === 'cidr');
	assert.equal(cidr?.action, 'rename');
	assert.equal(cidr?.to, 'tpl_cidr');
	assert.match(added(result, 'variables.tf'), /variable "tpl_cidr"/);
	assert.match(added(result, 'main.tf'), /cidr_block = var\.tpl_cidr/);
});

test('import planner never writes per-template files and keeps comments with their blocks', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.basic-vnet',
		templateName: 'Basic VNet',
		templateVersion: '1.1.0',
		existing: [{ fileName: 'template-azure-basic-vnet.tf', contents: 'output "x" { value = 1 }\n' }, { fileName: 'locals.tf', contents: 'locals {\n  a = 1\n}\n' }],
		template: [{ fileName: 'main.tf', contents: '# The resource group\nresource "azurerm_resource_group" "rg" { name = "rg" }\n\nlocals {\n  b = 2\n}\n\noutput "rg" {\n  value = azurerm_resource_group.rg.id\n}\n' }],
	});
	assert.deepEqual(result.files.map(file => [file.fileName, file.change]), [['main.tf', 'create'], ['locals.tf', 'update'], ['outputs.tf', 'create']]);
	assert.match(result.files[0].contents, /\)\n# The resource group\nresource "azurerm_resource_group" "rg"/);
	assert.match(result.files[1].contents, /a = 1[\s\S]*b = 2/);
});

test('import planner writes entered values for new variables into a new auto.tfvars file', () => {
	const result = planTemplateImport({
		architectureName: 'hub-network',
		templateId: 'cloudforge.azure.secure-spoke',
		templateName: 'Azure Secure Spoke',
		templateVersion: '2.0.0',
		existing: EXISTING,
		template: TEMPLATE,
		parameterFileContents: 'spoke_cidr = "10.8.0.0/16"\n',
	});
	const vars = result.files.find(file => file.fileName.endsWith('.auto.tfvars'));
	assert.equal(vars?.fileName, 'template-azure-secure-spoke.auto.tfvars');
	assert.match(vars?.contents ?? '', /spoke_cidr = "10\.8\.0\.0\/16"/);
	assert.match(result.summary, /template-azure-secure-spoke\.auto\.tfvars/);
	assert.equal(isArchitectureSourceName(vars!.fileName), true);
});

test('a second add keeps the auto.tfvars suffix Terraform loads on its own', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.basic-vnet',
		templateName: 'Basic VNet',
		templateVersion: '1.1.0',
		existing: [{ fileName: 'template-azure-basic-vnet.auto.tfvars', contents: 'prefix = "hub"\n' }],
		template: [{ fileName: 'main.tf', contents: 'resource "azurerm_resource_group" "rg" { name = "rg" }\n' }],
		parameterFileContents: 'prefix = "spoke"\n',
	});
	assert.equal(result.files.find(file => file.fileName.endsWith('.auto.tfvars'))?.fileName, 'template-azure-basic-vnet-2.auto.tfvars');
});

test('architecture source names are terraform files and not state, locks or nested paths', () => {
	assert.equal(isArchitectureSourceName('main.tf'), true);
	assert.equal(isArchitectureSourceName('terraform.tfvars'), true);
	assert.equal(isArchitectureSourceName('stack.tofu'), true);
	assert.equal(isArchitectureSourceName('a.tf.json'), true);
	assert.equal(isArchitectureSourceName('.terraform.lock.hcl'), false);
	assert.equal(isArchitectureSourceName('terraform.tfstate'), false);
	assert.equal(isArchitectureSourceName('terraform.tfstate.backup'), false);
	assert.equal(isArchitectureSourceName('nested/main.tf'), false);
	assert.equal(isArchitectureSourceName('notes.md'), false);
});

test('import planner sets entered values as defaults of added variables and keeps existing ones', () => {
	const result = planTemplateImport({
		architectureName: 'hub-network',
		templateId: 'cloudforge.azure.secure-spoke',
		templateName: 'Azure Secure Spoke',
		templateVersion: '2.0.0',
		existing: EXISTING,
		template: TEMPLATE,
		defaults: { location: '"northeurope"', spoke_cidr: '"10.42.0.0/16"' },
	});
	const location = result.variables.find(item => item.from === 'location');
	assert.equal(location?.action, 'reuse');
	assert.equal(location?.value, 'kept');
	const spoke = result.variables.find(item => item.from === 'spoke_cidr');
	assert.equal(spoke?.value, 'set');
	const variables = added(result, 'variables.tf');
	assert.match(variables, /variable "spoke_cidr" \{\n  type    = string\n  default = "10\.42\.0\.0\/16"\n\}/);
	assert.doesNotMatch(variables, /northeurope/);
	assert.match(result.summary, /1 value you entered set as default/);
});

test('setVariableDefault adds a default when the template has none', () => {
	assert.equal(setVariableDefault('variable "name" {\n  type = string\n}', '"web"'), 'variable "name" {\n  type = string\n  default = "web"\n}');
	assert.equal(setVariableDefault('variable "n" {}', '3'), 'variable "n" {\n  default = 3\n}');
	assert.equal(setVariableDefault('variable "tags" {\n  default = {\n    a = "b"\n  }\n}', '{}'), 'variable "tags" {\n  default = {}\n}');
});

test('import planner moves subnets with their network so they never land in an existing network', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.two-subnets',
		templateName: 'Two subnets',
		templateVersion: '1.0.0',
		existing: [{ fileName: 'main.tf', contents: 'resource "azurerm_virtual_network" "hub" {\n  address_space = ["10.0.0.0/16"]\n}\nresource "azurerm_virtual_network" "next" {\n  address_space = ["10.1.0.0/16"]\n}\n' }],
		template: [{
			fileName: 'net.tf',
			contents: `resource "azurerm_virtual_network" "spoke" {
  address_space = ["10.0.0.0/16"]
}
resource "azurerm_subnet" "a" {
  address_prefixes = ["10.0.1.0/24"]
}
resource "azurerm_subnet" "b" {
  address_prefixes = ["10.0.2.0/24"]
}
`,
		}],
	});
	const moves = Object.fromEntries(result.cidrConflicts.map(item => [item.from, item.to]));
	assert.deepEqual(moves, { '10.0.0.0/16': '10.2.0.0/16', '10.0.1.0/24': '10.2.1.0/24', '10.0.2.0/24': '10.2.2.0/24' });
	const text = added(result, 'main.tf');
	assert.match(text, /"10\.2\.1\.0\/24"/);
	assert.doesNotMatch(text, /"10\.0\./);
});

test('import planner lets a subnet template sit inside an existing network, clear of its subnets', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.bastion-subnet',
		templateName: 'Bastion subnet',
		templateVersion: '1.0.0',
		existing: [{ fileName: 'main.tf', contents: 'resource "azurerm_virtual_network" "hub" {\n  address_space = ["10.0.0.0/16"]\n}\nresource "azurerm_subnet" "apps" {\n  address_prefixes = ["10.0.1.0/24"]\n}\nresource "azurerm_subnet" "free" {\n  address_prefixes = ["110.0.1.0/24"]\n}\n' }],
		template: [{ fileName: 'subnet.tf', contents: 'resource "azurerm_subnet" "bastion" {\n  address_prefixes = ["10.0.1.0/26"]\n}\nresource "azurerm_subnet" "other" {\n  address_prefixes = ["10.0.9.0/24"]\n}\n' }],
	});
	assert.deepEqual(result.cidrConflicts.map(item => [item.from, item.to]), [['10.0.1.0/26', '10.0.2.0/26']]);
	assert.match(result.files[0].contents, /"10\.0\.2\.0\/26"/);
	assert.match(result.files[0].contents, /"10\.0\.9\.0\/24"/);
});

test('import planner treats a template network that overlaps only a wider existing range as a clash', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.aws.vpc',
		templateName: 'VPC',
		templateVersion: '1.0.0',
		existing: [{ fileName: 'main.tf', contents: 'resource "aws_vpc" "big" {\n  cidr_block = "10.0.0.0/8"\n}\n' }],
		template: [{ fileName: 'vpc.tf', contents: 'resource "aws_vpc" "main" {\n  cidr_block = "10.1.0.0/16"\n}\n' }],
	});
	assert.equal(result.cidrConflicts.length, 1);
	assert.ok(!result.cidrConflicts[0].to!.startsWith('10.'));
});

test('a typed address space that clashes is reported, not silently moved', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.basic-vnet',
		templateName: 'Basic VNet',
		templateVersion: '1.1.0',
		existing: [{ fileName: 'main.tf', contents: 'resource "azurerm_virtual_network" "hub" {\n  address_space = ["10.10.0.0/16"]\n}\n' }],
		template: [{ fileName: 'main.tf', contents: 'variable "address_space" {\n  type    = string\n  default = "10.0.0.0/16"\n}\nresource "azurerm_virtual_network" "main" {\n  address_space = [var.address_space]\n}\n' }],
		defaults: { address_space: '"10.10.0.0/16"' },
	});
	assert.equal(result.cidrConflicts.length, 1);
	assert.equal(result.cidrConflicts[0].to, undefined);
	assert.match(result.cidrConflicts[0].message, /10\.10\.0\.0\/16 \(the value you entered for var\.address_space\) overlaps 10\.10\.0\.0\/16\. 10\.11\.0\.0\/16 is free\./);
	assert.match(added(result, 'variables.tf'), /default = "10\.10\.0\.0\/16"/);
});

test('a template default range read through a variable moves clear of the architecture', () => {
	const result = planTemplateImport({
		architectureName: 'hub',
		templateId: 'cloudforge.azure.basic-vnet',
		templateName: 'Basic VNet',
		templateVersion: '1.1.0',
		existing: [
			{ fileName: 'variables.tf', contents: 'variable "hub_space" {\n  default = "10.0.0.0/16"\n}\n' },
			{ fileName: 'main.tf', contents: 'resource "azurerm_virtual_network" "hub" {\n  address_space = [var.hub_space]\n}\n' },
		],
		template: [{ fileName: 'main.tf', contents: 'variable "address_space" {\n  type    = string\n  default = "10.0.0.0/16"\n}\nresource "azurerm_virtual_network" "main" {\n  address_space = [var.address_space]\n}\n' }],
	});
	assert.deepEqual(result.cidrConflicts.map(item => [item.from, item.to]), [['10.0.0.0/16', '10.1.0.0/16']]);
	assert.match(added(result, 'variables.tf'), /default = "10\.1\.0\.0\/16"/);
});
