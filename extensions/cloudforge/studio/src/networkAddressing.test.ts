import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleArchitecture } from './fixture.ts';
import {
	addressFindings,
	addressHint,
	addressRanges,
	AZURE_SUBNET_DELEGATIONS,
	buildDelegationBlock,
	evaluateCidrExpression,
	formatIpv6Cidr,
	formatUtilizationLabel,
	inlineSubnetsToConvert,
	ipv4Range,
	ipv6Range,
	networkAddressPlan,
	networkSubnets,
	nextFreeRange,
	planMultiAzSubnets,
	reservedSubnetRule,
	subnetDelegationRule,
	subnetRangeFieldBinding,
	subnetSeedSettings,
	usableHostCount,
} from './networkAddressing.ts';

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

test('usableHostCount accounts for cloud-provider reserved addresses', () => {
	assert.equal(usableHostCount(24, 'azure'), 251);
	assert.equal(usableHostCount(26, 'azure'), 59);
	assert.equal(usableHostCount(27, 'azure'), 27);
	assert.equal(usableHostCount(29, 'azure'), 3);
	assert.equal(usableHostCount(30, 'azure'), 0);
	assert.equal(usableHostCount(24, 'aws'), 251);
	assert.equal(usableHostCount(28, 'aws'), 11);
	assert.equal(usableHostCount(24, 'gcp'), 252);
	assert.equal(usableHostCount(29, 'gcp'), 4);
});

test('reserved Azure subnets enforce exact names and minimum CIDR sizes', () => {
	assert.equal(reservedSubnetRule('GatewaySubnet')?.minPrefix, 27);
	assert.equal(reservedSubnetRule('AzureFirewallSubnet')?.minPrefix, 26);
	assert.equal(reservedSubnetRule('AzureBastionSubnet')?.minPrefix, 26);
	assert.equal(reservedSubnetRule('AzureFirewallManagementSubnet')?.minPrefix, 26);
	assert.equal(reservedSubnetRule('RouteServerSubnet')?.minPrefix, 27);

	const { architecture, subnet, prefixKey } = setup();
	// GatewaySubnet with /28 is too small (needs /27 or larger).
	subnet.name = 'GatewaySubnet';
	subnet.settings[prefixKey] = '10.20.1.0/28';
	const gwErrors = addressFindings(architecture).filter(item => item.resourceId === subnet.id && item.severity === 'error');
	assert.ok(gwErrors.some(item => /GatewaySubnet/.test(item.message) && /\/27/.test(item.message)));

	// GatewaySubnet with /27 passes.
	subnet.settings[prefixKey] = '10.20.1.0/27';
	assert.equal(addressFindings(architecture).filter(item => item.resourceId === subnet.id).length, 0);

	// AzureFirewallSubnet with /27 is too small (needs /26 or larger).
	subnet.name = 'AzureFirewallSubnet';
	subnet.settings[prefixKey] = '10.20.1.0/27';
	assert.ok(addressFindings(architecture).some(item => item.resourceId === subnet.id && item.severity === 'error' && /\/26/.test(item.message)));

	// Near-miss reserved subnet name warns with exact required spelling.
	subnet.name = 'gateway_subnet';
	subnet.settings[prefixKey] = '10.20.1.0/27';
	assert.ok(addressFindings(architecture).some(item => item.resourceId === subnet.id && item.severity === 'warning' && /GatewaySubnet/.test(item.message)));

	// Subnet hint shows usable host count (Azure reserves 5).
	subnet.name = 'AzureBastionSubnet';
	subnet.settings[prefixKey] = '10.20.1.0/26';
	const hint = addressHint(architecture, subnet, 'address_prefixes');
	assert.ok(hint);
	assert.match(hint.text, /59 usable/);
	assert.match(hint.text, /Azure reserves 5/);
	assert.match(hint.text, /\/26/);

	// General Azure subnet smaller than /29 is rejected.
	subnet.name = 'app-subnet';
	subnet.settings[prefixKey] = '10.20.1.0/30';
	assert.ok(addressFindings(architecture).some(item => item.resourceId === subnet.id && item.severity === 'error' && /\/29/.test(item.message)));
});

