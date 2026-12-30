/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Template Library editor tab: browse, details, create an architecture, or add a template
// into the open local architecture. The page only asks; this host checks every request and reads
// templates from the Rust service via the store. Creating goes through `createArchitecture`.
// Adding plans again at confirm time and writes only through previewFocusedSaveBatch.

import { randomBytes } from 'node:crypto';
import { commands, Disposable, env, l10n, Uri, ViewColumn, window, workspace, type Event, type ExtensionContext, type WebviewPanel } from 'vscode';
import { pageImportPlan, planTemplateImport, templateDraftFiles, type ImportPlan } from './importPlan';
import { buildLibraryHtml } from './libraryHtml';
import { parseLibraryMessage, templateKey, type LibraryMessage } from './libraryProtocol';
import { availableOnlinePackages, catalogueIndexNeedsReload, describeProviderFit, type TemplateClient, type TemplateDetails, type TemplateFinding, type TemplateSummary } from './model';
import { EXAM_NAMES, withLearningNotes } from '../learning/templateLearning.ts';
import { parameterDefaults, renderTfvars, suggestTemplateDraftName, validateParameters } from './parameters';
import { describeTrivySummary, sortTrivyFindings, summariseTrivy } from './trivyScan.ts';
import { scanWithTrivy } from './trivyRunner.ts';
import { explainTemplate, type DesignStory, type ExplainedFile } from '../learning/plainWords/explainDesign.ts';
import { templateGuide, type TemplateGuide } from './templateGuide.ts';
import type { TemplateStore, TemplateView } from './store';

export interface LibraryProjectInfo {
	readonly workspaceId: string;
	readonly name: string;
	readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[];
	readonly activeArchitectureId?: string;
}

export interface ArchitectureSourceFile {
	readonly fileName: string;
	readonly contents: string;
	/** `update` appends to a file the architecture already has; the write must only add lines. */
	readonly change?: 'create' | 'update';
}

export type ArchitectureSourceRead =
	| { readonly ok: true; readonly architectureId?: string; readonly architectureName: string; readonly sourceRevision: string; readonly files: readonly ArchitectureSourceFile[] }
	| { readonly ok: false; readonly message: string };

export type ArchitectureApplyResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly message: string };

/** The template an architecture's resources came from, so AI Studio can offer questions about it. */
export interface LabTemplate {
	readonly id: string;
	readonly name: string;
}

/** A template's layout.json, to lay over the canvas once the template's resources are on it. */
export interface TemplateLayoutSeed {
	readonly templateName: string;
	readonly template?: LabTemplate;
	readonly layout: unknown;
	/** Template address to architecture address, for resources renamed while adding. */
	readonly remaps: Readonly<Record<string, string>>;
	/** `beside` places it to the right of what is already there; `asIs` keeps its positions. */
	readonly placement: 'beside' | 'asIs';
}

export interface TemplateLibraryHost {
	readonly client: TemplateClient;
	readonly store: TemplateStore;
	project(): LibraryProjectInfo | undefined;
	readonly onDidChangeProject: Event<void>;
	/** Creates architectures/<name>/ with these files and opens it, laid out by `layout` when given. Returns false if it did not. */
	createArchitecture(name: string, files: readonly { readonly fileName: string; readonly contents: string }[], layout?: TemplateLayoutSeed): Promise<boolean>;
	/** Terraform sources of the open local architecture, plus the graph revision a focused save must match. */
	readActiveArchitecture(): Promise<ArchitectureSourceRead>;
	/** Writes the planned files (new ones, or blocks appended to existing ones). The caller planned them against sourceRevision. */
	applyNewArchitectureFiles(sourceRevision: string, files: readonly ArchitectureSourceFile[]): Promise<ArchitectureApplyResult>;
	isValidArchitectureName(name: string): boolean;
	/** Lays a template's layout over an architecture's canvas when its next graph arrives. */
	seedTemplateLayout?(architectureId: string, seed: TemplateLayoutSeed): void;
	organiseImportedFile?(architectureId: string, fileName: string): void;
	/** The open local architecture's folder on disk, for an advisory Trivy scan after adding. */
	activeArchitectureFolder?(): string | undefined;
	/** Writes the page that explains a new architecture in plain words. */
	explainDesign?(architecture: string, files: readonly ExplainedFile[], summary: string, story?: DesignStory): Promise<void>;
	/** Keeps the deployment guide with the project documents, and offers to open it. */
	keepGuide?(guide: TemplateGuide): Promise<void>;
	/** Studio assets folder (icons, provider marks, fonts), when the build has one. */
	readonly assetsRoot: Uri | undefined;
}

