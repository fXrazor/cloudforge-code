/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanPassword, firstNames, newPassword, parseOpened, parsePreview, parseSaved, passwordProblem, sizeText } from '../src/sharing/packageModel.ts';
import { keepLocalReason, mergeGitignore } from '../src/sharing/shareModel.ts';

const none = { count: 0, names: [] };

test('a made password is strong, different each time and never needs cleaning', () => {
	const made = new Set(Array.from({ length: 200 }, newPassword));
	assert.equal(made.size, 200);
	for (const password of made) {
		assert.match(password, /^([a-hjkmnp-z2-9]{4}-){5}[a-hjkmnp-z2-9]{4}$/);
		assert.equal(cleanPassword(password), password);
		assert.equal(passwordProblem(password), undefined);
	}
});

test('weak passwords are refused, counted the way the service counts', () => {
	assert.equal(passwordProblem('   short one   '), 'short');
	assert.equal(passwordProblem('aaaaaaaaaaaaaaaa'), 'simple');
	assert.equal(passwordProblem('🔑🔒🔐🗝🚪🏠'), 'short'); // twelve UTF-16 units, six characters
	assert.equal(passwordProblem('x'.repeat(1025)), 'long');
	assert.equal(passwordProblem('correct horse battery'), undefined);
	assert.equal(cleanPassword(' Cafe\u0301 ﬁre '), 'Café fire');
});

test('answers of the service are checked before they are shown', () => {
	const preview = { displayName: 'Shop', fileCount: 3, secrets: { count: 5, names: ['a', 'b', 'c', 'd', 'e'] }, values: none, state: none, skipped: none, externalRepositories: none };
	assert.deepEqual(parsePreview(preview), preview);
	assert.equal(parsePreview({ ...preview, state: undefined }), undefined);
	assert.deepEqual(firstNames(preview.secrets), { shown: 'a, b, c', more: 2 });
	assert.ok(parseSaved({ file: 'file:///d%3A/Shop.cfpackage', fileName: 'Shop.cfpackage', sizeBytes: 10, skipped: none }));
	assert.equal(parseSaved({ file: 'https://example.com', fileName: 'x', sizeBytes: 10, skipped: none }), undefined);
	const opened = { displayName: 'Shop', folderName: 'Shop (2)', workspaceFile: 'file:///d%3A/Shop.code-workspace', secretsNotSaved: ['db_password'] };
	assert.deepEqual(parseOpened(opened), opened);
	assert.equal(parseOpened({ ...opened, workspaceFile: 'command:x' }), undefined);
	assert.deepEqual([sizeText(10), sizeText(2048), sizeText(1.5 * 1024 * 1024)], ['1 KB', '2 KB', '1.5 MB']);
});

test('a package never goes to Git with the project', () => {
	assert.ok(keepLocalReason('Shop.cfpackage'));
	assert.ok(mergeGitignore(undefined).includes('\n*.cfpackage\n'));
});
