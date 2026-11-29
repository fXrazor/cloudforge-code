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

import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { classifyResourceType, type InfrastructureLayer } from './providerKnowledge.ts';
import { projectTerraform } from './terraformProjection.ts';
import { generate } from './cloudlab-core/terraform.ts';
import type { VariableDefinition } from './variables.ts';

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
}

const MAX_ENTRIES = 512;

export function parseScaffoldInventory(value: unknown): ScaffoldInventory | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) { return undefined; }
	const record = value as Record<string, unknown>;
	const names = (key: string) => Array.isArray(record[key]) ? (record[key] as unknown[]).filter((item): item is string => typeof item === 'string' && item.length <= 256).slice(0, MAX_ENTRIES) : undefined;
	const files = names('files'), blocks = names('blocks'), requiredProviders = names('requiredProviders'), unparsed = names('unparsed');
	if (!files || !blocks || !requiredProviders || !unparsed || typeof record.hasBackend !== 'boolean') { return undefined; }
	return { files, blocks, requiredProviders, hasBackend: record.hasBackend, unparsed };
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
	if (variable.defaultValue !== undefined) { lines.push(`  default     = ${hclValue(variable.defaultValue)}`); }
	if (variable.sensitive) { lines.push('  sensitive   = true'); }
	lines.push('}');
	return lines.join('\n');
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
	// outputs.tf: only when the files declare no outputs at all; the ids of the main resources.
	if (resourceCount && ![...declared].some(key => key.startsWith('output.'))) {
		const outputs = topBlocks(generated['outputs.tf'] ?? '');
		add('outputs.tf', 'Outputs', outputs.blocks.filter(block => block.key.startsWith('output.')).sort((a, b) => a.key.localeCompare(b.key)), outputs.header);
	}
	return out;
}
