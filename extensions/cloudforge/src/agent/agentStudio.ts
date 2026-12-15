/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agent Studio (Stage 18A): the docked agent view.
// Owns the conversation, adapts VS Code language models (CloudForge AI Providers or any other
// installed provider) to the grounded loop, and sends verified change sets to the existing
// proposal review. It never writes workspace files itself.

import { randomBytes } from 'node:crypto';
import {
	CancellationTokenSource,
	Disposable,
	LanguageModelChatMessage,
	LanguageModelTextPart,
	LanguageModelToolCallPart,
	LanguageModelToolResultPart,
	commands,
	l10n,
	lm,
	window,
	type Event,
	type ExtensionContext,
	type LanguageModelChat,
	type LanguageModelChatTool,
	type Webview,
	type WebviewView,
	type WebviewViewProvider
} from 'vscode';
import { runAgentTurn, type LoopEvent, type LoopMessage, type LoopModel, type LoopScope, type ModelPart } from './agentLoop.ts';
import { buildSystemPrompt, parseBrief, skillTaskKind, type AgentMode, type AgentSkill, type BriefSummary, type ProposedChangeSet } from './agentModel.ts';
import { buildAgentViewHtml, renderEmptyState, renderHeader, renderItem, type AgentItem } from './agentView.ts';

export const AGENT_VIEW_ID = 'cloudforge.agent';
const MODEL_STATE_KEY = 'cloudforge.agent.modelId';
const MODE_STATE_KEY = 'cloudforge.agent.mode';
/** Conversation turns kept for context (older ones drop off; the brief is always fresh). */
const MAX_HISTORY_MESSAGES = 40;

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } };

export interface AgentStudioHost {
	callService<T>(method: string, params: Record<string, unknown>): Promise<ServiceResult<T>>;
	getGraph(): { readonly workspaceId: string; readonly architectureId: string; readonly sourceRevision: string } | undefined;
	architectureName(): string | undefined;
	readonly onDidChangeGraph: Event<unknown>;
	refreshLearning(): Promise<void>;
}

/** Adapts a VS Code `LanguageModelChat` to the provider-neutral loop. */
export function vscodeLoopModel(chat: LanguageModelChat): LoopModel {
	return {
		async *send(system, messages, tools, signal): AsyncIterable<ModelPart> {
			const out: LanguageModelChatMessage[] = [
				// The LM API has no system role; CloudForge providers and others accept it as the first user turn.
				LanguageModelChatMessage.User(`[CloudForge instructions]\n${system}`),
				LanguageModelChatMessage.Assistant('Understood. I will follow the CloudForge grounding rules.')
			];
			for (const message of messages) {
				if (message.role === 'user') {
					out.push(LanguageModelChatMessage.User(message.text));
				} else if (message.role === 'assistant') {
					const parts: (LanguageModelTextPart | LanguageModelToolCallPart)[] = [];
					if (message.text) {
						parts.push(new LanguageModelTextPart(message.text));
					}
					for (const call of message.toolCalls) {
						parts.push(new LanguageModelToolCallPart(call.callId, call.name, (call.input ?? {}) as object));
					}
					out.push(LanguageModelChatMessage.Assistant(parts.length ? parts : ''));
				} else {
					out.push(LanguageModelChatMessage.User([new LanguageModelToolResultPart(message.callId, [new LanguageModelTextPart(message.text)])]));
				}
			}
			const chatTools: LanguageModelChatTool[] = tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
			const cts = new CancellationTokenSource();
			const onAbort = () => cts.cancel();
			signal.addEventListener('abort', onAbort);
			try {
				const response = await chat.sendRequest(out, { tools: chatTools }, cts.token);
				for await (const part of response.stream) {
					if (part instanceof LanguageModelTextPart) {
						yield { kind: 'text', text: part.value };
					} else if (part instanceof LanguageModelToolCallPart) {
						yield { kind: 'toolCall', call: { callId: part.callId, name: part.name, input: part.input } };
					}
				}
			} finally {
				signal.removeEventListener('abort', onAbort);
				cts.dispose();
			}
		}
	};
}

interface PendingChangeSet {
	readonly changeSet: ProposedChangeSet;
	readonly scope: LoopScope;
}

