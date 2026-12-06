import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import { addressFindings, nextFreeRange, networkSubnets, ipv4Range } from './networkAddressing.ts';

const setup = () => {
	const architecture = sampleArchitecture();
	const network = architecture.resources.find(resource => resource.id === 'network')!;
	const subnet = architecture.resources.find(resource => resource.id === 'subnet')!;
	const spaceKey = Object.keys(network.settings).find(key => /address/i.test(key))!;
	const prefixKey = Object.keys(subnet.settings).find(key => /address/i.test(key))!;
	network.settings[spaceKey] = '10.20.0.0/16'; subnet.settings[prefixKey] = '10.20.0.0/24';
	return { architecture, network, subnet, prefixKey };
};

test('the next free subnet range skips ranges already used in the network', () => {
	const { architecture, network } = setup();
	assert.deepEqual(networkSubnets(architecture, network).map(item => item.id), ['subnet']);
	assert.equal(nextFreeRange(architecture, network), '10.20.1.0/24');
	assert.equal(nextFreeRange(architecture, network, 26), '10.20.1.0/26');
});

test('subnet ranges: empty entries, host bits set and overlapping subnets are flagged', () => {
	const { architecture, subnet, prefixKey } = setup();
	assert.deepEqual(addressFindings(architecture), []);
	subnet.settings[prefixKey] = '[""]';
	assert.match(addressFindings(architecture)[0].message, /empty/);
	subnet.settings[prefixKey] = '10.20.1.5/24';
	assert.match(addressFindings(architecture)[0].message, /Use 10\.20\.1\.0\/24/);
	subnet.settings[prefixKey] = '10.20.0.0/24';
	architecture.resources.push({ ...subnet, id: 'subnet-2', name: 'snet-two', settings: { ...subnet.settings, [prefixKey]: '10.20.0.128/25' } });
	const overlap = addressFindings(architecture).find(item => item.resourceId === 'subnet-2');
	assert.match(overlap!.message, /overlaps 10\.20\.0\.0\/24/);
	assert.equal(ipv4Range('10.0.0.0/33'), undefined);
});

test('fields set by a Terraform expression are not reported as missing', async () => {
	const { projectGraphSnapshotToArchitecture } = await import('./serviceAdapter.ts');
	const { architectureDiagnostics } = await import('./diagnostics.ts');
	const node = (type: string, name: string) => ({ id: type + '.' + name, kind: 'resource', resourceType: type, name, label: name, hasSource: true });
	const { architecture } = projectGraphSnapshotToArchitecture({ workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: '1'.repeat(64), status: 'complete', diagnostics: [], edges: [], nodes: [node('azurerm_subnet', 'app')] });
	const before = architectureDiagnostics(architecture).filter(item => /resource_group_name|virtual_network_name/.test(item.message));
	assert.ok(before.length > 0);
	const subnet = { ...architecture.resources[0], terraformExtras: { attrs: { resource_group_name: { $expr: 'azurerm_resource_group.rg.name' }, virtual_network_name: { $expr: 'azurerm_virtual_network.net.name' } }, blocks: [] } };
	const after = architectureDiagnostics({ ...architecture, resources: [subnet] }).filter(item => /resource_group_name|virtual_network_name/.test(item.message));
	assert.deepEqual(after.map(item => item.message), []);
});

test('Terraform-rejected network shapes are caught before a plan', async () => {
	const { terraformCode } = await import('./terraformProjection.ts');
	const { architecture, network } = setup();
	const spaceKey = Object.keys(network.settings).find(key => /address/i.test(key))!;
	network.settings[spaceKey] = '';
	assert.ok(addressFindings(architecture).some(item => item.resourceId === 'network' && /Address space is required/.test(item.message)));
	network.settings[spaceKey] = '10.20.0.0/16';
	network.blocks = [{ id: 'b1', type: 'subnet', values: { address_prefixes: '[""]' }, blocks: [] }];
	const messages = addressFindings(architecture).filter(item => item.resourceId === 'network').map(item => item.message);
	assert.ok(messages.some(message => /empty entry/.test(message)));
	assert.ok(messages.some(message => /needs a name/.test(message)));
	// The blank entry is never written to Terraform.
	assert.ok(!/""/.test(terraformCode(architecture, 'network')));
});
