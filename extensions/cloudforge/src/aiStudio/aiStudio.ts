/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio (phase C): the chat panel on CloudForge's own agent engine (the cloudforge-agent
// fork of OpenCode). The extension host starts the engine for the open architecture, gives it
//  - the CloudForge plugin (Architect, Teach and Reviewer agents, the context graph tools, the .tf edit guard),
//  - the engine context file, so the graph tools see the service's parsed graph,
//  - a scoped MCP grant to the CloudForge service, so agents can submit proposals (verified, never written),
//  - the model bridge, so models come from CloudForge AI Providers without handing keys to the engine,
// and draws the engine's event feed. Terraform is never applied from here.

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import {
	Disposable,
	StatusBarAlignment,
	Uri,
	ViewColumn,
	ProgressLocation,
	commands,
	env,
	l10n,
	window,
	workspace,
	type Event,
	type ExtensionContext,
	type Webview,
	type WebviewPanel,
	type WebviewView,
	type WebviewViewProvider
} from 'vscode';
import { buildMcpServerLaunchConfig, parseIssuedMcpGrant } from '../learning/model';
import {
	BRIDGE_KEY_ENV,
	BRIDGE_PROVIDER_ID,
	allowedModels,
	modelLabel,
	type StudioAccount,
	answerPermission,
	applyEvent,
	architectureFolder,
	bridgeProviderConfig,
	emptyTranscript,
	engineCandidates,
	engineContext,
	engineLayout,
	sessionTitle,
	type EngineLayout,
	type StudioEvent,
	type Transcript
} from './aiStudioModel.ts';
import { QUICK_ACTIONS, renderAccounts, buildStudioHtml, renderEngineState, renderStudioEmpty, renderStudioHeader, renderStudioItem, type EngineStatus } from './aiStudioView.ts';
import { startModelBridge, type ModelBridge } from './modelBridge.ts';
import { addComment, canvasComments, commentsFileFor, nodeAddress, readComments, replyToComment, resolveComment, type StoredComment } from './canvasComments.ts';
import type { CanvasCommentAction, CanvasComments } from '../canvas/protocol.ts';
import { renderComments } from './aiStudioView.ts';

export const AI_STUDIO_VIEW_ID = 'cloudforge.aiStudio';
const AI_STUDIO_PANEL_TYPE = 'cloudforge.aiStudioPanel';
const AGENT_STATE_KEY = 'cloudforge.aiStudio.agent';
const MODEL_STATE_KEY = 'cloudforge.aiStudio.model';
const GRANT_LABEL = 'cloudforge-ai-studio';

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } };

interface GraphScope {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
	readonly nodes: readonly { readonly sourceFile?: string; readonly sourceLine?: number; readonly kind?: string; readonly resourceType?: string | null; readonly name?: string }[];
	readonly diagnostics: readonly unknown[];
}

export interface AiStudioHost {
	callService<T>(method: string, params: Record<string, unknown>): Promise<ServiceResult<T>>;
	getGraph(): GraphScope | undefined;
	architectureName(): string | undefined;
	readonly onDidChangeGraph: Event<unknown>;
	/** Draws comment pins on the canvas tab of this architecture, if one is open. */
	setCanvasComments?(scope: { workspaceId: string; architectureId: string }, data: CanvasComments | null): void;
	/** Shows the canvas of the open architecture and makes it the active editor. */
	revealCanvas?(): Promise<boolean>;
}

// The parts of the bundled engine module (cloudforge-agent-studio.cjs) used here.
interface StudioModel { readonly providerID: string; readonly id: string; readonly name: string }
interface StudioAgent { readonly id: string; readonly name: string; readonly description?: string }
interface Running { readonly url: string; readonly headers: Readonly<Record<string, string>>; stop(): Promise<void> }
interface Connection {
	agents(): Promise<StudioAgent[]>;
	models(): Promise<{ readonly models: StudioModel[]; readonly default?: StudioModel }>;
	create(input: { agent?: string; model?: StudioModel; title?: string }): Promise<{ id: string }>;
	prompt(sessionID: string, text: string): Promise<void>;
	switchAgent(sessionID: string, agent: string): Promise<void>;
	switchModel(sessionID: string, model: StudioModel): Promise<void>;
	interrupt(sessionID: string): Promise<void>;
	reply(sessionID: string, requestID: string, decision: 'once' | 'always' | 'reject'): Promise<void>;
	events(listener: (event: StudioEvent) => void, signal: AbortSignal): Promise<void>;
	// Subscriptions (engine 16 Dec and later; older engines lack them, so every call is guarded).
	accounts?(): Promise<StudioAccount[]>;
	connectClaude?(): Promise<void>;
	signInChatGPT?(): Promise<{ attemptID: string; url: string; instructions: string; mode: 'auto' | 'code'; expires: number }>;
	signInStatus?(attemptID: string): Promise<{ status: string; message?: string }>;
	completeSignIn?(attemptID: string, code?: string): Promise<void>;
	cancelSignIn?(attemptID: string): Promise<void>;
}
interface EngineModule {
	readonly Engine: { start(input: Record<string, unknown>): Promise<Running> };
	readonly Studio: { connect(engine: Running, directory: string): Connection };
}

