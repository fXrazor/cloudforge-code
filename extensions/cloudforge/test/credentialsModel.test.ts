/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseSshKey, samePublicKey, sshScriptCommand } from '../src/credentialsModel.ts';

const publicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEdRmj7LnglOhpaMZ5hMGpV+o7bBYaeY9j9l8/41ywU6 web_vm';

test('the key script command accepts a name and nothing that could change the command', () => {
	assert.equal(sshScriptCommand('web_vm', false, 'win32'), 'powershell -ExecutionPolicy Bypass -File scripts\\cloudforge-secrets.ps1 key web_vm');
	assert.equal(sshScriptCommand('web_vm', true, 'win32'), 'powershell -ExecutionPolicy Bypass -File scripts\\cloudforge-secrets.ps1 key web_vm -Rsa');
	assert.equal(sshScriptCommand('web_vm', true, 'linux'), 'bash scripts/cloudforge-secrets.sh key web_vm --rsa');
	for (const name of ['', 'my server', 'web_vm; calc', '../key', 'TF_VAR_key', '-Rsa']) {
		assert.equal(sshScriptCommand(name, false, 'win32'), undefined, name);
	}
});

test('only the public fields of a new SSH key are taken over', () => {
	const key = { secretId: 'sec_1', name: 'web_vm', algorithm: 'ed25519', publicKey, created: true };
	assert.deepEqual(parseSshKey({ key: { ...key, privateKey: 'x', fingerprint: 'SHA256:x' } }), key);
	assert.equal(parseSshKey({ key: { ...key, publicKey: '-----BEGIN OPENSSH PRIVATE KEY-----' } }), undefined);
	assert.equal(parseSshKey({ key: { ...key, algorithm: 'dsa' } }), undefined);
	assert.equal(parseSshKey(undefined), undefined);
	assert.ok(samePublicKey(publicKey, publicKey.replace('web_vm', 'other@pc') + '\n'));
	assert.ok(!samePublicKey(publicKey, publicKey.replace('AAAAC3', 'AAAAC4')));
});

const canRun = process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v bash && command -v ssh-keygen']).status === 0;

test('the project script never prints a private key or password, and keeps the key outside the project', { skip: canRun ? false : 'needs bash and ssh-keygen' }, () => {
	const root = mkdtempSync(join(tmpdir(), 'cloudforge-script-'));
	try {
		const project = join(root, 'my project');
		const home = join(root, 'home');
		mkdirSync(join(project, 'scripts'), { recursive: true });
		mkdirSync(home);
		cpSync(new URL('../resources/scripts/cloudforge-secrets.sh', import.meta.url), join(project, 'scripts', 'cloudforge-secrets.sh'));
		const run = (...args: string[]) => spawnSync('bash', ['scripts/cloudforge-secrets.sh', ...args], { cwd: project, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });

		const made = run('key', 'web_vm');
		assert.equal(made.status, 0, made.stderr);
		const file = join(home, '.ssh', 'cloudforge_web_vm');
		assert.equal(statSync(file).mode & 0o077, 0);
		const shared = readFileSync(join(project, 'ssh-public-keys', 'web_vm.pub'), 'utf8');
		assert.ok(samePublicKey(execFileSync('ssh-keygen', ['-y', '-P', '', '-f', file], { encoding: 'utf8' }), shared));
		const secret = readFileSync(file, 'utf8');
		assert.doesNotMatch(made.stdout, /PRIVATE KEY/);
		assert.ok(!secret.split('\n').slice(1, -2).some(line => made.stdout.includes(line)));

		assert.match(run('key', 'web_vm').stdout, /has not changed/);
		assert.equal(readFileSync(file, 'utf8'), secret);
		for (const name of ['../web', 'a;b', '', '-f']) { assert.equal(run('key', name).status, 1, name); }
		assert.ok(!existsSync(join(home, 'web')));

		// Without a clipboard there is no password, rather than one in the terminal.
		const password = run('password');
		assert.equal(password.status, 1);
		assert.equal(password.stdout, '');
	} finally { rmSync(root, { recursive: true, force: true }); }
});
