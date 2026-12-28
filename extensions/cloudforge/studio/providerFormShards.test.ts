/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { shardProviderForms, shardSlug, splitProviderForms } from './providerFormShards.ts';

const assets = path.join(import.meta.dirname, 'assets');

test('shardSlug makes safe file names', () => {
	assert.equal(shardSlug('App Service'), 'app-service');
	assert.equal(shardSlug('EC2 (Elastic Compute Cloud)'), 'ec2-elastic-compute-cloud');
	assert.equal(shardSlug('***'), 'other');
});

test('splitProviderForms keeps every resource and points each index entry at its shard', () => {
	const index = { version: '1', entries: [['a_x', 'X', 'Compute', 'Virtual Machines', 'i', undefined, 'resources'], ['a_y', 'Y', 'Network', 'Network', 'i', undefined, 'resources'], ['a_z', 'Z', 'Network', 'Network', 'i', undefined, 'resources']] as [string, string, string, string, string, unknown, string][] };
	const resources = { provider: 'a', version: '1', resources: [{ type: 'a_x' }, { type: 'a_y' }, { type: 'a_z' }, { type: 'a_unlisted' }] };
	const split = splitProviderForms(index, resources);
	assert.deepEqual([...split.shards.keys()].sort(), ['shards/network', 'shards/other', 'shards/virtual-machines']);
	assert.deepEqual(split.index.entries.map(entry => entry[6]), ['shards/virtual-machines', 'shards/network', 'shards/network']);
	assert.equal([...split.shards.values()].reduce((sum, shard) => sum + shard.resources.length, 0), 4);
});

test('the bundled providers split into service files that hold the same definitions', async () => {
	const out = await mkdtemp(path.join(tmpdir(), 'cf-shards-'));
	try {
		await cp(path.join(assets, 'provider-forms'), path.join(out, 'provider-forms'), { recursive: true });
		await shardProviderForms(out);
		for (const provider of ['azurerm', 'aws', 'google', 'azuread', 'kubernetes']) {
			const folder = path.join(out, 'provider-forms', provider);
			await assert.rejects(stat(path.join(folder, 'resources.json')));
			const original = JSON.parse(await readFile(path.join(assets, 'provider-forms', provider, 'resources.json'), 'utf8')) as { resources: { type: string }[] };
			const index = JSON.parse(await readFile(path.join(folder, 'index.json'), 'utf8')) as { entries: string[][] };
			const byType = new Map<string, unknown>();
			for (const file of await readdir(path.join(folder, 'shards'))) {
				const shard = JSON.parse(await readFile(path.join(folder, 'shards', file), 'utf8')) as { resources: { type: string }[] };
				for (const resource of shard.resources) {
					byType.set(resource.type, resource);
				}
			}
			assert.equal(byType.size, original.resources.length, provider);
			for (const resource of original.resources) {
				assert.deepEqual(byType.get(resource.type), resource, resource.type);
			}
			for (const entry of index.entries) {
				assert.match(entry[6], /^shards\/[a-z0-9-]+$/, entry[0]);
				const shard = JSON.parse(await readFile(path.join(folder, entry[6] + '.json'), 'utf8')) as { resources: { type: string }[] };
				assert.ok(shard.resources.some(resource => resource.type === entry[0]), entry[0]);
			}
		}
	} finally {
		await rm(out, { recursive: true, force: true });
	}
});
