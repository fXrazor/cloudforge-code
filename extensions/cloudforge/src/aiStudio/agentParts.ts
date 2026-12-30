/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

// What CloudForge's own agents carry in every message, and what of it the person turned off. The engine's plugin reads
// the same file for each message (cloudforge-plugin/choices.ts), so a switch works without a restart.

export interface AgentChoices {
	readonly skillsOff: readonly string[];
	readonly toolsOff: readonly string[];
	/** Explicit opt-in allowing agents read-only metadata access to linked cloud accounts. */
	readonly allowLiveCloudRead?: boolean;
}

export interface AgentSkill { readonly name: string; readonly about: string; /** Its whole text. An agent reads it a section at a time. */ readonly tokens: number }

export interface Part { readonly name: string; readonly tokens: number }

/** What the engine says one message of a chat consists of. */
export interface Breakdown {
	readonly used: number;
	readonly measured: boolean;
	readonly limit: number;
	readonly full: number;
	readonly rules: readonly Part[];
	readonly tools: readonly Part[];
	readonly talk: readonly { readonly id: string; readonly tokens: number; readonly items: readonly Part[] }[];
}

/** The last chat that was measured, and the tools that were off in it. */
export interface Measured extends Breakdown { readonly off: readonly string[]; readonly model?: string }

export interface AgentParts {
	readonly choices: AgentChoices;
	readonly skills: readonly AgentSkill[];
	readonly last?: Measured;
}

export interface ToolGroup {
	readonly id: string;
	readonly name: string;
	readonly about: string;
	/** `chat`: in the chat and in CloudForge Agents. `agents`: only there. */
	readonly where: 'chat' | 'agents';
	/** Without these an agent cannot answer or build, so they have no switch. */
	readonly always?: boolean;
	/** Tool names with the size of their description, measured on 27 Dec 2026. A chat replaces them with its own numbers. */
	readonly tools: Readonly<Record<string, number>>;
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
	{ id: 'team', name: 'Other agents', about: 'The agent of the chat gives parts of the work to the Reviewer, the Writer and others, and you can name them with "@".', where: 'chat', tools: { cloudforge_ask_agents: 347 } },
	{ id: 'project', name: 'Whole projects', about: 'The agent writes the parts of a large project at the same time, and one request can make several separate designs.', where: 'chat', tools: { cloudforge_project: 703, cloudforge_new_architecture: 180 } },
	{ id: 'pages', name: 'Project pages', about: 'Writes pages about the design into the project\'s documentation.', where: 'chat', tools: { cloudforge_write_page: 330 } },
	{ id: 'keys', name: 'SSH keys', about: 'Has CloudForge make an SSH key for a machine. The agent gets the public half only.', where: 'chat', tools: { cloudforge_ssh_key: 260 } },
	{ id: 'comments', name: 'Comments and drawing changes', about: 'Pins comments on the canvas, answers yours there, and suggests changes to the drawing. Ask AI on an element needs this.', where: 'chat', tools: { cloudforge_comment: 374, cloudforge_comments: 150, cloudforge_canvas: 160 } },
	{ id: 'templates', name: 'Template Library', about: 'Finds a template and puts its files in as they are. Checked designs stay available for building without it.', where: 'chat', tools: { cloudforge_list_templates: 305, cloudforge_get_template: 151, cloudforge_scaffold_from_template: 202 } },
	{ id: 'docs', name: 'Official documentation', about: 'Looks things up in the documentation of the clouds and of Terraform.', where: 'chat', tools: { cloudforge_search_docs: 346, cloudforge_service_graph: 157 } },
	{ id: 'quiz', name: 'Quizzes', about: 'Writes practice questions about the design. The Quiz tab needs this.', where: 'chat', tools: { cloudforge_quiz: 407 } },
	{ id: 'steps', name: 'Step by step guidance', about: 'Takes an agent through a longer task, such as a review, a lab or an exam question.', where: 'chat', tools: { cloudforge_superpower: 369 } },
	{ id: 'versions', name: 'Provider versions', about: 'Checks provider versions and shows what an upgrade changes.', where: 'chat', tools: { cloudforge_preview_provider_upgrade: 186, cloudforge_inspect_dependencies: 115 } },
	{ id: 'review', name: 'Design review', about: 'Runs CloudForge\'s own rules over the design.', where: 'chat', tools: { cloudforge_review: 212 } },
	{ id: 'web', name: 'Web search', about: 'Searches the internet.', where: 'chat', tools: { websearch: 117, webfetch: 0 } },
	{ id: 'live', name: 'Live editing', about: 'Changes files and drawing directly while you watch, when you have live editing on.', where: 'agents', tools: { cloudforge_live_status: 168, cloudforge_live_claim: 183, cloudforge_live_read: 129, cloudforge_live_edit: 949, cloudforge_live_canvas: 411 } },
	{ id: 'learning', name: 'Starter designs and learning records', about: 'Starter designs, learning tasks, earlier suggestions and the list of all tools.', where: 'agents', tools: { cloudforge_get_topology_blueprint: 144, cloudforge_scaffold_topology: 193, cloudforge_prepare_learning_task: 260, cloudforge_list_proposals: 64, cloudforge_read_architecture_context: 92, cloudforge_get_guide: 115 } },
	{
		id: 'core', name: 'Reading and building', about: 'Reads your design, builds and changes it, and asks you when something is not clear.', where: 'chat', always: true,
		tools: {
			cloudforge_build: 850, cloudforge_explore: 340, question: 404, cloudforge_submit_proposal: 271, read: 254, cloudforge_search: 207, cloudforge_neighbors: 186, cloudforge_recall: 174, cloudforge_apply_change: 163,
			cloudforge_impact: 135, cloudforge_node: 128, cloudforge_skill: 121, cloudforge_knowledge: 195, cloudforge_explain_resource: 112, cloudforge_brief: 85, cloudforge_path: 76, structured_output: 65
		}
	}
];

