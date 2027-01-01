/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Dedicated Learning Studio Workbench controller:
// - Owns the `cloudforge-learning` Activity Bar sidebar (`cloudforge.learning.sidebar`).
// - Owns the full-screen Learning Dashboard editor tab (`cloudforge.learningDashboard`,
//   violet `#8B5CF6` tab mark `learning-mark-purple.svg`).
// - Completely decoupled from AI Studio Chat (`cloudforge.aiStudio`) while reusing the connected
//   AI model bridge and CloudForge Service for SQLite `learning.db`, pure-Rust PDF/OCR ingestion,
//   and the universal isolated Question -> Interactive Canvas Scenario Builder.

import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import {
	commands, env, l10n, Uri, ViewColumn, window,
	type Disposable, type ExtensionContext, type Webview, type WebviewPanel, type WebviewView, type WebviewViewProvider
} from 'vscode';
import { threadDelta } from '../aiStudio/aiStudioModel.ts';
import { StudyFlow } from '../aiStudio/studyFlow.ts';
import { renderStudy } from '../aiStudio/studyView.ts';
import { docsSettings } from '../learning/docsSettings.ts';
import { readPages } from '../learning/studyCheck.ts';
import type { ExhibitTopologyFact } from '../learning/studyImportRescue.ts';
import type { StudyQuestion } from '../learning/study.ts';
import { buildLearningDashboardHtml } from './learningDashboardHtml.ts';
import { renderLearningSidebarHtml } from './learningSidebarView.ts';
import {
	buildTutorPrompt,
	renderTutorPane,
	tutorPromptChips,
	type TutorMessage
} from './learningTutor.ts';
import {
	buildScenarioCanvasLayout,
	buildScenarioFromQuestion,
	type ScenarioFile,
	type ScenarioPackage,
	type ScenarioValidationResult
} from './scenarioBuilder.ts';

const LEARNING_PANEL_TYPE = 'cloudforge.learningDashboard';
const STUDY_OPEN_KEY = 'cloudforge.study.open';
const STUDY_PROFILE_KEY = 'cloudforge.study.profile';

const STUDY_ERRORS: Readonly<Record<string, string>> = {
	NOT_FOUND: 'That question bank or session is no longer here.',
	INVALID_STATE: 'Answers are shown when the exam is finished.',
	INVALID_PARAMS: 'Could not read that request. Check the input and try again.',
	LIMIT_EXCEEDED: 'That document or bank exceeds the local safety limit.',
	SERVICE_ERROR: 'The Learning Studio database could not be read or saved.'
};

export interface LearningWorkbenchHost {
	callService(method: string, params?: Record<string, unknown>): Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: { readonly code: string; readonly message?: string } }>;
	modelLabel(): string | undefined;
	askModel(prompt: string, signal: AbortSignal, images?: readonly { readonly mimeType: string; readonly dataBase64: string }[]): Promise<string>;
	/** Opens an isolated sandbox scenario on CloudForge Studio Canvas beside Learning Studio. */
	openSandboxCanvas?(scenario: ScenarioPackage, state: 'before' | 'after', folder: string, column: ViewColumn): Promise<void>;
	/** Focuses a Terraform resource address inside the open Studio Canvas (sandbox or active architecture). */
	revealResource?(address: string, scenario?: ScenarioPackage, state?: 'before' | 'after'): Promise<boolean>;
	/** Sends a scoped tutoring question to the isolated study tutor. */
	tutor?(message: string): Promise<void>;
}

export class LearningWorkbench implements WebviewViewProvider, Disposable {
	private sidebarView: WebviewView | undefined;
	private dashboardPanel: WebviewPanel | undefined;
	private dashboardReady = false;
	private sentDashboard = new Map<string, string>();
	private tutorOpen = true;
	private tutorMessages: TutorMessage[] = [];
	private tutorBusy = false;
	private tutorError: string | undefined;
	private tutorAbort: AbortController | undefined;
	private modelRetryTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly disposables: Disposable[] = [];
	private readonly flow: StudyFlow;
	private readonly context: ExtensionContext;
	private readonly host: LearningWorkbenchHost;

	constructor(context: ExtensionContext, host: LearningWorkbenchHost) {
		this.context = context;
		this.host = host;
		this.flow = this.createFlow();
	}

