/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { argumentPathAt, formatIssue, mergeOneOf, mergeValue, oneOfIssues, parseOneOfDiagnostic, parseValueDiagnostic, unmetOneOf, valueRules, type OneOfRule } from './providerRules.ts';
import { providerValueVersions } from './providerValues.data.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { fieldIssue } from './formDefinition.ts';
import { liveSchemaAttributes } from './liveSchema.ts';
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
	// A reference to another resource fills an argument in a block too.
	assert.deepEqual(unmetOneOf({ ...resource, resourceRefs: { '["block","a","source"]': { refs: [{ resourceId: 'disk', attribute: 'id' }] } } }, rule), []);
});

test('set-together rules (RequiredWith) and one-member groups', () => {
	assert.deepEqual(parseOneOfDiagnostic('Missing required argument', '"blob_uri": all of `blob_uri,storage_account_id` must be specified'), { members: ['blob_uri', 'storage_account_id'], exactly: false, together: true });
	assert.deepEqual(parseOneOfDiagnostic('Invalid combination of arguments', '"json_schema": one of `json_schema` must be specified'), { members: ['json_schema'], exactly: true });
	const resource = (settings: Record<string, string>) => ({ id: 'r', kind: 'generic', provider: 'azure', name: 'r', region: '', settings, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } }) as unknown as Resource;
	assert.ok(oneOfIssues(resource({ blob_uri: 'https://x' }), 'azurerm_shared_image_version').includes('storage_account_id: Set together with blob_uri'));
	assert.ok(!oneOfIssues(resource({}), 'azurerm_shared_image_version').some(issue => /together/.test(issue)));
	assert.deepEqual(oneOfIssues(resource({}), 'google_discovery_engine_schema'), ['json_schema: Required']);
});

test('value rules are read from validate: allowed values, Azure id shape, ARNs and IAM members', () => {
	assert.deepEqual(parseValueDiagnostic('Invalid value', 'expected sku to be one of ["Basic" "Standard"], got fbt-sku'), { options: ['Basic', 'Standard'] });
	assert.deepEqual(parseValueDiagnostic('Invalid Attribute Value Match', 'Attribute mode value must be one of: ["ALL" "NONE"], got: "fbt-mode"'), { options: ['ALL', 'NONE'] });
	assert.deepEqual(parseValueDiagnostic('parsing', 'parsing the Subnet ID: the number of segments didn\'t match\n\nExpected a Subnet ID that matched (containing 5 segments):\n\n> /subscriptions/12345678-1234-9876-4563-123456789012/resourceGroups/example-resource-group/providers/Microsoft.Network/virtualNetworks/virtualNetworkName/subnets/subnetName\n\nHowever this value provided'), { format: 'arm-id', example: '/subscriptions/12345678-1234-9876-4563-123456789012/resourceGroups/example-resource-group/providers/Microsoft.Network/virtualNetworks/virtualNetworkName/subnets/subnetName' });
	assert.deepEqual(parseValueDiagnostic('Invalid ARN Value', '"role_arn" (fbt-role-arn) is an invalid ARN: arn: invalid prefix'), { format: 'arn' });
	assert.deepEqual(parseValueDiagnostic('Error', 'invalid value "fbt-member" for member'), { format: 'iam-member' });
	const code = ['resource "azurerm_lb" "x" {', '  sku = "a"', '  frontend_ip_configuration {', '    name = "f"', '  }', '}'];
	assert.equal(argumentPathAt(code, 2), 'sku');
	assert.equal(argumentPathAt(code, 4), 'frontend_ip_configuration.name');
	const subnet = { type: 'string' as const, format: 'arm-id' as const, example: '/subscriptions/1/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/v/subnets/s' };
	assert.equal(formatIssue('/subscriptions/2/resourceGroups/r/providers/Microsoft.Network/virtualNetworks/net/subnets/app', subnet), undefined);
	assert.match(formatIssue('/subscriptions/2/resourceGroups/r/providers/Microsoft.Storage/storageAccounts/x', subnet) ?? '', /Azure resource ID like/);
	assert.equal(formatIssue('azurerm_subnet.app.id', subnet), undefined);
	assert.match(formatIssue('my-role', { type: 'string', format: 'arn' }) ?? '', /ARN/);
	assert.equal(formatIssue('arn:aws:iam::123456789012:role/app', { type: 'string', format: 'arn' }), undefined);
	assert.equal(formatIssue('["user:a@example.com","serviceAccount:b@p.iam.gserviceaccount.com"]', { type: 'list', format: 'iam-member' }), undefined);
	assert.match(formatIssue('["dale"]', { type: 'list', format: 'iam-member' }) ?? '', /user:name@example.com/);
});

