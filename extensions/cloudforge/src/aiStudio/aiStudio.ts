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

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, watch, type FSWatcher } from 'node:fs';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import {
	Disposable,
	CancellationTokenSource, EventEmitter, LanguageModelChatMessage, McpStdioServerDefinition, lm,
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
import { addComment, askAboutCanvas, canvasComments, commentsFileFor, dropEdits, nodeAddress, readComments, replyToComment, resolveComment, type StoredComment } from './canvasComments.ts';
import { canvasCommentActions, type CanvasAnswer, type CanvasAsk, type CanvasCommentAction, type CanvasComments } from '../canvas/protocol.ts';
import { renderComments } from './aiStudioView.ts';

import type { StudioRequest, StudioState } from '../canvas/studioAi.ts';
import { codexModelId, nativeModels, requestNative, type NativeModel } from './nativeModels.ts';
import { GuidedFlow, type GuidedPreview } from './guidedFlow.ts';
import { matchesTarget, sameModels, scopeKey, editQueue, type Scope } from './guidedDesign.ts';
import { escapeHtml } from '../agent/agentModel.ts';

export const AI_STUDIO_VIEW_ID = 'cloudforge.aiStudio';
const AI_STUDIO_PANEL_TYPE = 'cloudforge.aiStudioPanel';
const AGENT_STATE_KEY = 'cloudforge.aiStudio.agent';
const NATIVE_STATE_KEY = 'cloudforge.aiStudio.guidedNative';
const MODEL_STATE_KEY = 'cloudforge.aiStudio.model';
const BRIEF_KEY = 'cloudforge.aiStudio.pendingBrief';
const GRANT_LABEL = 'cloudforge-ai-studio';

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } };

interface GraphScope {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
	readonly edges?: readonly { readonly fromId: string; readonly toId: string; readonly kind: string }[];
	readonly status?: string;
	readonly nodes: readonly { readonly id?: string; readonly sourceFile?: string; readonly sourceLine?: number; readonly kind?: string; readonly resourceType?: string | null; readonly name?: string }[];
	readonly diagnostics: readonly unknown[];
}

export interface AiStudioHost {
	bindStudio?(handler: (message: StudioRequest) => void): void;
	bindCanvasAsk?(handler: (ask: CanvasAsk) => Promise<CanvasAnswer>): void;
	showStudioState?(scope: Scope, message: StudioState): void;
	setGuidedPreview(scope: Scope, data: GuidedPreview | null): void;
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
	history?(search?: string): Promise<{id: string; title: string}[]>;
	read?(sessionID: string): Promise<{items: Transcript['items']; agent?: string; model?: {id: string; providerID: string}}>;
	branch?(sessionID: string, before?: string): Promise<{id: string}>;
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
	readonly Studio: { readonly supportsContextLease?: boolean; connect(engine: Running, directory: string): Connection };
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
	private guide?: GuidedFlow;
	private native?: NativeModel;
	private readonly codexModel = workspace.getConfiguration('cloudforge.aiStudio').get<string>('codexModel');
	private readonly nativeChoices = nativeModels.map(m => ({ ...m, label: m.command === 'codex' && this.codexModel ? 'Codex · ' + this.codexModel : m.label }));
	private choseBridge = false;
	private asking?: AbortController;
	private commentModel?: string;

	private generation = 0;
	private chatGeneration = 0;
	private dead = false;
	private queue: string[] = [];
	private paused = false;
	private refreshPending = false;
	private consent?: string;
	private approvedModel?: string;
	private currentScope = '';
	private canvasOpen = false;
	private canvasSelection = '';
	private canvasVersion = 0;
	private lastCanvasHtml = '';
	private hasBrief = false;
	private unscopedToolsDisabled = false;
	private readonly contextChange = new EventEmitter<void>();
	private lease?: { sharing: 'graph' | 'comments'; path: string; server: McpStdioServerDefinition; timer: ReturnType<typeof setTimeout> };
	private sharing = false;

	private revokeContext(): void {
		const lease = this.lease;
		if (!lease) { return; }
		this.lease = undefined;
		clearTimeout(lease.timer);
		this.contextChange.fire();
		if (!this.dead) { this.render(); }
		void unlink(lease.path).catch(() => window.showWarningMessage('CloudForge could not remove the shared context file. Access will expire automatically.'));
	}

	private registerContext(): void {
		if (!lm.registerMcpServerDefinitionProvider) { return; }
		// Agent Host projects the published launch command without calling the lazy resolver.
		// Do not advertise a server at all until the user has selected what to share.
		this.disposables.push(this.contextChange, lm.registerMcpServerDefinitionProvider('cloudforge.studioContext', {
			onDidChangeMcpServerDefinitions: this.contextChange.event,
			provideMcpServerDefinitions: () => this.lease && workspace.isTrusted ? [this.lease.server] : []
		}));
	}

