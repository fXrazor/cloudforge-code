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
	commands, l10n, Uri, ViewColumn, window,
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
			tutor: async message => { await this.host.tutor?.(message); },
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
		webviewView.onDidDispose(() => {
			sub.dispose();
			if (this.sidebarView === webviewView) { this.sidebarView = undefined; }
		});
		void this.flow.open().then(() => this.renderSidebar());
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
		panel.onDidDispose(() => {
			sub.dispose();
			if (this.dashboardPanel === panel) {
				this.dashboardPanel = undefined;
				this.dashboardReady = false;
				this.sentDashboard = new Map();
			}
		});
		panel.webview.html = buildLearningDashboardHtml(randomBytes(16).toString('base64'), panel.webview.cspSource);
		await this.flow.open();
		this.renderAll();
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
		const m = raw as { type?: unknown; action?: unknown; id?: unknown; value?: unknown; answer?: unknown; fields?: Record<string, unknown> };
		if (m.type === 'ready') {
			this.dashboardReady = true;
			this.sentDashboard = new Map();
			this.renderDashboard();
			return;
		}
		if (m.type === 'action' && typeof m.action === 'string') {
			if (m.action === 'configureModels') {
				await commands.executeCommand('cloudforge.aiStudio.open');
				return;
			}
			const id = typeof m.id === 'string' ? m.id : undefined;
			await this.flow.action(m.action, id, m.fields ?? {}, m.value ?? m.answer);
		}
	}

	private renderAll(): void {
		this.renderSidebar();
		this.renderDashboard();
	}

	private renderSidebar(): void {
		if (!this.sidebarView) { return; }
		const s = this.flow.state;
		this.sidebarView.webview.html = renderLearningSidebarHtml({
			banks: s.banks,
			sessions: s.sessions,
			scenarios: s.scenarios ?? [],
			model: s.model
		}, randomBytes(16).toString('base64'), this.sidebarView.webview.cspSource);
	}

	private renderDashboard(): void {
		if (!this.dashboardPanel || !this.dashboardReady) { return; }
		const page = renderStudy(this.flow.state);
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

	dispose(): void {
		this.dashboardPanel?.dispose();
		for (const d of this.disposables) { d.dispose(); }
	}
}
