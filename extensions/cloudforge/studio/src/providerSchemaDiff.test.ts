/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeReport, schemaChanges, type SchemaSnapshot } from './providerSchemaDiff.ts';

test('a provider upgrade lists breaking changes first: removed, read-only, new required fields and blocks', () => {
	const before: SchemaSnapshot = { resources: [
		{ type: 'azurerm_old', attributes: [] },
		{ type: 'azurerm_vnet', attributes: [{ name: 'name', type: 'string', required: true, description: '' }, { name: 'dns', type: 'string', description: '' }, { name: 'guid', type: 'string', description: '' }, { name: 'sku', type: 'block', description: '', children: [{ name: 'tier', type: 'string', description: '' }] }] },
	] };
	const after: SchemaSnapshot = { resources: [
		{ type: 'azurerm_vnet', attributes: [{ name: 'name', type: 'string', required: true, description: '' }, { name: 'guid', type: 'string', readOnly: true, description: '' }, { name: 'zone', type: 'string', required: true, description: '' }, { name: 'sku', type: 'block', description: '', children: [{ name: 'tier', type: 'string', required: true, description: '' }] }, { name: 'ipam', type: 'block', minItems: 1, description: '' }] },
		{ type: 'azurerm_new', attributes: [] },
	] };
	const changes = schemaChanges(before, after).map(change => change.kind + ' ' + change.type + (change.path ? '.' + change.path : ''));
	assert.deepEqual(changes, ['type-removed azurerm_old', 'argument-removed azurerm_vnet.dns', 'became-read-only azurerm_vnet.guid', 'required-added azurerm_vnet.ipam', 'required-added azurerm_vnet.zone', 'became-required azurerm_vnet.sku.tier', 'type-added azurerm_new']);
	assert.match(changeReport(schemaChanges(before, after)), /## Arguments removed .*\n\n- `azurerm_vnet.dns`/);
});
