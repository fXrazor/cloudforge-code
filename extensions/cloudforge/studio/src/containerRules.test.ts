import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ensureTypes, getDef, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { containerRules, deriveContainerRules } from './containerRules.ts';
import { selectionFragment } from './canvasOperations.ts';
import { architectureDiagnostics, CONTAINER_CONFLICT } from './diagnostics.ts';
import { blankArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Architecture, type CatalogueEntry, type Provider, type Resource } from './model.ts';
import { directoryResourceEntry } from './identityCatalogue.ts';
import { catalogueResource } from './newResource.ts';
import { availableContainerReference, containerConflicts, inheritedReference, inheritedReferences, resourcePlacement } from './resourceHierarchy.ts';
import { hydrateResourceValues, type FileValue } from './resourceValues.ts';
import { terraformCode } from './terraformProjection.ts';

const json = async (path: string) => JSON.parse(await readFile(new URL('../assets/' + path, import.meta.url), 'utf8'));
setCatalogReader(file => json('provider-forms/' + file));
const catalogue = new Map<string, CatalogueEntry[]>();
for (const provider of ['azure', 'aws', 'gcp']) { catalogue.set(provider, (await json('catalogue/' + provider + '.json')).entries); }

/** Adds a resource the way the palette, Quick add and the AI edits do. */
function add(architecture: Architecture, type: string, id: string, parentId?: string, settings?: Record<string, string>): Architecture {
	const provider: Provider = type.startsWith('aws_') ? 'aws' : type.startsWith('google_') ? 'gcp' : 'azure';
	const entry = catalogue.get(provider)!.find(item => item.type === type)!;
	const made = catalogueResource(architecture, { id, entry, provider, position: { x: 100, y: 100 }, parentId, name: id, settings, hosted: false });
	assert.ok(!('problem' in made), JSON.stringify(made));
	return { ...architecture, resources: [...architecture.resources, made as Resource] };
}
const build = (...rows: [type: string, id: string, parentId?: string, settings?: Record<string, string>][]) => rows.reduce((architecture, row) => add(architecture, ...row), blankArchitecture());
const get = (architecture: Architecture, id: string) => architecture.resources.find(item => item.id === id)!;
const line = (architecture: Architecture, id: string, attribute: string) => new RegExp('^\\s*' + attribute + '\\s*= (.+)$', 'm').exec(terraformCode(architecture, id))?.[1];
const RG = 'azurerm_resource_group';
const group = { kind: 'setting', name: 'resource_group_name' } as const;

test('every Azure type that takes a resource group gets it from the box, before and after its form loads', async () => {
	const design = build([RG, 'rg'], ['azurerm_redis_cache', 'cache', 'rg'], ['azurerm_eventhub_namespace', 'hub', 'rg'], ['azurerm_user_assigned_identity', 'identity', 'rg'], ['azurerm_log_analytics_workspace', 'logs', 'rg']);
	for (const loaded of [false, true]) {
		if (loaded) { await ensureTypes(design.resources.map(item => item.catalogue!.type)); }
		for (const id of ['cache', 'hub', 'identity', 'logs']) {
			assert.equal(line(design, id, 'resource_group_name'), 'azurerm_resource_group.rg.name', id);
			assert.equal(line(design, id, 'location'), 'azurerm_resource_group.rg.location', id);
		}
	}
});

