/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Where Terraform goes in a project's root module, following HashiCorp's style guide and the Google
// Cloud and AWS structure guides:
// - main.tf holds resources until it is hard to review; then resources split by purpose
//   (network.tf, compute.tf, storage.tf...). Never one file per resource or per service.
// - versions.tf holds the `terraform` block (required_version, required_providers), providers.tf
//   every `provider` block, variables.tf every `variable`, outputs.tf every `output`.
// Pure: no React, DOM or host access.

import { validationBlocks } from './variableValidation.ts';
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { classifyResourceType, type InfrastructureLayer } from './providerKnowledge.ts';
import { projectTerraform } from './terraformProjection.ts';
import { generate } from './cloudlab-core/terraform.ts';
import { variableDeclarations, type VariableDefinition } from './variables.ts';
import type { FileVariable } from './resourceValues.ts';

const TF_FILE = /^[A-Za-z0-9._-]+\.tf$/i;

/** File names maintainers use for each purpose; the first is the one CloudForge would create. */
const groupFiles: Partial<Record<InfrastructureLayer, readonly string[]>> = {
	network: ['network.tf', 'networking.tf', 'vnet.tf', 'vpc.tf'],
	compute: ['compute.tf', 'instances.tf', 'vm.tf', 'vms.tf'],
	data: ['storage.tf', 'database.tf', 'databases.tf', 'data_storage.tf'],
	security: ['security.tf', 'iam.tf', 'identity.tf'],
	identity: ['iam.tf', 'identity.tf', 'security.tf'],
	monitoring: ['monitoring.tf', 'logging.tf', 'observability.tf'],
	application: ['app.tf', 'apps.tf', 'application.tf', 'web.tf'],
};

export function resourcePurpose(resource: Pick<Resource, 'kind' | 'provider' | 'catalogue'>): InfrastructureLayer {
	return classifyResourceType(resourceDefinition(resource as Resource).type, resource.catalogue?.category);
}

/**
 * The file a new canvas resource is saved to. It follows the architecture's own layout: a file the
 * architecture already uses for the resource's purpose (network.tf for a subnet), else main.tf, else
 * the one file everything already lives in. Existing resources never move.
 */
export function newResourceFile(architecture: Architecture, resource: Pick<Resource, 'kind' | 'provider' | 'catalogue'>): string {
	const files = [...new Set(architecture.resources.map(item => item.sourceFile).filter((file): file is string => !!file && !file.startsWith('.') && TF_FILE.test(file)))];
	const lower = new Map(files.map(file => [file.toLowerCase(), file]));
	for (const candidate of groupFiles[resourcePurpose(resource)] ?? []) {
		const existing = lower.get(candidate);
		if (existing) { return existing; }
	}
	if (lower.has('main.tf') || files.length !== 1) { return lower.get('main.tf') ?? 'main.tf'; }
	return files[0];
}

/** What the root module already declares outside resources (Rust `readResourceValues.scaffold`). */
export interface ScaffoldInventory {
	readonly files: readonly string[];
	readonly blocks: readonly string[];
	readonly requiredProviders: readonly string[];
	readonly hasBackend: boolean;
	readonly unparsed: readonly string[];
	/** Each `provider` block as `NAME` or `NAME.ALIAS`; absent from older services. */
	readonly providerConfigs?: readonly string[];
}

const MAX_ENTRIES = 512;

export function parseScaffoldInventory(value: unknown): ScaffoldInventory | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) { return undefined; }
	const record = value as Record<string, unknown>;
	const names = (key: string) => Array.isArray(record[key]) ? (record[key] as unknown[]).filter((item): item is string => typeof item === 'string' && item.length <= 256).slice(0, MAX_ENTRIES) : undefined;
	const files = names('files'), blocks = names('blocks'), requiredProviders = names('requiredProviders'), unparsed = names('unparsed');
	if (!files || !blocks || !requiredProviders || !unparsed || typeof record.hasBackend !== 'boolean') { return undefined; }
	const providerConfigs = names('providerConfigs')?.filter(name => /^[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)?$/.test(name));
	return { files, blocks, requiredProviders, hasBackend: record.hasBackend, unparsed, ...(providerConfigs ? { providerConfigs } : {}) };
}

/** One project file Save would create, or add blocks to when the file already exists. */
export interface ProjectFileAddition {
	readonly fileName: string;
	readonly contents: string;
	/** Block keys added, such as `provider.azurerm` or `variable.environment`. */
	readonly blocks: readonly string[];
	readonly exists: boolean;
	readonly purpose: string;
}

type TopBlock = { key: string; text: string };