test('peered or connected networks with overlapping address spaces emit an error', () => {
	const { architecture, network } = setup();
	const spoke = {
		...network,
		id: 'network-spoke',
		name: 'vnet-spoke',
		label: 'Spoke VNet',
		settings: { ...network.settings },
	};
	const spaceKey = Object.keys(spoke.settings).find(key => /address/i.test(key))!;
	spoke.settings[spaceKey] = '10.20.128.0/17';
	architecture.resources.push(spoke);

	// Before connecting/peering: no peering error in addressFindings.
	assert.equal(addressFindings(architecture).filter(item => /peered|connected/i.test(item.message)).length, 0);

	// Connect the two VNets: now overlapping spaces produce an error.
	architecture.connections.push({
		id: 'conn-peer',
		source: { kind: 'element', elementId: network.id },
		target: { kind: 'element', elementId: spoke.id },
		label: 'peering',
	});
	const peerErrors = addressFindings(architecture).filter(item => item.severity === 'error' && /overlap/i.test(item.message));
	assert.ok(peerErrors.length > 0);
	assert.ok(peerErrors.some(item => item.resourceId === spoke.id && /10\.20\.0\.0\/16/.test(item.message)));

	// Non-overlapping peered VNets are clean.
	spoke.settings[spaceKey] = '10.30.0.0/16';
	assert.equal(addressFindings(architecture).filter(item => /overlap/i.test(item.message)).length, 0);
});

test('evaluateCidrExpression resolves cidrsubnet() and non-sensitive variable defaults', () => {
	const variables = [
		{ id: 'v1', name: 'vnet_cidr', type: 'string' as const, defaultValue: '10.50.0.0/16', description: '', sensitive: false },
		{ id: 'v2', name: 'secret_cidr', type: 'string' as const, defaultValue: '10.99.0.0/16', description: '', sensitive: true },
	];
	assert.equal(evaluateCidrExpression('cidrsubnet("10.20.0.0/16", 8, 2)', variables), '10.20.2.0/24');
	assert.equal(evaluateCidrExpression('cidrsubnet(var.vnet_cidr, 8, 3)', variables), '10.50.3.0/24');
	assert.equal(evaluateCidrExpression('var.vnet_cidr', variables), '10.50.0.0/16');
	// Sensitive variables are never expanded.
	assert.equal(evaluateCidrExpression('var.secret_cidr', variables), undefined);
	assert.equal(evaluateCidrExpression('cidrsubnet(var.secret_cidr, 8, 1)', variables), undefined);
	// Out-of-bounds netnum returns undefined cleanly.
	assert.equal(evaluateCidrExpression('cidrsubnet("10.20.0.0/16", 8, 300)', variables), undefined);

	// Expression-built subnet ranges participate in overlap checks via addressRanges(resource, architecture).
	const { architecture, network, subnet, prefixKey } = setup();
	architecture.variables = [...(architecture.variables ?? []), ...variables];
	const spaceKey = Object.keys(network.settings).find(key => /address/i.test(key))!;
	network.settings[spaceKey] = '10.50.0.0/16';
	subnet.settings[prefixKey] = '10.50.3.0/24';
	const exprSubnet = {
		...subnet,
		id: 'subnet-expr',
		name: 'snet-expr',
		settings: { ...subnet.settings, [prefixKey]: '' },
		terraformExtras: { attrs: { address_prefixes: { $expr: '[cidrsubnet(var.vnet_cidr, 8, 3)]' } }, blocks: [] },
	};
	architecture.resources.push(exprSubnet);
	assert.equal(addressRanges(exprSubnet, architecture)[0]?.value, '10.50.3.0/24');
	assert.ok(addressFindings(architecture).some(item => item.resourceId === 'subnet-expr' && /overlaps 10\.50\.3\.0\/24/.test(item.message)));
});

