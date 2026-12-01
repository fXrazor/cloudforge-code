/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// My Library: turns an architecture's Terraform into the files of a local template package.
// The sanitiser removes what belongs to this user rather than to the design: state backends,
// credentials and account ids typed into provider blocks, defaults of sensitive or account-id
// variables, `.tfvars` values, and subscription, tenant and AWS account ids written into
// resource arguments. Every removal is listed so the user can review it before anything is saved.
// The Rust service checks the result again and refuses a package that still holds a secret.
// Zero vscode imports; tested directly in Node.

import { readAttributes, scanTerraformBlocks, type TerraformBlock } from './hclScan.ts';
import { referencedAddresses } from './preview.ts';

export interface SourceFile {
	readonly fileName: string;
	readonly contents: string;
}

export interface Removal {
	readonly file: string;
	readonly line: number;
	/** What was removed, in plain words. Never the value itself. */
	readonly what: string;
}

export interface SanitisedTemplate {
	/** Package paths: `terraform/<name>.tf`, `parameters.schema.json`, `README.md`. */
	readonly files: readonly { readonly path: string; readonly contents: string }[];
	readonly removals: readonly Removal[];
	/** Source files that were left out, such as `.tfvars` and state. */
	readonly skippedFiles: readonly string[];
	readonly variables: readonly string[];
	readonly resourceCount: number;
	readonly providers: readonly string[];
}

export interface TemplateMetadataInput {
	readonly name: string;
	readonly summary: string;
	readonly architectureName: string;
	readonly savedOn: string;
}