export interface LibraryFocus {
	readonly templateId: string;
	readonly version?: string;
	readonly mode: 'details' | 'create';
}

const PREVIEW_CONCURRENCY = 8;
const PREVIEW_BATCH_SIZE = 6;
const MAX_PREVIEWS = 400;

/** File names and bodies the page reviewed. The page itself never receives the bodies. */
function addPlanStamp(plan: ImportPlan): string {
	return plan.files.map(file => file.fileName + '\0' + file.contents).join('\0');
}

export class TemplateLibraryPanel implements Disposable {
	private panel: WebviewPanel | undefined;
	private ready = false;
	private pendingFocus: LibraryFocus | undefined;
	private addHere = false;
	private previewRun = 0;
	/** Preview keys already delivered to the current webview instance, avoiding redundant re-sends on online metadata updates. */
	private readonly sentPreviews = new Set<string>();
	private creating = false;
	private adding = false;
	/** Catalogue downloads already sent, so a second click does not start another one. */
	private readonly onlineDownloads = new Set<string>();
	/** The plan the page was just shown. Apply refuses a different re-plan. */
	private reviewedAdd: { readonly key: string; readonly sourceRevision: string; readonly stamp: string } | undefined;
	private readonly subscriptions: Disposable[] = [];

	constructor(private readonly context: ExtensionContext, private readonly host: TemplateLibraryHost) {
		this.subscriptions.push(host.onDidChangeProject(() => this.postProject()));
		this.subscriptions.push(host.store.onDidChange(() => {
			if (this.ready) {
				this.postList();
			}
		}));
	}

