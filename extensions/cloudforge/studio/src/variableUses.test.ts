/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHistory, historyReducer } from './model.ts';
import { sampleArchitecture } from './fixture.ts';
import { isSensitiveExpression, isSensitiveProperty, variableUses, type VariableDefinition } from './variables.ts';
import { terraformCode } from './terraformProjection.ts';
import type { LiveSchemaMap } from './liveSchema.ts';

test('mixed list variable uses protect deletion and rename until entries are removed, including object leaves', () => {
	const architecture = sampleArchitecture();
	const scalar: VariableDefinition = { id: 'list-input', name: 'extra_nic_id', type: 'string', description: '', sensitive: false };
	const object: VariableDefinition = { id: 'object-input', name: 'network_config', type: 'object', defaultValue: { nic: 'qa-nic' }, description: '', sensitive: false };
	architecture.variables = [scalar, object];
	const target = { kind: 'setting' as const, name: 'network_interface_ids' };
	let history = historyReducer(createHistory(architecture), { type: 'setListEntries', id: 'vm', target, items: [
		{ kind: 'ref', resourceId: 'nic', attribute: 'id' }, { kind: 'variable', variableId: scalar.id },
		{ kind: 'variable', variableId: scalar.id }, { kind: 'variable', variableId: object.id, path: ['nic'] },
	] });
	for (const variable of [scalar, object]) {
		assert.deepEqual([...variableUses(history.present).get(variable.name) ?? []], ['vm'], 'one resource use even with repeated entries');
		assert.equal(historyReducer(history, { type: 'deleteVariable', id: variable.id }), history, 'used variable cannot be deleted');
		assert.equal(historyReducer(history, { type: 'saveVariable', variable: { ...variable, name: variable.name + '_renamed' } }), history, 'used variable cannot be renamed');
	}
	history = historyReducer(history, { type: 'setListEntries', id: 'vm', target, items: [{ kind: 'ref', resourceId: 'nic', attribute: 'id' }] });
	assert.equal(variableUses(history.present).has(scalar.name), false);
	assert.equal(variableUses(history.present).has(object.name), false);
	const removed = historyReducer(history, { type: 'deleteVariable', id: scalar.id });
	assert.equal(removed.present.variables?.some(variable => variable.id === scalar.id), false, 'unreferenced variable can be deleted');
	history = historyReducer(historyReducer(removed, { type: 'undo' }), { type: 'undo' });
	assert.deepEqual([...variableUses(history.present).get(scalar.name) ?? []], ['vm'], 'Undo restores usage protection');
	assert.equal(historyReducer(history, { type: 'deleteVariable', id: scalar.id }), history);
});

test('isSensitiveProperty matches unanchored secret patterns while excluding public and flag fields', () => {
	for (const name of [
		'admin_password', 'password_wo', 'db_passwd', 'client_secret', 'secret_value',
		'auth_token', 'private_key', 'private key', 'tls_private_key_pem',
		'access_key', 'access key', 'api_key', 'api key', 'primary_connection_string',
		'sas_token', 'sas_url', 'ssh_passphrase', 'primary_shared_key', 'customer_raw_key', 'custom_data',
	]) {
		assert.equal(isSensitiveProperty(name), true, `expected ${name} to be sensitive`);
	}
	for (const name of [
		'public_key', 'ssh_public_key', 'key_vault_id', 'secret_id', 'key_vault_secret_id',
		'token_ttl', 'password_authentication_enabled', 'disable_password_authentication',
		'enable_secret_sync', 'enable_password_login', 'token_rotation_enabled',
	]) {
		assert.equal(isSensitiveProperty(name), false, `expected ${name} not to be sensitive`);
	}
	assert.equal(isSensitiveProperty('custom_opaque_field', true), true, 'declared sensitive always wins');
});

test('isSensitiveExpression allows Terraform references and rejects plaintext literals', () => {
	for (const expr of [
		'var.admin_password',
		'var.db.password',
		'local.db_secret',
		'data.azurerm_key_vault_secret.db.value',
		'azurerm_key_vault_secret.db.value',
	]) {
		assert.equal(isSensitiveExpression(expr), true, `expected ${expr} to be allowed`);
	}
	for (const literal of ['', 'hunter2', 'P@ssw0rd!', 'var.', 'data.only_two']) {
		assert.equal(isSensitiveExpression(literal), false, `expected ${literal} to be rejected`);
	}
});

test('terraformProjection consults liveSchemas for sensitive attributes and preserves valid sensitive expressions', () => {
	const architecture = sampleArchitecture();
	architecture.resources[0] = {
		...architecture.resources[0],
		kind: 'compute',
		settings: {
			opaque_provider_credential: 'plaintext-from-old-state',
			admin_password: 'data.azurerm_key_vault_secret.vm.value',
		},
	};
	const liveSchemas: LiveSchemaMap = {
		azurerm_linux_virtual_machine: {
			kind: 'resource',
			typeName: 'azurerm_linux_virtual_machine',
			providerSource: 'hashicorp/azurerm',
			providerVersion: '4.0.0',
			description: '',
			docsUrl: '',
			exampleHcl: '',
			attributes: [
				{ name: 'opaque_provider_credential', path: 'opaque_provider_credential', access: 'optional', valueType: 'string', description: '', sensitive: true },
			],
			blocks: [],
			outputs: [],
		},
	};
	const code = terraformCode(architecture, architecture.resources[0].id, undefined, liveSchemas);
	assert.ok(!code.includes('plaintext-from-old-state'), 'liveSchema sensitive attribute must never emit plaintext');
	assert.match(code, /opaque_provider_credential\s*=\s*var\./);
	assert.match(code, /admin_password\s*=\s*data\.azurerm_key_vault_secret\.vm\.value/);
});

test('deleting a used variable with inline replaces its uses with the value', () => {
	const architecture = sampleArchitecture();
	const variable: VariableDefinition = { id: 'loc', name: 'loc', type: 'string', defaultValue: 'uksouth', description: '', sensitive: false };
	architecture.variables = [variable];
	const vm = architecture.resources.find(item => item.id === 'vm')!;
	vm.region = 'var.loc'; vm.settings = { ...vm.settings, computer_name: 'vm-${var.loc}' };
	const history = createHistory(architecture);
	assert.ok(variableUses(history.present).has('loc'));
	const after = historyReducer(history, { type: 'deleteVariable', id: 'loc', inline: true }).present;
	assert.equal(after.variables?.length, 0);
	const changed = after.resources.find(item => item.id === 'vm')!;
	assert.equal(changed.region, 'uksouth');
	assert.equal(changed.settings.computer_name, 'vm-uksouth');
	assert.equal(variableUses(after).has('loc'), false);
});

test('inlining a deleted variable never writes sensitive values and respects hyphenated names', () => {
	const architecture = sampleArchitecture();
	const secretVar: VariableDefinition = { id: 'db', name: 'db', type: 'string', defaultValue: 's3cr3t!', description: '', sensitive: true };
	architecture.variables = [secretVar];
	const vm = architecture.resources.find(item => item.id === 'vm')!;
	vm.settings = { ...vm.settings, admin_password: 'var.db', computer_name: 'var.db-name' };
	const after = historyReducer(createHistory(architecture), { type: 'deleteVariable', id: 'db', inline: true }).present;
	const changed = after.resources.find(item => item.id === 'vm')!;
	assert.equal(changed.settings.admin_password, '');
	assert.equal(changed.settings.computer_name, 'var.db-name');
});
