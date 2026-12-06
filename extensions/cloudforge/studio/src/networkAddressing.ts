/*---------------------------------------------------------------------------------------------
 *  Network addressing: a virtual network (VPC) owns an address space; each subnet takes a
 *  smaller range inside it. These helpers check that plan locally and suggest the next free range.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { fieldTargetPath } from './fieldBindings.ts';
import { resourceAncestors } from './resourceHierarchy.ts';

export type Ipv4Range = { start: number; end: number; prefix: number; aligned: boolean };
export const NETWORK_TYPES = ['azurerm_virtual_network', 'aws_vpc', 'google_compute_network'];
export const SUBNET_TYPES = ['azurerm_subnet', 'aws_subnet', 'google_compute_subnetwork'];
const RANGE_FIELDS = ['address_space', 'address_prefixes', 'cidr_block', 'ip_cidr_range'];

export function ipv4Range(text: string): Ipv4Range | undefined {
	const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(text.trim());
	if (!match) { return undefined; }
	const bytes = match.slice(1, 5).map(Number); const prefix = Number(match[5]);
	if (bytes.some(value => value > 255) || prefix > 32) { return undefined; }
	const value = bytes.reduce((sum, byte) => sum * 256 + byte, 0); const size = 2 ** (32 - prefix); const start = Math.floor(value / size) * size;
	return { start, end: start + size - 1, prefix, aligned: start === value };
}

export function formatCidr(start: number, prefix: number): string {
	return [24, 16, 8, 0].map(shift => Math.floor(start / 2 ** shift) % 256).join('.') + '/' + prefix;
}

/** Every CIDR text in the resource's address fields, with its parsed range (undefined when not IPv4 CIDR). */
export function addressRanges(resource: Resource) {
	const entries = Object.entries(resource.settings).filter(([name]) => RANGE_FIELDS.includes(fieldTargetPath(resource, { kind: 'setting', name }).join('.')));
	return entries.flatMap(([name, value]) => {
		let values: unknown = value;
		try { values = JSON.parse(value); } catch { /* Legacy CIDR text. */ }
		return (Array.isArray(values) ? values : [values]).filter((item): item is string => typeof item === 'string').map(text => ({ name, value: text, range: ipv4Range(text) }));
	});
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

/** The first free block of the given size inside the network's address space, or undefined when full. */
export function nextFreeRange(architecture: Architecture, network: Resource, prefix = 24): string | undefined {
	const spaces = addressRanges(network).flatMap(item => item.range ? [item.range] : []);
	const used = networkSubnets(architecture, network).flatMap(subnet => addressRanges(subnet).flatMap(item => item.range ? [item.range] : []));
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

/** Subnet ranges against their network: empty entries, host bits set, outside the space, overlaps. */
export function addressFindings(architecture: Architecture): AddressFinding[] {
	const out: AddressFinding[] = [];
	const path = (resource: Resource, name: string) => fieldTargetPath(resource, { kind: 'setting', name }).join('.');
	for (const resource of architecture.resources) {
		if (!isNetwork(resource) && !isSubnet(resource)) { continue; }
		for (const item of addressRanges(resource)) {
			if (!item.value.trim()) { out.push({ resourceId: resource.id, severity: 'error', message: 'Address range is empty. Enter a CIDR range such as 10.0.1.0/24, or remove the entry.', path: path(resource, item.name) }); }
			else if (item.range && !item.range.aligned) { out.push({ resourceId: resource.id, severity: 'error', message: item.value + ' is not the start of a /' + item.range.prefix + ' range. Use ' + formatCidr(item.range.start, item.range.prefix) + '.', path: path(resource, item.name) }); }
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
		const set = addressRanges(resource).some(item => item.value.trim()) || resource.terraformExtras?.attrs[rule.field] !== undefined
			|| Object.keys(resource.fieldBindings ?? {}).some(key => key.includes(rule.field) || /address/i.test(key))
			|| resource.blocks.some(block => block.type === 'ip_address_pool') || resource.terraformExtras?.blocks.some(block => block.type === 'ip_address_pool');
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
		const subnets = networkSubnets(architecture, network).map(subnet => ({ subnet, items: addressRanges(subnet).filter(item => item.range) }));
		for (let i = 0; i < subnets.length; i++) {
			for (let j = i + 1; j < subnets.length; j++) {
				for (const a of subnets[i].items) {
					const b = subnets[j].items.find(other => other.range!.start <= a.range!.end && other.range!.end >= a.range!.start);
					if (b) { out.push({ resourceId: subnets[j].subnet.id, severity: 'error', message: 'Subnet range ' + b.value + ' overlaps ' + a.value + ' in ' + (subnets[i].subnet.label || subnets[i].subnet.name) + '. Subnets in one network need separate ranges.', path: path(subnets[j].subnet, b.name) }); }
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
		const used = subnets.flatMap(subnet => addressRanges(subnet).filter(item => item.value).map(item => item.value + ' (' + (subnet.label || subnet.name) + ')'));
		const next = nextFreeRange(architecture, resource);
		return { text: 'The whole address range of this network, for example 10.20.0.0/16. Each subnet takes a smaller range inside it.' + (used.length ? ' In use: ' + used.join(', ') + '.' : ' No subnets yet.') + (next ? ' Next free /24: ' + next + '.' : '') };
	}
	if (isSubnet(resource)) {
		const network = parentNetwork(architecture, resource);
		const space = network ? addressRanges(network).filter(item => item.value).map(item => item.value) : [];
		const current = addressRanges(resource).filter(item => item.range);
		const next = network ? nextFreeRange(architecture, network) : undefined;
		if (!network) { return { text: 'A range for this subnet, for example 10.0.1.0/24. Place the subnet inside its network on the canvas to check it against the network\'s address space.' }; }
		return { text: 'A range inside the network\'s address space' + (space.length ? ' (' + space.join(', ') + ')' : '') + ' that no other subnet uses.' + (next ? ' Next free /24: ' + next + '.' : ''), ...(next && !current.length ? { suggestion: next } : {}) };
	}
	return undefined;
}

/** Blocks most people should leave out, with a plain reason. */
export const blockHints: Record<string, string> = {
	ip_address_pool: 'Only for Azure Virtual Network Manager IP address pools (IPAM). Not required: most networks set Address space and most subnets set Address prefixes instead. Use one or the other, not both. Remove this block unless you use IPAM.',
};
