import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { catalogueIconFor, catalogueReady, groupServices, loadCatalogue, registerServiceTypes, downloadedCatalogue, paletteEntries, serviceOnlyEntries, subscribeServiceTypes } from './catalogue.ts';
import { catalogueIconSeedSource } from '../scripts/build-catalogue-icon-seed.ts';
import type { CatalogueEntry } from './model.ts';
import type { Provider, Resource } from './model.ts';
import { editableFields, additionalBlocks } from './formDefinition.ts';

test('every bundled cloud resource retains its editable primitive fields in the shared form', () => {
 for (const provider of ['azure', 'aws', 'gcp'] as Provider[]) {
  const snapshot = JSON.parse(readFileSync(new URL('../assets/catalogue/' + provider + '.json', import.meta.url), 'utf8')) as { entries: CatalogueEntry[] };
  for (const entry of snapshot.entries) {
   const resource: Resource = { id: 'probe', kind: 'generic', catalogue: entry, provider, name: 'probe', region: '', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } };
   const fields = editableFields(resource);
   assert.equal(new Set(fields.map(field => field.name)).size, fields.length, entry.type);
   for (const imported of entry.fields) { assert.ok(fields.some(field => field.name === imported.name), entry.type + '.' + imported.name); }
   const blocks = additionalBlocks(resource);
   assert.equal(new Set(blocks.map(block => block.type)).size, blocks.length, entry.type);
  }
 }
});

test('provider catalogue snapshots contain unique types and only bundled icon paths', () => {
 for (const provider of ['azure','aws','gcp']) {
  const snapshot=JSON.parse(readFileSync(new URL('../assets/catalogue/'+provider+'.json',import.meta.url),'utf8')) as {entries:CatalogueEntry[]};
  assert.ok(snapshot.entries.length>1000);
  assert.equal(new Set(snapshot.entries.map(entry=>entry.type)).size,snapshot.entries.length);
  for(const entry of snapshot.entries) {
   assert.ok(!entry.icon.includes('..')&&!entry.icon.startsWith('/'));
   assert.ok(existsSync(fileURLToPath(new URL('../assets/'+entry.icon,import.meta.url))),entry.icon);
   assert.equal(new Set(entry.fields.map(field=>field.name)).size,entry.fields.length,entry.type);
  }
 }
});

test('captured provider types replace aggregate documentation names and invalid version labels', () => {
 const google=JSON.parse(readFileSync(new URL('../assets/catalogue/gcp.json',import.meta.url),'utf8'));
 const names=new Set(google.entries.map((entry:CatalogueEntry)=>entry.type));
 assert.equal(names.has('google_compute_instance_iam'),false);
 for(const name of ['google_compute_instance_iam_policy','google_compute_instance_iam_binding','google_compute_instance_iam_member']) {assert.ok(names.has(name),name);}
 const aws=JSON.parse(readFileSync(new URL('../assets/catalogue/aws.json',import.meta.url),'utf8'));
 assert.equal(aws.version,'6.75.0');
 assert.equal(google.entries.length,1423);
});

test('service grouping merges parenthetical names and favours the curated representative icon', () => {
 const entry=(type:string,service:string,icon:string,curated=false):CatalogueEntry=>({type,service,icon,curated,label:type,category:'Networking',fields:[]});
 const groups=groupServices([entry('long_attachment','VPC (Virtual Private Cloud)','attachment.svg'),entry('vpc','VPC','vpc.svg',true)]);
 assert.equal(groups.length,1);
 assert.equal(groups[0].section,'Network');
 assert.equal(groups[0].icon,'vpc.svg');
 assert.deepEqual(groups[0].entries.map(entry=>entry.type),['vpc','long_attachment']);
});

test('imported schema types the bundled catalogue lacks join the palette with a generic icon', () => {
	const bundled = [{ type: 'azurerm_resource_group', label: 'Resource Group', service: 'Resource Groups', category: 'Management', icon: 'x.svg', fields: [] }];
	assert.deepEqual(serviceOnlyEntries('azure', bundled), []);
	let notified = 0;
	const stop = subscribeServiceTypes(() => { notified++; });
	registerServiceTypes([{ provider: 'azure', version: '5.15.0', resources: ['azurerm_resource_group', 'azurerm_new_thing', 'aws_wrong_provider', 'BAD'] }]);
	stop();
	assert.equal(notified, 1);
	const extra = serviceOnlyEntries('azure', bundled);
	assert.deepEqual(extra.map(entry => [entry.type, entry.label, entry.service]), [['azurerm_new_thing', 'New Thing', 'Imported schema 5.15.0']]);
	assert.equal(extra[0].iconMatch, 'generic');
});

test('the icon seed matches the catalogues, so every node has its icon before any catalogue loads', () => {
	assert.equal(readFileSync(new URL('./catalogueIconSeed.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), catalogueIconSeedSource(), 'Run node scripts/build-catalogue-icon-seed.ts');
	assert.deepEqual([catalogueIconFor('azurerm_key_vault'), catalogueIconFor('aws_vpc')], ['catalog-icons/azure/azure-key-vaults.svg', 'catalog-icons/aws/aws-virtual-private-cloud.svg']);
});

test('a catalogue that has finished loading is available on the same turn', async () => {
	const previous = globalThis.fetch;
	globalThis.fetch = (async () => new Response(JSON.stringify({ provider: 'azure', version: '9', source: 'test', entries: [] }), { status: 200 })) as typeof fetch;
	try {
		assert.equal(catalogueReady('azure'), undefined);
		const loaded = await loadCatalogue('azure');
		assert.equal(catalogueReady('azure'), loaded);
		assert.equal(loaded.version, '9');
	} finally {
		globalThis.fetch = previous;
	}
});

test('downloaded provider inventories replace stale types and determine selectable resources and version', () => {
	const bundled = [{ type: 'aws_vpc', label: 'VPC', service: 'Network', category: 'Network', icon: 'vpc.svg', fields: [] },
		{ type: 'aws_removed', label: 'Old', service: 'Other', category: 'Other', icon: 'old.svg', fields: [] }];
	registerServiceTypes([{ provider: 'aws', version: '6.3.0', resources: ['aws_vpc', 'aws_new', 'aws_new', 'google_compute_network'] }]);
	assert.equal(downloadedCatalogue('azure'), undefined);
	assert.equal(downloadedCatalogue('aws')?.version, '6.3.0');
	assert.deepEqual(paletteEntries('aws', bundled).map(item => [item.type, item.providerVersion]), [['aws_vpc', '6.3.0'], ['aws_new', '6.3.0']]);
	registerServiceTypes([{ provider: 'gcp', version: '7.2.0', resources: ['google_compute_network'] }]);
	assert.equal(downloadedCatalogue('aws'), undefined);
	assert.deepEqual(paletteEntries('aws', bundled), bundled);
	assert.equal(paletteEntries('gcp', [])[0].type, 'google_compute_network');
	registerServiceTypes([]);
	assert.equal(downloadedCatalogue('gcp'), undefined);
});
