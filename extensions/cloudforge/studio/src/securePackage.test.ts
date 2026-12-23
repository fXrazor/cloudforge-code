/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { docLimit } from './elementDocs.ts';
import { fitPage, isPackedDocument, newPassword, openPackedDocument, packDocument, passwordProblem, type PackedDocument } from './securePackage.ts';

const document: PackedDocument = { title: 'Payments platform', made: '2026-12-23', pages: [
	{ ref: 'azurerm_key_vault.main', title: 'Vault', type: 'Key vault', kind: 'runbook', body: '## Steps\n- [ ] Rotate, see [Why](#why)\n\npassword: hunter2hunter2' },
	{ ref: 'why', title: 'Why one region', type: 'Decision', kind: 'adr', body: 'Because.' }] };
const password = 'correct horse battery';
const file = await packDocument(document, { html: '<p>secret page</p>', picture: '<svg/>' }, password);

test('an encrypted document shows nothing without the password', () => {
	for (const word of ['Payments', 'Vault', 'hunter2', 'Why one region', 'secret page', password, 'azurerm']) { assert.ok(!file.includes(word), word); }
	assert.ok(isPackedDocument(file)); assert.ok(!isPackedDocument('<html></html>'));
	const policy = /Content-Security-Policy" content="([^"]+)"/.exec(file)![1]; assert.match(policy, /default-src 'none'; script-src 'sha256-[A-Za-z0-9+/=]{44}';/); assert.ok(!/https?:|connect-src/.test(policy));
});

test('the script that runs is the one the policy names', async () => {
	const script = /<script>([\s\S]+?)<\/script>/.exec(file)![1]; const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
	assert.ok(file.includes(`'sha256-${btoa(String.fromCharCode(...digest))}'`));
});

test('the password opens it, also with stray spaces, and another one does not', async () => {
	assert.deepEqual(await openPackedDocument(file, ` ${password}\n`), document);
	assert.deepEqual(await openPackedDocument(file, password + '!'), { problem: 'That password does not open this document, or the file was changed.' });
	assert.ok('problem' in await openPackedDocument('<p>not one</p>', password));
});

test('a changed file does not open, and neither does one with a weakened header', async () => {
	const held = /<script type="application\/json" id="cloudforge-document">([^<]+)</.exec(file)![1]; const pack = JSON.parse(held);
	const data = pack.data[40] === 'A' ? 'B' : 'A'; const changed = { ...pack, data: pack.data.slice(0, 40) + data + pack.data.slice(41) };
	assert.ok('problem' in await openPackedDocument(file.replace(held, JSON.stringify(changed)), password));
	assert.match((await openPackedDocument(file.replace(held, JSON.stringify({ ...pack, kdf: { ...pack.kdf, iterations: 1000 } })), password) as { problem: string }).problem, /not an encrypted/);
	assert.ok('problem' in await openPackedDocument(file.replace(held, JSON.stringify({ ...pack, kdf: { ...pack.kdf, iterations: 700_000 } })), password));
});

test('two files of the same document share no salt or ciphertext', async () => {
	const read = (text: string) => JSON.parse(/id="cloudforge-document">([^<]+)</.exec(text)![1]); const one = read(file); const two = read(await packDocument(document, { html: '' }, password));
	assert.notEqual(one.kdf.salt, two.kdf.salt); assert.notEqual(one.cipher.iv, two.cipher.iv); assert.notEqual(one.data.slice(0, 40), two.data.slice(0, 40));
});

test('pages that CloudForge cannot hold are dropped, and nothing but pages comes in', async () => {
	const odd = { ...document, extra: 'x', pages: [...document.pages, { ref: 'bad ref)', title: 'x', type: '', kind: 'note', body: 'x' }, { ref: 'long', title: 'x', type: '', kind: 'note', body: 'x'.repeat(docLimit + 1) }, { ref: 'k', title: 'x', type: '', kind: 'nonsense', body: 'x' }] } as unknown as PackedDocument;
	assert.deepEqual(await openPackedDocument(await packDocument(odd, { html: '<script>1</script>' }, password), password), document);
	assert.ok(fitPage('line\n'.repeat(docLimit)).length <= docLimit); assert.equal(fitPage('short'), 'short');
});

test('made-up passwords are strong and easy to read; weak ones are refused', async () => {
	const made = new Set(Array.from({ length: 50 }, newPassword)); assert.equal(made.size, 50);
	for (const word of made) { assert.match(word, /^(?:[a-hj-km-np-z2-9]{4}-){5}[a-hj-km-np-z2-9]{4}$/); assert.equal(passwordProblem(word), undefined); }
	assert.ok(passwordProblem('short')); assert.ok(passwordProblem('aaaaaaaaaaaaaaaa')); await assert.rejects(packDocument(document, { html: '' }, 'short'));
});
