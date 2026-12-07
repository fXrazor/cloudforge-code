/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Deterministic cloud-provider form rules & NSG helpers that Terraform/OpenTofu providers enforce
 * locally before plan/apply (independent of live Cloud SDK metadata).
 */
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { bindingKey } from './fieldBindings.ts';
import { inheritedReferences } from './resourceHierarchy.ts';

export type ProviderFormFinding = {
	resourceId: string;
	severity: 'error' | 'warning';
	message: string;
	path: string;
};

const isDynamicExpr = (value: string | undefined): boolean => {
	if (!value) { return false; }
	const trimmed = value.trim();
	return trimmed.startsWith('var.') || trimmed.startsWith('local.') || trimmed.includes('${');
};

const isIpv4Literal = (value: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(value.trim());

/**
 * Provider-specific naming & configuration rules across Azure, AWS, and GCP resources.
 * Naming rules emit `warning` so newly dropped default-named resources stay non-blocking until
 * customized; unambiguous numeric/range configuration errors emit `error`.
 */
export function providerFormFindings(architecture: Architecture): ProviderFormFinding[] {
	const out: ProviderFormFinding[] = [];
	for (const resource of architecture.resources) {
		const type = resourceDefinition(resource).type;

		if (type === 'azurerm_storage_account') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && !/^[a-z0-9]{3,24}$/.test(name)) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Azure Storage Account names must be 3–24 lowercase letters and numbers only (no hyphens or underscores).',
					path: 'name',
				});
			}
			const minTls = (resource.settings.min_tls_version ?? '').trim();
			if (minTls === 'TLS1_0' || minTls === 'TLS1_1') {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'min_tls_version is set to ' + minTls + '. Use TLS1_2 or newer for Azure Storage Accounts.',
					path: 'min_tls_version',
				});
			}
		}

		if (type === 'azurerm_key_vault') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && (!/^[a-zA-Z][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]$/.test(name) || name.includes('--'))) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Azure Key Vault names must be 3–24 alphanumeric characters or hyphens, start with a letter, end with a letter or digit, and avoid consecutive hyphens.',
					path: 'name',
				});
			}
			const retention = (resource.settings.soft_delete_retention_days ?? '').trim();
			if (retention && !isDynamicExpr(retention)) {
				const days = Number(retention);
				if (!Number.isInteger(days) || days < 7 || days > 90) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'soft_delete_retention_days must be a whole number from 7 to 90.',
						path: 'soft_delete_retention_days',
					});
				}
			}
		}

		if (type === 'azurerm_container_registry') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && !/^[a-zA-Z0-9]{5,50}$/.test(name)) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Azure Container Registry names must be 5–50 alphanumeric characters only (no hyphens or underscores).',
					path: 'name',
				});
			}
		}

		if (type === 'azurerm_kubernetes_cluster') {
			for (const pool of resource.blocks.filter(block => block.type === 'default_node_pool')) {
				const autoScale = (pool.values.auto_scaling_enabled ?? pool.values.enable_auto_scaling ?? '').trim().toLowerCase() === 'true';
				if (!autoScale) { continue; }
				const minText = (pool.values.min_count ?? '').trim();
				const maxText = (pool.values.max_count ?? '').trim();
				if (minText && maxText && !isDynamicExpr(minText) && !isDynamicExpr(maxText)) {
					const minCount = Number(minText);
					const maxCount = Number(maxText);
					if (Number.isFinite(minCount) && Number.isFinite(maxCount) && minCount > maxCount) {
						out.push({
							resourceId: resource.id,
							severity: 'error',
							message: 'default_node_pool: min_count (' + minCount + ') cannot exceed max_count (' + maxCount + ').',
							path: 'default_node_pool.min_count',
						});
					}
				}
			}
		}

		if (type === 'aws_s3_bucket') {
			const bucket = (resource.settings.bucket || '').trim();
			if (bucket && !isDynamicExpr(bucket) && (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..') || isIpv4Literal(bucket))) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'AWS S3 bucket names must be 3–63 lowercase letters, numbers, dots, or hyphens, cannot contain ".." or look like an IP address.',
					path: 'bucket',
				});
			}
		}

		if (type === 'aws_vpc_security_group_ingress_rule' || type === 'aws_vpc_security_group_egress_rule' || type === 'aws_security_group_rule') {
			const protocol = (resource.settings.ip_protocol ?? resource.settings.protocol ?? '').trim().toLowerCase();
			const fromText = (resource.settings.from_port ?? '').trim();
			const toText = (resource.settings.to_port ?? '').trim();
			if ((protocol === 'tcp' || protocol === 'udp') && fromText && toText && !isDynamicExpr(fromText) && !isDynamicExpr(toText)) {
				const fromPort = Number(fromText);
				const toPort = Number(toText);
				if (!Number.isInteger(fromPort) || !Number.isInteger(toPort) || fromPort < 0 || toPort > 65535 || fromPort > toPort) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'Port range ' + fromText + '–' + toText + ' is invalid. For ' + protocol.toUpperCase() + ', from_port and to_port must be 0–65535 with from_port <= to_port.',
						path: 'from_port',
					});
				} else if (type !== 'aws_vpc_security_group_egress_rule' && (resource.settings.type ?? 'ingress').toLowerCase() === 'ingress') {
					const cidr = (resource.settings.cidr_ipv4 ?? resource.settings.cidr_blocks ?? '').trim();
					const isPublic = cidr.includes('0.0.0.0/0') || (resource.settings.cidr_ipv6 ?? '').includes('::/0');
					const exposesAdmin = (fromPort <= 22 && toPort >= 22) || (fromPort <= 3389 && toPort >= 3389);
					if (isPublic && exposesAdmin) {
						out.push({
							resourceId: resource.id,
							severity: 'warning',
							message: 'Inbound security group rule allows public access (0.0.0.0/0) to SSH/RDP ports (' + fromPort + '–' + toPort + '). Restrict cidr_ipv4 to trusted ranges.',
							path: 'from_port',
						});
					}
				}
			}
		}

		if (type === 'google_storage_bucket') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(name) || name.startsWith('goog') || name.includes('google'))) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Google Cloud Storage bucket names must be 3–63 lowercase letters, numbers, dots, hyphens, or underscores, and cannot start with "goog" or contain "google".',
					path: 'name',
				});
			}
		}

		if (type === 'azurerm_mssql_server' || type === 'azurerm_postgresql_flexible_server') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name)) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Azure database server names must be 3–63 lowercase letters, numbers, or hyphens and cannot start or end with a hyphen.',
					path: 'name',
				});
			}
		}

		if (type === 'aws_db_instance') {
			const identifier = (resource.settings.identifier || '').trim();
			if (identifier && !isDynamicExpr(identifier) && (!/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(identifier) || identifier.includes('--'))) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'AWS RDS identifier must be 2–63 lowercase letters, numbers, or hyphens, start with a letter, avoid "--", and not end with a hyphen.',
					path: 'identifier',
				});
			}
			const retention = (resource.settings.backup_retention_period ?? '').trim();
			if (retention && !isDynamicExpr(retention)) {
				const days = Number(retention);
				if (!Number.isInteger(days) || days < 0 || days > 35) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'backup_retention_period must be a whole number from 0 to 35 days.',
						path: 'backup_retention_period',
					});
				}
			}
		}

		if (type === 'aws_eks_cluster') {
			const name = (resource.settings.name || resource.name).trim();
			if (name && !isDynamicExpr(name) && !/^[0-9A-Za-z][A-Za-z0-9_-]{0,99}$/.test(name)) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'AWS EKS cluster names must be 1–100 alphanumeric characters, hyphens, or underscores starting with a letter or digit.',
					path: 'name',
				});
			}
		}

		if (type === 'google_compute_firewall') {
			const priorityText = (resource.settings.priority ?? '').trim();
			if (priorityText && !isDynamicExpr(priorityText)) {
				const priority = Number(priorityText);
				if (!Number.isInteger(priority) || priority < 0 || priority > 65535) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'Google Cloud firewall priority must be a whole number from 0 to 65535.',
						path: 'priority',
					});
				}
			}
			const direction = (resource.settings.direction ?? 'INGRESS').trim().toUpperCase();
			const sources = (resource.settings.source_ranges ?? '').trim();
			if (direction === 'INGRESS' && (sources.includes('0.0.0.0/0') || sources.includes('::/0'))) {
				const allowsAdmin = resource.blocks.some(block => {
					if (block.type !== 'allow') { return false; }
					const ports = (block.values.ports ?? '').trim();
					return !ports || /\b(22|3389)\b/.test(ports);
				});
				if (allowsAdmin) {
					out.push({
						resourceId: resource.id,
						severity: 'warning',
						message: 'Firewall rule allows public ingress (0.0.0.0/0) to SSH/RDP or all ports. Restrict source_ranges or use IAP.',
						path: 'source_ranges',
					});
				}
			}
		}
	}
	return out;
}