/** Braces outside string literals on one line of generated HCL (net opening minus closing). */
function braceDelta(line: string): number {
	let delta = 0, quoted = false;
	for (let index = 0; index < line.length; index++) {
		const char = line[index];
		if (quoted) {
			if (char === '\\') { index++; } else if (char === '"') { quoted = false; }
		} else if (char === '"') { quoted = true; }
		else if (char === '#') { break; }
		else if (char === '{') { delta++; }
		else if (char === '}') { delta--; }
	}
	return delta;
}

/** The leading comment of generated HCL and its top-level blocks, keyed like Rust `block_key`. */
function topBlocks(text: string): { header: string; blocks: TopBlock[] } {
	const lines = text.split('\n');
	let start = 0;
	while (start < lines.length && lines[start].trim().startsWith('#')) { start++; }
	const blocks: TopBlock[] = [];
	let current: string[] | undefined;
	let key = '';
	let depth = 0;
	for (const line of lines.slice(start)) {
		if (!current) {
			const open = /^(terraform|locals)\s*\{|^(provider|variable|output)\s+"([^"]+)"\s*\{/.exec(line);
			if (!open) { continue; }
			key = open[1] ?? open[2] + '.' + open[3];
			current = [];
			depth = 0;
		}
		current.push(line);
		depth += braceDelta(line);
		if (depth <= 0) {
			blocks.push({ key, text: current.join('\n') });
			current = undefined;
		}
	}
	return { header: lines.slice(0, start).join('\n'), blocks };
}

const hclValue = (value: unknown): string => JSON.stringify(value, null, 2).replace(/\n/g, '\n  ');
const quote = (text: string) => JSON.stringify(text);

/** A `variable` block for a variable made on the canvas, so `var.NAME` in a resource resolves. */
export function variableBlock(variable: VariableDefinition): string {
	const lines = [`variable ${quote(variable.name)} {`];
	if (variable.description) { lines.push(`  description = ${quote(variable.description)}`); }
	lines.push(`  type        = ${variable.typeConstraint ?? (variable.type === 'object' ? 'any' : variable.type)}`);
	if (!variable.sensitive && !variable.ephemeral && variable.defaultValue !== undefined) { lines.push(`  default     = ${hclValue(variable.defaultValue)}`); }
	if (variable.sensitive) { lines.push('  sensitive   = true'); }
	if (variable.nullable === false) { lines.push('  nullable    = false'); }
	if (variable.ephemeral) { lines.push('  ephemeral   = true'); }
	lines.push(...validationBlocks(variable.validations, variable.name, variable.type));
	lines.push('}');
	return lines.join('\n');
}

/** Focused source edits for literal root declarations, using their original owning file. */
export function variableTerraformEdits(before: Architecture, after: Architecture, source: readonly FileVariable[]) {
	const fileByName = new Map(source.map(variable => [variable.name, variable]));
	const old = new Map((before.variables ?? []).map(variable => [variable.id, variable]));
	const next = new Map((after.variables ?? []).map(variable => [variable.id, variable]));
	const files = new Map<string, { base: string[]; contents: string[]; removeAddresses: string[] }>();
	for (const id of new Set([...old.keys(), ...next.keys()])) {
		const previous = old.get(id);
		const current = next.get(id);
		const owner = fileByName.get(previous?.name ?? current!.name);
		// Protected declarations are never rewritten, but deleting one removes the whole block.
		if (current && (owner?.sensitive || owner?.ephemeral || (owner?.default && owner.default.kind !== 'literal') || previous?.sensitive || (current.sensitive && current.defaultValue !== undefined))) { continue; }
		const fileName = owner?.file ?? 'variables.tf';
		if (!TF_FILE.test(fileName) || fileName.startsWith('.') || (current && owner && (!previous || current.name !== previous.name))) { continue; }
		const base = previous ? variableDeclarations([previous]) : '';
		const contents = current ? variableDeclarations([current]) : '';
		if (base === contents || (!current && !owner)) { continue; }
		const edit = files.get(fileName) ?? { base: [], contents: [], removeAddresses: [] };
		if (base) { edit.base.push(base); }
		if (contents) { edit.contents.push(contents); }
		if (!current && previous) { edit.removeAddresses.push(`variable.${previous.name}`); }
		files.set(fileName, edit);
	}
	return files;
}

/** Variables a generated provider block reads, by provider. */
const providerVariables: Record<string, readonly string[]> = {
	azurerm: ['azure_subscription_id'],
	aws: ['aws_region'],
	google: ['google_project', 'google_region'],
};

/**
 * The project files Save should add so the architecture runs on its own: versions.tf, providers.tf,
 * the `variable` blocks the providers and canvas need, and outputs.tf when the files declare none.
 * Only blocks whose key no `.tf` file declares are offered, and nothing is offered while any file
 * fails to parse (its blocks are unknown). A `terraform` block anywhere means versions.tf is skipped,
 * so required_providers is never declared twice.
 */
