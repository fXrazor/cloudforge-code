/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Terraform that a person pastes into the Studio, made ready to join the open architecture as real
// resources. The text stays as written; only names that clash are changed, and secrets become sensitive
// variables. It plans file contents and never writes or evaluates anything. Zero vscode imports.

import { isSensitiveProperty } from '../canvas/sensitiveNames.ts';
import { matchingBrace, readAttributes, scanTerraformBlocks, type TerraformBlock } from './hclScan.ts';
import { planTemplateImport, type HclFile, type ImportPlan, type PlannedFile } from './importPlan.ts';

export const MAX_PASTED_TERRAFORM = 200_000;
const MAX_PASTED_BLOCKS = 500;
/** What a large import from the cloud can need: a resource and an `import` block for each of 500 resources, and what ties them together. */
const CLOUD_LIMITS = { characters: 1_500_000, blocks: 4000 };

const LABELS: Readonly<Record<string, number>> = { resource: 2, data: 2, ephemeral: 2, module: 1, variable: 1, output: 1, provider: 1, check: 1, locals: 0, terraform: 0, moved: 0, import: 0, removed: 0 };
const IDENTIFIER = /^[A-Za-z_][\w-]*$/;
/** One-off instructions for a state that this architecture does not have. */
const STATE_ONLY = new Set(['moved', 'import', 'removed']);

export interface PastedTerraform {
	readonly blocks: readonly TerraformBlock[];
	readonly resources: number;
	readonly text: string;
}

export type PastedRead = PastedTerraform | { readonly problem: string };

const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length;
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

