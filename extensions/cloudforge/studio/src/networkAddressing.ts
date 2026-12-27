/*---------------------------------------------------------------------------------------------
 *  Network addressing: a virtual network (VPC) owns an address space; each subnet takes a
 *  smaller range inside it. These helpers check that plan locally and suggest the next free range.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Provider, Resource, ResourceBlock } from './model.ts';
import type { VariableDefinition } from './variables.ts';
import { resourceDefinition } from './fixture.ts';
import { bindingKey, bindingTarget, fieldTargetPath } from './fieldBindings.ts';
import { dynamicBlockConfigured, setOnlyInFile } from './additionalTerraform.ts';
import { resourceAncestors } from './resourceHierarchy.ts';
import { resourceTitle } from './resourceNaming.ts';

export type Ipv4Range = { start: number; end: number; prefix: number; aligned: boolean };
export type Ipv6Range = { start: bigint; end: bigint; prefix: number; aligned: boolean };
export const NETWORK_TYPES = ['azurerm_virtual_network', 'aws_vpc', 'google_compute_network'];
export const SUBNET_TYPES = ['azurerm_subnet', 'aws_subnet', 'google_compute_subnetwork'];
const PEERING_TYPES = ['azurerm_virtual_network_peering', 'aws_vpc_peering_connection', 'google_compute_network_peering'];
const RANGE_FIELDS = ['address_space', 'address_prefixes', 'cidr_block', 'ip_cidr_range'];

export type ReservedSubnetRule = {
	readonly exactName: string;
	readonly minPrefix: number;
	readonly service: string;
	readonly aliases: readonly string[];
};

const AZURE_RESERVED_SUBNETS: readonly ReservedSubnetRule[] = [
	{ exactName: 'GatewaySubnet', minPrefix: 27, service: 'VPN / ExpressRoute Gateway', aliases: ['gatewaysubnet'] },
	{ exactName: 'AzureFirewallSubnet', minPrefix: 26, service: 'Azure Firewall', aliases: ['azurefirewallsubnet', 'firewallsubnet'] },
	{ exactName: 'AzureFirewallManagementSubnet', minPrefix: 26, service: 'Azure Firewall Management', aliases: ['azurefirewallmanagementsubnet', 'azurefirewallmgmtsubnet'] },
	{ exactName: 'AzureBastionSubnet', minPrefix: 26, service: 'Azure Bastion', aliases: ['azurebastionsubnet', 'azurebastion', 'bastionsubnet'] },
	{ exactName: 'RouteServerSubnet', minPrefix: 27, service: 'Azure Route Server', aliases: ['routeserversubnet'] },
];

export type SubnetDelegationRule = {
	readonly serviceName: string;
	readonly label: string;
	readonly minPrefix: number;
	readonly recommendedPrefix?: number;
};

export const AZURE_SUBNET_DELEGATIONS: readonly SubnetDelegationRule[] = [
	{ serviceName: 'Microsoft.Web/serverFarms', label: 'Azure App Service VNet Integration', minPrefix: 28, recommendedPrefix: 26 },
	{ serviceName: 'Microsoft.App/environments', label: 'Azure Container Apps Environment', minPrefix: 27, recommendedPrefix: 23 },
	{ serviceName: 'Microsoft.Sql/managedInstances', label: 'Azure SQL Managed Instance', minPrefix: 27 },
	{ serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers', label: 'PostgreSQL Flexible Server', minPrefix: 28 },
	{ serviceName: 'Microsoft.DBforMySQL/flexibleServers', label: 'MySQL Flexible Server', minPrefix: 28 },
	{ serviceName: 'Microsoft.ContainerInstance/containerGroups', label: 'Azure Container Instances', minPrefix: 29 },
	{ serviceName: 'Microsoft.Netapp/volumes', label: 'Azure NetApp Files', minPrefix: 28 },
];

export function subnetDelegationRule(serviceName: string): SubnetDelegationRule | undefined {
	const normalized = serviceName.trim().toLowerCase();
	if (!normalized) { return undefined; }
	return AZURE_SUBNET_DELEGATIONS.find(rule => rule.serviceName.toLowerCase() === normalized);
}

const PROVIDER_SUBNET_LIMITS: Record<Provider, { reserved: number; maxPrefix: number; label: string }> = {
	azure: { reserved: 5, maxPrefix: 29, label: 'Azure' },
	aws: { reserved: 5, maxPrefix: 28, label: 'AWS' },
	gcp: { reserved: 4, maxPrefix: 29, label: 'Google Cloud' },
};

export function usableHostCount(prefix: number, provider: Provider = 'azure'): number {
	if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) { return 0; }
	const reserved = PROVIDER_SUBNET_LIMITS[provider]?.reserved ?? 5;
	return Math.max(0, 2 ** (32 - prefix) - reserved);
}

export function reservedSubnetRule(name: string): ReservedSubnetRule | undefined {
	const trimmed = name.trim();
	return AZURE_RESERVED_SUBNETS.find(rule => rule.exactName === trimmed);
}

function nearMissReservedSubnet(name: string): ReservedSubnetRule | undefined {
	const trimmed = name.trim();
	if (!trimmed || reservedSubnetRule(trimmed)) { return undefined; }
	const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
	return AZURE_RESERVED_SUBNETS.find(rule => rule.aliases.includes(normalized));
}

export function ipv4Range(text: string): Ipv4Range | undefined {
	const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(text.trim());
	if (!match) { return undefined; }
	const bytes = match.slice(1, 5).map(Number); const prefix = Number(match[5]);
	if (bytes.some(value => value > 255) || prefix > 32) { return undefined; }
	const value = bytes.reduce((sum, byte) => sum * 256 + byte, 0); const size = 2 ** (32 - prefix); const start = Math.floor(value / size) * size;
	return { start, end: start + size - 1, prefix, aligned: start === value };
}

/** Parses an RFC 4291 IPv6 CIDR (including `::` zero compression) into an exact 128-bit range. */
export function ipv6Range(text: string): Ipv6Range | undefined {
	const trimmed = text.trim();
	const slash = trimmed.indexOf('/');
	if (slash <= 0 || trimmed.indexOf('/', slash + 1) !== -1) { return undefined; }
	const addrPart = trimmed.slice(0, slash);
	const prefixPart = trimmed.slice(slash + 1);
	if (!/^\d{1,3}$/.test(prefixPart)) { return undefined; }
	const prefix = Number(prefixPart);
	if (prefix < 0 || prefix > 128) { return undefined; }
	if (addrPart.includes(':::')) { return undefined; }
	const halves = addrPart.split('::');
	if (halves.length > 2) { return undefined; }
	const parseGroups = (part: string): number[] | undefined => {
		if (!part) { return []; }
		const pieces = part.split(':');
		const groups: number[] = [];
		for (const piece of pieces) {
			if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) { return undefined; }
			groups.push(parseInt(piece, 16));
		}
		return groups;
	};
	const left = parseGroups(halves[0]);
	const right = halves.length === 2 ? parseGroups(halves[1]) : [];
	if (!left || !right) { return undefined; }
	let groups: number[];
	if (halves.length === 2) {
		const missing = 8 - (left.length + right.length);
		if (missing < 1) { return undefined; }
		groups = [...left, ...Array<number>(missing).fill(0), ...right];
	} else {
		if (left.length !== 8) { return undefined; }
		groups = left;
	}
	let value = 0n;
	for (const group of groups) { value = (value << 16n) | BigInt(group); }
	const hostBits = BigInt(128 - prefix);
	const size = 1n << hostBits;
	const mask = hostBits === 128n ? 0n : (~0n << hostBits) & ((1n << 128n) - 1n);
	const start = value & mask;
	return { start, end: start + size - 1n, prefix, aligned: start === value };
}