	private createFlow(): StudyFlow {
		const call = async <T>(op: string, params: Record<string, unknown> = {}): Promise<T> => {
			const res = await this.host.callService('study', { op, ...params });
			if (!res.ok) {
				throw new Error(STUDY_ERRORS[res.error.code] ?? res.error.message ?? l10n.t('Learning Studio could not complete that action.'));
			}
			return res.value as T;
		};
		return new StudyFlow({
			call,
			importFile: async () => {
				// Electron main owns the native file picker for `importStudyDocument`.
				const res = await this.host.callService('importStudyDocument', {});
				if (!res.ok) {
					if (res.error.code === 'CANCELLED') { return undefined; }
					throw new Error(res.error.code === 'LIMIT_EXCEEDED'
						? l10n.t('This document is too large. Split it, or import the part you need.')
						: l10n.t('This document could not be opened. Use a PDF, text, Markdown, CSV or JSON file.'));
				}
				return res.value as { readonly importId: string };
			},
			pages: async (query, tokens) => {
				const res = await this.host.callService('searchKnowledge', { query: query.slice(0, 6000), ...docsSettings(), ...(tokens ? { tokens } : {}) });
				return res.ok ? readPages(res.value) : [];
			},
			confirm: async (message, yes) => (await window.showInformationMessage(message, { modal: true }, yes)) === yes,
			model: () => this.host.modelLabel(),
			ask: (prompt, signal, images) => this.host.askModel(prompt, signal, images),
			labs: () => [],
			architecture: () => undefined,
			lab: async () => undefined,
			tutor: async message => { await this.askInBuiltInTutor(message); },
			build: async (question, shown, _exam, bankId) => this.buildOrOpenScenario(bankId ?? 'bank-study', question, shown),
			openScenario: async (scenario, state) => { await this.materializeAndOpen(scenario, state); },
			openScenarioCode: async (scenario, state) => { await this.materializeAndOpenCode(scenario, state); },
			focusScenarioResource: async address => {
				const active = this.flow.state.activeScenario;
				const state = this.flow.state.scenarioState ?? 'before';
				await this.host.revealResource?.(address, active, state);
			},
			profile: () => this.context.globalState.get(STUDY_PROFILE_KEY),
			saveProfile: profile => { void this.context.globalState.update(STUDY_PROFILE_KEY, profile); },
			open: () => this.context.workspaceState.get(STUDY_OPEN_KEY),
			keepOpen: value => { void this.context.workspaceState.update(STUDY_OPEN_KEY, value); },
			changed: () => { this.renderAll(); }
		});
	}

	private async buildOrOpenScenario(bankId: string, question: StudyQuestion, shown: boolean): Promise<ScenarioPackage | false> {
		// 1. Check learning.db cache first for instant < 1s reopen without burning AI tokens.
		const cached = await this.host.callService('study', { op: 'getScenario', bankId, questionId: question.id });
		if (cached.ok) {
			const existing = (cached.value as { scenario?: ScenarioPackage | null })?.scenario;
			if (existing) {
				await this.materializeAndOpen(existing, shown ? 'after' : 'before');
				return existing;
			}
		}
		if (!this.host.modelLabel()) {
			void window.showInformationMessage(l10n.t('Connect an AI model first to build interactive scenarios from questions.'));
			return false;
		}
		// 2. Load any saved exhibit topology facts from learning.db.
		const exhibitsRes = await this.host.callService('study', { op: 'listExhibits', bankId, questionId: question.id });
		const exhibitFacts: ExhibitTopologyFact[] = [];
		if (exhibitsRes.ok) {
			const list = (exhibitsRes.value as { exhibits?: { visionJson?: { exhibitFacts?: ExhibitTopologyFact[] } }[] })?.exhibits ?? [];
			for (const ex of list) {
				if (Array.isArray(ex.visionJson?.exhibitFacts)) {
					exhibitFacts.push(...ex.visionJson.exhibitFacts);
				}
			}
		}
		// 3. Run isolated 3-stage Scenario Builder pipeline.
		const controller = new AbortController();
		const scenario = await buildScenarioFromQuestion(bankId, question, {
			groundTypes: async query => {
				const res = await this.host.callService('recallLibrary', { query: query.slice(0, 6000) });
				return res.ok ? JSON.stringify(res.value).slice(0, 3_500) : '';
			},
			askModel: prompt => this.host.askModel(prompt, controller.signal),
			validateHcl: async (files: readonly ScenarioFile[]): Promise<ScenarioValidationResult> => {
				const res = await this.host.callService('study', { op: 'validateScenarioHcl', files });
				if (!res.ok) { return { valid: false, syntaxErrors: [{ file: 'main.tf', message: 'Validation service error' }], reviewProblems: [] }; }
				return res.value as ScenarioValidationResult;
			}
		}, exhibitFacts);
		// 4. Persist to learning.db and materialize isolated sandbox folder.
		await this.host.callService('study', { op: 'saveScenario', scenario });
		await this.materializeAndOpen(scenario, shown ? 'after' : 'before');
		return scenario;
	}