/** Attributes in a provider block that hold who you are rather than what you build. */
const PROVIDER_PRIVATE = new Set([
	'subscription_id', 'tenant_id', 'client_id', 'client_secret', 'client_certificate', 'client_certificate_password', 'client_certificate_path',
	'auxiliary_tenant_ids', 'access_key', 'secret_key', 'token', 'profile', 'shared_credentials_files', 'shared_config_files',
	'credentials', 'access_token', 'project', 'billing_project', 'impersonate_service_account',
	'host', 'client_key', 'cluster_ca_certificate', 'config_path', 'config_context', 'password', 'username',
]);
const ACCOUNT_VARIABLE = /^(?:.*_)?(?:subscription_id|tenant_id|account_id|project_id|billing_account(?:_id)?|organization_id|org_id|client_id|client_secret|object_id|principal_id)$/;
const UUID = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const ZERO_UUID = '00000000-0000-0000-0000-000000000000';
const SUBSCRIPTION_PATH = /(\/subscriptions\/)(?!00000000-0000-0000-0000-000000000000)[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/gi;
const ID_ARGUMENT = /^\s*[A-Za-z0-9_]*(?:subscription|tenant|object|principal|client|account|management_group)_ids?\s*=/;
const ARN_ACCOUNT = /(arn:aws[a-z-]*:[a-z0-9-]*:[a-z0-9-]*:)(\d{12})(:)/g;
const MAX_FILES = 16;

function lineAt(text: string, index: number): number {
	let line = 1;
	for (let i = 0; i < index && i < text.length; i++) {
		if (text.charCodeAt(i) === 10) {
			line++;
		}
	}
	return line;
}

/** Start and end (exclusive, after the newline) of a top-level attribute in a block body. */
function attributeSpan(body: string, name: string): { start: number; end: number } | undefined {
	const raw = readAttributes(body).get(name);
	if (raw === undefined) {
		return undefined;
	}
	const pattern = new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*`, 'gm');
	for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
		const valueStart = match.index + match[0].length;
		if (body.startsWith(raw, valueStart)) {
			let end = valueStart + raw.length;
			const newline = body.indexOf('\n', end);
			end = newline < 0 ? body.length : newline + 1;
			return { start: match.index, end };
		}
	}
	return undefined;
}

function withoutAttribute(blockText: string, name: string): string | undefined {
	const open = blockText.indexOf('{');
	const close = blockText.lastIndexOf('}');
	if (open < 0 || close <= open) {
		return undefined;
	}
	const body = blockText.slice(open + 1, close);
	const span = attributeSpan(body, name);
	if (!span) {
		return undefined;
	}
	return blockText.slice(0, open + 1) + body.slice(0, span.start) + body.slice(span.end) + blockText.slice(close);
}

function isLiteral(raw: string | undefined): boolean {
	const text = raw?.trim() ?? '';
	return text.startsWith('"') || text.startsWith('[') || text.startsWith('{') || /^-?\d/.test(text) || text === 'true' || text === 'false';
}

interface BlockEdit {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

/** Cleans one `.tf` file and reports what was removed. */
export function sanitiseTerraform(file: SourceFile): { contents: string; removals: Removal[] } {
	const removals: Removal[] = [];
	const edits: BlockEdit[] = [];
	const source = file.contents;
	for (const block of scanTerraformBlocks(source, file.fileName)) {
		let text = source.slice(block.start, block.end);
		const at = (offset: number) => lineAt(source, block.start + offset);
		if (block.kind === 'terraform') {
			const open = text.indexOf('{');
			const inner = scanTerraformBlocks(text.slice(open + 1, text.lastIndexOf('}')), file.fileName)
				.filter(item => item.kind === 'backend' || item.kind === 'cloud')
				.sort((a, b) => b.start - a.start);
			for (const nested of inner) {
				const start = open + 1 + nested.start;
				const lineStart = text.lastIndexOf('\n', start - 1) + 1;
				const after = text.indexOf('\n', open + 1 + nested.end);
				const end = after < 0 ? open + 1 + nested.end : after + 1;
				removals.push({ file: file.fileName, line: at(start), what: nested.kind === 'cloud' ? 'HCP Terraform cloud block (your organisation and workspace)' : `${nested.labels[0] ?? ''} state backend (where your state is stored)`.trim() });
				text = text.slice(0, /^[ \t]*$/.test(text.slice(lineStart, start)) ? lineStart : start) + text.slice(end);
			}
		} else if (block.kind === 'provider') {
			for (const name of PROVIDER_PRIVATE) {
				const raw = readAttributes(text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))).get(name);
				if (raw === undefined || (!isLiteral(raw) && !raw.trim().startsWith('file('))) {
					continue;
				}
				const next = withoutAttribute(text, name);
				if (next !== undefined) {
					removals.push({ file: file.fileName, line: at(text.indexOf(name)), what: `${name} in the ${block.labels[0] ?? ''} provider block` });
					text = next;
				}
			}
		} else if (block.kind === 'variable' && block.labels.length === 1) {
			const name = block.labels[0];
			const attributes = readAttributes(block.body);
			const sensitive = attributes.get('sensitive')?.trim() === 'true';
			const raw = attributes.get('default');
			if (raw !== undefined && raw.trim() !== 'null' && (sensitive || (ACCOUNT_VARIABLE.test(name) && isLiteral(raw) && raw.trim() !== '""'))) {
				const next = withoutAttribute(text, 'default');
				if (next !== undefined) {
					removals.push({ file: file.fileName, line: at(text.indexOf('default')), what: sensitive ? `default of sensitive variable ${name}` : `default of ${name} (an account id)` });
					text = next;
				}
			}
		}
		// Ids typed into arguments: subscription and tenant GUIDs, AWS account numbers in ARNs.
		const before = text;
		// Built-in role and policy definition GUIDs are the same for everyone, so only ids in a
		// subscription path or in an id-named argument are replaced.
		text = text
			.replace(SUBSCRIPTION_PATH, (_, head: string) => head + ZERO_UUID)
			.split('\n')
			.map(line => ID_ARGUMENT.test(line) ? line.replace(UUID, ZERO_UUID) : line)
			.join('\n')
			.replace(ARN_ACCOUNT, (_, head: string, _account: string, tail: string) => head + '000000000000' + tail);
		if (text !== before) {
			removals.push({ file: file.fileName, line: lineAt(source, block.start), what: `account or tenant ids in ${block.kind} ${block.labels.join('.')}`.trim() + ' (replaced with zeros)' });
		}
		if (text !== source.slice(block.start, block.end)) {
			edits.push({ start: block.start, end: block.end, text });
		}
	}
	let contents = source;
	for (const edit of edits.sort((a, b) => b.start - a.start)) {
		contents = contents.slice(0, edit.start) + edit.text + contents.slice(edit.end);
	}
	return { contents, removals: removals.sort((a, b) => a.line - b.line) };
}

const JSON_TYPE: Record<string, string> = { string: 'string', number: 'number', bool: 'boolean' };

/** `parameters.schema.json` from the variables the template keeps: type and description only. */
export function parametersSchema(files: readonly SourceFile[]): { schema: Record<string, unknown>; variables: string[] } {
	const properties: Record<string, Record<string, unknown>> = {};
	for (const file of files) {
		for (const block of scanTerraformBlocks(file.contents, file.fileName)) {
			if (block.kind !== 'variable' || block.labels.length !== 1 || properties[block.labels[0]] || !/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(block.labels[0])) {
				continue;
			}
			const attributes = readAttributes(block.body);
			const type = (attributes.get('type') ?? '').replace(/\s+/g, '');
			const description = attributes.get('description');
			const property: Record<string, unknown> = {};
			if (JSON_TYPE[type]) {
				property.type = JSON_TYPE[type];
			} else if (/^(?:list|set)\((?:string|number)\)$/.test(type)) {
				property.type = 'array';
			} else if (/^map\(string\)$/.test(type)) {
				property.type = 'object';
			}
			if (description?.trim().startsWith('"')) {
				try {
					property.description = JSON.parse(description.trim());
				} catch {
					// A description with interpolation is left out.
				}
			}
			if (attributes.get('sensitive')?.trim() === 'true') {
				property['x-cloudforge-sensitive'] = true;
			}
			properties[block.labels[0]] = property;
		}
	}
	return { schema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties }, variables: Object.keys(properties) };
}

/** Which clouds the Terraform targets, from resource and provider type prefixes. */
export function detectProviders(files: readonly SourceFile[]): string[] {
	const out = new Set<string>();
	for (const file of files) {
		for (const block of scanTerraformBlocks(file.contents, file.fileName)) {
			const type = block.kind === 'provider' ? block.labels[0] : (block.kind === 'resource' || block.kind === 'data') ? block.labels[0]?.split('_')[0] : undefined;
			if (type === 'azurerm' || type === 'azuread' || type === 'azapi') {
				out.add('azure');
			} else if (type === 'aws') {
				out.add('aws');
			} else if (type === 'google') {
				out.add('gcp');
			} else if (type === 'kubernetes' || type === 'helm') {
				out.add('kubernetes');
			}
		}
	}
	return [...out].sort();
}

function countResources(files: readonly SourceFile[]): number {
	return files.reduce((total, file) => total + scanTerraformBlocks(file.contents, file.fileName).filter(block => block.kind === 'resource').length, 0);
}

/** Prepares the files of a template from an architecture. `.tfvars`, JSON and nested files stay out. */
export function prepareTemplateFiles(sources: readonly SourceFile[], meta: TemplateMetadataInput): SanitisedTemplate {
	const skippedFiles: string[] = [];
	const kept: SourceFile[] = [];
	const removals: Removal[] = [];
	for (const file of sources) {
		const lower = file.fileName.toLowerCase();
		if (!lower.endsWith('.tf') || file.fileName.includes('/') || file.fileName.includes('\\') || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/.test(file.fileName)) {
			skippedFiles.push(file.fileName);
			continue;
		}
		const cleaned = sanitiseTerraform(file);
		removals.push(...cleaned.removals);
		kept.push({ fileName: file.fileName, contents: cleaned.contents });
	}
	const limited = kept.slice(0, MAX_FILES);
	skippedFiles.push(...kept.slice(MAX_FILES).map(file => file.fileName));
	const { schema, variables } = parametersSchema(limited);
	const resourceCount = countResources(limited);
	const providers = detectProviders(limited);
	const readme = `# ${meta.name}\n\n${meta.summary}\n\nSaved to My Library from the architecture **${meta.architectureName}** on ${meta.savedOn}. ` +
		`It declares ${resourceCount} resource${resourceCount === 1 ? '' : 's'}${variables.length ? ` and ${variables.length} variable${variables.length === 1 ? '' : 's'}` : ''}.\n\n` +
		'Values that belong to one person or account (state backends, credentials, account and tenant ids, sensitive defaults and `.tfvars`) were removed when it was saved. Set them in the new architecture before you plan.\n';
	return {
		files: [
			...limited.map(file => ({ path: 'terraform/' + file.fileName, contents: file.contents })),
			...(variables.length ? [{ path: 'parameters.schema.json', contents: JSON.stringify(schema, null, '\t') + '\n' }] : []),
			{ path: 'README.md', contents: readme },
		],
		removals,
		skippedFiles,
		variables,
		resourceCount,
		providers,
	};
}

/** `mine.<slug>`: a template id the built-ins and the online catalogue never use. */
export function localTemplateId(name: string): string {
	const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');
	return 'mine.' + (slug || 'template');
}

export type VersionBump = 'major' | 'minor' | 'patch';

/** The next version after `version`. Pre-release suffixes are dropped. */
export function nextVersion(version: string, bump: VersionBump): string {
	const [major, minor, patch] = version.split(/[-+]/)[0].split('.').map(part => Number(part) || 0);
	return bump === 'major' ? `${major + 1}.0.0` : bump === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** SemVer-core sort key for a version string (pre-release/build suffixes ignored). */
function versionKey(version: string): number[] {
	return version.split(/[-+]/)[0].split('.').map(part => Number(part) || 0);
}

/** Compare two versions newest-first by SemVer core. */
function compareVersionsDesc(a: string, b: string): number {
	const x = versionKey(a), y = versionKey(b);
	return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]);
}

