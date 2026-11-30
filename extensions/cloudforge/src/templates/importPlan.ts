/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Plans adding a template's Terraform to an open architecture. It never writes files: it reports
// address collisions, variable reuse/rename, CIDR overlaps and the rewritten files a focused save
// can apply. Nothing is evaluated. Zero vscode imports; tested directly in Node.
//
// Wired from the Template Library as "Add to current architecture". The page never sends a plan
// back: the host reads the open local architecture, plans again, and applies through
// previewFocusedSaveBatch. This file does not add template packages.

import { parseLiteral, readAttributes, scanTerraformBlocks, type TerraformBlock } from './hclScan.ts';

export interface HclFile {
	readonly fileName: string;
	readonly contents: string;
}

export interface AddressRemap {
	readonly from: string;
	readonly to: string;
}

export type VariableAction = 'reuse' | 'rename' | 'add';

export interface VariableDecision {
	readonly from: string;
	readonly to: string;
	readonly action: VariableAction;
	readonly reason?: string;
}

export interface CidrConflict {
	readonly address: string;
	readonly from: string;
	readonly to?: string;
	readonly message: string;
}

export interface ImportPlanInput {
	readonly architectureName: string;
	readonly templateId: string;
	readonly templateName: string;
	readonly templateVersion: string;
	readonly existing: readonly HclFile[];
	readonly template: readonly HclFile[];
	/** terraform.tfvars body for variables this add introduces. Omitted for variables the architecture already has. */
	readonly parameterFileContents?: string;
}

export interface ImportPlan {
	readonly architectureName: string;
	readonly templateId: string;
	readonly templateName: string;
	readonly templateVersion: string;
	readonly files: readonly HclFile[];
	readonly addressRemaps: readonly AddressRemap[];
	readonly variables: readonly VariableDecision[];
	readonly cidrConflicts: readonly CidrConflict[];
	readonly addedResources: number;
	readonly summary: string;
}

const DROPPED = new Set(['terraform', 'provider', 'moved', 'import']);
const RESOURCE_KINDS = new Set(['resource', 'data', 'module']);
const CIDR = /\b(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}\b/g;
const IDENT = /[A-Za-z0-9_]/;

interface ParsedCidr {
	readonly text: string;
	readonly start: number;
	readonly end: number;
	readonly prefix: number;
}

interface Inventory {
	readonly addresses: ReadonlySet<string>;
	readonly variables: ReadonlyMap<string, string | undefined>;
	readonly cidrs: readonly ParsedCidr[];
	readonly fileNames: ReadonlySet<string>;
}

