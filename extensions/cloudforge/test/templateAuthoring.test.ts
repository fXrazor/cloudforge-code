/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highestVersion, localTemplateId, nextVersion, normaliseTags, prepareTemplateFiles, sanitiseTerraform, sortVersionsDesc, templateVersionHistory } from '../src/templates/authoring.ts';

const MAIN = `terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.14" }
  }
  backend "azurerm" {
    storage_account_name = "mystate"
    container_name       = "tfstate"
  }
}

provider "azurerm" {
  features {}
  subscription_id = "11111111-2222-3333-4444-555555555555"
  tenant_id       = var.tenant_id
}

variable "tenant_id" {
  type    = string
  default = "99999999-2222-3333-4444-555555555555"
}

variable "admin_password" {
  type      = string
  sensitive = true
  default   = "hunter2!"
}

variable "location" {
  type        = string
  description = "Azure region"
  default     = "uksouth"
}

resource "azurerm_resource_group" "rg" {
  name     = "rg-hub"
  location = var.location
}

resource "azurerm_role_assignment" "reader" {
  scope                = "/subscriptions/11111111-2222-3333-4444-555555555555/resourceGroups/rg-hub"
  role_definition_id   = "acdd72a7-3385-48ef-bd42-f606fba81ae7"
  principal_id         = "abcdefab-2222-3333-4444-555555555555"
}
`;

test('sanitiser removes backends, provider credentials, account ids and sensitive defaults', () => {
	const { contents, removals } = sanitiseTerraform({ fileName: 'main.tf', contents: MAIN });
	assert.doesNotMatch(contents, /backend "azurerm"/);
	assert.doesNotMatch(contents, /mystate/);
	assert.match(contents, /required_providers/);
	assert.doesNotMatch(contents, /subscription_id = "1111/);
	assert.match(contents, /tenant_id       = var\.tenant_id/, 'a variable reference is not a credential');
	assert.doesNotMatch(contents, /99999999/);
	assert.doesNotMatch(contents, /hunter2/);
	assert.match(contents, /default     = "uksouth"/);
	assert.match(contents, /\/subscriptions\/00000000-0000-0000-0000-000000000000\/resourceGroups/);
	assert.match(contents, /role_definition_id   = "acdd72a7-3385-48ef-bd42-f606fba81ae7"/, 'built-in role ids are kept');
	assert.match(contents, /principal_id         = "00000000-0000-0000-0000-000000000000"/);
	const what = removals.map(item => item.what).join('\n');
	assert.match(what, /state backend/);
	assert.match(what, /subscription_id in the azurerm provider block/);
	assert.match(what, /default of tenant_id/);
	assert.match(what, /default of sensitive variable admin_password/);
	assert.ok(removals.every(item => !/hunter2|1111|9999/.test(item.what)), 'values are never echoed');
});

test('prepareTemplateFiles keeps .tf files, leaves out tfvars and builds a parameters schema', () => {
	const prepared = prepareTemplateFiles([
		{ fileName: 'main.tf', contents: MAIN },
		{ fileName: 'terraform.tfvars', contents: 'location = "westeurope"\n' },
		{ fileName: 'extra.tf.json', contents: '{}' },
	], { name: 'Hub', summary: 'A hub.', architectureName: 'hub', savedOn: '30 November 2026' });
	assert.deepEqual(prepared.skippedFiles, ['terraform.tfvars', 'extra.tf.json']);
	assert.deepEqual(prepared.files.map(file => file.path), ['terraform/main.tf', 'parameters.schema.json', 'README.md']);
	assert.deepEqual(prepared.providers, ['azure']);
	assert.equal(prepared.resourceCount, 2);
	const schema = JSON.parse(prepared.files[1].contents);
	assert.equal(schema.properties.location.type, 'string');
	assert.equal(schema.properties.location.description, 'Azure region');
	assert.equal(schema.properties.admin_password['x-cloudforge-sensitive'], true);
	assert.match(prepared.files[2].contents, /# Hub/);
});

test('ids, versions and tags', () => {
	assert.equal(localTemplateId('My Hub & Spoke (lab 3)'), 'mine.my-hub-spoke-lab-3');
	assert.equal(localTemplateId('***'), 'mine.template');
	assert.equal(nextVersion('1.2.3', 'minor'), '1.3.0');
	assert.equal(nextVersion('1.2.3', 'patch'), '1.2.4');
	assert.equal(nextVersion('1.2.3-beta.1', 'major'), '2.0.0');
	assert.equal(highestVersion(['1.2.0', '1.10.0', '1.9.9']), '1.10.0');
	assert.deepEqual(normaliseTags('Lab, AZ-104 , lab,  work stuff'), ['lab', 'az-104', 'work-stuff']);
});

test('versions sort newest-first and group by template id for a Versions view', () => {
	assert.deepEqual(sortVersionsDesc(['1.2.0', '1.10.0', '1.9.9', '2.0.0-rc.1']), ['2.0.0-rc.1', '1.10.0', '1.9.9', '1.2.0']);
	assert.equal(highestVersion([]), undefined);

	const history = templateVersionHistory([
		{ id: 'mine.hub', version: '1.0.0' },
		{ id: 'mine.net', version: '0.2.0' },
		{ id: 'mine.hub', version: '1.2.0' },
		{ id: 'mine.hub', version: '1.10.0' },
	]);
	assert.deepEqual([...history.keys()], ['mine.hub', 'mine.net']);
	assert.deepEqual(history.get('mine.hub')!.map(t => t.version), ['1.10.0', '1.2.0', '1.0.0']);
	assert.deepEqual(history.get('mine.net')!.map(t => t.version), ['0.2.0']);
});