/** Versions sorted newest first by SemVer core. */
export function sortVersionsDesc(versions: readonly string[]): string[] {
	return [...versions].sort(compareVersionsDesc);
}

/** Highest version in a list, by SemVer core. */
export function highestVersion(versions: readonly string[]): string | undefined {
	return sortVersionsDesc(versions)[0];
}

/**
 * Every version of each template id, newest first, for a Versions view. Templates that share an
 * id (the My Library versions stored side by side) are grouped; the order of ids follows first
 * appearance. Pure so the webview and tests can rely on it.
 */
export function templateVersionHistory<T extends { readonly id: string; readonly version: string }>(templates: readonly T[]): Map<string, T[]> {
	const byId = new Map<string, T[]>();
	for (const template of templates) {
		const list = byId.get(template.id);
		if (list) {
			list.push(template);
		} else {
			byId.set(template.id, [template]);
		}
	}
	for (const list of byId.values()) {
		list.sort((a, b) => compareVersionsDesc(a.version, b.version));
	}
	return byId;
}

/** Lower-case kebab-case tags from free text, at most 32. */
export function normaliseTags(text: string): string[] {
	const out: string[] = [];
	for (const part of text.split(/[,\n]/)) {
		const tag = part.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
		if (tag && !out.includes(tag)) {
			out.push(tag);
		}
	}
	return out.slice(0, 32);
}