class AgentViewProvider implements WebviewViewProvider, Disposable {
	private view: WebviewView | undefined;
	private items: AgentItem[] = [];
	private history: LoopMessage[] = [];
	private models: LanguageModelChat[] = [];
	private mode: AgentMode;
	private modelId: string | undefined;
	private running: AbortController | undefined;
	private brief: BriefSummary | undefined;
	private readonly pending = new Map<string, PendingChangeSet>();
	private renderTimer: ReturnType<typeof setTimeout> | undefined;
	private nextId = 1;
	private readonly disposables: Disposable[] = [];

	constructor(private readonly context: ExtensionContext, private readonly host: AgentStudioHost) {
		this.mode = context.workspaceState.get<AgentMode>(MODE_STATE_KEY) === 'build' ? 'build' : 'ask';
		this.modelId = context.globalState.get<string>(MODEL_STATE_KEY);
		this.disposables.push(
			lm.onDidChangeChatModels(() => { void this.loadModels(); }),
			host.onDidChangeGraph(() => { void this.loadBrief(); })
		);
	}

	resolveWebviewView(view: WebviewView): void {
		this.view = view;
		view.webview.options = { enableScripts: true, localResourceRoots: [] };
		view.webview.html = buildAgentViewHtml(randomBytes(16).toString('base64'), view.webview.cspSource);
		this.disposables.push(
			view.webview.onDidReceiveMessage(message => { void this.onMessage(message); }),
			view.onDidDispose(() => { this.view = undefined; })
		);
	}

	private id(prefix: string): string {
		return `${prefix}-${this.nextId++}`;
	}

	private async loadModels(): Promise<void> {
		try {
			this.models = [...await lm.selectChatModels()];
		} catch {
			this.models = [];
		}
		// CloudForge's own providers first, then anything else installed.
		this.models.sort((a, b) => Number(b.vendor === 'cloudforge') - Number(a.vendor === 'cloudforge') || a.name.localeCompare(b.name));
		if (!this.modelId || !this.models.some(m => m.id === this.modelId)) {
			this.modelId = this.models[0]?.id;
		}
		this.render();
	}

	private async loadBrief(): Promise<void> {
		const scope = this.scope();
		if (!scope) {
			this.brief = undefined;
			this.render();
			return;
		}
		const res = await this.host.callService<unknown>('agentArchitectureBrief', { workspaceId: scope.workspaceId, architectureId: scope.architectureId });
		this.brief = res.ok ? parseBrief(res.value) : undefined;
		this.render();
	}

	private scope(): LoopScope | undefined {
		const graph = this.host.getGraph();
		return graph ? { workspaceId: graph.workspaceId, architectureId: graph.architectureId, sourceRevision: graph.sourceRevision } : undefined;
	}

	private async onMessage(message: unknown): Promise<void> {
		if (typeof message !== 'object' || message === null) {
			return;
		}
		const m = message as Record<string, unknown>;
		switch (m.type) {
			case 'ready':
				await Promise.all([this.loadModels(), this.loadBrief()]);
				return;
			case 'send':
				if (typeof m.text === 'string' && m.text.trim()) {
					if (typeof m.modelId === 'string' && m.modelId) {
						this.setModel(m.modelId);
					}
					await this.send(m.text.trim().slice(0, 8000));
				}
				return;
			case 'stop':
				this.running?.abort();
				return;
			case 'model':
				if (typeof m.modelId === 'string') {
					this.setModel(m.modelId);
				}
				return;
			case 'action':
				await this.onAction(m.action, typeof m.id === 'string' ? m.id : undefined, m.mode);
				return;
		}
	}

	private setModel(id: string): void {
		if (this.models.some(model => model.id === id)) {
			this.modelId = id;
			void this.context.globalState.update(MODEL_STATE_KEY, id);
		}
	}

	private async onAction(action: unknown, id: string | undefined, mode: unknown): Promise<void> {
		switch (action) {
			case 'mode':
				if ((mode === 'ask' || mode === 'build') && !this.running) {
					this.mode = mode;
					void this.context.workspaceState.update(MODE_STATE_KEY, mode);
					this.render();
				}
				return;
			case 'new':
				this.running?.abort();
				this.items = [];
				this.history = [];
				this.pending.clear();
				this.render();
				return;
			case 'configureModels':
				void commands.executeCommand('cloudforge.openLearningStudio', 'models');
				return;
			case 'openProposals':
				void commands.executeCommand('cloudforge.openLearningStudio', 'proposals');
				return;
			case 'submit':
				if (id) {
					await this.submit(id);
				}
				return;
			case 'discard':
				if (id) {
					this.pending.delete(id);
					this.updateItem(id, item => item.kind === 'verification' ? { ...item, state: 'discarded' } : item);
				}
				return;
		}
	}

