import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { separateChildResources } from './childResources.ts';

const node = (type: string, name: string) => ({ id: type + '.' + name, kind: 'resource', resourceType: type, name, label: name, hasSource: true });
const { architecture } = projectGraphSnapshotToArchitecture({ workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: '1'.repeat(64), status: 'complete', diagnostics: [], edges: [],
	nodes: [node('azurerm_virtual_network', 'hub'), node('azurerm_subnet', 'app'), node('azurerm_subnet', 'other')] });

test('a virtual network lists the subnet resources placed inside it, not other subnets', () => {
	const vnet = architecture.resources.find(resource => resource.name === 'hub')!;
	const resources = architecture.resources.map(resource => resource.name === 'app' ? { ...resource, parentId: vnet.id } : resource);
	const found = separateChildResources(vnet, { ...architecture, resources })!;
	assert.equal(found.blockType, 'subnet');
	assert.deepEqual(found.children.map(child => child.name), ['app']);
	assert.deepEqual(found.attachable.map(child => child.name), ['other']);
	const subnet = resources.find(resource => resource.name === 'app')!;
	assert.equal(separateChildResources(subnet, architecture), undefined);
});

test('AWS VPC and GCP network expose separate child subnets and attachable standalone subnets', () => {
	const { architecture: multi } = projectGraphSnapshotToArchitecture({
		workspaceId: 'w',
		architectureId: 'a',
		architectureName: 'multi',
		sourceRevision: '2'.repeat(64),
		status: 'complete',
		diagnostics: [],
		edges: [],
		nodes: [
			node('aws_vpc', 'main'),
			node('aws_subnet', 'web'),
			node('aws_subnet', 'loose'),
			node('google_compute_network', 'gcp_net'),
			node('google_compute_subnetwork', 'gcp_sub'),
		],
	});
	const vpc = multi.resources.find(item => item.name === 'main')!;
	const gcpNet = multi.resources.find(item => item.name === 'gcp_net')!;
	const resources = multi.resources.map(item => item.name === 'web' ? { ...item, parentId: vpc.id } : item);
	const awsFound = separateChildResources(vpc, { ...multi, resources })!;
	assert.equal(awsFound.childType, 'aws_subnet');
	assert.equal(awsFound.rangeField, 'cidr_block');
	assert.deepEqual(awsFound.children.map(item => item.name), ['web']);
	assert.deepEqual(awsFound.attachable.map(item => item.name), ['loose']);

	const gcpFound = separateChildResources(gcpNet, { ...multi, resources })!;
	assert.equal(gcpFound.childType, 'google_compute_subnetwork');
	assert.equal(gcpFound.rangeField, 'ip_cidr_range');
	assert.deepEqual(gcpFound.attachable.map(item => item.name), ['gcp_sub']);
});
