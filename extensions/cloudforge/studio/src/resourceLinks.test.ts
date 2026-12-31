/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ensureTypes, loadProviderIndex, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { associationCandidates, associationConflictReason, associationExists, associationOptions, associationTargets, buildAssociation, incomingLinks, stemKeys } from './resourceLinks.ts';
import { bindingKey } from './fieldBindings.ts';
import { terraformCode } from './terraformProjection.ts';
import type { Architecture, Resource } from './model.ts';

const json = async (relative: string) => JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'));
const make = (id: string, type: string, extra: Partial<Resource> = {}): Resource => ({ id, kind: 'generic', provider: type.startsWith('aws_') ? 'aws' : 'azure', catalogue: { type, label: type, service: 'Network', category: 'Network', icon: '', fields: [] }, name: id, region: 'uksouth', settings: {}, blocks: [], positions: { visual: { x: 100, y: 100 }, technical: { x: 0, y: 0 } }, ...extra });
const options = async (type: string, provider: 'azurerm' | 'aws') => { await loadProviderIndex(provider); const candidates = associationCandidates(type, provider); await ensureTypes(candidates); return associationOptions(type, candidates); };

test('association resources are found from the provider schemas for each end', async () => {
	setCatalogReader(async file => json('../assets/provider-forms/' + file));
	assert.deepEqual(stemKeys('azurerm_linux_virtual_machine'), ['linux_virtual_machine', 'virtual_machine']);
	const nsg = await options('azurerm_network_security_group', 'azurerm');
	const subnetNsg = nsg.find(option => option.type === 'azurerm_subnet_network_security_group_association');
	assert.equal(subnetNsg?.self.field, 'network_security_group_id');
	assert.deepEqual(subnetNsg?.other?.refTypes, ['azurerm_subnet']);
	assert.ok(nsg.some(option => option.type === 'azurerm_network_interface_security_group_association' && option.other?.field === 'network_interface_id'));
	const subnet = await options('azurerm_subnet', 'azurerm');
	for (const type of ['azurerm_subnet_network_security_group_association', 'azurerm_subnet_route_table_association', 'azurerm_subnet_nat_gateway_association']) { assert.ok(subnet.some(option => option.type === type), type); }
	assert.ok((await options('azurerm_nat_gateway', 'azurerm')).some(option => option.type === 'azurerm_nat_gateway_public_ip_association' && option.other?.refTypes.includes('azurerm_public_ip')));
	assert.ok((await options('aws_route_table', 'aws')).some(option => option.type === 'aws_route_table_association'));
});

test('creating an association wires both ends, sits in its subnet, and shows as a link', async () => {
	setCatalogReader(async file => json('../assets/provider-forms/' + file));
	const option = (await options('azurerm_network_security_group', 'azurerm')).find(item => item.type === 'azurerm_subnet_network_security_group_association')!;
	const nsg = make('nsg', 'azurerm_network_security_group');
	const subnet = make('snet', 'azurerm_subnet', { kind: 'subnet' });
	const architecture: Architecture = { name: 'a', resources: [nsg, subnet], items: [], connections: [] };
	assert.deepEqual(associationTargets(architecture, nsg, option).map(item => item.id), ['snet']);
	const foreign = make('snet-other', 'azurerm_subnet', { kind: 'subnet', provider: 'aws' });
	assert.deepEqual(associationTargets({ ...architecture, resources: [...architecture.resources, foreign] }, nsg, option).map(item => item.id), ['snet', 'snet-other']);
	const entry = { type: option.type, label: option.label, service: 'Network', category: 'Security', icon: '', fields: [] };
	const association = buildAssociation(architecture, nsg, option, subnet, entry, 'assoc');
	assert.equal(association.parentId, 'snet', 'placed in the subnet, which supplies subnet_id');
	assert.deepEqual(Object.keys(association.resourceRefs ?? {}), [bindingKey({ kind: 'setting', name: 'network_security_group_id' })]);
	const next = { ...architecture, resources: [...architecture.resources, association] };
	assert.ok(associationExists(next, nsg, option, subnet));
	assert.deepEqual(incomingLinks(next, nsg).map(link => [link.from.id, link.field]), [['assoc', 'network_security_group_id']]);
	assert.deepEqual(incomingLinks(next, subnet).map(link => [link.from.id, link.field, link.inherited]), [['assoc', 'subnet_id', true]]);
	const code = terraformCode(next, 'assoc');
	assert.match(code, /subnet_id\s+= azurerm_subnet\.snet\.id/);
	assert.match(code, /network_security_group_id\s+= azurerm_network_security_group\.nsg\.id/);
});

