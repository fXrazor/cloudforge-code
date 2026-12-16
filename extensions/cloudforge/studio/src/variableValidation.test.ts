/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validationCondition, validationFailure, validationRuleIssue, validationBlocks } from './variableValidation.ts';
import { variableBlock } from './projectFiles.ts';
import { importVariableDraft, variableDeclarations } from './variables.ts';

test('presets become Terraform conditions', () => {
	assert.equal(validationCondition({ kind: 'allowed', values: ['uksouth', 'ukwest'] }, 'location'), 'contains(["uksouth", "ukwest"], var.location)');
	assert.equal(validationCondition({ kind: 'length', min: 3, max: 24 }, 'name'), 'length(var.name) >= 3 && length(var.name) <= 24');
	assert.equal(validationCondition({ kind: 'range', min: 1 }, 'count', 'number'), 'var.count >= 1');
	assert.equal(validationCondition({ kind: 'allowed', values: ['1', '3'] }, 'zones', 'number'), 'contains([1, 3], var.zones)');
	assert.equal(validationCondition({ kind: 'pattern', regex: '[a-z]+' }, 'p'), 'can(regex("^(?:[a-z]+)$", var.p))');
});

test('rule problems and literal checks', () => {
	assert.ok(validationRuleIssue({ kind: 'length' }));
	assert.ok(validationRuleIssue({ kind: 'range', min: 5, max: 1 }));
	assert.ok(validationRuleIssue({ kind: 'pattern', regex: '(' }));
	assert.ok(validationRuleIssue({ kind: 'custom', condition: 'true', message: 'x' }));
	assert.equal(validationFailure([{ kind: 'allowed', values: ['a'] }], 'v', 'a'), undefined);
	assert.match(validationFailure([{ kind: 'allowed', values: ['a'] }], 'v', 'b')!, /one of: a/);
	assert.ok(validationFailure([{ kind: 'length', max: 2 }], 'v', 'abc'));
	assert.equal(validationBlocks([{ kind: 'length' }], 'v', 'string').length, 0, 'incomplete rules are not written');
});

test('variable blocks write nullable, ephemeral and validation, and import reads them back', () => {
	const variable = { id: '1', name: 'location', type: 'string' as const, description: '', sensitive: false, defaultValue: 'uksouth', nullable: false, ephemeral: false, validations: [{ kind: 'allowed' as const, values: ['uksouth', 'ukwest'] }] };
	const block = variableBlock(variable);
	assert.match(block, /nullable    = false/);
	assert.match(block, /validation \{\n    condition     = contains\(\["uksouth", "ukwest"\], var.location\)/);
	assert.match(variableDeclarations([variable]), /nullable = false/);
	const [imported] = importVariableDraft(block, [], 'tf');
	assert.equal(imported.nullable, false);
	assert.equal(imported.validations?.[0].kind, 'custom');
	assert.equal(imported.defaultValue, 'uksouth');
	const secretBlock = variableBlock({ ...variable, sensitive: true, defaultValue: 'never-emit' });
	assert.doesNotMatch(secretBlock, /never-emit/);
	assert.doesNotMatch(secretBlock, /\bdefault\b/);
});