test('subnetSeedSettings and AWS/GCP provider subnet limits work across clouds', () => {
	assert.deepEqual(subnetSeedSettings('azurerm_subnet', '10.20.1.0/24'), { address_prefixes: '["10.20.1.0/24"]' });
	assert.deepEqual(subnetSeedSettings('aws_subnet', '10.20.1.0/24'), { cidr_block: '10.20.1.0/24' });
	assert.deepEqual(subnetSeedSettings('google_compute_subnetwork', '10.20.1.0/24'), { ip_cidr_range: '10.20.1.0/24' });
	assert.equal(subnetSeedSettings('azurerm_subnet', undefined), undefined);

	const { architecture } = setup();
	const awsSub = {
		...architecture.resources.find(item => item.id === 'subnet')!,
		id: 'aws-sub',
		provider: 'aws' as const,
		name: 'app-aws',
		catalogue: { type: 'aws_subnet', label: 'Subnet', service: 'VPC', category: 'Networking', icon: 'subnet', fields: [] },
		settings: { cidr_block: '10.30.1.0/29' },
	};
	architecture.resources.push(awsSub);
	assert.ok(addressFindings(architecture).some(item => item.resourceId === 'aws-sub' && item.severity === 'error' && /AWS subnets must be at least \/28/.test(item.message)));
});

test('networkAddressPlan partitions space into used/free segments and lists free candidate blocks', () => {
	const { architecture, network, subnet, prefixKey } = setup();
	// 10.20.0.0/22 has 4 /24 blocks: 10.20.0.0/24 (used), 10.20.1.0/24 (free), 10.20.2.0/24 (used), 10.20.3.0/24 (free).
	const spaceKey = Object.keys(network.settings).find(key => /address/i.test(key))!;
	network.settings[spaceKey] = '10.20.0.0/22';
	subnet.settings[prefixKey] = '10.20.0.0/24';
	architecture.resources.push({
		...subnet,
		id: 'subnet-2',
		name: 'snet-data',
		label: 'Data Subnet',
		settings: { ...subnet.settings, [prefixKey]: '10.20.2.0/24' },
	});

	const plan24 = networkAddressPlan(architecture, network, 24);
	assert.equal(plan24.spaces.length, 1);
	assert.equal(plan24.spaces[0].cidr, '10.20.0.0/22');
	assert.equal(plan24.spaces[0].utilizationPercent, 50);
	assert.deepEqual(
		plan24.spaces[0].segments.map(seg => [seg.kind, seg.cidr ?? seg.label]),
		[
			['used', '10.20.0.0/24'],
			['free', '10.20.1.0/24'],
			['used', '10.20.2.0/24'],
			['free', '10.20.3.0/24'],
		]
	);
	assert.deepEqual(plan24.freeBlocks.map(block => block.cidr), ['10.20.1.0/24', '10.20.3.0/24']);
	assert.equal(plan24.freeBlocks[0].usableHosts, 251);

	// Picking /26 yields aligned /26 candidates inside the free /24 blocks.
	const plan26 = networkAddressPlan(architecture, network, 26, 4);
	assert.deepEqual(
		plan26.freeBlocks.map(block => block.cidr),
		['10.20.1.0/26', '10.20.1.64/26', '10.20.1.128/26', '10.20.1.192/26']
	);
	assert.equal(plan26.freeBlocks[0].usableHosts, 59);
});

test('inlineSubnetsToConvert extracts inline Azure subnet blocks cleanly with fallback names', () => {
	const { network } = setup();
	network.blocks = [
		{ id: 'b1', type: 'subnet', values: { name: 'app-tier', address_prefixes: '["10.20.1.0/24"]' }, blocks: [] },
		{ id: 'b2', type: 'subnet', values: { name: '', address_prefix: '10.20.2.0/24', security_group: 'nsg-web' }, blocks: [] },
		{ id: 'b3', type: 'ddos_protection_plan', values: { id: 'plan-1', enable: 'true' }, blocks: [] },
	];
	const conversions = inlineSubnetsToConvert(network);
	assert.deepEqual(conversions, [
		{ blockId: 'b1', name: 'app-tier', addressPrefixes: ['10.20.1.0/24'] },
		{ blockId: 'b2', name: 'subnet-2', addressPrefixes: ['10.20.2.0/24'], securityGroup: 'nsg-web' },
	]);
});

