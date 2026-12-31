import { inputPatch } from './localInputs.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Resource } from './model.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { subnetFields, customSource, orderModules, requiredInputs, inputKey, moduleFor, moduleMatches, moduleOutputs, readyModules } from './readyModules.ts';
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

test('editing an exposed local NIC input changes the parent module only and supports Undo', () => {
	const nic = { ...resource, settings: { Source: './modules/nic', Version: '', 'Source type': 'Local' } };
	const before = createHistory({ ...base, resources: [nic], connections: [] });
	const text = terraformCode(before.present);
	const vm = base.resources.find(r => r.name === 'vm-application')!;
	const linked = { ...nic, ...inputPatch(nic, 'subnet', { resourceId: vm.id, attribute: 'id' }) };
	assert.ok(terraformCode({ ...base, resources: [...base.resources, linked] }, nic.id).includes(resourceIdentity(vm) + '.id'));
	const variable = { id: 'v', name: 'network_id', type: 'string' as const, sensitive: false, description: '' };
	const bound = { ...nic, ...inputPatch(nic, 'subnet', { variableId: variable.id }) };
	assert.match(terraformCode({ ...before.present, variables: [variable], resources: [bound] }, nic.id), /var\.network_id/);
	const changed = historyReducer(before, { type: 'update', id: nic.id, patch: inputPatch(nic, 'subnet', 'private') });
	const code = terraformCode(changed.present);
	assert.match(code, /subnet\s*=\s*"private"/);
	assert.doesNotMatch(code, /subnet_id|azurerm_network_interface/);
	assert.equal(terraformCode(historyReducer(changed, { type: 'undo' }).present), text);
	const saved = buildDraftSavePayload(changed.present, 'main.tf', undefined, undefined, before.present);
	assert.match(saved.contents, /subnet\s*=\s*"private"/);
	assert.equal(saved.fileName, 'main.tf');
	for (const value of [true, false, '']) {
		const next = historyReducer(before, { type: 'update', id: nic.id, patch: inputPatch(nic, 'enabled', value) });
		assert.ok(terraformCode(next.present).split('\n').some(line => line.trim().startsWith('enabled') && line.trim().endsWith(JSON.stringify(value))));
	}
});

