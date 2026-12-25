/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudName, displayName, identifierFromName, namePatch, renameResource, resourceTitle, withIdentifier } from './resourceNaming.ts';
import type { Architecture, Resource } from './model.ts';

function resource(id: string, name: string, terraformName?: string): Resource {
	return { id, kind: 'group', provider: 'azure', name, settings: {}, ...(terraformName ? { terraformName } : {}) } as unknown as Resource;
}

test('derives a valid identifier from a name, in the style HashiCorp uses', () => {
	assert.equal(identifierFromName('rg-cloudforge-test'), 'rg_cloudforge_test');
	assert.equal(identifierFromName('My group 1'), 'my_group_1');
	assert.equal(identifierFromName('1st'), '_1st');
	assert.equal(identifierFromName('  '), 'resource');
});

test('an unsaved resource identifier follows its name and stays unique', () => {
	const a = resource('a', 'new-group-1');
	const b = resource('b', 'other', 'rg_prod');
	const architecture = { resources: [a, b] } as unknown as Architecture;
	const first = namePatch(a, 'rg-prod', architecture, false);
	assert.deepEqual(first, { name: 'rg-prod', terraformName: 'rg_prod_2' });
	assert.deepEqual(namePatch({ ...a, ...first }, 'rg-dev', architecture, false), { name: 'rg-dev', terraformName: 'rg_dev' }, 'a numbered identifier still follows');
	assert.deepEqual(namePatch(resource('a', 'rg-old', 'rg-old'), 'rg-dev', architecture, false), { name: 'rg-dev', terraformName: 'rg_dev' }, 'so does one from an earlier version');
	assert.equal(withIdentifier(resource('c', 'RG prod'), architecture.resources).terraformName, 'rg_prod_2');
	assert.equal(withIdentifier(resource('c', 'x', 'kept'), architecture.resources).terraformName, 'kept');
});

test('a saved or hand-set identifier is left alone', () => {
	const saved = resource('a', 'new-group-1');
	assert.deepEqual(namePatch(saved, 'rg-dev', undefined, true), { name: 'rg-dev' });
	const custom = resource('a', 'new-group-1', 'main');
	assert.deepEqual(namePatch(custom, 'rg-dev', undefined, false), { name: 'rg-dev' });
});

const typed = (type: string, more: Partial<Resource>): Resource => ({ id: 'x', kind: 'generic', provider: type.startsWith('aws') ? 'aws' : 'azure', name: 'main', terraformName: 'main', region: '', settings: {}, blocks: [], catalogue: { type, label: type, service: '', category: '', icon: '', fields: [] }, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, ...more });
const prefix = { variables: [{ id: 'p', name: 'prefix', type: 'string', value: 'shop' }] } as unknown as Architecture;

test('a resource is shown with its cloud name, and with its Terraform name when that is not known', () => {
	assert.equal(resourceTitle(typed('azurerm_resource_group', { name: 'rg-shop' })), 'rg-shop');
	const named = (expression: string) => typed('azurerm_resource_group', { terraformExtras: { attrs: { name: { $expr: expression } }, blocks: [] } });
	assert.equal(resourceTitle(named('"rg-${var.prefix}"'), prefix), 'rg-shop');
	assert.equal(resourceTitle(named('"rg-${each.key}"'), prefix), 'main');
	assert.equal(resourceTitle(typed('azurerm_role_assignment', { name: 'anything' })), 'main');
	assert.equal(resourceTitle(typed('aws_vpc', { settings: { tags: '{"Name":"shop-vpc"}' } })), 'shop-vpc');
	assert.equal(resourceTitle(typed('aws_s3_bucket', { settings: { bucket: 'shop-files' } })), 'shop-files');
	assert.equal(resourceTitle(typed('azurerm_subnet', { blockKind: 'data', settings: { name: 'snet-existing' } })), 'snet-existing');
});

test('a display name is shown instead of the name in the cloud and changes neither that nor the identifier; an address is not one', () => {
	const group = typed('azurerm_resource_group', { name: 'rg-shop' });
	const shown = { ...group, label: 'Shop' };
	assert.deepEqual([displayName(shown), resourceTitle(shown), cloudName(shown), shown.terraformName], ['Shop', 'Shop', 'rg-shop', group.terraformName]);
	for (const label of ['rg-shop', 'main', 'azurerm_resource_group.main', '']) { assert.equal(displayName({ ...group, label }), undefined, label); assert.equal(resourceTitle({ ...group, label }), 'rg-shop'); }
});

test('renaming says why it cannot be done', () => {
	assert.deepEqual(renameResource(typed('azurerm_resource_group', { hasSource: true }), 'rg-new', undefined), { patch: { name: 'rg-new' } });
	assert.ok('problem' in renameResource(typed('azurerm_role_assignment', { hasSource: true }), 'new', undefined));
	assert.ok('problem' in renameResource(typed('azurerm_resource_group', { terraformExtras: { attrs: { name: { $expr: 'var.prefix' } }, blocks: [] } }), 'new', prefix));
});

test('a second copy of the name among the settings is used until the next rename, which drops it', () => {
	const group = typed('azurerm_resource_group', { name: 'old', hasSource: true, settings: { name: 'rg-shop', tags: '' } });
	assert.equal(resourceTitle(group), 'rg-shop');
	assert.deepEqual(namePatch(group, 'rg-new', undefined, true), { name: 'rg-new', settings: { tags: '' } });
	// Without a name argument the setting is the cloud name of an existing resource and stays.
	const existing = typed('azurerm_subnet', { blockKind: 'data', settings: { name: 'snet-existing' } });
	assert.deepEqual(namePatch(existing, 'x', undefined, true), { name: 'x' });
});