	private async materializeAndOpen(scenario: ScenarioPackage, state: 'before' | 'after'): Promise<void> {
		const layout = buildScenarioCanvasLayout(scenario.annotations, scenario.connections, state);
		await this.host.callService('study', { op: 'saveScenario', scenario: { ...scenario, layout } });
		const res = await this.host.callService('study', { op: 'materializeScenario', scenarioId: scenario.id, state });
		const folder = res.ok ? (res.value as { folder?: string })?.folder ?? '' : '';
		await this.host.openSandboxCanvas?.(scenario, state, folder, ViewColumn.One);
	}

	private async materializeAndOpenCode(scenario: ScenarioPackage, state: 'before' | 'after'): Promise<void> {
		const res = await this.host.callService('study', { op: 'materializeScenario', scenarioId: scenario.id, state });
		if (!res.ok) { return; }
		const payload = res.value as { folder?: string; files?: string[] };
		if (!payload.folder) { return; }
		const firstFile = payload.files?.find(f => f.endsWith('.tf')) ?? 'main.tf';
		await window.showTextDocument(Uri.file(path.join(payload.folder, firstFile)), {
			viewColumn: ViewColumn.One,
			preview: true,
			preserveFocus: false
		});
	}

	resolveWebviewView(webviewView: WebviewView): void {
		this.sidebarView = webviewView;
		webviewView.webview.options = { enableScripts: true, localResourceRoots: [] };
		const sub = webviewView.webview.onDidReceiveMessage(msg => { void this.onSidebarMessage(msg); });
		const vis = webviewView.onDidChangeVisibility(() => {
			if (webviewView.visible) { this.renderSidebar(); }
		});
		webviewView.onDidDispose(() => {
			sub.dispose();
			vis.dispose();
			if (this.sidebarView === webviewView) { this.sidebarView = undefined; }
		});
		void this.flow.open().then(() => {
			this.renderSidebar();
			this.scheduleModelSync();
		});
	}