interface Live {
	readonly key: string;
	readonly running: Running;
	readonly connection: Connection;
	readonly abort: AbortController;
	readonly grantId?: string;
	readonly directory: string;
}

const modelKey = (model: StudioModel) => `${model.providerID}/${model.id}`;

function locateEngine(): { layout?: EngineLayout; searched: string[] } {
	const setting = workspace.getConfiguration('cloudforge.aiStudio').get<string>('enginePath');
	const searched = engineCandidates(setting, env.appRoot);
	for (const dir of searched) {
		const layout = engineLayout(dir, process.platform);
		if (existsSync(layout.exe) && existsSync(layout.studio) && existsSync(path.join(layout.plugin, 'index.js'))) {
			return { layout, searched };
		}
	}
	return { searched };
}

class AiStudioProvider implements WebviewViewProvider, Disposable {
	private view: WebviewView | undefined;
	/** AI Studio in an editor tab, which can sit beside the canvas or move to its own window. */
	private panel: WebviewPanel | undefined;
	private commentsWatcher: FSWatcher | undefined;
	private commentsTimer: ReturnType<typeof setTimeout> | undefined;
	private comments: StoredComment[] = [];
	private focusedComment: string | undefined;
	private engine: EngineStatus = { state: 'starting' };
	private live: Live | undefined;
	private starting: Promise<Live | undefined> | undefined;
	private bridge: Promise<ModelBridge> | undefined;
	private transcript: Transcript = emptyTranscript;
	private agents: StudioAgent[] = [];
	private models: StudioModel[] = [];
	private accounts: StudioAccount[] = [];
	private agentId: string | undefined;
	private model: string | undefined;
	private renderTimer: ReturnType<typeof setTimeout> | undefined;
	private writtenRevision: string | undefined;
	private readonly disposables: Disposable[] = [];

	constructor(private readonly context: ExtensionContext, private readonly host: AiStudioHost) {
		this.agentId = context.globalState.get<string>(AGENT_STATE_KEY);
		this.model = context.globalState.get<string>(MODEL_STATE_KEY);
		this.disposables.push(host.onDidChangeGraph(() => { void this.onGraph(); }));
		this.watchComments();
	}

	private webviews(): Webview[] {
		return [this.view?.webview, this.panel?.webview].filter((w): w is Webview => !!w);
	}

	private setupWebview(webview: Webview): void {
		webview.options = { enableScripts: true, localResourceRoots: [] };
		webview.html = buildStudioHtml(randomBytes(16).toString('base64'), webview.cspSource);
		this.disposables.push(webview.onDidReceiveMessage(message => { void this.onMessage(message); }));
	}

	resolveWebviewView(view: WebviewView): void {
		this.view = view;
		this.setupWebview(view.webview);
		this.disposables.push(view.onDidDispose(() => { this.view = undefined; }));
		void this.ensure();
	}