	private async shareContext(): Promise<void> {
		if (this.sharing || this.lease) { return; }
		const { layout } = locateEngine();
		const graph = this.host.getGraph();
		const scope = this.currentScope;
		if (!graph || !workspace.isTrusted || !lm.registerMcpServerDefinitionProvider) {
			void window.showInformationMessage('Open a trusted architecture in a desktop with MCP support first.');
			return;
		}
		if (!layout || !existsSync(layout.contextMcp) || !(createRequire(layout.studio)(layout.studio) as EngineModule).Studio.supportsContextLease) {
			void window.showWarningMessage('Update the CloudForge agent bundle to share context with Claude or Codex.');
			return;
		}
		this.sharing = true;
		try {
			const answer = await window.showQuickPick([
				{ sharing: 'graph' as const, label: 'Share graph only', detail: 'Read resource names and relationships.' },
				{ sharing: 'comments' as const, label: 'Share graph and comments', detail: 'Also read every thread, pin comments and reply.' }
			], {
				title: 'Share ' + this.host.architectureName() + ' with enabled Workbench MCP clients including Agent Host for 30 minutes?',
				placeHolder: 'No Terraform files are shared. Press Escape to cancel.'
			});
			if (!answer || scope !== this.currentScope || this.dead) { return; }
			const raw = await this.host.callService('readArchitecture', { workspaceId: graph.workspaceId, architectureId: graph.architectureId, expectedSourceRevision: graph.sourceRevision });
			const context = raw.ok && engineContext(raw.value, this.host.architectureName());
			if (!context || context.sourceRevision !== graph.sourceRevision || scope !== this.currentScope) {
				void window.showWarningMessage(!raw.ok && raw.error.code === 'SCOPE_DENIED'
					? 'Reopen the workspace or reload this window before sharing the architecture.'
					: 'Refresh the architecture before sharing it.');
				return;
			}
			const id = randomBytes(16).toString('hex');
			const dir = path.join(this.dataRoot(), 'shared', id);
			const file = path.join(dir, 'context.json');
			await mkdir(dir, { recursive: true });
			const nodes = context.graph.nodes.map(n => ({ ...n, source: null }));
			await writeFile(file, JSON.stringify({ ...context, limited: true, graph: { nodes, edges: context.graph.edges, diagnostics: [] } }));
			if (scope !== this.currentScope || this.dead || !workspace.isTrusted) { await unlink(file); return; }
			const ttl = 30 * 60 * 1000;
			const args = [layout.contextMcp, '--root', dir, '--engine', file, '--author', 'Agent Host', '--lease', file, String(Date.now() + ttl)];
			const { sharing } = answer;
			if (sharing === 'comments') { args.push('--comments', this.commentsFile(graph.architectureId)); }
			const server = new McpStdioServerDefinition('cloudforge_architecture', process.execPath, args, { ELECTRON_RUN_AS_NODE: '1' }, id);
			// Claude inherits the workspace cwd. The absolute --root and --lease scope all reads.
			this.lease = { sharing, path: file, server, timer: setTimeout(() => this.revokeContext(), ttl) };
			this.contextChange.fire();
			this.render();
		} catch {
			void window.showErrorMessage('Could not share this architecture. Check the engine and try again.');
		} finally {
			this.sharing = false;
		}
	}

	private get activeModelKey(): string | undefined {
		if (!this.guide) { return this.model; }
		return this.native?.value ?? (this.choseBridge && this.selectedModel()?.providerID === BRIDGE_PROVIDER_ID ? this.model : undefined);
	}

	private chooseNative(model: NativeModel): void {
		if (!this.guide || this.guide.busy || this.transcript.busy) { return; }
		this.native = model;
		void this.context.globalState.update(NATIVE_STATE_KEY, model.value);
		this.startGuide(this.guide.saveBrief());
	}

	private async guidedRequest(prompt: string, signal: AbortSignal): Promise<string> {
		if (this.native) {
			const modelId = this.native.command === 'codex' ? codexModelId(this.codexModel) : undefined;
			return requestNative({ ...this.native, modelId }, prompt, signal);
		}
		const model = this.choseBridge && this.selectedModel();
		const chat = model && model.providerID === BRIDGE_PROVIDER_ID && (await (await this.bridge)?.models())?.chats.get(model.id);
		signal.throwIfAborted();
		if (!chat) { throw new Error('Select a connected model and retry.'); }
		const token = new CancellationTokenSource();
		const abort = () => token.cancel();
		signal.addEventListener('abort', abort);
		try {
			const response = await chat.sendRequest([LanguageModelChatMessage.User(prompt)], { justification: 'CloudForge guided architecture design' }, token.token);
			let answer = '';
			for await (const part of response.text) {
				signal.throwIfAborted();
				answer += part;
				if (answer.length > 256000) { token.cancel(); throw new Error(); }
			}
			return answer;
		} catch {
			throw new Error('The model did not respond successfully. Check access, model settings and connectivity, then retry.');
		} finally {
			signal.removeEventListener('abort', abort);
			token.dispose();
		}
	}