	async openDashboard(): Promise<void> {
		if (this.dashboardPanel) {
			this.dashboardPanel.reveal(ViewColumn.Active);
			await this.flow.open();
			this.renderAll();
			return;
		}
		const panel = window.createWebviewPanel(
			LEARNING_PANEL_TYPE,
			l10n.t('Learning Studio'),
			{ viewColumn: ViewColumn.Active, preserveFocus: false },
			{ enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }
		);
		// CloudForge icon standard: editor tabs use violet #8B5CF6 (`-purple.svg`).
		panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'learning', 'learning-mark-purple.svg');
		this.dashboardPanel = panel;
		this.dashboardReady = false;
		this.sentDashboard = new Map();
		const sub = panel.webview.onDidReceiveMessage(msg => { void this.onDashboardMessage(msg, panel.webview); });
		const viewState = panel.onDidChangeViewState(() => {
			if (panel.visible) { this.renderAll(); }
		});
		panel.onDidDispose(() => {
			sub.dispose();
			viewState.dispose();
			if (this.dashboardPanel === panel) {
				this.dashboardPanel = undefined;
				this.dashboardReady = false;
				this.sentDashboard = new Map();
			}
		});
		panel.webview.html = buildLearningDashboardHtml(randomBytes(16).toString('base64'), panel.webview.cspSource);
		await this.flow.open();
		this.renderAll();
		this.scheduleModelSync();
	}

	/** Catches late OpenRouter / provider startup so model pills update automatically. */
	private scheduleModelSync(): void {
		if (this.host.modelLabel() || this.modelRetryTimer) { return; }
		this.modelRetryTimer = setTimeout(() => {
			this.modelRetryTimer = undefined;
			if (this.host.modelLabel()) { this.renderAll(); }
		}, 3000);
	}

	async importDocument(): Promise<void> {
		await this.openDashboard();
		await this.flow.action('studyImport', undefined);
	}

	async pasteQuestion(text?: string): Promise<void> {
		await this.openDashboard();
		if (text?.trim()) {
			await this.flow.fromText(text);
		} else {
			await this.flow.action('studyPaste', undefined);
		}
	}

	private async onSidebarMessage(raw: unknown): Promise<void> {
		if (typeof raw !== 'object' || raw === null) { return; }
		const m = raw as { type?: unknown; action?: unknown; id?: unknown };
		if (m.type !== 'sidebarAction' || typeof m.action !== 'string') { return; }
		const id = typeof m.id === 'string' ? m.id : undefined;
		switch (m.action) {
			case 'openDashboard': return this.openDashboard();
			case 'openTutor':
				this.tutorOpen = true;
				await this.openDashboard();
				this.renderTutor();
				return;
			case 'configureModels':
				await commands.executeCommand('cloudforge.openLearningStudio', 'models');
				return;
			case 'importPdf': return this.importDocument();
			case 'pasteQuestion': return this.pasteQuestion();
			case 'openBank':
				await this.openDashboard();
				if (id) { await this.flow.action('studyBank', id); }
				return;
			case 'resumeSession':
				await this.openDashboard();
				if (id) { await this.flow.action('studyResume', id); }
				return;
			case 'openScenario':
				await this.openDashboard();
				if (id) { await this.flow.action('scenarioOpenSaved', id); }
				return;
		}
	}

	private async onDashboardMessage(raw: unknown, _from: Webview): Promise<void> {
		if (typeof raw !== 'object' || raw === null) { return; }
		const m = raw as { type?: unknown; action?: unknown; id?: unknown; text?: unknown; value?: unknown; answer?: unknown; fields?: Record<string, unknown> };
		if (m.type === 'ready') {
			this.dashboardReady = true;
			this.sentDashboard = new Map();
			this.renderDashboard();
			this.renderTutor();
			return;
		}
		if (m.type === 'tutorSend' && typeof m.text === 'string' && m.text.trim()) {
			await this.askInBuiltInTutor(m.text);
			return;
		}
		if (m.type === 'action' && typeof m.action === 'string') {
			const id = typeof m.id === 'string' ? m.id : undefined;
			switch (m.action) {
				case 'configureModels':
					await commands.executeCommand('cloudforge.openLearningStudio', 'models');
					return;
				case 'learningOpenUrl':
					if (id && /^https:\/\//i.test(id)) {
						await env.openExternal(Uri.parse(id));
					}
					return;
				case 'tutorToggle':
					this.tutorOpen = !this.tutorOpen;
					this.renderTutor();
					return;
				case 'tutorClear':
					this.tutorAbort?.abort();
					this.tutorAbort = undefined;
					this.tutorBusy = false;
					this.tutorMessages = [];
					this.tutorError = undefined;
					this.renderTutor();
					return;
				case 'tutorStop':
					this.tutorAbort?.abort();
					this.tutorAbort = undefined;
					this.tutorBusy = false;
					this.renderTutor();
					return;
				case 'tutorChip': {
					const chips = tutorPromptChips(this.flow.activeCertification, this.flow.activeItem);
					const chip = chips[Number(id)];
					if (chip) { await this.askInBuiltInTutor(chip.prompt); }
					return;
				}
				case 'tutorAskTopic':
					if (id) {
						await this.askInBuiltInTutor(`Teach me "${id}" with a clear mental model, key exam gotchas, and one short practice check (wait for my answer before revealing the solution).`);
					}
					return;
			}
			await this.flow.action(m.action, id, m.fields ?? {}, m.value ?? m.answer);
		}
	}

	private async askInBuiltInTutor(rawText: string): Promise<void> {
		const text = rawText.trim();
		if (!text) { return; }
		this.tutorOpen = true;
		this.tutorError = undefined;
		if (!this.dashboardPanel) {
			await this.openDashboard();
		}
		if (!this.host.modelLabel()) {
			this.tutorError = l10n.t('Connect an AI model in Agent settings (click "Connect AI model" above) to chat with the Study Tutor.');
			this.renderTutor();
			return;
		}
		const priorHistory = [...this.tutorMessages];
		this.tutorMessages = [
			...this.tutorMessages,
			{ id: randomBytes(6).toString('hex'), role: 'user', text, at: new Date().toISOString() }
		];
		this.tutorAbort?.abort();
		const controller = new AbortController();
		this.tutorAbort = controller;
		this.tutorBusy = true;
		this.renderTutor();

		try {
			// Best-effort local grounding from CloudForge's offline provider library & imported banks.
			const [recallRes, bankRes] = await Promise.all([
				this.host.callService('recallLibrary', { query: text.slice(0, 1200) }).catch(() => ({ ok: false as const, error: { code: 'SKIP' } })),
				this.host.callService('study', { op: 'searchQuestions', query: text.slice(0, 240), limit: 4 }).catch(() => ({ ok: false as const, error: { code: 'SKIP' } }))
			]);
			if (controller.signal.aborted) { return; }
			const recallContext = recallRes.ok ? JSON.stringify(recallRes.value).slice(0, 1800) : undefined;
			const rawHits = bankRes.ok ? ((bankRes.value as { results?: { text?: string; domain?: string; bankName?: string }[] })?.results ?? []) : [];
			const bankHits = rawHits
				.map(h => [h.bankName, h.domain, h.text?.slice(0, 160)].filter(Boolean).join(' · '))
				.filter(Boolean);

			const prompt = buildTutorPrompt(text, {
				profile: this.flow.state.profile,
				certification: this.flow.activeCertification,
				item: this.flow.activeItem,
				scenarioTitle: this.flow.state.activeScenario?.title,
				recallContext,
				bankHits,
				history: priorHistory
			});
			const reply = (await this.host.askModel(prompt, controller.signal)).trim();
			if (controller.signal.aborted) { return; }
			this.tutorMessages = [
				...this.tutorMessages,
				{
					id: randomBytes(6).toString('hex'),
					role: 'assistant',
					text: reply || l10n.t('The model returned an empty reply. Try rephrasing or switching models in Agent settings.'),
					at: new Date().toISOString()
				}
			];
		} catch (err) {
			if (!controller.signal.aborted) {
				this.tutorError = err instanceof Error ? err.message : l10n.t('The Study Tutor could not reach your connected AI model.');
			}
		} finally {
			if (this.tutorAbort === controller) {
				this.tutorAbort = undefined;
				this.tutorBusy = false;
			}
			this.renderTutor();
		}
	}

	private renderAll(): void {
		this.renderSidebar();
		this.renderDashboard();
		this.renderTutor();
	}

	private renderSidebar(): void {
		if (!this.sidebarView) { return; }
		const s = this.flow.state;
		this.sidebarView.webview.html = renderLearningSidebarHtml({
			banks: s.banks,
			sessions: s.sessions,
			scenarios: s.scenarios ?? [],
			model: this.host.modelLabel() ?? s.model
		}, randomBytes(16).toString('base64'), this.sidebarView.webview.cspSource);
	}

	private renderDashboard(): void {
		if (!this.dashboardPanel || !this.dashboardReady) { return; }
		const liveModel = this.host.modelLabel() ?? this.flow.state.model;
		const page = renderStudy({ ...this.flow.state, model: liveModel });
		const delta = threadDelta(this.sentDashboard, page.parts);
		this.sentDashboard = delta.next;
		void this.dashboardPanel.webview.postMessage({
			type: 'study',
			study: {
				order: delta.order,
				changed: delta.changed,
				tutor: page.tutor,
				examining: page.examining,
				...(page.seconds !== undefined ? { seconds: page.seconds } : {})
			}
		});
	}

	private renderTutor(): void {
		if (!this.dashboardPanel || !this.dashboardReady) { return; }
		const cert = this.flow.activeCertification;
		const item = this.flow.activeItem;
		const screen = this.flow.state.screen;
		const session = screen.at === 'session' ? screen.session : undefined;
		const examining = Boolean(session && session.mode === 'exam' && !session.finishedAt);
		const contextLabel = item?.question && screen.at === 'session'
			? `Question #${screen.index + 1}${item.shown ? ' (review)' : ' (spoiler-safe)'}`
			: cert
				? `${cert.code} · ${cert.name}`
				: this.flow.state.activeScenario?.title;
		const html = renderTutorPane({
			open: this.tutorOpen,
			busy: this.tutorBusy,
			model: this.host.modelLabel() ?? this.flow.state.model,
			error: this.tutorError,
			messages: this.tutorMessages,
			chips: tutorPromptChips(cert, item),
			contextLabel,
			examining
		});
		void this.dashboardPanel.webview.postMessage({
			type: 'tutor',
			tutor: {
				open: this.tutorOpen,
				busy: this.tutorBusy,
				count: this.tutorMessages.length,
				html
			}
		});
	}

	dispose(): void {
		if (this.modelRetryTimer) {
			clearTimeout(this.modelRetryTimer);
			this.modelRetryTimer = undefined;
		}
		this.tutorAbort?.abort();
		this.dashboardPanel?.dispose();
		for (const d of this.disposables) { d.dispose(); }
	}
}