/** Categories the library filters on. */
export const TEMPLATE_CATEGORIES: readonly string[] = [
	'networking', 'compute', 'containers', 'serverless', 'data', 'storage', 'security', 'identity', 'governance', 'observability', 'integration', 'web', 'ai',
];

export interface TerraformSlice {
	/** The kept blocks of each source file, in source order. Files with nothing kept are left out. */
	readonly files: readonly SourceFile[];
	/** Every resource, data source and module the slice keeps, in file order. */
	readonly included: readonly string[];
	/** Kept only because something selected uses them. */
	readonly addedForReferences: readonly string[];
	/** Selected addresses that no file declares. */
	readonly missing: readonly string[];
}

const SLICE_DROPPED = new Set(['moved', 'import', 'check', 'removed']);
const LOCAL_REFERENCE = /(?<![\w.-])local\.([A-Za-z_][A-Za-z0-9_-]*)/g;
const VARIABLE_REFERENCE = /(?<![\w.-])var\.([A-Za-z_][A-Za-z0-9_-]*)/g;

function blockAddress(block: TerraformBlock): string | undefined {
	if (block.kind === 'resource' && block.labels.length >= 2) {
		return block.labels[0] + '.' + block.labels[1];
	}
	if (block.kind === 'data' && block.labels.length >= 2) {
		return 'data.' + block.labels[0] + '.' + block.labels[1];
	}
	if (block.kind === 'module' && block.labels.length >= 1) {
		return 'module.' + block.labels[0];
	}
	return undefined;
}

