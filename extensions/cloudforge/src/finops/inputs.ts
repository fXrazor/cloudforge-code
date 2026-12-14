/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Reads the service's `readResourceValues` reply into the few literal values the cost rules need
 * (size, tier, count, region). Only plain literals are used. `var.x` resolves to the variable's
 * literal default and `azurerm_resource_group.x.location` to that group's literal location;
 * everything else stays unknown, so the estimate says what it could not read instead of guessing.
 * Redacted (sensitive) values are never read.
 */

import type { Cloud } from './model.ts';

export type Scalar = string | number | boolean;

export interface CostInput {
	readonly address: string;
	readonly type: string;
	readonly cloud: Cloud | 'other';
	/** Literal values by dotted path: `size`, `os_disk.storage_account_type`, `default_node_pool.node_count`. */
	readonly values: ReadonlyMap<string, Scalar>;
	/** Paths whose value is an expression CloudForge could not resolve. */
	readonly expressions: ReadonlySet<string>;
	/** `count` when literal, 1 without count/for_each, undefined when it is an expression or for_each. */
	readonly count?: number;
	readonly region?: string;
	readonly regionFrom: 'resource' | 'resourceGroup' | 'variable' | 'zone' | 'assumed' | 'missing';
	/** Where Terraform deploys it, the same blocks the Deployment Studio draws. */
	readonly scope: CostScope;
	/** Usage amounts entered in the FinOps dashboard for this resource, by metric key. */
	readonly usage?: Readonly<Record<string, number>>;
}

/**
 * A deploy scope: a module (from the address), the resource group / VPC / project the resource
 * names, or the provider account when it names none. Read only from references and literals in
 * the files; a resource that names an existing group by a literal keeps that literal name.
 */
export interface CostScope {
	readonly key: string;
	readonly label: string;
	readonly kind: 'module' | 'resourceGroup' | 'network' | 'project' | 'provider';
}

export interface InputsResult {
	readonly sourceRevision: string;
	readonly inputs: readonly CostInput[];
	readonly truncated: boolean;
}

const MAX = 2048;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function cloudOf(type: string): Cloud | 'other' {
	if (type.startsWith('azurerm_') || type.startsWith('azapi_')) { return 'azure'; }
	if (type.startsWith('aws_')) { return 'aws'; }
	if (type.startsWith('google_')) { return 'google'; }
	return 'other';
}

type Raw = { kind: 'literal'; value: unknown } | { kind: 'expression'; text: string } | { kind: 'redacted' };

function rawValue(entry: unknown): Raw | undefined {
	if (!isRecord(entry)) { return undefined; }
	if (entry.kind === 'literal' && Object.hasOwn(entry, 'value')) { return { kind: 'literal', value: entry.value }; }
	if (entry.kind === 'expression' && typeof entry.text === 'string') { return { kind: 'expression', text: entry.text.slice(0, 512) }; }
	if (entry.kind === 'redacted') { return { kind: 'redacted' }; }
	return undefined;
}

function scalar(value: unknown): Scalar | undefined {
	if (typeof value === 'string') { return value.length <= 256 ? value : undefined; }
	if (typeof value === 'number') { return Number.isFinite(value) ? value : undefined; }
	if (typeof value === 'boolean') { return value; }
	return undefined;
}

interface RawResource {
	readonly address: string;
	readonly type: string;
	readonly attrs: Map<string, Raw>;
}

function collect(target: Map<string, Raw>, prefix: string, attributes: unknown, blocks: unknown, depth: number): void {
	if (isRecord(attributes)) {
		for (const [name, entry] of Object.entries(attributes).slice(0, 256)) {
			const raw = rawValue(entry);
			if (raw) { target.set(prefix + name, raw); }
		}
	}
	if (Array.isArray(blocks) && depth < 3) {
		const seen = new Set<string>();
		for (const block of blocks.slice(0, 64)) {
			// The first block of each name only: `os_disk`, `default_node_pool`, `root_block_device`.
			if (isRecord(block) && typeof block.name === 'string' && /^[a-z0-9_]{1,64}$/.test(block.name) && !seen.has(block.name)) {
				seen.add(block.name);
				collect(target, `${prefix}${block.name}.`, block.attributes, block.blocks, depth + 1);
			}
		}
	}
}

