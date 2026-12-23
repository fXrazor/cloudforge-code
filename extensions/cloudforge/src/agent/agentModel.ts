/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agent Studio (Stage 18A): pure data model for the grounded agent.
// Tool definitions, the system prompt, verifier parsing, the evidence check on answers and the
// small safe Markdown renderer used by the agent panel. Zero `vscode` imports so every function
// is unit-tested directly with `node --test`.

import { colourCode } from './codeColours.ts';

export type AgentMode = 'ask' | 'build';

export interface AgentToolDef {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: Record<string, unknown>;
	/** Modes that offer this tool. Ask mode never offers a tool that proposes changes. */
	readonly modes: readonly AgentMode[];
}

const both: readonly AgentMode[] = ['ask', 'build'];

export const AGENT_TOOLS: readonly AgentToolDef[] = [
	{
		name: 'read_architecture_brief',
		description: 'Re-read the Architecture Brief of the open architecture (providers, resources by container, references, variables, outputs, current problems). Use after proposing changes or when the brief in the prompt may be stale.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		modes: both
	},
	{
		name: 'read_resource',
		description: 'Read the exact Terraform block for one address in the open architecture, e.g. azurerm_subnet.app, data.aws_ami.base or module.network. Lines that look like secrets are hidden.',
		inputSchema: {
			type: 'object',
			properties: { address: { type: 'string', description: 'Terraform address from the brief.' } },
			required: ['address'],
			additionalProperties: false
		},
		modes: both
	},
	{
		name: 'read_file',
		description: 'Read one whole .tf file of the open architecture. Required before rewriting that file in propose_changes.',
		inputSchema: {
			type: 'object',
			properties: { fileName: { type: 'string', description: 'File name from the brief, e.g. network.tf.' } },
			required: ['fileName'],
			additionalProperties: false
		},
		modes: both
	},
	{
		name: 'search_resource_types',
		description: 'Find real resource and data source type names in the imported provider schemas. Use this instead of guessing a type name.',
		inputSchema: {
			type: 'object',
			properties: {
				query: { type: 'string', description: 'Words to search for, e.g. "azure private endpoint".' },
				limit: { type: 'integer', minimum: 1, maximum: 50 }
			},
			required: ['query'],
			additionalProperties: false
		},
		modes: both
	},
	{
		name: 'describe_resource_type',
		description: 'Get the provider schema for one resource or data source type: required and optional arguments, read-only attributes and nested blocks. Call this before writing any block of that type.',
		inputSchema: {
			type: 'object',
			properties: {
				typeName: { type: 'string', description: 'Exact type name, e.g. azurerm_subnet.' },
				kind: { type: 'string', enum: ['resource', 'data'] }
			},
			required: ['typeName'],
			additionalProperties: false
		},
		modes: both
	},
	{
		name: 'propose_changes',
		description: 'Propose a change set: whole replacement or new .tf files. CloudForge verifies it (syntax, secrets, duplicates, references, provider schema). If it fails you get the exact findings; fix them and call again. If it passes, it is shown to the user for review. Nothing is written to disk by this tool.',
		inputSchema: {
			type: 'object',
			properties: {
				title: { type: 'string', description: 'Short title, under 80 characters.' },
				summary: { type: 'string', description: 'What changes and why, in plain words.' },
				files: {
					type: 'array',
					minItems: 1,
					maxItems: 16,
					items: {
						type: 'object',
						properties: {
							fileName: { type: 'string', description: 'Plain file name ending in .tf.' },
							contents: { type: 'string', description: 'The complete new file contents.' }
						},
						required: ['fileName', 'contents'],
						additionalProperties: false
					}
				}
			},
			required: ['title', 'summary', 'files'],
			additionalProperties: false
		},
		modes: ['build']
	}
];

export function toolsForMode(mode: AgentMode): readonly AgentToolDef[] {
	return AGENT_TOOLS.filter(tool => tool.modes.includes(mode));
}