/** The rules, the open folder, the date and the like. */
const RULES_USUAL = 2270;

const ALWAYS = new Set(TOOL_GROUPS.filter(group => group.always).flatMap(group => Object.keys(group.tools)));
const KNOWN = new Set(TOOL_GROUPS.flatMap(group => Object.keys(group.tools)));

/** The engine puts the name of the tool server in front of CloudForge's own tools. */
export function plainTool(name: string): string {
	return name.replace(/^cloudforge(?:-[a-z0-9-]+)?_(?=cloudforge_)/, '');
}

export function choicesFile(dataRoot: string): string { return path.join(dataRoot, 'agent-choices.json'); }

const names = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((name): name is string => typeof name === 'string' && /^[\w-]{1,80}$/.test(name)))] : [];

export async function readChoices(dataRoot: string): Promise<AgentChoices> {
	try {
		const value = JSON.parse(await readFile(choicesFile(dataRoot), 'utf8')) as Record<string, unknown>;
		return {
			skillsOff: names(value.skillsOff),
			toolsOff: names(value.toolsOff).filter(tool => !ALWAYS.has(tool)),
			...(value.allowLiveCloudRead === true ? { allowLiveCloudRead: true } : {})
		};
	} catch {
		return { skillsOff: [], toolsOff: [] };
	}
}

export async function setLiveCloudRead(dataRoot: string, allow: boolean): Promise<void> {
	const current = await readChoices(dataRoot);
	const next: AgentChoices = {
		skillsOff: current.skillsOff,
		toolsOff: current.toolsOff,
		...(allow ? { allowLiveCloudRead: true } : {})
	};
	await writeChoices(dataRoot, next);
}

export async function writeChoices(dataRoot: string, choices: AgentChoices): Promise<void> {
	await mkdir(dataRoot, { recursive: true });
	const next = `${choicesFile(dataRoot)}.${process.pid}.new`;
	await writeFile(next, JSON.stringify(choices, undefined, '\t'), 'utf8');
	await rename(next, choicesFile(dataRoot));
}

export interface AgentSwitch { readonly kind: 'skill' | 'tool'; readonly names: readonly string[]; readonly on: boolean }

export function parseAgentSwitch(raw: { readonly kind?: unknown; readonly names?: unknown; readonly on?: unknown }): AgentSwitch | undefined {
	const list = names(raw.names);
	return (raw.kind === 'skill' || raw.kind === 'tool') && typeof raw.on === 'boolean' && list.length && list.length <= 100 ? { kind: raw.kind, names: list, on: raw.on } : undefined;
}

export function withSwitch(choices: AgentChoices, change: AgentSwitch): AgentChoices {
	const next = (off: readonly string[]) => change.on ? off.filter(name => !change.names.includes(name)) : [...new Set([...off, ...change.names])].sort();
	return change.kind === 'skill' ? { ...choices, skillsOff: next(choices.skillsOff) } : { ...choices, toolsOff: next(choices.toolsOff).filter(tool => !ALWAYS.has(tool)) };
}

