import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Resource } from './model.ts';
import { customSource, orderModules, requiredInputs, inputKey, moduleFor, moduleMatches, moduleOutputs, readyModules } from './readyModules.ts';
import { bindingKey, eligibleReferenceTargets, fieldDefinition } from './fieldBindings.ts';
import { moduleInputDefinition } from './referenceInference.ts';
import { resourceDefinition } from './fixture.ts';
import { hydrateResourceValues } from './resourceValues.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';
import { buildDraftSavePayload } from './serviceAdapter.ts';
import { terraformCode } from './terraformProjection.ts';
import { resourceFormIssues } from './formDefinition.ts';
import { resourceIdentity } from './resourceIdentity.ts';

const base = sampleArchitecture();
const aws = readyModules.find(item => item.address === 'terraform-aws-modules/vpc/aws')!;
const resource: Resource = {
	id: 'net', name: 'network', terraformName: 'network', provider: 'aws', kind: 'module', region: '',
	settings: { Source: aws.address, Version: aws.version, 'Source type': 'Registry' },
	positions: { visual: { x: 20, y: 60 }, technical: { x: 20, y: 60 } }, blocks: [], sourceFile: 'main.tf'
};
const added = historyReducer(createHistory({ ...base, resources: [], connections: [] }), { type: 'add', resource });

test('the catalogue pins every module and matches agent hits without trusting arbitrary suggestions', () => {
	assert.ok(readyModules.length >= 10);
	assert.equal(new Set(readyModules.map(item => item.name)).size, readyModules.length);
	for (const item of readyModules) {
		assert.match(item.version, /^\d+\.\d+\.\d+$/);
		assert.ok(item.terms && item.license && item.resources.length && Object.keys(item.outputs).length);
		assert.equal(moduleMatches('some meaning', [item.typeName])[0], item);
		assert.equal(moduleMatches(item.address, [])[0], item);
	}
	assert.deepEqual(moduleMatches('unrelated', ['x/y/z@latest']), []);
	assert.equal(customSource('Git', 'git::https://example.com/foo.git', 'main'), undefined);
	assert.equal(customSource('Git', 'git::https://example.com/foo.git', 'a'.repeat(40)), 'git::https://example.com/foo.git?ref=' + 'a'.repeat(40));
	assert.equal(customSource('Local', './modules/app', ''), './modules/app');
	assert.equal(customSource('Local', './bad"\n}', ''), undefined);
});

