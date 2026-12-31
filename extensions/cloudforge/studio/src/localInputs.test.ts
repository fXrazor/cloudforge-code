import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCalls, affectedResources, formatUse, reviewUses, inputDecision, inputAccess, inputPatch, validInput } from './localInputs.ts';
import type { Resource } from './model.ts';
import type { HostModuleInspection } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';

const source = './modules/nic';
const resource: Resource = {
	id: 'r1', kind: 'module', provider: 'azure', name: 'network', region: '', settings: { Source: source },
	positions: { visual: { x: 1, y: 2 }, technical: { x: 1, y: 2 } }, blocks: [],
};
const field = { name: 'subnet', typeExpr: 'string', required: true, sensitive: false, hasDefault: false };
const binding = { address: 'azurerm_network_interface.nic', path: 'ip_configuration.subnet_id', input: 'subnet' };
const graph = { workspaceId: 'ws', architectureId: 'arch', architectureName: 'Lab', sourceRevision: 'child', status: 'complete' as const, nodes: [], edges: [], diagnostics: [] };
const inspection: HostModuleInspection = {
	source, modulePath: ['network'], variables: [field], passedInputs: [], outputs: [], childModules: [], graph,
	sourceKind: 'local', status: 'local', moduleRevision: 'child', callerRevision: 'parent', directBindings: [binding],
};
const caller: FileResourceValues = { address: 'module.network', file: 'network.tf', attributes: { source: { kind: 'literal', value: source } }, blocks: [] };
const access = (patch: Partial<HostModuleInspection> = {}, file = caller) =>
	inputAccess(resource, { ...inspection, ...patch }, 'parent', file, field);

test('direct use of an exposed input edits only the caller, even when names differ', () => {
	assert.equal(access(), undefined);
	const snapshot = JSON.stringify({ resource, inspection, caller });
	const patch = inputPatch(resource, field.name, 'outside');
	assert.deepEqual(patch.localModuleEdits?.values, { subnet: 'outside' });
	assert.equal(JSON.stringify({ resource, inspection, caller }), snapshot);
	assert.equal(inputPatch({ ...resource, ...patch }, field.name, undefined).localModuleEdits, undefined);
});

test('older services, unavailable sources and stale or unrelated calls are read-only', () => {
	for (const patch of [{ directBindings: undefined }, { variables: [] }, { source: '../other' }, { modulePath: ['other'] },
		{ graph: null }, { callerRevision: 'old' }, { moduleRevision: 'old' }, { directBindings: [] }, { directBindings: [{ ...binding, path: 'admin_password' }] },]) {
		assert.ok(access(patch));
	}
	assert.ok(access({}, { ...caller, address: 'module.other' }));
});

test('caller expressions, protected fields and undeclared arguments are never treated as plain text', () => {
	for (const name of ['source', 'count', 'password', 'name.x', '__proto__', 'for_each']) { assert.equal(validInput(name), false); }
	for (const value of [{ kind: 'expression' as const, text: 'var.subnet' }, { kind: 'redacted' as const }, { kind: 'literal' as const, value: null }]) {
		assert.ok(access({}, { ...caller, attributes: { ...caller.attributes, subnet: value } }));
	}
	assert.ok(inputAccess(resource, inspection, 'parent', caller, { ...field, name: 'private' }));
	const sensitive = { ...field, sensitive: true };
	assert.ok(inputAccess(resource, { ...inspection, variables: [sensitive] }, 'parent', caller, sensitive));
});

test('one target edits immediately, a shared edit and reset both require explicit approval', () => {
	const shared = [binding, { ...binding, address: 'azurerm_network_interface.second' }];
	assert.equal(access({ directBindings: shared }), undefined);
	assert.deepEqual(affectedResources([...shared, binding]), shared.map(item => item.address));
	assert.equal(inputDecision(field, [binding, binding], 'change').commit, true);
	for (const next of ['new', undefined, { variableId: 'v' }, { resourceId: 'net', attribute: 'id' }]) {
		assert.equal(inputDecision(field, shared, next).commit, false);
		assert.equal(inputDecision(field, shared, next, true).commit, true);
	}
	assert.equal(inputDecision(field, [], 'change', true).commit, false);
});

