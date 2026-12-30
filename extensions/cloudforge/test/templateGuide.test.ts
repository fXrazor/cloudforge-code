/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTemplateLearning } from '../src/learning/templateLearning.ts';
import type { TemplateDetails } from '../src/templates/model.ts';
import type { ParameterField } from '../src/templates/parameters.ts';
import { templateGuide } from '../src/templates/templateGuide.ts';

const learning = parseTemplateLearning({
	schemaVersion: 1, notes: { 'azurerm_storage_account.main': 'Keeps the files.' }, prerequisites: ['A resource group'], permissions: ['Contributor'],
	security: ['Turn public access off'], afterDeploy: ['Check: upload a file.'], cleanup: 'Run a destroy plan.', estimate: { deployMinutes: 3, costExposure: 'low', estimatedAt: '2026-12-24' },
	links: [{ title: 'Storage [accounts]', url: 'https://learn.microsoft.com/azure/storage/', checkedAt: '2026-12-24' }], exercises: [{ title: 'Upload', detail: 'Put a file in it.' }],
});
const details = (categories: readonly string[], notes = learning) => ({ summary: { name: 'Storage', summary: 'A storage\n# account.', providers: ['azure'], categories }, learning: notes, references: [] }) as unknown as TemplateDetails;
const field = (name: string, more: Partial<ParameterField> = {}): ParameterField => ({ name, title: name, kind: 'string', required: false, hasDefault: true, defaultText: '"x"', ...more });
const FIELDS = [field('account_name', { required: true, hasDefault: false, defaultText: '' }), field('project_id', { skip: 'cloudAccount', hasDefault: false, defaultText: '' }), field('db_password', { skip: 'sensitive', defaultText: 'hunter2' }), field('location', { defaultText: 'uksouth', description: 'Where | when' })];

test('a guide says what to do before, during and after a deployment', () => {
	const guide = templateGuide(details(['storage']), FIELDS, { architecture: 'Shop', filled: new Set(['account_name', 'location', 'db_password']) })!;
	assert.equal(guide.title, 'Deploy Shop'); assert.equal(guide.service, 'Shop');
	assert.deepEqual(guide.body.match(/^## .*/gm), ['## 1. What you need first', '## 2. Fill in the values', '## 3. Deploy', '## 4. Finish and check', '## Keep it safe', '## Remove it', '## What each part does', '## Official pages']);
	assert.match(guide.body, /^A storage # account\. Deploying takes about 3 minutes/, 'package text stays on its own line');
	assert.match(guide.body, /- \[x\] \*\*account_name\*\*/, 'what was filled in is ticked');
	assert.match(guide.body, /- \[ \] \*\*project_id\*\*/);
	assert.match(guide.body, /- \[ \] \*\*db_password\*\*.*Never write it in a file/); assert.doesNotMatch(guide.body, /hunter2/, 'no secret in a page');
	assert.match(guide.body, /\| location \(`location`\) \| Your own value \| Where \\\| when \|/);
	assert.match(guide.body, /- \[ \] Check: upload a file\./);
	assert.match(guide.body, /\[azurerm_storage_account\.main\]\(#azurerm_storage_account\.main\): Keeps the files\./);
	assert.match(guide.body, /\[Storage accounts\]\(https:/); assert.match(guide.body, /on 2026-12-24/);
});

test('a template added to an architecture gets a guide of its own, with the renamed addresses', () => {
	const guide = templateGuide(details(['storage']), FIELDS, { architecture: 'Shop', renamed: new Map([['azurerm_storage_account.main', 'azurerm_storage_account.main_2']]) })!;
	assert.equal(guide.title, 'Deploy Storage in Shop'); assert.match(guide.body, /\(#azurerm_storage_account\.main_2\)/);
});

test('a lab has its exercises, and the library shows addresses without links', () => {
	const { title, body } = templateGuide(details(['fundamentals']), [])!;
	assert.equal(title, 'Deploy Storage'); assert.match(body, /## 4\. Try it\n- \[ \] \*\*Upload\*\* Put a file in it\./);
	assert.match(body, /Every value has a default/); assert.doesNotMatch(body, /\]\(#/);
	assert.equal(templateGuide({ ...details([]), learning: undefined } as TemplateDetails, []), undefined, 'without notes there is no guide');
});