test('policies link to what they govern: assignments for Azure definitions, attachments for IAM policies', async () => {
	setCatalogReader(async file => json('../assets/provider-forms/' + file));
	const definition = await options('azurerm_policy_definition', 'azurerm');
	const assignment = definition.find(option => option.type === 'azurerm_resource_group_policy_assignment');
	assert.equal(assignment?.self.field, 'policy_definition_id');
	assert.deepEqual(assignment?.other?.refTypes, ['azurerm_resource_group']);
	const policy = await options('aws_iam_policy', 'aws');
	const attachment = policy.find(option => option.type === 'aws_iam_role_policy_attachment');
	assert.equal(attachment?.self.refAttr, 'arn');
	assert.deepEqual(attachment?.other && [attachment.other.field, attachment.other.refAttr, ...attachment.other.refTypes], ['role', 'name', 'aws_iam_role']);
	assert.ok((await options('azurerm_virtual_network', 'azurerm')).some(option => option.type === 'azurerm_virtual_network_peering' && option.other?.refTypes.includes('azurerm_virtual_network')));
});

test('associationConflictReason blocks duplicate 1-to-1 subnet NSG associations and reserved firewall subnets', async () => {
	setCatalogReader(async file => json('../assets/provider-forms/' + file));
	const nsgOption = (await options('azurerm_network_security_group', 'azurerm')).find(item => item.type === 'azurerm_subnet_network_security_group_association')!;
	const subnetOption = (await options('azurerm_subnet', 'azurerm')).find(item => item.type === 'azurerm_subnet_network_security_group_association')!;
	const nsg1 = make('nsg1', 'azurerm_network_security_group');
	const nsg2 = make('nsg2', 'azurerm_network_security_group');
	const subnet = make('snet', 'azurerm_subnet', { kind: 'subnet', name: 'app-subnet' });
	const fwSubnet = make('snet-fw', 'azurerm_subnet', { kind: 'subnet', name: 'AzureFirewallSubnet' });
	const entry = { type: nsgOption.type, label: nsgOption.label, service: 'Network', category: 'Security', icon: '', fields: [] };
	const initial: Architecture = { name: 'a', resources: [nsg1, nsg2, subnet, fwSubnet], items: [], connections: [] };

	// AzureFirewallSubnet cannot be associated with an NSG.
	assert.match(associationConflictReason(initial, nsg1, nsgOption, fwSubnet) ?? '', /AzureFirewallSubnet/);
	assert.match(associationConflictReason(initial, fwSubnet, subnetOption, nsg1) ?? '', /AzureFirewallSubnet/);
	assert.equal(associationConflictReason(initial, nsg1, nsgOption, subnet), undefined);

	// After associating nsg1 -> subnet, associating nsg2 -> subnet is blocked from both sides.
	const assoc = buildAssociation(initial, nsg1, nsgOption, subnet, entry, 'assoc1');
	const linked: Architecture = { ...initial, resources: [...initial.resources, assoc] };
	assert.match(associationConflictReason(linked, nsg2, nsgOption, subnet) ?? '', /already has/i);
	assert.match(associationConflictReason(linked, subnet, subnetOption, nsg2) ?? '', /already has/i);
});