	private async send(text: string): Promise<void> {
		if (this.running) {
			return;
		}
		const chat = this.models.find(m => m.id === this.modelId);
		this.items.push({ kind: 'user', id: this.id('u'), text });
		if (!chat) {
			this.items.push({ kind: 'notice', id: this.id('n'), tone: 'warning', text: l10n.t('Connect a model first: choose Models… to add a local Ollama or LM Studio model, or a cloud key.') });
			this.render();
			return;
		}
		const controller = new AbortController();
		this.running = controller;
		this.render();

		await this.loadBrief();
		const scope = this.scope();
		const skills = await this.selectSkills(text);
		const system = buildSystemPrompt({
			mode: this.mode,
			architectureName: this.brief?.architectureName || this.host.architectureName(),
			briefMarkdown: scope ? this.brief?.markdown : undefined,
			skills
		});

		let assistant: AgentItem & { kind: 'assistant' } = { kind: 'assistant', id: this.id('a'), markdown: '', unknown: [] };
		this.items.push(assistant);
		const replaceAssistant = (next: AgentItem & { kind: 'assistant' }) => {
			const index = this.items.findIndex(i => i.id === assistant.id);
			if (index >= 0) {
				this.items[index] = next;
			}
			assistant = next;
		};
		const onEvent = (event: LoopEvent) => {
			switch (event.kind) {
				case 'text':
					// Text after tool calls starts a new assistant block below the tool cards.
					if (this.items[this.items.length - 1]?.id !== assistant.id) {
						assistant = { kind: 'assistant', id: this.id('a'), markdown: '', unknown: [] };
						this.items.push(assistant);
					}
					replaceAssistant({ ...assistant, markdown: assistant.markdown + event.text });
					break;
				case 'toolStart':
					this.items.push({ kind: 'tool', id: `t-${event.callId}`, label: event.label, status: 'running' });
					break;
				case 'toolEnd':
					this.updateItem(`t-${event.callId}`, item => item.kind === 'tool' ? { ...item, status: event.ok ? 'ok' : 'fail', detail: event.detail } : item, false);
					break;
				case 'verification': {
					const id = this.id('v');
					if (event.verification.passed && scope) {
						this.pending.set(id, { changeSet: event.changeSet, scope });
					}
					this.items.push({
						kind: 'verification',
						id,
						title: event.changeSet.title,
						summary: event.changeSet.summary,
						files: event.changeSet.files.map(f => ({ fileName: f.fileName, lines: f.contents.split('\n').length })),
						verification: event.verification,
						state: event.verification.passed ? 'ready' : 'failed'
					});
					break;
				}
				case 'evidence':
					replaceAssistant({ ...assistant, unknown: event.unknown });
					break;
				case 'stopped':
					if (event.reason === 'cancelled') {
						this.items.push({ kind: 'notice', id: this.id('n'), tone: 'info', text: l10n.t('Stopped.') });
					} else if (event.reason !== 'done') {
						this.items.push({ kind: 'notice', id: this.id('n'), tone: event.reason === 'error' ? 'error' : 'warning', text: event.message ?? l10n.t('The agent stopped.') });
					}
					break;
			}
			this.scheduleRender();
		};

		try {
			const result = await runAgentTurn(
				{ mode: this.mode, system, history: this.history, prompt: text, scope, knownAddresses: this.brief?.addresses ?? new Set() },
				vscodeLoopModel(chat),
				{ call: (method, params) => this.host.callService(method, params) },
				onEvent,
				controller.signal
			);
			this.history = trimHistory([...result.history]);
		} finally {
			this.items = this.items.filter(i => !(i.kind === 'assistant' && !i.markdown.trim()));
			this.running = undefined;
			this.render();
		}
	}

	private async selectSkills(prompt: string): Promise<AgentSkill[]> {
		const res = await this.host.callService<{ skills?: unknown }>('selectTerraformSkills', { taskKind: skillTaskKind(this.mode, prompt), prompt: prompt.slice(0, 4000) });
		if (!res.ok || !Array.isArray(res.value.skills)) {
			return [];
		}
		const out: AgentSkill[] = [];
		for (const raw of res.value.skills.slice(0, 8)) {
			if (typeof raw === 'object' && raw !== null) {
				const r = raw as Record<string, unknown>;
				if (typeof r.id === 'string' && typeof r.purpose === 'string' && Array.isArray(r.guidance)) {
					out.push({ id: r.id, purpose: r.purpose, guidance: r.guidance.filter((g): g is string => typeof g === 'string') });
				}
			}
		}
		return out;
	}