test('AWS framework wording: one (and only one), schema-hidden required blocks, Valid Values lists; ids and enums found in the summary', () => {
	assert.deepEqual(parseOneOfDiagnostic('Invalid Attribute Combination', 'No attribute specified when one (and only one) of [host_key_body,host_key_body_wo] is required'), { members: ['host_key_body', 'host_key_body_wo'], exactly: true });
	assert.deepEqual(parseOneOfDiagnostic('Invalid Block', 'Block key_schema must have a configuration value as the provider has marked it as required'), { members: ['key_schema'], exactly: true });
	assert.deepEqual(parseValueDiagnostic('Invalid String Enum Value', 'Path: entity_type Given Value: fbt-entity-type Valid Values: [DOMAIN_UNIT ENVIRONMENT_PROFILE ASSET_TYPE ]'), { options: ['DOMAIN_UNIT', 'ENVIRONMENT_PROFILE', 'ASSET_TYPE'] });
	assert.deepEqual(parseValueDiagnostic('"location" ("europe-west2") doesn\'t match regexp "^global$"', ''), { options: ['global'] });
	assert.deepEqual(parseValueDiagnostic('expected address_family to be one of ["ipv4" "ipv6"], got fbt-address-family', ''), { options: ['ipv4', 'ipv6'] });
	assert.deepEqual(parseValueDiagnostic('parsing "/subscriptions/0/resourceGroups/rg-fbt/providers/Example/items/fbt": parsing the Factory ID: the segment at position 5 didn\'t match. Expected a Factory ID that matched: > /subscriptions/12345678-1234-9876-4563-123456789012/resourceGroups/example-resource-group/providers/Microsoft.DataFactory/factories/factoryName', ''), { format: 'arm-id', example: '/subscriptions/12345678-1234-9876-4563-123456789012/resourceGroups/example-resource-group/providers/Microsoft.DataFactory/factories/factoryName' });
});

test('learnt lists: item values checked per item, blanks dropped, sibling paths expanded', () => {
	assert.deepEqual(parseValueDiagnostic('Invalid value', 'expected time_zone_id to be one of ["" "UTC" "GMT Standard Time"], got fbt'), { options: ['UTC', 'GMT Standard Time'] });
	assert.deepEqual(parseOneOfDiagnostic('Invalid Attribute Combination', 'No attribute specified when one (and only one) of [missing_data_action[0].skip.<.mark_as_anomaly] is required')?.members, ['missing_data_action.mark_as_anomaly', 'missing_data_action.skip']);
});

test('a learnt rule is kept: a second validator wording never swaps it back and forth', () => {
	const into: Record<string, Record<string, import('./providerRules.ts').ValueRule>> = {};
	assert.equal(mergeValue(into, 't', 'id', { format: 'arm-id', example: '/subscriptions/a/resourceGroups/r/providers/X.Y/z/1' }), true);
	assert.equal(mergeValue(into, 't', 'id', { format: 'arm-id', example: '/subscriptions/a/resourceGroups/r/providers/X.Y/other/2' }), false);
	assert.equal(mergeValue(into, 't', 'id', { options: ['a'] }), true);
	assert.equal(mergeValue(into, 't', 'id', { options: ['b'] }), false);
	assert.deepEqual(into.t.id, { format: 'arm-id', example: '/subscriptions/a/resourceGroups/r/providers/X.Y/z/1', options: ['a'] });
});