test('optional arguments a container supplies are still written once the full form is loaded', async () => {
	const types = ['aws_vpc', 'aws_subnet', 'aws_security_group', 'aws_internet_gateway', 'aws_instance', 'aws_nat_gateway', 'aws_network_acl', 'google_compute_network', 'google_compute_subnetwork', 'google_compute_router', 'google_project', 'google_pubsub_topic', 'google_storage_bucket'];
	await ensureTypes(types);
	const design = build(['aws_vpc', 'vpc'], ['aws_subnet', 'subnet', 'vpc'], ['aws_security_group', 'sg', 'vpc'], ['aws_internet_gateway', 'igw', 'vpc'], ['aws_instance', 'web', 'subnet'], ['aws_nat_gateway', 'nat', 'subnet'], ['aws_network_acl', 'acl', 'vpc'],
		['google_project', 'project'], ['google_compute_network', 'net', 'project'], ['google_compute_subnetwork', 'part', 'net'], ['google_compute_router', 'router', 'net'], ['google_pubsub_topic', 'topic', 'project'], ['google_storage_bucket', 'bucket', 'project']);
	for (const [id, attribute, expected] of [
		['subnet', 'vpc_id', 'aws_vpc.vpc.id'], ['sg', 'vpc_id', 'aws_vpc.vpc.id'], ['igw', 'vpc_id', 'aws_vpc.vpc.id'], ['web', 'subnet_id', 'aws_subnet.subnet.id'], ['nat', 'subnet_id', 'aws_subnet.subnet.id'], ['acl', 'vpc_id', 'aws_vpc.vpc.id'],
		['part', 'network', 'google_compute_network.net.id'], ['router', 'network', 'google_compute_network.net.id'], ['net', 'project', 'google_project.project.project_id'], ['part', 'project', 'google_project.project.project_id'], ['topic', 'project', 'google_project.project.project_id'], ['bucket', 'project', 'google_project.project.project_id'],
	]) { assert.equal(line(design, id, attribute), expected, id + '.' + attribute); }
	assert.equal(line(design, 'nat', 'vpc_id'), undefined, 'a VPC on a NAT gateway would switch it to regional mode');
	assert.equal(line(design, 'web', 'resource_group_name'), undefined);
});

test('nested containers each supply their own argument', async () => {
	await ensureTypes([RG, 'azurerm_virtual_network', 'azurerm_subnet', 'azurerm_private_endpoint', 'azurerm_network_interface']);
	const design = build([RG, 'rg'], ['azurerm_virtual_network', 'vnet', 'rg'], ['azurerm_subnet', 'subnet', 'vnet'], ['azurerm_private_endpoint', 'endpoint', 'subnet'], ['azurerm_network_interface', 'nic', 'rg']);
	assert.equal(line(design, 'subnet', 'virtual_network_name'), 'azurerm_virtual_network.vnet.name');
	assert.equal(line(design, 'subnet', 'resource_group_name'), 'azurerm_resource_group.rg.name');
	assert.equal(line(design, 'endpoint', 'subnet_id'), 'azurerm_subnet.subnet.id');
	assert.equal(line(design, 'endpoint', 'resource_group_name'), 'azurerm_resource_group.rg.name');
	assert.equal(line(design, 'nic', 'resource_group_name'), 'azurerm_resource_group.rg.name');
	assert.equal(resourcePlacement(design, get(design, 'subnet'), 'rg').ok, false, 'a subnet stands in a network');
});

test('Entra objects and Azure objects above a resource group never take one', async () => {
	catalogue.get('azure')!.push(directoryResourceEntry('azuread_group')!);
	await ensureTypes([RG, 'azuread_group', 'azurerm_management_group']);
	const design = build([RG, 'rg'], ['azuread_group', 'team', 'rg'], ['azurerm_management_group', 'top']);
	assert.equal(get(design, 'team').parentId, undefined);
	for (const id of ['team', 'top']) {
		assert.deepEqual(containerRules(get(design, id)), { parents: [], inherit: [] });
		assert.equal(resourcePlacement(design, get(design, id), 'rg').ok, false);
		assert.doesNotMatch(terraformCode(design, id), /resource_group_name/);
	}
});

test('a visual frame gives nothing', () => {
	let history = createHistory(build(['azurerm_redis_cache', 'cache']));
	history = historyReducer(history, { type: 'addItem', item: { id: 'frame', kind: 'frame', text: 'Production', members: ['cache'], width: 600, height: 400, positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } } });
	assert.deepEqual(inheritedReferences(history.present, get(history.present, 'cache')), []);
});