/** Formats a 128-bit IPv6 address and prefix using canonical RFC 5952 `::` compression. */
export function formatIpv6Cidr(start: bigint, prefix: number): string {
	const groups: number[] = [];
	for (let shift = 112n; shift >= 0n; shift -= 16n) {
		groups.push(Number((start >> shift) & 0xffffn));
	}
	let bestStart = -1;
	let bestLen = 0;
	for (let i = 0; i < 8;) {
		if (groups[i] !== 0) { i++; continue; }
		let j = i;
		while (j < 8 && groups[j] === 0) { j++; }
		if (j - i > bestLen) { bestStart = i; bestLen = j - i; }
		i = j;
	}
	if (bestLen >= 2) {
		const left = groups.slice(0, bestStart).map(g => g.toString(16)).join(':');
		const right = groups.slice(bestStart + bestLen).map(g => g.toString(16)).join(':');
		return left + '::' + right + '/' + prefix;
	}
	return groups.map(g => g.toString(16)).join(':') + '/' + prefix;
}

export function formatCidr(start: number, prefix: number): string {
	return [24, 16, 8, 0].map(shift => Math.floor(start / 2 ** shift) % 256).join('.') + '/' + prefix;
}

function formatIpv4(address: number): string {
	return [24, 16, 8, 0].map(shift => Math.floor(address / 2 ** shift) % 256).join('.');
}

function exactCidrForSpan(start: number, end: number): string | undefined {
	const size = end - start + 1;
	if (size <= 0 || (size & (size - 1)) !== 0) { return undefined; }
	const prefix = 32 - Math.round(Math.log2(size));
	if (prefix < 0 || prefix > 32) { return undefined; }
	if (start % size !== 0) { return undefined; }
	return formatCidr(start, prefix);
}

/**
 * Evaluates simple Terraform CIDR expressions (`var.<name>` with a non-sensitive default and
 * `cidrsubnet(prefix, newbits, netnum)`) without executing Terraform or exposing sensitive values.
 */
export function evaluateCidrExpression(expr: string, variables?: readonly VariableDefinition[]): string | undefined {
	let text = expr.trim();
	if (!text) { return undefined; }
	if (text.startsWith('[') && text.endsWith(']')) {
		const inner = text.slice(1, -1).trim();
		if (!inner || inner.includes(',')) {
			// Only unwrap single-element list wrappers like [cidrsubnet(...)] or [var.cidr];
			// allow commas inside function calls like cidrsubnet(a, b, c).
			if (!/^[a-z_][a-z0-9_]*\([^()]*\)$/i.test(inner)) { return undefined; }
		}
		text = inner;
	}
	const quoted = /^"([^"]+)"$/.exec(text);
	if (quoted) { return ipv4Range(quoted[1]) ? quoted[1].trim() : undefined; }
	const varMatch = /^var\.([a-zA-Z_][a-zA-Z0-9_-]*)$/.exec(text);
	if (varMatch) {
		const found = variables?.find(item => item.name === varMatch[1]);
		// The value Terraform uses: a value set for the variable (tfvars), else its default.
		const variable = found && found.value !== undefined && found.value !== null ? { ...found, defaultValue: found.value } : found;
		if (!variable || variable.sensitive || variable.defaultValue === undefined || variable.defaultValue === null) { return undefined; }
		if (typeof variable.defaultValue === 'string') {
			const raw = variable.defaultValue.trim();
			if (!raw) { return undefined; }
			if (ipv4Range(raw)) { return raw; }
			try {
				const parsed: unknown = JSON.parse(raw);
				if (Array.isArray(parsed) && typeof parsed[0] === 'string' && ipv4Range(parsed[0])) { return parsed[0].trim(); }
			} catch { /* Not a JSON list default. */ }
			return undefined;
		}
		if (Array.isArray(variable.defaultValue) && typeof variable.defaultValue[0] === 'string' && ipv4Range(variable.defaultValue[0])) {
			return variable.defaultValue[0].trim();
		}
		return undefined;
	}
	const fnMatch = /^cidrsubnet\(\s*([^,]+?)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(text);
	if (fnMatch) {
		const baseText = evaluateCidrExpression(fnMatch[1], variables);
		if (!baseText) { return undefined; }
		const base = ipv4Range(baseText);
		const newbits = Number(fnMatch[2]);
		const netnum = Number(fnMatch[3]);
		if (!base || !Number.isInteger(newbits) || !Number.isInteger(netnum) || newbits < 0 || base.prefix + newbits > 32) { return undefined; }
		if (netnum < 0 || netnum >= 2 ** newbits) { return undefined; }
		const nextPrefix = base.prefix + newbits;
		const subnetSize = 2 ** (32 - nextPrefix);
		return formatCidr(base.start + netnum * subnetSize, nextPrefix);
	}
	return undefined;
}

