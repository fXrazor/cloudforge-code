/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chosenPlace, placeNear, placeOfFolder, renderPlaces, type Places } from '../src/aiStudio/placesView.ts';
import { isNextPlace, recentProjects } from '../src/project/places.ts';

test('places: recent folders that are projects are listed once, with their architectures', async () => {
	const root = await mkdtemp(join(tmpdir(), 'cloudforge-places-'));
	try {
		const shop = join(root, 'Shop');
		await mkdir(join(shop, 'architectures', 'Web'), { recursive: true });
		await mkdir(join(shop, 'architectures', 'Data'));
		await mkdir(join(root, 'Plain'));
		await writeFile(join(shop, 'cloudforge.project.json'), '{"formatVersion":1,"name":"The shop"}');
		await writeFile(join(shop, 'Shop.code-workspace'), '{}');
		const target = join(shop, 'Shop.code-workspace');
		assert.deepEqual(await recentProjects([target, shop, join(root, 'Plain'), join(root, 'gone')], undefined), [{ target, name: 'The shop', architectures: ['Data', 'Web'] }]);
		assert.deepEqual(await recentProjects([target], shop.toUpperCase()), []);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('places: a choice is only taken when the list offers it, and names stay text', () => {
	const places: Places = {
		project: { name: 'One', folder: 'c:\\One', architectures: [{ id: 'a', name: '<b>Web', available: true }, { id: 'r', name: 'Repo', available: false }] },
		open: 'a',
		others: [{ target: 'C:\\Shop', name: 'Shop', architectures: ['Data'] }]
	};
	const html = renderPlaces(places);
	assert.ok(html.includes('&lt;b&gt;Web') && !html.includes('<b>') && !html.includes('Choose an architecture'));
	assert.ok(renderPlaces({ ...places, open: undefined }).includes('Choose an architecture'));
	const kept = (place: object) => !!chosenPlace(JSON.stringify(place), places);
	assert.deepEqual([
		kept({ kind: 'architecture', id: 'a' }), kept({ kind: 'project', target: 'C:\\Shop', architecture: 'Data' }), kept({ kind: 'newProject' }),
		kept({ kind: 'architecture', id: 'r' }), kept({ kind: 'project', target: 'C:\\Other' }), kept({ kind: 'project', target: 'C:\\Shop', architecture: '..' }), !!chosenPlace('', places), !!chosenPlace('null', places)
	], [true, true, true, false, false, false, false, false]);
	assert.deepEqual([placeOfFolder('C:/One/architectures/<b>Web', places), placeOfFolder('C:\\Two\\architectures\\<b>Web', places), placeOfFolder('C:\\One\\architectures\\Repo', places)], [{ kind: 'architecture', id: 'a' }, undefined, undefined]);
});

test('places: the choice counts for its own project and only for a short time', () => {
	const next = { target: 'C:\\Shop\\Shop.code-workspace', from: 'agents', at: 1000 };
	assert.deepEqual([isNextPlace(next, 'c:\\shop', 2000), isNextPlace(next, 'C:\\Other', 2000), isNextPlace(next, 'C:\\Shop', 1000 + 6 * 60_000), isNextPlace(undefined, 'C:\\Shop', 0)], process.platform === 'win32' ? [true, false, false, false] : [false, false, false, false]);
});

test('places: a folder leads to its architecture, also in a project opened before', () => {
	const places: Places = { project: { name: 'Work', folder: '/w', architectures: [{ id: 'hub', name: 'Hub', available: true }] }, others: [{ target: '/b/bank.code-workspace', name: 'Bank', architectures: ['Core'] }] };
	assert.deepEqual(placeNear('/w/architectures/hub', places), { place: { kind: 'architecture', id: 'hub' }, architecture: 'Hub', project: 'Work' });
	assert.deepEqual(placeNear('/b/architectures/Core', places), { place: { kind: 'project', target: '/b/bank.code-workspace', architecture: 'Core' }, architecture: 'Core', project: 'Bank' });
	assert.equal(placeNear('/tmp/gone', places), undefined);
});

test('a drive that hangs is asked for one project only, and the others are still listed', async () => {
	const root = join(tmpdir(), 'cf-places-drives');
	const place = (folder: string) => ({ target: folder, name: folder, architectures: [] });
	const asked: string[] = [];
	let answer = () => { };
	const hangs = (folder: string) => { asked.push(folder); return new Promise<ReturnType<typeof place>>(resolve => { answer = () => resolve(place(folder)); }); };
	assert.deepEqual(await recentProjects([join(root, 'a'), join(root, 'b'), join(root, 'c')], undefined, hangs, 20), []);
	assert.deepEqual(asked, [join(root, 'a')]);
	// Asked again while the first read still hangs: nothing more is read from that drive.
	assert.deepEqual(await recentProjects([join(root, 'b')], undefined, hangs, 20), []);
	assert.equal(asked.length, 1);
	answer();
	await new Promise(resolve => setTimeout(resolve, 5));
	assert.deepEqual(await recentProjects([join(root, 'b')], undefined, async folder => place(folder), 1000), [place(join(root, 'b'))]);
});