test('what a resource sets itself wins over its box, and the disagreement is reported with a way to settle it', () => {
	const design = build([RG, 'rg-a'], [RG, 'rg-b'], ['azurerm_redis_cache', 'typed', 'rg-a', { resource_group_name: 'rg-legacy' }], ['azurerm_redis_cache', 'linked', 'rg-a']);
	const linked = { ...get(design, 'linked'), resourceRefs: { '["setting","resource_group_name"]': { refs: [{ resourceId: 'rg-b', attribute: 'name' }] } } };
	const start = { ...design, resources: design.resources.map(item => item.id === 'linked' ? linked : item) };
	assert.equal(line(start, 'typed', 'resource_group_name'), '"rg-legacy"');
	assert.equal(line(start, 'linked', 'resource_group_name'), 'azurerm_resource_group.rg-b.name');
	const found = architectureDiagnostics(start).filter(item => item.code === CONTAINER_CONFLICT);
	assert.deepEqual(found.map(item => [item.resourceId, item.path, item.severity, item.fixes?.map(fix => fix.label)]), [['typed', 'resource_group_name', 'warning', ['Use rg-a']], ['linked', 'resource_group_name', 'warning', ['Use rg-a', 'Move into rg-b']]]);

	const kept = historyReducer(createHistory(start), { type: 'settleContainer', id: 'typed', path: 'resource_group_name', use: 'container' });
	assert.equal(line(kept.present, 'typed', 'resource_group_name'), 'azurerm_resource_group.rg-a.name');
	assert.equal(line(historyReducer(kept, { type: 'undo' }).present, 'typed', 'resource_group_name'), '"rg-legacy"');
	const moved = historyReducer(createHistory(start), { type: 'settleContainer', id: 'linked', path: 'resource_group_name', use: 'value' }).present;
	assert.equal(get(moved, 'linked').parentId, 'rg-b');
	assert.equal(line(moved, 'linked', 'resource_group_name'), 'azurerm_resource_group.rg-b.name');
	assert.deepEqual(containerConflicts(moved, get(moved, 'linked')), []);
});

test('an expression in the files is the resource\'s own value', () => {
	const design = build([RG, 'rg'], ['azurerm_redis_cache', 'cache', 'rg']);
	const written = { ...get(design, 'cache'), terraformExtras: { attrs: { resource_group_name: { $expr: 'local.group' } }, blocks: [] } };
	const start = { ...design, resources: design.resources.map(item => item.id === 'cache' ? written : item) };
	assert.equal(line(start, 'cache', 'resource_group_name'), 'local.group');
	assert.equal(availableContainerReference(start, written, ['resource_group_name'])?.source.id, 'rg', 'the form can still offer the box');
	assert.deepEqual(containerConflicts(start, written), [], 'an expression cannot be compared, so nothing is claimed');
});

test('dragging between boxes moves the reference, and leaves a typed value alone', () => {
	const design = build([RG, 'rg-a'], [RG, 'rg-b'], ['azurerm_redis_cache', 'cache', 'rg-a'], ['azurerm_redis_cache', 'typed', 'rg-a', { resource_group_name: 'rg-legacy' }]);
	const linked = { ...get(design, 'cache'), id: 'linked', name: 'linked', parentId: undefined, visualParentId: 'rg-a', resourceRefs: { '["setting","resource_group_name"]': { refs: [{ resourceId: 'rg-a', attribute: 'name' }] } } };
	let history = createHistory({ ...design, resources: [...design.resources, linked] });
	for (const id of ['cache', 'typed', 'linked']) { history = historyReducer(history, { type: 'placeResource', id, parentId: 'rg-b', mode: 'visual' }); }
	assert.equal(line(history.present, 'cache', 'resource_group_name'), 'azurerm_resource_group.rg-b.name');
	assert.equal(line(history.present, 'linked', 'resource_group_name'), 'azurerm_resource_group.rg-b.name', 'a design reopened from files holds the reference itself; it follows the drag too');
	assert.equal(line(history.present, 'typed', 'resource_group_name'), '"rg-legacy"');
	assert.equal(containerConflicts(history.present, get(history.present, 'typed')).length, 1);
	history = historyReducer(history, { type: 'placeResource', id: 'cache', parentId: undefined, mode: 'visual' });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), undefined, 'outside every box there is nothing to take');
	history = historyReducer(history, { type: 'undo' });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), 'azurerm_resource_group.rg-b.name');
	history = historyReducer(history, { type: 'redo' });
	assert.equal(get(history.present, 'cache').parentId, undefined);
});