function namesIn(pattern: RegExp, text: string): string[] {
	return [...text.matchAll(pattern)].map(match => match[1]);
}

/**
 * The part of an architecture's Terraform that a canvas selection needs: the selected resources,
 * data sources and modules, everything they reference (followed through locals), the variables and
 * locals those use, the `terraform` blocks, the provider blocks of the clouds kept, and the outputs
 * whose references are all kept. `moved`, `import`, `check` and `removed` blocks stay behind,
 * because they describe the history of the source architecture, not the design.
 */
export function sliceTerraform(sources: readonly SourceFile[], addresses: readonly string[]): TerraformSlice {
	const scanned = sources.filter(file => file.fileName.toLowerCase().endsWith('.tf')).map(file => ({ file, blocks: scanTerraformBlocks(file.contents, file.fileName) }));
	const declared = new Map<string, TerraformBlock>();
	const locals = new Map<string, string>();
	const order: string[] = [];
	for (const { blocks } of scanned) {
		for (const block of blocks) {
			const address = blockAddress(block);
			if (address && !declared.has(address)) {
				declared.set(address, block);
				order.push(address);
			} else if (block.kind === 'locals') {
				for (const [name, value] of readAttributes(block.body)) {
					if (!locals.has(name)) {
						locals.set(name, value);
					}
				}
			}
		}
	}
	const known = new Set(declared.keys());
	const requested = [...new Set(addresses)];
	const missing = requested.filter(address => !known.has(address));
	const selected = new Set(requested.filter(address => known.has(address)));
	const kept = new Set<string>();
	const keptLocals = new Set<string>();
	const keptVariables = new Set<string>();
	const pending: string[] = [];
	const useText = (text: string) => {
		for (const address of referencedAddresses(text, known)) {
			if (!kept.has(address)) {
				kept.add(address);
				pending.push(declared.get(address)!.body);
			}
		}
		for (const name of namesIn(LOCAL_REFERENCE, text)) {
			if (locals.has(name) && !keptLocals.has(name)) {
				keptLocals.add(name);
				pending.push(locals.get(name)!);
			}
		}
		for (const name of namesIn(VARIABLE_REFERENCE, text)) {
			keptVariables.add(name);
		}
	};
	for (const address of selected) {
		kept.add(address);
		pending.push(declared.get(address)!.body);
	}
	while (pending.length) {
		useText(pending.pop()!);
	}
	// An output comes along only when everything it reads is kept.
	const keptOutputs = new Set<TerraformBlock>();
	for (const { blocks } of scanned) {
		for (const block of blocks.filter(candidate => candidate.kind === 'output')) {
			const uses = referencedAddresses(block.body, known);
			const usesLocals = namesIn(LOCAL_REFERENCE, block.body);
			if (uses.length && uses.every(address => kept.has(address)) && usesLocals.every(name => keptLocals.has(name))) {
				keptOutputs.add(block);
				namesIn(VARIABLE_REFERENCE, block.body).forEach(name => keptVariables.add(name));
			}
		}
	}
	const prefixes = new Set([...kept].map(address => address.replace(/^data\./, '').split(/[._]/)[0]));
	const keepsModule = [...kept].some(address => address.startsWith('module.'));
	const providerKept = (block: TerraformBlock) => keepsModule || prefixes.has(block.labels[0] ?? '');
	for (const { blocks } of scanned) {
		for (const block of blocks.filter(candidate => candidate.kind === 'provider' && providerKept(candidate))) {
			namesIn(VARIABLE_REFERENCE, block.body).forEach(name => keptVariables.add(name));
		}
	}
	const files: SourceFile[] = [];
	const writtenLocals = new Set<string>();
	for (const { file, blocks } of scanned) {
		const parts: string[] = [];
		for (const block of blocks) {
			const address = blockAddress(block);
			let keep = false;
			if (address) {
				keep = kept.has(address) && declared.get(address) === block;
			} else if (block.kind === 'variable') {
				keep = keptVariables.has(block.labels[0] ?? '');
			} else if (block.kind === 'output') {
				keep = keptOutputs.has(block);
			} else if (block.kind === 'provider') {
				keep = providerKept(block);
			} else if (block.kind === 'terraform') {
				keep = kept.size > 0;
			} else if (block.kind === 'locals') {
				const entries = [...readAttributes(block.body)].filter(([name]) => keptLocals.has(name) && !writtenLocals.has(name));
				if (entries.length) {
					entries.forEach(([name]) => writtenLocals.add(name));
					parts.push('locals {\n' + entries.map(([name, value]) => `\t${name} = ${value}`).join('\n') + '\n}');
				}
				continue;
			} else if (SLICE_DROPPED.has(block.kind)) {
				continue;
			}
			if (keep) {
				parts.push(file.contents.slice(block.start, block.end));
			}
		}
		if (parts.length) {
			files.push({ fileName: file.fileName, contents: parts.join('\n\n') + '\n' });
		}
	}
	const included = order.filter(address => kept.has(address));
	return { files, included, addedForReferences: included.filter(address => !selected.has(address)), missing };
}

