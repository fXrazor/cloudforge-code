import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CatalogueEntry, Provider } from './model.ts';
import { quickAddDefaultProvider, quickAddMatches, readQuickAddRecent, rememberQuickAdd } from './quickAdd.ts';

function load(provider: Provider): CatalogueEntry[] {
	return (JSON.parse(readFileSync(new URL('../assets/catalogue/' + provider + '.json', import.meta.url), 'utf8')) as { entries: CatalogueEntry[] }).entries;
}
const catalogues = { azure: load('azure'), aws: load('aws'), gcp: load('gcp') };
const types = (query: string, provider?: Provider) => quickAddMatches(query, catalogues, { provider }).flatMap(choice => choice.kind === 'resource' ? [choice.type] : ['drawing:' + choice.label]);

test('plain words find the general type first', () => {
	assert.equal(types('virtual network', 'azure')[0], 'azurerm_virtual_network');
	assert.equal(types('subnet', 'azure')[0], 'azurerm_subnet');
	assert.equal(types('storage account', 'azure')[0], 'azurerm_storage_account');
});

test('aliases find what the Terraform name does not say', () => {
	assert.ok(types('vm', 'azure').slice(0, 5).includes('azurerm_linux_virtual_machine'));
	assert.ok(types('k8s', 'azure').slice(0, 3).includes('azurerm_kubernetes_cluster'));
	assert.ok(types('s3', 'aws').slice(0, 3).includes('aws_s3_bucket'));
	assert.ok(types('vpc', 'aws').slice(0, 3).includes('aws_vpc'));
});

test('the exact Terraform type always wins', () => {
	assert.equal(types('aws_subnet')[0], 'aws_subnet');
	assert.equal(types('google_compute_network')[0], 'google_compute_network');
});

test('every term has to match', () => {
	assert.deepEqual(types('zzzz nonexistent'), []);
	assert.ok(types('postgres flexible', 'azure').every(type => type.includes('postgresql')));
});

test('provider filter keeps one provider; drawings stay reachable', () => {
	assert.ok(types('bucket', 'gcp').every(type => type.startsWith('google_') || type.startsWith('drawing:')));
	assert.equal(types('sticky')[0], 'drawing:Sticky note');
	assert.ok(types('frame').includes('drawing:Frame'));
});

test('empty query lists recent types first, then curated starters', () => {
	const list = quickAddMatches('', catalogues, { provider: 'azure', recent: ['azure:azurerm_key_vault', 'aws:aws_vpc'] });
	assert.equal(list[0].kind === 'resource' && list[0].type, 'azurerm_key_vault');
	assert.ok(list.filter(choice => choice.kind === 'resource').every(choice => choice.kind === 'resource' && (choice.entry.curated || choice.type === 'azurerm_key_vault')));
});

test('recent list is kept newest first, deduplicated and validated', () => {
	const store = new Map<string, string>();
	const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
	rememberQuickAdd('azure:azurerm_subnet', storage);
	rememberQuickAdd('aws:aws_vpc', storage);
	rememberQuickAdd('azure:azurerm_subnet', storage);
	assert.deepEqual(readQuickAddRecent(storage), ['azure:azurerm_subnet', 'aws:aws_vpc']);
	store.set('cloudforge.quickAdd.recent', '["<script>", 4, "gcp:google_compute_network"]');
	assert.deepEqual(readQuickAddRecent(storage), ['gcp:google_compute_network']);
	store.set('cloudforge.quickAdd.recent', 'not json');
	assert.deepEqual(readQuickAddRecent(storage), []);
});

test('default provider is the one the canvas uses most', () => {
	assert.equal(quickAddDefaultProvider(['aws', 'azure', 'aws']), 'aws');
	assert.equal(quickAddDefaultProvider([]), undefined);
});