test('renaming, copying and deleting a box keep references right', () => {
	const design = build([RG, 'rg'], ['azurerm_redis_cache', 'cache', 'rg']);
	let history = createHistory(design);
	history = historyReducer(history, { type: 'update', id: 'rg', patch: { terraformName: 'platform' } });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), 'azurerm_resource_group.platform.name');
	const fragment = selectionFragment(history.present, ['rg']);
	history = historyReducer(history, { type: 'canvas', command: { kind: 'duplicate', fragment, idMap: { rg: 'rg-2', cache: 'cache-2' }, offset: 40 } });
	assert.equal(line(history.present, 'cache-2', 'resource_group_name'), 'azurerm_resource_group.platform_copy.name');
	history = historyReducer(history, { type: 'canvas', command: { kind: 'duplicate', fragment: selectionFragment(history.present, ['cache']), idMap: { cache: 'cache-3' }, offset: 40 } });
	assert.equal(line(history.present, 'cache-3', 'resource_group_name'), 'azurerm_resource_group.platform.name', 'a copy made inside the box stays in it');
	history = historyReducer(history, { type: 'delete', id: 'rg' });
	assert.deepEqual(history.present.resources.map(item => item.id), ['rg-2', 'cache-2'], 'the contents go with the box');
	history = historyReducer(history, { type: 'undo' });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), 'azurerm_resource_group.platform.name');
});

test('"Use own value" stops inheritance, and going back clears the own value', () => {
	let history = createHistory(build([RG, 'rg'], ['azurerm_redis_cache', 'cache', 'rg']));
	history = historyReducer(history, { type: 'useInheritance', id: 'cache', target: group, enabled: false });
	assert.equal(inheritedReference(history.present, get(history.present, 'cache'), ['resource_group_name']), undefined);
	history = historyReducer(history, { type: 'update', id: 'cache', patch: { settings: { ...get(history.present, 'cache').settings, resource_group_name: 'rg-legacy' } } });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), '"rg-legacy"');
	history = historyReducer(history, { type: 'useInheritance', id: 'cache', target: group, enabled: true });
	assert.equal(line(history.present, 'cache', 'resource_group_name'), 'azurerm_resource_group.rg.name');
});

test('repeated blocks are judged one by one, and a public load balancer frontend takes no subnet', async () => {
	await ensureTypes(['azurerm_network_interface', 'azurerm_lb', 'azurerm_subnet']);
	const design = build([RG, 'rg'], ['azurerm_virtual_network', 'vnet', 'rg'], ['azurerm_subnet', 'subnet', 'vnet'], ['azurerm_network_interface', 'nic', 'subnet'], ['azurerm_lb', 'lb', 'subnet']);
	const block = (id: string, type: string, values: Record<string, string>) => ({ id, type, values, blocks: [] });
	const start = { ...design, resources: design.resources.map(item => item.id === 'nic' ? { ...item, blocks: [block('one', 'ip_configuration', { name: 'one' }), block('two', 'ip_configuration', { name: 'two', subnet_id: '/subscriptions/x/subnets/other' })] }
		: item.id === 'lb' ? { ...item, blocks: [block('inside', 'frontend_ip_configuration', { name: 'inside' }), block('outside', 'frontend_ip_configuration', { name: 'outside', public_ip_address_id: 'pip' })] } : item) };
	const path = ['ip_configuration', 'subnet_id']; const nic = get(start, 'nic');
	assert.equal(inheritedReference(start, nic, path, 'one')?.source.id, 'subnet');
	assert.equal(inheritedReference(start, nic, path, 'two'), undefined);
	const code = terraformCode(start, 'nic');
	assert.match(code, /subnet_id\s+= azurerm_subnet\.subnet\.id/); assert.match(code, /subnet_id\s+= "\/subscriptions\/x\/subnets\/other"/);
	assert.equal(terraformCode(start, 'lb').match(/subnet_id\s/g)?.length, 1);
});

