import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Root module outputs: the values Terraform prints after apply and that other configurations
// read (terraform_remote_state, a calling module). Brainboard picks them per resource as
// "outputs"; here every resource lists the outputs that read it, offers its exported attributes,
// and the outputs are written as `output` blocks in the file that already holds them (else
// outputs.tf). Pure: no React or host access.

import { moduleOutputs } from './readyModules.ts';
import type { Architecture, OutputDefinition, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { getDataDef, getDef } from './cloudlab-core/catalog/index.ts';
import { liveSchemaOutputs, type LiveSchemaMap } from './liveSchema.ts';
import { isSensitiveProperty } from './variables.ts';
import { parseHcl } from './cloudlab-core/hcl.ts';
import { replaceResourceAddresses, repointResourceAddresses } from './referenceRepairs.ts';

export const OUTPUT_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/;
const DEFAULT_FILE = 'outputs.tf';
const TF_FILE = /^[A-Za-z0-9._-]+\.tf$/i;

/** One output block as Rust `readResourceValues` reports it. */
export interface FileOutput {
	readonly name: string;
	readonly file: string;
	readonly value?: string;
	readonly description?: string;
	readonly sensitive: boolean;
}

export function parseFileOutputs(value: unknown): FileOutput[] {
	if (!Array.isArray(value)) { return []; }
	return value.slice(0, 1024).filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
		.filter(item => typeof item.name === 'string' && OUTPUT_NAME.test(item.name) && typeof item.file === 'string')
		.map(item => ({
			name: item.name as string,
			file: item.file as string,
			sensitive: item.sensitive === true,
			...(typeof item.value === 'string' ? { value: item.value } : {}),
			...(typeof item.description === 'string' ? { description: item.description } : {}),
		}));
}

const outputId = (name: string) => 'output.' + name;

/**
 * The canvas's outputs after a read of the files: outputs the files declare take the files'
 * value, description, sensitivity and file; one the previous read had but this one does not was
 * deleted in code. Outputs only the canvas has are kept. An output whose value Rust left out (a
 * sensitive literal) is not managed here, so the file keeps it as written.
 */
export function reconcileFileOutputs(existing: readonly OutputDefinition[] | undefined, outputs: readonly FileOutput[], previous: readonly FileOutput[] | undefined): OutputDefinition[] | undefined {
	const managed = outputs.filter(item => item.value !== undefined);
	const byName = new Map(managed.map(item => [item.name, item]));
	const removed = new Set((previous ?? []).map(item => item.name).filter(name => !outputs.some(item => item.name === name)));
	const next: OutputDefinition[] = [];
	const seen = new Set<string>();
	for (const output of existing ?? []) {
		const file = byName.get(output.name);
		if (!file) {
			if (!removed.has(output.name) && !outputs.some(item => item.name === output.name)) { next.push(output); }
			continue;
		}
		seen.add(output.name);
		next.push({ id: output.id, name: file.name, value: file.value!, file: file.file, ...(file.description ? { description: file.description } : {}), ...(file.sensitive ? { sensitive: true } : {}) });
	}
	for (const file of managed) {
		if (!seen.has(file.name) && !next.some(item => item.name === file.name)) {
			next.push({ id: outputId(file.name), name: file.name, value: file.value!, file: file.file, ...(file.description ? { description: file.description } : {}), ...(file.sensitive ? { sensitive: true } : {}) });
		}
	}
	if (!existing?.length && !next.length) { return undefined; }
	return JSON.stringify(next) === JSON.stringify(existing ?? []) ? undefined : next;
}

/** The file a new output goes to: the file most outputs already live in, else outputs.tf. */
export function newOutputFile(architecture: Pick<Architecture, 'outputs'>): string {
	const counts = new Map<string, number>();
	for (const output of architecture.outputs ?? []) {
		if (output.file && TF_FILE.test(output.file) && !output.file.startsWith('.')) { counts.set(output.file, (counts.get(output.file) ?? 0) + 1); }
	}
	return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? DEFAULT_FILE;
}

export function outputSourceFile(architecture: Pick<Architecture, 'outputs'>, output: OutputDefinition): string {
	return output.file && TF_FILE.test(output.file) && !output.file.startsWith('.') ? output.file : newOutputFile(architecture);
}

/** Every file the canvas's outputs are written to. */
export function outputFiles(architecture: Pick<Architecture, 'outputs'>): string[] {
	return [...new Set((architecture.outputs ?? []).map(output => outputSourceFile(architecture, output)))].sort();
}

const quote = (text: string) => JSON.stringify(text).replace(/\$\{/g, '$${').replace(/%\{/g, '%%{');

/** `output "name" { ... }` as Terraform fmt writes it. */
export function outputBlock(output: OutputDefinition): string {
	const rows: [string, string][] = [];
	if (output.description?.trim()) { rows.push(['description', quote(output.description.trim())]); }
	rows.push(['value', output.value.trim() || 'null']);
	if (output.sensitive) { rows.push(['sensitive', 'true']); }
	const width = Math.max(...rows.filter(([, value]) => !value.includes('\n')).map(([key]) => key.length));
	return ['output ' + JSON.stringify(output.name) + ' {', ...rows.map(([key, value]) => '  ' + (value.includes('\n') ? key : key.padEnd(width)) + ' = ' + value), '}'].join('\n');
}

/** The output blocks one file holds, in canvas order. */
export function outputsText(architecture: Pick<Architecture, 'outputs'>, fileName: string): string {
	return (architecture.outputs ?? []).filter(output => outputSourceFile(architecture, output) === fileName).map(outputBlock).join('\n\n');
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `address` as a whole reference in `expression`: `azurerm_subnet.a.id`, `azurerm_subnet.a[0].id`, not `azurerm_subnet.ab`. */
const addressPattern = (address: string, flags = '') => new RegExp('(^|[^\\w.-])' + escapeRegExp(address) + '(?=[.[\\s,)\\]}]|$)', flags);

export function referencesResource(output: Pick<OutputDefinition, 'value'>, resource: Resource): boolean {
	return addressPattern(resourceIdentity(resource)).test(output.value);
}

/** `type.name.attribute` exactly, for one canvas resource: the attribute part, else undefined. */
export function directAttribute(output: Pick<OutputDefinition, 'value'>, resource: Resource): string | undefined {
	const address = resourceIdentity(resource);
	const value = output.value.trim();
	if (!value.startsWith(address)) { return undefined; }
	const rest = value.slice(address.length);
	const match = /^(?:\[(?:\d+|"[^"]*"|\*)\])?\.([A-Za-z_][\w-]*(?:\[\d+\]|\.[A-Za-z_][\w-]*)*)$/.exec(rest);
	return match ? match[1] : undefined;
}

export function outputsFor(architecture: Architecture, resource: Resource): OutputDefinition[] {
	return (architecture.outputs ?? []).filter(output => referencesResource(output, resource));
}

/** Provider schemas mark these sensitive; the names give them away when no schema is loaded. */
const looksSensitive = (name: string, declared = false) => isSensitiveProperty(name, declared) || /(?:connection_string|kube_config|kube_admin_config|primary_key|secondary_key|_keys?$|_password$)/.test(name);

export interface ExportedAttribute {
	readonly name: string;
	readonly description?: string;
	/** Known only after apply (computed), as opposed to an argument the configuration sets. */
	readonly computed: boolean;
	readonly sensitive: boolean;
}

/** What a resource exports: `id`, the provider's computed attributes, then its arguments. */
export function exportedAttributes(resource: Resource, liveSchemas?: LiveSchemaMap): ExportedAttribute[] {
	if (resource.kind === 'module') { return moduleOutputs(resource); }
	const type = resourceDefinition(resource).type;
	const live = liveSchemas?.[schemaKey(type, resource.blockKind)];
	const def = resource.blockKind === 'data' ? getDataDef(type) ?? getDef(type) : getDef(type);
	// Arguments the configuration sets; anything else a resource exports is known after apply.
	const argumentNames = new Set<string>([
		...(live?.attributes ?? []).filter(attribute => attribute.access !== 'computedOnly').map(attribute => attribute.name),
		...(def?.attributes ?? []).map(attribute => attribute.name),
		...(live?.blocks ?? []).map(block => block.name),
		...(resource.catalogue?.fields ?? []).map(field => field.name),
		...Object.keys(resource.settings), 'name',
	]);
	const out = new Map<string, ExportedAttribute>();
	const add = (name: string, description?: string, sensitive = false) => {
		if (!/^[A-Za-z_][\w-]*$/.test(name) || out.has(name)) { return; }
		out.set(name, { name, computed: name === 'id' || !argumentNames.has(name), sensitive: looksSensitive(name, sensitive), ...(description ? { description } : {}) });
	};
	add('id', 'The provider id of this resource.');
	for (const output of live?.outputs ?? []) { add(output.name, output.description); }
	for (const attribute of live?.attributes ?? []) { if (attribute.access === 'computedOnly') { add(attribute.name, attribute.description, attribute.sensitive); } }
	for (const name of liveSchemaOutputs(live)) { add(name); }
	for (const name of def?.exported ?? []) { add(name); }
	for (const attribute of live?.attributes ?? []) { add(attribute.name, attribute.description, attribute.sensitive); }
	for (const attribute of def?.attributes ?? []) { if (attribute.type !== 'block') { add(attribute.name, attribute.description, attribute.sensitive); } }
	for (const field of resource.catalogue?.fields ?? []) { add(field.name, undefined, !!field.sensitive); }
	for (const name of argumentNames) { add(name); }
	const score = (item: ExportedAttribute) => (item.name === 'id' ? 100 : item.name === 'arn' ? 95 : item.name === 'name' ? 90 : 0)
		+ (/(?:fqdn|endpoint|_url|_uri|hostname|ip_address(?:es)?|_ips?|principal_id|guid|_arn|dns_name|zone_id)$/.test(item.name) ? 40 : 0)
		+ (item.computed ? 20 : 0) - (item.sensitive ? 30 : 0);
	return [...out.values()].map((item, index) => ({ item, index })).sort((a, b) => score(b.item) - score(a.item) || a.index - b.index).map(entry => entry.item);
}

/** `vnet_hub_id`: the resource's Terraform name and the attribute, unique among the outputs. */
export function outputNameFor(architecture: Pick<Architecture, 'outputs'>, resource: Resource, attribute: string): string {
	const base = (resourceIdentity(resource).split('.').pop()! + '_' + attribute.replace(/\[(\d+)\]/g, '_$1').replace(/[^\w-]+/g, '_')).replace(/_+/g, '_').replace(/_$/, '');
	const taken = new Set((architecture.outputs ?? []).map(output => output.name));
	let name = /^[A-Za-z_]/.test(base) ? base : '_' + base;
	for (let index = 2; taken.has(name); index++) { name = base + '_' + index; }
	return name;
}

/** The expression an output writes for one attribute; all instances when the resource repeats. */
export function attributeExpression(resource: Resource, attribute: string): string {
	const address = resourceIdentity(resource);
	if (resource.meta?.count !== undefined) { return address + '[*].' + attribute; }
	if (resource.meta?.forEach !== undefined) { return '{ for key, item in ' + address + ' : key => item.' + attribute + ' }'; }
	return address + '.' + attribute;
}

/** Brackets that never close, a dangling operator or a stray `=`: what the lenient parser lets through. */
function expressionShapeIssue(text: string): string | undefined {
	const closing: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
	const stack: string[] = [];
	let quoted = false;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (quoted) { if (char === '\\') { index++; } else if (char === '"') { quoted = false; } continue; }
		if (char === '"') { quoted = true; continue; }
		if (closing[char]) { stack.push(closing[char]); continue; }
		if (char === ')' || char === ']' || char === '}') { if (stack.pop() !== char) { return 'Brackets do not match.'; } continue; }
		if (char === '=' && !stack.length && !/[=!<>]/.test(text[index - 1] ?? '') && !/[=>]/.test(text[index + 1] ?? '')) { return 'An output value is one expression; remove the "=".'; }
	}
	if (quoted || stack.length) { return 'Close every bracket and quote.'; }
	return /(?:[-+*/%&|<>=!?:,.]|\bin)$/.test(text.trim()) ? 'The expression ends with an operator.' : undefined;
}

export function outputExpressionIssue(text: string): string | undefined {
	if (!text.trim()) { return 'Enter the value to output.'; }
	const shape = expressionShapeIssue(text);
	if (shape) { return shape; }
	try {
		const parsed = parseHcl('value = ' + text);
		return !parsed.blocks.length && Object.keys(parsed.attrs).length === 1 ? undefined : 'Enter one Terraform expression.';
	} catch { return 'Enter one Terraform expression.'; }
}

/**
 * A Terraform name edit follows into outputs and into every field, count, and for_each that
 * writes the old address. An output that read only a deleted resource's attribute goes with it.
 * Anything else stays as written and the checks flag it. Two renames in one edit do not chain.
 */
export function followResourceChanges(before: Architecture, after: Architecture): Architecture {
	if (before.resources === after.resources) { return after; }
	const afterById = new Map(after.resources.map(resource => [resource.id, resource]));
	const renames = new Map<string, string>();
	let outputs = after.outputs;
	for (const resource of before.resources) {
		const next = afterById.get(resource.id);
		if (!next) {
			if (outputs?.some(output => directAttribute(output, resource) !== undefined)) {
				outputs = outputs.filter(output => directAttribute(output, resource) === undefined);
			}
			continue;
		}
		const from = resourceIdentity(resource);
		const to = resourceIdentity(next);
		if (from !== to) { renames.set(from, to); }
	}
	if (outputs?.length && renames.size) {
		const rewritten = outputs.map(output => {
			const value = replaceResourceAddresses(output.value, renames);
			return value === output.value ? output : { ...output, value };
		});
		if (rewritten.some((output, index) => output !== outputs![index])) { outputs = rewritten; }
	}
	let resources = after.resources;
	if (renames.size) {
		const rewritten = after.resources.map(resource => repointResourceAddresses(resource, renames));
		if (rewritten.some((resource, index) => resource !== after.resources[index])) { resources = rewritten; }
	}
	return outputs === after.outputs && resources === after.resources ? after : { ...after, ...(outputs !== after.outputs ? { outputs } : {}), resources };
}

export interface OutputFinding {
	readonly outputId: string;
	readonly resourceId?: string;
	readonly severity: 'error' | 'warning';
	readonly message: string;
}

const knownReference = /(?:^|[^\w.-])((?:data\.)?(?:azurerm|azuread|aws|google|google-beta|kubernetes|helm|random|tls|null|local|time|azapi|github)_[a-z0-9_]+)\.([A-Za-z_][\w-]*)(?=[.[])/g;

/** What Terraform would reject, or what will surprise someone reading the plan. */
export function outputFindings(architecture: Architecture, liveSchemas?: LiveSchemaMap): OutputFinding[] {
	const out: OutputFinding[] = [];
	const outputs = architecture.outputs ?? [];
	const names = new Map<string, number>();
	for (const output of outputs) { names.set(output.name, (names.get(output.name) ?? 0) + 1); }
	const byAddress = new Map(architecture.resources.map(resource => [resourceIdentity(resource), resource]));
	for (const output of outputs) {
		const owner = architecture.resources.find(resource => referencesResource(output, resource));
		const push = (severity: OutputFinding['severity'], message: string) => out.push({ outputId: output.id, ...(owner ? { resourceId: owner.id } : {}), severity, message: 'Output ' + output.name + ': ' + message });
		if (!OUTPUT_NAME.test(output.name)) { push('error', 'use letters, digits, _ and -, starting with a letter or _.'); }
		if ((names.get(output.name) ?? 0) > 1) { push('error', 'another output has the same name; Terraform rejects duplicate outputs.'); }
		const issue = outputExpressionIssue(output.value);
		if (issue) { push('error', issue); continue; }
		for (const match of output.value.matchAll(knownReference)) {
			const address = match[1] + '.' + match[2];
			if (address.startsWith('data.')) { continue; }
			if (!byAddress.has(address)) { push('warning', address + ' is not on the canvas, so plan fails unless another file declares it.'); }
		}
		for (const resource of architecture.resources) {
			const attribute = directAttribute(output, resource);
			const address = resourceIdentity(resource);
			if ((resource.meta?.count !== undefined || resource.meta?.forEach !== undefined) && new RegExp('(?:^|[^\\w.-])' + escapeRegExp(address) + '\\.').test(output.value)) {
				push('error', address + ' has ' + (resource.meta.count !== undefined ? 'count' : 'for_each') + ', so name one instance (' + address + (resource.meta.count !== undefined ? '[0]' : '["key"]') + ') or all of them (' + (resource.meta.count !== undefined ? address + '[*]' : 'a for expression') + ').');
			}
			if (attribute && !output.sensitive) {
				const root = attribute.split(/[.[]/)[0];
				const exported = exportedAttributes(resource, liveSchemas).find(item => item.name === root);
				if (exported?.sensitive ?? looksSensitive(root)) { push('error', attribute + ' is sensitive, so Terraform requires sensitive = true on the output.'); }
			}
		}
	}
	return out;
}