	private startGuide(reconnectBrief?: string): void {
		if (this.transcript.busy || this.guide?.busy) { return; }
		this.guide?.clear();
		this.guide = new GuidedFlow(this.host, () => this.nativeChoices.find(m => m.value === this.native?.value)?.label ?? (this.choseBridge && this.selectedModel()?.providerID === BRIDGE_PROVIDER_ID ? this.selectedModel()?.name : undefined), (prompt, signal) => this.guidedRequest(prompt, signal), () => this.render(), reconnectBrief, {
			current: () => this.nativeChoices.find(m => m.value === this.native?.value),
			models: this.nativeChoices,
			pick: async choices => (await window.showQuickPick(choices.map(context => ({ label: context.path, context })), {
				title: 'Local Orca coordinator · Choose a trusted worktree for a temporary terminal',
				placeHolder: 'Filter by path. Only task names and status are sent to Orca.'
			}))?.context,
			request: (model, prompt, signal) => requestNative({ ...model, modelId: model.command === 'codex' ? codexModelId(this.codexModel) : undefined }, prompt, signal)
		});
		this.render();
	}

	private async refreshModels(): Promise<void> {
		if (!this.bridge || this.dead) { return; }
		if (this.transcript.busy || this.guide?.busy || this.starting) { this.refreshPending = true; return; }
		this.refreshPending = false;
		const available = (await (await this.bridge).models()).models;
		if (!sameModels(available.map(m => m.key), this.models.map(m => m.id))) {
			this.paused = true;
			this.queue = [];
			if (this.guide && !this.native) { this.startGuide(this.guide.saveBrief()); }
			this.consent = undefined;
			await this.restart();
		}
	}
	private readonly disposables: Disposable[] = [];