test('save, rehydrate from files and undo distinguish false, true and absent', () => {
	assert.doesNotMatch(terraformCode(added.present), /enable_nat_gateway/);
	const settings = { ...resource.settings, [inputKey('enable_nat_gateway')]: 'false', [inputKey('private_subnets')]: '["10.0.0.0/24"]', [inputKey('name')]: '"demo"' };
	const changed = historyReducer(added, { type: 'update', id: 'net', patch: { settings } });
	const saved = buildDraftSavePayload(changed.present, 'main.tf', 'net', undefined, added.present);
	assert.match(saved.contents, /module "network" \{/);
	assert.match(saved.contents, /source\s*=\s*"terraform-aws-modules\/vpc\/aws"/);
	assert.match(saved.contents, /version\s*=\s*"6\.9\.0"/);
	assert.match(saved.contents, /enable_nat_gateway\s*=\s*false/);
	assert.match(saved.contents, /private_subnets\s*=\s*\["10.0.0.0\/24"\]/);
	const snapshot = { nodes: [{ id: 'net', kind: 'module', name: 'network' }] } as unknown as HostGraphSnapshot;
	const reopened = hydrateResourceValues({ ...added.present, resources: [{ ...resource, provider: 'azure', settings: {} }] }, snapshot, [{
		address: 'module.network', file: 'main.tf', blocks: [], attributes: Object.fromEntries(Object.entries({
			source: aws.address, version: aws.version, enable_nat_gateway: false, private_subnets: ['10.0.0.0/24'], name: 'demo'
		}).map(([key, value]) => [key, { kind: 'literal' as const, value }]))
	}]);
	assert.equal(moduleFor(reopened.resources[0]), aws);
	assert.equal(reopened.resources[0].provider, 'aws');
	assert.equal(terraformCode(reopened), saved.contents);
	const enabled = historyReducer(changed, { type: 'update', id: 'net', patch: { settings: { ...settings, [inputKey('enable_nat_gateway')]: 'true' } } });
	assert.match(terraformCode(enabled.present), /enable_nat_gateway\s*=\s*true/);
	assert.equal(terraformCode(historyReducer(enabled, { type: 'undo' }).present), saved.contents);
	assert.doesNotMatch(terraformCode(historyReducer(changed, { type: 'undo' }).present), /enable_nat_gateway/);
	assert.equal(historyReducer(added, { type: 'undo' }).present.resources.length, 0);
});

test('references go both directions and prevent a cycle', () => {
	const vm = base.resources.find(r => r.name === 'vm-application')!;
	const target = { kind: 'setting' as const, name: 'Size' };
	const definition = fieldDefinition(vm, target);
	const full = { ...base, resources: [...base.resources, resource] };
	assert.ok(moduleOutputs(resource).some(output => output.name === 'vpc_id'));
	assert.ok(!eligibleReferenceTargets(full, vm, definition).some(c => c.resource.kind === 'module'), 'a size field lists no module outputs');
	const box: Resource = {
		id: 'box', name: 'box', terraformName: 'box', provider: 'aws', kind: 'generic', region: '',
		settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
		catalogue: { type: 'aws_instance', label: 'Instance', service: 'Compute', category: 'Compute', icon: '', fields: [{ name: 'vpc_id', type: 'string', description: 'VPC.' }] },
	};
	const board = { ...full, resources: [...full.resources, box] };
	const vpc = fieldDefinition(box, { kind: 'setting', name: 'vpc_id' });
	assert.deepEqual(vpc?.refTypes, ['aws_vpc']);
	assert.ok(eligibleReferenceTargets(board, box, vpc).some(c => c.expression === 'module.network.vpc_id'));
	assert.ok(!eligibleReferenceTargets(board, box, vpc).some(c => c.expression === 'module.network.vpc_cidr_block'));
	const linked = historyReducer(createHistory(board), { type: 'bindResourceRef', id: box.id, target: { kind: 'setting', name: 'vpc_id' }, refs: [{ resourceId: 'net', attribute: 'vpc_id' }] });
	assert.match(terraformCode(linked.present, box.id), /module\.network\.vpc_id/);
	const reverse = { ...resource, resourceRefs: { [bindingKey({ kind: 'setting', name: inputKey('name') })]: { refs: [{ resourceId: vm.id, attribute: 'name' }] } } };
	const other = { ...base, resources: [...base.resources, reverse] };
	assert.ok(terraformCode(other, 'net').includes(resourceIdentity(vm) + '.name'));
	assert.deepEqual(resourceFormIssues(reverse, [], other), []);
	const closed = { ...board, resources: board.resources.map(item => item.id === 'net' ? { ...item, resourceRefs: { [bindingKey({ kind: 'setting', name: inputKey('name') })]: { refs: [{ resourceId: box.id, attribute: 'name' }] } } } : item) };
	assert.ok(!eligibleReferenceTargets(closed, box, vpc).some(c => c.resource.id === 'net'));
});

test('every module input uses the same reference rule as a resource argument', () => {
	const piece = (id: string, type: string, provider: Resource['provider'], name: string): Resource => ({
		id, name, terraformName: name, provider, kind: 'generic', region: '', settings: {}, blocks: [],
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
		catalogue: { type, label: type, service: 'Network', category: 'Network', icon: '', fields: [] },
	});
	const owner: Resource = { ...resource, id: 'mod' };
	const network: Resource = { ...resource, id: 'net' };
	const board = { ...base, resources: [piece('rg', 'azurerm_resource_group', 'azure', 'apps'), piece('nic', 'azurerm_network_interface', 'azure', 'nic'), piece('proj', 'google_project', 'gcp', 'proj'), owner, network], items: [], connections: [] };
	assert.deepEqual(eligibleReferenceTargets(board, owner, moduleInputDefinition('azure', 'resource_group_name', { type: 'string' })).map(item => item.expression), ['azurerm_resource_group.apps.name']);
	assert.deepEqual(eligibleReferenceTargets(board, owner, moduleInputDefinition('gcp', 'project_id', { type: 'string' })).map(item => item.expression), ['google_project.proj.project_id']);
	assert.deepEqual(eligibleReferenceTargets(board, owner, moduleInputDefinition('azure', 'location', { type: 'string' })), []);
	assert.deepEqual(eligibleReferenceTargets(board, owner, moduleInputDefinition('aws', 'name', { type: 'string' })), []);
	const vpcTargets = eligibleReferenceTargets(board, owner, moduleInputDefinition('aws', 'vpc_id', { type: 'string' })).map(item => item.expression);
	assert.ok(vpcTargets.includes('module.network.vpc_id'));
	assert.ok(!vpcTargets.includes('module.network.vpc_cidr_block'));
	assert.ok(!vpcTargets.some(item => item.startsWith('azurerm_') || item.startsWith('google_')));
	for (const item of readyModules) {
		for (const [inputName, field] of Object.entries(item.inputs)) {
			const definition = moduleInputDefinition(item.provider, inputName, field);
			const targets = eligibleReferenceTargets(board, owner, definition);
			const label = item.address + ' ' + inputName;
			if (!definition.refTypes?.length) { assert.deepEqual(targets, [], label); continue; }
			for (const target of targets) {
				if (target.resource.kind === 'module') { assert.notEqual(target.attribute, 'vpc_cidr_block', label); continue; }
				assert.ok(definition.refTypes.includes(resourceDefinition(target.resource).type), label + ' -> ' + target.expression);
			}
		}
	}
});

test('module browsing keeps search relevance, filters providers and sorts without changing the original', () => {
	const hits = [...readyModules].reverse();
	const names = hits.map(item => item.name);
	assert.deepEqual(orderModules(hits, 'name', '').map(m => m.name), names.sort((a, b) => a.localeCompare(b, 'en')));
	assert.deepEqual(orderModules(hits, 'required', '').map(m => requiredInputs(m).length), hits.map(m => requiredInputs(m).length).sort((a, b) => a - b));
	assert.deepEqual(orderModules(hits, 'match', ''), [...readyModules].reverse());
	assert.deepEqual(orderModules(hits, 'match', 'aws'), hits.filter(m => m.provider === 'aws'));
	assert.deepEqual(orderModules([aws], 'required', 'azure'), []);
});