	/** Opens (or shows) AI Studio as an editor tab. Both places show the same conversation. */
	openPanel(column: ViewColumn = ViewColumn.Beside, preserveFocus = false): void {
		if (this.panel) {
			this.panel.reveal(column, preserveFocus);
			return;
		}
		const panel = window.createWebviewPanel(AI_STUDIO_PANEL_TYPE, l10n.t('AI Studio'), { viewColumn: column, preserveFocus }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
		this.panel = panel;
		this.setupWebview(panel.webview);
		panel.onDidDispose(() => { this.panel = undefined; });
		void this.ensure();
		this.render();
	}

	/**
	 * AI Studio and the canvas together in their own window: the canvas tab moves to a new window and
	 * AI Studio opens beside it there.
	 */
	async detachWithCanvas(): Promise<void> {
		const shown = await this.host.revealCanvas?.();
		if (!shown) {
			void window.showInformationMessage(l10n.t('Open an architecture in CloudForge first.'));
			return;
		}
		await commands.executeCommand('workbench.action.moveEditorToNewWindow');
		// A panel in the main window cannot follow; open a fresh one next to the moved canvas.
		this.panel?.dispose();
		this.openPanel(ViewColumn.Beside, false);
	}

	// ----- canvas comments

	private commentsFile(architectureId: string): string {
		return commentsFileFor(this.dataRoot(), architectureId);
	}

	/** Agents (any harness) and people write the comment files; any change is redrawn on the canvas and here. */
	private watchComments(): void {
		const dir = path.dirname(this.commentsFile('x'));
		try {
			mkdirSync(dir, { recursive: true });
			this.commentsWatcher = watch(dir, () => this.scheduleComments());
		} catch {
			this.commentsWatcher = undefined;
		}
		this.loadComments();
	}

	private scheduleComments(): void {
		if (this.commentsTimer) {
			return;
		}
		this.commentsTimer = setTimeout(() => {
			this.commentsTimer = undefined;
			this.loadComments();
		}, 120);
	}

	/** Reads the open architecture's comments and sends the open ones to its canvas tab. */
	loadComments(): void {
		const graph = this.host.getGraph();
		this.comments = graph ? readComments(this.commentsFile(graph.architectureId)) : [];
		if (graph) {
			this.host.setCanvasComments?.({ workspaceId: graph.workspaceId, architectureId: graph.architectureId }, canvasComments(this.comments));
		}
		this.render();
	}

	async commentAction(action: CanvasCommentAction | 'reply', id: string): Promise<void> {
		const graph = this.host.getGraph();
		const comment = this.comments.find(c => c.id === id);
		if (!graph || !comment) {
			return;
		}
		const file = this.commentsFile(graph.architectureId);
		switch (action) {
			case 'open':
				this.focusedComment = id;
				await this.reveal();
				this.render();
				return;
			case 'resolve':
				resolveComment(file, id);
				this.loadComments();
				return;
			case 'reply': {
				const text = await window.showInputBox({ title: l10n.t('Reply to the comment on {0}', comment.target), prompt: comment.text });
				if (text?.trim()) {
					replyToComment(file, id, { text, author: 'user' });
					this.loadComments();
				}
				return;
			}
			case 'ask':
				this.focusedComment = id;
				await this.reveal(`Look at canvas comment ${id} on ${comment.target} ("${comment.text.slice(0, 200)}"). Check it against the graph and answer it with cloudforge_comment reply_to=${id}.`);
				return;
		}
	}

	/** A person's own comment on a block, picked from the open architecture. */
	async addUserComment(target?: string): Promise<void> {
		const graph = this.host.getGraph();
		if (!graph) {
			void window.showInformationMessage(l10n.t('Open an architecture in CloudForge first.'));
			return;
		}
		const blocks = graph.nodes.flatMap(n => {
			const address = nodeAddress(n);
			return address ? [{ label: address, description: n.sourceFile, node: n }] : [];
		});
		const picked = target ? blocks.find(b => b.label === target) : await window.showQuickPick(blocks, { title: l10n.t('Comment on which block?'), matchOnDescription: true });
		if (!picked) {
			return;
		}
		const text = await window.showInputBox({ title: l10n.t('Comment on {0}', picked.label), prompt: l10n.t('Agents can read and answer it with cloudforge_comments.') });
		if (!text?.trim()) {
			return;
		}
		addComment(this.commentsFile(graph.architectureId), { target: picked.label, text, author: 'user', sourceFile: picked.node.sourceFile, line: picked.node.sourceLine });
		this.loadComments();
	}

	// ----- engine

	private dataRoot(): string {
		return path.join(this.context.globalStorageUri.fsPath, 'agent');
	}

	private contextFile(architectureId: string): string {
		return path.join(this.dataRoot(), 'context', `${architectureId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
	}

	/** Writes the engine context file for the open architecture. The plugin re-reads it when its revision changes. */
	private async writeContext(graph: GraphScope): Promise<string | undefined> {
		const raw = await this.host.callService<unknown>('readArchitecture', { workspaceId: graph.workspaceId, architectureId: graph.architectureId });
		const file = raw.ok ? engineContext(raw.value, this.host.architectureName()) : undefined;
		if (!file) {
			return undefined;
		}
		const target = this.contextFile(graph.architectureId);
		await mkdir(path.dirname(target), { recursive: true });
		await writeFile(target, JSON.stringify(file), 'utf8');
		return target;
	}

	/** The architecture folder, from the URI the service gives for one of its root-level files. */
	private async folderOf(graph: GraphScope): Promise<string | undefined> {
		const file = graph.nodes.map(n => n.sourceFile).find((f): f is string => !!f && !/[\\/]/.test(f))
			?? graph.nodes.map(n => n.sourceFile).find((f): f is string => !!f);
		if (!file) {
			return undefined;
		}
		const result = await commands.executeCommand<unknown>('_cloudforge.sourceFileUris', graph.workspaceId, graph.architectureId, graph.sourceRevision, [file]).then(r => r, () => undefined);
		const value = typeof result === 'object' && result !== null && (result as { ok?: unknown }).ok === true ? (result as { value?: unknown }).value : undefined;
		const uri = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[file] : undefined;
		return typeof uri === 'string' && uri.startsWith('file:') ? architectureFolder(file, Uri.parse(uri).fsPath) : undefined;
	}

	private async issueGrant(graph: GraphScope): Promise<{ grantId: string; command: string[]; environment: Record<string, string> } | undefined> {
		const issued = await this.host.callService<unknown>('issueMcpGrant', { workspaceId: graph.workspaceId, architectureId: graph.architectureId, clientLabel: GRANT_LABEL, ttlMinutes: 1440 });
		const grant = issued.ok ? parseIssuedMcpGrant(issued.value) : undefined;
		if (!grant) {
			return undefined;
		}
		const launch = buildMcpServerLaunchConfig(grant);
		const environment = Object.fromEntries(Object.entries(launch.env).flatMap(([k, v]) => v === null ? [] : [[k, String(v)]]));
		return { grantId: grant.grantId, command: [launch.command, ...launch.args], environment };
	}

	private wantedKey(): string {
		return this.host.getGraph()?.architectureId ?? '(none)';
	}

	/** Starts the engine for the open architecture, or returns the running one. */
	private ensure(): Promise<Live | undefined> {
		if (this.live && this.live.key === this.wantedKey()) {
			return Promise.resolve(this.live);
		}
		if (this.live && this.transcript.busy) {
			// Never pull the engine out from under a running turn; switch once it is idle.
			return Promise.resolve(this.live);
		}
		return this.starting ??= this.start().finally(() => { this.starting = undefined; });
	}

	private async start(): Promise<Live | undefined> {
		await this.stopLive();
		const located = locateEngine();
		if (!located.layout) {
			this.engine = { state: 'missing', searched: located.searched };
			this.render();
			return undefined;
		}
		const layout = located.layout;
		this.engine = { state: 'starting' };
		this.render();
		const key = this.wantedKey();
		const graph = this.host.getGraph();
		let grantId: string | undefined;
		try {
			const bridge = await (this.bridge ??= startModelBridge());
			const { models } = await bridge.models();
			const directory = (graph && await this.folderOf(graph)) ?? workspace.workspaceFolders?.[0]?.uri.fsPath ?? path.join(this.dataRoot(), 'scratch');
			await mkdir(directory, { recursive: true });
			const engineFile = graph ? await this.writeContext(graph) : undefined;
			this.writtenRevision = graph?.sourceRevision;
			const grant = graph ? await this.issueGrant(graph) : undefined;
			grantId = grant?.grantId;
			const loaded: EngineModule = createRequire(layout.studio)(layout.studio);
			const running = await loaded.Engine.start({
				command: [layout.exe],
				dataRoot: this.dataRoot(),
				cwd: directory,
				base: { ...process.env, [BRIDGE_KEY_ENV]: bridge.key },
				extras: {
					plugin: { dir: layout.plugin, options: { engineFile, cache: path.join(this.dataRoot(), 'context', 'graph-cache.json'), commentsFile: graph ? this.commentsFile(graph.architectureId) : undefined } },
					mcp: grant ? { cloudforge: { command: grant.command, environment: grant.environment } } : undefined,
					providers: models.length ? bridgeProviderConfig(bridge.baseURL, models) : undefined
				}
			});
			const connection = loaded.Studio.connect(running, directory);
			const abort = new AbortController();
			const live: Live = { key, running, connection, abort, grantId, directory };
			this.live = live;
			this.transcript = emptyTranscript;
			void connection.events(event => this.onEvent(event), abort.signal);
			this.engine = { state: 'ready' };
			await this.loadChoices(live);
			this.render();
			return live;
		} catch (error) {
			if (grantId) {
				void this.host.callService('revokeMcpGrant', { grantId }).catch(() => undefined);
			}
			this.engine = { state: 'failed', message: error instanceof Error ? error.message : String(error) };
			this.render();
			return undefined;
		}
	}

	/** Plugins and models load in the background after the engine starts, so this polls briefly. */
	private async loadChoices(live: Live, attempts = 20): Promise<void> {
		for (let attempt = 0; attempt < attempts && this.live === live; attempt++) {
			const [agents, models, accounts] = await Promise.all([
				live.connection.agents().catch(() => []),
				live.connection.models().catch(() => ({ models: [] as StudioModel[], default: undefined })),
				live.connection.accounts?.().catch(() => []) ?? Promise.resolve([])
			]);
			this.agents = agents;
			this.accounts = accounts;
			// CloudForge's own models and connected subscriptions only. The engine also lists providers it finds
			// credentials for in the environment (for example AWS keys kept for Terraform), and prompts must never go
			// there by surprise.
			const subscriptions = workspace.getConfiguration('cloudforge.aiStudio').get<boolean>('subscriptions', true);
			this.models = allowedModels(models.models, accounts, subscriptions);
			if (!this.agentId || !agents.some(a => a.id === this.agentId)) {
				this.agentId = agents[0]?.id;
			}
			if (!this.model || !this.models.some(m => modelKey(m) === this.model)) {
				const preferred = this.models.find(m => models.default && modelKey(m) === modelKey(models.default)) ?? this.models[0];
				this.model = preferred ? modelKey(preferred) : undefined;
			}
			if (agents.some(a => a.id === 'architect') && this.models.length) {
				return;
			}
			await new Promise(resolve => setTimeout(resolve, 250));
		}
	}

	private async stopLive(): Promise<void> {
		const live = this.live;
		this.live = undefined;
		if (!live) {
			return;
		}
		live.abort.abort();
		await live.running.stop().catch(() => undefined);
		if (live.grantId) {
			await this.host.callService('revokeMcpGrant', { grantId: live.grantId }).catch(() => undefined);
		}
	}

	private async onGraph(): Promise<void> {
		const graph = this.host.getGraph();
		if (this.live && graph && this.live.key === graph.architectureId && graph.sourceRevision !== this.writtenRevision) {
			this.writtenRevision = graph.sourceRevision;
			// Same architecture, new revision: refresh the context file; the plugin picks it up on its next call.
			await this.writeContext(graph).catch(() => undefined);
		}
		this.loadComments();
	}

	// ----- conversation

	private onEvent(event: StudioEvent): void {
		if (event.type === 'disconnected') {
			this.engine = { state: 'failed', message: event.message };
			this.live = undefined;
		}
		this.transcript = applyEvent(this.transcript, event);
		this.scheduleRender();
	}

	private selectedModel(): StudioModel | undefined {
		return this.models.find(m => modelKey(m) === this.model);
	}

	private notice(text: string, tone: 'info' | 'warning' | 'error' = 'info'): void {
		this.transcript = { ...this.transcript, items: [...this.transcript.items, { kind: 'notice', id: `notice-${this.transcript.items.length}`, text, tone }] };
		this.render();
	}

	async send(text: string): Promise<void> {
		const live = await this.ensure();
		if (!live) {
			return;
		}
		const model = this.selectedModel();
		if (!model) {
			this.notice(l10n.t('Connect a model in CloudForge AI Providers first.'), 'warning');
			return;
		}
		try {
			let sessionID = this.transcript.sessionID;
			if (!sessionID) {
				sessionID = (await live.connection.create({ agent: this.agentId, model, title: sessionTitle(text) })).id;
				this.transcript = { ...this.transcript, sessionID };
			}
			this.transcript = { ...this.transcript, busy: true, items: [...this.transcript.items, { kind: 'user', id: `user-${this.transcript.items.length}`, text }] };
			this.render();
			await live.connection.prompt(sessionID, text);
		} catch (error) {
			this.transcript = { ...this.transcript, busy: false };
			this.notice(error instanceof Error ? error.message : String(error), 'error');
		}
	}

	private async onMessage(message: unknown): Promise<void> {
		if (typeof message !== 'object' || message === null) {
			return;
		}
		const m = message as { type?: string; text?: unknown; id?: unknown; key?: unknown; action?: unknown; answer?: unknown };
		const live = this.live;
		const sessionID = this.transcript.sessionID;
		switch (m.type) {
			case 'ready':
				this.render();
				return;
			case 'send':
				if (typeof m.text === 'string' && m.text.trim()) {
					await this.send(m.text.trim());
				}
				return;
			case 'stop':
				if (live && sessionID) {
					await live.connection.interrupt(sessionID).catch(() => undefined);
				}
				return;
			case 'agent':
				if (typeof m.id === 'string' && this.agents.some(a => a.id === m.id)) {
					this.agentId = m.id;
					void this.context.globalState.update(AGENT_STATE_KEY, m.id);
					if (live && sessionID) {
						await live.connection.switchAgent(sessionID, m.id).catch(error => this.notice(String(error), 'error'));
					}
				}
				return;
			case 'model': {
				const model = this.models.find(x => modelKey(x) === m.key);
				if (model) {
					this.model = modelKey(model);
					void this.context.globalState.update(MODEL_STATE_KEY, this.model);
					if (live && sessionID) {
						await live.connection.switchModel(sessionID, model).catch(error => this.notice(String(error), 'error'));
					}
				}
				return;
			}
			case 'action':
				return this.onAction(String(m.action), typeof m.id === 'string' ? m.id : undefined, m.answer);
		}
	}

	private async onAction(action: string, id: string | undefined, answer: unknown): Promise<void> {
		switch (action) {
			case 'quick': {
				const quick = QUICK_ACTIONS.find(q => q.id === id);
				if (quick) {
					await this.quick(quick.agent, quick.prompt);
				}
				return;
			}
			case 'new':
				await this.newChat();
				return;
			case 'permission': {
				const sessionID = this.transcript.sessionID;
				if (id && this.live && sessionID && (answer === 'once' || answer === 'always' || answer === 'reject')) {
					this.transcript = answerPermission(this.transcript, id, answer);
					this.render();
					await this.live.connection.reply(sessionID, id, answer).catch(error => this.notice(String(error), 'error'));
				}
				return;
			}
			case 'configureModels':
				await commands.executeCommand('cloudforge.configureAiProviders');
				return;
			case 'openSettings':
				await commands.executeCommand('workbench.action.openSettings', 'cloudforge.aiStudio');
				return;
			case 'restart':
				await this.restart();
				return;
			case 'commentResolve':
			case 'commentAsk':
			case 'commentReply':
			case 'commentOpen':
				if (id) {
					await this.commentAction(action === 'commentResolve' ? 'resolve' : action === 'commentAsk' ? 'ask' : action === 'commentReply' ? 'reply' : 'open', id);
				}
				return;
			case 'connectClaude':
				await this.connectClaude();
				return;
			case 'claudeLogin':
				this.claudeLogin();
				return;
			case 'signInChatGPT':
				await this.signInChatGPT();
				return;
			case 'commentAdd':
				await this.addUserComment();
				return;
			case 'chooseAssistant':
				await commands.executeCommand('cloudforge.aiStudio.chooseAssistant');
				return;
			case 'openInEditor':
				this.openPanel();
				return;
			case 'detach':
				await this.detachWithCanvas();
				return;
		}
	}

	// ----- subscriptions

	/** Uses the Claude Code login on this computer. Models appear once Claude Code reports them. */
	async connectClaude(): Promise<void> {
		const live = await this.ensure();
		if (!live?.connection.connectClaude) {
			this.notice(l10n.t('This AI engine is too old for subscriptions. Update CloudForge.'), 'warning');
			return;
		}
		await live.connection.connectClaude().catch(error => this.notice(String(error), 'error'));
		await this.waitForAccount(live, 'claude');
		const claude = this.accounts.find(a => a.id === 'claude');
		if (claude?.problem) {
			const signIn = l10n.t('Sign in to Claude');
			const install = l10n.t('Install Claude Code');
			const choice = await window.showWarningMessage(claude.problem.message, ...(claude.problem.url ? [install] : [signIn]));
			if (choice === install && claude.problem.url) {
				await env.openExternal(Uri.parse(claude.problem.url));
			} else if (choice === signIn) {
				this.claudeLogin();
			}
		}
	}

	/** `claude auth login` in a terminal; AI Studio checks again on the next New chat. */
	claudeLogin(): void {
		const terminal = window.createTerminal({ name: l10n.t('Claude sign-in') });
		terminal.show();
		terminal.sendText('claude auth login');
		this.notice(l10n.t('Finish signing in to Claude in the terminal, then start a New chat.'));
	}

	/** Sign in with ChatGPT in the browser. The engine keeps the token; CloudForge never sees it. */
	async signInChatGPT(): Promise<void> {
		const live = await this.ensure();
		const connection = live?.connection;
		if (!live || !connection?.signInChatGPT || !connection.signInStatus || !connection.completeSignIn) {
			this.notice(l10n.t('This AI engine is too old for subscriptions. Update CloudForge.'), 'warning');
			return;
		}
		try {
			const attempt = await connection.signInChatGPT();
			await env.openExternal(Uri.parse(attempt.url));
			if (attempt.mode === 'code') {
				const code = await window.showInputBox({ title: l10n.t('Sign in with ChatGPT'), prompt: attempt.instructions, ignoreFocusOut: true });
				if (!code?.trim()) {
					await connection.cancelSignIn?.(attempt.attemptID);
					return;
				}
				await connection.completeSignIn(attempt.attemptID, code.trim());
			} else {
				const result = await window.withProgress({ location: ProgressLocation.Notification, title: l10n.t('Waiting for ChatGPT sign-in in your browser…'), cancellable: true }, async (_progress, token) => {
					while (Date.now() < attempt.expires && !token.isCancellationRequested) {
						const status = await connection.signInStatus!(attempt.attemptID);
						if (status.status !== 'pending') {
							return status;
						}
						await new Promise(resolve => setTimeout(resolve, 1500));
					}
					await connection.cancelSignIn?.(attempt.attemptID);
					return { status: token.isCancellationRequested ? 'cancelled' : 'expired' };
				});
				if (result.status !== 'complete') {
					if (result.status !== 'cancelled') {
						this.notice(l10n.t('ChatGPT sign-in did not finish: {0}', 'message' in result && result.message ? result.message : result.status), 'warning');
					}
					return;
				}
			}
			await this.waitForAccount(live, 'chatgpt');
			this.notice(l10n.t('Signed in with ChatGPT. Pick a ChatGPT model in the model list.'));
		} catch (error) {
			this.notice(error instanceof Error ? error.message : String(error), 'error');
		}
	}

	/** Reloads accounts and models until the account is usable, or a few seconds pass. */
	private async waitForAccount(live: Live, id: StudioAccount['id']): Promise<void> {
		for (let attempt = 0; attempt < 24 && this.live === live; attempt++) {
			await this.loadChoices(live, 1);
			const account = this.accounts.find(a => a.id === id);
			if (account?.problem || (account?.connected && this.models.some(m => m.providerID === account.providerID))) {
				break;
			}
			await new Promise(resolve => setTimeout(resolve, 500));
		}
		this.render();
	}

	/** Starts a fresh chat with an agent and a prompt, as the quick actions and commands do. */
	async quick(agent: string, prompt: string): Promise<void> {
		if (this.panel) {
			this.panel.reveal(undefined, false);
		} else {
			await commands.executeCommand(`${AI_STUDIO_VIEW_ID}.focus`);
		}
		await this.newChat();
		if (this.agents.some(a => a.id === agent)) {
			this.agentId = agent;
		}
		await this.send(prompt);
	}

	async newChat(): Promise<void> {
		if (this.live && this.transcript.sessionID && this.transcript.busy) {
			await this.live.connection.interrupt(this.transcript.sessionID).catch(() => undefined);
		}
		this.transcript = emptyTranscript;
		// A new chat is the moment to follow an architecture switch or newly connected models.
		await this.restartIfStale();
		this.render();
	}

	private async restartIfStale(): Promise<void> {
		if (!this.live || this.live.key !== this.wantedKey()) {
			await this.ensure();
			return;
		}
		const bridge = this.bridge ? await this.bridge : undefined;
		const connected = bridge ? (await bridge.models()).models.length : 0;
		const offered = this.models.filter(m => m.providerID === BRIDGE_PROVIDER_ID).length;
		if (connected !== offered) {
			await this.restart();
		}
	}

	async restart(): Promise<void> {
		await this.stopLive();
		await this.ensure();
	}

	async reveal(prompt?: string): Promise<void> {
		// The editor tab wins when it is open, so a detached window keeps the conversation.
		if (this.panel) {
			this.panel.reveal(undefined, false);
		} else {
			await commands.executeCommand(`${AI_STUDIO_VIEW_ID}.focus`);
		}
		await this.ensure();
		if (prompt) {
			await this.send(prompt);
		} else {
			for (const webview of this.webviews()) {
				void webview.postMessage({ type: 'focus' });
			}
		}
	}

	// ----- rendering

	private scheduleRender(): void {
		if (this.renderTimer) {
			return;
		}
		this.renderTimer = setTimeout(() => {
			this.renderTimer = undefined;
			this.render();
		}, 50);
	}

	private render(): void {
		const webviews = this.webviews();
		if (!webviews.length) {
			return;
		}
		const graph = this.host.getGraph();
		const architecture = graph ? { name: this.host.architectureName() ?? graph.architectureId, blocks: graph.nodes.length, problems: graph.diagnostics.length } : undefined;
		const subscriptions = workspace.getConfiguration('cloudforge.aiStudio').get<boolean>('subscriptions', true);
		const accountsHtml = subscriptions ? renderAccounts(this.accounts) : '';
		const state = renderEngineState(this.engine, this.models.length > 0, accountsHtml);
		const comments = architecture && !state ? renderComments(this.comments.filter(c => !c.resolved), this.focusedComment) : '';
		const thread = state || comments + (this.transcript.items.length ? this.transcript.items.map(renderStudioItem).join('') : renderStudioEmpty(!!architecture, accountsHtml));
		const message = {
			type: 'render',
			busy: this.transcript.busy,
			canSend: this.engine.state === 'ready' && this.models.length > 0,
			headerHtml: renderStudioHeader({ engine: this.engine, architecture, agents: this.agents, models: [] }),
			threadHtml: thread,
			agents: this.agents.map(a => ({ value: a.id, label: a.name, title: a.description })),
			agentId: this.agentId,
			models: this.models.map(m => ({ value: modelKey(m), label: modelLabel(m) })),
			modelKey: this.model,
			detached: !!this.panel
		};
		for (const webview of webviews) {
			void webview.postMessage(message);
		}
	}

	dispose(): void {
		if (this.renderTimer) {
			clearTimeout(this.renderTimer);
		}
		void this.stopLive();
		this.commentsWatcher?.close();
		if (this.commentsTimer) {
			clearTimeout(this.commentsTimer);
		}
		this.panel?.dispose();
		void this.bridge?.then(b => b.close()).catch(() => undefined);
		for (const d of this.disposables) {
			d.dispose();
		}
	}
}

/**
 * Which assistant the chat entry points open. AI Studio is always available (command center, status
 * bar, its own view); GitHub Copilot's chat is Code OSS's own and is shown or hidden with
 * `chat.disableAIFeatures`, which CloudForge sets to true by default.
 */
export async function chooseAssistant(): Promise<void> {
	const chat = workspace.getConfiguration('chat');
	const copilotOn = chat.get<boolean>('disableAIFeatures') === false;
	const studioOnly = { label: l10n.t('CloudForge AI Studio'), description: copilotOn ? undefined : l10n.t('current'), detail: l10n.t('Chat icon and Ctrl+Alt+I open AI Studio. GitHub Copilot chat stays hidden.'), copilot: false };
	const both = { label: l10n.t('CloudForge AI Studio and GitHub Copilot'), description: copilotOn ? l10n.t('current') : undefined, detail: l10n.t('Both chat buttons show. Ctrl+Alt+I opens Copilot; the sparkle button and status bar open AI Studio.'), copilot: true };
	const picked = await window.showQuickPick([studioOnly, both], { title: l10n.t('Choose your AI assistant') });
	if (!picked || picked.copilot === copilotOn) {
		return;
	}
	await chat.update('disableAIFeatures', !picked.copilot, true);
	if (picked.copilot) {
		void window.showInformationMessage(l10n.t('GitHub Copilot chat is on. Sign in to GitHub from its chat view to use it. AI Studio stays in the command center and status bar.'));
	}
}

export function activateAiStudio(context: ExtensionContext, host: AiStudioHost): Disposable {
	const provider = new AiStudioProvider(context, host);
	const status = window.createStatusBarItem('cloudforge.aiStudio', StatusBarAlignment.Right, 1000);
	status.name = l10n.t('CloudForge AI Studio');
	status.text = '$(chat-sparkle) AI Studio';
	status.tooltip = l10n.t('Open CloudForge AI Studio (Ctrl+Alt+I)');
	status.command = 'cloudforge.aiStudio.open';
	const showStatus = () => {
		if (workspace.getConfiguration('cloudforge.aiStudio').get<boolean>('statusBar', true)) {
			status.show();
		} else {
			status.hide();
		}
	};
	showStatus();
	return Disposable.from(
		provider,
		status,
		workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('cloudforge.aiStudio.statusBar')) {
				showStatus();
			}
		}),
		window.registerWebviewViewProvider(AI_STUDIO_VIEW_ID, provider, { webviewOptions: { retainContextWhenHidden: true } }),
		commands.registerCommand('cloudforge.aiStudio.open', (prompt?: unknown) => provider.reveal(typeof prompt === 'string' ? prompt : undefined)),
		commands.registerCommand('cloudforge.aiStudio.newChat', () => provider.newChat()),
		...QUICK_ACTIONS.filter(q => q.id !== 'review').map(q => commands.registerCommand(`cloudforge.aiStudio.${q.id}`, () => provider.quick(q.agent, q.prompt))),
		commands.registerCommand('cloudforge.aiStudio.whatIf', async () => {
			const address = await window.showInputBox({
				title: l10n.t('What if…'),
				prompt: l10n.t('The block to change or remove, such as azurerm_subnet.app'),
				validateInput: value => /^[\w.:/-]+\.[\w-]+$/.test(value.trim()) ? undefined : l10n.t('Enter a Terraform address such as azurerm_subnet.app')
			});
			if (address) {
				await provider.quick('architect', `What if I remove ${address.trim()}? Use cloudforge_impact and list what would break.`);
			}
		}),
		commands.registerCommand('cloudforge.aiStudio.restartEngine', () => provider.restart()),
		commands.registerCommand('cloudforge.aiStudio.openInEditor', () => provider.openPanel()),
		commands.registerCommand('cloudforge.aiStudio.detachWithCanvas', () => provider.detachWithCanvas()),
		commands.registerCommand('cloudforge.aiStudio.addComment', (target?: unknown) => provider.addUserComment(typeof target === 'string' ? target : undefined)),
		commands.registerCommand('cloudforge.aiStudio.canvasComment', (action: unknown, id: unknown) => {
			if ((action === 'open' || action === 'resolve' || action === 'ask' || action === 'reply') && typeof id === 'string') {
				return provider.commentAction(action, id);
			}
			return undefined;
		}),
		commands.registerCommand('cloudforge.aiStudio.refreshComments', () => provider.loadComments()),
		commands.registerCommand('cloudforge.aiStudio.chooseAssistant', () => chooseAssistant()),
		commands.registerCommand('cloudforge.aiStudio.useClaude', () => provider.connectClaude()),
		commands.registerCommand('cloudforge.aiStudio.signInChatGPT', () => provider.signInChatGPT())
	);
}