	/**
	 * Opens the library. `architecture` (from an architecture's canvas) makes its main buttons add the
	 * template to the open architecture; `new` (the sidebar and everywhere else) makes them create one.
	 */
	show(focus?: LibraryFocus, target: 'architecture' | 'new' = 'new'): void {
		this.addHere = target === 'architecture';
		if (this.panel) {
			this.panel.reveal();
			this.postProject();
			if (focus) {
				this.focus(focus);
			}
			return;
		}
		const resources = Uri.joinPath(this.context.extensionUri, 'resources', 'templates');
		const roots = [resources, ...(this.host.assetsRoot ? [this.host.assetsRoot] : [])];
		const panel = window.createWebviewPanel('cloudforge.templateLibrary', l10n.t('Template Library'), ViewColumn.Active, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: roots,
		});
		panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'templates', 'templates-mark-purple.svg');
		this.panel = panel;
		this.ready = false;
		this.pendingFocus = focus;
		const webview = panel.webview;
		webview.html = buildLibraryHtml({
			nonce: randomBytes(16).toString('base64'),
			cspSource: webview.cspSource,
			scriptUri: webview.asWebviewUri(Uri.joinPath(resources, 'library.js')).toString(),
			styleUri: webview.asWebviewUri(Uri.joinPath(resources, 'library.css')).toString(),
			markUri: webview.asWebviewUri(Uri.joinPath(resources, 'templates-mark-purple.svg')).toString(),
			...(this.host.assetsRoot ? { fontUri: webview.asWebviewUri(Uri.joinPath(this.host.assetsRoot, 'mona-sans-variable.woff2')).toString() } : {}),
		});
		panel.onDidDispose(() => {
			this.panel = undefined;
			this.ready = false;
			this.previewRun++;
			this.sentPreviews.clear();
		}, undefined, this.subscriptions);
		webview.onDidReceiveMessage(value => {
			void this.handle(parseLibraryMessage(value)).catch(() => {
				void this.post({ type: 'toast', kind: 'err', message: l10n.t('Something went wrong in the Template Library. Try Refresh.') });
			});
		}, undefined, this.subscriptions);
	}

	focus(focus: LibraryFocus): void {
		if (!this.ready) {
			this.pendingFocus = focus;
			return;
		}
		void this.post({ type: 'focus', ...focus });
	}

	private async post(message: Record<string, unknown>): Promise<void> {
		await this.panel?.webview.postMessage(message);
	}

	private projectMessage(): Record<string, unknown> | undefined {
		const project = this.host.project();
		if (!project) {
			return undefined;
		}
		const active = project.architectures.find(item => item.architectureId === project.activeArchitectureId);
		return {
			name: project.name,
			architectures: project.architectures.map(item => item.displayName),
			...(active ? { activeName: active.displayName } : {}),
			...(active && this.addHere ? { addHere: true } : {}),
		};
	}

	private postProject(): void {
		if (this.ready) {
			void this.post({ type: 'project', project: this.projectMessage() });
		}
	}

	private postList(): void {
		const page = this.host.store.current;
		const available = availableOnlinePackages(this.host.store.onlinePackages);
		const online = {
			online: this.host.store.online ?? null,
			refreshing: this.host.store.isRefreshing,
			catalogue: available.packages,
			catalogueTotal: available.total,
		};
		void this.post(page ? { type: 'list', page, ...online } : { type: 'list', error: this.host.store.error ?? l10n.t('The CloudForge service did not answer.'), ...online });
		if (page) {
			void this.postPreviews(page.templates);
		}
	}

	/** Reads each template once (batched, using cached views immediately) and sends card previews without re-sending already delivered ones. */
	private async postPreviews(templates: readonly TemplateSummary[]): Promise<void> {
		const run = ++this.previewRun;
		const candidates = templates.slice(0, MAX_PREVIEWS).filter(t => !this.sentPreviews.has(templateKey(t.id, t.version)));
		if (!candidates.length) {
			return;
		}
		const cachedItems: { key: string; diagram: unknown }[] = [];
		const queue: TemplateSummary[] = [];
		for (const item of candidates) {
			const key = templateKey(item.id, item.version);
			const cached = this.host.store.cachedView(item.id, item.version);
			if (cached) {
				this.sentPreviews.add(key);
				cachedItems.push({ key, diagram: cached.diagram });
			} else {
				queue.push(item);
			}
		}
		if (cachedItems.length) {
			await this.post({ type: 'previewBatch', items: cachedItems });
		}
		if (!queue.length) {
			return;
		}
		let pendingBatch: { key: string; diagram: unknown }[] = [];
		const flushBatch = async () => {
			if (!pendingBatch.length || run !== this.previewRun || !this.panel) {
				pendingBatch = [];
				return;
			}
			const items = pendingBatch;
			pendingBatch = [];
			await this.post({ type: 'previewBatch', items });
		};
		const worker = async () => {
			for (let next = queue.shift(); next; next = queue.shift()) {
				if (run !== this.previewRun || !this.panel) {
					return;
				}
				const key = templateKey(next.id, next.version);
				const result = await this.host.store.view(next.id, next.version);
				if (run !== this.previewRun || !this.panel) {
					return;
				}
				this.sentPreviews.add(key);
				pendingBatch.push({ key, diagram: result.ok ? result.value.diagram : null });
				if (pendingBatch.length >= PREVIEW_BATCH_SIZE) {
					await flushBatch();
				}
			}
		};
		await Promise.all(Array.from({ length: Math.min(PREVIEW_CONCURRENCY, queue.length) }, worker));
		await flushBatch();
	}

	private async handle(message: LibraryMessage | undefined): Promise<void> {
		if (!message) {
			return;
		}
		switch (message.type) {
			case 'ready': {
				this.ready = true;
				const assets = this.host.assetsRoot && this.panel ? this.panel.webview.asWebviewUri(this.host.assetsRoot).toString() : '';
				await this.post({ type: 'init', assets, exams: EXAM_NAMES, project: this.projectMessage(), ...(this.pendingFocus ? { focus: this.pendingFocus } : {}) });
				this.pendingFocus = undefined;
				if (this.host.store.current) {
					this.postList();
				} else {
					await this.host.store.load();
				}
				// The daily check runs in the background; the list updates if it brings anything new.
				// The shelf reads the verified index already on disk, without waiting for that check.
				void this.host.store.loadOnline();
				void this.host.store.refreshOnline().then(report => {
					if (catalogueIndexNeedsReload(report)) {
						void this.host.store.loadOnline(true);
					}
				});
				return;
			}
			case 'refresh': {
				this.sentPreviews.clear();
				await this.host.store.load(true);
				const report = await this.host.store.refreshOnline(true);
				await this.host.store.loadOnline(true);
				if (report?.state === 'failed' || report?.failed.length) {
					await this.post({ type: 'toast', kind: 'warn', message: report.message });
				} else if (report?.state === 'updated') {
					await this.post({ type: 'toast', kind: 'ok', message: report.message });
				}
				return;
			}
			case 'details': {
				const key = templateKey(message.templateId, message.version);
				const result = await this.host.store.view(message.templateId, message.version);
				await this.post(result.ok
					? { type: 'details', key, details: pageDetails(result.value), diagram: result.value.diagram, fields: result.value.fields }
					: { type: 'details', key, error: result.message });
				return;
			}
			case 'compatibility':
				await this.checkCompatibility(message.templateId, message.version);
				return;
			case 'validate': {
				const key = templateKey(message.templateId, message.version);
				const view = await this.host.store.view(message.templateId, message.version);
				await this.post({ type: 'validation', key, errors: view.ok ? validateParameters(view.value.fields, message.values) : {} });
				return;
			}
			case 'create':
				await this.createDraft(message.templateId, message.version, message.name, message.values);
				return;
			case 'planAdd':
				await this.planAdd(message.templateId, message.version, message.values);
				return;
			case 'applyAdd':
				await this.applyAdd(message.templateId, message.version, message.values);
				return;
			case 'importFile':
				await commands.executeCommand('cloudforge.templates.importFile');
				return;
			case 'openFolder':
				await commands.executeCommand('cloudforge.templates.openFolder');
				return;
			case 'remove':
				await commands.executeCommand('cloudforge.templates.remove', message.templateId, message.version);
				return;
			case 'openFile': {
				const view = await this.host.store.view(message.templateId, message.version);
				const file = view.ok ? view.value.details.terraformFiles.find(item => item.fileName === message.fileName) : undefined;
				if (file) {
					const doc = await workspace.openTextDocument({ content: file.contents, language: 'terraform' });
					await window.showTextDocument(doc, { preview: true, viewColumn: ViewColumn.Beside });
				}
				return;
			}
			case 'quiz':
				await commands.executeCommand('cloudforge.aiStudio.quiz', message.templateId);
				return;
			case 'copy':
				await env.clipboard.writeText(message.text);
				await this.post({ type: 'toast', kind: 'ok', message: l10n.t('Copied {0}.', message.text) });
				return;
			case 'openExternal':
				await env.openExternal(Uri.parse(message.url));
				return;
			case 'createFromArchitecture':
				await commands.executeCommand('cloudforge.templates.saveArchitecture');
				return;
			case 'exportPackage':
				await commands.executeCommand('cloudforge.templates.exportPackage', message.templateId, message.version);
				return;
			case 'download':
				await commands.executeCommand('cloudforge.templates.download', message.templateId, message.version);
				return;
			case 'downloadOnline':
				await this.downloadCataloguePackage(message.templateId, message.version);
				return;
			case 'newVersion':
				await commands.executeCommand('cloudforge.templates.newVersion', message.templateId, message.version);
				return;
			case 'editDetails':
				await commands.executeCommand('cloudforge.templates.editDetails', message.templateId, message.version);
				return;
		}
	}

	/** Q09: one official package from the verified catalogue index. The page cannot open it until this finishes. */
	private async downloadCataloguePackage(templateId: string, version: string): Promise<void> {
		const key = templateKey(templateId, version);
		if (this.onlineDownloads.has(key)) {
			return;
		}
		this.onlineDownloads.add(key);
		try {
			const result = await this.host.store.downloadOnline(templateId, version);
			if (!result.ok) {
				await this.post({ type: 'toast', kind: 'err', message: result.message });
				return;
			}
			if (!result.value.downloaded) {
				await this.post({ type: 'toast', kind: 'warn', message: result.value.message });
				return;
			}
			const name = this.host.store.find(templateId, version)?.name ?? templateId;
			await this.post({ type: 'toast', kind: 'ok', message: l10n.t('Downloaded {0}. It is in Downloaded.', name) });
		} finally {
			this.onlineDownloads.delete(key);
		}
	}

	private async checkCompatibility(templateId: string, version: string): Promise<void> {
		const key = templateKey(templateId, version);
		const project = this.host.project();
		if (!project?.activeArchitectureId) {
			await this.post({ type: 'compatibility', key, error: l10n.t('Open an architecture to check this template against it.') });
			return;
		}
		const result = await this.host.client.compatibility({ workspaceId: project.workspaceId, architectureId: project.activeArchitectureId }, templateId, version);
		await this.post(result.ok
			? { type: 'compatibility', key, result: result.value, lines: result.value.providers.map(describeProviderFit) }
			: { type: 'compatibility', key, error: result.message });
	}

	private async planAdd(templateId: string, version: string, values: Readonly<Record<string, string>>): Promise<void> {
		const key = templateKey(templateId, version);
		const built = await this.buildAddPlan(templateId, version, values);
		if (!built.ok) {
			if (this.reviewedAdd?.key === key) {
				this.reviewedAdd = undefined;
			}
			await this.post({ type: 'addFailed', key, message: built.message, ...(built.errors ? { errors: built.errors } : {}) });
			return;
		}
		this.reviewedAdd = { key, sourceRevision: built.sourceRevision, stamp: addPlanStamp(built.plan) };
		await this.post({ type: 'addPlan', key, plan: pageImportPlan(built.plan) });
	}

	private async applyAdd(templateId: string, version: string, values: Readonly<Record<string, string>>): Promise<void> {
		const key = templateKey(templateId, version);
		if (this.adding) {
			await this.post({ type: 'addFailed', key, message: l10n.t('A template is already being added.') });
			return;
		}
		this.adding = true;
		try {
			const built = await this.buildAddPlan(templateId, version, values);
			if (!built.ok) {
				await this.post({ type: 'addFailed', key, message: built.message });
				return;
			}
			if (!built.plan.files.length) {
				await this.post({ type: 'addFailed', key, message: l10n.t('This template has no Terraform to add.') });
				return;
			}
			if (built.plan.files.length > 16) {
				await this.post({ type: 'addFailed', key, message: l10n.t('This template would write more than 16 files. Create a new architecture from it instead.') });
				return;
			}
			const reviewed = this.reviewedAdd;
			const stamp = addPlanStamp(built.plan);
			if (!reviewed || reviewed.key !== key || reviewed.sourceRevision !== built.sourceRevision || reviewed.stamp !== stamp) {
				if (this.reviewedAdd === reviewed) {
					this.reviewedAdd = undefined;
				}
				await this.post({ type: 'addFailed', key, message: l10n.t('The architecture changed. Review the plan again.') });
				return;
			}
			const applied = await this.host.applyNewArchitectureFiles(built.sourceRevision, built.plan.files);
			if (this.reviewedAdd === reviewed) {
				this.reviewedAdd = undefined;
			}
			if (applied.ok && built.layout !== undefined && built.architectureId) {
				// The canvas places the added resources beside what is there once its graph has them.
				this.host.seedTemplateLayout?.(built.architectureId, {
					templateName: built.template.name,
					template: built.template,
					layout: built.layout,
					remaps: Object.fromEntries(built.plan.addressRemaps.map(remap => [remap.from, remap.to])),
					placement: 'beside',
				});
			}
			if (!applied.ok) {
				await this.post({ type: 'addFailed', key, message: applied.message });
				return;
			}
			// The canvas is already showing the architecture. Close this page so it is what is on screen.
			this.panel?.dispose();
			// The blocks already sit in main.tf, variables.tf and outputs.tf, so there is nothing to organise.
			void window.showInformationMessage(l10n.t('{0} Nothing was run.', built.plan.summary));
			void this.keepGuide(built.guide);
			// Advisory, non-blocking: scan the architecture's Terraform with Trivy if available.
			const folder = this.host.activeArchitectureFolder?.();
			if (folder) {
				void this.scanAfterAdd(folder, built.template.name);
			}
		} catch {
			await this.post({ type: 'addFailed', key, message: l10n.t('CloudForge could not add this template. Open the architecture and try again.') });
		} finally {
			this.adding = false;
		}
	}

	private trivyHintShown = false;

	/** Advisory Trivy scan after a template is added. Never blocks; quiet when Trivy is absent. */
	private async scanAfterAdd(folder: string, name: string): Promise<void> {
		if (!workspace.getConfiguration('cloudforge').get<boolean>('templates.trivy', true)) {
			return;
		}
		const result = await scanWithTrivy(folder);
		if (result.status === 'unavailable') {
			// Trivy is optional; nudge once per session, then stay quiet.
			if (!this.trivyHintShown) {
				this.trivyHintShown = true;
				const install = l10n.t('Install Trivy');
				const choice = await window.showInformationMessage(
					l10n.t('Trivy is not installed, so the code scan was skipped. Install it to scan templates as you add them.'),
					install,
				);
				if (choice === install) {
					void env.openExternal(Uri.parse('https://trivy.dev'));
				}
			}
			return;
		}
		if (result.status !== 'ok' || !result.findings.length) {
			return;
		}
		const summary = summariseTrivy(result.findings);
		const lines = sortTrivyFindings(result.findings).slice(0, 25).map(finding =>
			`${finding.severity} ${finding.id} · ${finding.file}${finding.line ? ':' + finding.line : ''} — ${finding.title}`);
		if (result.truncated) {
			lines.push(l10n.t('… and more (report truncated).'));
		}
		const details = l10n.t('Show details');
		const choice = await window.showWarningMessage(
			l10n.t('Trivy found {0} in {1}. Nothing was blocked; review before you plan.', describeTrivySummary(summary), name),
			details,
		);
		if (choice === details) {
			void window.showInformationMessage(lines.join('\n'), { modal: true });
		}
	}

	/** Plans against the architecture as it is now. The page's earlier review is not trusted. */
	private async buildAddPlan(templateId: string, version: string, values: Readonly<Record<string, string>>): Promise<{ ok: true; plan: ImportPlan; sourceRevision: string; architectureId?: string; template: LabTemplate; layout?: unknown; guide?: TemplateGuide } | { ok: false; message: string; errors?: Record<string, string> }> {
		const view = await this.host.store.view(templateId, version);
		if (!view.ok) {
			return { ok: false, message: view.message };
		}
		if (!view.value.details.usable) {
			return { ok: false, message: l10n.t('This template has safety problems and cannot be used.') };
		}
		const errors = validateParameters(view.value.fields, values);
		if (Object.keys(errors).length) {
			return { ok: false, message: l10n.t('Some values need attention.'), errors };
		}
		const architecture = await this.host.readActiveArchitecture();
		if (!architecture.ok) {
			return architecture;
		}
		const plan = planTemplateImport({
			architectureName: architecture.architectureName,
			templateId,
			templateName: view.value.details.summary.name,
			templateVersion: version,
			existing: architecture.files,
			template: view.value.details.terraformFiles.map(file => ({ fileName: file.fileName, contents: file.contents })),
			defaults: parameterDefaults(view.value.fields, values),
		});
		const guide = templateGuide(view.value.details, view.value.fields, { architecture: architecture.architectureName, filled: filledIn(values), renamed: new Map(plan.addressRemaps.map(remap => [remap.from, remap.to])) });
		return {
			ok: true, plan, sourceRevision: architecture.sourceRevision, template: labTemplate(view.value.details),
			...(guide ? { guide } : {}),
			...(architecture.architectureId ? { architectureId: architecture.architectureId } : {}),
			...(view.value.details.layout !== undefined ? { layout: taughtLayout(view.value.details, 'beside') } : {}),
		};
	}

	async createDraft(templateId: string, version: string, rawName = '', values: Readonly<Record<string, string>> = {}): Promise<void> {
		const key = templateKey(templateId, version);
		const fail = async (text: string, errors?: Record<string, string>) => {
			if (this.ready && this.panel?.visible) {
				await this.post({ type: 'createFailed', key, message: text, ...(errors ? { errors } : {}) });
			} else {
				void window.showWarningMessage(text);
			}
		};
		const project = this.host.project();
		if (!project) {
			await fail(l10n.t('Open a CloudForge project first. The new architecture is created inside it.'));
			return;
		}
		if (this.creating) {
			await fail(l10n.t('A template draft is already being created.'));
			return;
		}
		this.creating = true;
		try {
			await this.writeDraft(project, templateId, version, rawName.trim(), values, fail);
		} catch {
			await fail(l10n.t('CloudForge could not create this draft. Refresh the library and try again.'));
		} finally {
			this.creating = false;
		}
	}

	private async writeDraft(project: LibraryProjectInfo, templateId: string, version: string, customName: string, values: Readonly<Record<string, string>>, fail: (text: string, errors?: Record<string, string>) => Promise<void>): Promise<void> {
		const view = await this.host.store.view(templateId, version);
		if (!view.ok) {
			await fail(view.message);
			return;
		}
		const current = this.host.project();
		if (current?.workspaceId !== project.workspaceId) {
			await fail(l10n.t('The active CloudForge project changed. Choose the template again.'));
			return;
		}
		const existing = current.architectures.map(item => item.displayName);
		const name = customName || suggestTemplateDraftName(templateId, existing);
		if (!this.host.isValidArchitectureName(name)) {
			await fail(l10n.t('Use a valid folder name for the architecture.'));
			return;
		}
		if (existing.some(item => item.toLowerCase() === name.toLowerCase())) {
			await fail(l10n.t('An architecture called {0} already exists. Choose another name; CloudForge never overwrites one.', name));
			return;
		}
		const { details, fields } = view.value;
		if (!details.usable) {
			await fail(l10n.t('This template has safety problems and cannot be used.'));
			return;
		}
		const errors = validateParameters(fields, values);
		if (Object.keys(errors).length) {
			await fail(l10n.t('Some parameters need attention.'), errors);
			return;
		}
		const files = templateDraftFiles(details.terraformFiles);
		const tfvars = renderTfvars(details.summary, fields, values);
		if (tfvars && !files.some(file => file.fileName.toLowerCase() === 'terraform.tfvars')) {
			files.push({ fileName: 'terraform.tfvars', contents: tfvars });
		}
		const layout: TemplateLayoutSeed | undefined = details.layout !== undefined ? { templateName: details.summary.name, template: labTemplate(details), layout: taughtLayout(details, 'asIs'), remaps: {}, placement: 'asIs' } : undefined;
		const created = await this.host.createArchitecture(name, files, layout);
		if (!created) {
			await fail(l10n.t('CloudForge could not create {0}. Nothing was written.', name));
			return;
		}
		// Creating already opened the canvas and told the user. Close this page so the canvas is in front.
		this.panel?.dispose();
		// Like the guide: what goes wrong here never fails the template.
		try { await this.host.explainDesign?.(name, files, details.summary.summary, details.learning); } catch { /* the same text is in the library */ }
		void this.keepGuide(templateGuide(details, fields, { architecture: name, filled: filledIn(values) }));
	}

	/** The Terraform is already there, so a guide that cannot be written never fails the template. */
	private async keepGuide(guide: TemplateGuide | undefined): Promise<void> {
		if (guide) {
			try { await this.host.keepGuide?.(guide); } catch { /* the guide is also in the library */ }
		}
	}

	dispose(): void {
		this.panel?.dispose();
		Disposable.from(...this.subscriptions).dispose();
	}
}

