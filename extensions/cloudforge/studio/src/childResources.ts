import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';

/** Child resource types managed from a parent network form across Azure, AWS, and GCP. */
const separateChildTypes: Record<string, { blockType?: string; childType: string; label: string; parentField: string; rangeField: string }> = {
	azurerm_virtual_network: { blockType: 'subnet', childType: 'azurerm_subnet', label: 'Subnet', parentField: 'virtual_network_name', rangeField: 'address_prefixes' },
	aws_vpc: { childType: 'aws_subnet', label: 'Subnet', parentField: 'vpc_id', rangeField: 'cidr_block' },
	google_compute_network: { childType: 'google_compute_subnetwork', label: 'Subnetwork', parentField: 'network', rangeField: 'ip_cidr_range' },
};

export function separateChildResources(resource: Resource, architecture?: Architecture) {
	const rule = separateChildTypes[resourceDefinition(resource).type];
	if (!rule || !architecture) { return undefined; }
	const allOfType = architecture.resources.filter(item => resourceDefinition(item).type === rule.childType);
	const children = allOfType.filter(item => item.parentId === resource.id || item.visualParentId === resource.id);
	const childIds = new Set(children.map(item => item.id));
	const attachable = allOfType.filter(item => !childIds.has(item.id) && !item.parentId && !item.visualParentId);
	return { ...rule, children, attachable };
}