export function looksLikeTerraform(text: string): boolean {
	return /^[ \t]*(?:(?:resource|data|ephemeral)[ \t]+"[\w-]+"[ \t]+"[\w-]+"|(?:module|variable|output|provider)[ \t]+"[\w-]+"|locals|terraform)[ \t]*\{/m.test(text);
}

/** Reads pasted Terraform. `undefined` when the text is something else. */
export function readPastedTerraform(raw: string, limits = { characters: MAX_PASTED_TERRAFORM, blocks: MAX_PASTED_BLOCKS }): PastedRead | undefined {
	if (!looksLikeTerraform(raw)) {
		return undefined;
	}
	if (raw.length > limits.characters) {
		return { problem: 'This is too much Terraform to paste at once. Add it as a .tf file instead.' };
	}
	const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
	const blocks = scanTerraformBlocks(text, 'pasted.tf');
	if (blocks.length > limits.blocks) {
		return { problem: `Paste at most ${limits.blocks} blocks at once.` };
	}
	let at = 0;
	for (const block of [...blocks, undefined]) {
		const between = text.slice(at, block?.start ?? text.length);
		const rest = between.replace(/\/\*[\s\S]*?\*\/|(?:#|\/\/)[^\n]*/g, comment => comment.replace(/[^\n]/g, ' '));
		const stray = /\S/.exec(rest);
		if (stray) {
			const line = lineOf(text, at + stray.index);
			return { problem: /\{/.test(rest) ? `A block that starts at line ${line} is not closed.` : `Line ${line} is not part of a Terraform block.` };
		}
		at = block?.end ?? text.length;
	}
	const seen = new Set<string>();
	for (const block of blocks) {
		const labels = Object.hasOwn(LABELS, block.kind) ? LABELS[block.kind] : undefined;
		if (labels === undefined) {
			return { problem: `Line ${block.line}: "${block.kind}" is not a block that Terraform knows.` };
		}
		if (block.labels.length !== labels || block.labels.some(label => !IDENTIFIER.test(label))) {
			return { problem: `Line ${block.line}: the name of this ${block.kind} block is not complete.` };
		}
		const alias = block.kind === 'provider' ? '.' + (readAttributes(block.body).get('alias') ?? '') : '';
		const address = [block.kind, ...block.labels].join('.') + alias;
		if (labels && seen.has(address)) {
			return { problem: `Line ${block.line}: ${block.labels.join('.')} is there twice.` };
		}
		seen.add(address);
	}
	if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) {
		return { problem: 'This holds a private key. Use a sensitive variable instead, so the key is not written to a file.' };
	}
	return { blocks, resources: blocks.filter(block => ['resource', 'data', 'module', 'ephemeral'].includes(block.kind)).length, text };
}

interface Edit { readonly start: number; readonly end: number; readonly text: string }

function applyEdits(text: string, edits: readonly Edit[]): string {
	return [...edits].sort((a, b) => b.start - a.start).reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text);
}

/** Comments and heredoc bodies, where an assignment is only text. */
function plainRanges(text: string): { start: number; end: number }[] {
	return [...text.matchAll(/<<-?([A-Za-z_]\w*)[ \t]*\n[\s\S]*?\n[ \t]*\1[ \t]*(?=\n|$)|^[ \t]*(?:#|\/\/)[^\n]*/gm)].map(match => ({ start: match.index, end: match.index + match[0].length }));
}

/** `secret_name` names a secret; it is not one. */
const isSecretName = (name: string) => isSensitiveProperty(name) && !/_name$/i.test(name);

/** A free name: `base`, then `base_2`, `base_3`. */
function freeName(taken: Set<string>, base: string): string {
	let name = base;
	for (let n = 2; taken.has(name); n++) { name = `${base}_${n}`; }
	taken.add(name);
	return name;
}

/** Replaces `local.name` and `var.name`-style references outside other names. */
function renameReference(text: string, from: string, to: string): string {
	return text.replace(new RegExp(`(?<![\\w.-])${from.replace(/[.]/g, '\\.')}(?![\\w-])`, 'g'), to);
}

export interface PastedPlan {
	readonly plan: ImportPlan;
	/** Everything worth knowing before the files are written, one sentence each. */
	readonly notes: readonly string[];
	/** Final addresses of the resources, data sources and modules that were added. */
	readonly addresses: readonly string[];
	/** Sensitive variables made for literal secrets. Their values are not kept. */
	readonly secrets: readonly string[];
}

export function planPastedTerraform(input: { readonly architectureName: string; readonly existing: readonly HclFile[]; readonly text: string; /** The text came from the linked cloud account, so its `import` blocks belong here. */ readonly fromCloud?: boolean }): PastedPlan | { readonly problem: string } {
	const read = input.fromCloud ? readPastedTerraform(input.text, CLOUD_LIMITS) : readPastedTerraform(input.text);
	if (!read) {
		return { problem: 'This is not Terraform.' };
	}
	if ('problem' in read) {
		return read;
	}
	const existing = input.existing.filter(file => file.fileName.toLowerCase().endsWith('.tf')).map(file => ({ fileName: file.fileName, blocks: scanTerraformBlocks(file.contents, file.fileName) }));
	const here = existing.flatMap(file => file.blocks);
	const notes: string[] = [];

	// Secrets first: a literal password never reaches a file.
	const variables = new Set([...here, ...read.blocks].filter(block => block.kind === 'variable').map(block => block.labels[0]));
	const secrets: string[] = [];
	const secretBlocks: string[] = [];
	const edits: Edit[] = [];
	const plain = plainRanges(read.text);
	for (const block of read.blocks) {
		const bodyStart = block.end - 1 - block.body.length;
		if (block.kind === 'variable') {
			const values = readAttributes(block.body);
			const value = values.get('default');
			if ((values.get('sensitive') === 'true' || isSecretName(block.labels[0])) && value && /^"(?!")/.test(value)) {
				const line = /^[ \t]*default[ \t]*=[ \t]*"(?:[^"\\\n]|\\.)*"[^\n]*\n?/m.exec(block.body);
				if (!line) { return { problem: `Line ${block.line}: remove the default of the secret ${block.labels[0]} first.` }; }
				edits.push({ start: bodyStart + line.index, end: bodyStart + line.index + line[0].length, text: values.has('sensitive') ? '' : '  sensitive = true\n' });
				secrets.push(block.labels[0]);
			}
			continue;
		}
		if (block.kind === 'output' || STATE_ONLY.has(block.kind)) {
			continue;
		}
		for (const match of block.body.matchAll(/(?<![\w.-])([A-Za-z_][\w-]*|"[A-Za-z_][\w-]*")([ \t]*[=:][ \t]*)"((?:[^"\\\n]|\\.)+)"/g)) {
			const name = match[1].replace(/"/g, '');
			const start = bodyStart + match.index;
			if (!isSecretName(name) || match[3].includes('${') || plain.some(range => range.start <= start && start < range.end)) {
				continue;
			}
			const variable = freeName(variables, [block.kind === 'locals' ? undefined : block.labels.at(-1), name].filter(Boolean).join('_').replace(/-/g, '_'));
			edits.push({ start: start + match[1].length + match[2].length, end: start + match[0].length, text: `var.${variable}` });
			secretBlocks.push(`variable "${variable}" {\n  description = "${name} of ${block.labels.join('.') || 'locals'}"\n  type        = string\n  sensitive   = true\n}`);
			secrets.push(variable);
		}
	}
	let text = applyEdits(read.text, edits);
	if (secretBlocks.length) {
		text = text.replace(/\s*$/, '\n\n') + secretBlocks.join('\n\n') + '\n';
	}

	// Outputs and locals share one name space with what is already here.
	const outputs = new Set(here.filter(block => block.kind === 'output').map(block => block.labels[0]));
	const locals = new Map(here.filter(block => block.kind === 'locals').flatMap(block => [...readAttributes(block.body)]));
	const pasted = scanTerraformBlocks(text, 'pasted.tf');
	const takenOutputs = new Set([...outputs, ...pasted.filter(block => block.kind === 'output').map(block => block.labels[0])]);
	const pastedLocals = pasted.filter(block => block.kind === 'locals').flatMap(block => [...readAttributes(block.body).keys()]);
	const twice = pastedLocals.find((name, index) => pastedLocals.indexOf(name) !== index);
	if (twice) {
		return { problem: `The local value ${twice} is there twice.` };
	}
	const takenLocals = new Set([...locals.keys(), ...pastedLocals]);
	const localNames = new Map<string, string>();
	const renames: Edit[] = [];
	for (const block of pasted) {
		if (block.kind === 'output' && outputs.has(block.labels[0])) {
			const to = freeName(takenOutputs, block.labels[0]);
			const head = text.slice(block.start, block.end - 1 - block.body.length);
			renames.push({ start: block.start, end: block.start + head.length, text: `output "${to}" {` });
			notes.push(`The output ${block.labels[0]} becomes ${to}, because that name is in use.`);
		}
		if (block.kind !== 'locals') { continue; }
		const bodyStart = block.end - 1 - block.body.length;
		let left = readAttributes(block.body).size;
		const inBlock: Edit[] = [];
		for (const [name, value] of readAttributes(block.body)) {
			if (!locals.has(name)) { continue; }
			const found = new RegExp(`^([ \\t]*)${name}([ \\t]*=[ \\t]*)`, 'm').exec(block.body);
			if (!found) { return { problem: `Write the local value ${name} on a line of its own first.` }; }
			const start = bodyStart + found.index;
			if (locals.get(name)!.replace(/\s+/g, ' ') === value.replace(/\s+/g, ' ')) {
				const valueStart = block.body.indexOf(value, found.index + found[0].length);
				const lineEnd = block.body.indexOf('\n', valueStart + value.length);
				inBlock.push({ start, end: bodyStart + (lineEnd < 0 ? block.body.length : lineEnd + 1), text: '' });
				left--;
				continue;
			}
			const to = freeName(takenLocals, name);
			localNames.set(name, to);
			inBlock.push({ start, end: start + found[0].length, text: found[1] + to + found[2] });
			notes.push(`The local value ${name} becomes ${to}, because that name has another value here.`);
		}
		// Every value was already here, so nothing of the block is needed.
		renames.push(...left ? inBlock : [{ start: block.start, end: block.end, text: '' }]);
	}
	text = applyEdits(text, renames);
	for (const [from, to] of localNames) {
		text = renameReference(text, `local.${from}`, `local.${to}`);
	}

	const plan = planTemplateImport({ architectureName: input.architectureName, templateId: 'pasted', templateName: 'Pasted Terraform', templateVersion: '1', existing: input.existing, template: [{ fileName: 'pasted.tf', contents: withoutStateBlocks(text) }], pasted: true });
	const settings = addSettings(plan.files, input.existing, existing, scanTerraformBlocks(text, 'pasted.tf'), text);
	notes.push(...settings.notes);
	if (!settings.files.length) {
		return { problem: 'Everything in this Terraform is already in the architecture.' };
	}
	const stateOnly = [...new Set(read.blocks.filter(block => STATE_ONLY.has(block.kind) && !input.fromCloud).map(block => block.kind))];
	if (stateOnly.length) {
		notes.push(`${stateOnly.join(' and ')} blocks are left out: they describe another state.`);
	}
	for (const remap of plan.addressRemaps) {
		notes.push(`${remap.from} becomes ${remap.to}, because that name is in use.`);
	}
	for (const variable of plan.variables) {
		if (variable.action === 'rename') { notes.push(`The variable ${variable.from} becomes ${variable.to}, because this architecture uses that name for another type.`); }
		if (variable.action === 'reuse') { notes.push(`The variable ${variable.to} is already here, so its value here is used.`); }
	}
	notes.push(...plan.cidrConflicts.map(conflict => conflict.message));
	if (secrets.length) {
		notes.push(`${plural(secrets.length, 'secret')} not written to a file. Set ${secrets.length === 1 ? 'the variable' : 'the variables'} ${secrets.join(', ')} under Variables before you deploy.`);
	}
	const remaps = new Map(plan.addressRemaps.map(item => [item.from, item.to]));
	const addresses = read.blocks.flatMap(block => {
		const address = block.kind === 'resource' ? block.labels.join('.') : block.kind === 'data' ? 'data.' + block.labels.join('.') : block.kind === 'module' ? 'module.' + block.labels[0] : undefined;
		return address ? [remaps.get(address) ?? address] : [];
	});
	notes.push(...missingReferences(settings.files, input.existing));
	const files = input.fromCloud ? withImports(settings.files, read.blocks, remaps) : settings.files;
	return { plan: { ...plan, files, summary: `${plural(plan.addedResources, 'resource')} into ${files.map(file => file.fileName).join(', ')}` }, notes, addresses, secrets };
}

/** Puts each `import` block right under its resource, so that they are renamed and removed together. */
function withImports(files: readonly PlannedFile[], blocks: readonly TerraformBlock[], remaps: ReadonlyMap<string, string>): PlannedFile[] {
	const imports = new Map(blocks.filter(block => block.kind === 'import').flatMap(block => {
		const values = readAttributes(block.body);
		const to = values.get('to'), id = values.get('id');
		return to && id ? [[remaps.get(to) ?? to, id] as const] : [];
	}));
	return files.map(file => ({
		...file,
		contents: applyEdits(file.contents, scanTerraformBlocks(file.contents, file.fileName).flatMap(block => {
			const address = block.labels.join('.');
			const id = block.kind === 'resource' ? imports.get(address) : undefined;
			return id ? [{ start: block.end, end: block.end, text: `\n\nimport {\n  to = ${address}\n  id = ${id}\n}` }] : [];
		})),
	}));
}

function withoutStateBlocks(text: string): string {
	return applyEdits(text, scanTerraformBlocks(text, 'pasted.tf').filter(block => STATE_ONLY.has(block.kind)).map(block => ({ start: block.start, end: block.end, text: '' })));
}

/** `provider` blocks and provider versions that the architecture does not have yet. Backends never come along. */
function addSettings(planned: readonly PlannedFile[], sources: readonly HclFile[], existing: readonly { readonly fileName: string; readonly blocks: readonly TerraformBlock[] }[], pasted: readonly TerraformBlock[], text: string): { files: PlannedFile[]; notes: string[] } {
	const files = new Map(planned.map(file => [file.fileName.toLowerCase(), file]));
	const notes: string[] = [];
	const current = (name: string): PlannedFile | undefined => {
		const found = files.get(name.toLowerCase()) ?? sources.find(file => file.fileName.toLowerCase() === name.toLowerCase());
		return found && { fileName: found.fileName, contents: found.contents, change: 'change' in found ? (found as PlannedFile).change : 'update' };
	};
	const put = (name: string, change: (contents: string) => string) => {
		const now = current(name) ?? { fileName: name, contents: '', change: 'create' as const };
		files.set(name.toLowerCase(), { ...now, contents: change(now.contents) });
	};
	const append = (name: string, block: string) => put(name, contents => (contents.trim() ? contents.replace(/\s+$/, '') + '\n\n' : '') + block + '\n');

	const key = (block: TerraformBlock) => block.labels[0] + '.' + (readAttributes(block.body).get('alias') ?? '').replace(/"/g, '');
	const configured = new Set(existing.flatMap(file => file.blocks).filter(block => block.kind === 'provider').map(key));
	for (const block of pasted.filter(item => item.kind === 'provider')) {
		if (configured.has(key(block))) {
			notes.push(`This architecture already has settings for the ${block.labels[0]} provider, so its own are used.`);
			continue;
		}
		append('providers.tf', text.slice(block.start, block.end));
	}

	const required = (block: TerraformBlock) => scanTerraformBlocks(block.body, block.file).filter(item => item.kind === 'required_providers');
	const known = new Set<string>();
	let home: string | undefined;
	for (const file of existing) {
		for (const block of file.blocks.filter(item => item.kind === 'terraform').flatMap(required)) {
			home = file.fileName;
			for (const name of readAttributes(block.body).keys()) { known.add(name); }
		}
	}
	const wanted = new Map<string, string>();
	for (const block of pasted.filter(item => item.kind === 'terraform')) {
		if (scanTerraformBlocks(block.body, block.file).some(item => item.kind === 'backend' || item.kind === 'cloud')) {
			notes.push('The backend is left out: this architecture keeps its own state.');
		}
		for (const [name, value] of required(block).flatMap(item => [...readAttributes(item.body)])) {
			if (!known.has(name)) { wanted.set(name, value); }
		}
	}
	if (wanted.size) {
		const lines = [...wanted].map(([name, value]) => `    ${name} = ${value.replace(/\n[ \t]*(?=\S)/g, (_gap, at: number, whole: string) => '\n' + (whole.slice(at).trim() === '}' ? '    ' : '      '))}`).join('\n');
		if (!home) {
			append('versions.tf', `terraform {\n  required_providers {\n${lines}\n  }\n}`);
		} else {
			put(home, contents => {
				// The braces are found again here, because the file may have gained lines above.
				const terraform = scanTerraformBlocks(contents, home).find(item => item.kind === 'terraform' && required(item).length)!;
				const open = contents.indexOf('{', contents.indexOf('required_providers', terraform.start));
				const close = matchingBrace(contents, open);
				const head = contents.slice(0, close).replace(/[ \t]*$/, '');
				return head + (head.endsWith('\n') ? '' : '\n') + lines + '\n  ' + contents.slice(close);
			});
		}
	}
	return { files: [...files.values()], notes };
}

/** References to things that are neither pasted nor here. Terraform would refuse them at the first plan. */
function missingReferences(files: readonly PlannedFile[], sources: readonly HclFile[]): string[] {
	const all = [...files, ...sources.filter(source => source.fileName.toLowerCase().endsWith('.tf') && !files.some(file => file.fileName.toLowerCase() === source.fileName.toLowerCase()))];
	const blocks = all.flatMap(file => scanTerraformBlocks(file.contents, file.fileName));
	const before = new Set(sources.flatMap(source => references(scanTerraformBlocks(source.contents, source.fileName))));
	const known = new Set(blocks.flatMap(block => block.kind === 'variable' ? ['var.' + block.labels[0]] : block.kind === 'locals' ? [...readAttributes(block.body).keys()].map(name => 'local.' + name) : block.kind === 'resource' ? [block.labels.join('.')] : block.kind === 'module' ? ['module.' + block.labels[0]] : block.kind === 'data' || block.kind === 'ephemeral' ? [block.kind + '.' + block.labels.join('.')] : []));
	const missing = [...new Set(references(blocks))].filter(name => !known.has(name) && !before.has(name));
	return missing.length ? [`Not declared here yet: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ` and ${missing.length - 8} more` : ''}. Add ${missing.length === 1 ? 'it' : 'them'} before you plan.`] : [];
}

function references(blocks: readonly TerraformBlock[]): string[] {
	return blocks.flatMap(block => {
		// Words inside quotes are not references, except between ${ and }.
		const code = block.body.replace(/"(?:[^"\\\n]|\\.)*"/g, literal => [...literal.matchAll(/\$\{([^}]*)\}/g)].map(match => ' ' + match[1] + ' ').join(' ') || '""');
		const plain = plainRanges(code);
		return [...code.matchAll(/(?<![\w.-])(?:(?:var|local|module)\.[A-Za-z_][\w-]*|(?:data\.|ephemeral\.)?(?:azurerm|azuread|azapi|awscc|aws|google|random|kubernetes|helm|tls|null)_[a-z0-9_]+\.[A-Za-z_][\w-]*)/g)]
			.filter(match => !plain.some(range => range.start <= match.index && match.index < range.end)).map(match => match[0]);
	});
}