function addressOf(block: TerraformBlock): string | undefined {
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

function variableType(block: TerraformBlock): string | undefined {
	const raw = readAttributes(block.body).get('type');
	return raw ? raw.replace(/\s+/g, ' ') : undefined;
}

function parseIpv4Cidr(text: string): ParsedCidr | undefined {
	const match = /^(?:(\d{1,3})\.){3}(\d{1,3})\/(\d{1,2})$/.exec(text);
	if (!match) {
		return undefined;
	}
	const parts = text.split('/')[0].split('.').map(Number);
	const prefix = Number(text.split('/')[1]);
	if (parts.some(part => part > 255) || prefix > 32) {
		return undefined;
	}
	const ip = ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
	const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
	const start = ip & mask;
	const size = 2 ** (32 - prefix);
	return { text, start, end: start + size - 1, prefix };
}

function formatCidr(start: number, prefix: number): string {
	const ip = start >>> 0;
	return [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255].join('.') + '/' + prefix;
}

function rangesOverlap(a: ParsedCidr, b: ParsedCidr): boolean {
	return a.start <= b.end && b.start <= a.end;
}

function collectCidrs(block: TerraformBlock): ParsedCidr[] {
	const out: ParsedCidr[] = [];
	const seen = new Set<string>();
	const add = (raw: string | undefined) => {
		if (!raw) {
			return;
		}
		const literal = parseLiteral(raw);
		const values = Array.isArray(literal) ? literal : typeof literal === 'string' ? [literal] : [];
		for (const value of values) {
			const cidr = parseIpv4Cidr(value);
			if (cidr && !seen.has(cidr.text)) {
				seen.add(cidr.text);
				out.push(cidr);
			}
		}
	};
	const attributes = readAttributes(block.body);
	for (const key of ['address_space', 'address_prefixes', 'cidr_block', 'cidr_blocks', 'ipv4_ip_cidr_range', 'ip_cidr_range']) {
		add(attributes.get(key));
	}
	if (!out.length) {
		CIDR.lastIndex = 0;
		let match: RegExpExecArray | null;
		while ((match = CIDR.exec(block.body))) {
			const cidr = parseIpv4Cidr(match[0]);
			if (cidr && !seen.has(cidr.text)) {
				seen.add(cidr.text);
				out.push(cidr);
			}
		}
	}
	return out;
}

function inventory(files: readonly HclFile[]): Inventory {
	const addresses = new Set<string>();
	const variables = new Map<string, string | undefined>();
	const cidrs: ParsedCidr[] = [];
	const fileNames = new Set<string>();
	for (const file of files) {
		fileNames.add(file.fileName.toLowerCase());
		for (const block of scanTerraformBlocks(file.contents, file.fileName)) {
			const address = addressOf(block);
			if (address) {
				addresses.add(address);
				cidrs.push(...collectCidrs(block));
			}
			if (block.kind === 'variable' && block.labels.length === 1 && !variables.has(block.labels[0])) {
				variables.set(block.labels[0], variableType(block));
			}
		}
	}
	return { addresses, variables, cidrs, fileNames };
}

function uniqueName(taken: Set<string>, base: string): string {
	if (!taken.has(base)) {
		taken.add(base);
		return base;
	}
	let n = 2;
	while (taken.has(`${base}_${n}`)) {
		n++;
	}
	const next = `${base}_${n}`;
	taken.add(next);
	return next;
}

function uniqueFileName(taken: Set<string>, preferred: string): string {
	if (!taken.has(preferred.toLowerCase())) {
		taken.add(preferred.toLowerCase());
		return preferred;
	}
	const dot = preferred.lastIndexOf('.');
	const stem = dot > 0 ? preferred.slice(0, dot) : preferred;
	const ext = dot > 0 ? preferred.slice(dot) : '';
	let n = 2;
	while (taken.has(`${stem}-${n}${ext}`.toLowerCase())) {
		n++;
	}
	const next = `${stem}-${n}${ext}`;
	taken.add(next.toLowerCase());
	return next;
}

/** `*.auto.tfvars` is loaded by Terraform on its own. A clash must keep that suffix. */
function uniqueAutoTfvarsName(taken: Set<string>, stem: string): string {
	const preferred = `${stem}.auto.tfvars`;
	if (!taken.has(preferred.toLowerCase())) {
		taken.add(preferred.toLowerCase());
		return preferred;
	}
	let n = 2;
	while (taken.has(`${stem}-${n}.auto.tfvars`.toLowerCase())) {
		n++;
	}
	const next = `${stem}-${n}.auto.tfvars`;
	taken.add(next.toLowerCase());
	return next;
}

/** Terraform sources the import planner may read. State, locks and nested paths are refused. */
export function isArchitectureSourceName(name: string): boolean {
	if (!name || name.startsWith('.') || name.includes('/') || name.includes('\\')) {
		return false;
	}
	const lower = name.toLowerCase();
	if (lower.includes('.tfstate') || lower.endsWith('.lock.hcl')) {
		return false;
	}
	return lower.endsWith('.tf') || lower.endsWith('.tf.json') || lower.endsWith('.tfvars') || lower.endsWith('.tofu');
}

export function templateFileSlug(templateId: string): string {
	const rest = templateId.split('.').slice(1).join('-').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
	return rest || 'template';
}

function typesCompatible(existing: string | undefined, incoming: string | undefined): boolean {
	if (!existing || !incoming) {
		return true;
	}
	return existing.replace(/\s+/g, '') === incoming.replace(/\s+/g, '');
}

function replaceToken(text: string, from: string, to: string): string {
	if (from === to) {
		return text;
	}
	let out = '';
	let i = 0;
	while (i < text.length) {
		const at = text.indexOf(from, i);
		if (at < 0) {
			return out + text.slice(i);
		}
		const before = at === 0 ? '' : text[at - 1];
		const after = text[at + from.length] ?? '';
		out += text.slice(i, at);
		if ((!before || !IDENT.test(before)) && (!after || !IDENT.test(after))) {
			out += to;
		} else {
			out += from;
		}
		i = at + from.length;
	}
	return out;
}

function rewriteLabel(text: string, kind: string, type: string | undefined, fromName: string, toName: string): string {
	if (fromName === toName) {
		return text;
	}
	const needle = kind === 'module'
		? `module "${fromName}"`
		: type
			? `${kind} "${type}" "${fromName}"`
			: `${kind} "${fromName}"`;
	const next = kind === 'module'
		? `module "${toName}"`
		: type
			? `${kind} "${type}" "${toName}"`
			: `${kind} "${toName}"`;
	return text.split(needle).join(next);
}

function suggestCidr(from: ParsedCidr, existing: readonly ParsedCidr[]): string | undefined {
	const size = 2 ** (32 - from.prefix);
	let start = from.start + size;
	for (let i = 0; i < 256 && start + size - 1 <= 0xffffffff; i++) {
		const candidate: ParsedCidr = { text: formatCidr(start, from.prefix), start, end: start + size - 1, prefix: from.prefix };
		const collides = existing.some(item => item.prefix >= from.prefix && rangesOverlap(candidate, item));
		if (!collides) {
			return candidate.text;
		}
		start += size;
	}
	return undefined;
}

function resourceName(address: string): string {
	return address.slice(address.lastIndexOf('.') + 1);
}

function resourceType(address: string): string | undefined {
	if (address.startsWith('module.')) {
		return undefined;
	}
	if (address.startsWith('data.')) {
		return address.slice(5, address.lastIndexOf('.'));
	}
	const dot = address.lastIndexOf('.');
	return dot > 0 ? address.slice(0, dot) : undefined;
}

function blockKind(address: string): 'resource' | 'data' | 'module' {
	if (address.startsWith('module.')) {
		return 'module';
	}
	if (address.startsWith('data.')) {
		return 'data';
	}
	return 'resource';
}

/** Builds a write plan for copying a template into an existing architecture. */
export function planTemplateImport(input: ImportPlanInput): ImportPlan {
	const existing = inventory(input.existing);
	const takenAddresses = new Set(existing.addresses);
	const takenVariables = new Set(existing.variables.keys());
	const addressRemaps: AddressRemap[] = [];
	const variables: VariableDecision[] = [];
	const cidrConflicts: CidrConflict[] = [];
	const cidrRemap = new Map<string, string>();
	const variableRemap = new Map<string, string>();
	const keptBlocks: { text: string }[] = [];
	let addedResources = 0;

	for (const file of input.template) {
		const blocks = scanTerraformBlocks(file.contents, file.fileName);
		for (const block of blocks) {
			if (DROPPED.has(block.kind)) {
				continue;
			}
			if (block.kind === 'variable' && block.labels.length === 1) {
				const name = block.labels[0];
				const incoming = variableType(block);
				const already = existing.variables.get(name);
				if (already !== undefined && typesCompatible(already, incoming)) {
					variables.push({ from: name, to: name, action: 'reuse', reason: 'The open architecture already declares this variable.' });
					variableRemap.set(name, name);
					continue;
				}
				if (already !== undefined || takenVariables.has(name)) {
					const to = uniqueName(takenVariables, already !== undefined ? `tpl_${name}` : name);
					variables.push({ from: name, to, action: 'rename', reason: already !== undefined ? 'The open architecture uses this name for a different type.' : 'That variable name is already taken.' });
					variableRemap.set(name, to);
				} else {
					takenVariables.add(name);
					variables.push({ from: name, to: name, action: 'add' });
					variableRemap.set(name, name);
				}
			}
			const address = addressOf(block);
			if (address) {
				if (takenAddresses.has(address)) {
					const kind = blockKind(address);
					const fromName = resourceName(address);
					let n = 2;
					let next = kind === 'module' ? `module.${fromName}_${n}` : `${address.replace(/\.[^.]+$/, '')}.${fromName}_${n}`;
					while (takenAddresses.has(next)) {
						n++;
						next = kind === 'module' ? `module.${fromName}_${n}` : `${address.replace(/\.[^.]+$/, '')}.${fromName}_${n}`;
					}
					takenAddresses.add(next);
					addressRemaps.push({ from: address, to: next });
				} else {
					takenAddresses.add(address);
				}
				addedResources += RESOURCE_KINDS.has(block.kind) ? 1 : 0;
				for (const cidr of collectCidrs(block)) {
					const overlap = existing.cidrs.find(item => rangesOverlap(cidr, item));
					if (!overlap) {
						continue;
					}
					if (!cidrRemap.has(cidr.text)) {
						const suggested = suggestCidr(cidr, existing.cidrs.concat([...cidrRemap.values()].map(text => parseIpv4Cidr(text)!).filter(Boolean)));
						if (suggested) {
							cidrRemap.set(cidr.text, suggested);
						}
						cidrConflicts.push({
							address,
							from: cidr.text,
							...(suggested ? { to: suggested } : {}),
							message: suggested
								? `${cidr.text} overlaps ${overlap.text}; ${suggested} is free at this prefix length.`
								: `${cidr.text} overlaps ${overlap.text}. Choose another range before adding this template.`,
						});
					}
				}
			}
			keptBlocks.push({ text: file.contents.slice(block.start, block.end) });
		}
	}

	const remapByFrom = new Map(addressRemaps.map(item => [item.from, item.to]));
	const rewritten = keptBlocks.map(({ text }) => {
		let next = text;
		const orderedAddresses = [...remapByFrom.entries()].sort((a, b) => b[0].length - a[0].length);
		for (const [from, to] of orderedAddresses) {
			next = rewriteLabel(next, blockKind(from), resourceType(from), resourceName(from), resourceName(to));
			next = replaceToken(next, from, to);
		}
		const orderedVars = [...variableRemap.entries()].filter(([from, to]) => from !== to).sort((a, b) => b[0].length - a[0].length);
		for (const [from, to] of orderedVars) {
			next = rewriteLabel(next, 'variable', undefined, from, to);
			next = replaceToken(next, `var.${from}`, `var.${to}`);
		}
		for (const [from, to] of [...cidrRemap.entries()].sort((a, b) => b[0].length - a[0].length)) {
			next = next.split(from).join(to);
		}
		return next;
	}).filter(Boolean);

	const files: HclFile[] = [];
	let parameterFileName: string | undefined;
	if (rewritten.length) {
		const slug = templateFileSlug(input.templateId);
		const takenNames = new Set(existing.fileNames);
		const fileName = uniqueFileName(takenNames, `template-${slug}.tf`);
		const header = `# Added from ${input.templateName} (${input.templateId} ${input.templateVersion}). CloudForge did not run Terraform.\n\n`;
		files.push({ fileName, contents: header + rewritten.join('\n\n') + '\n' });
		const parameterFile = input.parameterFileContents?.trim();
		if (parameterFile) {
			parameterFileName = uniqueAutoTfvarsName(takenNames, `template-${slug}`);
			files.push({ fileName: parameterFileName, contents: parameterFile.endsWith('\n') ? parameterFile : parameterFile + '\n' });
		}
	}

	const resourceFiles = files.filter(file => !file.fileName.endsWith('.auto.tfvars'));
	const summaryParts = [
		`${addedResources} resource${addedResources === 1 ? '' : 's'} in ${resourceFiles.map(file => file.fileName).join(', ') || 'no files'}`,
	];
	const addedVars = variables.filter(item => item.action !== 'reuse').length;
	if (addedVars) {
		summaryParts.push(`${addedVars} variable${addedVars === 1 ? '' : 's'}`);
	}
	if (addressRemaps.length) {
		summaryParts.push(`${addressRemaps.length} renamed to avoid collisions`);
	}
	if (cidrConflicts.length) {
		summaryParts.push(`${cidrConflicts.length} address-range overlap${cidrConflicts.length === 1 ? '' : 's'} adjusted`);
	}
	if (parameterFileName) {
		summaryParts.push(`values in ${parameterFileName}`);
	}

	return {
		architectureName: input.architectureName,
		templateId: input.templateId,
		templateName: input.templateName,
		templateVersion: input.templateVersion,
		files,
		addressRemaps,
		variables,
		cidrConflicts,
		addedResources,
		summary: `Add to ${input.architectureName}: ${summaryParts.join(', ')}.`,
	};
}

/** What the Template Library page needs to render a review step. File bodies stay on the host. */
export function pageImportPlan(plan: ImportPlan): Record<string, unknown> {
	return {
		architectureName: plan.architectureName,
		summary: plan.summary,
		addedResources: plan.addedResources,
		files: plan.files.map(file => ({ fileName: file.fileName, bytes: file.contents.length })),
		addressRemaps: plan.addressRemaps,
		variables: plan.variables,
		cidrConflicts: plan.cidrConflicts,
	};
}
