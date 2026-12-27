/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { Script } from 'node:vm';
import { buildRestoreCenterHtml } from '../src/history/restoreCenterPage.ts';

const html = buildRestoreCenterHtml('nonce', 'csp:');
const script = html.slice(html.lastIndexOf('<script nonce="nonce">') + 22, html.lastIndexOf('</script>'));

test('the page script parses and never builds HTML from text', () => {
	assert.doesNotThrow(() => new Script(script));
	assert.doesNotMatch(script, /innerHTML|insertAdjacentHTML|document\.write|\beval\(/);
});

test('every element the script asks for by id is on the page', () => {
	const ids = new Set([...html.matchAll(/ id="([\w-]+)"/g)].map(match => match[1]));
	for (const [, id] of script.matchAll(/\$\('([\w-]+)'\)/g)) {
		assert.ok(ids.has(id), id);
	}
});

test('the page has no inline style or handler, which its policy would block', () => {
	const markup = html.slice(html.indexOf('<body>'), html.lastIndexOf('<script'));
	assert.doesNotMatch(markup, /\sstyle=|\son\w+=/);
});