	private async submit(id: string): Promise<void> {
		const pending = this.pending.get(id);
		if (!pending) {
			return;
		}
		const current = this.scope();
		if (!current || current.architectureId !== pending.scope.architectureId) {
			this.updateItem(id, item => item.kind === 'verification' ? { ...item, note: l10n.t('Open the same architecture again to send this change to review.') } : item);
			return;
		}
		const res = await this.host.callService<unknown>('submitProposal', {
			workspaceId: current.workspaceId,
			architectureId: current.architectureId,
			origin: 'agent:cloudforge',
			title: pending.changeSet.title.slice(0, 200),
			summary: pending.changeSet.summary.slice(0, 2000),
			baseSourceRevision: pending.scope.sourceRevision,
			files: pending.changeSet.files.map(f => ({ fileName: f.fileName, contents: f.contents }))
		});
		if (!res.ok) {
			const note = res.error.code === 'SCOPE_DENIED'
				? l10n.t('Imported repositories are read-only and cannot take proposals.')
				: l10n.t('Sending to review failed ({0}).', res.error.code);
			this.updateItem(id, item => item.kind === 'verification' ? { ...item, note } : item);
			return;
		}
		this.pending.delete(id);
		this.updateItem(id, item => item.kind === 'verification' ? { ...item, state: 'submitted', note: undefined } : item);
		await this.host.refreshLearning();
	}

	private updateItem(id: string, change: (item: AgentItem) => AgentItem, render = true): void {
		const index = this.items.findIndex(i => i.id === id);
		if (index >= 0) {
			this.items[index] = change(this.items[index]);
		}
		if (render) {
			this.render();
		}
	}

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
		const webview: Webview | undefined = this.view?.webview;
		if (!webview) {
			return;
		}
		const architecture = this.brief && this.scope()
			? { name: this.brief.architectureName, resourceCount: this.brief.resourceCount, providers: this.brief.providers, problemCount: this.brief.problemCount, revision: this.brief.sourceRevision }
			: undefined;
		void webview.postMessage({
			type: 'render',
			running: !!this.running,
			mode: this.mode,
			models: this.models.map(m => ({ id: m.id, name: m.vendor === 'cloudforge' ? m.name : `${m.name} (${m.vendor})` })),
			modelId: this.modelId,
			headerHtml: renderHeader({ mode: this.mode, running: !!this.running, models: [], architecture }),
			threadHtml: this.items.length ? this.items.map(renderItem).join('') : renderEmptyState(!!architecture)
		});
	}

	async focusWith(prompt?: string, mode?: AgentMode): Promise<void> {
		if (mode && !this.running) {
			this.mode = mode;
			void this.context.workspaceState.update(MODE_STATE_KEY, mode);
		}
		await commands.executeCommand(`${AGENT_VIEW_ID}.focus`);
		if (prompt) {
			if (this.models.length === 0) {
				await this.loadModels();
			}
			await this.send(prompt);
		} else {
			this.render();
		}
	}

	dispose(): void {
		this.running?.abort();
		if (this.renderTimer) {
			clearTimeout(this.renderTimer);
		}
		for (const d of this.disposables) {
			d.dispose();
		}
	}
}

function trimHistory(history: LoopMessage[]): LoopMessage[] {
	if (history.length <= MAX_HISTORY_MESSAGES) {
		return history;
	}
	// Drop whole old turns: start at a user message so tool results never lose their call.
	let start = history.length - MAX_HISTORY_MESSAGES;
	while (start < history.length && history[start].role !== 'user') {
		start++;
	}
	return history.slice(start);
}

export function activateAgentStudio(context: ExtensionContext, host: AgentStudioHost): Disposable {
	const provider = new AgentViewProvider(context, host);
	return Disposable.from(
		provider,
		window.registerWebviewViewProvider(AGENT_VIEW_ID, provider, { webviewOptions: { retainContextWhenHidden: true } }),
		commands.registerCommand('cloudforge.agent.open', () => provider.focusWith()),
		commands.registerCommand('cloudforge.agent.improve', () => provider.focusWith('How can I improve this architecture? Check security, reliability, cost and naming, and cite each resource.', 'ask')),
		commands.registerCommand('cloudforge.agent.explain', () => provider.focusWith('Explain this architecture: what it contains, how the parts connect, and anything that looks unfinished.', 'ask'))
	);
}
