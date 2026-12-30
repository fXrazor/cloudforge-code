/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { planPastedTerraform, readPastedTerraform, type PastedPlan } from '../src/templates/pastedTerraform.ts';

const EXISTING = [
	{ fileName: 'main.tf', contents: `terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.14"
    }
  }
}

provider "azurerm" {
  features {}
}

locals {
  tags = { team = "platform" }
  zone = "one"
}

resource "azurerm_resource_group" "main" {
  name     = "rg-hub"
  location = var.location
}

resource "azurerm_virtual_network" "hub" {
  name          = "vnet-hub"
  address_space = ["10.0.0.0/16"]
}
` },
	{ fileName: 'variables.tf', contents: 'variable "location" {\n  type    = string\n  default = "uksouth"\n}\n' },
	{ fileName: 'outputs.tf', contents: 'output "id" {\n  value = azurerm_resource_group.main.id\n}\n' },
];

function plan(text: string, existing: readonly { fileName: string; contents: string }[] = EXISTING): PastedPlan {
	const result = planPastedTerraform({ architectureName: 'hub', existing, text });
	assert.ok(!('problem' in result), 'problem' in result ? result.problem : '');
	return result;
}
const file = (result: PastedPlan, name: string) => result.plan.files.find(item => item.fileName === name)?.contents ?? '';
/** Every line that was there is still there, in order: a paste only adds. */
function onlyAdds(result: PastedPlan, existing = EXISTING) {
	for (const planned of result.plan.files) {
		const before = existing.find(item => item.fileName === planned.fileName);
		assert.equal(planned.change, before ? 'update' : 'create');
		const after = planned.contents.split('\n'); let at = 0;
		for (const line of before?.contents.trimEnd().split('\n') ?? []) { at = after.indexOf(line, at) + 1; assert.ok(at > 0, planned.fileName + ' keeps: ' + line); }
	}
}

test('keeps import blocks of resources from the cloud under their resource', () => {
	const text = 'resource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n}\n\nresource "aws_subnet" "a" {\n  vpc_id = aws_vpc.main.id\n}\n\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n\nimport {\n  to = aws_subnet.a\n  id = "subnet-1"\n}\n';
	const existing = [{ fileName: 'main.tf', contents: 'resource "aws_vpc" "main" {\n}\n' }];
	const planned = planPastedTerraform({ architectureName: 'a', existing, text, fromCloud: true });
	assert.ok(!('problem' in planned));
	const main = planned.plan.files.map(file => file.contents).join('\n');
	// The name was taken, so the import follows the new one.
	const renamed = planned.addresses[0];
	assert.notEqual(renamed, 'aws_vpc.main');
	assert.match(main, new RegExp(`resource "aws_vpc" "${renamed.split('.')[1]}" \\{[^}]*\\}\\n\\nimport \\{\\n  to = ${renamed.replace('.', '\\.')}\\n  id = "vpc-1"\\n\\}`));
	assert.match(main, /import \{\n  to = aws_subnet\.a\n  id = "subnet-1"\n\}/);
	assert.ok(!planned.notes.some(note => note.includes('left out')));
	const pasted = planPastedTerraform({ architectureName: 'a', existing, text });
	assert.ok(!('problem' in pasted) && !pasted.plan.files.some(file => file.contents.includes('import {')));
});

test('text that is not Terraform is left alone, and broken Terraform says where it is broken', () => {
	assert.equal(readPastedTerraform('a resource for the team {'), undefined);
	assert.equal(readPastedTerraform('users to front door to aks'), undefined);
	const problem = (text: string) => { const read = readPastedTerraform(text); return read && 'problem' in read ? read.problem : undefined; };
	assert.match(problem('resource "aws_vpc" "a" {\n  cidr_block = "10.0.0.0/16"\n')!, /line 1 is not closed/);
	assert.match(problem('resource "aws_vpc" "a" {}\nhello there\n')!, /Line 2 is not part/);
	assert.match(problem('resource "aws_vpc" "a" {}\nresource "aws_vpc" "a" {}')!, /there twice/);
	assert.match(problem('resource "aws_vpc" "a" {}\nwidget "x" {}')!, /not a block that Terraform knows/);
	assert.match(problem('resource "tls_x" "a" {\n  k = <<EOT\n-----BEGIN RSA PRIVATE KEY-----\nEOT\n}')!, /private key/);
});

test('pasted resources join main.tf exactly as written, comments and dynamic blocks included', () => {
	const text = '# The app network\nresource "azurerm_virtual_network" "app" {\n  name                = "vnet-${var.location}"\n  resource_group_name = azurerm_resource_group.main.name\n  address_space       = ["10.9.0.0/16"]\n\n  dynamic "subnet" {\n    for_each = toset(["a", "b"]) # two\n    content {\n      name = subnet.value\n    }\n  }\n}';
	const result = plan(text); onlyAdds(result);
	assert.ok(file(result, 'main.tf').endsWith(text + '\n'));
	assert.deepEqual(result.plan.files.map(item => item.fileName), ['main.tf']);
	assert.deepEqual(result.addresses, ['azurerm_virtual_network.app']);
	assert.deepEqual(result.notes, []);
});

