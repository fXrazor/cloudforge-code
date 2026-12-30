/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio (phase C): pure pieces with no `vscode` import, unit-tested with `node --test`.
//  - where the engine files are, and the engine context file the CloudForge plugin reads;
//  - the model bridge's OpenAI-compatible wire format (the engine calls it, VS Code models answer);
//  - the transcript the panel draws from engine events.

import * as path from 'node:path';
import { PICTURE_TOKENS, type ChatPicture } from '../ai/model.ts';
import type { ToolInputPiece } from '../ai/toolInput.ts';
import type { CanvasTag, ChatFill } from '../canvas/studioAi.ts';
import type { FiledPaper, Paper } from './designPapers.ts';

// ---------------------------------------------------------------------------------------------
// Engine files

/** What `bun run build && bun run bundle` in cloudforge-agent/packages/cloudforge puts in `dist/`. */
export interface EngineLayout {
	readonly dir: string;
	readonly exe: string;
	readonly studio: string;
	readonly plugin: string;
	readonly contextMcp: string;
}

export function engineLayout(dir: string, platform: NodeJS.Platform): EngineLayout {
	return {
		dir,
		exe: path.join(dir, platform === 'win32' ? 'cloudforge-agent.exe' : 'cloudforge-agent'),
		studio: path.join(dir, 'studio', 'cloudforge-agent-studio.cjs'),
		plugin: path.join(dir, 'plugin'),
		contextMcp: path.join(dir, 'context', 'cloudforge-context-mcp.mjs')
	};
}

/** Folders to look in, first match wins: the setting, then the copy CloudForge ships in its app folder. */
export function engineCandidates(setting: string | undefined, appRoot: string): string[] {
	const out: string[] = [];
	const trimmed = setting?.trim();
	if (trimmed) {
		out.push(trimmed);
	}
	out.push(path.join(appRoot, 'cloudforge-agent'));
	return out;
}

// ---------------------------------------------------------------------------------------------
// Engine context file (read by the CloudForge plugin's context graph as `engineFile`)