test('nested fields require a declared path and validate the whole shape before approval', () => {
	const network = { ...field, typeExpr: 'object({ subnet = string routes = list(object({ enabled = bool, priority = number })) tags = optional(map(string)) })' };
	const uses = [{ ...binding, inputPath: ['subnet'] }];
	const local = { ...inspection, variables: [network], directBindings: uses };
	assert.equal(inputAccess(resource, local, 'parent', caller, network), undefined);
	assert.ok(inputAccess(resource, { ...local, directBindings: [{ ...binding, inputPath: ['other'] }] }, 'parent', caller, network));
	const value = { json: JSON.stringify({ subnet: '', routes: [{ enabled: false, priority: 0 }] }) };
	assert.equal(inputDecision(network, uses, value).commit, true);
	const shared = [...uses, { ...uses[0], address: 'azurerm_network_interface.second' }];
	assert.equal(inputDecision(network, shared, value).commit, false);
	assert.equal(inputDecision(network, shared, value, true).commit, true);
	assert.equal(inputDecision(network, uses, value, true).commit, true);
	for (const json of ['{', '{}', 'null', '{"subnet":"x","routes":[{"enabled":"yes"}]}', '{"subnet":"x","routes":[],"bad":true}', '{"subnet":"x","routes":[],"tags":{"password":"bad"}}']) {
		assert.ok(inputDecision(network, uses, { json }, true).error);
	}
});

test('nested callers preserve protected members and only accept known structural constraints', () => {
	for (const typeExpr of ['object({password=string})', 'object({name=string name=bool})', 'object({id=any})', 'list(string) trailing', 'object({subnet=optional(string, local.default)})']) {
		const variable = { ...field, typeExpr };
		assert.ok(inputAccess(resource, { ...inspection, variables: [variable] }, 'parent', caller, variable));
	}
	const tags = { ...field, typeExpr: 'map(string)' };
	const local = { ...inspection, variables: [tags] };
	const values = (value: unknown): FileResourceValues => ({ ...caller, attributes: { ...caller.attributes, subnet: { kind: 'literal', value } } });
	assert.equal(inputAccess(resource, local, 'parent', values({ tier: 'private' }), tags), undefined);
	assert.ok(inputAccess(resource, local, 'parent', values({ password: 'hidden' }), tags));
	assert.ok(inputAccess(resource, local, 'parent', values({ tier: null }), tags));
});

test('an alias into a list resolves the exact input while removal of a referenced entry is blocked', () => {
	const list = { ...field, typeExpr: 'object({ nics = list(object({ subnet = string })) })' };
	const alias = { ...binding, mode: 'alias' as const, inputPath: ['nics', 1, 'subnet'] };
	const local = { ...inspection, variables: [list], directBindings: [alias] };
	assert.equal(inputAccess(resource, local, 'parent', caller, list), undefined);
	assert.equal(formatUse(alias), 'subnet.nics[1].subnet via local → ip_configuration.subnet_id');
	const value = { json: JSON.stringify({ nics: [{ subnet: 'one' }, { subnet: 'two' }] }) };
	assert.equal(inputDecision(list, [alias], value).commit, true);
	assert.ok(inputDecision(list, [alias], { json: '{"nics":[]}' }, true).error);
	assert.ok(inputDecision(list, [{ ...alias, inputPath: ['nics', '1'] }], value, true).error);
	assert.ok(inputDecision({ ...list, typeExpr: 'object({ nics = set(string) })' }, [alias], value).error);
});

test('calculated lookups and transformations never grant editing but participate in shared review', () => {
	for (const mode of ['lookup', 'expression'] as const) {
		const use = { ...binding, mode, address: 'example.second' };
		assert.ok(access({ directBindings: [use] }));
		assert.equal(inputDecision(field, [use], 'new', true).commit, false);
		assert.equal(inputDecision(field, [binding, use], 'new').commit, false);
		assert.equal(inputDecision(field, [binding, use], 'new', true).commit, true);
		assert.match(formatUse(use), /read-only/);
	}
});

test('review follows child dependencies once, stops at cycles and excludes unrelated resources', () => {
	const nodes = ['nic', 'server', 'disk', 'unrelated'].map(name => ({
		name, id: name, kind: 'resource', label: name, hasSource: true, resourceType: name === 'nic' ? 'azurerm_network_interface' : 'example',
	}));
	const edges = [
		{ fromId: 'nic', toId: 'server', kind: 'reference' },
		{ fromId: 'server', toId: 'disk', kind: 'explicit' },
		{ fromId: 'disk', toId: 'server', kind: 'reference' },
		{ fromId: 'unrelated', toId: 'nic', kind: 'reference' },
	];
	const uses = reviewUses({ ...inspection, graph: { ...graph, nodes, edges } }, field.name);
	assert.deepEqual(affectedResources(uses), [binding.address, 'example.disk', 'example.server']);
	assert.equal(inputDecision(field, uses, 'new').commit, false);
	assert.equal(inputDecision(field, uses, 'new', true).commit, true);
	assert.equal(inputDecision(field, uses.slice(1), 'new', true).commit, false);
});