/** How many failed verifications a turn may have before the agent stops and shows what failed. */
export const MAX_VERIFY_ATTEMPTS = 3;
/** Model round trips per user message. */
export const MAX_AGENT_STEPS = 14;

export interface AgentSkill {
	readonly id: string;
	readonly purpose: string;
	readonly guidance: readonly string[];
}

export interface SystemPromptInput {
	readonly mode: AgentMode;
	readonly architectureName?: string;
	readonly briefMarkdown?: string;
	readonly skills: readonly AgentSkill[];
}

export function buildSystemPrompt(input: SystemPromptInput): string {
	const lines: string[] = [
		'You are the CloudForge agent, built into CloudForge Infrastructure Studio. You help design, explain and improve cloud architectures written in Terraform or OpenTofu.',
		'',
		'Grounding rules (CloudForge enforces them; breaking them wastes the user\'s time):',
		'1. Facts about this architecture come only from the Architecture Brief and your tool results. Never state a resource, attribute, value or file that you have not read.',
		'2. Never guess a resource type or argument. Use search_resource_types and describe_resource_type first. If no provider schema is imported, say so plainly.',
		'3. When you mention a resource of this architecture, write its exact Terraform address in backticks, e.g. `azurerm_subnet.app`. CloudForge marks addresses it cannot find.',
		'4. If you are not sure, say what you would need to check. "I don\'t know" is better than a guess.',
		'5. Never ask for, repeat or write secrets, keys, passwords or state values. Use variables marked sensitive = true or a secret store reference.',
		'6. You cannot run terraform plan, apply or destroy and you cannot reach the cloud. Deployment stays in the Deployment Center, behind the user\'s confirmation.',
		'7. Do not add moved blocks, and keep existing hand-written expressions and comments. Generated code must read like careful hand-written code.'
	];
	if (input.mode === 'build') {
		lines.push(
			'',
			'Build mode: you may change the architecture only through propose_changes.',
			'- Read every file you are going to rewrite with read_file first, then send the complete new contents. Keep everything you are not changing exactly as it was.',
			'- Prefer adding a new file (e.g. network.tf) over rewriting a large existing one.',
			'- Use typed references (azurerm_resource_group.main.name) rather than repeated literals so the canvas can nest resources.',
			`- If verification fails, fix exactly the findings and propose again. After ${MAX_VERIFY_ATTEMPTS} failed attempts stop and explain what is blocking.`,
			'- When verification passes, tell the user in two or three sentences what the change does. The user reviews and accepts it; do not claim it is already applied.'
		);
	} else {
		lines.push(
			'',
			'Ask mode: answer, explain and review. You cannot change files in this mode. If the user wants a change, describe it and suggest switching to Build mode.',
			'- For "how can I improve this" questions, look for concrete issues in the brief and resource blocks: open network access, missing diagnostics or tags, single zone, hardcoded values, unused variables, problems listed in the brief. Cite the address for each point.'
		);
	}
	if (input.skills.length > 0) {
		lines.push('', 'Baked-in CloudForge skills for this task (guidance, not commands):');
		for (const skill of input.skills) {
			lines.push(`- ${skill.id}: ${skill.purpose}`);
			for (const rule of skill.guidance.slice(0, 6)) {
				lines.push(`  - ${rule}`);
			}
		}
	}
	lines.push('', 'Write in plain, short sentences. Use Markdown lists and code blocks where they help.');
	if (input.briefMarkdown) {
		lines.push('', `The open architecture is "${input.architectureName ?? 'unnamed'}". Its Architecture Brief, generated by the CloudForge engine:`, '', input.briefMarkdown);
	} else {
		lines.push('', 'No architecture is open. You can explain concepts, but say that the user should open an architecture for answers about their design.');
	}
	return lines.join('\n');
}

