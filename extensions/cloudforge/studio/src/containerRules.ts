/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Which containers a resource type belongs in, and which arguments it takes from them. This is the one
// place that decides it, for every provider. Hand-written rules (cloudlab-core/catalog) come first; every
// other type gets its rules from the arguments its provider schema declares, so a type whose schema has no
// `resource_group_name` never claims to inherit one. Being drawn inside a box means nothing more than this.

import { getDef, type AttrDef, type InheritRule, type ResourceDef } from './cloudlab-core/catalog/index.ts';
import { resourceDefinition } from './fixture.ts';
import type { CatalogueField, Resource } from './model.ts';

export interface ContainerRule extends InheritRule {
	/** Sibling arguments that rule this one out, set or inherited: a public load balancer frontend has no subnet, and a subnetwork already says which network. */
	readonly unless?: readonly string[];
}
export interface ContainerRules {
	/** Container types that own the resource; the nearest one it is drawn in is used. */
	readonly parents: readonly string[];
	readonly inherit: readonly ContainerRule[];
}

const RG = 'azurerm_resource_group'; const VNET = 'azurerm_virtual_network'; const SUBNET = 'azurerm_subnet';
const VPC = 'aws_vpc'; const AWS_SUBNET = 'aws_subnet';
const NET = 'google_compute_network'; const SUBNETWORK = 'google_compute_subnetwork'; const PROJECT = 'google_project';

/** Argument name to container, per provider. Each type uses only the arguments its own schema has. */
const byArgument: Readonly<Record<string, Readonly<Record<string, readonly [type: string, attribute: string]>>>> = {
	azurerm: {
		resource_group_name: [RG, 'name'], resource_group_id: [RG, 'id'],
		virtual_network_name: [VNET, 'name'], virtual_network_id: [VNET, 'id'],
		subnet_id: [SUBNET, 'id'], virtual_network_subnet_id: [SUBNET, 'id'],
	},
	aws: { vpc_id: [VPC, 'id'], subnet_id: [AWS_SUBNET, 'id'] },
	google: { network: [NET, 'id'], subnetwork: [SUBNETWORK, 'id'], project: [PROJECT, 'project_id'] },
};

/**
 * Arguments that share the name but not the meaning, or that only apply to one mode of the resource
 * (a VPC on a NAT gateway switches it to regional mode; a network on an address makes it internal).
 */
const notAContainer: Readonly<Record<string, readonly string[]>> = {
	azurerm_bastion_host: ['virtual_network_id'],
	azurerm_lb_backend_address_pool: ['virtual_network_id'],
	azurerm_lb_backend_address_pool_address: ['virtual_network_id'],
	azurerm_oracle_autonomous_database: ['virtual_network_id', 'subnet_id'],
	azurerm_oracle_autonomous_database_clone_from_backup: ['virtual_network_id', 'subnet_id'],
	azurerm_oracle_autonomous_database_clone_from_database: ['virtual_network_id', 'subnet_id'],
	azurerm_redis_cache: ['subnet_id'],
	aws_flow_log: ['subnet_id'],
	aws_nat_gateway: ['vpc_id'],
	aws_vpc_block_public_access_exclusion: ['subnet_id'],
	google_compute_address: ['network', 'subnetwork'],
	google_compute_global_address: ['network'],
	google_compute_forwarding_rule: ['network', 'subnetwork'],
	google_compute_global_forwarding_rule: ['network', 'subnetwork'],
	google_compute_region_backend_service: ['network'],
	google_compute_region_network_endpoint_group: ['network', 'subnetwork'],
	google_edgenetwork_interconnect_attachment: ['network'],
	google_edgenetwork_subnet: ['network'],
	google_dataflow_job: ['network'],
	google_dataflow_flex_template_job: ['network'],
	google_network_services_multicast_consumer_association: ['network'],
	google_network_services_multicast_producer_association: ['network'],
	google_service_directory_endpoint: ['network'],
	google_service_networking_peered_dns_domain: ['network'],
	google_service_networking_vpc_service_controls: ['network'],
	google_vertex_ai_endpoint: ['network'],
	google_vertex_ai_index_endpoint: ['network'],
	google_vertex_ai_persistent_resource: ['network'],
	google_vertex_ai_pipeline_job: ['network'],
};

