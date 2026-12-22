/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { access, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ComponentShelf, type ComponentProject } from '../src/sketches/componentShelf.ts';

const part = { name: 'Shop', resources: [{ id: 'vm' }], items: [], connections: [] };

async function setup() {
	const root = await mkdtemp(join(tmpdir(), 'cf-shelf-'));
	const open: { project?: ComponentProject } = {};
	const project = async (name: string) => ({ name, folder: await mkdtemp(join(tmpdir(), 'cf-project-')) });
	return { open, shelf: new ComponentShelf(root, () => open.project), shop: await project('Shop'), bank: await project('Bank') };
}
const names = async (shelf: ComponentShelf) => (await shelf.list()).components.map(item => item.name);

test('a component belongs to the project it was saved in and is kept in its folder', async () => {
	const { open, shelf, shop, bank } = await setup();
	open.project = shop;
	const saved = await shelf.save('Web VM', part);
	assert.ok(saved.ok);
	await access(join(shop.folder, '.cloudforge', 'components', saved.sketch.id + '.json'));
	assert.deepEqual(await names(shelf), ['Web VM']);
	assert.equal((await shelf.list()).project, 'Shop');

	open.project = bank;
	assert.deepEqual(await names(shelf), []);
	await shelf.delete(saved.sketch.id);
	open.project = shop;
	assert.deepEqual(await names(shelf), ['Web VM'], 'another project cannot delete it');
	await shelf.rename(saved.sketch.id, 'Web server');
	assert.deepEqual(await names(shelf), ['Web server']);
});

test('components saved with no project open move into a project once, when asked', async () => {
	const { open, shelf, shop } = await setup();
	await shelf.save('From a sketch', part);
	assert.deepEqual(await shelf.moveIn(), { moved: 0, failed: 0 });
	assert.equal((await shelf.list()).project, undefined);

	open.project = shop;
	assert.deepEqual(await names(shelf), []);
	assert.equal((await shelf.list()).loose, 1);
	assert.deepEqual(await shelf.moveIn(), { moved: 1, failed: 0 });
	assert.deepEqual(await names(shelf), ['From a sketch']);
	assert.equal((await shelf.list()).loose, 0);
});

test('a component that cannot be written to the project stays where it was', async () => {
	const { open, shelf, shop } = await setup();
	await shelf.save('Safe', part);
	await writeFile(join(shop.folder, '.cloudforge'), 'a file in the way');
	open.project = shop;
	assert.deepEqual(await shelf.moveIn(), { moved: 0, failed: 1 });
	assert.equal((await shelf.list()).loose, 1);
});
