/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OpenSketch } from '../src/sketches/openSketch.ts';
import { parseSketchFile, serializeSketchFile, sketchFileName, sketchNameOfFile } from '../src/sketches/sketchFile.ts';
import { SketchStore } from '../src/sketches/sketchStore.ts';

const canvas = (...resources: string[]) => ({ name: 'Untitled', resources: resources.map(id => ({ id })), items: [], connections: [] });
const resourcesIn = async (file: string) => (JSON.parse(await readFile(file, 'utf8')).architecture.resources as { id: string }[]).map(item => item.id);

async function setup() {
	const folder = await mkdtemp(join(tmpdir(), 'cf-sketch-file-'));
	const store = new SketchStore(join(folder, 'store'));
	return { folder, file: join(folder, 'Shop.cfsketch'), store, open: new OpenSketch(store) };
}

test('a sketch file round-trips, and other files are refused with the reason', () => {
	const text = serializeSketchFile({ name: 'Shop', architecture: canvas('vm') });
	assert.deepEqual(parseSketchFile(text, 'x'), { name: 'Shop', architecture: canvas('vm') });
	assert.deepEqual(parseSketchFile('\uFEFF' + text, 'x'), { name: 'Shop', architecture: canvas('vm') });
	assert.equal(parseSketchFile('not json', 'x'), 'invalid');
	assert.equal(parseSketchFile('null', 'x'), 'invalid');
	assert.equal(parseSketchFile('{"format":"cloudforge.sketch","version":1,"architecture":{}}', 'x'), 'invalid');
	assert.equal(parseSketchFile('{"format":"cloudforge.sketch","version":2}', 'x'), 'newer');
});

test('file names are ones Windows accepts', () => {
	assert.equal(sketchFileName('Sketch, 8 Dec 20:41'), 'Sketch, 8 Dec 20.41.cfsketch');
	assert.equal(sketchFileName('a/b\\c?'), 'a-b-c-.cfsketch');
	assert.equal(sketchFileName('CON'), 'Sketch.cfsketch');
	assert.equal(sketchFileName('...'), 'Sketch.cfsketch');
	assert.equal(sketchNameOfFile('C:\\Work\\Shop.CFSKETCH'), 'Shop');
});

test('a sketch saved to a file is kept, takes its name and is written with every change', async () => {
	const { folder, file, store, open } = await setup();
	const first = await open.save(undefined, canvas('vm'), { key: 1 });
	assert.ok(first.ok && first.sketch.draft);
	const saved = await open.save(first.sketch.id, canvas('vm'), { key: 1, toFile: file });
	assert.ok(saved.ok && !saved.fileProblem);
	assert.equal(saved.sketch.file, file);
	assert.equal(saved.sketch.name, 'Shop');
	assert.equal(saved.sketch.draft, undefined);
	await open.save(first.sketch.id, canvas('vm', 'db'), { key: 1, close: true });
	assert.deepEqual(await resourcesIn(file), ['vm', 'db']);
	assert.equal((await store.list()).length, 1);
	assert.deepEqual((await readdir(folder)).filter(name => name.endsWith('.tmp')), []);
});

test('a file that cannot be written leaves the sketch unsaved', async () => {
	const { folder, open } = await setup();
	const saved = await open.save(undefined, canvas('vm'), { key: 1, toFile: join(folder, 'missing', 'Shop.cfsketch') });
	assert.ok(saved.ok);
	assert.equal(saved.fileProblem, 'io');
	assert.equal(saved.sketch.draft, true);
	assert.equal(saved.sketch.file, undefined);
});

test('a file changed or moved outside is never overwritten, until the person saves again', async () => {
	const { file, open } = await setup();
	const saved = await open.save(undefined, canvas('vm'), { key: 1, toFile: file });
	assert.ok(saved.ok);
	await writeFile(file, serializeSketchFile({ name: 'Shop', architecture: canvas('theirs') }));
	const blocked = await open.save(saved.sketch.id, canvas('mine'), { key: 1 });
	assert.ok(blocked.ok);
	assert.equal(blocked.fileProblem, 'changed');
	assert.deepEqual(await resourcesIn(file), ['theirs']);
	const again = await open.save(saved.sketch.id, canvas('mine'), { key: 1, toFile: file });
	assert.ok(again.ok && !again.fileProblem);
	assert.deepEqual(await resourcesIn(file), ['mine']);
	await rm(file);
	const gone = await open.save(saved.sketch.id, canvas('mine', 'db'), { key: 1 });
	assert.ok(gone.ok);
	assert.equal(gone.fileProblem, 'missing');
});

test('opening a file lists it once and shows what is in the file now', async () => {
	const { file, store, open } = await setup();
	await writeFile(file, serializeSketchFile({ name: 'From a colleague', architecture: canvas('vm') }));
	const added = await open.addFile(file);
	assert.ok(typeof added === 'object');
	assert.equal((await open.load(added.id))?.name, 'From a colleague');
	await open.close();
	await writeFile(file, serializeSketchFile({ name: 'From a colleague', architecture: canvas('vm', 'db') }));
	assert.deepEqual((await open.load(added.id))?.architecture, canvas('vm', 'db'));
	assert.deepEqual(await open.addFile(file), added);
	assert.equal((await store.list()).length, 1);
	await open.close();
	await rm(file);
	const copy = await open.load(added.id);
	assert.equal(copy?.fileProblem, 'missing');
	assert.deepEqual(copy?.architecture, canvas('vm', 'db'), 'the copy on this computer is still there');
	assert.equal(await open.addFile(file), 'missing');
});
