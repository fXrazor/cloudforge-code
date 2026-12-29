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

export const readyModules: ReadyModule[] = (catalogue as unknown as Omit<ReadyModule, 'name' | 'address' | 'provider'>[]).map(item => {
	const address = item.typeName.split('@')[0];
	const provider = address.endsWith('/google') ? 'gcp' : address.endsWith('/aws') ? 'aws' : 'azure';
	const name = { aws: 'AWS VPC', gcp: 'Google Cloud network', azure: 'Azure virtual machine' }[provider];
	return { ...item, address, provider, name };
});

export function moduleFor(resource: Resource) {
	if (resource.kind !== 'module') { return undefined; }
	return readyModules.find(item => item.address === resource.settings.Source && item.version === resource.settings.Version);
}

export function moduleMatches(query: string, semantic: string[], provider?: Provider) {
	const words = query.toLowerCase().split(/\s+/).filter(word => word && !['ready-made', 'module', 'modules'].includes(word));
	const visible = readyModules.filter(item => !provider || item.provider === provider);
	return [...new Set([...semantic.flatMap(id => visible.filter(item => item.typeName === id)), ...visible.filter(item => {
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

export function customSource(kind: 'Git' | 'Local', address: string, commit: string) {
	if (kind === 'Local') {
		return /^(?:\.\.?\/)+[\w.-]+(?:\/[\w.-]+)*$/.test(address) ? address : undefined;
	}
	if (!/^git::(?:https:\/\/|ssh:\/\/git@)[\w.-]+(?::\d+)?\/[\w./-]+$/.test(address) || !/^[a-f0-9]{40}$/i.test(commit)) { return undefined; }
	return address + '?ref=' + commit;
}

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