/** Every CIDR text in the resource's address fields, with its parsed IPv4 and/or IPv6 range. */
export function addressRanges(resource: Resource, architecture?: Architecture) {
	const variables = architecture?.variables;
	const out: { name: string; value: string; range: Ipv4Range | undefined; ipv6?: Ipv6Range; fromExpression?: boolean }[] = [];
	const seenPaths = new Set<string>();
	const entries = Object.entries(resource.settings).filter(([name]) => RANGE_FIELDS.includes(fieldTargetPath(resource, { kind: 'setting', name }).join('.')));
	for (const [name, value] of entries) {
		const targetPath = fieldTargetPath(resource, { kind: 'setting', name }).join('.');
		const hasExtraExpr = resource.terraformExtras?.attrs[targetPath] !== undefined;
		const hasBinding = !!resource.fieldBindings?.[bindingKey({ kind: 'setting', name })] || !!resource.resourceRefs?.[bindingKey({ kind: 'setting', name })]?.items?.length;
		let values: unknown = value;
		try { values = JSON.parse(value); } catch { /* Legacy CIDR text. */ }
		const items = (Array.isArray(values) ? values : [values]).filter((item): item is string => typeof item === 'string');
		for (const text of items) {
			if (!text.trim() && (hasExtraExpr || hasBinding)) { continue; }
			const direct = ipv4Range(text);
			const direct6 = direct ? undefined : ipv6Range(text);
			if (direct) {
				seenPaths.add(targetPath);
				out.push({ name, value: text, range: direct });
			} else if (direct6) {
				seenPaths.add(targetPath);
				out.push({ name, value: text, range: undefined, ipv6: direct6 });
			} else {
				const evaluated = evaluateCidrExpression(text, variables);
				if (evaluated) {
					seenPaths.add(targetPath);
					out.push({ name, value: evaluated, range: ipv4Range(evaluated), fromExpression: true });
				} else {
					out.push({ name, value: text, range: undefined });
				}
			}
		}
	}
	if (architecture && resource.fieldBindings) {
		for (const [key, binding] of Object.entries(resource.fieldBindings)) {
			let settingName: string | undefined;
			if (key.startsWith('setting:')) {
				settingName = key.slice('setting:'.length);
			} else {
				try {
					const parsed: unknown = JSON.parse(key);
					if (Array.isArray(parsed) && parsed[0] === 'setting' && typeof parsed[1] === 'string') { settingName = parsed[1]; }
				} catch { /* ignore non-JSON key */ }
			}
			if (!settingName) { continue; }
			const targetPath = fieldTargetPath(resource, { kind: 'setting', name: settingName }).join('.');
			if (!RANGE_FIELDS.includes(targetPath) || seenPaths.has(targetPath)) { continue; }
			const boundVar = variables?.find(item => item.id === binding.variableId);
			const evaluated = boundVar ? evaluateCidrExpression('var.' + boundVar.name, variables) : undefined;
			if (evaluated) {
				seenPaths.add(targetPath);
				out.push({ name: settingName, value: evaluated, range: ipv4Range(evaluated), fromExpression: true });
			}
		}
	}
	// A list mixing typed ranges and variables: ["10.0.0.0/16", var.extra] or [var.address_space].
	if (architecture && resource.resourceRefs) {
		for (const [key, binding] of Object.entries(resource.resourceRefs)) {
			const target = bindingTarget(key);
			if (target?.kind !== 'setting' || !binding.items?.length) { continue; }
			const targetPath = fieldTargetPath(resource, target).join('.');
			if (!RANGE_FIELDS.includes(targetPath) || seenPaths.has(targetPath)) { continue; }
			for (const entry of binding.items) {
				const variable = entry.kind === 'variable' ? variables?.find(item => item.id === entry.variableId) : undefined;
				const evaluated = entry.kind === 'value' ? (ipv4Range(entry.value) ? entry.value.trim() : undefined)
					: entry.kind === 'variable' && variable && !entry.path?.length ? evaluateCidrExpression('var.' + variable.name, variables) : undefined;
				if (evaluated) {
					seenPaths.add(targetPath);
					out.push({ name: target.name, value: evaluated, range: ipv4Range(evaluated), ...(entry.kind === 'variable' ? { fromExpression: true } : {}) });
				}
			}
		}
	}
	if (architecture && resource.terraformExtras?.attrs) {
		for (const [attrName, extraValue] of Object.entries(resource.terraformExtras.attrs)) {
			if (!RANGE_FIELDS.includes(attrName) || seenPaths.has(attrName)) { continue; }
			// `[cidrsubnet(var.address_space, 4, 1)]` arrives as a list of expressions.
			for (const item of Array.isArray(extraValue) ? extraValue : [extraValue]) {
				const text = typeof item === 'string' ? JSON.stringify(item) : item && typeof item === 'object' && '$expr' in item && typeof item.$expr === 'string' ? item.$expr : undefined;
				const evaluated = text ? evaluateCidrExpression(text, variables) : undefined;
				if (evaluated) {
					seenPaths.add(attrName);
					out.push({ name: attrName, value: evaluated, range: ipv4Range(evaluated), fromExpression: true });
				}
			}
		}
	}
	// AWS secondary VPC CIDR blocks (`aws_vpc_ipv4_cidr_block_association`) extend the VPC's address space.
	if (architecture && resourceDefinition(resource).type === 'aws_vpc') {
		for (const other of architecture.resources) {
			if (resourceDefinition(other).type !== 'aws_vpc_ipv4_cidr_block_association') { continue; }
			const attached = other.parentId === resource.id
				|| Object.values(other.resourceRefs ?? {}).some(binding => binding.refs.some(ref => ref.resourceId === resource.id));
			if (!attached) { continue; }
			for (const secondary of addressRanges(other, architecture)) {
				if (secondary.range) { out.push(secondary); }
			}
		}
	}
	return out;
}