test('a region the files choose is kept when the resource changes box; the group\'s location is followed', () => {
	const design = build([RG, 'rg-a'], [RG, 'rg-b'], ['azurerm_redis_cache', 'own', 'rg-a'], ['azurerm_redis_cache', 'shared', 'rg-a']);
	const snapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'a'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: ['own', 'shared'].map(name => ({ id: name, kind: 'resource', resourceType: 'azurerm_redis_cache', name, label: name, hasSource: true, sourceFile: 'main.tf' })) };
	const files = (location: Record<string, FileValue>) => Object.entries(location).map(([name, value]) => ({ address: 'azurerm_redis_cache.' + name, file: 'main.tf', attributes: { location: value }, blocks: [] }));
	const read = files({ own: { kind: 'literal', value: 'westeurope' }, shared: { kind: 'expression', text: 'azurerm_resource_group.rg-a.location' } });
	const opened = hydrateResourceValues(design, snapshot, read);
	assert.equal(line(opened, 'own', 'location'), '"westeurope"');
	assert.equal(line(opened, 'shared', 'location'), 'azurerm_resource_group.rg-a.location');
	assert.equal(hydrateResourceValues(opened, snapshot, read), opened, 'reading the same files again changes nothing');
	let history = createHistory(opened);
	for (const id of ['own', 'shared']) { history = historyReducer(history, { type: 'placeResource', id, parentId: 'rg-b', mode: 'visual' }); }
	assert.equal(line(history.present, 'own', 'location'), '"westeurope"');
	assert.equal(line(history.present, 'shared', 'location'), 'azurerm_resource_group.rg-b.location');
	const later = hydrateResourceValues(opened, snapshot, files({ own: { kind: 'expression', text: 'azurerm_resource_group.rg-a.location' } }));
	assert.equal(line(later, 'own', 'location'), 'azurerm_resource_group.rg-a.location');
});

test('a data source only takes what its lookup accepts', () => {
	const design = build([RG, 'rg'], ['azurerm_redis_cache', 'cache', 'rg']);
	const looked = { ...get(design, 'cache'), blockKind: 'data' as const };
	for (const reference of inheritedReferences({ ...design, resources: [get(design, 'rg'), looked] }, looked)) { assert.ok(getDef('azurerm_redis_cache')?.dataArgs?.includes(reference.path[0])); }
});

test('every rule of every provider type names arguments that both types really have', async () => {
	type Field = { name: string; type: string; readOnly?: boolean; children?: Field[] };
	let checked = 0;
	for (const provider of ['azurerm', 'aws', 'google']) {
		const file = await json('provider-forms/' + provider + '/resources.json');
		const types = Object.fromEntries((file.resources as { type: string; attributes: Field[] }[]).map(item => [item.type, item]));
		const at = (fields: Field[], path: string): Field | undefined => path.split('.').reduce<{ fields?: Field[]; found?: Field }>((state, part) => { const found = state.fields?.find(field => field.name === part); return { fields: found?.children, found }; }, { fields }).found;
		for (const [type, definition] of Object.entries(types)) {
			for (const rule of deriveContainerRules(type, definition.attributes as never)) {
				const field = at(definition.attributes, rule.attr);
				assert.ok(field && !field.readOnly && field.type === 'string', type + '.' + rule.attr);
				assert.ok(at(types[rule.fromType].attributes, rule.fromAttr), rule.fromType + '.' + rule.fromAttr);
				checked++;
			}
		}
	}
	assert.ok(checked > 2000, String(checked));
});