/** Resource, data source and module addresses the `terraform/` files of a package declare. */
export function packageAddresses(files: readonly { readonly path: string; readonly contents: string }[]): Set<string> {
	const out = new Set<string>();
	for (const file of files.filter(candidate => candidate.path.startsWith('terraform/'))) {
		for (const block of scanTerraformBlocks(file.contents, file.path)) {
			const address = blockAddress(block);
			if (address) {
				out.add(address);
			}
		}
	}
	return out;
}

const LAYOUT_ITEM_ENDPOINT = /^item:(.{1,128})$/;

/**
 * A layout.json kept to what the template declares, so the service accepts it: resources the
 * Terraform does not declare are dropped, and so are nesting, connectors, frame members and group
 * members that point at them. Returns undefined when nothing is left to place.
 */
export function filterTemplateLayout(layout: Record<string, unknown> | undefined, declared: ReadonlySet<string>): Record<string, unknown> | undefined {
	if (!layout || typeof layout.resources !== 'object' || layout.resources === null || Array.isArray(layout.resources)) {
		return undefined;
	}
	const resources: Record<string, Record<string, unknown>> = {};
	for (const [address, entry] of Object.entries(layout.resources as Record<string, unknown>)) {
		if (declared.has(address) && typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
			resources[address] = { ...entry as Record<string, unknown> };
		}
	}
	for (const entry of Object.values(resources)) {
		if (typeof entry.visualParent === 'string' && !resources[entry.visualParent]) {
			delete entry.visualParent;
		}
	}
	if (!Object.keys(resources).length) {
		return undefined;
	}
	const records = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item)) : [];
	const items: Record<string, unknown>[] = records(layout.items).map(item => ({ ...item, members: Array.isArray(item.members) ? item.members.filter(member => typeof member === 'string' && (!!resources[member] || LAYOUT_ITEM_ENDPOINT.test(member))) : item.members }));
	const itemIds = new Set(items.map(item => String(item.id)));
	const endpoint = (value: unknown) => typeof value === 'string' && (!!resources[value] || itemIds.has(LAYOUT_ITEM_ENDPOINT.exec(value)?.[1] ?? '\u0000'));
	const connections = records(layout.connections).filter(connection => endpoint(connection.source) && endpoint(connection.target));
	const groups = records(layout.groups)
		.map(group => ({ ...group, members: Array.isArray(group.members) ? group.members.filter(endpoint) : [] }))
		.filter(group => group.members.length > 0);
	const out: Record<string, unknown> = { ...layout, resources };
	for (const [key, list] of [['items', items], ['connections', connections], ['groups', groups]] as const) {
		if (list.length) {
			out[key] = list;
		} else {
			delete out[key];
		}
	}
	return out;
}
