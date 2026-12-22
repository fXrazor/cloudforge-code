/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { cellText, deployedWithoutFile, environmentFile, environmentFiles, environmentStatus, environmentTable, missingIn, ownValues, sharedSource } from './environments.ts';
import type { InputFile } from './inputFiles.ts';
import type { VariableDefinition } from './variables.ts';

const file = (name: string, names: string[], autoLoaded = false): InputFile => ({ file: name, names, autoLoaded, revision: 'a' });
const variable = (name: string, more: Partial<VariableDefinition> = {}): VariableDefinition => ({ id: name, name, type: 'string', description: '', sensitive: false, ...more });
const files = [file('prod.tfvars', ['size', 'count']), file('dev.tfvars', ['size']), file('terraform.tfvars', ['region'], true), file('z.auto.tfvars', ['region'], true)];
const variables = [variable('size'), variable('region'), variable('count', { type: 'number', defaultValue: 1 }), variable('owner'), variable('admin_password', { sensitive: true }), variable('tags', { type: 'object' })];
const values = { 'prod.tfvars': { size: 'large', count: 3 }, 'dev.tfvars': { size: 'small' }, 'z.auto.tfvars': { region: 'uksouth' } };
const columns = environmentFiles(files); const rows = environmentTable(variables, files, values, columns); const row = (name: string) => rows.find(item => item.variable.name === name)!;

test('each environment shows its own value, else the shared one, else the default', () => {
	assert.deepEqual(columns, ['dev.tfvars', 'prod.tfvars']);
	assert.equal(cellText(row('size').cells['prod.tfvars']), 'large'); assert.equal(row('size').differs, true);
	assert.deepEqual(row('region').cells['dev.tfvars'], { from: 'shared', file: 'z.auto.tfvars', value: 'uksouth' }); assert.equal(row('region').differs, false);
	assert.deepEqual(row('count').cells['dev.tfvars'], { from: 'default', value: 1 }); assert.equal(cellText(row('count').cells['prod.tfvars']), '3');
	assert.equal(sharedSource(files, 'size'), undefined);
});

test('missing values are found, secrets are locked and never counted or copied', () => {
	assert.deepEqual(missingIn(rows, 'dev.tfvars'), ['owner', 'tags']); assert.equal(row('admin_password').locked, 'secret'); assert.equal(row('tags').locked, 'complex');
	assert.deepEqual(ownValues(rows, 'prod.tfvars'), { size: 'large', count: 3 });
});

test('a value Studio could not read is said to be in code, not shown as empty', () => {
	assert.equal(cellText(environmentTable([variable('size')], files, {}, columns)[0].cells['dev.tfvars']), 'Set in code');
});

test('a new environment gets a safe file name', () => {
	assert.deepEqual(environmentFile(' Pre prod ', columns), { file: 'Pre-prod.tfvars' });
	for (const bad of ['', '../x', 'terraform', 'x.auto', 'Dev', '.hidden', 'a/b']) { assert.ok('problem' in environmentFile(bad, columns), bad); }
});

test('each environment shows what is in its own state, and an older shared deployment waits for an answer', () => {
	const shared = { workspace: 'default', resources: 3, environment: null };
	const undecided = { shared, environments: [{ name: 'dev', workspace: 'dev', hasFile: true, resources: 0, undecided: true }] };
	assert.deepEqual(environmentStatus(undecided, 'dev.tfvars'), { undecided: true, resources: 0 });
	const decided = { shared: { ...shared, environment: 'dev' }, environments: [{ name: 'dev', workspace: 'default', hasFile: true, resources: 3, undecided: false }, { name: 'old', workspace: 'old', hasFile: false, resources: 2, undecided: false }] };
	assert.deepEqual(environmentStatus(decided, 'dev.tfvars'), { undecided: false, resources: 3 });
	assert.deepEqual(environmentStatus(decided, 'prod.tfvars'), { undecided: false, resources: 0 });
	assert.deepEqual(deployedWithoutFile(decided).map(item => item.name), ['old']);
	assert.equal(environmentStatus(null, 'dev.tfvars'), undefined); assert.equal(environmentStatus(undefined, 'dev.tfvars'), undefined);
	assert.ok('problem' in environmentFile('default', []), 'default is the shared state in Terraform');
});