test('nested calls to the same source require matching revisions and review by full instance path', () => {
	const call = (name: string) => ({ ...binding, address: 'module.' + name, path: 'subnet' });
	const nested = (names: string[], parent = inspection) => ({
		...parent, childModules: names.map(name => ({ name, source, isLocal: true })), directBindings: names.map(call),
	});
	const entry = (path: string[], item = inspection) => ({ loading: false, inspection: {
		...item, modulePath: ['network', ...path], parentRevision: 'child', passedInputs: path.length ? ['subnet'] : [],
	} });
	const cache = {
		network: entry([], nested(['east', 'west'])),
		'network.east': entry(['east'], nested(['vm'])),
		'network.east.vm': entry(['east', 'vm']),
		'network.west': entry(['west']),
	};
	const result = resolveCalls(cache, 'network')!;
	assert.equal(access(result), undefined);
	const uses = reviewUses(result, field.name);
	assert.deepEqual(affectedResources(uses), ['module.east.module.vm.' + binding.address, 'module.west.' + binding.address]);
	assert.equal(inputDecision(field, uses, 'new').commit, false);
	assert.equal(inputDecision(field, uses, 'new', true).commit, true);
	const leaf = cache['network.east.vm'].inspection;
	for (const patch of [{ parentRevision: 'stale' }, { callerRevision: 'old' }, { variables: [{ ...field, sensitive: true }] },
		{ modulePath: ['network', 'west'] }, { graph: { ...graph, architectureId: 'other' } }]) {
		const stale = resolveCalls({ ...cache, 'network.east.vm': { loading: false, inspection: { ...leaf, ...patch } } }, 'network')!;
		assert.ok(access(stale));
	}
	const repeated = entry([], { ...inspection, directBindings: [binding, { ...call('west'), mode: 'expression' }] });
	assert.ok(access(resolveCalls({ ...cache, network: repeated }, 'network')!));
});

test('a forwarded list member keeps the index and combines the child attribute path', () => {
	const parent = { ...inspection, childModules: [{ name: 'vm', source, isLocal: true }],
		directBindings: [{ input: 'network', inputPath: ['nics', 1], address: 'module.vm', path: 'subnet' }] };
	const root = { network: { loading: false, inspection: parent } };
	assert.deepEqual(resolveCalls(root, 'network')?.pendingCalls, [['network', 'vm']]);
	const child: HostModuleInspection = { ...inspection, modulePath: ['network', 'vm'], parentRevision: 'child',
		passedInputs: ['subnet'], variables: [{ ...field, typeExpr: 'object({ id = string })' }],
		directBindings: [{ ...binding, inputPath: ['id'], mode: 'alias' }] };
	const resolved = resolveCalls({ ...root, 'network.vm': { loading: false, inspection: child } }, 'network');
	assert.deepEqual(resolved?.directBindings, [{ ...binding, input: 'network', address: 'module.vm.' + binding.address,
		inputPath: ['nics', 1, 'id'], mode: 'alias' }]);
});

test('literal counts expand by call path, require shared approval and never truncate a large review', () => {
	const entry = (path: string[], count?: number) => ({ loading: false, inspection: {
		...inspection, modulePath: ['network', ...path], parentRevision: 'child', passedInputs: path.length ? ['subnet'] : [],
		...(count ? { childModules: [{ name: 'vm', source, isLocal: true }],
			directBindings: [{ input: 'subnet', address: 'module.vm', path: 'subnet', mode: 'counted' as const, count }] } : {}),
	} });
	const instances = (count: number) => resolveCalls({
		network: entry([], count), 'network.vm': entry(['vm'], count), 'network.vm.vm': entry(['vm', 'vm']),
	}, 'network')!;
	const root = instances(2);
	assert.equal(access(root), undefined);
	const uses = reviewUses(root, field.name);
	assert.deepEqual(affectedResources(uses), [0, 1].flatMap(i => [0, 1].map(j =>
		'module.vm[' + i + '].module.vm[' + j + '].' + binding.address)));
	assert.equal(inputDecision(field, uses, 'new').commit, false);
	assert.equal(inputDecision(field, uses, 'new', true).commit, true);
	assert.ok(access(instances(32)));
});
