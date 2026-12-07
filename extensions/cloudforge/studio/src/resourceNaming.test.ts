/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifierFromName, namePatch } from './resourceNaming.ts';
import type { Architecture, Resource } from './model.ts';

function resource(id: string, name: string, terraformName?: string): Resource {
	return { id, kind: 'group', provider: 'azure', name, ...(terraformName ? { terraformName } : {}) } as unknown as Resource;
}

test('derives a valid identifier from a name', () => {
	assert.equal(identifierFromName('rg-cloudforge-test'), 'rg-cloudforge-test');
	assert.equal(identifierFromName('My group 1'), 'My_group_1');
	assert.equal(identifierFromName('1st'), '_1st');
	assert.equal(identifierFromName('  '), 'resource');
});

test('an unsaved resource identifier follows its name and stays unique', () => {
	const a = resource('a', 'new-group-1');
	const b = resource('b', 'other', 'rg-prod');
	const architecture = { resources: [a, b] } as unknown as Architecture;
	assert.deepEqual(namePatch(a, 'rg-prod', architecture, false), { name: 'rg-prod', terraformName: 'rg-prod_2' });
	assert.deepEqual(namePatch(a, 'rg-dev', architecture, false), { name: 'rg-dev', terraformName: 'rg-dev' });
});

test('a saved or hand-set identifier is left alone', () => {
	const saved = resource('a', 'new-group-1');
	assert.deepEqual(namePatch(saved, 'rg-dev', undefined, true), { name: 'rg-dev' });
	const custom = resource('a', 'new-group-1', 'main');
	assert.deepEqual(namePatch(custom, 'rg-dev', undefined, false), { name: 'rg-dev' });
});