export interface EngineContextFile {
	readonly architectureName?: string;
	readonly sourceRevision?: string;
	readonly graph: {
		readonly nodes: { id: string; kind: 'resource' | 'data' | 'module'; resourceType: string | null; name: string; label: string; source: { file: string; line: number; endLine: number } | null }[];
		readonly edges: { from: string; to: string; kind: 'reference' | 'explicit' }[];
		readonly diagnostics: { code: string; severity: 'warning' | 'error'; message: string; source: { file: string; line: number } | null }[];
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 512): string | undefined {
	return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

function lineNumber(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

/** A relative `.tf` path inside the architecture, never absolute and never climbing out. */
function relativeTfFile(value: unknown): string | undefined {
	const file = text(value, 260);
	if (!file || !/\.tf(\.json)?$/i.test(file) || path.isAbsolute(file) || /^[a-zA-Z]:/.test(file)) {
		return undefined;
	}
	const parts = file.split(/[\\/]/);
	return parts.some(part => part === '..' || part === '') ? undefined : parts.join('/');
}

/**
 * Turns the service's `readArchitecture` value into the engine context file. Anything malformed is dropped rather
 * than guessed, because the agent treats this file as the truth about the architecture.
 */
export function engineContext(raw: unknown, architectureName: string | undefined): EngineContextFile | undefined {
	if (!isRecord(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
		return undefined;
	}
	const nodes: EngineContextFile['graph']['nodes'] = [];
	const ids = new Set<string>();
	for (const node of raw.nodes) {
		if (!isRecord(node)) {
			continue;
		}
		const id = text(node.id, 256);
		const name = text(node.name);
		const label = text(node.label);
		const kind = node.kind === 'resource' || node.kind === 'data' || node.kind === 'module' ? node.kind : undefined;
		if (!id || !name || !label || !kind || ids.has(id)) {
			continue;
		}
		const source = isRecord(node.source) ? node.source : undefined;
		const file = source ? relativeTfFile(source.file) : undefined;
		const line = source ? lineNumber(source.line) : undefined;
		const endLine = source ? lineNumber(source.endLine) : undefined;
		ids.add(id);
		nodes.push({
			id,
			kind,
			resourceType: text(node.resourceType, 256) ?? null,
			name,
			label,
			source: file && line ? { file, line, endLine: endLine && endLine >= line ? endLine : line } : null
		});
	}
	const edges: EngineContextFile['graph']['edges'] = [];
	for (const edge of raw.edges) {
		if (!isRecord(edge)) {
			continue;
		}
		const from = text(edge.from, 256) ?? text(edge.fromId, 256);
		const to = text(edge.to, 256) ?? text(edge.toId, 256);
		if (!from || !to || !ids.has(from) || !ids.has(to)) {
			continue;
		}
		const kind = edge.kind ?? edge.referenceKind;
		edges.push({ from, to, kind: kind === 'explicit' || kind === 'depends_on' ? 'explicit' : 'reference' });
	}
	const diagnostics: EngineContextFile['graph']['diagnostics'] = [];
	for (const diagnostic of Array.isArray(raw.diagnostics) ? raw.diagnostics : []) {
		if (!isRecord(diagnostic)) {
			continue;
		}
		const code = text(diagnostic.code, 128);
		const message = text(diagnostic.message, 2048);
		if (!code || !message) {
			continue;
		}
		const source = isRecord(diagnostic.source) ? diagnostic.source : undefined;
		const file = source ? relativeTfFile(source.file) : undefined;
		const line = source ? lineNumber(source.line) : undefined;
		diagnostics.push({ code, severity: diagnostic.severity === 'error' ? 'error' : 'warning', message, source: file && line ? { file, line } : null });
	}
	return {
		architectureName: architectureName?.trim() || undefined,
		sourceRevision: text(raw.sourceRevision, 128),
		graph: { nodes, edges, diagnostics }
	};
}

/**
 * The architecture folder on disk, from one root-level file name and the URI the service gave for it.
 * `file:///c%3A/Work/app/main.tf` for `main.tf` gives `c:\Work\app` on Windows.
 */
export function architectureFolder(fileName: string, fsPath: string): string | undefined {
	const parts = fileName.split(/[\\/]/).filter(Boolean);
	let folder = fsPath;
	for (let i = 0; i < parts.length; i++) {
		folder = path.dirname(folder);
	}
	return folder && folder !== fsPath ? folder : undefined;
}

// ---------------------------------------------------------------------------------------------
// Model bridge: the engine calls an OpenAI-compatible endpoint on loopback; VS Code models answer.

export interface BridgeModel {
	/** Its name in the editor's model API, for a model on this computer that can be loaded ahead. */
	readonly localId?: string;
	/** Key in the engine's provider config. Stable across launches for the same VS Code model. */
	readonly key: string;
	readonly name: string;
	readonly maxInputTokens: number;
	readonly maxOutputTokens: number;
	/** Runs on this computer, so its speed depends on this computer. */
	readonly local?: boolean;
	/** False for a model that cannot use tools: it can answer, but it cannot read or change the architecture. */
	readonly tools?: boolean;
	/** It can look at pictures. */
	readonly pictures?: boolean;
	readonly sizeBytes?: number;
	readonly source?: string;
	/** The provider's own id, which starts with the maker on OpenRouter. */
	readonly modelId?: string;
	readonly price?: string;
}

/** OpenCode model keys: letters, digits, dot, dash and underscore. */
export function bridgeModelKey(vendor: string, id: string): string {
	return `${vendor}-${id}`.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').slice(0, 120);
}

export const BRIDGE_PROVIDER_ID = 'cloudforge';
export const BRIDGE_KEY_ENV = 'CLOUDFORGE_MODEL_BRIDGE_KEY';

/**
 * Subscriptions and OAuth sign-ins AI Studio can use besides the bridge: Claude Code, ChatGPT (Codex),
 * Google AI Ultra plan, GitHub Copilot, and OpenCode. CloudForge's tools and edit guard apply to all of them.
 */
export type StudioAccountId = 'claude' | 'chatgpt' | 'google' | 'copilot' | 'opencode';
export interface StudioAccount {
	readonly id: StudioAccountId;
	readonly providerID: string;
	readonly name: string;
	readonly connected: boolean;
	readonly label?: string;
	readonly problem?: { readonly message: string; readonly url?: string };
}

const PROVIDER_LABEL: Readonly<Record<string, string>> = {
	'claude-agent': 'Claude',
	openai: 'ChatGPT',
	'google-ai-plan': 'Google AI Ultra',
	'github-copilot': 'GitHub Copilot',
	opencode: 'OpenCode'
};

/**
 * The models the picker offers: CloudForge's bridge models, plus the models of a subscription that is connected and
 * has no open problem, when subscriptions are allowed. Anything else the engine lists (for example Bedrock from AWS
 * keys, or OpenAI from an API key in the environment) is never offered.
 */
export function allowedModels<M extends { readonly providerID: string }>(models: readonly M[], accounts: readonly StudioAccount[], subscriptions: boolean): M[] {
	const usable = new Set(subscriptions ? accounts.filter(a => a.connected && !a.problem).map(a => a.providerID) : []);
	return models.filter(m => m.providerID === BRIDGE_PROVIDER_ID || usable.has(m.providerID));
}

/** The subscription a model comes from. */
export function sourceLabel(providerID: string): string | undefined {
	return PROVIDER_LABEL[providerID];
}

/** Picker label: subscription models say where they come from. */
export function modelLabel(model: { readonly providerID: string; readonly name: string }): string {
	const source = sourceLabel(model.providerID);
	return source ? `${source} · ${model.name}` : model.name;
}

/** The largest local model CloudForge picks by itself. A larger one is often too slow; the person can still choose it. */
const COMFORTABLE_LOCAL_BYTES = 12 * 1024 ** 3;

/**
 * The model to start with when the person has not chosen one: a subscription they connected, then a cloud model, then
 * the most capable model on this computer. One without tools comes last, because it cannot read the architecture.
 */
export function preferredModel<M extends { readonly providerID: string; readonly id: string }>(models: readonly M[], facts: ReadonlyMap<string, BridgeModel>): M | undefined {
	const score = (model: M): number => {
		if (model.providerID !== BRIDGE_PROVIDER_ID) { return 4; }
		const fact = facts.get(model.id);
		if (fact?.tools === false) { return 0; }
		if (!fact?.local) { return 3; }
		const size = fact.sizeBytes ?? 0;
		return size > COMFORTABLE_LOCAL_BYTES ? 1 : 1 + size / COMFORTABLE_LOCAL_BYTES;
	};
	return models.reduce<M | undefined>((best, model) => !best || score(model) > score(best) ? model : best, undefined);
}

/** What to know before an agent works with this model, or nothing when it is a good fit. */
export function modelAdvice(model: BridgeModel | undefined): string | undefined {
	if (model?.tools === false) {
		return 'This model cannot use tools, so it cannot read or change your architecture. Choose another model to build with an agent.';
	}
	// About 7 billion parameters at the usual 4-bit size.
	if (model?.local && model.sizeBytes !== undefined && model.sizeBytes < 4 * 1024 ** 3) {
		return 'This is a small model on this computer. It can explain and answer, but it often fails to finish a design. Use Claude, ChatGPT or a larger model to build.';
	}
	return undefined;
}

/** What to say while the model is silent. `long` is after a minute, `begun` when part of the answer is already there. */
export function waitingText(name: string, local: boolean, begun: boolean, long: boolean): string {
	if (begun) {
		return long ? `${name} is still working. You can wait, or stop and ask for something smaller.` : `${name} is working`;
	}
	if (!local) {
		return long ? `No reply from ${name} yet. You can wait, or stop and choose another model.` : `Waiting for ${name}`;
	}
	return long ? `${name} is still reading. This computer runs the model itself, so the first answer can take a few minutes. A cloud model answers in seconds.`
		: `${name} is starting on this computer and reading your request`;
}

/**
 * The agent a chat uses. The engine lists its own coding agents first and CloudForge's a moment later, so an agent that
 * is not in the list yet is kept, and the Architect is the start. `settled` is true when no more agents will come.
 */
export function chosenAgent(wanted: string | undefined, agents: readonly { readonly id: string }[], settled: boolean): string | undefined {
	if (wanted && (!settled || agents.some(agent => agent.id === wanted))) { return wanted; }
	return agents.find(agent => agent.id === 'architect')?.id ?? (settled ? agents[0]?.id : wanted ?? 'architect');
}

/** The name CloudForge Agents shows. Free stays at the front, because that list cuts off the end of a long name. */
export function engineModelName(model: BridgeModel): string {
	return model.price === 'Free' && !/\bfree\b/i.test(model.name) ? `Free · ${model.name}` : model.name;
}

/** The engine `providers` entry for the bridge. The engine only lists it once `BRIDGE_KEY_ENV` is set. */
export function bridgeProviderConfig(baseURL: string, models: readonly BridgeModel[], options?: { readonly markFree?: boolean }): Record<string, unknown> {
	return {
		[BRIDGE_PROVIDER_ID]: {
			name: 'CloudForge models',
			env: [BRIDGE_KEY_ENV],
			package: '@opencode/ai/providers/openai-compatible',
			settings: { baseURL },
			models: Object.fromEntries(models.map(model => [model.key, {
				name: options?.markFree ? engineModelName(model) : model.name,
				capabilities: { tools: model.tools !== false, input: model.pictures ? ['text', 'image'] : ['text'], output: ['text'] },
				limit: { context: Math.max(model.maxInputTokens, 4096), output: Math.max(model.maxOutputTokens, 1024) }
			}]))
		}
	};
}

/** Added to the bridge's address by the chat, so the bridge can tell it from the CloudForge Agents window. */
export const BRIDGE_CHAT_PATH = '/studio';

/** Coding and web tools, and CloudForge tools that others cover, that only one kind of work needs, or that take long to learn. */
const HEAVY_TOOL = /^(subagent|shell|glob|grep|webfetch|websearch|skill|cancel)$|cloudforge_(path|project|ask_agents|get_guide|service_graph|list_proposals|explain_resource|read_architecture_context|inspect_dependencies|preview_provider_upgrade|prepare_learning_task|get_topology_blueprint|scaffold_topology)$/;
const LIVE_TOOL = /cloudforge_live_\w+$/;

/**
 * The tools a model on this computer is offered. It reads every description before its first word, which takes minutes
 * without a fast graphics card, and the more it has to choose from the more often it chooses wrong. An agent that edits
 * files itself keeps everything, because it works with those tools. Live edits are of use only in the CloudForge Agents
 * window, while the person has them on.
 */
export function localTools<T extends { readonly name: string }>(tools: readonly T[], live: boolean): readonly T[] {
	if (tools.some(tool => /^(edit|write|patch)$/.test(tool.name))) { return tools; }
	return tools.filter(tool => !HEAVY_TOOL.test(tool.name) && (live || !LIVE_TOOL.test(tool.name)));
}

/** The kinds of picture that every provider reads. */
const PICTURE = /^data:(?<mime>image\/(?:png|jpeg|gif|webp));base64,(?<data>[A-Za-z0-9+/]+=*)$/;

/** A picture that goes along with a message, as a `data:` address. */
export interface MessagePicture { readonly uri: string; readonly name?: string }

export const MAX_PICTURES = 4;
/** The page makes pictures smaller before it sends them. This only stops what did not come from there. */
const MAX_PICTURE_CHARS = 8_000_000;

/** What the page sent, when it is what the page sends. */
export function parsePictures(value: unknown): MessagePicture[] {
	return (Array.isArray(value) ? value : []).slice(0, MAX_PICTURES).flatMap(item => isRecord(item) && typeof item.uri === 'string' && item.uri.length <= MAX_PICTURE_CHARS && PICTURE.test(item.uri)
		? [{ uri: item.uri, ...(text(item.name, 200) ? { name: text(item.name, 200) } : {}) }] : []);
}

export type BridgeMessage =
	| { readonly role: 'system'; readonly text: string }
	| { readonly role: 'user'; readonly text: string; readonly pictures?: readonly ChatPicture[] }
	| { readonly role: 'assistant'; readonly text: string; readonly toolCalls: readonly { readonly id: string; readonly name: string; readonly input: unknown }[] }
	| { readonly role: 'tool'; readonly callId: string; readonly text: string };

export interface BridgeRequest {
	readonly model: string;
	readonly stream: boolean;
	readonly messages: readonly BridgeMessage[];
	readonly tools: readonly { readonly name: string; readonly description: string; readonly inputSchema: object }[];
}

function contentText(content: unknown): string {
	if (typeof content === 'string') {
		return content;
	}
	if (Array.isArray(content)) {
		return content.map(part => isRecord(part) && typeof part.text === 'string' ? part.text : '').join('');
	}
	return '';
}

/** The pictures of a message. They come inside the request; an address is never fetched. */
function contentPictures(content: unknown): ChatPicture[] {
	return (Array.isArray(content) ? content : []).flatMap(part => {
		const url = isRecord(part) && isRecord(part.image_url) ? part.image_url.url : undefined;
		const found = typeof url === 'string' ? PICTURE.exec(url)?.groups : undefined;
		return found ? [{ mime: found.mime, data: found.data }] : [];
	});
}

function parseArguments(raw: unknown): unknown {
	if (typeof raw !== 'string') {
		return isRecord(raw) ? raw : {};
	}
	try {
		const value = JSON.parse(raw);
		return isRecord(value) ? value : {};
	} catch {
		return {};
	}
}

/** Reads an OpenAI chat completions request. Returns a reason string when it cannot. */
export function parseBridgeRequest(body: unknown): BridgeRequest | string {
	if (!isRecord(body) || typeof body.model !== 'string' || !Array.isArray(body.messages)) {
		return 'Expected model and messages.';
	}
	const messages: BridgeMessage[] = [];
	for (const message of body.messages) {
		if (!isRecord(message)) {
			return 'Each message must be an object.';
		}
		const content = contentText(message.content);
		if (message.role === 'system' || message.role === 'developer') {
			messages.push({ role: 'system', text: content });
		} else if (message.role === 'user') {
			const pictures = contentPictures(message.content);
			messages.push({ role: 'user', text: content, ...(pictures.length ? { pictures } : {}) });
		} else if (message.role === 'assistant') {
			const toolCalls = (Array.isArray(message.tool_calls) ? message.tool_calls : []).flatMap(call => {
				if (!isRecord(call) || typeof call.id !== 'string' || !isRecord(call.function) || typeof call.function.name !== 'string') {
					return [];
				}
				return [{ id: call.id, name: call.function.name, input: parseArguments(call.function.arguments) }];
			});
			messages.push({ role: 'assistant', text: content, toolCalls });
		} else if (message.role === 'tool' && typeof message.tool_call_id === 'string') {
			messages.push({ role: 'tool', callId: message.tool_call_id, text: content });
		} else {
			return `Unsupported message role ${String(message.role)}.`;
		}
	}
	const tools = (Array.isArray(body.tools) ? body.tools : []).flatMap(tool => {
		if (!isRecord(tool) || !isRecord(tool.function) || typeof tool.function.name !== 'string') {
			return [];
		}
		return [{
			name: tool.function.name,
			description: typeof tool.function.description === 'string' ? tool.function.description : '',
			inputSchema: isRecord(tool.function.parameters) ? tool.function.parameters : { type: 'object', properties: {} }
		}];
	});
	return { model: body.model, stream: body.stream === true, messages, tools };
}

export type BridgePart = { readonly kind: 'text' | 'thinking'; readonly text: string } | { readonly kind: 'toolCall'; readonly id: string; readonly name: string; readonly input: unknown };

export interface BridgeUsage { readonly prompt_tokens: number; readonly completion_tokens: number; readonly total_tokens: number }

/**
 * Tokens of one exchange, estimated from its length: the VS Code model API reports none. The engine shortens a long
 * conversation before it outgrows the model only when it knows how full the model is, so this errs on the high side.
 */
export function bridgeUsage(request: BridgeRequest, parts: readonly BridgePart[]): BridgeUsage {
	const tokens = (value: unknown) => Math.ceil((typeof value === 'string' ? value : JSON.stringify(value) ?? '').length / 3.5);
	const pictures = request.messages.reduce((sum, message) => sum + (message.role === 'user' && message.pictures?.length || 0), 0);
	const prompt_tokens = tokens(request.messages.map(message => ({ ...message, pictures: undefined }))) + pictures * PICTURE_TOKENS + (request.tools.length ? tokens(request.tools) : 0);
	const completion_tokens = parts.reduce((sum, part) => sum + tokens(part.kind === 'toolCall' ? [part.name, part.input] : part.text), 0);
	return { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens };
}

/** The HTTP status that makes the engine do the right thing with a model failure: wait, shorten the chat, or stop. */
export function bridgeFailure(error: unknown): { readonly status: number; readonly message: string } {
	const message = error instanceof Error && error.message ? error.message : 'The model failed.';
	const said = Number(/\(HTTP (\d{3})\)$/.exec(message)?.[1]);
	if (said >= 400) { return { status: said === 401 ? 403 : said, message }; }
	const code = String((error as { code?: unknown } | null)?.code ?? '');
	const status = code === 'NoPermissions' ? 403 : code === 'NotFound' ? 404 : code === 'Blocked' ? 400
		: /quota|rate.?limit/i.test(code + ' ' + message) ? 429
			: /context.{0,20}(length|window|limit)|too many tokens|too long|token limit/i.test(message) ? 400 : 502;
	return { status, message };
}

/** Server-sent event lines for one streamed answer, in OpenAI's chunk format. */
export class BridgeStream {
	private toolIndex = 0;
	private sawTool = false;
	private started = false;
	private readonly id: string;
	private readonly model: string;
	private readonly created: number;

	constructor(id: string, model: string, created = Math.floor(Date.now() / 1000)) {
		this.id = id;
		this.model = model;
		this.created = created;
	}

	private readonly written = new Map<string, number>();

	/** A piece of a tool call, while the model writes it. The finished call then adds nothing. */
	toolInput(piece: ToolInputPiece): string {
		const role = this.started ? {} : { role: 'assistant' };
		this.started = true;
		this.sawTool = true;
		const known = this.written.get(piece.id);
		const index = known ?? this.toolIndex++;
		this.written.set(piece.id, index);
		return this.chunk({ ...role, tool_calls: [known === undefined
			? { index, id: piece.id, type: 'function', function: { name: piece.name, arguments: piece.text } }
			: { index, function: { arguments: piece.text } }] }, null);
	}

	private chunk(delta: Record<string, unknown>, finish: string | null, usage?: BridgeUsage): string {
		return `data: ${JSON.stringify({ id: this.id, object: 'chat.completion.chunk', created: this.created, model: this.model, choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`;
	}

	part(part: BridgePart): string {
		if (part.kind === 'toolCall' && this.written.has(part.id)) { return ''; }
		const role = this.started ? {} : { role: 'assistant' };
		this.started = true;
		if (part.kind !== 'toolCall') {
			return this.chunk({ ...role, [part.kind === 'text' ? 'content' : 'reasoning_content']: part.text }, null);
		}
		this.sawTool = true;
		const index = this.toolIndex++;
		return this.chunk({ ...role, tool_calls: [{ index, id: part.id, type: 'function', function: { name: part.name, arguments: JSON.stringify(part.input ?? {}) } }] }, null);
	}

	/** Keeps the connection open while a model on this computer loads and reads. Clients skip these lines. */
	waiting(): string {
		return ': waiting for the model\n\n';
	}

	end(usage?: BridgeUsage): string {
		return `${this.chunk({}, this.sawTool ? 'tool_calls' : 'stop', usage)}data: [DONE]\n\n`;
	}

	/** A failure after the answer started. Without it a cut-off answer looks finished. */
	error(failure: { readonly status: number; readonly message: string }): string {
		return `data: ${JSON.stringify({ error: { message: failure.message, code: failure.status } })}\n\n`;
	}
}

/** The non-streamed answer, for callers such as title generation. */
export function bridgeCompletion(id: string, model: string, parts: readonly BridgePart[], usage: BridgeUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }): object {
	const content = parts.filter(p => p.kind === 'text').map(p => (p as { text: string }).text).join('');
	const toolCalls = parts.flatMap(p => p.kind === 'toolCall' ? [{ id: p.id, type: 'function', function: { name: p.name, arguments: JSON.stringify(p.input ?? {}) } }] : []);
	return {
		id,
		object: 'chat.completion',
		created: Math.floor(Date.now() / 1000),
		model,
		choices: [{ index: 0, message: { role: 'assistant', content: content || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: toolCalls.length ? 'tool_calls' : 'stop' }],
		usage
	};
}

/** Constant-time compare of the bridge's bearer token. */
export function bearerMatches(header: string | undefined, key: string): boolean {
	const expected = `Bearer ${key}`;
	if (typeof header !== 'string' || header.length !== expected.length) {
		return false;
	}
	let diff = 0;
	for (let i = 0; i < expected.length; i++) {
		diff |= header.charCodeAt(i) ^ expected.charCodeAt(i);
	}
	return diff === 0;
}

// ---------------------------------------------------------------------------------------------
// Transcript

/** Studio events, as `Studio.connect(...).events` emits them (see cloudforge-agent/packages/cloudforge/src/studio.ts). */
export type StudioEvent =
	| { readonly type: 'busy'; readonly sessionID: string }
	| { readonly type: 'idle'; readonly sessionID: string }
	| { readonly type: 'failed'; readonly sessionID: string; readonly message: string }
	/** The engine scheduled a retry after a transient failure or rate limit. */
	| { readonly type: 'retrying'; readonly sessionID: string; readonly attempt: number; readonly at: number; readonly message: string }
	/** The engine sums up the start of the chat to make room. */
	| { readonly type: 'compacting' | 'compacted'; readonly sessionID: string }
	| { readonly type: 'compactionFailed'; readonly sessionID: string; readonly message: string }
	| { readonly type: 'text' | 'reasoning'; readonly sessionID: string; readonly messageID: string; readonly delta: string }
	/** `askedBy` is the session of a Builder that writes a part of this chat's project. */
	| { readonly type: 'tool'; readonly sessionID: string; readonly askedBy?: string; readonly id: string; readonly name?: string; readonly status: 'started' | 'running' | 'done' | 'failed'; readonly input?: unknown; readonly output?: string; /** Live status update while a tool runs. */ readonly progress?: string; /** The agents this call put to work, whenever something about them changes. */ readonly team?: readonly TeamMember[] }
	/** A piece of a tool's input, while the model writes it. */
	| { readonly type: 'toolInput'; readonly sessionID: string; readonly askedBy?: string; readonly id: string; readonly name: string; readonly delta: string }
	/** `askedBy` is the session of a helper agent this chat started. The answer goes to that session. */
	| { readonly type: 'permission'; readonly sessionID: string; readonly askedBy?: string; readonly id: string; readonly action: string; readonly resources: readonly string[]; readonly message?: string; /** Only a person may answer it, also when the rest is approved by itself. */ readonly required?: boolean }
	| { readonly type: 'question'; readonly sessionID: string; readonly askedBy?: string; readonly id: string; readonly questions: readonly AgentQuestion[] }
	| { readonly type: 'answered'; readonly sessionID: string; readonly askedBy?: string; readonly id: string; readonly skipped: boolean }
	| { readonly type: 'disconnected'; readonly message: string };

/** One of the agents that work for the chat (`Member` in cloudforge-agent/packages/cloudforge/src/studio.ts). */
export interface TeamMember {
	readonly agent: string;
	readonly name: string;
	readonly task: string;
	readonly state: 'waiting' | 'working' | 'done' | 'failed';
	/** The places in the list, from 1, of the agents whose reports it waits for. */
	readonly after?: readonly number[];
	readonly doing?: { readonly tool: string; readonly about?: string };
	/** What it reported, or why it failed. Pages it wrote are in it. */
	readonly report?: string;
}

/** One thing an agent asks. The person picks from the options or writes something else. */
export interface AgentQuestion {
	readonly key: string;
	readonly title?: string;
	readonly text: string;
	readonly options: readonly { readonly value: string; readonly label: string; readonly description?: string }[];
	readonly multiple: boolean;
}

export type QuestionAnswer = Readonly<Record<string, string | readonly string[]>>;

/** How full a chat is. At 100 percent the engine sums up its start, so that is what a person needs to see coming. */
export function chatFill(usage: { readonly used: number; readonly limit: number; readonly full: number } | undefined, working = false): ChatFill | undefined {
	if (!usage || !(usage.full > 0) || !(usage.used > 0)) { return undefined; }
	const percent = Math.min(100, Math.max(1, Math.round(usage.used / usage.full * 100))); const count = (value: number) => value >= 1000 ? Math.round(value / 1000).toLocaleString('en') + 'k' : String(value);
	return { percent, near: percent >= 80, text: `This chat takes about ${count(usage.used)} of the ${count(usage.limit)} tokens the model can read at once. At 100% its start is summed up to make room, and details can get lost.`, ...(working ? { working } : {}) };
}

export type StudioItem =
	| { readonly kind: 'user'; readonly id: string; readonly text: string; /** The elements of the canvas it is about. */ readonly tags?: readonly CanvasTag[]; readonly pictures?: readonly MessagePicture[] }
	| { readonly kind: 'assistant'; readonly id: string; readonly text: string; readonly reasoning: string; /** When it began to think, and for how long it did, in milliseconds. */ readonly began?: number; readonly thought?: number }
	| { readonly kind: 'tool'; readonly id: string; readonly name: string; readonly status: 'running' | 'done' | 'failed'; readonly input?: unknown; readonly output?: string; /** How far it is, while it runs. */ readonly note?: string; readonly team?: readonly TeamMember[] }
	| { readonly kind: 'permission'; readonly id: string; readonly askedBy?: string; readonly action: string; readonly resources: readonly string[]; readonly message?: string; /** `over`: the agent stopped before anyone answered. */ readonly answer?: 'once' | 'always' | 'reject' | 'over' }
	| { readonly kind: 'question'; readonly id: string; readonly askedBy?: string; readonly questions: readonly AgentQuestion[]; readonly state: 'waiting' | 'answered' | 'skipped'; readonly answer?: QuestionAnswer }
	| { readonly kind: 'change'; readonly id: string; readonly change: ProposedChange; readonly state: 'waiting' | 'working' | 'applied' | 'discarded' | 'outdated' | 'undone' }
	/** Pages the AI wrote for a design. `change` is the change they belong to: they go into the project together with it. */
	| {
		readonly kind: 'papers'; readonly id: string; readonly change?: string; readonly papers: readonly Paper[]; readonly replace: boolean; readonly filed?: readonly FiledPaper[];
		/** Whether the canvas shows them, and what was put there. */ readonly drawn?: readonly string[];
		/** `offered`: nobody asked for them, so they wait for a click. */ readonly state: 'waiting' | 'offered' | 'working' | 'there' | 'failed' | 'dropped' | 'undone';
	}
	/** Parts of the project's own documents that went along with a message. */
	| { readonly kind: 'documents'; readonly id: string; readonly passages: readonly { readonly path: string; readonly title: string; readonly heading: string }[] }
	| { readonly kind: 'pages'; readonly id: string; readonly pages: readonly { readonly title: string; readonly url: string }[] }
	/** A design from the library that fits what was asked, there before the model has answered. */
	| { readonly kind: 'ready'; readonly id: string; readonly template: string; readonly name: string; readonly resources: number }
	| { readonly kind: 'notice'; readonly id: string; readonly text: string; readonly tone: 'info' | 'warning' | 'error'; /** The message before it can be sent again. */ readonly retry?: boolean; /** The way to the agent settings, where accounts are connected. */ readonly settings?: boolean };

/** A change an agent sent for review. Nothing is written until the person applies it. */
export interface ProposedChange {
	readonly title: string;
	readonly summary: string;
	readonly files: readonly string[];
	/** The agent that made it, with the colour it has on the canvas. */
	readonly agent?: string;
	readonly colour?: number;
	/** The resources and data sources it takes out, by address. */
	readonly removes?: readonly string[];
	/** Something in it looks like a secret. */
	readonly flagged?: boolean;
}

/** What a change does that a person has to agree to, in words. Empty when there is nothing like that. */
export function changeWarning(change: Pick<ProposedChange, 'removes' | 'flagged'>): string {
	const all = change.removes ?? [];
	const named = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
	const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
	return [list && `It takes out ${list}.`, change.flagged && 'It holds a value that looks like a password or a key.'].filter(Boolean).join(' ');
}

/** A bare yes or no in the message box answers the change that waits above it. Anything longer goes to the agent. */
export function plainAnswer(text: string): 'yes' | 'no' | undefined {
	const said = text.trim().toLowerCase().replace(/[\s,.!]+/g, ' ').trim();
	const it = '(?: (?:it|this|that|the change))?(?: please)?';
	if (new RegExp(`^(?:(?:yes|yep|yeah|ok|okay|sure)(?: please)?|(?:(?:yes|yep|yeah|ok|okay|sure) )?(?:please )?(?:apply|accept|approve|do|go ahead|go for it|put it on the canvas)${it})$`).test(said)) { return 'yes'; }
	return new RegExp(`^(?:(?:no|nope)(?: thanks| thank you)?|(?:no )?(?:please )?(?:discard|reject|drop|don'?t apply|do not apply|leave)${it})$`).test(said) ? 'no' : undefined;
}

/** The engine says that an account of this computer is not signed in. Its own words name a command, which has no place in the chat. */
export function signInMissing(message: string): boolean {
	return /not (?:logged|signed) in|(?:claude auth|codex) login|(?:log|sign) in again|oauth token (?:has )?expired/i.test(message);
}

/** A change an agent handed in that nobody applied or discarded yet. */
export interface WaitingChange extends ProposedChange {
	readonly id: string;
	readonly agent: string;
	/** Made by CloudForge's own agent, which changes a design only when asked to. */
	readonly ours: boolean;
	/** When the person said yes to it in the chat with the agent. */
	readonly asked?: string;
}

/** Reviews a proposed change from the conversation it was made in. */
export interface ChangeReview {
	read(id: string): Promise<ProposedChange | undefined>;
	/** Opens the change beside the current file. */
	show(id: string, file: string): Promise<void>;
	/** `outdated` when the architecture changed after the agent wrote it. */
	apply(id: string): Promise<'applied' | 'outdated' | 'failed'>;
	/** Safe without asking first: nothing is removed, nothing was flagged, and no unsaved work is in the way. */
	/** `removals`: a change that takes blocks out is fine too. */
	safe(id: string, removals?: boolean): Promise<boolean>;
	/** Puts the architecture back as it was before `apply`. With later changes on top, the Restore Center shows what would go. */
	undo(id: string): Promise<boolean>;
	discard(id: string): Promise<boolean>;
	/** The changes of agents that wait in the open architecture, read again from the service. */
	waiting?(): Promise<{ readonly architectureId: string; readonly changes: readonly WaitingChange[] } | undefined>;
	/** Told just before an agent's change goes onto the canvas, and with no addresses when that failed. */
	bindLanding?(handler: (agent: string, addresses: readonly string[]) => void): void;
}

/** The names of the access that CloudForge gives its own agents. */
export const GRANT_LABEL = 'cloudforge-ai-studio';
export const AGENTS_GRANT_LABEL = 'CloudForge Agents';

/** The proposal a CloudForge tool just stored, from what the tool answered. */
export function proposalIn(toolName: string, output: string | undefined): string | undefined {
	return /cloudforge_(build|submit_proposal|scaffold_from_template|scaffold_topology)$/.test(toolName) ? /\bprop-[0-9a-f]{32}\b/.exec(output ?? '')?.[0] : undefined;
}

export interface Transcript {
	readonly sessionID?: string;
	readonly busy: boolean;
	readonly items: readonly StudioItem[];
}

export const emptyTranscript: Transcript = { busy: false, items: [] };

const MAX_TOOL_OUTPUT = 4000;

function upsert(items: readonly StudioItem[], id: string, kind: StudioItem['kind'], make: (previous: StudioItem | undefined) => StudioItem): StudioItem[] {
	const index = items.findIndex(item => item.id === id && item.kind === kind);
	if (index === -1) {
		return [...items, make(undefined)];
	}
	const next = items.slice();
	next[index] = make(items[index]);
	return next;
}

const stopped = (team: readonly TeamMember[]): TeamMember[] => team.map(({ doing: _, ...member }) => member.state === 'done' || member.state === 'failed' ? member : { ...member, state: 'failed', report: 'It was stopped.' });

/** Builds a compact, bounded handoff prompt from recent Workbench Chat turns for launching another agent in CloudForge Agents. */
export function buildHandoffPrompt(architecture: string | undefined, items: readonly StudioItem[]): string | undefined {
	const turns = items.filter((item): item is Extract<StudioItem, { kind: 'user' | 'assistant' }> =>
		(item.kind === 'user' || item.kind === 'assistant') && item.text.trim().length > 0
	).slice(-6);
	if (!turns.length) { return undefined; }
	const lines = turns.map(turn => {
		const role = turn.kind === 'user' ? 'User' : 'Previous agent';
		const snippet = turn.text.replace(/\s+/g, ' ').trim().slice(0, 420);
		return `- ${role}: ${snippet}`;
	});
	const title = architecture?.trim() || 'this architecture';
	return `Continuing work on ${title} (handed off from Workbench Chat). Call cloudforge_explore first to verify the current state, then continue from this summary:\n${lines.join('\n')}`;
}
function settled(items: readonly StudioItem[]): readonly StudioItem[] {
	return items.map(item => item.kind === 'tool' && item.status === 'running' ? { ...item, status: 'failed' as const, ...(item.team ? { team: stopped(item.team) } : {}) }
		: item.kind === 'permission' && !item.answer ? { ...item, answer: 'over' as const }
			: item.kind === 'question' && item.state === 'waiting' ? { ...item, state: 'skipped' as const }
				: item);
}

/** Folds one engine event into the transcript of the session on screen. Events for other sessions are ignored. */
export function applyEvent(transcript: Transcript, event: StudioEvent, now = Date.now()): Transcript {
	if (event.type === 'disconnected') {
		return { ...transcript, busy: false, items: [...settled(transcript.items), { kind: 'notice', id: `notice-${transcript.items.length}`, text: `The AI engine stopped: ${event.message}`, tone: 'error', retry: transcript.busy }] };
	}
	if (!transcript.sessionID || event.sessionID !== transcript.sessionID) {
		return transcript;
	}
	switch (event.type) {
		case 'busy':
			return { ...transcript, busy: true };
		case 'idle':
			return { ...transcript, busy: false, items: settled(transcript.items) };
		case 'failed':
			return { ...transcript, busy: false, items: [...settled(transcript.items), { kind: 'notice', id: `notice-${transcript.items.length}`, text: event.message, tone: 'error', retry: true }] };
		case 'compacting':
		case 'retrying':
			return transcript;
		case 'compacted':
			return { ...transcript, items: [...transcript.items, { kind: 'notice', id: `notice-${transcript.items.length}`, text: 'The chat so far was summed up to make room. The AI still gets the design and your documents, but may not know every detail from before.', tone: 'info' }] };
		case 'compactionFailed':
			return { ...transcript, items: [...transcript.items, { kind: 'notice', id: `notice-${transcript.items.length}`, text: `The chat could not be summed up: ${event.message}`, tone: 'warning' }] };
		case 'text':
		case 'reasoning':
			return {
				...transcript,
				items: upsert(transcript.items, event.messageID, 'assistant', previous => {
					const base = previous?.kind === 'assistant' ? previous : { kind: 'assistant' as const, id: event.messageID, text: '', reasoning: '' };
					return event.type === 'text' ? { ...base, text: base.text + event.delta } : { ...base, reasoning: base.reasoning + event.delta, began: base.began ?? now, thought: now - (base.began ?? now) };
				})
			};
		case 'tool':
			return {
				...transcript,
				items: upsert(transcript.items, event.id, 'tool', previous => {
					const base = previous?.kind === 'tool' ? previous : { kind: 'tool' as const, id: event.id, name: event.name ?? 'tool', status: 'running' as const };
					const output = event.output === undefined ? base.output : event.output.length > MAX_TOOL_OUTPUT ? `${event.output.slice(0, MAX_TOOL_OUTPUT)}\n… ${proposalIn(event.name ?? base.name, event.output) ?? ''}`.trimEnd() : event.output;
					return {
						...base,
						name: event.name ?? base.name,
						status: event.status === 'done' ? 'done' : event.status === 'failed' ? 'failed' : 'running',
						input: event.input ?? base.input,
						output,
						...(event.status === 'done' || event.status === 'failed' ? { note: undefined } : event.progress ? { note: event.progress } : {}),
						...(event.team ?? base.team ? { team: event.status === 'done' || event.status === 'failed' ? stopped((event.team ?? base.team)!) : event.team ?? base.team } : {})
					};
				})
			};
		case 'toolInput':
			return transcript;
		case 'permission':
			return { ...transcript, items: upsert(transcript.items, event.id, 'permission', () => ({ kind: 'permission', id: event.id, askedBy: event.askedBy, action: event.action, resources: event.resources, message: event.message })) };
		case 'question':
			return { ...transcript, items: upsert(transcript.items, event.id, 'question', () => ({ kind: 'question', id: event.id, askedBy: event.askedBy, questions: event.questions, state: 'waiting' })) };
		case 'answered':
			return { ...transcript, items: transcript.items.map(item => item.kind === 'question' && item.id === event.id && item.state === 'waiting' ? { ...item, state: event.skipped ? 'skipped' : 'answered' } : item) };
	}
}

/** True while the agent can only go on once the person has answered. */
export function waitsForPerson(transcript: Transcript): boolean {
	return transcript.items.some(item => item.kind === 'permission' && !item.answer || item.kind === 'question' && item.state === 'waiting');
}

/**
 * What the person filled in on a question card. A field holds the chosen option or options, and `<key>-own` what they
 * wrote themselves, which comes first when only one answer is possible. Undefined while there is nothing to send.
 */
export function questionAnswer(questions: readonly AgentQuestion[], fields: Readonly<Record<string, unknown>>): QuestionAnswer | undefined {
	const answer: Record<string, string | string[]> = {};
	for (const question of questions) {
		const own = fields[`${question.key}-own`];
		const text = typeof own === 'string' ? own.trim().slice(0, 4000) : '';
		const chosen = fields[question.key];
		const picked = (Array.isArray(chosen) ? chosen : [chosen]).filter(value => question.options.some(option => option.value === value)) as string[];
		if (question.multiple) {
			const all = text ? [...picked, text] : picked;
			if (all.length) { answer[question.key] = all; }
		} else if (text || picked.length) {
			answer[question.key] = text || picked[0];
		}
	}
	return Object.keys(answer).length ? answer : undefined;
}

export function answerQuestion(transcript: Transcript, id: string, answer: QuestionAnswer | undefined): Transcript {
	return { ...transcript, items: transcript.items.map(item => item.kind === 'question' && item.id === id ? { ...item, state: answer ? 'answered' : 'skipped', answer } : item) };
}

export function answerPermission(transcript: Transcript, id: string, answer: 'once' | 'always' | 'reject'): Transcript {
	return { ...transcript, items: transcript.items.map(item => item.kind === 'permission' && item.id === id ? { ...item, answer } : item) };
}

/** Several finished steps in a row, which the panel shows as one line that opens. */
export interface StepsItem { readonly kind: 'steps'; readonly id: string; readonly steps: readonly StudioItem[] }

const FEW_STEPS = 3;

/**
 * Puts finished steps in a row together, with the thinking between them. What still runs stays on its own, and so does
 * everything the person reads or answers.
 */
export function groupSteps(items: readonly StudioItem[], silent: (text: string) => boolean = text => !text.trim()): (StudioItem | StepsItem)[] {
	const out: (StudioItem | StepsItem)[] = [];
	let run: StudioItem[] = [];
	const end = () => {
		// Thinking after the last step belongs to what comes next.
		const last = run.map(item => item.kind).lastIndexOf('tool');
		const steps = run.slice(0, last + 1);
		if (steps.filter(item => item.kind === 'tool').length >= FEW_STEPS) { out.push({ kind: 'steps', id: steps[0].id, steps }, ...run.slice(last + 1)); } else { out.push(...run); }
		run = [];
	};
	for (const item of items) {
		if (item.kind === 'tool' && item.status !== 'running' && !item.team || item.kind === 'assistant' && silent(item.text) && item.reasoning.trim()) { run.push(item); } else { end(); out.push(item); }
	}
	end();
	return out;
}

/** What a row of steps did, in one line: "Searched the architecture 3 times, read a block". */
export function stepsText(steps: readonly StudioItem[]): string {
	const counts = new Map<string, number>();
	for (const step of steps) { if (step.kind === 'tool') { const label = toolLabel(step.name); counts.set(label, (counts.get(label) ?? 0) + 1); } }
	const all = [...counts].map(([label, count], index) => (index ? label.charAt(0).toLowerCase() + label.slice(1) : label) + (count > 1 ? ` ${count} times` : ''));
	const shown = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
	return shown.join(', ');
}

/** "Thought for 26 s". */
export function thoughtText(thought: number | undefined): string {
	const seconds = Math.round((thought ?? 0) / 1000);
	return seconds < 1 ? 'Thinking' : seconds < 60 ? `Thought for ${seconds} s` : `Thought for ${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** The conversation as a Markdown page: what was said, and which steps were taken. */
export function chatMarkdown(title: string, items: readonly StudioItem[]): string {
	const parts = groupSteps(items).flatMap(item => item.kind === 'user' ? [`## You\n\n${item.text.trim()}${item.pictures?.length ? `\n\n_${item.pictures.length === 1 ? 'With a picture' : `With ${item.pictures.length} pictures`}_` : ''}`]
		: item.kind === 'assistant' && item.text.trim() ? [`## CloudForge AI\n\n${item.text.trim()}`]
			: item.kind === 'steps' ? [`_${stepsText(item.steps)}_`]
				: item.kind === 'tool' && item.team ? [item.team.map(member => `_${member.name}: ${member.task.replace(/\s+/g, ' ').trim()}_${member.report ? `\n\n${member.report.replace(/^/gm, '> ')}` : ''}`).join('\n\n')]
				: item.kind === 'tool' ? [`_${toolLabel(item.name)}${toolSubject(item.input) ? `: ${toolSubject(item.input)}` : ''}_`]
					: item.kind === 'change' ? [`_Change: ${item.change.title} (${item.state === 'applied' ? 'on the canvas' : item.state})_`] : []);
	return `# ${title}\n\n${parts.join('\n\n')}\n`;
}

const TOOL_LABELS: Readonly<Record<string, string>> = {
	cloudforge_explore: 'Looked it up in the project',
	cloudforge_new_architecture: 'Made new architectures',
	cloudforge_write_page: 'Wrote a page',
	cloudforge_ssh_key: 'Got an SSH public key',
	cloudforge_brief: 'Read the architecture brief',
	cloudforge_search: 'Searched the architecture',
	cloudforge_node: 'Read a block',
	cloudforge_neighbors: 'Looked at connected blocks',
	cloudforge_path: 'Traced a dependency path',
	cloudforge_skill: 'Read a skill',
	cloudforge_superpower: 'Followed the workflow',
	cloudforge_review: 'Ran the CloudForge rule packs',
	cloudforge_impact: 'Checked what depends on it',
	cloudforge_comment: 'Commented on the canvas',
	cloudforge_comments: 'Read the canvas comments',
	cloudforge_canvas: 'Looked up canvas edits',
	cloudforge_quiz: 'Wrote a quiz',
	cloudforge_search_docs: 'Looked in the official documentation',
	cloudforge_service_graph: 'Looked at how services fit together',
	cloudforge_list_templates: 'Searched the Template Library',
	cloudforge_get_template: 'Read a template',
	cloudforge_build: 'Built the design',
	cloudforge_apply_change: 'Put the change on the canvas',
	cloudforge_project: 'Wrote the parts of the project',
	cloudforge_ask_agents: 'Asked other agents',
	cloudforge_submit_proposal: 'Sent a change for review',
	cloudforge_scaffold_from_template: 'Proposed a template',
	cloudforge_read_architecture_context: 'Read the architecture from the engine',
	cloudforge_explain_resource: 'Explained a resource',
	cloudforge_knowledge: 'Searched CloudForge knowledge',
	cloudforge_live_status: 'Checked who is working',
	cloudforge_live_claim: 'Claimed resources',
	cloudforge_live_read: 'Read live blocks',
	cloudforge_live_edit: 'Edited live Terraform',
	cloudforge_live_canvas: 'Worked on the canvas',
	cloudforge_list_proposals: 'Listed proposals',
	cloudforge_inspect_dependencies: 'Inspected dependencies',
	read: 'Read a file',
	glob: 'Listed files',
	grep: 'Searched files',
	edit: 'Edited a file',
	write: 'Wrote a file',
	bash: 'Ran a command',
	webfetch: 'Fetched a web page',
	task: 'Asked a helper agent',
	todowrite: 'Updated the plan'
};

/** A friendly label for a tool. MCP tools come as `<server>_<tool>`, so the CloudForge part is looked up too. */
export function toolLabel(name: string, running = false): string {
	if (running && name.endsWith('cloudforge_build')) { return 'Building the design'; }
	if (running && name.endsWith('cloudforge_apply_change')) { return 'Putting the change on the canvas'; }
	if (running && name === 'cloudforge_project') { return 'Writing the parts of the project'; }
	if (running && name === 'cloudforge_ask_agents') { return 'Handing out the work'; }
	if (TOOL_LABELS[name]) {
		return TOOL_LABELS[name];
	}
	const cloudforge = name.lastIndexOf('cloudforge_');
	if (cloudforge > 0 && TOOL_LABELS[name.slice(cloudforge)]) {
		return TOOL_LABELS[name.slice(cloudforge)];
	}
	const words = name.replace(/^.*cloudforge_/, '').replace(/[_-]+/g, ' ').trim();
	return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Tool';
}

/** One short line about what a tool was asked, such as the search text or the file. */
export function toolSubject(input: unknown): string | undefined {
	if (!isRecord(input)) {
		return undefined;
	}
	const names = Array.isArray(input.names) ? input.names.filter(name => typeof name === 'string').join(', ') : '';
	if (names) { return names.length > 120 ? `${names.slice(0, 117)}…` : names; }
	const place = typeof input.architecture === 'string' && input.architecture.trim() && input.architecture !== '*' ? `${input.architecture.trim()}: ` : '';
	for (const key of ['query', 'address', 'id', 'from', 'skill', 'filePath', 'path', 'pattern', 'command', 'url', 'title', 'description']) {
		const value = input[key];
		if (typeof value === 'string' && value.trim()) {
			const line = place + value.trim().split(/\r?\n/)[0];
			return line.length > 120 ? `${line.slice(0, 117)}…` : line;
		}
	}
	return undefined;
}

const ASKING = String.raw`^\W*(?:(?:hi|hello|hey|please|ok|okay|now|yes|and|then|also)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i(?:'d like| want| need) (?:you )?to\s+|let'?s\s+)?`;
const CHANGE = new RegExp(ASKING + String.raw`(?:add|apply|attach|build|change|connect|convert|create|delete|design|disable|do (?:it|that|this)|draw|enable|encrypt|fix|generate|go ahead|harden|implement|improve|increase|insert|link|lock down|lower|make|move|open|peer|protect|put|reduce|refactor|remove|rename|replace|resize|restrict|scale|secure|separate|set|split|swap|switch|tag|turn|update|upgrade|use)\b`, 'i');

/** True for "add a subnet" and "yes, do it", not for "what is a subnet?". Only then may a change go straight onto the canvas. */
export function asksForChange(text: string): boolean {
	return CHANGE.test(text.trim()) || /^\W*(?:yes|yep|sure|please do)\W*$/i.test(text);
}

/** True for "build me a web shop" and "can you create a hub and spoke network?", not for "how do I build a VPN?". */
export function asksForDesign(text: string): boolean {
	return /^\W*(?:(?:hi|hello|hey|please|ok|okay|now)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i(?:'d like| want| need) (?:you )?to\s+|let'?s\s+)?(?:build|create|design|make|draw|generate|set up)\b(?! (?:me |us )?(?:a |an |some )?(?:quiz|question|summary|list|table|document|plan for me to learn))/i.test(text.trim());
}

const SEVERAL = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|several|multiple|few)\s+(?:[\w-]+\s+){0,3}(?:projects|architectures|designs)\b/i;

/** True for "build 5 projects and document them": each gets an architecture of its own, so nothing goes onto the open canvas first. */
export function asksForSeveral(text: string): boolean { return asksForDesign(text) && SEVERAL.test(text); }

/** A short session title from the first prompt. */
export function sessionTitle(prompt: string): string {
	const line = prompt.trim().split(/\r?\n/)[0].replace(/\s+/g, ' ');
	return line.length > 60 ? `${line.slice(0, 57)}…` : line || 'New chat';
}

// ---------------------------------------------------------------------------------------------
// Staying up: recovery after a crash, and drawing only what changed

const RECOVERY_DELAYS_MS = [500, 3000, 10_000];
/** Crashes further apart than this do not count together. */
export const RECOVERY_WINDOW_MS = 5 * 60 * 1000;

/** How long to wait before starting the engine again after its nth crash in a row, or undefined to stop trying. */
export function recoveryDelay(crashes: number): number | undefined {
	return RECOVERY_DELAYS_MS[crashes - 1];
}

export interface ThreadPart { readonly key: string; readonly html: string }

/** What a panel that shows `previous` needs to show `parts`: the order, and the parts that are new or different. */
export function threadDelta(previous: ReadonlyMap<string, string>, parts: readonly ThreadPart[]): { readonly order: string[]; readonly changed: Record<string, string>; readonly next: Map<string, string> } {
	const next = new Map<string, string>();
	const changed: Record<string, string> = {};
	for (const { key, html } of parts) {
		if (previous.get(key) !== html) { changed[key] = html; }
		next.set(key, html);
	}
	return { order: [...next.keys()], changed, next };
}
