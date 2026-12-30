/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { plainWords } from '../../src/learning/plainWords/plainWords.ts';
import { doINeedIt } from './doINeedIt.ts';
import type { Architecture, Resource } from './model.ts';

const block = (id: string, type: string, uses: readonly string[] = [], extra: Partial<Resource> = {}): Resource => ({
	id, kind: 'generic', provider: 'azure', name: id, position: { x: 0, y: 0 }, settings: {}, catalogue: { type, label: type, service: '', category: '', icon: '', fields: [] },
	resourceRefs: Object.fromEntries(uses.map(resourceId => [JSON.stringify([`${resourceId}_id`]), { refs: [{ resourceId, attribute: 'id' }] }])), ...extra,
} as unknown as Resource);
const design = (...resources: Resource[]): Architecture => ({ name: 'shop', items: [], resources, connections: [] } as unknown as Architecture);
const need = (architecture: Architecture, id: string) => { const resource = architecture.resources.find(item => item.id === id)!; return doINeedIt(resource, architecture, plainWords(resource.catalogue!.type)); };

test('a block that others use names them, and says what happens without it', () => {
	const shop = design(block('nic', 'azurerm_network_interface'), ...['vm-a', 'vm-b', 'vm-c', 'vm-d', 'vm-e'].map(id => block(id, 'azurerm_linux_virtual_machine', ['nic'])));
	assert.deepEqual(need(shop, 'nic'), ['Yes. It is used by vm-a, vm-b, vm-c and 2 more.', 'If you delete it, those need another one first, or Terraform reports an error.']);
	assert.deepEqual(need(shop, 'vm-a'), ['No other block in this design uses it. You can delete it without breaking the rest, but you lose what it does.', 'It uses nic itself.']);
});

test('what is inside a block counts too, and a block is not named twice', () => {
	const shop = design(block('net', 'azurerm_virtual_network'), block('snet', 'azurerm_subnet', ['net'], { parentId: 'net' }), block('box', 'azurerm_subnet', [], { parentId: 'net' }));
	assert.deepEqual(need(shop, 'net').slice(0, 2), ['Yes. box is inside it.', 'Also used by snet.']);
});

test('a link or a rule that nothing refers to is not called useless', () => {
	const shop = design(block('snet', 'azurerm_subnet'), block('nsg', 'azurerm_network_security_group'), block('link', 'azurerm_subnet_network_security_group_association', ['snet', 'nsg']));
	assert.deepEqual(need(shop, 'link'), ['Not to run, but the design is less safe without it.', 'Here it works on snet and nsg.']);
	assert.match(need(design(block('me', 'azurerm_client_config', [], { blockKind: 'data' })), 'me')[0], /makes nothing/);
});
