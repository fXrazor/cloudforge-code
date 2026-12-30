/* Shared by the Workbench host and Studio. Keep module sources data-only. */
export interface ModuleReference {
	name: string;
	source: string;
	version: string;
	sourceKind: 'Registry' | 'Git' | 'Local';
	provider: 'aws' | 'azure' | 'gcp';
}

export interface ModulePin {
	typeName: string;
	inputs: Record<string, { type?: string; required?: boolean; sensitive?: boolean; description?: string }>;
}

export function customSource(kind: 'Git' | 'Local', address: string, commit: string) {
	if (kind === 'Local') {
		return /^(?:\.\.?\/)+[\w.-]+(?:\/[\w.-]+)*$/.test(address) ? address : undefined;
	}
	if (!/^git::(?:https:\/\/|ssh:\/\/git@)[\w.-]+(?::\d+)?\/[\w./-]+$/.test(address) || !/^[a-f0-9]{40}$/i.test(commit)) { return undefined; }
	return address + '?ref=' + commit;
}

export function parseReference(value: unknown, pins: ModulePin[]): ModuleReference | undefined {
	if (!value || typeof value !== 'object') { return; }
	const { name, source, version, sourceKind, provider } = value as ModuleReference;
	if (typeof name !== 'string' || !/^[A-Za-z_][\w-]{0,127}$/.test(name)
		|| typeof source !== 'string' || source.length > 1024 || !['azure', 'aws', 'gcp'].includes(provider)) { return; }
	if (sourceKind === 'Registry') {
		const expected = source.endsWith('/google') ? 'gcp' : source.endsWith('/aws') ? 'aws' : 'azure';
		if (provider !== expected || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)
			|| !pins.some(pin => pin.typeName === source + '@' + version)) { return; }
	} else if ((sourceKind === 'Git' || sourceKind === 'Local') && version === '') {
		const [address, commit = ''] = source.split('?ref=');
		if (customSource(sourceKind, address, commit) !== source) { return; }
	} else { return; }
	return { name, source, version, sourceKind, provider };
}

// Validate new imports independently of the compatibility pins used for existing projects.
export function personalImport(value: unknown): ModuleReference | undefined {
	const ref = parseReference(value, []);
	if (!ref) { return; }
	if (ref.sourceKind === 'Local') {
		const relative = ref.source.replace(/^(?:\.\.\/)+|^\.\//, '');
		if (relative.split('/').some(part => part === '.' || part === '..')) { return; }
	}
	return ref;
}

export function inputLiteral(type: string | undefined, text: string): string | undefined {
	const kind = type?.replace(/^\$\{/, '').match(/^\w+/)?.[0];
	let value: unknown = text;
	if (!text.trim()) { return; }
	if (kind !== 'string') {
		try { value = JSON.parse(text); } catch { return; }
		if (value == null || (kind === 'number' && !Number.isFinite(value))
			|| (kind === 'bool' && typeof value !== 'boolean')
			|| ((kind === 'list' || kind === 'set' || kind === 'tuple') && !Array.isArray(value))
			|| ((kind === 'object' || kind === 'map') && (typeof value !== 'object' || Array.isArray(value)))) { return; }
	}
	return JSON.stringify(value).replace(/[$%]\{/g, match => match[0] + match);
}

export function moduleBlock(ref: ModuleReference, inputs: Record<string, string>) {
	return ['module "' + ref.name + '" {', '  source = ' + JSON.stringify(ref.source),
		...(ref.version ? ['  version = ' + JSON.stringify(ref.version)] : []),
		...Object.entries(inputs).map(([key, literal]) => '  ' + key + ' = ' + literal), '}', ''].join('\n');
}