/**
 * Returns the next unused Azure NSG rule priority (`100..4096`) for `direction` across both
 * inline `security_rule {}` blocks and separate `azurerm_network_security_rule` resources.
 */
export function nextNsgRulePriority(
	architecture: Architecture,
	nsg: Resource,
	direction: 'Inbound' | 'Outbound' = 'Inbound',
): number | undefined {
	const used = new Set<number>();
	const want = direction.toLowerCase();
	for (const block of nsg.blocks.filter(item => item.type === 'security_rule')) {
		const dir = (block.values.direction || 'Inbound').trim().toLowerCase();
		const num = Number(block.values.priority?.trim());
		if (dir === want && Number.isInteger(num) && num >= 100 && num <= 4096) { used.add(num); }
	}
	for (const other of architecture.resources) {
		if (resourceDefinition(other).type !== 'azurerm_network_security_rule') { continue; }
		const linked = other.resourceRefs?.[bindingKey({ kind: 'setting', name: 'network_security_group_name' })]?.refs.some(ref => ref.resourceId === nsg.id)
			|| inheritedReferences(architecture, other).some(ref => ref.source.id === nsg.id && ref.path.join('.') === 'network_security_group_name');
		if (!linked) { continue; }
		const dir = (other.settings.direction || 'Inbound').trim().toLowerCase();
		const num = Number(other.settings.priority?.trim());
		if (dir === want && Number.isInteger(num) && num >= 100 && num <= 4096) { used.add(num); }
	}
	for (let p = 100; p <= 4096; p += 10) {
		if (!used.has(p)) { return p; }
	}
	for (let p = 100; p <= 4096; p++) {
		if (!used.has(p)) { return p; }
	}
	return undefined;
}

