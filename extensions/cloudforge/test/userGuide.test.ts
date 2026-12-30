/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const folder = join(import.meta.dirname, '../../../docs/cloudforge/user-guide');
const guides = readdirSync(folder).filter(name => name.endsWith('.md'));
const links = (name: string) => [...readFileSync(join(folder, name), 'utf8').matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)].map(match => match[1]);

test('the index names every guide, so the documentation hub can start from it', () => {
	const named = links('README.md');
	assert.deepEqual(guides.filter(name => name !== 'README.md' && !named.includes(name)), []);
});

test('links between the guides lead to a file', () => {
	assert.deepEqual(guides.flatMap(name => links(name).filter(link => !existsSync(join(folder, link))).map(link => `${name}: ${link}`)), []);
});