test('retired resource types: learnt from "Deprecated Resource", hidden from the palette, warned on existing resources', async () => {
	const { retiredMessage, parseRetiredDiagnostic } = await import('./providerRules.ts');
	assert.equal(parseRetiredDiagnostic('Deprecated Resource', 'This resource is deprecated.  Use AWS AppConfig feature flags instead.'), 'This resource is deprecated. Use AWS AppConfig feature flags instead.');
	assert.equal(parseRetiredDiagnostic('Argument is deprecated', 'x'), undefined);
	assert.match(retiredMessage('azurerm_spring_cloud_service') ?? '', /Spring Apps/);
	assert.equal(retiredMessage('azurerm_virtual_network'), undefined);
	const { architectureDiagnostics } = await import('./diagnostics.ts');
	const resource = { id: 'r', kind: 'generic', provider: 'gcp', name: 'reg', region: 'europe-west2', settings: {}, blocks: [], catalogue: { type: 'google_container_registry', label: 'Container Registry', service: 'x', category: 'Compute', icon: '', fields: [] }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } } as unknown as Resource;
	const warnings = architectureDiagnostics({ id: 'a', name: 'a', resources: [resource], connections: [], variables: [] } as never).filter(item => item.severity === 'warning' && /Retired/.test(item.message));
	assert.equal(warnings.length, 1);
});

test('the values a provider accepts reach the form, in the version that is used', () => {
	const type = 'azurerm_servicebus_namespace';
	assert.deepEqual(getDef('azurerm_public_ip')?.attributes.find(item => item.name === 'allocation_method')?.options?.slice().sort(), ['Dynamic', 'Static']);
	const live = (providerVersion: string, typeName = type, name = 'sku', valueType: 'string' | 'number' = 'string') => liveSchemaAttributes({ kind: 'resource', typeName, providerSource: '', providerVersion, description: '', docsUrl: '', exampleHcl: '', attributes: [{ name, path: name, access: 'optional', valueType, description: '' }], blocks: [], outputs: [] })[0];
	const asked = providerValueVersions.azurerm;
	assert.equal(fieldIssue('Fixed', live(asked)), 'Choose a listed value');
	assert.equal(fieldIssue('Standard', live(asked)), undefined);
	// A newer one may take more values, and another major version other ones.
	const newer = live(asked.split('.')[0] + '.9999.0');
	assert.equal(newer.options, undefined);
	assert.ok(newer.suggestions?.includes('Standard'));
	assert.equal(fieldIssue('Fixed', newer), undefined);
	assert.equal(live('1.0.0').suggestions, undefined);
	const minutes = live(asked, 'azurerm_virtual_network', 'flow_timeout_in_minutes', 'number');
	assert.equal(fieldIssue('3', minutes), 'Enter a number from 4 to 30');
	assert.equal(fieldIssue('4', minutes), undefined);
});

test('a list in any case, and limits of numbers and texts', () => {
	const field = { name: 'a', type: 'string' as const, description: '' };
	assert.equal(fieldIssue('authenticate', { ...field, options: ['AUTHENTICATE'], anyCase: true }), undefined);
	assert.equal(fieldIssue('authenticate', { ...field, options: ['AUTHENTICATE'] }), 'Choose a listed value');
	assert.equal(fieldIssue('abcd', { ...field, length: [1, 3] }), 'Enter 1 to 3 characters');
	assert.equal(fieldIssue('var.long_name', { ...field, length: [1, 3] }), undefined);
	assert.equal(fieldIssue('0', { ...field, type: 'number', min: 1 }), 'Enter 1 or more');
	assert.equal(fieldIssue('9', { ...field, type: 'number', max: 8 }), 'Enter 8 or less');
});

test('an image version is not one of two words', () => {
	assert.equal(valueRules('azurerm_shared_image_version').name?.options, undefined);
});