export function missingProjectFiles(architecture: Architecture, inventory: ScaffoldInventory | undefined): ProjectFileAddition[] {
	if (!inventory || inventory.unparsed.length) { return []; }
	const declared = new Set(inventory.blocks);
	const existing = new Set(inventory.files.map(file => file.toLowerCase()));
	const generated = generate(projectTerraform(architecture).project).files;
	const out: ProjectFileAddition[] = [];
	const add = (fileName: string, purpose: string, blocks: TopBlock[], header?: string) => {
		if (!blocks.length) { return; }
		const exists = existing.has(fileName.toLowerCase());
		const body = blocks.map(block => block.text).join('\n\n');
		out.push({ fileName, purpose, exists, blocks: blocks.map(block => block.key), contents: (!exists && header ? header + '\n\n' : '') + body + '\n' });
	};
	const resourceCount = architecture.resources.filter(resource => resource.kind !== 'module').length;
	if (!resourceCount && !(architecture.variables ?? []).length) { return []; }

	// versions.tf: required_version and required_providers.
	const versions = topBlocks(generated['versions.tf'] ?? '');
	if (!declared.has('terraform')) {
		add('versions.tf', 'Terraform and provider versions', versions.blocks.filter(block => block.key === 'terraform'), versions.header);
	}
	// providers.tf: the default configuration of each provider the resources use.
	const providers = topBlocks(generated['providers.tf'] ?? '');
	const providerBlocks = providers.blocks.filter(block => !declared.has(block.key));
	add('providers.tf', 'Provider settings', providerBlocks, providers.header);
	// variables.tf: what the added providers read, then the canvas variables the files lack.
	const needed = new Set(providerBlocks.flatMap(block => providerVariables[block.key.replace(/^provider\./, '')] ?? []));
	const generatedVariables = topBlocks(generated['variables.tf'] ?? '');
	const variables: TopBlock[] = generatedVariables.blocks.filter(block => needed.has(block.key.replace(/^variable\./, '')) && !declared.has(block.key));
	for (const variable of architecture.variables ?? []) {
		const key = 'variable.' + variable.name;
		if (!declared.has(key) && !variables.some(block => block.key === key)) { variables.push({ key, text: variableBlock(variable) }); }
	}
	variables.sort((a, b) => a.key.localeCompare(b.key));
	add('variables.tf', 'Input variables', variables, '# Inputs of this architecture. Set values in terraform.tfvars or with -var; never commit secrets.');
	// outputs.tf: only when neither the files nor the canvas declare outputs; the ids of the main resources.
	if (resourceCount && !architecture.outputs?.length && ![...declared].some(key => key.startsWith('output.'))) {
		const outputs = topBlocks(generated['outputs.tf'] ?? '');
		add('outputs.tf', 'Outputs', outputs.blocks.filter(block => block.key.startsWith('output.')).sort((a, b) => a.key.localeCompare(b.key)), outputs.header);
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// Organise files: when one file holds many blocks, propose splitting it by purpose.

/** Blocks in one file before Studio suggests splitting it. HashiCorp, Google Cloud and AWS style
 * guides keep resources in main.tf until mixed domains pass ~350–500 lines (~40 blocks). */
export const SPLIT_ADVICE_THRESHOLD = 40;

/** Additional blocks a dismissed file must gain before Studio suggests splitting it again. */
export const SPLIT_READVICE_GROWTH = 20;

/** One top-level block on disk that Organise files can move. */
export interface OrganiseBlock {
	readonly id: string;
	readonly address: string;
	readonly label: string;
	readonly resourceType: string;
	readonly kind: 'resource' | 'data' | 'module';
	readonly file: string;
	readonly purpose: InfrastructureLayer;
}

interface SnapshotNode { readonly id: string; readonly kind: string; readonly resourceType: string | null; readonly name: string; readonly label: string; readonly hasSource: boolean; readonly sourceFile?: string }

/** Blocks the files declare, from the host snapshot (so addresses are exactly the files'). */
export function organiseBlocks(architecture: Architecture, nodes: readonly SnapshotNode[]): OrganiseBlock[] {
	const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const out: OrganiseBlock[] = [];
	for (const node of nodes) {
		if (!node.hasSource || !node.sourceFile || !TF_FILE.test(node.sourceFile)) { continue; }
		const kind = node.kind === 'data' ? 'data' : node.kind === 'module' ? 'module' : node.kind === 'resource' ? 'resource' : undefined;
		if (!kind || (kind !== 'module' && !node.resourceType)) { continue; }
		const address = kind === 'module' ? 'module.' + node.name : (kind === 'data' ? 'data.' : '') + node.resourceType + '.' + node.name;
		const resource = byId.get(node.id);
		const purpose = kind === 'module' ? 'unknown' : classifyResourceType(node.resourceType!, resource?.catalogue?.category);
		out.push({ id: node.id, address, label: resource?.name ?? node.label, resourceType: node.resourceType ?? 'module', kind, file: node.sourceFile, purpose });
	}
	return out;
}

/** Where a purpose's blocks go: the architecture's own file for it, else the usual name. */
function purposeFile(purpose: InfrastructureLayer, files: readonly string[]): string | undefined {
	const candidates = purpose === 'identity' ? groupFiles.security : groupFiles[purpose];
	if (!candidates) { return undefined; }
	const lower = new Map(files.map(file => [file.toLowerCase(), file]));
	return candidates.map(name => lower.get(name)).find(Boolean) ?? candidates[0];
}

/**
 * A split of `fileName` by purpose, following the style guides: resource groups and other scope,
 * module calls and anything unclassified stay; a data source follows the resources of its purpose;
 * a purpose with a single block stays unless its file already exists (no file per resource).
 * Returns block address → target file for every block in the file.
 */
export function proposeSplit(blocks: readonly OrganiseBlock[], fileName: string): Map<string, string> {
	const files = [...new Set(blocks.map(block => block.file))];
	const existing = new Set(files.map(file => file.toLowerCase()));
	const inFile = blocks.filter(block => block.file === fileName);
	const key = (purpose: InfrastructureLayer) => purpose === 'identity' ? 'security' : purpose;
	const counts = new Map<string, number>();
	for (const block of inFile) { counts.set(key(block.purpose), (counts.get(key(block.purpose)) ?? 0) + 1); }
	const plan = new Map<string, string>();
	for (const block of inFile) {
		const target = block.kind === 'module' || block.purpose === 'scope' || block.purpose === 'unknown' ? undefined : purposeFile(block.purpose, files);
		const worthIt = target && ((counts.get(key(block.purpose)) ?? 0) >= 2 || existing.has(target.toLowerCase()));
		plan.set(block.address, worthIt && target ? target : fileName);
	}
	return plan;
}

/**
 * The file to suggest organising: the largest one over the threshold whose split moves at least two
 * blocks into multiple purpose files (or into a purpose file the architecture already uses), so a
 * single-purpose root module such as a dedicated networking stack is not told to empty main.tf.
 */
export function splitAdvice(blocks: readonly OrganiseBlock[]): { readonly fileName: string; readonly count: number; readonly moves: number } | undefined {
	const counts = new Map<string, number>();
	for (const block of blocks) { counts.set(block.file, (counts.get(block.file) ?? 0) + 1); }
	const [fileName, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
	if (!fileName || !count || count <= SPLIT_ADVICE_THRESHOLD) { return undefined; }
	const movedTargets = [...proposeSplit(blocks, fileName)].filter(([, target]) => target !== fileName).map(([, target]) => target);
	if (movedTargets.length < 2) { return undefined; }
	const distinctTargets = new Set(movedTargets.map(target => target.toLowerCase()));
	const existingFiles = new Set([...counts.keys()].map(file => file.toLowerCase()));
	const scopeInFile = blocks.filter(block => block.file === fileName && block.purpose === 'scope').length;
	const stayingCore = count - movedTargets.length - scopeInFile;
	const mixesDomainsOrJoinsExisting = distinctTargets.size >= 2 || stayingCore >= 2 || [...distinctTargets].some(target => existingFiles.has(target));
	return mixesDomainsOrJoinsExisting ? { fileName, count, moves: movedTargets.length } : undefined;
}

/** Whether to show the Organise files card given the per-file block count at which it was dismissed. */
export function shouldShowSplitAdvice(
	advice: { readonly fileName: string; readonly count: number } | undefined,
	dismissed: Readonly<Record<string, number>> | undefined
): boolean {
	if (!advice) { return false; }
	const seen = dismissed?.[advice.fileName];
	return seen === undefined || advice.count >= seen + SPLIT_READVICE_GROWTH;
}

/** Files a block can be moved to: the architecture's files, then the usual purpose files. */
export function organiseTargets(blocks: readonly OrganiseBlock[]): string[] {
	const files = [...new Set(blocks.map(block => block.file))];
	const lower = new Set(files.map(file => file.toLowerCase()));
	const usual = ['main.tf', 'network.tf', 'compute.tf', 'storage.tf', 'security.tf', 'monitoring.tf', 'app.tf', 'data.tf'].filter(name => !lower.has(name));
	return [...files.sort((a, b) => a === 'main.tf' ? -1 : b === 'main.tf' ? 1 : a.localeCompare(b)), ...usual];
}

export const purposeLabel: Record<InfrastructureLayer, string> = {
	scope: 'Scope', identity: 'Identity', network: 'Networking', security: 'Security', compute: 'Compute',
	application: 'Application', data: 'Data & storage', monitoring: 'Monitoring', unknown: 'Other',
};
