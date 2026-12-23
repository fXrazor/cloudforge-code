/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { toEditorLinks } from '../../../src/documents/pageModel.ts';
import { pageDocument, pageMarkdown } from '../pageEditor/pageSchema.ts';
import { keepSource } from './keepSource.ts';

const shown = (source: string) => pageMarkdown(pageDocument(toEditorLinks(source)));
const page = `# Restore the database

* Check the [[Dashboard|metrics]]
* See ![the plan](./assets/plan one.png "Plan")
+ Then

<!-- kept: a comment for another tool -->
Text that is
hard-wrapped, with a footnote[^1].


| A|B |
|--|:-:|
|1 | 2|

1. Run
   \`\`\`sh
   az login
     --use-device-code
   \`\`\`
2. Wait

[^1]: The footnote.`;

test('opening a page changes nothing in the file', () => { assert.equal(keepSource(page, shown(page)), page); });
test('an edit writes only its own block anew', () => {
	const edited = shown(page).replace('hard-wrapped', 'rewritten'); assert.notEqual(edited, shown(page));
	// The extra empty line after the paragraph goes with it.
	assert.equal(keepSource(page, edited), page.replace('hard-wrapped', 'rewritten').replace('\n\n\n', '\n\n'));
	assert.equal(keepSource(page, shown(page) + '\n\nSee [Backups](#wiki/Backups) too.'), page + '\n\nSee [[Backups]] too.');
	assert.equal(keepSource(page, 'New first line.\n\n' + shown(page)), 'New first line.\n\n' + page);
});
test('a block that is deleted or moved takes nothing else with it', () => {
	const table = /\| A [\s\S]*?\| 1 \| 2 \|\n\n/.exec(shown(page))![0]; assert.equal(keepSource(page, shown(page).replace(table, '')), page.replace(/\n\n\n\| A[\s\S]*?2\|\n/, '\n'));
	const code = keepSource(page, shown(page).replace('2. Wait', '2. Wait an hour')); assert.match(code, /1\. Run\n {3}```sh\n {3}az login\n {5}--use-device-code\n {3}```\n/); assert.match(code, /2\. Wait an hour/); assert.match(code, /\* Check the \[\[Dashboard\|metrics\]\]\n/);
});
test('an empty page and a page made empty', () => { assert.equal(keepSource('', '# New'), '# New'); assert.equal(keepSource('# Old', ''), ''); assert.equal(keepSource('', ''), ''); });