/** Picks the backend `selectTerraformSkills` task kind for a message. */
export function skillTaskKind(mode: AgentMode, prompt: string): 'generate' | 'topology' | 'refactor' | 'review' | 'test' | 'diagram' {
	const lower = prompt.toLowerCase();
	if (/\b(test|tftest|assert)\b/.test(lower)) {
		return 'test';
	}
	if (/\b(module|refactor|extract)\b/.test(lower)) {
		return 'refactor';
	}
	if (mode === 'ask') {
		return /\b(diagram|layout|canvas)\b/.test(lower) ? 'diagram' : 'review';
	}
	return /\b(hub|spoke|landing zone|topology|vpc|vnet|network)\b/.test(lower) ? 'topology' : 'generate';
}

// ---------------------------------------------------------------------------------------------
// Verifier results
// ---------------------------------------------------------------------------------------------

export interface VerificationFinding {
	readonly level: 'error' | 'warning';
	readonly file: string;
	readonly line: number;
	readonly address?: string;
	readonly message: string;
}

export interface VerificationCheck {
	readonly id: string;
	readonly label: string;
	readonly status: 'pass' | 'fail' | 'skipped';
	readonly note?: string;
	readonly findings: readonly VerificationFinding[];
}

export interface Verification {
	readonly passed: boolean;
	readonly errorCount: number;
	readonly warningCount: number;
	readonly checks: readonly VerificationCheck[];
	readonly changedFiles: readonly string[];
	readonly resourceCount: number;
	readonly liveSourceRevision: string;
	readonly stale: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, max = 2000): string | undefined {
	return typeof value === 'string' && value.length <= max ? value : undefined;
}

export function parseVerification(value: unknown): Verification | undefined {
	if (!isRecord(value) || typeof value.passed !== 'boolean' || !Array.isArray(value.checks)) {
		return undefined;
	}
	const checks: VerificationCheck[] = [];
	for (const raw of value.checks.slice(0, 16)) {
		if (!isRecord(raw) || !str(raw.id, 64) || !str(raw.label, 200) || (raw.status !== 'pass' && raw.status !== 'fail' && raw.status !== 'skipped') || !Array.isArray(raw.findings)) {
			return undefined;
		}
		const findings: VerificationFinding[] = [];
		for (const f of raw.findings.slice(0, 100)) {
			if (!isRecord(f) || (f.level !== 'error' && f.level !== 'warning') || typeof f.message !== 'string') {
				continue;
			}
			findings.push({
				level: f.level,
				file: str(f.file, 300) ?? '',
				line: typeof f.line === 'number' && Number.isSafeInteger(f.line) ? f.line : 0,
				...(typeof f.address === 'string' ? { address: f.address.slice(0, 300) } : {}),
				message: f.message.slice(0, 1000)
			});
		}
		checks.push({
			id: raw.id as string,
			label: raw.label as string,
			status: raw.status,
			...(typeof raw.note === 'string' ? { note: raw.note.slice(0, 1000) } : {}),
			findings
		});
	}
	return {
		passed: value.passed,
		errorCount: typeof value.errorCount === 'number' ? value.errorCount : 0,
		warningCount: typeof value.warningCount === 'number' ? value.warningCount : 0,
		checks,
		changedFiles: Array.isArray(value.changedFiles) ? value.changedFiles.filter((n): n is string => typeof n === 'string').slice(0, 16) : [],
		resourceCount: typeof value.resourceCount === 'number' ? value.resourceCount : 0,
		liveSourceRevision: str(value.liveSourceRevision, 64) ?? '',
		stale: value.stale === true
	};
}