test('Slice 7: Azure subnet delegations enforce minimum subnet sizes and single-delegation limit', () => {
	assert.equal(subnetDelegationRule('Microsoft.Sql/managedInstances')?.minPrefix, 27);
	assert.equal(subnetDelegationRule('Microsoft.Web/serverFarms')?.minPrefix, 28);
	assert.equal(subnetDelegationRule('Microsoft.App/environments')?.minPrefix, 27);

	const { architecture, subnet, prefixKey } = setup();
	subnet.settings[prefixKey] = '10.20.1.0/28';
	subnet.blocks = [{
		id: 'del-1',
		type: 'delegation',
		values: { name: 'sqlmi' },
		blocks: [{ id: 'sdel-1', type: 'service_delegation', values: { name: 'Microsoft.Sql/managedInstances' }, blocks: [] }],
	}];
	const findings = addressFindings(architecture).filter(item => item.resourceId === subnet.id);
	assert.ok(findings.some(item => item.severity === 'error' && /Microsoft\.Sql\/managedInstances/.test(item.message) && /\/27/.test(item.message)));

	// Resizing to /27 satisfies SQL MI delegation.
	subnet.settings[prefixKey] = '10.20.1.0/27';
	assert.equal(addressFindings(architecture).filter(item => item.resourceId === subnet.id && /managedInstances/.test(item.message)).length, 0);

	// Adding a second delegation block triggers Azure's single-delegation-per-subnet error.
	subnet.blocks.push({
		id: 'del-2',
		type: 'delegation',
		values: { name: 'webapp' },
		blocks: [{ id: 'sdel-2', type: 'service_delegation', values: { name: 'Microsoft.Web/serverFarms' }, blocks: [] }],
	});
	assert.ok(addressFindings(architecture).some(item => item.resourceId === subnet.id && item.severity === 'error' && /only one delegation/i.test(item.message)));
});

test('Slice 5: GCP secondary_ip_range blocks and AWS secondary VPC CIDR associations are validated', () => {
	const { architecture, subnet } = setup();
	const gcpSub = {
		...subnet,
		id: 'gcp-sub',
		provider: 'gcp' as const,
		name: 'gke-sub',
		parentId: undefined,
		visualParentId: undefined,
		catalogue: { type: 'google_compute_subnetwork', label: 'Subnetwork', service: 'VPC', category: 'Networking', icon: 'subnet', fields: [] },
		settings: { ip_cidr_range: '10.40.0.0/24' },
		blocks: [
			{ id: 'sec-1', type: 'secondary_ip_range', values: { range_name: 'pods', ip_cidr_range: '10.40.0.128/25' }, blocks: [] },
			{ id: 'sec-2', type: 'secondary_ip_range', values: { range_name: 'bad', ip_cidr_range: '10.41.1.5/24' }, blocks: [] },
		],
	};
	architecture.resources.push(gcpSub);
	const gcpFindings = addressFindings(architecture).filter(item => item.resourceId === 'gcp-sub');
	assert.ok(gcpFindings.some(item => item.severity === 'error' && /overlaps/i.test(item.message)));
	assert.ok(gcpFindings.some(item => item.severity === 'error' && /Use 10\.41\.1\.0\/24/.test(item.message)));
});

