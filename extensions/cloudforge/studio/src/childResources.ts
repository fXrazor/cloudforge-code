import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';

/** Inline blocks that the provider also offers as their own resource type, keyed by parent type. */
const separateChildTypes: Record<string, { blockType: string; childType: string; label: string; parentField: string }> = {
	azurerm_virtual_network: { blockType: 'subnet', childType: 'azurerm_subnet', label: 'Subnet', parentField: 'virtual_network_name' },
};

export function separateChildResources(resource: Resource, architecture?: Architecture) {
	const rule = separateChildTypes[resourceDefinition(resource).type];
	if (!rule || !architecture) { return undefined; }
	const children = architecture.resources.filter(item => resourceDefinition(item).type === rule.childType && (item.parentId === resource.id || item.visualParentId === resource.id));
	return { ...rule, children };
}
