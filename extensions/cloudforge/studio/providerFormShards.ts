/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Splits each bundled provider's resources.json (AWS is about 24 MB) into one file per service
// for the shipped webview. The catalogue then fetches and parses only the services an
// architecture uses, instead of the whole provider, the first time a form is shown.
// The source assets stay as they are; tests and scripts keep reading resources.json.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

type IndexEntry = [string, string, string, string, string, unknown, string];
interface ProviderIndex { version: string; entries: IndexEntry[]; curated?: unknown }
interface ProviderResources { provider: string; version: string; resources: { type: string }[] }

export const shardedProviders = ['azurerm', 'aws', 'google', 'azuread', 'kubernetes'] as const;

/** File name for a documentation service, such as `App Service` to `app-service`. */
export function shardSlug(service: string): string {
	return service.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'other';
}

/** Groups the resources by the service the index gives them, and points the index at the new files. */
export function splitProviderForms(index: ProviderIndex, resources: ProviderResources): { index: ProviderIndex; shards: Map<string, ProviderResources> } {
	const serviceOfType = new Map(index.entries.map(entry => [entry[0], entry[3]]));
	const shards = new Map<string, ProviderResources>();
	const shardOfType = new Map<string, string>();
	for (const resource of resources.resources) {
		const name = 'shards/' + shardSlug(serviceOfType.get(resource.type) ?? 'other');
		let shard = shards.get(name);
		if (!shard) {
			shard = { provider: resources.provider, version: resources.version, resources: [] };
			shards.set(name, shard);
		}
		shard.resources.push(resource);
		shardOfType.set(resource.type, name);
	}
	const entries = index.entries.map(entry => {
		const shard = shardOfType.get(entry[0]);
		return shard ? [...entry.slice(0, 6), shard] as IndexEntry : entry;
	});
	return { index: { ...index, entries }, shards };
}

/** Rewrites `<assetsDir>/provider-forms/<provider>` in place: index.json plus shards/, no resources.json. */
export async function shardProviderForms(assetsDir: string): Promise<void> {
	for (const provider of shardedProviders) {
		const folder = path.join(assetsDir, 'provider-forms', provider);
		const resourcesFile = path.join(folder, 'resources.json');
		let resources: ProviderResources;
		let index: ProviderIndex;
		try {
			resources = JSON.parse(await readFile(resourcesFile, 'utf8'));
			index = JSON.parse(await readFile(path.join(folder, 'index.json'), 'utf8'));
		} catch {
			continue;
		}
		const split = splitProviderForms(index, resources);
		await rm(path.join(folder, 'shards'), { recursive: true, force: true });
		await mkdir(path.join(folder, 'shards'), { recursive: true });
		await Promise.all([...split.shards].map(([name, shard]) => writeFile(path.join(folder, name + '.json'), JSON.stringify(shard))));
		await writeFile(path.join(folder, 'index.json'), JSON.stringify(split.index));
		await rm(resourcesFile);
	}
}
