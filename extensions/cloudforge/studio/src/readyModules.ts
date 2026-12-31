import { networkExpression, type SubnetRow } from './networkExpression.ts';
/* Generated metadata comes from the same reviewed pins as cloudforge_recall. */
import catalogue from './moduleCatalogue.json' with { type: 'json' };
import type { Provider, Resource } from './model.ts';

export interface ModuleField {
	type?: string;
	description?: string;
	required?: boolean;
	sensitive?: boolean;
	default?: unknown;
}
export interface ReadyModule {
	typeName: string;
	name: string;
	address: string;
	provider: Provider;
	publisher: string;
	version: string;
	license: string;
	source: string;
	summary: string;
	terms: string;
	inputs: Record<string, ModuleField>;
	outputs: Record<string, ModuleField>;
	resources: string[];
}

const names: Record<string, string> = {
	'terraform-aws-modules/vpc/aws': 'AWS VPC',
	'terraform-aws-modules/s3-bucket/aws': 'AWS S3 bucket',
	'terraform-aws-modules/ec2-instance/aws': 'AWS EC2 instance',
	'Azure/avm-res-compute-virtualmachine/azurerm': 'Azure virtual machine',
	'Azure/avm-res-managedidentity-userassignedidentity/azurerm': 'Azure managed identity',
	'Azure/avm-res-network-virtualnetwork/azurerm': 'Azure virtual network',
	'Azure/avm-res-resources-resourcegroup/azurerm': 'Azure resource group',
	'terraform-google-modules/network/google': 'Google Cloud network',
	'terraform-google-modules/cloud-storage/google': 'Google Cloud Storage',
	'terraform-google-modules/service-accounts/google': 'Google Cloud service accounts',
};

export const readyModules: ReadyModule[] = (catalogue as unknown as Omit<ReadyModule, 'name' | 'address' | 'provider'>[]).map(item => {
	const address = item.typeName.split('@')[0];
	const provider = address.endsWith('/google') ? 'gcp' : address.endsWith('/aws') ? 'aws' : 'azure';
	const name = names[address] ?? address;
	return { ...item, address, provider, name };
});

export function moduleFor(resource: Resource) {
	if (resource.kind !== 'module') { return undefined; }
	return readyModules.find(item => item.address === resource.settings.Source && item.version === resource.settings.Version);
}

// Verified against locals.networking.tf at the exact catalogue commit.
export function azureVmPilot(item?: ReadyModule) {
	return item?.typeName === 'Azure/avm-res-compute-virtualmachine/azurerm@0.23.0' &&
		item.source === 'https://github.com/Azure/terraform-azurerm-avm-res-compute-virtualmachine/tree/69e0d22d9a034a34e3f33fd535c31b2a76ffae1e';
}

function record(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Only literal caller maps can be safely projected. Never substitute an expression or rebuild a NIC from defaults. */
export function subnetFields(item: ReadyModule, raw: string): SubnetRow[] {
	if (!azureVmPilot(item)) { return []; }
	if (raw.startsWith('=')) { return networkExpression(raw); }
	let network: unknown;
	try { network = JSON.parse(raw); } catch { return []; }
	if (!record(network)) { return []; }
	const original = network;
	const rows = [];
	for (const [nicKey, nic] of Object.entries(original)) {
		if (!record(nic) || typeof nic.name !== 'string' || !record(nic.ip_configurations)) { return []; }
		const configs = nic.ip_configurations;
		for (const [ipKey, ip] of Object.entries(configs)) {
			if (!record(ip) || typeof ip.name !== 'string') { return []; }
			const value = ip.private_ip_subnet_resource_id;
			if (value != null && typeof value !== 'string') { return []; }
			rows.push({
				nicKey, ipKey, nic: nic.name, ip: ip.name, value: value ?? '',
				update: (subnet: string) => JSON.stringify({
					...original, [nicKey]: { ...nic, ip_configurations: {
						...configs, [ipKey]: { ...ip, private_ip_subnet_resource_id: subnet },
					} },
				}),
			});
		}
	}
	return rows;
}

export function moduleMatches(query: string, semantic: string[], provider?: Provider) {
	const words = query.toLowerCase().split(/\s+/).filter(word => word && !['ready-made', 'module', 'modules'].includes(word));
	const visible = readyModules.filter(item => !provider || item.provider === provider);
	const exact = visible.filter(item => item.address.toLowerCase() === query.trim().toLowerCase() || item.name.toLowerCase() === query.trim().toLowerCase());
	return [...new Set([...exact, ...semantic.flatMap(id => visible.filter(item => item.typeName === id)), ...visible.filter(item => {
		const text = [item.name, item.typeName, item.summary, item.publisher, item.license, ...item.resources].join(' ').toLowerCase();
		return words.every(word => text.includes(word));
	})])];
}

export function moduleOutputs(resource: Resource) {
	return Object.entries(moduleFor(resource)?.outputs ?? {}).map(([name, field]) =>
		({ name, sensitive: !!field.sensitive, description: field.description, computed: true }));
}

export function moduleKind(field: ModuleField) {
	const type = field.type?.replace(/^\$\{/, '') ?? 'any';
	return type.match(/^[a-z]+/)?.[0] ?? 'any';
}

// Settings hold JSON literals or an expression prefixed with "=". A string that
// happens to look like an expression remains a literal across a file round trip.
export const inputKey = (name: string) => 'input:' + name;
export function moduleInputs(resource: Resource) {
	const result: Record<string, { $expr: string }> = {};
	for (const [name] of Object.entries(moduleFor(resource)?.inputs ?? {})) {
		const raw = resource.settings[inputKey(name)];
		if (!raw) { continue; }
		if (raw.startsWith('=')) {
			result[name] = { $expr: raw.slice(1) };
		} else {
			let value: unknown;
			try { value = JSON.parse(raw); } catch { continue; }
			const literal = JSON.stringify(value).replace(/[$%]\{/g, match => match[0] + match);
			result[name] = { $expr: literal };
		}
	}
	return result;
}

export { customSource } from '../../src/modules/reference.ts';

export type ModuleOrder = 'match' | 'name' | 'required';

export function requiredInputs(item: ReadyModule) {
	return Object.keys(item.inputs).filter(name => item.inputs[name].required);
}

export function orderModules(matches: ReadyModule[], order: ModuleOrder, provider: Provider | '') {
	const visible = matches.filter(item => !provider || item.provider === provider);
	if (order === 'match') { return visible; }
	return visible.sort((a, b) => {
		const delta = order === 'required' ? requiredInputs(a).length - requiredInputs(b).length : 0;
		return delta || a.name.localeCompare(b.name, 'en');
	});
}
