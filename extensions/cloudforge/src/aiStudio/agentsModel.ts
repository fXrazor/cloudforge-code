/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agents: the pure parts. The window shows Orca's interface (MIT, Lovecast Inc.) from the server
// CloudForge ships in `cloudforge-agents`, with CloudForge's own agent engine as one of its agents.

import * as path from 'node:path';
import { BRIDGE_PROVIDER_ID, bridgeProviderConfig, type BridgeModel } from './aiStudioModel.ts';
import type { AgentCanvasCall, CanvasAgentMark, CanvasAgentPlayer } from '../canvas/protocol.ts';

export interface AgentsLayout {
	readonly dir: string;
	/** The Node.js the server was built with. It refuses to start on another one. */
	readonly node: string;
	readonly server: string;
	readonly web: string;
}

/** Folders to look in, first match wins: the setting, then the copy CloudForge ships in its app folder. */
export function agentsCandidates(setting: string | undefined, appRoot: string): string[] {
	const trimmed = setting?.trim();
	return [...(trimmed ? [trimmed] : []), path.join(appRoot, 'cloudforge-agents')];
}

/** `runtimes` is what the `runtimes` folder holds: one `node-<sha256>` folder per shipped runtime. */
export function agentsLayout(dir: string, platform: NodeJS.Platform, runtimes: readonly string[]): AgentsLayout | undefined {
	const runtime = runtimes.find(name => /^node-[0-9a-f]{64}$/.test(name));
	return runtime ? {
		dir,
		node: path.join(dir, 'runtimes', runtime, ...(platform === 'win32' ? ['node.exe'] : ['bin', 'node'])),
		server: path.join(dir, 'orcad', 'orcad.js'),
		web: path.join(dir, 'web')
	} : undefined;
}

/** Loopback only. `port` is the one used last time, so the interface keeps its own settings; 0 takes any free one. */
export function serverArgs(layout: AgentsLayout, port: number): string[] {
	return [layout.server, '--json', '--bind', '127.0.0.1', '--refuse-public', '--port', String(port), '--web-client-root', layout.web];
}

const OWN_VARIABLES = /^(CLOUDFORGE_|ELECTRON_|VSCODE_|ORCA_|OPENCODE_)/i;
/** Sign-ins kept for Terraform and the cloud command lines. An agent has no use for them here. */
const CLOUD_CREDENTIALS = /^(AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|WEB_IDENTITY_TOKEN_FILE|CONTAINER_)|ARM_|AZURE_(CLIENT_|TENANT_ID|USERNAME|PASSWORD|FEDERATED_)|GOOGLE_(CREDENTIALS|APPLICATION_CREDENTIALS|OAUTH_ACCESS_TOKEN)|CLOUDSDK_AUTH_|TF_VAR_|TF_TOKEN_|VAULT_TOKEN|OCI_|TF_CLI_ARGS)/i;