export const isNetwork = (resource: Resource) => NETWORK_TYPES.includes(resourceDefinition(resource).type);
export const isSubnet = (resource: Resource) => resource.kind === 'subnet' || SUBNET_TYPES.includes(resourceDefinition(resource).type);

export function parentNetwork(architecture: Architecture, subnet: Resource): Resource | undefined {
	const ancestor = resourceAncestors(architecture, subnet).find(isNetwork);
	if (ancestor) { return ancestor; }
	const visual = subnet.visualParentId ? architecture.resources.find(item => item.id === subnet.visualParentId) : undefined;
	return visual && isNetwork(visual) ? visual : undefined;
}

export function networkSubnets(architecture: Architecture, network: Resource): Resource[] {
	return architecture.resources.filter(item => isSubnet(item) && parentNetwork(architecture, item)?.id === network.id);
}

/** Distinct pairs of networks connected directly or through a cloud peering resource. */
export function peeredNetworkPairs(architecture: Architecture): Array<[Resource, Resource]> {
	const networksById = new Map(architecture.resources.filter(isNetwork).map(network => [network.id, network]));
	const pairs = new Map<string, [Resource, Resource]>();
	const addPair = (a: Resource | undefined, b: Resource | undefined) => {
		if (!a || !b || a.id === b.id) { return; }
		const [first, second] = a.id < b.id ? [a, b] : [b, a];
		pairs.set(first.id + '|' + second.id, [first, second]);
	};
	for (const connection of architecture.connections) {
		if (connection.source.kind === 'element' && connection.target.kind === 'element') {
			addPair(networksById.get(connection.source.elementId), networksById.get(connection.target.elementId));
		}
	}
	for (const resource of architecture.resources) {
		if (!PEERING_TYPES.includes(resourceDefinition(resource).type)) { continue; }
		const linked = new Set<string>();
		if (resource.parentId && networksById.has(resource.parentId)) { linked.add(resource.parentId); }
		for (const connection of architecture.connections) {
			if (connection.source.kind === 'element' && connection.target.kind === 'element') {
				if (connection.source.elementId === resource.id && networksById.has(connection.target.elementId)) { linked.add(connection.target.elementId); }
				if (connection.target.elementId === resource.id && networksById.has(connection.source.elementId)) { linked.add(connection.source.elementId); }
			}
		}
		for (const refBinding of Object.values(resource.resourceRefs ?? {})) {
			for (const ref of refBinding.refs) {
				if (networksById.has(ref.resourceId)) { linked.add(ref.resourceId); }
			}
			for (const item of refBinding.items ?? []) {
				if (item.kind === 'ref' && networksById.has(item.resourceId)) { linked.add(item.resourceId); }
			}
		}
		const ids = [...linked];
		for (let i = 0; i < ids.length; i++) {
			for (let j = i + 1; j < ids.length; j++) {
				addPair(networksById.get(ids[i]), networksById.get(ids[j]));
			}
		}
	}
	return [...pairs.values()];
}

/** The first free block of the given size inside the network's address space, or undefined when full. */
export function nextFreeRange(architecture: Architecture, network: Resource, prefix = 24): string | undefined {
	const spaces = addressRanges(network, architecture).flatMap(item => item.range ? [item.range] : []);
	const used = networkSubnets(architecture, network).flatMap(subnet => addressRanges(subnet, architecture).flatMap(item => item.range ? [item.range] : []));
	for (const space of spaces) {
		const size = 2 ** (32 - Math.max(prefix, space.prefix));
		for (let start = space.start; start + size - 1 <= space.end; start += size) {
			const end = start + size - 1;
			if (!used.some(range => range.start <= end && range.end >= start)) { return formatCidr(start, Math.max(prefix, space.prefix)); }
		}
	}
	return undefined;
}

export type AddressFinding = { resourceId: string; severity: 'error' | 'warning'; message: string; path: string };

