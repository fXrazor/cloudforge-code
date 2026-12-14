/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAutoLoadedVarFile, varFileChoices } from '../src/deploy/varFileChoice.ts';

test('auto-loaded variables files are never offered', () => {
	assert.equal(isAutoLoadedVarFile('terraform.tfvars'), true);
	assert.equal(isAutoLoadedVarFile('Terraform.tfvars.json'), true);
	assert.equal(isAutoLoadedVarFile('prod.auto.tfvars'), true);
	assert.equal(isAutoLoadedVarFile('prod.tfvars'), false);
	assert.deepEqual(varFileChoices(['terraform.tfvars', 'dev.auto.tfvars'], undefined), []);
});

test('choices put "none" first, then files by name, without unsafe names', () => {
	const choices = varFileChoices(['prod.tfvars', 'dev.tfvars.json', '.hidden.tfvars', 'notes.txt', 'dev.tfvars.json'], undefined);
	assert.deepEqual(choices.map(choice => choice.file), [undefined, 'dev.tfvars.json', 'prod.tfvars']);
	assert.deepEqual(choices.map(choice => choice.picked), [true, false, false]);
});

test('the last file used is preselected only while it still exists', () => {
	assert.deepEqual(varFileChoices(['dev.tfvars', 'prod.tfvars'], 'prod.tfvars').map(choice => choice.picked), [false, false, true]);
	assert.deepEqual(varFileChoices(['dev.tfvars'], 'prod.tfvars').map(choice => choice.picked), [true, false]);
});
