/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeOneOf, oneOfIssues, parseOneOfDiagnostic, unmetOneOf, type OneOfRule } from './providerRules.ts';
import type { Resource } from './model.ts';

test('pick-one rules are read from OpenTofu validate diagnostics (SDK and plugin framework wording)', () => {
	assert.deepEqual(parseOneOfDiagnostic('Invalid combination of arguments', '"address_space": one of `address_space,ip_address_pool` must be specified'), { members: ['address_space', 'ip_address_pool'], exactly: true });
	assert.deepEqual(parseOneOfDiagnostic('Missing required argument', '"content": one of `content,draft,publish_content_link` must be specified'), { members: ['content', 'draft', 'publish_content_link'], exactly: false });
	assert.deepEqual(parseOneOfDiagnostic('Missing required argument', '"x": one of `administrator_login,azuread_administrator.0.azuread_authentication_only` must be specified')?.members, ['administrator_login', 'azuread_administrator.azuread_authentication_only']);
	assert.deepEqual(parseOneOfDiagnostic('Invalid Attribute Combination', 'Exactly one of these attributes must be configured: [instance_type,launch_template]'), { members: ['instance_type', 'launch_template'], exactly: true });
	assert.deepEqual(parseOneOfDiagnostic('Invalid Attribute Combination', 'At least one attribute out of [ami, launch_template] must be specified'), { members: ['ami', 'launch_template'], exactly: false });
	assert.equal(parseOneOfDiagnostic('Missing required argument', 'The argument "name" is required, but no definition was found.'), undefined);
	const into: Record<string, OneOfRule[]> = {};
	assert.equal(mergeOneOf(into, 't', { members: ['a', 'b'], exactly: false }), true);
	assert.equal(mergeOneOf(into, 't', { members: ['a', 'b'], exactly: true }), false);
	assert.deepEqual(into.t, [{ members: ['a', 'b'], exactly: true }]);
});

test('the form flags an unmet pick-one group and a group with more than one set', () => {
	const resource = (settings: Record<string, string>, blocks: Resource['blocks'] = []) => ({ id: 'r', kind: 'generic', provider: 'azure', name: 'r', region: '', settings, blocks, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } }) as unknown as Resource;
	assert.deepEqual(oneOfIssues(resource({}), 'azurerm_automation_runbook'), ['content: Set one of content, draft or publish_content_link']);
	assert.deepEqual(oneOfIssues(resource({ content: 'x' }), 'azurerm_automation_runbook'), []);
	assert.deepEqual(oneOfIssues(resource({}, [{ id: 'b', type: 'draft', values: {}, blocks: [] }]), 'azurerm_automation_runbook'), []);
	assert.deepEqual(oneOfIssues(resource({ data: 'x', key_vault_secret_id: 'y' }), 'azurerm_api_management_certificate'), ['data: Set only one of data or key_vault_secret_id']);
	assert.deepEqual(oneOfIssues(resource({}), 'azurerm_virtual_network', true), []);
});

test('list members with indexes are parsed whole, and a rule inside a block applies to each block', () => {
	assert.deepEqual(parseOneOfDiagnostic('Invalid Attribute Combination', 'At least one attribute out of [table_data[0].column_names,table_data[0].column_wildcard] must be specified')?.members, ['table_data.column_names', 'table_data.column_wildcard']);
	assert.equal(parseOneOfDiagnostic('Invalid Attribute Combination', 'Exactly one of these attributes must be configured: [table_data[0]'), undefined);
	const resource = { id: 'r', kind: 'generic', provider: 'gcp', name: 'r', region: '', settings: {}, blocks: [{ id: 'a', type: 'boot_disk', values: {}, blocks: [] }, { id: 'b', type: 'boot_disk', values: { source: 'x' }, blocks: [] }], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } } as unknown as Resource;
	const rule = { members: ['boot_disk.initialize_params', 'boot_disk.source'], exactly: false };
	const unmet = unmetOneOf(resource, rule);
	assert.equal(unmet.length, 1);
	assert.deepEqual(unmet[0].members, ['initialize_params', 'source']);
	assert.equal(unmet[0].values, resource.blocks[0].values);
});

test('set-together rules (RequiredWith) and one-member groups', () => {
	assert.deepEqual(parseOneOfDiagnostic('Missing required argument', '"blob_uri": all of `blob_uri,storage_account_id` must be specified'), { members: ['blob_uri', 'storage_account_id'], exactly: false, together: true });
	assert.deepEqual(parseOneOfDiagnostic('Invalid combination of arguments', '"json_schema": one of `json_schema` must be specified'), { members: ['json_schema'], exactly: true });
	const resource = (settings: Record<string, string>) => ({ id: 'r', kind: 'generic', provider: 'azure', name: 'r', region: '', settings, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } }) as unknown as Resource;
	assert.ok(oneOfIssues(resource({ blob_uri: 'https://x' }), 'azurerm_shared_image_version').includes('storage_account_id: Set together with blob_uri'));
	assert.ok(!oneOfIssues(resource({}), 'azurerm_shared_image_version').some(issue => /together/.test(issue)));
	assert.deepEqual(oneOfIssues(resource({}), 'google_discovery_engine_schema'), ['json_schema: Required']);
});