/** Subnet ranges against their network: empty entries, host bits set, reserved subnet rules, overlaps, peering overlaps. */
export function addressFindings(architecture: Architecture): AddressFinding[] {
	const out: AddressFinding[] = [];
	const path = (resource: Resource, name: string) => fieldTargetPath(resource, { kind: 'setting', name }).join('.');
	for (const resource of architecture.resources) {
		if (!isNetwork(resource) && !isSubnet(resource)) { continue; }
		const items = addressRanges(resource, architecture);
		for (const item of items) {
			if (!item.value.trim()) { out.push({ resourceId: resource.id, severity: 'error', message: 'Address range is empty. Enter a CIDR range such as 10.0.1.0/24, or remove the entry.', path: path(resource, item.name) }); }
			else if (item.range && !item.range.aligned) { out.push({ resourceId: resource.id, severity: 'error', message: item.value + ' is not the start of a /' + item.range.prefix + ' range. Use ' + formatCidr(item.range.start, item.range.prefix) + '.', path: path(resource, item.name) }); }
			else if (item.ipv6 && !item.ipv6.aligned) { out.push({ resourceId: resource.id, severity: 'error', message: item.value + ' is not the start of a /' + item.ipv6.prefix + ' IPv6 range. Use ' + formatIpv6Cidr(item.ipv6.start, item.ipv6.prefix) + '.', path: path(resource, item.name) }); }
		}
		if (isSubnet(resource)) {
			const limit = PROVIDER_SUBNET_LIMITS[resource.provider];
			const isAzureSubnet = resourceDefinition(resource).type === 'azurerm_subnet';
			const reserved = isAzureSubnet ? reservedSubnetRule(resource.name) : undefined;
			const nearMiss = isAzureSubnet ? nearMissReservedSubnet(resource.name) : undefined;
			if (nearMiss) {
				out.push({
					resourceId: resource.id,
					severity: 'warning',
					message: 'Azure requires the exact subnet name "' + nearMiss.exactName + '" for ' + nearMiss.service + ' (currently "' + resource.name + '").',
					path: 'name',
				});
			}
			for (const item of items) {
				if (!item.range) { continue; }
				if (reserved && item.range.prefix > reserved.minPrefix) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: reserved.exactName + ' (' + reserved.service + ') must be at least /' + reserved.minPrefix + ' (currently /' + item.range.prefix + ').',
						path: path(resource, item.name),
					});
				} else if (limit && item.range.prefix > limit.maxPrefix) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: limit.label + ' subnets must be at least /' + limit.maxPrefix + ' (currently /' + item.range.prefix + '; ' + limit.label + ' reserves ' + limit.reserved + ' addresses per subnet).',
						path: path(resource, item.name),
					});
				}
			}
			// Azure subnet delegations: at most one delegation per subnet, and respect delegated service min CIDR.
			if (isAzureSubnet) {
				const delegations = resource.blocks.filter(block => block.type === 'delegation');
				if (delegations.length > 1) {
					out.push({
						resourceId: resource.id,
						severity: 'error',
						message: 'Azure allows only one delegation per subnet (currently ' + delegations.length + ').',
						path: 'delegation',
					});
				}
				for (const delegation of delegations) {
					const serviceBlock = delegation.blocks.find(child => child.type === 'service_delegation');
					const serviceName = (serviceBlock?.values.name ?? delegation.values.service_name ?? '').trim();
					const rule = subnetDelegationRule(serviceName);
					if (!rule) { continue; }
					for (const item of items) {
						if (item.range && item.range.prefix > rule.minPrefix) {
							out.push({
								resourceId: resource.id,
								severity: 'error',
								message: 'Subnet delegated to ' + rule.serviceName + ' (' + rule.label + ') must be at least /' + rule.minPrefix + ' (currently /' + item.range.prefix + ').',
								path: path(resource, item.name),
							});
						}
					}
				}
			}
			// GCP secondary_ip_range blocks: validate CIDR alignment and overlap against primary & sibling secondary ranges.
			if (resourceDefinition(resource).type === 'google_compute_subnetwork') {
				const secondaryRanges: { label: string; value: string; range: Ipv4Range }[] = [];
				for (const block of resource.blocks.filter(child => child.type === 'secondary_ip_range')) {
					const cidr = (block.values.ip_cidr_range ?? '').trim();
					const label = (block.values.range_name ?? '').trim() || 'secondary_ip_range';
					if (!cidr) { continue; }
					const parsed = ipv4Range(cidr);
					if (parsed && !parsed.aligned) {
						out.push({
							resourceId: resource.id,
							severity: 'error',
							message: 'secondary_ip_range ' + label + ': ' + cidr + ' is not the start of a /' + parsed.prefix + ' range. Use ' + formatCidr(parsed.start, parsed.prefix) + '.',
							path: 'secondary_ip_range.ip_cidr_range',
						});
					}
					if (parsed) {
						for (const primary of items) {
							if (primary.range && primary.range.start <= parsed.end && primary.range.end >= parsed.start) {
								out.push({
									resourceId: resource.id,
									severity: 'error',
									message: 'secondary_ip_range ' + label + ' (' + cidr + ') overlaps the subnet primary range ' + primary.value + '.',
									path: 'secondary_ip_range.ip_cidr_range',
								});
							}
						}
						for (const prev of secondaryRanges) {
							if (prev.range.start <= parsed.end && prev.range.end >= parsed.start) {
								out.push({
									resourceId: resource.id,
									severity: 'error',
									message: 'secondary_ip_range ' + label + ' (' + cidr + ') overlaps secondary range ' + prev.label + ' (' + prev.value + ').',
									path: 'secondary_ip_range.ip_cidr_range',
								});
							}
						}
						secondaryRanges.push({ label, value: cidr, range: parsed });
					}
				}
			}
		}
	}
	// Azure needs a range or an IPAM pool on every network and subnet (provider: "one of address_space,ip_address_pool").
	const required: Record<string, { field: string; label: string; example: string }> = {
		azurerm_virtual_network: { field: 'address_space', label: 'Address space', example: '10.20.0.0/16' },
		azurerm_subnet: { field: 'address_prefixes', label: 'Address prefixes', example: '10.20.1.0/24' },
	};
	for (const resource of architecture.resources) {
		const rule = required[resourceDefinition(resource).type];
		if (!rule) { continue; }
		const set = addressRanges(resource, architecture).some(item => item.value.trim()) || resource.terraformExtras?.attrs[rule.field] !== undefined
			|| Object.keys(resource.fieldBindings ?? {}).some(key => key.includes(rule.field) || /address/i.test(key))
			|| resource.blocks.some(block => block.type === 'ip_address_pool') || resource.terraformExtras?.blocks.some(block => block.type === 'ip_address_pool')
			|| setOnlyInFile(resource, rule.field) || dynamicBlockConfigured(resource, 'ip_address_pool');
		if (!set) { out.push({ resourceId: resource.id, severity: 'error', message: rule.label + ' is required: enter a range such as ' + rule.example + ' (or add an IP address pool).', path: rule.field }); }
	}
	// Inline blocks: blank list entries and inline subnets without a name are rejected by Terraform.
	const visit = (resource: Resource, blocks: Resource['blocks'], prefix: string) => {
		for (const block of blocks) {
			const at = prefix + block.type;
			for (const [name, text] of Object.entries(block.values)) {
				let parsed: unknown; try { parsed = JSON.parse(text); } catch { continue; }
				if (Array.isArray(parsed) && parsed.some(item => item === '')) { out.push({ resourceId: resource.id, severity: 'error', message: at + ': ' + name.replaceAll('_', ' ') + ' has an empty entry. Fill it in or remove it.', path: at + '.' + name }); }
			}
			if (resourceDefinition(resource).type === 'azurerm_virtual_network' && block.type === 'subnet' && !(block.values.name ?? block.values['Subnet name'] ?? '').trim()) {
				out.push({ resourceId: resource.id, severity: 'error', message: 'Inline subnet block needs a name. Better: remove inline subnets and use subnet resources inside the network.', path: at + '.name' });
			}
			visit(resource, block.blocks, at + '.');
		}
	};
	for (const resource of architecture.resources) { visit(resource, resource.blocks, ''); }
	for (const network of architecture.resources.filter(isNetwork)) {
		const netIpv6Spaces = addressRanges(network, architecture).filter(item => item.ipv6);
		const subnets = networkSubnets(architecture, network).map(subnet => ({
			subnet,
			items: addressRanges(subnet, architecture).filter(item => item.range),
			items6: addressRanges(subnet, architecture).filter(item => item.ipv6),
		}));
		for (const entry of subnets) {
			if (netIpv6Spaces.length > 0) {
				for (const v6 of entry.items6) {
					if (!netIpv6Spaces.some(space => space.ipv6!.start <= v6.ipv6!.start && space.ipv6!.end >= v6.ipv6!.end)) {
						out.push({
							resourceId: entry.subnet.id,
							severity: 'error',
							message: 'IPv6 subnet range ' + v6.value + ' is outside the network\'s IPv6 address space (' + netIpv6Spaces.map(space => space.value).join(', ') + ').',
							path: path(entry.subnet, v6.name),
						});
					}
				}
			}
		}
		for (let i = 0; i < subnets.length; i++) {
			for (let j = i + 1; j < subnets.length; j++) {
				for (const a of subnets[i].items) {
					const b = subnets[j].items.find(other => other.range!.start <= a.range!.end && other.range!.end >= a.range!.start);
					if (b) { out.push({ resourceId: subnets[j].subnet.id, severity: 'error', message: 'Subnet range ' + b.value + ' overlaps ' + a.value + ' in ' + resourceTitle(subnets[i].subnet, architecture) + '. Subnets in one network need separate ranges.', path: path(subnets[j].subnet, b.name) }); }
				}
				for (const a of subnets[i].items6) {
					const b = subnets[j].items6.find(other => other.ipv6!.start <= a.ipv6!.end && other.ipv6!.end >= a.ipv6!.start);
					if (b) { out.push({ resourceId: subnets[j].subnet.id, severity: 'error', message: 'IPv6 subnet range ' + b.value + ' overlaps ' + a.value + ' in ' + resourceTitle(subnets[i].subnet, architecture) + '. Subnets in one network need separate ranges.', path: path(subnets[j].subnet, b.name) }); }
				}
			}
		}
	}
	// Peered or connected networks cannot share overlapping IPv4 or IPv6 CIDR blocks.
	const effectiveRanges = (network: Resource) => {
		const direct = addressRanges(network, architecture).filter(item => item.range || item.ipv6);
		if (direct.length > 0) { return direct; }
		return networkSubnets(architecture, network).flatMap(subnet => addressRanges(subnet, architecture).filter(item => item.range || item.ipv6));
	};
	for (const [first, second] of peeredNetworkPairs(architecture)) {
		const firstRanges = effectiveRanges(first);
		const secondRanges = effectiveRanges(second);
		for (const a of firstRanges) {
			if (a.range) {
				const b = secondRanges.find(other => other.range && other.range.start <= a.range!.end && other.range.end >= a.range!.start);
				if (b) {
					out.push({
						resourceId: second.id,
						severity: 'error',
						message: 'Peered network range ' + b.value + ' overlaps ' + a.value + ' in ' + (resourceTitle(first, architecture)) + '. Connected or peered networks cannot use overlapping CIDR ranges.',
						path: path(second, b.name),
					});
				}
			}
			if (a.ipv6) {
				const b6 = secondRanges.find(other => other.ipv6 && other.ipv6.start <= a.ipv6!.end && other.ipv6.end >= a.ipv6!.start);
				if (b6) {
					out.push({
						resourceId: second.id,
						severity: 'error',
						message: 'Peered IPv6 network range ' + b6.value + ' overlaps ' + a.value + ' in ' + (resourceTitle(first, architecture)) + '. Connected or peered networks cannot use overlapping CIDR ranges.',
						path: path(second, b6.name),
					});
				}
			}
		}
	}
	return out;
}