/** `us-central1-a` → `us-central1`. */
export function regionOfZone(zone: string): string | undefined {
	const match = /^([a-z]+-[a-z]+\d+)-[a-z]$/.exec(zone);
	return match?.[1];
}

export function parseCostInputs(value: unknown): InputsResult | undefined {
	if (!isRecord(value) || typeof value.sourceRevision !== 'string' || !Array.isArray(value.resources)) {
		return undefined;
	}
	const variables = new Map<string, Scalar>();
	for (const item of (Array.isArray(value.variables) ? value.variables : []).slice(0, MAX)) {
		if (isRecord(item) && typeof item.name === 'string' && item.sensitive !== true) {
			const raw = rawValue(item.default);
			const s = raw?.kind === 'literal' ? scalar(raw.value) : undefined;
			if (s !== undefined) { variables.set(item.name, s); }
		}
	}
	const raws: RawResource[] = [];
	for (const item of value.resources.slice(0, MAX)) {
		if (!isRecord(item) || typeof item.address !== 'string' || item.address.length > 512) { continue; }
		const match = /^(?:module\.[^.]+\.)*([a-z][a-z0-9_]*)\.[A-Za-z_][A-Za-z0-9_-]*(\[.*\])?$/.exec(item.address);
		if (!match || item.address.startsWith('data.')) { continue; }
		const attrs = new Map<string, Raw>();
		collect(attrs, '', item.attributes, item.blocks, 0);
		raws.push({ address: item.address, type: match[1], attrs });
	}

	function resolve(raw: Raw | undefined): Scalar | undefined {
		if (!raw || raw.kind === 'redacted') { return undefined; }
		if (raw.kind === 'literal') { return scalar(raw.value); }
		const ref = /^\s*var\.([A-Za-z_][A-Za-z0-9_-]*)\s*$/.exec(raw.text);
		return ref ? variables.get(ref[1]) : undefined;
	}

	const groupLocations = new Map<string, string>();
	for (const raw of raws) {
		if (raw.type === 'azurerm_resource_group') {
			const location = resolve(raw.attrs.get('location'));
			if (typeof location === 'string') { groupLocations.set(raw.address, normalizeAzureRegion(location)); }
		}
	}

	const rgByName = new Map<string, string>();
	for (const raw of raws) {
		if (raw.type === 'azurerm_resource_group') {
			const name = resolve(raw.attrs.get('name'));
			if (typeof name === 'string') { rgByName.set(name.toLowerCase(), raw.address); }
		}
	}
	const refTo = (raw: RawResource, path: string, type: string): string | undefined => {
		const entry = raw.attrs.get(path);
		const match = entry?.kind === 'expression' ? new RegExp(`^\\s*((?:module\\.[A-Za-z_][A-Za-z0-9_-]*\\.)*${type}\\.[A-Za-z_][A-Za-z0-9_-]*)(?:\\[[^\\]]*\\])?\\.(?:name|id)\\s*$`).exec(entry.text) : null;
		return match?.[1];
	};
	const byAddress = new Map(raws.map(raw => [raw.address, raw]));
	const shortName = (address: string) => address.replace(/\[.*\]$/, '').split('.').pop() ?? address;
	const scopeOf = (raw: RawResource): CostScope => {
		const mod = /^((?:module\.[^.]+\.)+)/.exec(raw.address)?.[1]?.slice(0, -1);
		if (mod) { return { key: mod, label: `Module · ${mod.replace(/module\./g, '').replace(/\./g, ' › ')}`, kind: 'module' }; }
		const cloud = cloudOf(raw.type);
		if (cloud === 'azure') {
			const group = raw.type === 'azurerm_resource_group' ? raw.address : refTo(raw, 'resource_group_name', 'azurerm_resource_group');
			if (group) { return { key: group, label: `Resource group · ${shortName(group)}`, kind: 'resourceGroup' }; }
			const literal = resolve(raw.attrs.get('resource_group_name'));
			if (typeof literal === 'string' && literal.trim()) {
				const known = rgByName.get(literal.toLowerCase());
				return known ? { key: known, label: `Resource group · ${shortName(known)}`, kind: 'resourceGroup' } : { key: `rg:${literal.toLowerCase()}`, label: `Resource group · ${literal}`, kind: 'resourceGroup' };
			}
			return { key: 'provider:azure', label: 'Azure · subscription', kind: 'provider' };
		}
		if (cloud === 'aws') {
			let vpc = raw.type === 'aws_vpc' ? raw.address : refTo(raw, 'vpc_id', 'aws_vpc');
			if (!vpc) {
				const subnet = refTo(raw, 'subnet_id', 'aws_subnet');
				const subnetRaw = subnet ? byAddress.get(subnet) : undefined;
				vpc = subnetRaw ? refTo(subnetRaw, 'vpc_id', 'aws_vpc') : undefined;
			}
			return vpc ? { key: vpc, label: `VPC · ${shortName(vpc)}`, kind: 'network' } : { key: 'provider:aws', label: 'AWS · account', kind: 'provider' };
		}
		if (cloud === 'google') {
			const project = resolve(raw.attrs.get('project'));
			return typeof project === 'string' && project.trim() ? { key: `project:${project}`, label: `Project · ${project}`, kind: 'project' } : { key: 'provider:google', label: 'Google Cloud · project', kind: 'provider' };
		}
		return { key: 'provider:other', label: 'Other providers', kind: 'provider' };
	};

	const inputs: CostInput[] = raws.map(raw => {
		const values = new Map<string, Scalar>();
		const expressions = new Set<string>();
		for (const [path, entry] of raw.attrs) {
			const resolved = resolve(entry);
			if (resolved !== undefined) { values.set(path, resolved); } else if (entry.kind === 'expression') { expressions.add(path); }
		}
		let count: number | undefined = 1;
		if (raw.attrs.has('for_each')) {
			count = undefined;
		} else if (raw.attrs.has('count')) {
			const c = values.get('count');
			count = typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 10_000 ? c : undefined;
		}
		const cloud = cloudOf(raw.type);
		let region: string | undefined;
		let regionFrom: CostInput['regionFrom'] = 'missing';
		const literalRegion = values.get('location') ?? values.get('region');
		if (typeof literalRegion === 'string') {
			region = cloud === 'azure' ? normalizeAzureRegion(literalRegion) : literalRegion.trim().toLowerCase();
			regionFrom = raw.attrs.get('location')?.kind === 'literal' || raw.attrs.get('region')?.kind === 'literal' ? 'resource' : 'variable';
		} else if (cloud === 'azure') {
			const loc = raw.attrs.get('location');
			const ref = loc?.kind === 'expression' ? /^\s*(azurerm_resource_group\.[A-Za-z_][A-Za-z0-9_-]*)\.location\s*$/.exec(loc.text) : null;
			const found = ref ? groupLocations.get(ref[1]) : undefined;
			if (found) { region = found; regionFrom = 'resourceGroup'; }
		} else if (cloud === 'google') {
			const zone = values.get('zone') ?? values.get('location');
			const fromZone = typeof zone === 'string' ? regionOfZone(zone.trim().toLowerCase()) : undefined;
			if (fromZone) { region = fromZone; regionFrom = 'zone'; }
		}
		return { address: raw.address, type: raw.type, cloud, values, expressions, ...(count !== undefined ? { count } : {}), ...(region ? { region } : {}), regionFrom, scope: scopeOf(raw) };
	});
	return { sourceRevision: value.sourceRevision, inputs, truncated: value.truncated === true };
}

/** `UK South` → `uksouth`; the Retail Prices API filters on the ARM name. */
export function normalizeAzureRegion(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, '');
}

/** Applies a region assumption to inputs that have none (AWS resources carry their region on the provider). */
export function withAssumedRegion(inputs: readonly CostInput[], cloud: Cloud, region: string): CostInput[] {
	return inputs.map(input => input.cloud === cloud && !input.region ? { ...input, region, regionFrom: 'assumed' } : input);
}

export function str(input: CostInput, path: string): string | undefined {
	const value = input.values.get(path);
	return typeof value === 'string' ? value : undefined;
}

export function num(input: CostInput, path: string): number | undefined {
	const value = input.values.get(path);
	if (typeof value === 'number') { return value; }
	if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) { return Number(value); }
	return undefined;
}

export function bool(input: CostInput, path: string): boolean | undefined {
	const value = input.values.get(path);
	return typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : undefined;
}