export type InlineNsgRuleConversion = {
	blockId: string;
	name: string;
	settings: Record<string, string>;
};

const NSG_RULE_FIELDS = [
	'priority',
	'direction',
	'access',
	'protocol',
	'source_port_range',
	'source_port_ranges',
	'destination_port_range',
	'destination_port_ranges',
	'source_address_prefix',
	'source_address_prefixes',
	'destination_address_prefix',
	'destination_address_prefixes',
	'description',
] as const;

/**
 * Extracts inline `security_rule {}` blocks from an `azurerm_network_security_group` so they
 * can be converted into separate `azurerm_network_security_rule` resources in one action.
 */
export function inlineNsgRulesToConvert(nsg: Resource): InlineNsgRuleConversion[] {
	if (resourceDefinition(nsg).type !== 'azurerm_network_security_group') { return []; }
	const inlineBlocks = nsg.blocks.filter(block => block.type === 'security_rule');
	return inlineBlocks.map((block, index) => {
		const name = (block.values.name ?? '').trim() || ('rule_' + (index + 1));
		const settings: Record<string, string> = {};
		for (const field of NSG_RULE_FIELDS) {
			const value = block.values[field];
			if (value !== undefined && value.trim() !== '') { settings[field] = value; }
		}
		return { blockId: block.id, name, settings };
	});
}

export type InlineRouteConversion = {
	blockId: string;
	targetType: 'azurerm_route' | 'aws_route';
	name: string;
	settings: Record<string, string>;
};

/**
 * Extracts inline `route {}` blocks from `azurerm_route_table` or `aws_route_table`
 * so they can be converted into separate `azurerm_route` / `aws_route` resources.
 */
export function inlineRoutesToConvert(routeTable: Resource): InlineRouteConversion[] {
	const type = resourceDefinition(routeTable).type;
	if (type !== 'azurerm_route_table' && type !== 'aws_route_table') { return []; }
	const targetType = type === 'azurerm_route_table' ? 'azurerm_route' : 'aws_route';
	return routeTable.blocks
		.filter(block => block.type === 'route')
		.map((block, index) => {
			const name = (block.values.name ?? '').trim() || ('route_' + (index + 1));
			const settings: Record<string, string> = {};
			for (const [key, value] of Object.entries(block.values)) {
				if (key !== 'name' && value.trim() !== '') { settings[key] = value; }
			}
			return { blockId: block.id, targetType, name, settings };
		});
}

export type InlineAwsSgRuleConversion = {
	blockId: string;
	targetType: 'aws_vpc_security_group_ingress_rule' | 'aws_vpc_security_group_egress_rule';
	name: string;
	settings: Record<string, string>;
};

/**
 * Extracts inline `ingress {}` and `egress {}` blocks from `aws_security_group` so they can
 * be converted into separate `aws_vpc_security_group_ingress_rule` / `egress_rule` resources.
 */
export function inlineAwsSgRulesToConvert(sg: Resource): InlineAwsSgRuleConversion[] {
	if (resourceDefinition(sg).type !== 'aws_security_group') { return []; }
	const out: InlineAwsSgRuleConversion[] = [];
	let index = 0;
	for (const block of sg.blocks) {
		if (block.type !== 'ingress' && block.type !== 'egress') { continue; }
		index++;
		const targetType = block.type === 'ingress' ? 'aws_vpc_security_group_ingress_rule' : 'aws_vpc_security_group_egress_rule';
		const settings: Record<string, string> = {};
		const protocol = (block.values.protocol ?? '').trim();
		if (protocol) { settings.ip_protocol = protocol; }
		if (block.values.from_port?.trim()) { settings.from_port = block.values.from_port.trim(); }
		if (block.values.to_port?.trim()) { settings.to_port = block.values.to_port.trim(); }
		if (block.values.description?.trim()) { settings.description = block.values.description.trim(); }
		const firstOf = (raw: string | undefined): string | undefined => {
			if (!raw?.trim()) { return undefined; }
			try {
				const parsed: unknown = JSON.parse(raw);
				if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].trim()) { return parsed[0].trim(); }
			} catch { /* plain text */ }
			return raw.trim();
		};
		const ipv4 = firstOf(block.values.cidr_blocks);
		const ipv6 = firstOf(block.values.ipv6_cidr_blocks);
		if (ipv4) { settings.cidr_ipv4 = ipv4; }
		else if (ipv6) { settings.cidr_ipv6 = ipv6; }
		const baseName = (block.values.description ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
		out.push({
			blockId: block.id,
			targetType,
			name: baseName || (block.type + '_rule_' + index),
			settings,
		});
	}
	return out;
}