export type AddressHint = { text: string; suggestion?: string };

/** Plain guidance under a network's address space or a subnet's address prefixes. */
export function addressHint(architecture: Architecture | undefined, resource: Resource, path: string): AddressHint | undefined {
	if (!architecture || !RANGE_FIELDS.includes(path)) { return undefined; }
	if (isNetwork(resource)) {
		const subnets = networkSubnets(architecture, resource);
		const used = subnets.flatMap(subnet => addressRanges(subnet, architecture).filter(item => item.value).map(item => item.value + ' (' + (resourceTitle(subnet, architecture)) + ')'));
		const next = nextFreeRange(architecture, resource);
		return { text: 'The whole address range of this network, for example 10.20.0.0/16. Each subnet takes a smaller range inside it.' + (used.length ? ' In use: ' + used.join(', ') + '.' : ' No subnets yet.') + (next ? ' Next free /24: ' + next + '.' : '') };
	}
	if (isSubnet(resource)) {
		const network = parentNetwork(architecture, resource);
		const space = network ? addressRanges(network, architecture).filter(item => item.value).map(item => item.value) : [];
		const current = addressRanges(resource, architecture).filter(item => item.range);
		const reserved = resourceDefinition(resource).type === 'azurerm_subnet' ? reservedSubnetRule(resource.name) : undefined;
		const suggestedPrefix = reserved ? reserved.minPrefix : 24;
		const next = network ? nextFreeRange(architecture, network, suggestedPrefix) : undefined;
		const limit = PROVIDER_SUBNET_LIMITS[resource.provider];
		const usableSummary = current.length && limit
			? ' ' + current.map(item => item.value + ' has ' + usableHostCount(item.range!.prefix, resource.provider) + ' usable addresses').join('; ') + ' (' + limit.label + ' reserves ' + limit.reserved + ').'
			: '';
		const reservedNote = reserved ? ' ' + reserved.exactName + ' requires at least /' + reserved.minPrefix + '.' : '';
		if (!network) { return { text: 'A range for this subnet, for example 10.0.1.0/24. Place the subnet inside its network on the canvas to check it against the network\'s address space.' + usableSummary + reservedNote }; }
		return { text: 'A range inside the network\'s address space' + (space.length ? ' (' + space.join(', ') + ')' : '') + ' that no other subnet uses.' + usableSummary + reservedNote + (next ? ' Next free /' + suggestedPrefix + ': ' + next + '.' : ''), ...(next && !current.length ? { suggestion: next } : {}) };
	}
	return undefined;
}

