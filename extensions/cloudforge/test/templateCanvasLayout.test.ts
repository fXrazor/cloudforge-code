/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterTemplateLayout, packageAddresses, prepareTemplateFiles, sliceTerraform } from '../src/templates/authoring.ts';
import { isTerraformAddressText, parseWebviewMessage, sanitizeResourceAppearance } from '../src/canvas/protocol.ts';

const VERSIONS = `terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm" }
    random  = { source = "hashicorp/random" }
  }
}

provider "azurerm" {
  features {}
}

provider "aws" {
  region = var.aws_region
}
`;

const MAIN = `variable "location" {
  type = string
}

variable "aws_region" {
  type = string
}

variable "unused" {
  type = string
}

locals {
  prefix = "app"
  tags   = { env = var.environment, owner = "team" }
  other  = "x"
}

variable "environment" {
  type = string
}

resource "azurerm_resource_group" "rg" {
  name     = "\${local.prefix}-rg"
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "vnet" {
  name                = "vnet"
  resource_group_name = azurerm_resource_group.rg.name
  location            = azurerm_resource_group.rg.location
  address_space       = ["10.0.0.0/16"]
}

resource "azurerm_subnet" "app" {
  name                 = "app"
  resource_group_name  = azurerm_resource_group.rg.name
  virtual_network_name = azurerm_virtual_network.vnet.name
  address_prefixes     = ["10.0.1.0/24"]
}

resource "azurerm_storage_account" "logs" {
  name                = "logs"
  resource_group_name = azurerm_resource_group.rg.name
}

resource "aws_s3_bucket" "other" {
  bucket = "other"
}

moved {
  from = azurerm_subnet.old
  to   = azurerm_subnet.app
}

output "subnet_id" {
  value = azurerm_subnet.app.id
}

output "logs_id" {
  value = azurerm_storage_account.logs.id
}
`;

const files = [{ fileName: 'versions.tf', contents: VERSIONS }, { fileName: 'main.tf', contents: MAIN }];