/** Every skill that came with CloudForge, whether it is on or off. */
export async function installedSkills(pluginDir: string): Promise<AgentSkill[]> {
	const folder = path.join(pluginDir, 'skills');
	const found = await Promise.all((await readdir(folder).catch(() => [] as string[])).map(async id => {
		const text = await readFile(path.join(folder, id, 'SKILL.md'), 'utf8').catch(() => '');
		const field = (key: string) => new RegExp(`^${key}:[ \\t]*(.+?)[ \\t]*\\r?$`, 'm').exec(text)?.[1].replace(/^(["'])(.*)\1$/, '$2');
		const name = field('name');
		return name ? [{ name, about: field('description') ?? '', tokens: Math.round(text.length / 4) }] : [];
	}));
	return found.flat().sort((a, b) => a.name.localeCompare(b.name));
}

export interface ToolRow { readonly name: string; readonly tokens: number; readonly on: boolean }
export interface GroupRow extends Omit<ToolGroup, 'tools'> { readonly tools: readonly ToolRow[]; readonly tokens: number; readonly on: boolean; readonly some: boolean }

/** Every tool with a switch, the ones that need the most room first. A tool CloudForge does not know yet is listed too. */
export function toolGroups(parts: AgentParts): GroupRow[] {
	const { choices, last } = parts;
	const sizes = new Map((last?.tools ?? []).map(tool => [plainTool(tool.name), tool.tokens]));
	const others = [...new Set([...sizes.keys(), ...choices.toolsOff])].filter(name => !KNOWN.has(name));
	const groups = others.length ? [...TOOL_GROUPS, { id: 'other', name: 'Other tools', about: 'Tools that came with the AI engine.', where: 'chat' as const, tools: Object.fromEntries(others.map(name => [name, 0])) }] : TOOL_GROUPS;
	return groups.map(group => {
		const tools = Object.entries(group.tools).map(([name, usual]) => ({ name, tokens: sizes.get(name) ?? usual, on: !choices.toolsOff.includes(name) }));
		const on = tools.filter(tool => tool.on);
		return { ...group, tools, tokens: tools.reduce((sum, tool) => sum + tool.tokens, 0), on: on.length === tools.length, some: on.length > 0 };
	}).sort((a, b) => Number(!!a.always) - Number(!!b.always) || (a.where === b.where ? b.tokens - a.tokens : a.where === 'chat' ? -1 : 1));
}

export interface TokenUse {
	readonly parts: readonly { readonly id: 'tools' | 'rules' | 'skills' | 'talk'; readonly name: string; readonly tokens: number }[];
	readonly total: number;
	readonly limit?: number;
	/** What the switches that are off keep out of every message in the chat. */
	readonly saved: number;
	/** No chat was measured yet. */
	readonly usual: boolean;
}

/** The next message of the chat as the switches are now. Without a chat: the usual sizes, and no conversation. */
export function tokenUse(parts: AgentParts): TokenUse {
	const { last, choices } = parts;
	const sizes = new Map(toolGroups(parts).filter(group => group.where === 'chat').flatMap(group => group.tools.map(tool => [tool.name, tool.tokens] as const)));
	const sum = (list: readonly Part[]) => list.reduce((total, part) => total + part.tokens, 0);
	const offered = last ? [...new Set([...last.tools.map(tool => plainTool(tool.name)), ...last.off])] : [...sizes.keys()];
	const size = (list: readonly string[]) => list.reduce((total, name) => total + (sizes.get(name) ?? 0), 0);
	const tools = size(offered.filter(name => !choices.toolsOff.includes(name)));
	const rules = last ? sum(last.rules) : RULES_USUAL;
	const skills = sum((last?.talk ?? []).flatMap(kind => kind.items).filter(item => ['cloudforge_skill', 'cloudforge_superpower'].includes(plainTool(item.name))));
	const talk = last ? Math.max(0, last.used - rules - sum(last.tools) - skills) : 0;
	const all = [
		{ id: 'tools' as const, name: 'Tools', tokens: tools },
		{ id: 'rules' as const, name: 'Rules for the agent', tokens: rules },
		{ id: 'skills' as const, name: 'Skills it has read', tokens: skills },
		{ id: 'talk' as const, name: 'Conversation', tokens: talk }
	];
	return { parts: all, total: all.reduce((total, part) => total + part.tokens, 0), limit: last?.limit, saved: size(offered.filter(name => choices.toolsOff.includes(name))), usual: !last };
}

const number = (value: number) => value.toLocaleString('en-GB');
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** `cloudforge_live_edit` as `live edit`. */
const readable = (name: string) => name.replace(/^cloudforge[-_]/, '').replace(/[-_]/g, ' ').replace(/\b(aws|vpc|gcp|mcp)\b/g, word => word.toUpperCase()).replace(/\b(azure|kubernetes)\b|^./g, word => word[0].toUpperCase() + word.slice(1));

/** "Skills and tokens" in the agent settings. */
export function renderAgentParts(parts: AgentParts): string {
	const use = tokenUse(parts);
	const groups = toolGroups(parts);
	const largest = Math.max(1, ...groups.map(group => group.tokens));
	const toggle = (kind: AgentSwitch['kind'], list: readonly string[], label: string, on: boolean, some = on) =>
		`<button type="button" class="switch" role="switch" aria-checked="${on ? 'true' : some ? 'mixed' : 'false'}" aria-label="${escape(label)}" data-action="agentSwitch" data-kind="${kind}" data-names="${escape(list.join(' '))}" data-on="${on ? 'false' : 'true'}"><span></span></button>`;
	const segments = use.parts.filter(part => part.tokens > 0);
	const share = (tokens: number) => `${Math.max(1, Math.round(tokens / Math.max(1, use.total) * 100))}%`;
	const optional = groups.filter(group => !group.always).flatMap(group => group.tools.map(tool => tool.name));
	const leanOffIds = new Set(['project', 'templates', 'quiz', 'steps', 'pages', 'versions', 'keys', 'web']);
	const leanOff = groups.filter(group => leanOffIds.has(group.id)).flatMap(group => group.tools.map(tool => tool.name));
	const groupRow = (group: GroupRow) => `<div class="part${group.some ? '' : ' off'}">
			<div class="part-what"><strong>${escape(group.name)}</strong><div class="meta">${escape(group.about)}</div>
				${group.tools.length > 1 ? `<details id="tools-${escape(group.id)}"><summary>${group.tools.length} tools</summary>${group.tools.map(tool => `<div class="part-tool"><span>${escape(readable(tool.name))}</span><span class="part-size">${tool.tokens ? number(tool.tokens) : ''}</span>${group.always ? '' : toggle('tool', [tool.name], readable(tool.name), tool.on)}</div>`).join('')}</details>` : ''}
			</div>
			<div class="part-bar" aria-hidden="true"><i style="width:${Math.round(group.tokens / largest * 100)}%"></i></div>
			<div class="part-size">${number(group.tokens)}</div>
			${group.always ? '<div class="part-always">Always on</div>' : toggle('tool', group.tools.map(tool => tool.name), group.name, group.on, group.some)}
		</div>`;
	const chat = groups.filter(group => group.where === 'chat'), agents = groups.filter(group => group.where === 'agents');
	return `<section class="entry use">
		<h3>What one message costs</h3>
		<p class="use-total"><b>${number(use.total)}</b> tokens go to the model with each message${use.limit ? `, ${Math.max(1, Math.round(use.total / use.limit * 100))}% of the ${number(use.limit)} it can hold` : ''}.</p>
		<div class="use-bar" role="img" aria-label="${escape(segments.map(part => `${part.name}: ${number(part.tokens)} tokens`).join(', '))}">${segments.map(part => `<i class="use-${part.id}" style="flex-grow:${part.tokens}" title="${escape(part.name)}: ${number(part.tokens)} tokens, ${share(part.tokens)}"></i>`).join('')}</div>
		<ul class="use-key">${use.parts.map(part => `<li><i class="use-${part.id}"></i>${escape(part.name)} <b>${number(part.tokens)}</b></li>`).join('')}</ul>
		<p class="meta">${use.usual ? 'These are the usual sizes. Your own numbers come after the first message in the chat.' : `From your last chat${parts.last?.model ? ` with ${escape(parts.last.model)}` : ''}, with the switches as they are now. The sizes of the parts are estimates.`}${use.saved ? ` <strong>Your switches save ${number(use.saved)} tokens in every message.</strong>` : ''}</p>
	</section>
	<section class="entry">
		<div class="entry-head"><div><h3>Tools</h3><div class="meta">The description of every tool that is on goes along with every message. A tool that is off costs nothing, and the agent cannot use it. Changes work from your next message.</div></div>
			<div class="row-actions-inline"><button type="button" class="ghost-btn" data-action="agentSwitch" data-kind="tool" data-names="${escape(leanOff.join(' '))}" data-on="false" title="Turns off heavy secondary tools (quizzes, templates, pages, SSH, versions) to cut prompt tokens and speed up replies">Fast mode</button><button type="button" class="ghost-btn" data-action="agentSwitch" data-kind="tool" data-names="${escape(optional.join(' '))}" data-on="false">Turn all off</button><button type="button" class="ghost-btn" data-action="agentSwitch" data-kind="tool" data-names="${escape(optional.join(' '))}" data-on="true">Turn all on</button></div></div>
		${chat.map(groupRow).join('')}
		<h4 class="part-head">Only in CloudForge Agents</h4>
		${agents.map(groupRow).join('')}
	</section>
	<section class="entry">
		<h3>Skills</h3>
		<div class="meta">A skill costs nothing until an agent reads it, and then only the section it needs. Turn off the ones you never want used. The size is that of the whole skill.</div>
		${parts.skills.length ? parts.skills.map(skill => {
			const on = !parts.choices.skillsOff.includes(skill.name);
			return `<div class="part skill${on ? '' : ' off'}"><div class="part-what"><strong>${escape(readable(skill.name))}</strong><div class="meta">${escape(skill.about)}</div></div><div class="part-size">${number(skill.tokens)}</div>${toggle('skill', [skill.name], readable(skill.name), on)}</div>`;
		}).join('') : '<p class="muted">The AI engine is not installed, so there are no skills to list.</p>'}
	</section>
	<p class="meta">These switches are for CloudForge's own agents, in the chat and in CloudForge Agents. Claude Code and Codex have settings of their own. A model on this computer gets a shorter list of tools by itself.</p>`;
}

/** Colours of the graph, checked for colour blindness on light and dark. */
export const AGENT_PARTS_STYLE = `
	.use { --use-tools: #338ced; --use-rules: #e76624; --use-skills: #00a888; --use-talk: #d28e05; }
	.vscode-light .use, .vscode-high-contrast-light .use { --use-tools: #257de0; --use-rules: #f47230; --use-skills: #00b894; --use-talk: #f2a600; }
	.use-tools { background: var(--use-tools); } .use-rules { background: var(--use-rules); } .use-skills { background: var(--use-skills); } .use-talk { background: var(--use-talk); }
	.use-total { margin: 8px 0 12px; } .use-total b { font-size: 26px; font-weight: 600; margin-right: 2px; }
	.use-bar { display: flex; gap: 2px; height: 18px; border-radius: 4px; overflow: hidden; }
	.use-bar i { flex: 1 1 0; min-width: 3px; } .use-bar i:hover { filter: brightness(1.12); }
	.use-key { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 10px 0; padding: 0; list-style: none; }
	.use-key li { display: flex; align-items: center; gap: 6px; } .use-key i { width: 10px; height: 10px; border-radius: 2px; }
	.part { display: grid; grid-template-columns: minmax(0, 1fr) 110px 52px 74px; align-items: start; gap: 12px; padding: 10px 0; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.15)); }
	.part.skill { grid-template-columns: minmax(0, 1fr) 52px 74px; }
	.entry-head + .part, .meta + .part { margin-top: 12px; }
	.part.off .part-what strong, .part.off .part-size { color: var(--vscode-descriptionForeground); font-weight: normal; } .part.off .part-bar i { opacity: .3; }
	.part-bar { margin-top: 5px; } .part-bar i { display: block; height: 8px; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--vscode-button-background); }
	.part-size { text-align: right; font-variant-numeric: tabular-nums; }
	.part-always { color: var(--vscode-descriptionForeground); font-size: 12px; text-align: right; }
	.part details { margin-top: 4px; } .part summary { cursor: pointer; width: fit-content; font-size: 12px; color: var(--vscode-descriptionForeground); }
	.part-tool { display: grid; grid-template-columns: minmax(0, 1fr) 52px 40px; gap: 12px; align-items: center; padding: 3px 0; max-width: 380px; }
	.part-head { margin: 18px 0 8px; font-size: 13px; }
	.switch { justify-self: end; width: 34px; height: 18px; padding: 2px; border: 1px solid var(--vscode-descriptionForeground); border-radius: 9px; background: transparent; cursor: pointer; }
	.switch span { display: block; width: 12px; height: 12px; border-radius: 6px; background: var(--vscode-descriptionForeground); }
	.switch[aria-checked="true"] { border-color: var(--vscode-button-background); background: var(--vscode-button-background); }
	.switch[aria-checked="true"] span { margin-left: 16px; background: var(--vscode-button-foreground); }
	.switch[aria-checked="mixed"] { border-color: var(--vscode-button-background); } .switch[aria-checked="mixed"] span { margin-left: 8px; background: var(--vscode-button-background); }
	.switch:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
	@media (max-width: 760px) { .part { grid-template-columns: minmax(0, 1fr) 52px 74px; } .part-bar { display: none; } }
`;