export type AddressPlanSegment = {
	kind: 'used' | 'free';
	start: number;
	end: number;
	size: number;
	fraction: number;
	label: string;
	cidr?: string;
	resourceId?: string;
	resourceName?: string;
	usableHosts: number;
};

export type AddressSpacePlan = {
	cidr: string;
	start: number;
	end: number;
	totalAddresses: number;
	usedAddresses: number;
	utilizationPercent: number;
	segments: AddressPlanSegment[];
};

export type FreeBlockCandidate = {
	cidr: string;
	prefix: number;
	usableHosts: number;
};

export type NetworkAddressPlan = {
	spaces: AddressSpacePlan[];
	freeBlocks: FreeBlockCandidate[];
	targetPrefix: number;
};

const MAX_PLAN_SCAN_STEPS = 4096;

/**
 * Partitions each of the network's IPv4 address spaces into contiguous used/free segments
 * and finds up to `maxCandidates` aligned free blocks of size `targetPrefix`.
 */
export function networkAddressPlan(
	architecture: Architecture,
	network: Resource,
	targetPrefix = 24,
	maxCandidates = 6,
): NetworkAddressPlan {
	const clampedPrefix = Math.min(29, Math.max(8, Math.round(targetPrefix)));
	const spacesRaw = addressRanges(network, architecture).flatMap(item => item.range ? [{ value: item.value, range: item.range }] : []);
	const usedRaw = networkSubnets(architecture, network).flatMap(subnet =>
		addressRanges(subnet, architecture)
			.filter(item => item.range)
			.map(item => ({
				start: item.range!.start,
				end: item.range!.end,
				prefix: item.range!.prefix,
				cidr: item.value,
				resourceId: subnet.id,
				resourceName: resourceTitle(subnet, architecture),
			}))
	);
	const reserved = PROVIDER_SUBNET_LIMITS[network.provider]?.reserved ?? 5;
	const spaces: AddressSpacePlan[] = [];
	const freeBlocks: FreeBlockCandidate[] = [];

	for (const spaceEntry of spacesRaw) {
		const { start: spaceStart, end: spaceEnd, prefix: spacePrefix } = spaceEntry.range;
		const totalAddresses = spaceEnd - spaceStart + 1;
		const clipped = usedRaw
			.filter(item => item.start <= spaceEnd && item.end >= spaceStart)
			.map(item => ({
				...item,
				clippedStart: Math.max(spaceStart, item.start),
				clippedEnd: Math.min(spaceEnd, item.end),
			}))
			.sort((a, b) => a.clippedStart - b.clippedStart || a.clippedEnd - b.clippedEnd);

		const segments: AddressPlanSegment[] = [];
		let cursor = spaceStart;
		let usedAddresses = 0;

		for (const item of clipped) {
			if (item.clippedStart > cursor) {
				const freeEnd = item.clippedStart - 1;
				const segSize = freeEnd - cursor + 1;
				const exact = exactCidrForSpan(cursor, freeEnd);
				segments.push({
					kind: 'free',
					start: cursor,
					end: freeEnd,
					size: segSize,
					fraction: segSize / totalAddresses,
					label: exact ?? (formatIpv4(cursor) + '–' + formatIpv4(freeEnd)),
					...(exact ? { cidr: exact } : {}),
					usableHosts: Math.max(0, segSize - reserved),
				});
			}
			const segStart = Math.max(cursor, item.clippedStart);
			if (segStart <= item.clippedEnd) {
				const segSize = item.clippedEnd - segStart + 1;
				usedAddresses += segSize;
				segments.push({
					kind: 'used',
					start: segStart,
					end: item.clippedEnd,
					size: segSize,
					fraction: segSize / totalAddresses,
					label: item.cidr,
					cidr: item.cidr,
					resourceId: item.resourceId,
					resourceName: item.resourceName,
					usableHosts: usableHostCount(item.prefix, network.provider),
				});
				cursor = item.clippedEnd + 1;
			}
		}

		if (cursor <= spaceEnd) {
			const segSize = spaceEnd - cursor + 1;
			const exact = exactCidrForSpan(cursor, spaceEnd);
			segments.push({
				kind: 'free',
				start: cursor,
				end: spaceEnd,
				size: segSize,
				fraction: segSize / totalAddresses,
				label: exact ?? (formatIpv4(cursor) + '–' + formatIpv4(spaceEnd)),
				...(exact ? { cidr: exact } : {}),
				usableHosts: Math.max(0, segSize - reserved),
			});
		}

		spaces.push({
			cidr: spaceEntry.value,
			start: spaceStart,
			end: spaceEnd,
			totalAddresses,
			usedAddresses,
			utilizationPercent: totalAddresses > 0 ? Math.min(100, Math.round((usedAddresses / totalAddresses) * 100)) : 0,
			segments,
		});

		const effPrefix = Math.max(clampedPrefix, spacePrefix);
		const blockSize = 2 ** (32 - effPrefix);
		let steps = 0;
		for (let pos = spaceStart; pos + blockSize - 1 <= spaceEnd && freeBlocks.length < maxCandidates && steps < MAX_PLAN_SCAN_STEPS; pos += blockSize, steps++) {
			const blockEnd = pos + blockSize - 1;
			if (!usedRaw.some(item => item.start <= blockEnd && item.end >= pos)) {
				freeBlocks.push({
					cidr: formatCidr(pos, effPrefix),
					prefix: effPrefix,
					usableHosts: usableHostCount(effPrefix, network.provider),
				});
			}
		}
	}

	return { spaces, freeBlocks, targetPrefix: clampedPrefix };
}