test('a selection keeps what it references, the variables and locals it uses, and its providers', () => {
	const slice = sliceTerraform(files, ['azurerm_subnet.app', 'azurerm_key_vault.gone']);
	assert.deepEqual(slice.included, ['azurerm_resource_group.rg', 'azurerm_virtual_network.vnet', 'azurerm_subnet.app']);
	assert.deepEqual(slice.addedForReferences, ['azurerm_resource_group.rg', 'azurerm_virtual_network.vnet']);
	assert.deepEqual(slice.missing, ['azurerm_key_vault.gone']);
	const main = slice.files.find(file => file.fileName === 'main.tf')!.contents;
	const versions = slice.files.find(file => file.fileName === 'versions.tf')!.contents;
	assert.match(main, /variable "location"/);
	assert.match(main, /variable "environment"/, 'used through local.tags');
	assert.doesNotMatch(main, /variable "unused"/);
	assert.doesNotMatch(main, /variable "aws_region"/, 'the aws provider is not kept, so its variable is not either');
	assert.match(main, /locals \{\n\tprefix = "app"\n\ttags = \{ env = var\.environment, owner = "team" \}\n\}/);
	assert.doesNotMatch(main, /other\s+=/);
	assert.doesNotMatch(main, /azurerm_storage_account|aws_s3_bucket|moved/);
	assert.match(main, /output "subnet_id"/);
	assert.doesNotMatch(main, /output "logs_id"/, 'an output that reads a resource left behind stays behind');
	assert.match(versions, /terraform \{/);
	assert.match(versions, /provider "azurerm"/);
	assert.doesNotMatch(versions, /provider "aws"/);
	// The slice is a valid input to the usual save path.
	const prepared = prepareTemplateFiles(slice.files, { name: 'Network', summary: 'A subnet.', architectureName: 'Prod', savedOn: '1 December 2026' });
	assert.equal(prepared.resourceCount, 3);
	assert.deepEqual([...packageAddresses(prepared.files)].sort(), [...slice.included].sort());
});

test('a selection of nothing declared keeps nothing', () => {
	const slice = sliceTerraform(files, ['azurerm_key_vault.gone']);
	assert.deepEqual(slice.included, []);
	assert.deepEqual(slice.files, []);
});

test('the saved layout keeps only addresses the template declares, and what points at them', () => {
	const layout = {
		schemaVersion: '1.0.0',
		resources: {
			'azurerm_virtual_network.vnet': { position: { x: 0, y: 0 }, visualParent: 'azurerm_resource_group.rg' },
			'azurerm_subnet.app': { position: { x: 20, y: 40 }, visualParent: 'azurerm_virtual_network.vnet' },
			'azurerm_storage_account.logs': { position: { x: 400, y: 0 } },
		},
		items: [{ id: 'f1', kind: 'frame', text: 'Network', position: { x: 0, y: 0 }, members: ['azurerm_subnet.app', 'azurerm_storage_account.logs'] }],
		connections: [
			{ source: 'azurerm_subnet.app', target: 'item:f1' },
			{ source: 'azurerm_subnet.app', target: 'azurerm_storage_account.logs' },
		],
		groups: [{ id: 'g', label: 'Logs', members: ['azurerm_storage_account.logs'] }, { id: 'h', label: 'App', members: ['azurerm_subnet.app', 'item:f1'] }],
	};
	const filtered = filterTemplateLayout(layout, new Set(['azurerm_virtual_network.vnet', 'azurerm_subnet.app']))!;
	assert.deepEqual(Object.keys(filtered.resources as object), ['azurerm_virtual_network.vnet', 'azurerm_subnet.app']);
	assert.equal((filtered.resources as Record<string, { visualParent?: string }>)['azurerm_virtual_network.vnet'].visualParent, undefined);
	assert.equal((filtered.resources as Record<string, { visualParent?: string }>)['azurerm_subnet.app'].visualParent, 'azurerm_virtual_network.vnet');
	assert.deepEqual((filtered.items as { members: string[] }[])[0].members, ['azurerm_subnet.app']);
	assert.deepEqual(filtered.connections, [{ source: 'azurerm_subnet.app', target: 'item:f1' }]);
	assert.deepEqual(filtered.groups, [{ id: 'h', label: 'App', members: ['azurerm_subnet.app', 'item:f1'] }]);
	assert.equal(layout.resources['azurerm_virtual_network.vnet'].visualParent, 'azurerm_resource_group.rg', 'the input is not changed');
	assert.equal(filterTemplateLayout(layout, new Set(['aws_vpc.main'])), undefined);
	assert.equal(filterTemplateLayout(undefined, new Set(['aws_vpc.main'])), undefined);
	assert.equal(filterTemplateLayout({ resources: [] }, new Set(['aws_vpc.main'])), undefined);
});

test('the canvas can answer a layout request and ask to save a selection, within limits', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'templateLayout', requestId: 'abc-123', layout: { schemaVersion: '1.0.0', resources: {} } }), { type: 'templateLayout', requestId: 'abc-123', layout: { schemaVersion: '1.0.0', resources: {} } });
	assert.deepEqual(parseWebviewMessage({ type: 'templateLayout', requestId: 'abc', layout: null }), { type: 'templateLayout', requestId: 'abc', layout: null });
	assert.equal(parseWebviewMessage({ type: 'templateLayout', requestId: '../x', layout: null }), undefined);
	assert.equal(parseWebviewMessage({ type: 'templateLayout', requestId: 'abc', layout: [] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'templateLayout', requestId: 'abc', layout: { big: 'x'.repeat(5 * 1024 * 1024) } }), undefined);
	assert.deepEqual(parseWebviewMessage({ type: 'saveSelectionAsTemplate', addresses: ['azurerm_subnet.app', 'azurerm_subnet.app', 'module.network'] }), { type: 'saveSelectionAsTemplate', addresses: ['azurerm_subnet.app', 'module.network'] });
	assert.equal(parseWebviewMessage({ type: 'saveSelectionAsTemplate', addresses: [] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'saveSelectionAsTemplate', addresses: ['rm -rf /'] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'saveSelectionAsTemplate', addresses: Array.from({ length: 2001 }, (_, i) => 'aws_vpc.v' + i) }), undefined);
	assert.ok(isTerraformAddressText('data.azurerm_client_config.current'));
	assert.ok(!isTerraformAddressText('azurerm_subnet.app[0]'));
});

test('canvas view state accepts visual parents and finite container dimensions', () => {
	assert.deepEqual(sanitizeResourceAppearance({
		'node-1': { visualParent: null, containerSize: { width: 400, height: 300 } },
		'node-2': { visualParent: 'azurerm_subnet.app' },
		'node-3': { visualParent: '../app', containerSize: { width: 400, height: Infinity } },
	}), {
		'node-1': { visualParent: null, containerSize: { width: 400, height: 300 } },
		'node-2': { visualParent: 'azurerm_subnet.app' },
	});
});
