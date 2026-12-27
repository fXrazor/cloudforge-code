import assert from 'node:assert/strict';
import test from 'node:test';
import { credentialField, publicKeyIn, sshKeyName, withGcpSshKey } from './localCredentials.ts';

const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEdRmj7LnglOhpaMZ5hMGpV+o7bBYaeY9j9l8/41ywU6 web_vm';

test('a key is offered where the clouds take a public key, and RSA where they ask for it', () => {
	assert.deepEqual(credentialField('azurerm_linux_virtual_machine', 'admin_ssh_key.0.public_key'), { kind: 'sshKey', algorithm: 'ed25519', format: 'openssh' });
	assert.deepEqual(credentialField('azurerm_ssh_public_key', 'public_key'), { kind: 'sshKey', algorithm: 'rsa4096', format: 'openssh' });
	assert.deepEqual(credentialField('aws_key_pair', 'public_key'), { kind: 'sshKey', algorithm: 'ed25519', format: 'openssh' });
	assert.deepEqual(credentialField('google_compute_instance', 'metadata'), { kind: 'sshKey', algorithm: 'ed25519', format: 'gcpMetadata' });
	assert.equal(credentialField('google_storage_bucket', 'metadata'), undefined);
	assert.equal(credentialField('constructor', 'public_key'), undefined);
});

test('a password is offered for passwords only', () => {
	for (const [type, path] of [['azurerm_windows_virtual_machine', 'admin_password'], ['aws_db_instance', 'password'], ['aws_db_instance', 'password_wo'], ['google_sql_user', 'password'], ['azurerm_mssql_server', 'administrator_login_password'], ['azurerm_kubernetes_cluster', 'windows_profile.admin_password']]) {
		assert.deepEqual(credentialField(type, path), { kind: 'password' }, type + '.' + path);
	}
	for (const [type, path] of [['aws_db_instance', 'password_wo_version'], ['azurerm_linux_virtual_machine', 'disable_password_authentication'], ['azurerm_key_vault_secret', 'value'], ['aws_db_instance', 'manage_master_user_password_id']]) {
		assert.equal(credentialField(type, path), undefined, type + '.' + path);
	}
});

test('key names are ones the service accepts', () => {
	assert.equal(sshKeyName('web-vm', 'ed25519'), 'web-vm');
	assert.equal(sshKeyName('web-vm', 'rsa4096'), 'web-vm_rsa');
	assert.equal(sshKeyName('../../2 web vm', 'ed25519'), '_2_web_vm');
	for (const name of ['', '123', '../..', 'x'.repeat(200), 'TF_VAR_', 'é']) {
		for (const algorithm of ['ed25519', 'rsa4096'] as const) { assert.match(sshKeyName(name, algorithm), /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/, name); }
	}
});

test('Google Cloud metadata keeps its other entries and keys', () => {
	const first = withGcpSshKey('{"startup":"x"}', 'dale', key)!;
	assert.deepEqual(JSON.parse(first), { startup: 'x', 'ssh-keys': 'dale:' + key });
	assert.equal(withGcpSshKey(first, 'dale', key), first);
	assert.deepEqual(JSON.parse(withGcpSshKey(first, 'ops', key)!)['ssh-keys'].split('\n'), ['dale:' + key, 'ops:' + key]);
	assert.equal(publicKeyIn(first, 'gcpMetadata'), key);
	assert.equal(withGcpSshKey('', 'Dale Smith', key), undefined);
	assert.equal(withGcpSshKey('var.metadata', 'dale', key), undefined);
	assert.equal(withGcpSshKey('{"ssh-keys":["x"]}', 'dale', key), undefined);
});

test('only a whole public key counts as one', () => {
	assert.equal(publicKeyIn(' ' + key + '\n', 'openssh'), key);
	assert.equal(publicKeyIn('var.public_key', 'openssh'), undefined);
	assert.equal(publicKeyIn(key + '\n-----BEGIN OPENSSH PRIVATE KEY-----', 'openssh'), undefined);
	assert.equal(publicKeyIn('', 'gcpMetadata'), undefined);
});
