/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OpenSketch } from '../src/sketches/openSketch.ts';
import { MAX_SKETCHES, SketchStore } from '../src/sketches/sketchStore.ts';

const canvas = (...resources: string[]) => ({ name: 'Untitled', resources: resources.map(id => ({ id })), items: [], connections: [] });

async function setup() {
	const store = new SketchStore(await mkdtemp(join(tmpdir(), 'cf-open-sketch-')));
	return { store, open: new OpenSketch(store) };
}

test('a sketch closed without saving is removed and can be brought back from Deleted', async () => {
	const { store, open } = await setup();
	const saved = await open.save(undefined, canvas('vm'), { key: 1 });
	assert.ok(saved.ok && saved.sketch.draft);
	await open.close();
	assert.deepEqual(await store.list(), []);
	assert.equal(await open.current(), undefined);
	const deleted = await store.list({ deleted: true });
	assert.equal(deleted.length, 1);
	await store.restore(deleted[0].id);
	await store.discardDrafts();
	assert.equal((await store.list()).length, 1, 'a restored sketch stays');
});

test('a saved sketch stays, also after later changes and closing', async () => {
	const { store, open } = await setup();
	const first = await open.save(undefined, canvas('vm'), { key: 1 });
	assert.ok(first.ok);
	await open.save(first.sketch.id, canvas('vm'), { key: 1, keep: true });
	await open.save(first.sketch.id, canvas('vm', 'db'), { key: 1, close: true });
	const list = await store.list();
	assert.equal(list.length, 1);
	assert.equal(list[0].resources, 2);
	assert.equal(list[0].draft, undefined);
});

test('closing right after a change removes what that change wrote', async () => {
	const { store, open } = await setup();
	const saving = open.save(undefined, canvas('vm'), { key: 1 });
	await open.close();
	assert.ok((await saving).ok);
	assert.deepEqual(await store.list(), []);
});

test('two first saves of one sketch make one file, and the next sketch gets its own', async () => {
	const { store, open } = await setup();
	const [draft, kept] = await Promise.all([open.save(undefined, canvas('vm'), { key: 1 }), open.save(undefined, canvas('vm'), { key: 1, keep: true })]);
	assert.ok(draft.ok && kept.ok);
	assert.equal(draft.sketch.id, kept.sketch.id);
	await open.close();
	const next = await open.save(undefined, canvas('db'), { key: 2 });
	assert.ok(next.ok);
	assert.notEqual(next.sketch.id, kept.sketch.id);
	assert.deepEqual((await store.load(kept.sketch.id))?.architecture, canvas('vm'));
});

test('an emptied draft leaves nothing behind', async () => {
	const { store, open } = await setup();
	const saved = await open.save(undefined, canvas('vm'), { key: 1 });
	assert.ok(saved.ok);
	await open.save(saved.sketch.id, canvas(), { key: 1, close: true });
	assert.deepEqual(await store.list({ deleted: true }), []);
});

test('a page loaded again gets its open draft back, still a draft', async () => {
	const { open } = await setup();
	await open.save(undefined, canvas('vm'), { key: 1 });
	const current = await open.current();
	assert.deepEqual(current?.architecture, canvas('vm'));
	assert.equal(current?.draft, true);
});

test('drafts left by a crash go to Deleted, saved sketches do not', async () => {
	const { store, open } = await setup();
	await store.save(undefined, canvas('a'), 'Saved');
	const draft = await open.save(undefined, canvas('b'), { key: 1, name: 'Draft' });
	assert.ok(draft.ok);
	await store.discardDrafts();
	assert.deepEqual((await store.list()).map(item => item.name), ['Saved']);
	// Still open in another window: its next change brings it back as a draft.
	const again = await open.save(draft.sketch.id, canvas('b', 'c'), { key: 1 });
	assert.ok(again.ok && again.sketch.draft && again.sketch.deletedAt === undefined);
});

test('a draft that became a project is not removed', async () => {
	const { store, open } = await setup();
	await open.save(undefined, canvas('vm'), { key: 1 });
	await open.moved('Shop');
	await open.close();
	const [sketch] = await store.list();
	assert.equal(sketch.movedTo, 'Shop');
	assert.equal(sketch.draft, undefined);
});

test('closed drafts do not use up the room for new sketches', async () => {
	const { store, open } = await setup();
	for (let index = 0; index < MAX_SKETCHES; index++) {
		await open.save(undefined, canvas('vm'), { key: index + 1, close: true });
	}
	assert.ok((await open.save(undefined, canvas('new'), { key: MAX_SKETCHES + 1 })).ok);
	assert.equal((await store.list({ deleted: true })).length, MAX_SKETCHES - 1);
});
