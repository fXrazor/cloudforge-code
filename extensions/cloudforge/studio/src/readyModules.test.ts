import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Resource } from './model.ts';
import { customSource, orderModules, requiredInputs, inputKey, moduleFor, moduleMatches, moduleOutputs, readyModules } from './readyModules.ts';
import { bindingKey, eligibleReferenceTargets, fieldDefinition } from './fieldBindings.ts';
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
	assert.ok(eligibleReferenceTargets(full, vm, definition).some(c => c.expression === 'module.network.vpc_id'));
	const linked = historyReducer(createHistory(full), { type: 'bindResourceRef', id: vm.id, target, refs: [{ resourceId: 'net', attribute: 'vpc_id' }] });
	assert.match(terraformCode(linked.present, vm.id), /module\.network\.vpc_id/);
	const reverse = { ...resource, resourceRefs: { [bindingKey({ kind: 'setting', name: inputKey('name') })]: { refs: [{ resourceId: vm.id, attribute: 'name' }] } } };
	const other = { ...base, resources: [...base.resources, reverse] };
	assert.ok(terraformCode(other, 'net').includes(resourceIdentity(vm) + '.name'));
	assert.deepEqual(resourceFormIssues(reverse, [], other), []);
	assert.ok(!eligibleReferenceTargets(other, vm, definition).some(c => c.resource.id === 'net'));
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

test('Entra modules have their own filter and preserve their pins, inputs and outputs in Terraform', () => {
	const hits = orderModules(moduleMatches('Entra ID', []), 'name', 'azuread');
	assert.ok(hits.length >= 19);
	assert.ok(moduleMatches('Azure AD app registration', []).some(item => item.address === 'microsoftexpert/application/azuread'));
	assert.ok(moduleMatches('GKE', []).some(item => item.address === 'terraform-google-modules/kubernetes-engine/google'));
	assert.ok(hits.every(item => item.address.endsWith('/azuread')));
	assert.equal(orderModules(hits, 'name', 'azure').length, 0);
	const group = hits.find(item => item.address === 'microsoftexpert/group/azuread')!;
	assert.deepEqual(requiredInputs(group), ['display_name']);
	const team: Resource = { ...resource, provider: group.provider, name: 'team', terraformName: 'team',
		settings: { Source: group.address, Version: group.version, 'Source type': 'Registry', [inputKey('display_name')]: '"Operations"' } };
	const code = terraformCode({ ...added.present, resources: [team] });
	assert.match(code, /source\s*=\s*"microsoftexpert\/group\/azuread"/);
	assert.match(code, /version\s*=\s*"1\.0\.0"/);
	assert.match(code, /display_name\s*=\s*"Operations"/);
	assert.ok(moduleOutputs(team).some(o => o.name === 'object_id'));
});

test('every published interface preserves its pin and variable references after reopening', () => {
	const snapshot = { nodes: [{ id: 'net', kind: 'module', name: 'network' }] } as unknown as HostGraphSnapshot;
	for (const item of readyModules) {
		const names = Object.keys(item.inputs);
		const attributes = Object.fromEntries(names.map(name => [name, { kind: 'expression' as const, text: 'var.' + name }]));
		const reopened = hydrateResourceValues({ ...added.present, resources: [{ ...resource, settings: {} }] }, snapshot, [{
			address: 'module.network', file: 'main.tf', blocks: [], attributes: {
				...attributes, source: { kind: 'literal', value: item.address }, version: { kind: 'literal', value: item.version }
			}
		}]);
		const restored = reopened.resources[0];
		assert.equal(moduleFor(restored), item, item.typeName);
		assert.equal(restored.provider, item.provider, item.typeName);
		const settings = Object.fromEntries(names.map(name => [inputKey(name), '=var.' + name]));
		const expected = { ...resource, provider: item.provider,
			settings: { ...settings, Source: item.address, Version: item.version, 'Source type': 'Registry' } };
		const code = terraformCode(reopened);
		assert.equal(code, terraformCode({ ...added.present, resources: [expected] }), item.typeName);
		assert.equal(code.match(/= var\./g)?.length ?? 0, names.length, item.typeName);
		assert.deepEqual(moduleOutputs(restored).map(o => o.name), Object.keys(item.outputs), item.typeName);
	}
});