	constructor(private readonly context: ExtensionContext, private readonly host: AiStudioHost) {
		this.agentId = context.globalState.get<string>(AGENT_STATE_KEY);
		this.model = context.globalState.get<string>(MODEL_STATE_KEY);
		this.native = nativeModels.find(m => m.value === context.globalState.get(NATIVE_STATE_KEY));
		this.choseBridge = !!this.model;
		if (!context.globalState.get('cloudforge.aiStudio.onboarded')) { this.startGuide(); }
		this.disposables.push(host.onDidChangeGraph(() => { void this.onGraph(); }));
		this.currentScope = scopeKey(host.getGraph());
		host.bindCanvasAsk?.(ask => this.askOnCanvas(ask));
		host.bindStudio?.(message => { void this.handleStudio(message); });
		this.disposables.push(lm.onDidChangeChatModels(() => { queueMicrotask(() => { void this.refreshModels().catch(() => this.notice('Could not refresh models.', 'warning')); }); }));
		void this.context.secrets.get(BRIEF_KEY).then(value => { this.hasBrief = !!value; this.render(); });
		this.registerContext();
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
			this.host.setCanvasComments?.({ workspaceId: graph.workspaceId, architectureId: graph.architectureId }, canvasComments(this.comments, this.commentModel = this.activeModelLabel));
		}
		this.render();
	}

	/** The model that answers comments on the canvas; the canvas names it before anything is sent. */
	private get activeModelLabel(): string | undefined {
		return this.nativeChoices.find(m => m.value === this.native?.value)?.label ?? (this.choseBridge && this.selectedModel()?.providerID === BRIDGE_PROVIDER_ID ? this.selectedModel()?.name : undefined);
	}

	private async askOnCanvas(ask: CanvasAsk): Promise<CanvasAnswer> {
		const graph = this.host.getGraph();
		if (!graph) { return { requestId: ask.requestId, problem: l10n.t('Open an architecture in CloudForge first.') }; }
		if (ask.prompt && this.asking) { return { requestId: ask.requestId, problem: l10n.t('The model is still answering another comment.') }; }
		const node = graph.nodes.find(n => nodeAddress(n) === ask.target);
		const label = this.activeModelLabel;
		const controller = new AbortController();
		if (ask.prompt) { this.asking = controller; }
		try {
			return await askAboutCanvas(this.commentsFile(graph.architectureId), ask, { sourceFile: node?.sourceFile, line: node?.sourceLine }, label ? { label, request: prompt => this.guidedRequest(prompt, controller.signal) } : undefined, () => this.loadComments());
		} finally {
			if (this.asking === controller) { this.asking = undefined; }
		}
	}

	/** Chooses who answers comments: the Claude or Codex account signed in on this computer, or a model from CloudForge's own list. */
	async chooseCommentModel(): Promise<void> {
		if (this.guide?.busy || this.transcript.busy || this.asking) { void window.showInformationMessage(l10n.t('Wait for the current answer first.')); return; }
		const bridge = this.models.filter(m => m.providerID === BRIDGE_PROVIDER_ID);
		const picked = await window.showQuickPick([
			...this.nativeChoices.map(m => ({ label: m.label, description: l10n.t('Your account on this computer'), native: m as NativeModel | undefined, key: undefined as string | undefined })),
			...bridge.map(m => ({ label: m.name, description: l10n.t('Connected in CloudForge'), native: undefined, key: modelKey(m) })),
			...(bridge.length ? [] : [{ label: l10n.t('Another model…'), description: l10n.t('Open AI Studio to connect one'), native: undefined, key: undefined }])
		], { title: l10n.t('Which model answers comments on the canvas?') });
		if (!picked) { return; }
		if (!picked.native && !picked.key) { await this.reveal(); return; }
		this.native = picked.native;
		if (picked.key) { this.model = picked.key; this.choseBridge = true; this.consent = undefined; void this.context.globalState.update(MODEL_STATE_KEY, this.model); }
		void this.context.globalState.update(NATIVE_STATE_KEY, picked.native?.value);
		if (this.guide) { this.startGuide(this.guide.saveBrief()); }
		this.loadComments();
	}

	async commentAction(action: CanvasCommentAction | 'reply', id: string): Promise<void> {
		if (action === 'stop') { this.asking?.abort(); return; }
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
			case 'dismiss':
				dropEdits(file, id);
				this.loadComments();
				return;
			case 'applied':
				replyToComment(file, id, { text: 'Applied the changes.', author: 'user', edits: null });
				resolveComment(file, id);
				this.loadComments();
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
				await this.reveal(`Look at canvas comment ${id} on ${comment.target} ("${comment.text.slice(0, 200)}"). Check it against the graph and answer it with cloudforge_comment reply_to=${id}. When it asks for a change, look the edit up with cloudforge_canvas and send it as edits, so I can apply it on the canvas.`);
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
		return this.consent === this.currentScope ? this.currentScope : 'scratch';
	}

	/** Starts the engine for the open architecture, or returns the running one. */
	private ensure(): Promise<Live | undefined> {
		if (this.live && this.live.key === this.wantedKey()) {
			return Promise.resolve(this.live);
		}
		if (this.dead) { return Promise.resolve(undefined); }
		if (!this.starting) {
			const pending = this.start(this.generation).finally(() => {
				if (this.starting === pending) {
					this.starting = undefined;
					if (this.refreshPending) { void this.refreshModels(); }
				}
			});
			this.starting = pending;
		}
		return this.starting;
	}

	private async start(generation: number): Promise<Live | undefined> {
		await this.stopLive();
		if (generation !== this.generation) { return; }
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
		const graph = key === 'scratch' ? undefined : this.host.getGraph();
		let grantId: string | undefined;
		try {
			const bridge = await (this.bridge ??= startModelBridge());
			const { models } = await bridge.models();
			const directory = graph
				? await this.folderOf(graph) ?? path.join(this.dataRoot(), 'empty', createHash('sha256').update(key).digest('hex'))
				: path.join(this.dataRoot(), 'scratch');
			await mkdir(directory, { recursive: true });
			const engineFile = graph ? await this.writeContext(graph) : undefined;
			if (generation !== this.generation) { return; }
			if (graph && !engineFile) { throw new Error('The architecture context could not be loaded. Refresh it and retry.'); }
			const grant = graph ? await this.issueGrant(graph) : undefined;
			grantId = grant?.grantId;
			const loaded: EngineModule = createRequire(layout.studio)(layout.studio);
			this.unscopedToolsDisabled = loaded.Studio.supportsContextLease === true;
			const running = await loaded.Engine.start({
				command: [layout.exe],
				dataRoot: this.dataRoot(),
				cwd: directory,
				base: { ...process.env, [BRIDGE_KEY_ENV]: bridge.key },
				extras: {
					noTools: !graph,
					plugin: { dir: layout.plugin, options: { engineFile, cache: path.join(this.dataRoot(), 'context', 'graph-cache.json'), commentsFile: graph ? this.commentsFile(graph.architectureId) : undefined } },
					mcp: grant ? { cloudforge: { command: grant.command, environment: grant.environment } } : undefined,
					providers: models.length ? bridgeProviderConfig(bridge.baseURL, models) : undefined
				}
			});
			if (generation !== this.generation || key !== this.wantedKey()) {
				await running.stop();
				if (grantId) { await this.host.callService('revokeMcpGrant', { grantId }); }
				return;
			}
			const connection = loaded.Studio.connect(running, directory);
			const abort = new AbortController();
			const live: Live = { key, running, connection, abort, grantId, directory };
			this.live = live;
			this.transcript = emptyTranscript;
			this.models = [];
			void connection.events(event => { if (this.live === live) { this.onEvent(event); } }, abort.signal);
			this.engine = { state: 'ready' };
			await this.loadChoices(live);
			if (this.live !== live) { return; }
			this.render();
			return live;
		} catch (error) {
			if (grantId) {
				void this.host.callService('revokeMcpGrant', { grantId }).catch(() => undefined);
			}
			if (generation !== this.generation) { return; }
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
			if (this.live !== live) { return; }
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
			// Empty discovery polls must not erase a saved selection before providers load.
			if (this.models.length && (!this.model || !this.models.some(m => modelKey(m) === this.model))) {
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
		const key = scopeKey(this.host.getGraph());
		if (this.currentScope !== key) {
			this.currentScope = key;
			this.canvasOpen = false;
			this.canvasSelection = '';
			this.chatGeneration++;
			this.revokeContext();
			this.guide?.contextChanged();
			this.consent = undefined;
			this.queue = [];
			this.transcript = emptyTranscript;
			this.approvedModel = undefined;
			this.focusedComment = undefined;
			if (this.webviews().length || this.live || this.starting) { await this.restart(); }
		}
		this.loadComments();
	}

	// ----- conversation

	private onEvent(event: StudioEvent): void {
		if (event.type === 'disconnected') {
			this.engine = { state: 'failed', message: event.message };
			void this.stopLive();
		} else if (event.sessionID !== this.transcript.sessionID) { return; }
		if (event.type === 'permission' || event.type === 'failed' || event.type === 'disconnected') { this.paused = true; }
		this.transcript = applyEvent(this.transcript, event);
		this.scheduleRender();
		if (event.type === 'idle') {
			if (this.refreshPending) { void this.refreshModels(); }
			else if (this.queue.length && !this.paused) { void this.send(this.queue.shift()!); }
		}
	}

	private selectedModel(): StudioModel | undefined {
		return this.models.find(m => modelKey(m) === this.model);
	}

	private notice(text: string, tone: 'info' | 'warning' | 'error' = 'info'): void {
		this.transcript = { ...this.transcript, items: [...this.transcript.items, { kind: 'notice', id: `notice-${this.transcript.items.length}`, text, tone }] };
		this.render();
	}

	async send(text: string): Promise<void> {
		if (this.guide) { await this.guide.send(text); if (this.refreshPending) { await this.refreshModels(); } return; }
		if (this.transcript.busy) {
			if (this.queue.length < 20) { this.queue.push(text); }
			this.render();
			return;
		}
		if (!this.host.getGraph() && !this.unscopedToolsDisabled) {
			this.notice('Open an architecture or update the CloudForge agent bundle for tool-free chat.', 'warning');
			return;
		}
		const turn = this.chatGeneration;
		const scope = this.currentScope;
		if (this.host.getGraph() && (this.consent !== scope || this.approvedModel !== this.model)) {
			const destination = this.model;
			const yes = 'Allow architecture chat';
			if (await window.showInformationMessage('Allow ' + (this.selectedModel()?.name ?? 'the selected model') + ' to use architecture tools, files and comments for ' + this.host.architectureName() + '? Guided design shares only the confirmed brief and resource addresses.', {modal:true}, yes) !== yes || scope !== this.currentScope || destination !== this.model) { return; }
			this.approvedModel = destination;
			if (this.consent !== scope) {
				this.consent = scope;
				await this.restart();
			}
			if (destination !== this.model) { return; }
		}
		const live = await this.ensure();
		if (turn !== this.chatGeneration || !live || live !== this.live || scope !== this.currentScope || this.transcript.busy) { return; }
		const model = this.selectedModel();
		if (!model) {
			this.notice(l10n.t('Connect a model in CloudForge AI Providers first.'), 'warning');
			return;
		}
		try {
			this.transcript = { ...this.transcript, busy: true };
			this.render();
			let sessionID = this.transcript.sessionID;
			if (!sessionID) {
				sessionID = (await live.connection.create({ agent: this.agentId, model, title: sessionTitle(text) })).id;
				if (turn !== this.chatGeneration || live !== this.live || !this.transcript.busy) { return; }
				this.transcript = { ...this.transcript, sessionID };
			}
			this.transcript = { ...this.transcript, busy: true, items: [...this.transcript.items, { kind: 'user', id: `user-${this.transcript.items.length}`, text }] };
			this.render();
			await live.connection.prompt(sessionID, text);
		} catch (error) {
			if (turn !== this.chatGeneration || live !== this.live) { return; }
			this.paused = true;
			this.transcript = { ...this.transcript, busy: false };
			this.notice(error instanceof Error ? error.message : String(error), 'error');
		}
	}

	private async handleStudio(m: StudioRequest): Promise<void> {
		if (this.dead || m.scope !== this.currentScope || m.scope !== scopeKey(this.host.getGraph())) { return; }
		if (m.action === 'close') { this.canvasOpen = false; this.canvasSelection = ''; this.guide?.selectResource(''); this.render(); return; }
		if (m.action === 'open' || m.action === 'selection') {
			this.canvasOpen = true;
			this.canvasSelection = m.value;
			if (!this.guide && !this.transcript.busy) { this.startGuide(); }
			if (!this.live && !this.starting) { void this.ensure(); }
			this.guide?.selectResource(m.value);
			this.render();
			return;
		}
		if (!this.canvasOpen || m.version !== this.canvasVersion) { this.render(); return; }
		if (m.action === 'model' || m.action === 'send' || m.action === 'stop') {
			await this.onMessage({ type: m.action, key: m.value, text: m.value, scope: m.scope, modelKey: this.activeModelKey, session: this.transcript.sessionID });
		} else if (m.action === 'guide-exit' || m.action === 'guide-tools') {
			if (this.guide) { await this.onAction('guide-exit', undefined, undefined); }
			await this.reveal();
		} else if (m.action === 'guide-start') {
			this.startGuide();
		} else if (m.action === 'configureModels' || (this.guide && this.lastCanvasHtml.includes('data-action="' + m.action + '"'))) {
			await this.onAction(m.action, m.value, undefined);
		}
	}

	private async onMessage(message: unknown): Promise<void> {
		if (typeof message !== 'object' || message === null) {
			return;
		}
		const m = message as { scope?: unknown; modelKey?: unknown; session?: unknown; type?: string; text?: unknown; id?: unknown; key?: unknown; action?: unknown; answer?: unknown };
		const live = this.live;
		const sessionID = this.transcript.sessionID;
		if (m.type !== 'ready' && !matchesTarget(m, {scope:this.currentScope, modelKey:this.activeModelKey, session:sessionID})) {
			this.render();
			return;
		}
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
				if (this.guide) { this.guide.cancel(); return; }
				this.paused = true;
				this.chatGeneration++;
				if (!sessionID) { this.transcript = { ...this.transcript, busy: false }; this.render(); }
				if (live && sessionID) {
					await live.connection.interrupt(sessionID).catch(() => undefined);
				}
				return;
			case 'agent':
				if (this.guide || this.transcript.busy) { return; }
				if (typeof m.id === 'string' && this.agents.some(a => a.id === m.id)) {
					this.agentId = m.id;
					void this.context.globalState.update(AGENT_STATE_KEY, m.id);
					if (live && sessionID) {
						await live.connection.switchAgent(sessionID, m.id).catch(error => this.notice(String(error), 'error'));
					}
				}
				return;
			case 'model': {
				const native = nativeModels.find(x => x.value === m.key);
				if (native) { this.chooseNative(native); return; }
				const model = this.models.find(x => modelKey(x) === m.key);
				if (model && (!this.guide || model.providerID === BRIDGE_PROVIDER_ID) && !this.transcript.busy && !this.guide?.busy) {
					this.paused = true;
					this.queue = [];
					this.consent = undefined;
					this.model = modelKey(model);
					if (this.guide) {
						this.native = undefined;
						this.choseBridge = true;
						void this.context.globalState.update(NATIVE_STATE_KEY, undefined);
						this.startGuide(this.guide.saveBrief());
					}
					void this.context.globalState.update(MODEL_STATE_KEY, this.model);
					if (live && sessionID) { await this.restart(); } else { this.render(); }
				}
				return;
			}
			case 'action':
				return this.onAction(String(m.action), typeof m.id === 'string' ? m.id : undefined, m.answer);
		}
	}

	private async browse(action: 'history' | 'branch' | 'rewind'): Promise<void> {
		if (this.transcript.busy || this.guide) { return; }
		const scope = this.currentScope;
		if (this.host.getGraph() && this.consent !== scope) {
			if (await window.showInformationMessage('Open chat history and enable architecture tools for ' + this.host.architectureName() + '?', {modal:true}, 'Continue') !== 'Continue' || scope !== this.currentScope) { return; }
			this.consent = scope;
			this.approvedModel = undefined;
			await this.restart();
		}
		const live = await this.ensure();
		const connection = live?.connection;
		if (!connection?.history || !connection.read || !connection.branch) {
			this.notice('Update the CloudForge agent bundle to use conversation history.', 'warning');
			return;
		}
		const original = this.transcript;
		const valid = () => live === this.live && scope === this.currentScope && this.transcript === original && !this.guide;
		try {
			let session = original.sessionID;
			if (action === 'history') {
				const search = await window.showInputBox({title:'Search this project’s conversations', placeHolder:'Enter a search or press Enter for recent conversations'});
				if (search === undefined || !valid()) { return; }
				const rows = await connection.history(search.trim() || undefined);
				if (!valid()) { return; }
				if (!rows.length) { this.notice('No matching conversations.'); return; }
				session = (await window.showQuickPick(rows.map(row => ({label:row.title, id:row.id})), {title:'Resume conversation'}))?.id;
			}
			if (!session || !valid()) { return; }
			let restored = await connection.read(session);
			if (!valid()) { return; }
			if (!restored.model || restored.model.providerID !== BRIDGE_PROVIDER_ID || !this.models.some(m => m.id === restored.model?.id)) {
				this.notice('Reconnect the original model to continue this conversation.', 'warning');
				return;
			}
			if (action !== 'history') {
				let before: string | undefined;
				if (action === 'rewind') {
					const turns = restored.items.flatMap((item,i) => item.kind === 'user' && i > 0 ? [{label:item.text.slice(0,120), id:item.id}] : []);
					if (!turns.length) { this.notice('Rewind becomes available after a second turn.'); return; }
					before = (await window.showQuickPick(turns, {title:'Branch before this prompt · Files stay unchanged'}))?.id;
					if (!before || !valid()) { return; }
				}
				session = (await connection.branch(session, before)).id;
				restored = await connection.read(session);
			}
			if (!valid() || !restored.model || restored.model.providerID !== BRIDGE_PROVIDER_ID || !this.models.some(m => m.id === restored.model?.id)) { return; }
			this.approvedModel = undefined;
			this.model = modelKey({ ...restored.model, name: '' });
			this.agentId = restored.agent;
			this.queue = [];
			this.paused = false;
			this.transcript = {sessionID: session, items: restored.items, busy: false};
			this.render();
		} catch {
			if (valid()) { this.notice('Could not open this conversation. Check its project and model.', 'error'); }
		}
	}

	private async onAction(action: string, id: string | undefined, answer: unknown): Promise<void> {
		if (action === 'resumeBrief' && !this.transcript.busy && !this.guide?.busy) {
			const saved = await this.context.secrets.get(BRIEF_KEY);
			this.startGuide(saved);
			if (!saved) { void window.showInformationMessage('The previous brief has expired.'); }
			await this.context.secrets.delete(BRIEF_KEY);
			this.hasBrief = false;
			this.render();
			return;
		}
		if (action === 'guide') { this.startGuide(); return; }
		if (action.startsWith('guide-') && this.guide) {
			switch (action) {
				case 'guide-provider': {
					const native = nativeModels.find(m => m.value === id);
					if (native) { this.chooseNative(native); }
					return;
				}
				case 'guide-exit':
					this.guide.clear();
					this.guide = undefined;
					void this.context.globalState.update('cloudforge.aiStudio.onboarded', true);
					this.render();
					return;
				case 'guide-open':
				case 'guide-create':
				case 'guide-architecture': {
					const saved = this.guide.saveBrief();
					if (!saved) { return; }
					await this.context.secrets.store(BRIEF_KEY, saved);
					this.hasBrief = true;
					await commands.executeCommand(action === 'guide-create' ? 'cloudforge.createProject' : action === 'guide-architecture' ? 'cloudforge.createArchitecture' : 'cloudforge.openProjectGallery');
					return;
				}
				case 'guide-proposals': await commands.executeCommand('cloudforge.openLearningStudio', 'proposals'); return;
				case 'guide-show': this.guide.show(); return;
				default: await this.guide.action(action.slice(6), id);
			}
			if (this.refreshPending) { await this.refreshModels(); }
			return;
		}
		switch (action) {
			case 'history':
			case 'branch':
			case 'rewind':
				return this.browse(action);
			case 'up':
			case 'remove':
				this.queue = editQueue(this.queue, Number(id), action);
				this.render();
				return;
			case 'resumeQueue':
				if (!this.transcript.busy && this.queue.length) { this.paused = false; await this.send(this.queue.shift()!); }
				return;
			case 'quick': {
				const quick = QUICK_ACTIONS.find(q => q.id === id);
				if (quick) {
					await this.quick(quick.agent, quick.prompt);
				}
				return;
			}
			case 'new':
				if (this.guide?.chatting) { await this.guide.action('new'); return; }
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
			case 'scanLocalModels':
			case 'configureModels':
				await commands.executeCommand(action === 'scanLocalModels' ? 'cloudforge.scanLocalModels' : 'cloudforge.configureAiProviders');
				await this.refreshModels();
				return;
			case 'revokeContext':
				this.revokeContext();
				return;
			case 'contextTools':
				if (!this.host.getGraph()) { void window.showInformationMessage('Open an architecture to share its context.'); return; }
				if (workspace.getConfiguration('chat').get<boolean>('disableAIFeatures')) {
					void window.showInformationMessage('Agent Host requires workbench AI features and an available Claude or Codex SDK. Enable these separately to use the CloudForge context server.');
					return;
				}
				await this.shareContext();
				if (this.lease) { void window.showInformationMessage('Architecture shared for 30 minutes. Start a new Claude or Codex chat and ask it to use cloudforge_architecture. Stop sharing from AI Studio at any time.'); }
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
		this.chatGeneration++;
		this.guide?.clear();
		this.guide = undefined;
		this.queue = [];
		this.paused = false;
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
		const connected = bridge ? (await bridge.models()).models.map(m => m.key) : [];
		const offered = this.models.filter(m => m.providerID === BRIDGE_PROVIDER_ID).map(m => m.id);
		if (!sameModels(connected, offered)) {
			await this.restart();
		}
	}

	async restart(): Promise<void> {
		this.generation++;
		this.starting = undefined;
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
			if (this.guide) { await this.newChat(); }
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
		// The canvas names the model that answers comments, so it hears when that changes.
		if (!this.dead && this.commentModel !== this.activeModelLabel && this.host.getGraph()) { this.loadComments(); return; }
		const webviews = this.webviews();
		if (!webviews.length && !this.canvasOpen) {
			return;
		}
		const graph = this.host.getGraph();
		const architecture = graph ? { name: this.host.architectureName() ?? graph.architectureId, blocks: graph.nodes.length, problems: graph.diagnostics.length } : undefined;
		const subscriptions = workspace.getConfiguration('cloudforge.aiStudio').get<boolean>('subscriptions', true);
		const accountsHtml = subscriptions ? renderAccounts(this.accounts) : '';
		const state = renderEngineState(this.engine, this.models.length > 0, accountsHtml);
		const comments = architecture && !state ? renderComments(this.comments.filter(c => !c.resolved), this.focusedComment) : '';
		const queue = this.queue.map((text,i) => '<div class="note">' + escapeHtml(text) + ' <button data-action="up" data-id="' + i + '">Move up</button> <button data-action="remove" data-id="' + i + '">Remove</button></div>').join('');
		this.guide?.selectResource(this.canvasSelection);
		const thread = this.guide?.html() || state || comments + (this.transcript.items.length ? this.transcript.items.map(renderStudioItem).join('') : renderStudioEmpty(!!architecture, accountsHtml));
		const message = {
			type: 'render',
			busy: this.guide?.busy ?? this.transcript.busy,
			guiding: !!this.guide,
			chatting: !!this.guide?.chatting,
			session: !!this.transcript.sessionID,
			sessionId: this.transcript.sessionID,
			scope: this.currentScope,
			canSend: this.guide?.acceptsText ?? (this.engine.state === 'ready' && this.models.length > 0 && this.queue.length < 20),
			headerHtml: renderStudioHeader({ engine: this.engine, architecture, agents: this.agents, models: [], sharing: this.lease?.sharing }),
			threadHtml: (this.hasBrief && !this.transcript.busy && !this.guide?.busy ? '<button data-action="resumeBrief">Resume saved brief</button>' : '') + thread + (!this.guide && queue ? '<h3>Queued</h3>' + queue + (this.paused ? '<button data-action="resumeQueue">Resume queue</button>' : '') : ''),
			agents: this.agents.map(a => ({ value: a.id, label: a.name, title: a.description })),
			agentId: this.agentId,
			models: [...(this.guide ? this.nativeChoices : []), ...this.models.filter(m => !this.guide || m.providerID === BRIDGE_PROVIDER_ID).map(m => ({ value: modelKey(m), label: modelLabel(m) }))],
			modelKey: this.activeModelKey,
			detached: !!this.panel
		};
		if (graph && this.canvasOpen) {
			const html = this.guide ? thread : '<p>Advanced agent tools and coding permissions are available in the AI Studio sidebar.</p><button data-action="guide-tools">Open advanced tools</button><button data-action="guide-start">Ask or design</button>';
			if (html !== this.lastCanvasHtml) { this.lastCanvasHtml = html; this.canvasVersion++; }
			this.host.showStudioState?.(graph, {
				type: 'studioState', scope: this.currentScope, version: this.canvasVersion, html,
				modelKey: message.modelKey, models: this.guide ? message.models : [], canSend: !!this.guide && message.canSend, busy: message.busy,
				chatting: !!this.guide?.chatting, history: this.guide?.history ?? []
			});
		}
		for (const webview of webviews) {
			void webview.postMessage(message);
		}
	}

	dispose(): void {
		this.dead = true;
		this.revokeContext();
		this.generation++;
		this.guide?.clear();
		this.asking?.abort();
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
			if ((action === 'reply' || canvasCommentActions.includes(action as CanvasCommentAction)) && typeof id === 'string') {
				return provider.commentAction(action as CanvasCommentAction | 'reply', id);
			}
			return undefined;
		}),
		commands.registerCommand('cloudforge.aiStudio.chooseCommentModel', () => provider.chooseCommentModel()),
		commands.registerCommand('cloudforge.aiStudio.refreshComments', () => provider.loadComments()),
		commands.registerCommand('cloudforge.aiStudio.chooseAssistant', () => chooseAssistant()),
		commands.registerCommand('cloudforge.aiStudio.useClaude', () => provider.connectClaude()),
		commands.registerCommand('cloudforge.aiStudio.signInChatGPT', () => provider.signInChatGPT())
	);
}