test('names that clash are changed with everything that points at them', () => {
	const result = plan(`variable "location" {
  type = number
}
locals {
  zone = "two"
  tags = { team = "platform" }
  size = local.zone
}
resource "azurerm_resource_group" "main" {
  name     = local.zone
  location = var.location
}
data "azurerm_resource_group" "main" {
  name = "other"
}
resource "azurerm_subnet" "a" {
  resource_group_name = azurerm_resource_group.main.name
  other               = data.azurerm_resource_group.main.name
}
output "id" {
  value = azurerm_resource_group.main.id
}
`); onlyAdds(result);
	const main = file(result, 'main.tf');
	assert.deepEqual(result.addresses, ['azurerm_resource_group.main_2', 'data.azurerm_resource_group.main', 'azurerm_subnet.a']);
	assert.match(main, /resource_group_name = azurerm_resource_group\.main_2\.name\n {2}other {15}= data\.azurerm_resource_group\.main\.name/);
	assert.match(main, /zone_2 = "two"\n {2}size = local\.zone_2/);
	assert.equal(main.match(/team = "platform"/g)!.length, 1, 'the same local value is not declared twice');
	assert.match(main, /name {5}= local\.zone_2\n {2}location = var\.location_2/);
	assert.match(file(result, 'variables.tf'), /variable "location_2" \{\n {2}type = number/);
	assert.match(file(result, 'outputs.tf'), /output "id_2" \{\n {2}value = azurerm_resource_group\.main_2\.id/);
	assert.ok(result.notes.some(note => /main becomes azurerm_resource_group\.main_2/.test(note)));
});

test('literal secrets become sensitive variables and their values are dropped', () => {
	const result = plan(`variable "db_password" {
  type    = string
  default = "Hunter2-default"
}
resource "azurerm_linux_virtual_machine" "web" {
  admin_username = "azureuser"
  admin_password = "Hunter2!" # change me
  key_vault_secret_id = "abc"
  user_data = <<-EOT
    password="shown-in-script"
  EOT
}
`); onlyAdds(result);
	const all = result.plan.files.map(item => item.contents).join('\n');
	assert.doesNotMatch(all, /Hunter2/);
	assert.match(file(result, 'main.tf'), /admin_password = var\.web_admin_password # change me\n {2}key_vault_secret_id = "abc"/);
	assert.match(all, /password="shown-in-script"/, 'text inside a heredoc is not code');
	assert.match(file(result, 'variables.tf'), /variable "web_admin_password" \{[^}]*sensitive {3}= true/);
	assert.match(file(result, 'variables.tf'), /variable "db_password" \{\n {2}type {4}= string\n {2}sensitive = true\n\}/);
	assert.deepEqual([...result.secrets].sort(), ['db_password', 'web_admin_password']);
	assert.ok(result.notes.some(note => /2 secrets not written/.test(note)));
});

test('new providers come along, configured ones and backends do not', () => {
	const text = `terraform {
  required_version = ">= 1.6"
  backend "s3" {
    bucket = "x"
  }
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
provider "azurerm" {
  features {}
}
provider "aws" {
  region = "eu-north-1"
}
resource "aws_vpc" "main" {
  cidr_block = "10.1.0.0/16"
}
`;
	const result = plan(text); onlyAdds(result);
	const main = file(result, 'main.tf');
	assert.equal(main.match(/required_providers/g)!.length, 1, 'Terraform allows one required_providers block');
	assert.match(main, /version = "~> 5\.14"\n {4}\}\n {4}aws = \{\n {6}source {2}= "hashicorp\/aws"\n {6}version = "~> 6\.0"\n {4}\}\n {2}\}\n\}/);
	assert.doesNotMatch(main, /backend/);
	assert.equal(file(result, 'providers.tf'), 'provider "aws" {\n  region = "eu-north-1"\n}\n');
	const empty = plan(text, []);
	assert.match(file(empty, 'versions.tf'), /^terraform \{\n {2}required_providers \{\n {4}azurerm = \{ source/);
	assert.match(file(empty, 'providers.tf'), /provider "azurerm" \{\n {2}features \{\}\n\}\n\nprovider "aws"/);
	assert.match(file(empty, 'main.tf'), /^resource "aws_vpc" "main"/);
});

test('overlapping ranges and missing references are reported, never changed', () => {
	const result = plan('resource "azurerm_virtual_network" "b" {\n  address_space = ["10.0.0.0/16"]\n  location = var.region\n  x = azurerm_subnet.gone.id\n}\nmoved {\n  from = a.b\n  to = a.c\n}');
	assert.match(file(result, 'main.tf'), /address_space = \["10\.0\.0\.0\/16"\]\n {2}location/);
	assert.ok(result.notes.some(note => /10\.0\.0\.0\/16 \(azurerm_virtual_network\.b\) overlaps 10\.0\.0\.0\/16\. 10\.1\.0\.0\/16 is free/.test(note)), result.notes.join('\n'));
	assert.ok(result.notes.some(note => /var\.region, azurerm_subnet\.gone\. Add them/.test(note)), result.notes.join('\n'));
	assert.ok(result.notes.some(note => /moved blocks are left out/.test(note)));
	assert.doesNotMatch(file(result, 'main.tf'), /moved/);
	assert.deepEqual(planPastedTerraform({ architectureName: 'hub', existing: EXISTING, text: 'locals {\n  zone = "one"\n}' }), { problem: 'Everything in this Terraform is already in the architecture.' });
});