const filledIn = (values: Readonly<Record<string, string>>): ReadonlySet<string> => new Set(Object.keys(values).filter(name => values[name].trim()));

const labTemplate = (details: TemplateDetails): LabTemplate => ({ id: details.summary.id, name: details.summary.name });

/** The layout with the template's notes. The guide card comes with a new architecture, and with a lab wherever it goes. */
function taughtLayout(details: TemplateDetails, placement: TemplateLayoutSeed['placement']): unknown {
	const lab = details.summary.categories.includes('fundamentals');
	return withLearningNotes(details.layout, details.learning, placement === 'asIs' || lab ? { title: details.summary.name } : undefined);
}

/** Only what the page shows; the page never needs the archive bytes or raw layout. */
function pageDetails(view: TemplateView): Record<string, unknown> {
	const { details } = view;
	const guide = templateGuide(details, view.fields);
	return {
		...(guide ? { guide: guide.body } : {}),
		explained: explainTemplate(details.summary.summary, details.terraformFiles, details.learning),
		archiveSha256: details.archiveSha256,
		...(details.readme ? { readme: details.readme } : {}),
		...(details.changelog ? { changelog: details.changelog } : {}),
		...(details.estimatedCost ? { estimatedCost: details.estimatedCost } : {}),
		...(details.levelMetrics ? { levelMetrics: details.levelMetrics } : {}),
		...(details.references ? { references: details.references } : {}),
		...(details.learning ? { learning: details.learning } : {}),
		...(details.exams ? { exams: details.exams } : {}),
		terraformFiles: details.terraformFiles,
		problems: details.problems,
		findings: details.findings satisfies readonly TemplateFinding[],
		usable: details.usable,
	};
}