/** Container arguments whose names do not say so. A nested one applies to the blocks the resource already has. */
const additional: Readonly<Record<string, readonly ContainerRule[]>> = {
	azurerm_application_gateway: [{ attr: 'gateway_ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id' }, { attr: 'frontend_ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id', unless: ['public_ip_address_id'] }],
	azurerm_bastion_host: [{ attr: 'ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_container_app_environment: [{ attr: 'infrastructure_subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_firewall: [{ attr: 'ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_kubernetes_cluster: [{ attr: 'default_node_pool.vnet_subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_kubernetes_cluster_node_pool: [{ attr: 'vnet_subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_lb: [{ attr: 'frontend_ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id', unless: ['public_ip_address_id', 'public_ip_prefix_id'] }],
	azurerm_linux_virtual_machine_scale_set: [{ attr: 'network_interface.ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_windows_virtual_machine_scale_set: [{ attr: 'network_interface.ip_configuration.subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_mysql_flexible_server: [{ attr: 'delegated_subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	azurerm_postgresql_flexible_server: [{ attr: 'delegated_subnet_id', fromType: SUBNET, fromAttr: 'id' }],
	google_compute_instance_template: [{ attr: 'network_interface.subnetwork', fromType: SUBNETWORK, fromAttr: 'id' }],
	google_compute_region_instance_template: [{ attr: 'network_interface.subnetwork', fromType: SUBNETWORK, fromAttr: 'id' }],
	google_filestore_instance: [{ attr: 'networks.network', fromType: NET, fromAttr: 'name' }],
	google_redis_instance: [{ attr: 'authorized_network', fromType: NET, fromAttr: 'id' }],
	google_vpc_access_connector: [{ attr: 'network', fromType: NET, fromAttr: 'name' }],
};

/** Microsoft Entra objects and Azure objects above a resource group. No resource group ever holds them. */
const aboveResourceGroups = /^(?:azuread_|azurerm_(?:management_group|subscription|tenant)(?:_|$))/;

type Field = Pick<AttrDef, 'name' | 'type'> & Partial<Pick<AttrDef, 'required' | 'readOnly' | 'children' | 'options'>>;
const providerOf = (type: string) => type.slice(0, type.indexOf('_'));

function fieldAt(fields: readonly Field[], path: string): Field | undefined {
	let list: readonly Field[] | undefined = fields; let found: Field | undefined;
	for (const part of path.split('.')) { found = list?.find(field => field.name === part); if (!found) { return undefined; } list = found.children; }
	return found;
}

/** The rules a type's own arguments support. Blocks count only when the provider requires them. */
export function deriveContainerRules(type: string, fields: readonly Field[]): readonly ContainerRule[] {
	if (aboveResourceGroups.test(type)) { return []; }
	const names = byArgument[providerOf(type)]; if (!names) { return []; }
	const skipped = notAContainer[type] ?? [];
	const rules: ContainerRule[] = [...(additional[type] ?? []).filter(rule => { const field = fieldAt(fields, rule.attr); return field?.type === 'string' && !field.readOnly; })];
	const visit = (list: readonly Field[], prefix: string) => {
		for (const field of list) {
			if (field.readOnly) { continue; }
			const target = Object.hasOwn(names, field.name) ? names[field.name] : undefined; const attr = prefix + field.name;
			if (target && field.type === 'string' && target[0] !== type && !skipped.includes(field.name) && !rules.some(rule => rule.attr === attr)) { rules.push({ attr, fromType: target[0], fromAttr: target[1], ...(attr.endsWith('network_interface.network') ? { unless: ['subnetwork'] } : {}) }); }
			if (field.type === 'block' && field.required && field.children) { visit(field.children, attr + '.'); }
		}
	};
	visit(fields, '');
	// A resource shares its group's region unless the provider fixes the region (`global`).
	const location = fields.find(field => field.name === 'location');
	if (location?.type === 'string' && location.required && !location.readOnly && location.options?.length !== 1 && rules.some(rule => rule.attr === 'resource_group_name')) { rules.push({ attr: 'location', fromType: RG, fromAttr: 'location' }); }
	return rules;
}

const depth: Readonly<Record<string, number>> = { [SUBNET]: 0, [AWS_SUBNET]: 0, [SUBNETWORK]: 0, [VNET]: 1, [VPC]: 1, [NET]: 1, [RG]: 2, [PROJECT]: 2 };
const none: ContainerRules = { parents: [], inherit: [] };
const cache = new WeakMap<object, ContainerRules>();

function combine(type: string, definition: Pick<ResourceDef, 'parents' | 'inherit'> | undefined, fields: readonly Field[]): ContainerRules {
	const written = definition?.inherit ?? [];
	const inherit = [...written, ...deriveContainerRules(type, fields).filter(rule => !written.some(item => item.attr === rule.attr))];
	const parents = new Set([...definition?.parents ?? [], ...inherit.map(rule => rule.fromType).sort((a, b) => (depth[a] ?? 3) - (depth[b] ?? 3))]);
	// A subnet or a peering takes its group's name but stands in a network, never directly in a group.
	if (inherit.some(rule => rule.attr === 'virtual_network_name')) { parents.delete(RG); }
	return { parents: [...parents], inherit };
}

/** The container rules of a resource, from its loaded provider definition or, before that arrives, its catalogue entry. */
export function containerRules(resource: Resource): ContainerRules {
	if (resource.kind === 'module') { return none; }
	const type = resourceDefinition(resource).type;
	if (aboveResourceGroups.test(type)) { return none; }
	const definition = getDef(type);
	const source = definition ?? (resource.catalogue?.fields.length ? resource.catalogue : undefined);
	if (!source) { return { parents: type.startsWith('azurerm_') || !type.includes('_') ? [RG] : [], inherit: [] }; }
	let rules = cache.get(source);
	if (!rules) { rules = combine(type, definition ?? { parents: type.startsWith('azurerm_') ? [RG] : [], inherit: [] }, definition?.attributes ?? (source as { fields: readonly CatalogueField[] }).fields); cache.set(source, rules); }
	return rules;
}