export type InlineSubnetConversion = {
	blockId: string;
	name: string;
	addressPrefixes: string[];
	securityGroup?: string;
};

/**
 * Extracts inline `subnet {}` blocks from an `azurerm_virtual_network` so they can be
 * converted into separate `azurerm_subnet` resources in one action.
 */
export function inlineSubnetsToConvert(network: Resource): InlineSubnetConversion[] {
	if (resourceDefinition(network).type !== 'azurerm_virtual_network') { return []; }
	const out: InlineSubnetConversion[] = [];
	const inlineBlocks = network.blocks.filter(block => block.type === 'subnet');
	for (let i = 0; i < inlineBlocks.length; i++) {
		const block = inlineBlocks[i];
		const rawName = (block.values.name ?? block.values['Subnet name'] ?? '').trim();
		const name = rawName || ('subnet-' + (i + 1));
		const rawPrefixes = block.values.address_prefixes ?? block.values['Address prefixes'] ?? block.values.address_prefix ?? '';
		let parsed: unknown = rawPrefixes;
		try { parsed = JSON.parse(rawPrefixes); } catch { /* Single CIDR text. */ }
		const addressPrefixes = (Array.isArray(parsed) ? parsed : [parsed])
			.filter((item): item is string => typeof item === 'string')
			.map(item => item.trim())
			.filter(Boolean);
		const securityGroup = (block.values.security_group ?? '').trim();
		out.push({
			blockId: block.id,
			name,
			addressPrefixes,
			...(securityGroup ? { securityGroup } : {}),
		});
	}
	return out;
}

/** Human-readable utilization label that avoids showing "0% used" when small subnets exist in a large /8 space. */
export function formatUtilizationLabel(usedAddresses: number, utilizationPercent: number): string {
	if (usedAddresses > 0 && utilizationPercent === 0) { return '<1% used'; }
	return utilizationPercent + '% used';
}

/** Default settings to seed a newly created subnet resource with its next free CIDR range. */
export function subnetSeedSettings(subnetType: string, cidr: string | undefined): Record<string, string> | undefined {
	if (!cidr) { return undefined; }
	if (subnetType === 'azurerm_subnet') { return { address_prefixes: JSON.stringify([cidr]) }; }
	if (subnetType === 'aws_subnet') { return { cidr_block: cidr }; }
	if (subnetType === 'google_compute_subnetwork') { return { ip_cidr_range: cidr }; }
	return undefined;
}

export type MultiAzSubnetPlan = {
	name: string;
	cidr: string;
	availabilityZone?: string;
};

/**
 * Plans `count` (2 or 3) non-overlapping aligned free CIDR blocks inside `network` for multi-AZ layouts.
 */
export function planMultiAzSubnets(
	architecture: Architecture,
	network: Resource,
	count: 2 | 3 = 2,
	prefix = 24,
): MultiAzSubnetPlan[] {
	const plan = networkAddressPlan(architecture, network, prefix, count);
	if (plan.freeBlocks.length < count) { return []; }
	const azLetters = ['a', 'b', 'c'];
	const region = (network.region || 'us-east-1').trim();
	return plan.freeBlocks.slice(0, count).map((block, index) => {
		if (network.provider === 'aws') {
			const letter = azLetters[index] ?? String(index + 1);
			return {
				name: 'subnet-az-' + letter,
				cidr: block.cidr,
				availabilityZone: region + letter,
			};
		}
		return {
			name: 'subnet-zone-' + (index + 1),
			cidr: block.cidr,
		};
	});
}

/** Builds a valid Azure `delegation` -> `service_delegation` nested block for a common Azure service. */
export function buildDelegationBlock(rule: SubnetDelegationRule, id: string): ResourceBlock {
	const shortName = rule.serviceName.split('/').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '-') || 'delegation';
	return {
		id,
		type: 'delegation',
		values: { name: shortName },
		blocks: [{
			id: id + '-service',
			type: 'service_delegation',
			values: {
				name: rule.serviceName,
				actions: JSON.stringify(['Microsoft.Network/virtualNetworks/subnets/action']),
			},
			blocks: [],
		}],
	};
}

/** Variable binding map to bind a newly created subnet's range field to an existing Terraform variable. */
export function subnetRangeFieldBinding(subnetType: string, variableId: string | undefined): Resource['fieldBindings'] | undefined {
	if (!variableId) { return undefined; }
	const field = subnetType === 'azurerm_subnet' ? 'address_prefixes' : subnetType === 'aws_subnet' ? 'cidr_block' : subnetType === 'google_compute_subnetwork' ? 'ip_cidr_range' : undefined;
	if (!field) { return undefined; }
	return { [bindingKey({ kind: 'setting', name: field })]: { variableId } };
}

/** Blocks most people should leave out, with a plain reason. */
export const blockHints: Record<string, string> = {
	ip_address_pool: 'Only for Azure Virtual Network Manager IP address pools (IPAM). Not required: most networks set Address space and most subnets set Address prefixes instead. Use one or the other, not both. Remove this block unless you use IPAM.',
};