test('Slice 8: IPv6 dual-stack CIDR parsing, host-bit alignment, containment, and overlap detection', () => {
	const r1 = ipv6Range('2001:db8:1::/64');
	assert.ok(r1);
	assert.equal(r1.prefix, 64);
	assert.equal(r1.aligned, true);
	assert.equal(formatIpv6Cidr(r1.start, 64), '2001:db8:1::/64');

	const misaligned = ipv6Range('2001:db8:1::5/64');
	assert.ok(misaligned);
	assert.equal(misaligned.aligned, false);
	assert.equal(formatIpv6Cidr(misaligned.start, 64), '2001:db8:1::/64');

	assert.equal(ipv6Range('2001:db8::/129'), undefined);
	assert.equal(ipv6Range('2001:db8:::1/64'), undefined);

	// Dual-stack VNet with IPv6 address space + overlapping & misaligned IPv6 subnets.
	const { architecture, network, subnet, prefixKey } = setup();
	const spaceKey = Object.keys(network.settings).find(key => /address/i.test(key))!;
	network.settings[spaceKey] = JSON.stringify(['10.20.0.0/16', 'fd00:10:20::/48']);
	subnet.settings[prefixKey] = JSON.stringify(['10.20.0.0/24', 'fd00:10:20:1::/64']);
	assert.deepEqual(addressFindings(architecture), []);

	// Misaligned IPv6 subnet.
	subnet.settings[prefixKey] = JSON.stringify(['10.20.0.0/24', 'fd00:10:20:1::9/64']);
	assert.ok(addressFindings(architecture).some(item => item.resourceId === subnet.id && item.severity === 'error' && /Use fd00:10:20:1::\/64/.test(item.message)));

	// Overlapping IPv6 subnets in the same VNet.
	subnet.settings[prefixKey] = JSON.stringify(['10.20.0.0/24', 'fd00:10:20:1::/64']);
	architecture.resources.push({
		...subnet,
		id: 'subnet-v6-overlap',
		name: 'snet-v6-overlap',
		settings: { ...subnet.settings, [prefixKey]: JSON.stringify(['10.20.1.0/24', 'fd00:10:20:1::/64']) },
	});
	assert.ok(addressFindings(architecture).some(item => item.resourceId === 'subnet-v6-overlap' && item.severity === 'error' && /overlaps fd00:10:20:1::\/64/.test(item.message)));

	// IPv6 subnet outside VNet's IPv6 address space.
	architecture.resources.push({
		...subnet,
		id: 'subnet-v6-outside',
		name: 'snet-v6-outside',
		settings: { ...subnet.settings, [prefixKey]: JSON.stringify(['10.20.2.0/24', 'fd00:99:99::/64']) },
	});
	assert.ok(addressFindings(architecture).some(item => item.resourceId === 'subnet-v6-outside' && item.severity === 'error' && /outside.*fd00:10:20::\/48/.test(item.message)));
});

test('formatUtilizationLabel and subnetRangeFieldBinding support large spaces and variable-bound subnets', () => {
	assert.equal(formatUtilizationLabel(0, 0), '0% used');
	assert.equal(formatUtilizationLabel(768, 0), '<1% used');
	assert.equal(formatUtilizationLabel(512, 50), '50% used');
	assert.deepEqual(subnetRangeFieldBinding('azurerm_subnet', 'var-1'), { '["setting","address_prefixes"]': { variableId: 'var-1' } });
	assert.deepEqual(subnetRangeFieldBinding('aws_subnet', 'var-2'), { '["setting","cidr_block"]': { variableId: 'var-2' } });
	assert.deepEqual(subnetRangeFieldBinding('google_compute_subnetwork', 'var-3'), { '["setting","ip_cidr_range"]': { variableId: 'var-3' } });
	assert.equal(subnetRangeFieldBinding('azurerm_subnet', undefined), undefined);
});

test('planMultiAzSubnets allocates non-overlapping multi-AZ subnets and buildDelegationBlock builds valid Azure delegations', () => {
	const { architecture, network } = setup();
	const awsVpc = {
		...network,
		id: 'aws-vpc',
		provider: 'aws' as const,
		name: 'prod-vpc',
		region: 'us-east-1',
		catalogue: { type: 'aws_vpc', label: 'VPC', service: 'VPC', category: 'Networking', icon: 'network', fields: [] },
		settings: { cidr_block: '10.60.0.0/22' },
	};
	architecture.resources.push(awsVpc);
	const azPlan = planMultiAzSubnets(architecture, awsVpc, 3, 24);
	assert.equal(azPlan.length, 3);
	assert.deepEqual(azPlan.map(s => [s.name, s.cidr, s.availabilityZone]), [
		['subnet-az-a', '10.60.0.0/24', 'us-east-1a'],
		['subnet-az-b', '10.60.1.0/24', 'us-east-1b'],
		['subnet-az-c', '10.60.2.0/24', 'us-east-1c'],
	]);

	const appServiceRule = AZURE_SUBNET_DELEGATIONS.find(r => r.serviceName === 'Microsoft.Web/serverFarms')!;
	const block = buildDelegationBlock(appServiceRule, 'del-app');
	assert.equal(block.type, 'delegation');
	assert.equal(block.blocks[0].type, 'service_delegation');
	assert.equal(block.blocks[0].values.name, 'Microsoft.Web/serverFarms');
});
