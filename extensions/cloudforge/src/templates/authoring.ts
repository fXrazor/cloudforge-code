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

import { readAttributes, scanTerraformBlocks } from './hclScan.ts';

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

/** Highest version in a list, by SemVer core. */
export function highestVersion(versions: readonly string[]): string | undefined {
	const key = (v: string) => v.split(/[-+]/)[0].split('.').map(part => Number(part) || 0);
	return [...versions].sort((a, b) => {
		const x = key(a), y = key(b);
		return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]);
	})[0];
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