test('a reviewed nested edit is one undoable change to the caller and escapes interpolation', () => {
	const nic = { ...resource, settings: { Source: './modules/nic', Version: '', 'Source type': 'Local' } };
	const before = createHistory({ ...base, resources: [nic], connections: [] });
	const nested = { subnet: 'private', tags: { note: '\u0024{var.keep_literal}' }, routes: [{ priority: 0, enabled: false }, { priority: 1, enabled: true }] };
	const patch = inputPatch(nic, 'network', { json: JSON.stringify(nested) });
	const changed = historyReducer(before, { type: 'update', id: nic.id, patch });
	const text = terraformCode(changed.present);
	assert.match(text, /network\s*=\s*\{"subnet":"private"/);
	assert.match(text, /"priority":0,"enabled":false/);
	assert.ok(text.includes('$$' + '{var.keep_literal}'));
	assert.doesNotMatch(text, /subnet_id|azurerm_network_interface/);
	const undo = historyReducer(changed, { type: 'undo' });
	assert.equal(terraformCode(undo.present), terraformCode(before.present));
	assert.equal(terraformCode(historyReducer(undo, { type: 'redo' }).present), text);
	const reset = historyReducer(changed, { type: 'update', id: nic.id, patch: inputPatch(changed.present.resources[0], 'network', undefined) });
	assert.equal(terraformCode(reset.present), terraformCode(before.present));
});

test('Azure VM 0.23.0 changes one keyed subnet in the caller and preserves other NICs, defaults and Undo', () => {
	const item = readyModules.find(m => m.typeName === 'Azure/avm-res-compute-virtualmachine/azurerm@0.23.0')!;
	const key = inputKey('network_interfaces');
	const network = {
		second: { name: 'nic-b', ip_configurations: { a: { name: 'primary', private_ip_subnet_resource_id: 'untouched' } } },
		first: { name: 'nic-a', ip_configurations: {
			b: { name: 'backup', private_ip_address: '10.0.0.4' },
			a: { name: 'primary', private_ip_subnet_resource_id: 'old-subnet', is_primary_ipconfiguration: true },
		} },
	};
	const raw = JSON.stringify(network);
	const vm: Resource = { ...resource, provider: 'azure', settings: { Source: item.address, Version: item.version, [key]: raw } };
	assert.match(resourceGraphic(vm).icon, /azure-virtual-machine.svg$/);
	const iconOverride = { provider: 'azure' as const, icon: 'custom.svg', label: 'Custom' };
	assert.equal(resourceGraphic({ ...vm, iconOverride }).icon, iconOverride.icon);
	assert.deepEqual(subnetFields({ ...item, source: 'other' }, raw), []);
	for (const invalid of ['=var.network', '{', '[]', '{"a":null}']) { assert.deepEqual(subnetFields(item, invalid), []); }
	const row = subnetFields(item, raw).find(r => r.nicKey === 'first' && r.ipKey === 'a')!;
	assert.equal(row.value, 'old-subnet');
	const value = row.update('new-subnet');
	assert.equal(value, raw.replace('old-subnet', 'new-subnet'));
	const before = createHistory({ ...base, resources: [vm], connections: [] });
	const changed = historyReducer(before, { type: 'update', id: vm.id, patch: { settings: { ...vm.settings, [key]: value } } });
	const saved = buildDraftSavePayload(changed.present, 'main.tf', undefined, undefined, before.present);
	const original = terraformCode(before.present);
	assert.ok(saved.contents.includes('new-subnet'));
	assert.equal(saved.contents, original.replace('old-subnet', 'new-subnet'));
	assert.doesNotMatch(saved.contents, /create_public_ip_address|data_disk_managed_disks|admin_password/);
	const undo = historyReducer(changed, { type: 'undo' });
	assert.equal(terraformCode(undo.present), original);
	assert.equal(terraformCode(historyReducer(undo, { type: 'redo' }).present), saved.contents);
	const snapshot = { nodes: [{ id: 'net', kind: 'module', name: 'network' }] } as unknown as HostGraphSnapshot;
	const reopened = hydrateResourceValues({ ...before.present, resources: [{ ...vm, settings: {} }] }, snapshot, [{
		address: 'module.network', file: 'main.tf', blocks: [], attributes: {
			source: { kind: 'literal', value: item.address }, version: { kind: 'literal', value: item.version },
			network_interfaces: { kind: 'literal', value: JSON.parse(value) },
		},
	}]);
	assert.equal(terraformCode(reopened), saved.contents);
});

test('the VM pilot splices a single subnet reference and preserves every other expression and comment', () => {
	const item = readyModules.find(m => m.typeName === 'Azure/avm-res-compute-virtualmachine/azurerm@0.23.0')!;
	const raw = `={
  "main-nic" = {
    name = var.nic_name
    ip_configurations = {
      first = { name = "ip", private_ip_subnet_resource_id = azurerm_subnet.old.id } # keep this
      second = { name = "ip2", private_ip_subnet_resource_id = var.subnet }
      third = { name = "ip3", private_ip_subnet_resource_id = local.subnets[var.key] }
      fourth = { name = "ip4", private_ip_subnet_resource_id = "literal" }
    }
  }
}`;
	const rows = subnetFields(item, raw);
	assert.deepEqual(rows.map(r => r.ipKey), ['first', 'second', 'fourth']);
	assert.equal(rows[0].reference, 'azurerm_subnet.old.id');
	const next = rows[0].update('', 'var.new_id');
	assert.equal(next, raw.replace('azurerm_subnet.old.id', 'var.new_id'));
	assert.equal(rows[0].update('', 'var.id }'), raw);
	assert.equal(rows[1].update('literal'), raw.replace('var.subnet ', '"literal" '));
	assert.equal(rows[2].update('new'), raw.replace('"literal"', '"new"'));
	const key = inputKey('network_interfaces');
	const vm: Resource = { ...resource, provider: 'azure', settings: { Source: item.address, Version: item.version, [key]: raw } };
	const before = createHistory({ ...base, resources: [vm], connections: [] });
	const changed = historyReducer(before, { type: 'update', id: vm.id, patch: { settings: { ...vm.settings, [key]: next } } });
	const saved = buildDraftSavePayload(changed.present, 'main.tf', undefined, undefined, before.present);
	assert.equal(saved.contents, terraformCode(before.present).replace('azurerm_subnet.old.id', 'var.new_id'));
	assert.ok(saved.contents.includes('# keep this'));
	assert.equal(terraformCode(historyReducer(changed, { type: 'undo' }).present), terraformCode(before.present));
	for (const invalid of [raw.slice(0, -1), raw.replace('second =', 'first ='), raw.replace('first =', '(var.key) ='), '=merge(var.nics, {})']) {
		assert.deepEqual(subnetFields(item, invalid), []);
	}
});

test('renames update only exact Azure subnet references in the same undo step', () => {
	const item = readyModules.find(m => m.typeName === 'Azure/avm-res-compute-virtualmachine/azurerm@0.23.0')!;
	const key = inputKey('network_interfaces');
	const raw = `=merge(var.base, {
		main = {
			name = "azurerm_subnet.old.id"
			ip_configurations = {
				first = { private_ip_subnet_resource_id = azurerm_subnet.old.id }
				next = { private_ip_subnet_resource_id = var.subnet }
				last = { private_ip_subnet_resource_id = azurerm_subnet.old.id } # azurerm_subnet.old.id
			}
		}
	})`;
	assert.equal(subnetFields(item, raw).length, 3);
	assert.equal(subnetFields(item, raw.replace('})', '}, var.wins)')).length, 0);
	const vm: Resource = { ...resource, provider: 'azure', settings: { Source: item.address, Version: item.version, [key]: raw } };
	const subnet: Resource = { ...resource, id: 'sub', kind: 'subnet', provider: 'azure', name: 'old', terraformName: 'old', settings: {} };
	const variable = { id: 'v', name: 'subnet', type: 'string' as const, sensitive: false, description: '' };
	const before = createHistory({ ...base, variables: [variable], resources: [vm, subnet], connections: [] });
	const display = historyReducer(before, { type: 'update', id: 'sub', patch: { name: 'display' } });
	assert.equal(display.present.resources[0].settings[key], raw);
	const changed = historyReducer(before, { type: 'update', id: 'sub', patch: { terraformName: 'private_network' } });
	const expected = raw.replaceAll('= azurerm_subnet.old.id', '= azurerm_subnet.private_network.id');
	assert.equal(changed.present.resources[0].settings[key], expected);
	const renamed = historyReducer(changed, { type: 'saveVariable', variable: { ...variable, name: 'new_subnet' } });
	assert.equal(renamed.present.resources[0].settings[key], expected.replace('var.subnet', 'var.new_subnet'));
	const undo = historyReducer(renamed, { type: 'undo' });
	assert.equal(terraformCode(undo.present), terraformCode(changed.present));
	assert.equal(terraformCode(historyReducer(undo, { type: 'undo' }).present), terraformCode(before.present));
	const other = { ...subnet, settings: { note: 'var.subnet' } };
	const blocked = createHistory({ ...before.present, resources: [vm, other] });
	assert.equal(historyReducer(blocked, { type: 'saveVariable', variable: { ...variable, name: 'renamed' } }).present, blocked.present);
});

test('whole-map renames retain the wrapper, source variables and fixed version through save and undo', () => {
	const item = readyModules.find(m => m.typeName === 'Azure/avm-res-compute-virtualmachine/azurerm@0.23.0')!;
	const key = inputKey('network_interfaces');
	const value = { primary: { name: 'nic', ip_configurations: { one: { name: 'primary', private_ip_subnet_resource_id: 'id' } } } };
	const variable = { id: 'n', name: 'networks', type: 'object' as const, value, sensitive: false, description: '' };
	for (const raw of ['=var.networks', '=tomap( var.networks )']) {
		const vm: Resource = { ...resource, provider: 'azure', settings: { Source: item.address, Version: item.version, [key]: raw } };
		const before = createHistory({ ...base, variables: [variable], resources: [vm], connections: [] });
		const next = historyReducer(before, { type: 'saveVariable', variable: { ...variable, name: 'interfaces' } });
		assert.equal(next.present.resources[0].settings[key], raw.replace('var.networks', 'var.interfaces'));
		assert.equal(next.present.variables?.[0].value, value);
		const saved = buildDraftSavePayload(next.present, 'main.tf', undefined, undefined, before.present);
		assert.ok(saved.contents.includes('var.interfaces'));
		assert.ok(saved.contents.includes(item.version));
		assert.equal(terraformCode(historyReducer(next, { type: 'undo' }).present), terraformCode(before.present));
	}
});
