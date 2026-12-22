/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanSketchName, defaultSketchName, DELETED_SKETCH_LIFETIME_MS, isSketchId, MAX_SKETCH_BYTES, SketchStore } from '../src/sketches/sketchStore.ts';

const canvas = (resources = 1, items = 0) => ({
	name: 'Untitled',
	resources: Array.from({ length: resources }, (_, index) => ({ id: 'r' + index })),
	items: Array.from({ length: items }, (_, index) => ({ id: 'i' + index })),
	connections: [],
});

async function store(now = () => 1_000_000) {
	const root = await mkdtemp(join(tmpdir(), 'cf-sketch-'));
	return { root, store: new SketchStore(root, now) };
}

test('a new sketch gets an id and a dated name, and reads back exactly', async () => {
	const { store: sketches } = await store();
	const saved = await sketches.save(undefined, canvas(2, 3));
	assert.equal(saved.ok, true);
	if (!saved.ok) { return; }
	assert.ok(isSketchId(saved.sketch.id));
	assert.match(saved.sketch.name, /^Sketch, \d+ \w{3} \d\d:\d\d$/);
	assert.equal(saved.sketch.resources, 2);
	assert.equal(saved.sketch.drawings, 3);
	const loaded = await sketches.load(saved.sketch.id);
	assert.deepEqual(loaded?.architecture, canvas(2, 3));
});

test('saving again keeps the id, name and creation time and leaves no temporary files', async () => {
	let clock = 1_000;
	const { root, store: sketches } = await store(() => clock);
	const first = await sketches.save(undefined, canvas(1), 'Hub and spoke');
	assert.ok(first.ok);
	if (!first.ok) { return; }
	clock = 5_000;
	const second = await sketches.save(first.sketch.id, canvas(4));
	assert.ok(second.ok);
	if (!second.ok) { return; }
	assert.equal(second.sketch.id, first.sketch.id);
	assert.equal(second.sketch.name, 'Hub and spoke');
	assert.equal(second.sketch.createdAt, 1_000);
	assert.equal(second.sketch.updatedAt, 5_000);
	assert.equal(second.sketch.resources, 4);
	assert.deepEqual((await readdir(join(root, 'sketches'))).filter(name => name.endsWith('.tmp')), []);
});

test('list is newest first, and Delete moves a sketch to the Deleted list until Restore', async () => {
	let clock = 1;
	const { store: sketches } = await store(() => clock);
	const a = await sketches.save(undefined, canvas(), 'A');
	clock = 2;
	const b = await sketches.save(undefined, canvas(), 'B');
	assert.ok(a.ok && b.ok);
	if (!a.ok || !b.ok) { return; }
	assert.deepEqual((await sketches.list()).map(item => item.name), ['B', 'A']);
	await sketches.delete(a.sketch.id);
	assert.deepEqual((await sketches.list()).map(item => item.name), ['B']);
	assert.deepEqual((await sketches.list({ deleted: true })).map(item => item.name), ['A']);
	await sketches.restore(a.sketch.id);
	assert.deepEqual((await sketches.list()).map(item => item.name).sort(), ['A', 'B']);
});

test('deleted sketches are removed only after 30 days', async () => {
	let clock = 10;
	const { store: sketches } = await store(() => clock);
	const saved = await sketches.save(undefined, canvas());
	assert.ok(saved.ok);
	if (!saved.ok) { return; }
	await sketches.delete(saved.sketch.id);
	clock += DELETED_SKETCH_LIFETIME_MS - 1;
	assert.equal(await sketches.purgeDeleted(), 0);
	clock += 1;
	assert.equal(await sketches.purgeDeleted(), 1);
	assert.equal(await sketches.load(saved.sketch.id), undefined);
});

test('rename, moved-to note, and refusal of bad input', async () => {
	const { store: sketches } = await store();
	const saved = await sketches.save(undefined, canvas());
	assert.ok(saved.ok);
	if (!saved.ok) { return; }
	const renamed = await sketches.rename(saved.sketch.id, '  Shop\nplatform  ');
	assert.ok(renamed.ok && renamed.sketch.name === 'Shop platform');
	assert.equal((await sketches.rename(saved.sketch.id, '   ')).ok, false);
	const moved = await sketches.markMoved(saved.sketch.id, 'Shop');
	assert.ok(moved.ok && moved.sketch.movedTo === 'Shop');
	assert.deepEqual(await sketches.save(undefined, { name: 'x' }), { ok: false, reason: 'invalid' });
	assert.deepEqual(await sketches.save('0123456789abcdef', canvas()), { ok: false, reason: 'missing' });
	assert.equal(await sketches.load('../../etc/passwd'), undefined);
	const huge = { ...canvas(), notes: 'x'.repeat(MAX_SKETCH_BYTES) };
	assert.deepEqual(await sketches.save(undefined, huge), { ok: false, reason: 'tooLarge' });
});

test('a damaged sketch file is skipped instead of breaking the list', async () => {
	const { root, store: sketches } = await store();
	const saved = await sketches.save(undefined, canvas(), 'Good');
	assert.ok(saved.ok);
	await writeFile(join(root, 'sketches', 'aaaaaaaaaaaaaaaa.json'), '{ not json');
	assert.deepEqual((await sketches.list()).map(item => item.name), ['Good']);
	if (saved.ok) {
		const text = await readFile(join(root, 'sketches', saved.sketch.id + '.json'), 'utf8');
		assert.match(text, /"version":1/);
	}
});

test('names', () => {
	assert.equal(defaultSketchName(new Date(2026, 11, 8, 20, 41)), 'Sketch, 8 Dec 20:41');
	assert.equal(cleanSketchName('a'.repeat(200))?.length, 80);
	assert.equal(cleanSketchName(42), undefined);
});

test('components are kept in a folder of their own, apart from sketches', async () => {
	const root = await mkdtemp(join(tmpdir(), 'cf-components-'));
	const components = new SketchStore(root, Date.now, 'components');
	const saved = await components.save(undefined, { name: 'Shop', resources: [{ id: 'vm' }], items: [], connections: [] }, 'Web VM');
	assert.ok(saved.ok);
	assert.deepEqual((await components.list()).map(item => item.name), ['Web VM']);
	assert.deepEqual(await new SketchStore(root).list(), []);
	await components.delete(saved.sketch.id);
	assert.deepEqual(await components.list(), []);
});
