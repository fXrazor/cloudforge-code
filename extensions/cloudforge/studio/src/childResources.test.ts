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
	const subnet = resources.find(resource => resource.name === 'app')!;
	assert.equal(separateChildResources(subnet, architecture), undefined);
});
