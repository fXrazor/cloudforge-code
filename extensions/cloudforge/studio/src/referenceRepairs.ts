/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { bindingTarget } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { isExpr, isRef, type Value } from './cloudlab-core/model.ts';
import type { TerraformExtraBody } from './additionalTerraform.ts';
import type { Resource, ResourceBlock } from './model.ts';

/** Diagnostic code for a name field that reads another resource's id; the Issues panel offers to fix it. */
export const ID_IN_NAME_FIELD = 'id-in-name-field';

const idReference = /^(azurerm_[a-z0-9_]+\.[A-Za-z_][A-Za-z0-9_-]*)\.id$/;
const isNameField = (name: string) => /_name$/.test(name);

/**
 * AzureRM `*_name` fields (`resource_group_name`, `virtual_network_name`) that read a resource's `.id`. Azure
 * rejects the id as a name. Earlier Studio versions wrote this, so existing projects can still contain it.
 */
export function idInNameFields(resource: Resource): string[] {
	if (!resourceDefinition(resource).type.startsWith('azurerm_')) { return []; }
	const found = new Set<string>();
	for (const [name, value] of Object.entries(resource.terraformExtras?.attrs ?? {})) {
		if (isNameField(name) && ((isExpr(value) && idReference.test(value.$expr.trim())) || (isRef(value) && value.attr === 'id'))) { found.add(name); }
	}
	for (const [name, value] of Object.entries(resource.settings)) { if (isNameField(name) && idReference.test(value.trim())) { found.add(name); } }
	for (const [key, binding] of Object.entries(resource.resourceRefs ?? {})) {
		const target = bindingTarget(key);
		if (target?.kind === 'setting' && isNameField(target.name) && binding.refs.some(ref => ref.attribute === 'id')) { found.add(target.name); }
	}
	return [...found];
}

/** The resource with one such field reading `.name` instead. */
export function useNameReference(resource: Resource, field: string): Resource {
	const swap = (text: string) => text.trim().replace(idReference, '$1.name');
	const extra = resource.terraformExtras?.attrs[field];
	const terraformExtras = resource.terraformExtras && extra !== undefined
		? { ...resource.terraformExtras, attrs: { ...resource.terraformExtras.attrs, [field]: isExpr(extra) ? { ...extra, $expr: swap(extra.$expr) } : isRef(extra) ? { ...extra, attr: 'name' } : extra } }
		: resource.terraformExtras;
	const settings = resource.settings[field] === undefined ? resource.settings : { ...resource.settings, [field]: swap(resource.settings[field]) };
	const resourceRefs = resource.resourceRefs && Object.fromEntries(Object.entries(resource.resourceRefs).map(([key, binding]) => {
		const target = bindingTarget(key);
		return [key, target?.kind === 'setting' && target.name === field ? { ...binding, refs: binding.refs.map(ref => ref.attribute === 'id' ? { ...ref, attribute: 'name' } : ref) } : binding];
	}));
	return { ...resource, settings, ...(terraformExtras ? { terraformExtras } : {}), ...(resourceRefs ? { resourceRefs } : {}) };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replaces Terraform addresses in one pass. A name that becomes another's old name is not
 * replaced again, and `type.name` does not match `type.name_2` or `type.namex`.
 */
export function replaceResourceAddresses(text: string, renames: ReadonlyMap<string, string>): string {
	if (!renames.size || !text) { return text; }
	const addresses = [...renames.keys()].sort((a, b) => b.length - a.length);
	const pattern = new RegExp('(^|[^\\w.-])(' + addresses.map(escapeRegExp).join('|') + ')(?=[.[\\s,)\\]}]|$)', 'g');
	return text.replace(pattern, (_match, lead: string, address: string) => lead + renames.get(address));
}

/** The resource with every written address of a renamed block reading the new address; the same object when it has none. */
export function repointResourceAddresses(resource: Resource, renames: ReadonlyMap<string, string>): Resource {
	if (!renames.size) { return resource; }
	let changed = false;
	const swap = (text: string): string => {
		const next = replaceResourceAddresses(text, renames);
		changed ||= next !== text;
		return next;
	};
	const record = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, swap(value)]));
	const blocks = (items: ResourceBlock[]): ResourceBlock[] => items.map(block => ({ ...block, values: record(block.values), blocks: blocks(block.blocks) }));
	const deep = (value: Value): Value => isExpr(value) ? { ...value, $expr: swap(value.$expr) } : isRef(value) ? value : Array.isArray(value) ? value.map(deep)
		: value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, deep(item as Value)])) as Value : value;
	const extras = (body: TerraformExtraBody): TerraformExtraBody => ({ attrs: Object.fromEntries(Object.entries(body.attrs).map(([name, value]) => [name, deep(value)])), blocks: body.blocks.map(block => ({ ...block, body: extras(block.body) })) });
	const meta = resource.meta;
	const nextMeta = meta ? { ...meta, ...(meta.count !== undefined ? { count: swap(meta.count) } : {}), ...(meta.forEach !== undefined ? { forEach: swap(meta.forEach) } : {}) } : meta;
	const region = swap(resource.region);
	const settings = record(resource.settings);
	const nextBlocks = blocks(resource.blocks);
	const terraformExtras = resource.terraformExtras ? extras(resource.terraformExtras) : undefined;
	if (!changed) { return resource; }
	return { ...resource, region, settings, blocks: nextBlocks, ...(terraformExtras ? { terraformExtras } : {}), ...(nextMeta ? { meta: nextMeta } : {}) };
}

/** The resource with every written `var.<from>` reading `var.<to>`; the same object when it has none. */
export function repointVariable(resource: Resource, from: string, to: string): Resource {
	const pattern = new RegExp('\\bvar\\.' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_-])', 'g');
	let changed = false;
	const swap = (text: string): string => { const next = text.replace(pattern, 'var.' + to); changed ||= next !== text; return next; };
	const record = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, swap(value)]));
	const blocks = (items: ResourceBlock[]): ResourceBlock[] => items.map(block => ({ ...block, values: record(block.values), blocks: blocks(block.blocks) }));
	const deep = (value: Value): Value => isExpr(value) ? { ...value, $expr: swap(value.$expr) } : isRef(value) ? value : Array.isArray(value) ? value.map(deep)
		: value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, deep(item as Value)])) as Value : value;
	const extras = (body: TerraformExtraBody): TerraformExtraBody => ({ attrs: Object.fromEntries(Object.entries(body.attrs).map(([name, value]) => [name, deep(value)])), blocks: body.blocks.map(block => ({ ...block, body: extras(block.body) })) });
	const next = { ...resource, region: swap(resource.region), settings: record(resource.settings), blocks: blocks(resource.blocks), ...(resource.terraformExtras ? { terraformExtras: extras(resource.terraformExtras) } : {}) };
	return changed ? next : resource;
}

/** The declared variable an undeclared name most likely means, such as `ssh_public_key` for `ssh-key`. */
export function similarVariable(name: string, declared: readonly string[]): string | undefined {
	const words = (text: string) => new Set(text.toLowerCase().split(/[_-]+/).filter(Boolean));
	const wanted = words(name);
	const scored = declared.map(candidate => {
		const own = words(candidate); const shared = [...wanted].filter(word => own.has(word)).length;
		return { candidate, score: shared / new Set([...wanted, ...own]).size };
	}).filter(item => item.score >= 0.5).sort((a, b) => b.score - a.score);
	// Two equally close names are a guess, so neither is offered.
	return scored.length && scored[0].score !== scored[1]?.score ? scored[0].candidate : undefined;
}