/** CloudForge's own switches and cloud sign-ins never reach the server, because every agent inherits what it has. */
export function serverEnvironment(base: NodeJS.ProcessEnv, dataDir: string): NodeJS.ProcessEnv {
	const kept = Object.entries(base).filter(([name]) => !OWN_VARIABLES.test(name) && !CLOUD_CREDENTIALS.test(name));
	return {
		...Object.fromEntries(kept),
		ORCA_USER_DATA: dataDir,
		ORCA_BACKGROUND_LAUNCH: '1',
		// Closing our end of the channel stops the server cleanly, also when CloudForge itself goes away.
		ORCA_BUNDLED_LAUNCHER_CHANNEL: '1',
		// Without this Orca keeps agents working in the background after the app that shows them has closed.
		ORCAD_END_TERMINALS_ON_STOP: '1',
		ORCA_TELEMETRY_DISABLED: '1',
		DO_NOT_TRACK: '1'
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** An address in the server's own answer, only when it is this computer. */
export function loopbackUrl(value: unknown): string | undefined {
	if (typeof value !== 'string' || value.length > 8192) { return undefined; }
	try {
		const url = new URL(value);
		return url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port ? value : undefined;
	} catch {
		return undefined;
	}
}

/** The first line the server prints once it accepts connections. Other lines are not for us. */
export function parseReady(line: string): { readonly url: string; readonly port: number } | undefined {
	if (!line.startsWith('{')) { return undefined; }
	try {
		const value: unknown = JSON.parse(line);
		const pairing = isRecord(value) && value.type === 'orca_server_ready' && isRecord(value.pairing) ? value.pairing : undefined;
		const url = loopbackUrl(pairing?.webClientUrl);
		return url ? { url, port: Number(new URL(url).port) } : undefined;
	} catch {
		return undefined;
	}
}

export interface Runtime {
	/** The local pipe or socket. */
	readonly endpoint: string;
	readonly authToken: string;
	readonly pid: number;
	/** Where the interface connects, such as `ws://127.0.0.1:40841`. */
	readonly address: string;
}

/** `orca-runtime.json`, which the server writes for programs of the same user: its local pipe and key. */
export function parseRuntime(value: unknown): Runtime | undefined {
	if (!isRecord(value) || typeof value.authToken !== 'string' || typeof value.pid !== 'number' || !Array.isArray(value.transports)) { return undefined; }
	const local = value.transports.find(t => isRecord(t) && t.kind !== 'websocket' && typeof t.endpoint === 'string') as { endpoint: string } | undefined;
	const address = value.transports.find(t => isRecord(t) && t.kind === 'websocket' && typeof t.endpoint === 'string' && /^ws:\/\/127\.0\.0\.1:\d+$/.test(t.endpoint)) as { endpoint: string } | undefined;
	return local && address ? { endpoint: local.endpoint, authToken: value.authToken, pid: value.pid, address: address.endpoint } : undefined;
}

// ---------------------------------------------------------------------------------------------
// CloudForge Agent as one of the agents

/** Orca knows the OpenCode 2 agent by its file name, so our engine is offered under that name. */
export function agentLink(dataRoot: string, platform: NodeJS.Platform): string {
	return path.join(dataRoot, 'bin', platform === 'win32' ? 'opencode2.exe' : 'opencode2');
}

/** Which engine file the link points at. A new build has another size or date, and the link is made again. */
export function engineStamp(stat: { readonly size: number; readonly mtimeMs: number }): string {
	return `${stat.size}:${Math.round(stat.mtimeMs)}`;
}

/** Engine config for CloudForge Agent in the CloudForge Agents window: the engine's own rules, our plugin and the connected models. */
export function agentConfig(input: {
	readonly rules: Record<string, unknown>;
	readonly plugin: string;
	readonly scopesFile: string;
	/** The skills and tools the person turned off. */
	readonly choicesFile: string;
	/** Folder with the agents the person added. */
	readonly ownAgents: string;
	readonly baseURL: string;
	readonly keyFile: string;
	readonly models: readonly BridgeModel[];
	/** Signed-in subscriptions the engine may use besides CloudForge's own models. */
	readonly subscriptions: readonly string[];
	/** `provider/model` of the chat, so a new agent starts with the model the user already chose. */
	readonly model?: string;
	/** Optional faster model for parallel Builder / helper subagents. */
	readonly helperModel?: { readonly providerID: string; readonly id: string };
}): Record<string, unknown> {
	const providers = bridgeProviderConfig(input.baseURL, input.models) as Record<string, { env?: unknown; settings: Record<string, unknown> }>;
	for (const provider of Object.values(providers)) {
		// The key is read from a private file. In the environment every agent could print it into a transcript.
		delete provider.env;
		provider.settings = { ...provider.settings, apiKey: `{file:${input.keyFile}}` };
	}
	// The engine finds credentials by itself, such as AWS keys kept for Terraform. Prompts must never go there by surprise.
	const use = (resource: string, effect: 'allow' | 'deny') => ({ action: 'provider.use', resource, effect });
	const allowed = [BRIDGE_PROVIDER_ID, ...input.subscriptions];
	return {
		...input.rules,
		policies: [...(Array.isArray(input.rules.policies) ? input.rules.policies : []), use('*', 'deny'), ...allowed.map(id => use(id, 'allow'))],
		default_agent: 'architect',
		...(input.model && allowed.includes(input.model.split('/')[0]) ? { model: input.model } : {}),
		plugins: [{ package: input.plugin, options: { scopesFile: input.scopesFile, choicesFile: input.choicesFile, agentDirs: [input.ownAgents], ...(input.helperModel && allowed.includes(input.helperModel.providerID) ? { helperModel: input.helperModel } : {}), door: { url: `${input.baseURL}/direct`, keyFile: input.keyFile } } }],
		...(input.models.length ? { providers } : {})
	};
}

export interface RpcCall { readonly method: string; readonly params: Record<string, unknown> }

/** CloudForge Agent, by the name Orca has for its engine. */
const AGENT = 'opencode2';

/** What CloudForge Agent needs each time the server starts: its command, and folders apart from any other OpenCode. */
export function agentCalls(link: string, configFile: string, dataRoot: string, extraEnv: Readonly<Record<string, string>> = {}): RpcCall[] {
	const environment: Record<string, string> = {
		...extraEnv,
		// The chat's sign-ins and conversations are here too. Orca writes a status plugin into the config folder, so that one is apart.
		XDG_DATA_HOME: path.join(dataRoot, 'data'),
		XDG_CACHE_HOME: path.join(dataRoot, 'cache'),
		XDG_CONFIG_HOME: path.join(dataRoot, 'agents-setup', 'config'),
		XDG_STATE_HOME: path.join(dataRoot, 'agents-setup', 'state'),
		OPENCODE_CONFIG: configFile,
		// CloudForge's service leaves its rules out for an agent with this name, which has them already.
		OPENCODE_CLIENT: 'cloudforge',
		OPENCODE_DISABLE_AUTOUPDATE: '1',
		OPENCODE_DISABLE_MODELS_FETCH: '1',
		OPENCODE_DISABLE_FREE_MODELS: '1',
		OPENCODE_DISABLE_CLAUDE_CODE: '1',
		// A person's own skills for other tools: a hundred of them make each message several times as long, and a small model slow.
		OPENCODE_DISABLE_AGENTS_SKILLS: '1',
		OPENCODE_DISABLE_PROJECT_CONFIG: '1'
	};
	const mutate = (params: Record<string, unknown>): RpcCall => ({ method: 'settings.mutateAgentLaunch', params });
	return [
		mutate({ type: 'command', agent: AGENT, value: `"${link}" --standalone` }),
		...Object.entries(environment).map(([name, value]) => mutate({ type: 'environment-set', agent: AGENT, name, value }))
	];
}

/** Each list is applied once. Afterwards these are the user's own choices in CloudForge Agents's settings. */
export const FIRST_START_CALLS: Readonly<Record<string, readonly RpcCall[]>> = {
	'first-start': [
		// Orca starts agents with full access. Here they ask before they run a command or change a file.
		{ method: 'settings.mutateAgentLaunch', params: { type: 'permission', choice: 'ask' } },
		{ method: 'settings.mutateAgentLaunch', params: { type: 'default', agent: AGENT } },
		{ method: 'settings.update', params: { botsEnabled: false } }
	],
	'opens-chats': [{ method: 'settings.update', params: { agentDefaultSurface: 'chat' } }]
};

/** Between 28 December 2026 and 1 January 2027 CloudForge gave the OpenCode a person installed this chat file of its own. */
const SEPARATE_CHATS = 'opencode-cloudforge.db';

/**
 * Takes that file away again. OpenCode 2 keeps its sign-ins in the same file as its chats, so with another file it had no
 * account and no models here. And its background server is shared: started from here, it also answered the person's own
 * OpenCode, which then looked signed out too. A file the person chose themselves stays.
 */
export function ownSignIns(settings: unknown): RpcCall[] {
	const all = isRecord(settings) && isRecord(settings.settings) ? settings.settings : settings;
	const environments = isRecord(all) && isRecord(all.agentDefaultEnv) ? all.agentDefaultEnv : {};
	const own = isRecord(environments.opencode) ? environments.opencode : {};
	return Object.entries(own).filter(([name, value]) => name.toUpperCase() === 'OPENCODE_DB' && value === SEPARATE_CHATS)
		.map(([name]) => ({ method: 'settings.mutateAgentLaunch', params: { type: 'environment-remove', agent: 'opencode', name } }));
}

export type AgentQuickTask = 'review' | 'fixIssues' | 'tidyCanvas' | 'organizeFiles' | 'architectureTeam' | 'selectedBlock';

export interface AgentChoice {
	readonly id: string;
	readonly label: string;
}

export interface AgentQuickTaskContext {
	readonly architecture?: string;
	readonly selected?: string;
	/** Rich selection summary (type, file:line, connected neighbours) for Turn-1 context handoff. */
	readonly selectionSummary?: string;
	readonly issueCount?: number;
	/** Optional agent override (defaults to CloudForge Agent `opencode2`). */
	readonly agent?: string;
}

/** Builds a native Orca `agent.launch` call for a one-click CloudForge Agents task on the open architecture. */
export function agentTaskLaunch(worktree: string, task: AgentQuickTask, context: AgentQuickTaskContext = {}): RpcCall | undefined {
	const name = context.architecture?.trim() || 'this architecture';
	const agent = context.agent?.trim() || AGENT;
	let text: string;
	let delivery: 'submit' | 'draft' = 'submit';
	switch (task) {
		case 'selectedBlock': {
			const target = context.selected?.trim();
			if (!target) { return undefined; }
			const detail = context.selectionSummary?.trim();
			text = detail ? `Working on ${detail} in ${name}: ` : `Working on ${target} in ${name}: `;
			delivery = 'draft';
			break;
		}
		case 'fixIssues': {
			const many = context.issueCount && context.issueCount > 0 ? ` (${context.issueCount} reported)` : '';
			text = `Inspect the current validation issues and warnings in ${name}${many} with cloudforge_review and cloudforge_explore, explain what needs fixing, and fix them cleanly with cloudforge_live_edit if live editing is on, or one cloudforge_build call otherwise.`;
			break;
		}
		case 'tidyCanvas':
			text = `Call cloudforge_live_canvas with op "look" to inspect ${name}'s layout, overlaps, and crossed lines. Summarize what can be improved, and if live editing is on, apply layout.suggestedEdits in one edit call (pass show: true if items are off-screen) until remainingHardToRead is 0.`;
			break;
		case 'organizeFiles':
			text = `Inspect how Terraform blocks are organized across files in ${name} with cloudforge_live_read or cloudforge_explore. If live editing is on, move blocks cleanly into topic files (network.tf, security.tf, compute.tf, data.tf, monitoring.tf, modules.tf) using cloudforge_live_edit with op "move" and pass release: true when done. If live editing is off, list the recommended file split and wait for approval.`;
			break;
		case 'architectureTeam':
			text = `Coordinate an Architecture Team run on ${name}: (1) inspect the current design with cloudforge_explore and active governance rules with cloudforge_policies; (2) run Reviewer (cloudforge_review + cloudforge_policies) for security, reliability, and policy compliance; (3) run Writer to document or update the architecture's flow diagram and runbook; (4) apply approved fixes cleanly and tidy the canvas with cloudforge_live_canvas if live editing is on.`;
			break;
		case 'review':
			text = `Review ${name} for security risks, reliability gaps, and cost waste using cloudforge_review and cloudforge_explore. Give concrete, prioritized findings with exact Terraform addresses.`;
			break;
	}
	return {
		method: 'agent.launch',
		params: {
			agent,
			target: { kind: 'existing', worktree },
			surface: 'chat',
			presentation: 'focused',
			prompt: { text, delivery }
		}
	};
}

/** Compact context packet for a selected canvas node (address, file:line, connected neighbours) so an agent starts on Turn 1. */
export function buildSelectionContext(
	graph: {
		readonly nodes: readonly { readonly id?: string; readonly kind?: string; readonly resourceType?: string | null; readonly name?: string; readonly sourceFile?: string; readonly sourceLine?: number }[];
		readonly edges?: readonly { readonly fromId: string; readonly toId: string; readonly kind: string }[];
	} | undefined,
	nodeId: string | undefined
): { readonly address: string; readonly summary: string } | undefined {
	if (!graph || !nodeId) { return undefined; }
	const addressOf = (node: typeof graph.nodes[number]): string | undefined => {
		if (node.kind === 'module' && node.name) { return `module.${node.name}`; }
		if (node.kind === 'data' && node.resourceType && node.name) { return `data.${node.resourceType}.${node.name}`; }
		if (node.resourceType && node.name) { return `${node.resourceType}.${node.name}`; }
		return undefined;
	};
	const node = graph.nodes.find(item => item.id === nodeId);
	const address = node && addressOf(node);
	if (!node || !address) { return undefined; }
	const parts: string[] = [];
	if (node.sourceFile) { parts.push(node.sourceLine ? `${node.sourceFile}:${node.sourceLine}` : node.sourceFile); }
	const byId = new Map(graph.nodes.flatMap(item => {
		const addr = addressOf(item);
		return item.id && addr ? [[item.id, addr] as const] : [];
	}));
	const neighbours = new Set<string>();
	for (const edge of graph.edges ?? []) {
		if (edge.fromId === node.id && byId.has(edge.toId)) { neighbours.add(byId.get(edge.toId)!); }
		if (edge.toId === node.id && byId.has(edge.fromId)) { neighbours.add(byId.get(edge.fromId)!); }
		if (neighbours.size >= 6) { break; }
	}
	if (neighbours.size > 0) { parts.push(`connected to ${[...neighbours].join(', ')}`); }
	return { address, summary: parts.length ? `${address} (${parts.join(', ')})` : address };
}

/** Formats byte counts into compact human-readable sizes (`42 MB`, `1.8 GB`). */
export function formatBytes(bytes: number | undefined): string {
	if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) { return '0 B'; }
	if (bytes < 1024) { return `${Math.round(bytes)} B`; }
	if (bytes < 1024 ** 2) { return `${(bytes / 1024).toFixed(1)} KB`; }
	if (bytes < 1024 ** 3) { return `${(bytes / 1024 ** 2).toFixed(1)} MB`; }
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** True when a configured Orca `workspaceDir` is empty or still points to standalone Orca's default `~/orca/workspaces`. */
export function isDefaultOrcaWorkspaceDir(dir: string | undefined, homeDir: string): boolean {
	const trimmed = dir?.trim();
	if (!trimmed) { return true; }
	const norm = (value: string) => path.resolve(value).replace(/[\\/]+$/, '').toLowerCase();
	return norm(trimmed) === norm(path.join(homeDir, 'orca', 'workspaces'));
}

/**
 * Safety guard before wiping a deleted agent worktree from disk:
 * returns true ONLY when `targetPath` is strictly inside CloudForge's isolated `workspacesRoot`
 * and never overlaps any protected real architecture/project folder.
 */
export function isIsolatedWorktreePath(targetPath: string, workspacesRoot: string, protectedFolders: readonly string[] = []): boolean {
	if (!targetPath.trim() || !workspacesRoot.trim()) { return false; }
	const norm = (value: string) => path.resolve(value).replace(/[\\/]+$/, '');
	const key = (value: string) => process.platform === 'win32' ? norm(value).toLowerCase() : norm(value);
	const target = key(targetPath);
	const root = key(workspacesRoot);
	const sep = path.sep;
	if (target === root || !target.startsWith(`${root}${sep}`)) { return false; }
	for (const folder of protectedFolders) {
		if (!folder.trim()) { continue; }
		const guarded = key(folder);
		if (target === guarded || target.startsWith(`${guarded}${sep}`) || guarded.startsWith(`${target}${sep}`)) {
			return false;
		}
	}
	return true;
}

/** Puts an agent in front: the newest one of the workspace, or a new chat with CloudForge Agent. */
export function agentInFront(worktree: string, tabs: readonly { readonly id: string; readonly type?: string; readonly launchAgent?: string; readonly isActive?: boolean }[]): RpcCall | undefined {
	const agents = tabs.filter(tab => tab.type === 'agent-session' || tab.launchAgent);
	if (agents.some(tab => tab.isActive)) { return undefined; }
	const agent = agents.findLast(tab => tab.type === 'agent-session') ?? agents.at(-1);
	return agent ? { method: 'session.tabs.activate', params: { worktree, tabId: agent.id } }
		: { method: 'agent.launch', params: { agent: AGENT, target: { kind: 'existing', worktree }, surface: 'chat', presentation: 'focused' } };
}

const EXTERNAL_AGENT_NAMES: Readonly<Record<string, string>> = {
	claude: 'Claude Code',
	codex: 'Codex',
	opencode: 'OpenCode',
	antigravity: 'Antigravity',
	gemini: 'Gemini',
	copilot: 'GitHub Copilot',
	cursor: 'Cursor',
	grok: 'Grok',
	aider: 'Aider',
	goose: 'Goose',
	cline: 'Cline',
	kiro: 'Kiro',
	devin: 'Devin',
	kimi: 'Kimi',
	amp: 'Amp',
	pi: 'Pi',
	omp: 'OMP'
};

/** Built-in CloudForge Agent plus any external CLIs detected on this computer (never lists missing CLIs on fresh installs). */
export function externalAgentChoices(raw: unknown): AgentChoice[] {
	const seen = new Set<string>([AGENT]);
	const out: AgentChoice[] = [{ id: AGENT, label: 'CloudForge Agent' }];
	if (!Array.isArray(raw)) { return out; }
	for (const item of raw) {
		if (typeof item !== 'string' || !item || item === AGENT || item === 'claude-agent-teams' || seen.has(item)) { continue; }
		const label = EXTERNAL_AGENT_NAMES[item] ?? item;
		if (out.some(existing => existing.label === label)) { continue; }
		seen.add(item);
		out.push({ id: item, label });
	}
	return out;
}

/** External CLI agents reported by CloudForge Agents, excluding CloudForge's bundled engine and Claude launch modes. */
export function externalAgentLabels(raw: unknown): string[] {
	return externalAgentChoices(raw).filter(choice => choice.id !== AGENT).map(choice => choice.label);
}

// ---------------------------------------------------------------------------------------------
// Architectures as projects

export interface AgentScope { readonly engineFile?: string; readonly commentsFile?: string; readonly cache?: string }

/** The name agents see before each CloudForge tool. Two architectures with one name stay apart by their id. */
export function mcpServerName(architecture: string | undefined, architectureId: string): string {
	const slug = (architecture ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
	const id = architectureId.replace(/[^A-Za-z0-9]/g, '').slice(-4).toLowerCase();
	return ['cloudforge', slug, id].filter(Boolean).join('-');
}

export function mcpServerParams(name: string, launch: { readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> }, repoId: string): Record<string, unknown> {
	return {
		config: { name, command: launch.command, args: [...launch.args], env: Object.entries(launch.env).map(([key, value]) => ({ key, value })) },
		workspaces: { later: false, on: [repoId], off: [] }
	};
}

// ---------------------------------------------------------------------------------------------
// What the tab shows

export type AgentsState = 'off' | 'missing' | 'starting' | 'ready' | 'failed';

export interface AgentsView {
	readonly state: AgentsState;
	/** Another number means another server, and every frame needs a new address. */
	readonly generation: number;
	readonly message: string;
	readonly searched: readonly string[];
	/** The architecture open in CloudForge. */
	readonly architecture?: string;
	/** Set while the agents on screen belong to another architecture than the open one. */
	readonly elsewhere?: string;
	readonly live: boolean;
	/** Another CloudForge window started the server. */
	readonly shared: boolean;
	/** Number of agents currently active on the shown architecture. */
	readonly activeAgents?: number;
}

// ---------------------------------------------------------------------------------------------
// Agents at work (readLiveAgents)

export interface LiveAgent {
	readonly id: string;
	readonly name: string;
	readonly doing: string;
	/** Blocks it holds, so no other agent changes them. */
	readonly claims: readonly string[];
	/** When it claimed them. */
	readonly claimedAt: number;
	readonly recent: readonly string[];
}
export interface LiveEvent {
	readonly sequence: number;
	readonly at: string;
	readonly agent: string;
	readonly kind: 'joined' | 'edited' | 'refused' | 'left' | 'handoff' | 'created';
	readonly text: string;
	readonly addresses: readonly string[];
	readonly renamed: readonly (readonly [string, string])[];
}
export interface LiveRoom { readonly sequence: number; readonly agents: readonly LiveAgent[]; readonly events: readonly LiveEvent[] }

/** The service lets go of a claim after this long. */
const CLAIM_MS = 10 * 60_000;
/** How long a block stays marked after an agent changed it. */
export const CHANGED_MS = 15_000;
/** White text is readable on each of them. The Studio has the same list in styles.css. */
export const AGENT_COLOURS = ['#6d4bd8', '#0f766e', '#a8480b', '#be185d', '#1d4ed8', '#4d7c0f', '#b91c1c', '#0369a1', '#a21caf', '#15803d', '#854d0e', '#475569'] as const;

/** An agent's colour follows from its random name and stays the same everywhere. Only a colour another agent has already moves on to the next. */
export function agentColour(name: string, given: Map<string, number>): number {
	const known = given.get(name);
	if (known !== undefined) { return known; }
	const start = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 0) % AGENT_COLOURS.length;
	const taken = new Set(given.values());
	const colour = AGENT_COLOURS.map((_, step) => (start + step) % AGENT_COLOURS.length).find(colour => !taken.has(colour)) ?? start;
	given.set(name, colour);
	return colour;
}

/** The name of the agent that made a proposal, from its origin. Undefined for what CloudForge or a person made. */
export function agentOf(origin: string): string | undefined {
	return /^mcp:(?<name>.+)$/.exec(origin)?.groups?.name;
}

/** The marks for the canvas: what each agent holds, then what was changed a moment ago. One mark per block. */
export function canvasMarks(room: LiveRoom, now: number, given: Map<string, number>): CanvasAgentMark[] {
	const marks = new Map<string, CanvasAgentMark>();
	for (const agent of room.agents) {
		for (const address of agent.claims) { marks.set(address, { address, agent: agent.name, colour: agentColour(agent.name, given), state: 'working' }); }
	}
	for (const event of room.events.toReversed()) {
		if (event.kind !== 'edited' || !(now - Date.parse(event.at) < CHANGED_MS)) { continue; }
		for (const address of event.addresses) {
			if (!marks.has(address)) { marks.set(address, { address, agent: event.agent, colour: agentColour(event.agent, given), state: 'changed' }); }
		}
	}
	return [...marks.values()];
}

/** Who is on this architecture, and those who changed something a moment ago without staying. */
export function canvasPlayers(room: LiveRoom, now: number, given: Map<string, number>): CanvasAgentPlayer[] {
	const edits = new Map<string, LiveEvent>();
	for (const event of room.events) {
		if (event.kind === 'edited' && !(Date.parse(event.at) < Date.parse(edits.get(event.agent)?.at ?? ''))) { edits.set(event.agent, event); }
	}
	const here = new Map(room.agents.map(agent => [agent.name, agent]));
	const passing = [...edits.values()].filter(edit => !here.has(edit.agent) && now - Date.parse(edit.at) < CHANGED_MS).map(edit => edit.agent);
	return [...here.keys(), ...passing].map(name => {
		const agent = here.get(name), edit = edits.get(name);
		const claimed = !!agent?.claims.length && !(agent.claimedAt <= Date.parse(edit?.at ?? ''));
		return { agent: name, colour: agentColour(name, given), doing: agent?.doing ?? '', at: claimed ? agent.claims : edit?.addresses ?? agent?.recent ?? [] };
	});
}

/** The room with the agents that began on something, also when nobody works in the files directly. */
export function withWorking(room: LiveRoom, working: ReadonlyMap<string, { readonly doing: string; readonly at?: readonly string[] }>): LiveRoom {
	const names = new Set(room.agents.map(agent => agent.name));
	return {
		...room, agents: [
			...room.agents.map(agent => ({ ...agent, doing: working.get(agent.name)?.doing ?? agent.doing })),
			...[...working].filter(([name]) => !names.has(name)).map(([name, { doing, at }]) => ({ id: name, name, doing, claims: [], claimedAt: NaN, recent: at ?? [] }))
		]
	};
}

export const EMPTY_ROOM: LiveRoom = { sequence: 0, agents: [], events: [] };
const EVENT_KINDS = new Set(['joined', 'edited', 'refused', 'left', 'handoff', 'created']);
const KEPT_EVENTS = 60;

const text = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';
const texts = (value: unknown, max = 60): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length <= 300).slice(0, max) : [];

export function parseLiveRoom(value: unknown): LiveRoom | undefined {
	if (!isRecord(value) || typeof value.sequence !== 'number' || !Array.isArray(value.agents) || !Array.isArray(value.events)) { return undefined; }
	return {
		sequence: value.sequence,
		agents: value.agents.filter(isRecord).slice(0, 32).map(a => ({
			id: text(a.id, 64),
			name: text(a.name, 80),
			doing: text(a.doing, 200),
			claims: Array.isArray(a.claims) ? texts(a.claims.map(c => isRecord(c) ? c.address : undefined)) : [],
			claimedAt: Array.isArray(a.claims) && isRecord(a.claims[0]) ? Number(a.claims[0].until) - CLAIM_MS : NaN,
			recent: texts(a.recent)
		})),
		events: value.events.filter(isRecord).flatMap(e => typeof e.sequence === 'number' && EVENT_KINDS.has(String(e.kind)) ? [{
			sequence: e.sequence,
			at: text(e.at, 40),
			agent: text(e.agent, 80),
			kind: e.kind as LiveEvent['kind'],
			text: text(e.text, 400),
			addresses: texts(e.addresses),
			renamed: Array.isArray(e.renamed) ? e.renamed.filter((r): r is [string, string] => Array.isArray(r) && r.length === 2 && r.every(v => typeof v === 'string')) : []
		}] : [])
	};
}

export interface LiveCanvasCall extends AgentCanvasCall { readonly id: number; readonly own?: boolean }

/** What agents ask of the drawing and nobody has answered yet. */
export function parseCanvasCalls(value: unknown): LiveCanvasCall[] {
	const calls = isRecord(value) && Array.isArray(value.canvas) ? value.canvas : [];
	return calls.filter(isRecord).slice(0, 16).flatMap(call => Number.isSafeInteger(call.id) && isRecord(call.request) ? [{ id: call.id as number, agent: text(call.agent, 80), ...(call.own === true ? { own: true } : {}), request: call.request }] : []);
}

/** The room as it is now, with the new events after the ones already known. */
export function mergeRoom(known: LiveRoom, next: LiveRoom): LiveRoom {
	const events = next.sequence < known.sequence ? next.events : [...known.events, ...next.events.filter(e => e.sequence > known.sequence)];
	return { sequence: next.sequence, agents: next.agents, events: events.slice(-KEPT_EVENTS) };
}
