/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { blockIds, blockItem, blocks, realBlocks } from './blocks.ts';
import type { CatalogueSnapshot } from './catalogue.ts';
import { parseItem } from './drawingItems.ts';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, editArchitecture, historyReducer, type Architecture, type Provider } from './model.ts';

const catalogue = (provider: Provider) => { const { entries } = JSON.parse(readFileSync(new URL('../assets/catalogue/' + provider + '.json', import.meta.url), 'utf8')) as CatalogueSnapshot; return { hosted: false, entry: (type: string) => entries.find(entry => entry.type === type) }; };
const design = (): Architecture => ({
	...sampleArchitecture(), resources: [],
	items: [blockItem('network', 'net', { x: 0, y: 0 }, 'Shop'), blockItem('subnet', 'sub', { x: 60, y: 60 }, 'Apps'), blockItem('vm', 'vm', { x: 120, y: 120 }, 'Web Server 1'), blockItem('database', 'db', { x: 900, y: 0 }, 'Orders DB')],
	connections: [{ id: 'line', source: { kind: 'element', elementId: 'vm', port: 'output' }, target: { kind: 'element', elementId: 'db' }, label: 'reads' }]
});

test('every block has a real type in every cloud', () => {
	for (const provider of ['azure', 'aws', 'gcp'] as const) { const { entry } = catalogue(provider); assert.deepEqual(blockIds.filter(id => !entry(blocks[id].types[provider])), [], provider); }
});

test('blocks become resources in place, nested in their network, with their lines, in one step', () => {
	const start = design(); const { resources, left } = realBlocks(start, ['net', 'sub', 'vm', 'db'], 'azure', catalogue('azure')); assert.deepEqual(left, []);
	const history = historyReducer(createHistory(start), { type: 'makeReal', resources }); const made = history.present;
	assert.equal(made.items.length, 0); assert.deepEqual(made.connections, start.connections); const by = (id: string) => made.resources.find(item => item.id === id)!;
	assert.equal(by('sub').parentId, 'net'); assert.equal(by('vm').parentId ?? by('vm').visualParentId, 'sub'); assert.equal(by('db').parentId, undefined);
	assert.equal(by('vm').name, 'web-server-1'); assert.equal(by('db').catalogue?.type, 'azurerm_postgresql_flexible_server'); assert.ok((by('net').containerSize?.width ?? 0) >= 560);
	assert.equal(historyReducer(history, { type: 'undo' }).present.items.length, 4);
});

test('each cloud works, names do not clash, and a locked block or another drawing is left alone', () => {
	for (const provider of ['aws', 'gcp'] as const) { assert.equal(realBlocks(design(), ['net', 'sub', 'vm', 'db'], provider, catalogue(provider)).resources.length, 4, provider); }
	const twin = { ...design(), items: [blockItem('vm', 'a', { x: 0, y: 0 }), blockItem('vm', 'b', { x: 300, y: 0 }), { ...blockItem('vm', 'c', { x: 600, y: 0 }), canvasLocked: true }], connections: [] };
	assert.deepEqual(realBlocks(twin, ['a', 'b', 'c'], 'aws', catalogue('aws')).resources.map(item => item.name), ['virtual-machine', 'virtual-machine-2']);
	assert.equal(realBlocks({ ...twin, items: [blockItem('storage', 's', { x: 0, y: 0 }, 'Customer Uploads')] }, ['s'], 'azure', catalogue('azure')).resources[0].name, 'customeruploads');
	const plain = { ...twin, items: twin.items.map(({ block: _block, ...item }) => item) }; const { resources } = realBlocks(twin, ['a'], 'aws', catalogue('aws')); assert.equal(editArchitecture(plain, { type: 'makeReal', resources }), plain);
});

test('a block stays a block after saving, and stops being one when its shape is changed', () => {
	assert.equal(parseItem(JSON.parse(JSON.stringify(blockItem('cache', 'x', { x: 0, y: 0 }))))?.block, 'cache'); assert.equal(parseItem({ ...blockItem('cache', 'x', { x: 0, y: 0 }), block: 'toString' })?.block, undefined);
	const changed = editArchitecture(design(), { type: 'canvas', command: { kind: 'convertItem', ids: ['db'], targetKind: 'note' } }); assert.equal(changed.items.find(item => item.id === 'db')?.block, undefined);
});