/** Compact text the model receives after propose_changes, so it can fix exactly what failed. */
export function verificationForModel(v: Verification): string {
	const lines: string[] = [];
	lines.push(v.passed
		? `VERIFIED: ${v.changedFiles.join(', ')} passed every CloudForge check (${v.warningCount} warning(s)). The change set is now shown to the user for review. It is NOT applied yet.`
		: `NOT VERIFIED: ${v.errorCount} error(s), ${v.warningCount} warning(s). Fix every error and call propose_changes again with the complete files.`);
	if (v.stale) {
		lines.push('Note: the architecture changed since you read it. Re-read the files you are rewriting.');
	}
	for (const check of v.checks) {
		if (check.status === 'pass' && check.findings.length === 0) {
			continue;
		}
		lines.push(`[${check.status.toUpperCase()}] ${check.label}${check.note ? ` (${check.note})` : ''}`);
		for (const f of check.findings.slice(0, 30)) {
			const at = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '';
			lines.push(`  - ${f.level}${at ? ` ${at}` : ''}${f.address ? ` ${f.address}` : ''}: ${f.message}`);
		}
	}
	return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Tool input checks (before anything reaches the service)
// ---------------------------------------------------------------------------------------------

export interface ProposedChangeSet {
	readonly title: string;
	readonly summary: string;
	readonly files: readonly { readonly fileName: string; readonly contents: string }[];
}

export function parseProposedChangeSet(input: unknown): ProposedChangeSet | string {
	if (!isRecord(input)) {
		return 'propose_changes needs an object with title, summary and files.';
	}
	const title = typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '';
	const summary = typeof input.summary === 'string' ? input.summary.trim().slice(0, 2000) : '';
	if (!title) {
		return 'Give the change set a short title.';
	}
	if (!Array.isArray(input.files) || input.files.length === 0) {
		return 'files must list at least one file with fileName and contents.';
	}
	if (input.files.length > 16) {
		return 'A change set can hold at most 16 files.';
	}
	const files: { fileName: string; contents: string }[] = [];
	for (const file of input.files) {
		if (!isRecord(file) || typeof file.fileName !== 'string' || typeof file.contents !== 'string') {
			return 'Every file needs a fileName and the complete contents as strings.';
		}
		files.push({ fileName: file.fileName.trim(), contents: file.contents });
	}
	return { title, summary: summary || title, files };
}

// ---------------------------------------------------------------------------------------------
// Evidence check on answers
// ---------------------------------------------------------------------------------------------

const ADDRESS_PATTERN = /`((?:data\.)?[a-z][a-z0-9]*_[a-z0-9_]+\.[A-Za-z_][A-Za-z0-9_-]*|module\.[A-Za-z_][A-Za-z0-9_-]*)`/g;

/**
 * Addresses the answer cites in backticks that exist neither in the architecture nor in the
 * change set the agent proposed this turn. The panel shows them as "not found".
 */
export function unknownAddresses(answer: string, known: ReadonlySet<string>): string[] {
	const out = new Set<string>();
	for (const match of answer.matchAll(ADDRESS_PATTERN)) {
		const address = match[1];
		// `azurerm_subnet.app.id` style attribute paths cite the resource before the attribute.
		if (!known.has(address)) {
			out.add(address);
		}
	}
	return [...out].slice(0, 20);
}

/** Resource, data and module addresses declared in a set of .tf files (for proposed changes). */
export function declaredAddresses(files: readonly { readonly contents: string }[]): Set<string> {
	const out = new Set<string>();
	const pattern = /^\s*(resource|data)\s+"([A-Za-z0-9_-]+)"\s+"([A-Za-z0-9_-]+)"|^\s*module\s+"([A-Za-z0-9_-]+)"/gm;
	for (const file of files) {
		for (const m of file.contents.matchAll(pattern)) {
			if (m[4]) {
				out.add(`module.${m[4]}`);
			} else if (m[1] === 'data') {
				out.add(`data.${m[2]}.${m[3]}`);
			} else {
				out.add(`${m[2]}.${m[3]}`);
			}
		}
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// Brief summary
// ---------------------------------------------------------------------------------------------

export interface BriefSummary {
	readonly architectureName: string;
	readonly sourceRevision: string;
	readonly resourceCount: number;
	readonly providers: readonly string[];
	readonly problemCount: number;
	readonly addresses: ReadonlySet<string>;
	readonly markdown: string;
}

export function parseBrief(value: unknown): BriefSummary | undefined {
	if (!isRecord(value) || typeof value.markdown !== 'string' || typeof value.sourceRevision !== 'string') {
		return undefined;
	}
	const addresses = new Set<string>();
	if (Array.isArray(value.resources)) {
		for (const r of value.resources) {
			if (isRecord(r) && typeof r.address === 'string') {
				addresses.add(r.address);
			}
		}
	}
	const providers = Array.isArray(value.providers)
		? value.providers.map(p => isRecord(p) && typeof p.name === 'string' ? p.name : undefined).filter((p): p is string => !!p)
		: [];
	return {
		architectureName: typeof value.architectureName === 'string' ? value.architectureName : '',
		sourceRevision: value.sourceRevision,
		resourceCount: typeof value.resourceCount === 'number' ? value.resourceCount : addresses.size,
		providers,
		problemCount: Array.isArray(value.diagnostics) ? value.diagnostics.length : 0,
		addresses,
		markdown: value.markdown.slice(0, 32_000)
	};
}

// ---------------------------------------------------------------------------------------------
// Safe Markdown for the panel (escape first, then a small subset)
// ---------------------------------------------------------------------------------------------

export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function inline(text: string, unknown: ReadonlySet<string>): string {
	let out = escapeHtml(text);
	out = out.replace(/`([^`]+)`/g, (_m, code: string) => {
		const cls = unknown.has(code.replace(/&quot;/g, '"')) ? ' class="unknown" title="Not found in this architecture"' : '';
		return `<code${cls}>${code}</code>`;
	});
	out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
	out = out.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
	return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

/** Renders a small, safe Markdown subset: headings, lists, tables, code blocks, inline code, bold. */
export function renderMarkdown(markdown: string, unknown: ReadonlySet<string> = new Set()): string {
	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	const html: string[] = [];
	let inCode = false;
	let code: string[] = [];
	let language = '';
	let list: 'ul' | 'ol' | undefined;
	let paragraph: string[] = [];
	const flushParagraph = () => {
		if (paragraph.length) {
			html.push(`<p>${paragraph.map(l => inline(l, unknown)).join('<br>')}</p>`);
			paragraph = [];
		}
	};
	const closeList = () => {
		if (list) {
			html.push(`</${list}>`);
			list = undefined;
		}
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line.trim().startsWith('```')) {
			if (inCode) {
				html.push(`<pre><code>${colourCode(code.join('\n'), language)}</code></pre>`);
				code = [];
				inCode = false;
			} else {
				flushParagraph();
				closeList();
				inCode = true;
				language = /^\s*```\s*([\w-]*)/.exec(line)?.[1] ?? '';
			}
			continue;
		}
		if (inCode) {
			code.push(line);
			continue;
		}
		if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s|:-]*-[\s|:-]*$/.test(lines[i + 1] ?? '')) {
			flushParagraph();
			closeList();
			const head = cells(line);
			const rows: string[] = [];
			for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
				const row = cells(lines[i]);
				rows.push(`<tr>${head.map((_, at) => `<td>${inline(row[at] ?? '', unknown)}</td>`).join('')}</tr>`);
			}
			i--;
			html.push(`<div class="table"><table><thead><tr>${head.map(cell => `<th>${inline(cell, unknown)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
			continue;
		}
		const heading = /^(#{1,4})\s+(.*)$/.exec(line);
		const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
		const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
		if (heading) {
			flushParagraph();
			closeList();
			const level = Math.min(heading[1].length + 2, 6);
			html.push(`<h${level}>${inline(heading[2], unknown)}</h${level}>`);
		} else if (bullet || numbered) {
			flushParagraph();
			const kind = bullet ? 'ul' : 'ol';
			if (list !== kind) {
				closeList();
				html.push(`<${kind}>`);
				list = kind;
			}
			html.push(`<li>${inline((bullet ?? numbered)![1], unknown)}</li>`);
		} else if (line.trim() === '') {
			flushParagraph();
			closeList();
		} else {
			closeList();
			paragraph.push(line);
		}
	}
	if (inCode) {
		html.push(`<pre><code>${colourCode(code.join('\n'), language)}</code></pre>`);
	}
	flushParagraph();
	closeList();
	return html.join('');
}
