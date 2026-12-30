/*---------------------------------------------------------------------------------------------
 *  Restore Center revision graph editor (main editor area). The webview only presents; every
 *  read, plan and restore goes to the service through RevisionService.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, env, l10n, Uri, ViewColumn, window, workspace, type ExtensionContext, type WebviewPanel } from 'vscode';
import { deletedBlocks, mergeReturningLayout, planBringBack, planPutBlock, type BringBackPlan } from './bringBack.ts';
import { newArchitectureFiles } from './newArchitecture.ts';
import { buildRestoreCenterHtml } from './restoreCenterPage.ts';
import { describeFileLines, mapCanvasChange, resourceTrail, storedBlocks, type CanvasMap } from './revisionDetails.ts';
import { describeHistoryHealth, describeOrigin, describePlan, revisionTitle, summarizeWorkingState, withKnownParents, type ArchitectureHistory, type CleanupChoice, type RestoreScope, type RevisionSummary, type WorkingState } from './revisionModel.ts';
import type { ArchitectureRef, ChangeRecorder, RevisionService } from './revisionService.ts';
import type { HistoryDiffProvider } from './historyDiff.ts';

export interface RestoreCenterPanelHost {
	project(): { readonly workspaceId: string; readonly displayName: string; readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[] } | undefined;
	openArchitectureId(): string | undefined;
	/** Folder of an architecture on disk, for "compare with the current file". */
	architectureFolder(architectureId: string): Uri | undefined;
	/** The Terraform files on disk, by name. */
	readFiles(ref: ArchitectureRef): Promise<ReadonlyMap<string, string>>;
	/** Writes and saves whole files; false when nothing could be written. */
	writeFiles(ref: ArchitectureRef, files: readonly { readonly name: string; readonly text: string; readonly created: boolean }[]): Promise<boolean>;
	/** Unsaved Studio or editor changes that a restore would overwrite; a sentence, or undefined. */
	blockReason(architectureId: string): string | undefined;
	/** Puts a restored canvas document into the canvas view state and redraws. */
	applyCanvas(ref: ArchitectureRef, document: string): Promise<void>;
	/** Re-reads the architecture after files changed. */
	refreshArchitecture(ref: ArchitectureRef): Promise<void>;
	/** Asks for a name and makes a new architecture in the project; its name, or undefined when nothing was made. */
	createArchitecture(from: { readonly suggested: string; readonly prompt: string; readonly label: string; readonly files: readonly { readonly relativePath: string; readonly contents: string }[]; readonly canvas?: string }): Promise<string | undefined>;
	onHistoryChanged(): void;
	/** Unsaved editors and canvas, and whether a save is on its way into history (workbench state, no service call). */
	workingState(ref: ArchitectureRef): WorkingState;
	/** Opens an architecture file in the editor (for an unsaved file on the working row). */
	openFile(ref: ArchitectureRef, fileName: string): Promise<void>;
}

type Inbound =
	| { type: 'ready' } | { type: 'refresh' } | { type: 'snapshot' } | { type: 'capture' } | { type: 'saveAll' } | { type: 'more' } | { type: 'verify' } | { type: 'showDeleted' }
	| { type: 'openFile'; fileName: string }
	| { type: 'changes'; from: string; to: string }
	| { type: 'architecture'; architectureId: string }
	| { type: 'select'; revisionId: string }
	| { type: 'compare'; from: string; to: string }
	/** What one revision did to a file, as lines in the inspector. */
	| { type: 'fileLines'; revisionId: string; fileName: string }
	/** The canvas of a revision against the one before it, or against the canvas now. */
	| { type: 'canvasMap'; revisionId: string; against: 'parent' | 'working' }
	/** Every block stored in a revision, and how each differs from now. */
	| { type: 'blocks'; revisionId: string }
	/** The revisions that touched one resource, through its renames. */
	| { type: 'trail'; address: string }
	/** Restores one block: as it was just before, or just after, a revision. */
	| { type: 'putBlock'; revisionId: string; address: string; side: 'before' | 'after' }
	| { type: 'export'; revisionId: string }
	| { type: 'newArchitecture'; revisionId: string }
	| { type: 'planCleanUp'; what: CleanupChoice[]; beforeMs?: number; request: number }
	| { type: 'applyCleanUp'; cleanupToken: string }
	| { type: 'removeRevision'; revisionId: string }
	| { type: 'diff'; revisionId: string; fileName: string; against: 'parent' | 'current' }
	| { type: 'openAt'; revisionId: string; fileName: string }
	| { type: 'diffPair'; from: string; to: string; fileName: string; fromName: string }
	| { type: 'plan'; revisionId: string; scope: RestoreScope; files: string[] }
	| { type: 'apply'; planToken: string }
	| { type: 'name'; revisionId: string }
	| { type: 'undoRestore'; revisionId: string }
	| { type: 'bringBack'; revisionId: string }
	| { type: 'recover'; mode: 'rollback' | 'complete' };

const REVISION = /^[0-9a-f]{32}$/;
const ADDRESS = /^[A-Za-z_][\w.-]{2,259}$/;
const CLEANUPS: readonly CleanupChoice[] = ['layout', 'checkpoints', 'daily', 'all'];
const FILE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,200}\.tf(\.json)?$/i;

function parseInbound(value: unknown): Inbound | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as Record<string, unknown>;
	const revision = (key: string) => typeof message[key] === 'string' && REVISION.test(message[key] as string);
	const side = (key: string) => message[key] === 'working' || revision(key);
	const file = (key: string) => typeof message[key] === 'string' && FILE.test(message[key] as string) && !(message[key] as string).includes('..');
	switch (message.type) {
		case 'ready': case 'refresh': case 'snapshot': case 'capture': case 'saveAll': case 'more': case 'verify': case 'showDeleted':
			return { type: message.type };
		case 'openFile':
			return file('fileName') ? { type: 'openFile', fileName: message.fileName as string } : undefined;
		case 'changes':
			return (side('from') || message.from === 'parent') && side('to') ? { type: 'changes', from: message.from as string, to: message.to as string } : undefined;
		case 'architecture':
			return typeof message.architectureId === 'string' ? { type: 'architecture', architectureId: message.architectureId } : undefined;
		case 'select': case 'blocks': case 'export': case 'newArchitecture': case 'removeRevision': case 'name': case 'undoRestore': case 'bringBack':
			return revision('revisionId') ? { type: message.type, revisionId: message.revisionId as string } : undefined;
		case 'compare':
			return side('from') && side('to') ? { type: 'compare', from: message.from as string, to: message.to as string } : undefined;
		case 'fileLines':
			return revision('revisionId') && file('fileName') ? { type: 'fileLines', revisionId: message.revisionId as string, fileName: message.fileName as string } : undefined;
		case 'canvasMap':
			return revision('revisionId') && (message.against === 'parent' || message.against === 'working') ? { type: 'canvasMap', revisionId: message.revisionId as string, against: message.against } : undefined;
		case 'trail':
			return typeof message.address === 'string' && ADDRESS.test(message.address) ? { type: 'trail', address: message.address } : undefined;
		case 'putBlock':
			return revision('revisionId') && typeof message.address === 'string' && ADDRESS.test(message.address) && (message.side === 'before' || message.side === 'after')
				? { type: 'putBlock', revisionId: message.revisionId as string, address: message.address, side: message.side } : undefined;
		case 'planCleanUp': {
			const what = Array.isArray(message.what) ? CLEANUPS.filter(item => (message.what as unknown[]).includes(item)) : [];
			return what.length ? { type: 'planCleanUp', what, ...(typeof message.beforeMs === 'number' && Number.isSafeInteger(message.beforeMs) && message.beforeMs > 0 ? { beforeMs: message.beforeMs } : {}), request: Number(message.request) || 0 } : undefined;
		}
		case 'applyCleanUp':
			return typeof message.cleanupToken === 'string' && /^clean-[0-9a-f]{32}$/.test(message.cleanupToken) ? { type: 'applyCleanUp', cleanupToken: message.cleanupToken } : undefined;
		case 'diff':
			return revision('revisionId') && file('fileName') && (message.against === 'parent' || message.against === 'current')
				? { type: 'diff', revisionId: message.revisionId as string, fileName: message.fileName as string, against: message.against } : undefined;
		case 'openAt':
			return revision('revisionId') && file('fileName') ? { type: 'openAt', revisionId: message.revisionId as string, fileName: message.fileName as string } : undefined;
		case 'diffPair':
			return side('from') && side('to') && file('fileName') && file('fromName')
				? { type: 'diffPair', from: message.from as string, to: message.to as string, fileName: message.fileName as string, fromName: message.fromName as string } : undefined;
		case 'plan': {
			const scope = message.scope;
			const files = Array.isArray(message.files) ? message.files.filter((item): item is string => typeof item === 'string' && FILE.test(item)).slice(0, 256) : [];
			return revision('revisionId') && (scope === 'full' || scope === 'code' || scope === 'files' || scope === 'canvas')
				? { type: 'plan', revisionId: message.revisionId as string, scope, files } : undefined;
		}
		case 'apply':
			return typeof message.planToken === 'string' && /^hist-[0-9a-f]{32}$/.test(message.planToken) ? { type: 'apply', planToken: message.planToken } : undefined;
		case 'recover':
			return message.mode === 'rollback' || message.mode === 'complete' ? { type: 'recover', mode: message.mode } : undefined;
		default:
			return undefined;
	}
}

export class RestoreCenterPanel {
	private panel: WebviewPanel | undefined;
	private architectureId: string | undefined;
	private history: ArchitectureHistory | undefined;
	/** Extra pages of older revisions the person asked for, for the shown architecture. */
	private olderPages = 0;
	private olderArchitectureId: string | undefined;
	private selectedRevision: string | undefined;
	private pendingReveal: string | undefined;
	/** Revision whose restore plan opens once the page shows it (Studio History "Restore…"). */
	private pendingRestore: string | undefined;
	/** Show the clean-up choices once the page is up (the sidebar's "Clean up history"). */
	private pendingCleanUp = false;
	/** A search to show once (File History: the file's name), then the person's own search. */
	private pendingQuery: string | undefined;
	private loadToken = 0;
	private restoring = false;

	constructor(
		private readonly context: ExtensionContext,
		private readonly service: RevisionService,
		private readonly recorder: ChangeRecorder,
		private readonly diffs: HistoryDiffProvider,
		private readonly host: RestoreCenterPanelHost,
	) { }

	get currentArchitectureId(): string | undefined {
		return this.architectureId;
	}

	get selectedRevisionId(): string | undefined {
		return this.selectedRevision;
	}

	/** Opens or focuses the graph editor, optionally on an architecture and revision. */
	async open(architectureId?: string, revisionId?: string, startRestore = false, query?: string): Promise<void> {
		const project = this.host.project();
		this.pendingRestore = startRestore && revisionId ? revisionId : undefined;
		this.pendingQuery = query;
		this.architectureId = architectureId
			?? this.architectureId
			?? this.host.openArchitectureId()
			?? project?.architectures[0]?.architectureId;
		if (revisionId) {
			this.selectedRevision = revisionId;
		}
		this.pendingReveal = revisionId;
		if (this.panel) {
			this.panel.reveal(this.panel.viewColumn ?? ViewColumn.Active);
			await this.refresh(revisionId);
			return;
		}
		const panel = window.createWebviewPanel('cloudforge.restoreCenter', l10n.t('Restore Center'), ViewColumn.Active, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: [Uri.joinPath(this.context.extensionUri, 'resources')],
		});
		this.attach(panel);
	}

	/** Opens the graph with the clean-up choices shown. */
	async cleanUp(architectureId?: string): Promise<void> {
		this.pendingCleanUp = true;
		await this.open(architectureId);
	}

	/**
	 * After a window reload VS Code hands back the Restore Center tab it had open. The graph is
	 * rebuilt from the service's durable history; only the architecture and selected revision come
	 * from the page state (presentation, never history).
	 */
	revive(panel: WebviewPanel, state: unknown): void {
		const saved = (state ?? {}) as { architectureId?: unknown; selected?: unknown };
		if (typeof saved.architectureId === 'string') {
			this.architectureId = saved.architectureId;
		}
		if (typeof saved.selected === 'string' && /^[0-9a-f]{32}$/.test(saved.selected)) {
			this.selectedRevision = saved.selected;
		}
		if (this.panel && this.panel !== panel) {
			panel.dispose();
			return;
		}
		panel.webview.options = { enableScripts: true, localResourceRoots: [Uri.joinPath(this.context.extensionUri, 'resources')] };
		this.attach(panel);
	}

	/** Closes the tab when it shows an architecture that left the project. */
	closeFor(architectureId: string): void {
		if (this.architectureId === architectureId) {
			this.architectureId = undefined;
			this.panel?.dispose();
		}
	}

	private attach(panel: WebviewPanel): void {
		panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'history', 'restore-mark.svg');
		const nonce = randomBytes(16).toString('base64');
		panel.webview.html = buildRestoreCenterHtml(nonce, panel.webview.cspSource);
		panel.webview.onDidReceiveMessage(value => void this.handle(parseInbound(value)));
		panel.onDidDispose(() => {
			if (this.panel === panel) {
				this.panel = undefined;
			}
		});
		this.panel = panel;
	}

	/** Checks the shown architecture's history and reports in the page and a notification. */
	async verify(architectureId?: string): Promise<void> {
		if (architectureId && architectureId !== this.architectureId) {
			await this.open(architectureId);
		}
		const ref = this.ref();
		if (!ref) {
			return;
		}
		const result = await window.withProgress({ location: { viewId: 'cloudforge.restore' }, title: l10n.t('Checking history') }, () => this.service.verify(ref));
		if (!result.ok) {
			void window.showWarningMessage(result.message);
			return;
		}
		const report = describeHistoryHealth(result.value);
		this.post({ type: 'health', ok: report.ok, text: report.text, damaged: result.value.damaged.map(item => item.revisionId) });
		if (report.ok) {
			void window.showInformationMessage(report.text);
		} else {
			void window.showWarningMessage(report.text);
		}
	}

	/** Reloads the history of the shown architecture (after a save, restore or architecture change). */
	async refresh(selectRevisionId?: string): Promise<void> {
		const panel = this.panel;
		if (!panel) {
			return;
		}
		const project = this.host.project();
		const architectures = (project?.architectures ?? []).map(item => ({
			architectureId: item.architectureId,
			name: item.displayName,
			open: item.architectureId === this.host.openArchitectureId(),
		}));
		if (!project || !this.architectureId || !architectures.some(item => item.architectureId === this.architectureId)) {
			this.architectureId = this.host.openArchitectureId() ?? architectures[0]?.architectureId;
		}
		if (!project || !this.architectureId) {
			void panel.webview.postMessage({ type: 'state', architectures, error: l10n.t('Open a CloudForge project to see its architecture history.') });
			return;
		}
		const token = ++this.loadToken;
		const ref = { workspaceId: project.workspaceId, architectureId: this.architectureId };
		if (this.olderArchitectureId !== this.architectureId) {
			this.olderArchitectureId = this.architectureId;
			this.olderPages = 0;
		}
		let result = await this.service.history(ref);
		for (let page = 0; result.ok && result.value.truncated && page < this.olderPages; page++) {
			const loaded = result.value;
			const oldest = loaded.revisions[loaded.revisions.length - 1]?.sequence;
			const older = await this.service.history(ref, 400, oldest);
			if (!older.ok) {
				break;
			}
			result = { ok: true, value: { ...loaded, revisions: withKnownParents([...loaded.revisions, ...older.value.revisions], !older.value.truncated), truncated: older.value.truncated } };
		}
		if (token !== this.loadToken || !this.panel) {
			return;
		}
		if (!result.ok) {
			this.history = undefined;
			void panel.webview.postMessage({ type: 'state', architectures, architectureId: this.architectureId, error: result.message });
			return;
		}
		this.history = result.value;
		panel.title = l10n.t('Restore Center · {0}', result.value.architectureName);
		void panel.webview.postMessage({
			type: 'state',
			architectures,
			architectureId: this.architectureId,
			history: { ...result.value, revisions: result.value.revisions.map(item => withOriginText(item, result.value.revisions)) },
			working: summarizeWorkingState(this.host.workingState(ref), result.value.pendingChanges),
			...(this.pendingQuery !== undefined ? { query: this.pendingQuery } : {}),
			...(selectRevisionId ?? this.selectedRevision ? { selectRevisionId: selectRevisionId ?? this.selectedRevision } : {}),
			...(this.pendingReveal ? { revealRevisionId: this.pendingReveal } : {}),
		});
		this.pendingReveal = undefined;
		this.pendingQuery = undefined;
		const restore = this.pendingRestore;
		this.pendingRestore = undefined;
		if (restore && result.value.revisions.some(item => item.id === restore)) {
			void panel.webview.postMessage({ type: 'startRestore', revisionId: restore });
		}
		if (this.pendingCleanUp) {
			this.pendingCleanUp = false;
			void panel.webview.postMessage({ type: 'startCleanUp' });
		}
		if (await this.service.describeLayouts(ref, result.value.revisions) && token === this.loadToken) {
			await this.refresh();
		}
	}

	/**
	 * Unsaved / saved / adding-to-history status changed. Uses the last history read for the
	 * saved-but-not-in-a-revision files; a recorded revision triggers a full refresh anyway.
	 */
	postWorking(architectureId?: string): void {
		const ref = this.ref();
		if (!this.panel || !ref || (architectureId && architectureId !== ref.architectureId)) {
			return;
		}
		this.post({ type: 'working', working: summarizeWorkingState(this.host.workingState(ref), this.history?.pendingChanges ?? []) });
	}

	private ref(): ArchitectureRef | undefined {
		const project = this.host.project();
		return project && this.architectureId ? { workspaceId: project.workspaceId, architectureId: this.architectureId } : undefined;
	}

	private post(message: Record<string, unknown>): void {
		void this.panel?.webview.postMessage(message);
	}

	private async handle(message: Inbound | undefined): Promise<void> {
		const ref = this.ref();
		if (!message) {
			return;
		}
		switch (message.type) {
			case 'ready':
			case 'refresh':
				await this.refresh();
				return;
			case 'showDeleted':
				await commands.executeCommand('cloudforge.showDeletedArchitectures');
				return;
			case 'verify':
				await this.verify();
				return;
			case 'more':
				// Older history loads a page at a time; the graph keeps what it already shows.
				this.olderPages = Math.min(this.olderPages + 1, 12);
				await this.refresh();
				return;
			case 'architecture':
				if (this.host.project()?.architectures.some(item => item.architectureId === message.architectureId)) {
					this.architectureId = message.architectureId;
					this.selectedRevision = undefined;
					await this.refresh();
					this.host.onHistoryChanged();
				}
				return;
			case 'select': {
				if (!ref) {
					return;
				}
				this.selectedRevision = message.revisionId;
				const detail = await this.service.revision(ref, message.revisionId);
				if (detail.ok) {
					// The graph knows the nearest older revision when the recorded one is no longer stored.
					const shown = this.history?.revisions.find(item => item.id === message.revisionId);
					const { parentId: _recorded, ...rest } = detail.value;
					this.post({ type: 'detail', revision: withOriginText({ ...rest, ...(shown?.parentId ? { parentId: shown.parentId } : {}) }, this.history?.revisions) });
				} else {
					this.post({ type: 'detailError', revisionId: message.revisionId, message: detail.message });
				}
				this.host.onHistoryChanged();
				return;
			}
			case 'compare':
				if (ref) {
					const comparison = await this.service.compare(ref, message.from, message.to);
					if (comparison.ok) {
						const sides = comparison.value.canvas.changed ? [await this.canvasOf(ref, message.from), await this.canvasOf(ref, message.to)] : undefined;
						this.post({ type: 'comparison', comparison: { ...comparison.value, ...(sides ? { canvasMap: mapCanvasChange(sides[0], sides[1]) } : {}) } });
					} else {
						void window.showWarningMessage(comparison.message);
					}
				}
				return;
			case 'changes':
				if (ref) {
					await this.openChanges(ref, message.from, message.to);
				}
				return;
			case 'fileLines':
				if (ref) {
					const revision = await this.revisionOf(ref, message.revisionId);
					const change = revision?.changes.find(item => item.path === message.fileName);
					const before = revision?.parentId && change?.change !== 'added' ? await this.service.readFile(ref, revision.parentId, change?.from ?? message.fileName) : undefined;
					const after = change?.change !== 'deleted' ? await this.service.readFile(ref, message.revisionId, message.fileName) : undefined;
					const failed = [before, after].find(side => side && !side.ok);
					this.post({
						type: 'fileLines', revisionId: message.revisionId, fileName: message.fileName,
						...(failed && !failed.ok ? { message: failed.message } : { lines: describeFileLines(before?.ok ? before.value : '', after?.ok ? after.value : '') }),
					});
				}
				return;
			case 'canvasMap':
				if (ref) {
					const parent = (await this.revisionOf(ref, message.revisionId))?.parentId;
					const own = await this.canvasOf(ref, message.revisionId);
					const map: CanvasMap = message.against === 'working'
						? mapCanvasChange(own, await this.canvasOf(ref, 'working'))
						: mapCanvasChange(parent ? await this.canvasOf(ref, parent) : undefined, own);
					this.post({ type: 'canvasMap', revisionId: message.revisionId, against: message.against, map });
				}
				return;
			case 'blocks':
				if (ref) {
					const then = await this.filesOf(ref, message.revisionId);
					this.post({ type: 'blocks', revisionId: message.revisionId, ...(then ? { blocks: storedBlocks(then, await this.host.readFiles(ref)) } : { message: l10n.t('CloudForge could not read the files of this revision.') }) });
				}
				return;
			case 'trail':
				this.post({ type: 'trail', address: message.address, revisionIds: resourceTrail(this.history?.revisions ?? [], message.address) });
				return;
			case 'putBlock':
				if (ref) {
					await this.putBlock(ref, message.revisionId, message.address, message.side);
				}
				return;
			case 'export':
				if (ref) {
					await this.exportRevision(ref, message.revisionId);
				}
				return;
			case 'newArchitecture':
				if (ref) {
					await this.newArchitectureFrom(ref, message.revisionId);
				}
				return;
			case 'planCleanUp':
				if (ref) {
					await this.recorder.flushAll();
					const plan = await this.service.planCleanup(ref, { what: message.what, ...(message.beforeMs ? { beforeMs: message.beforeMs } : {}) });
					this.post({ type: 'cleanUpPlan', request: message.request, ...(plan.ok ? { plan: { ...plan.value, revisionIds: undefined, count: plan.value.revisionIds.length } } : { message: plan.message }) });
				}
				return;
			case 'applyCleanUp':
				if (ref) {
					await this.applyCleanUp(ref, message.cleanupToken);
				}
				return;
			case 'removeRevision':
				if (ref) {
					await this.removeRevision(ref, message.revisionId);
				}
				return;
			case 'diff':
				if (ref) {
					await this.openDiff(ref, message.revisionId, message.fileName, message.against);
				}
				return;
			case 'openAt':
				if (ref) {
					await this.openAt(ref, message.revisionId, message.fileName);
				}
				return;
			case 'diffPair':
				if (ref) {
					await this.openPairDiff(ref, message.from, message.to, message.fromName, message.fileName);
				}
				return;
			case 'plan':
				if (ref) {
					await this.plan(ref, message.revisionId, message.scope, message.files);
				}
				return;
			case 'apply':
				if (ref) {
					await this.apply(ref, message.planToken);
				}
				return;
			case 'name':
				if (ref) {
					await this.nameRevision(ref, message.revisionId);
				}
				return;
			case 'undoRestore':
				if (ref) {
					const restore = this.history?.revisions.find(item => item.id === message.revisionId);
					if (restore?.parentId) {
						this.selectedRevision = restore.parentId;
						await this.refresh(restore.parentId);
						await this.plan(ref, restore.parentId, 'full', []);
					}
				}
				return;
			case 'bringBack':
				if (ref) {
					await this.bringBack(ref, message.revisionId);
				}
				return;
			case 'snapshot':
				await this.createSnapshot();
				return;
			case 'saveAll':
				// Workbench Save All: the one save system. History follows the saves.
				await commands.executeCommand('workbench.action.files.saveAll');
				return;
			case 'openFile':
				if (ref) {
					await this.host.openFile(ref, message.fileName);
				}
				return;
			case 'capture':
				if (ref) {
					// Saved files that no revision holds yet; the service labels the change from the files.
					await this.recorder.recordNow(ref, { origin: 'user', operation: 'save', authoring: 'unknown' });
					await this.refresh();
					this.host.onHistoryChanged();
				}
				return;
			case 'recover':
				if (ref) {
					await this.recover(ref, message.mode);
				}
				return;
		}
	}

	/**
	 * Every code change between two states in VS Code's multi-file changes editor (the Source
	 * Control view of changes). `from` may be 'parent' (what one revision changed); either side may
	 * be 'working' (the files on disk). Revision sides are read-only revision URIs loaded on demand.
	 */
	async openChanges(ref: ArchitectureRef, from: string, to: string): Promise<void> {
		const target = to === 'working' ? undefined : await this.revisionOf(ref, to);
		const base = from === 'parent' ? target?.parentId : from;
		let changes: readonly { readonly path: string; readonly change: string; readonly from?: string }[];
		if (from === 'parent') {
			changes = target?.changes ?? [];
		} else {
			const comparison = await this.service.compare(ref, from, to);
			if (!comparison.ok) {
				void window.showWarningMessage(comparison.message);
				return;
			}
			changes = comparison.value.fileChanges;
		}
		if (!changes.length) {
			void window.showInformationMessage(l10n.t('No Terraform file differs between these two.'));
			return;
		}
		const side = async (state: string | undefined, fileName: string): Promise<Uri | undefined> => {
			if (!state) {
				return undefined;
			}
			if (state === 'working') {
				const uri = this.currentFileUri(ref.architectureId, fileName);
				return await this.fileExists(uri) ? uri : undefined;
			}
			return this.diffs.revisionUri({ ...ref, revisionId: state, fileName }, this.labelOf(state));
		};
		const entries = [];
		for (const change of changes) {
			const oldName = change.from ?? change.path;
			const left = change.change === 'added' ? undefined : await side(base, oldName);
			const right = change.change === 'deleted' ? undefined : await side(to, change.path);
			entries.push({ label: this.currentFileUri(ref.architectureId, change.path) ?? right ?? left ?? this.diffs.emptyUri(change.path), left, right });
		}
		const name = (state: string | undefined) => !state ? l10n.t('Nothing') : state === 'working' ? l10n.t('Current files') : (() => {
			const revision = this.history?.revisions.find(item => item.id === state);
			return revision ? `#${revision.sequence} ${revision.name ?? revision.label}` : state.slice(0, 8);
		})();
		const title = from === 'parent' && target
			? l10n.t('Changes in #{0} {1}', target.sequence, target.name ?? target.label)
			: l10n.t('{0} ⟷ {1}', name(base), name(to));
		await this.diffs.openChanges(title, entries);
	}

	/** A revision of any architecture: from the graph when it shows that one, else read from history (Timeline, Explorer). */
	private async revisionOf(ref: ArchitectureRef, revisionId: string): Promise<RevisionSummary | undefined> {
		const shown = this.history && this.history.architectureId === ref.architectureId && this.history.workspaceId === ref.workspaceId
			? this.history.revisions.find(item => item.id === revisionId)
			: undefined;
		if (shown) {
			return shown;
		}
		const result = await this.service.history(ref);
		return result.ok ? result.value.revisions.find(item => item.id === revisionId) : undefined;
	}

	/** The canvas document stored in a revision, or the one of now. */
	private async canvasOf(ref: ArchitectureRef, side: string): Promise<string | undefined> {
		if (side === 'working') {
			return this.recorder.currentCanvas(ref);
		}
		const stored = await this.service.readCanvas(ref, side);
		return stored.ok ? stored.value ?? undefined : undefined;
	}

	/** Every stored file of a revision; undefined when one cannot be read. */
	private async filesOf(ref: ArchitectureRef, revisionId: string): Promise<ReadonlyMap<string, string> | undefined> {
		const detail = await this.service.revision(ref, revisionId);
		if (!detail.ok) {
			return undefined;
		}
		const texts = await Promise.all(detail.value.files.map(async file => [file.name, await this.service.readFile(ref, revisionId, file.name)] as const));
		const files = new Map<string, string>();
		for (const [name, text] of texts) {
			if (!text.ok) {
				return undefined;
			}
			files.set(name, text.value);
		}
		return files;
	}

	private labelOf(revisionId: string): string | undefined {
		const revision = this.history?.revisions.find(item => item.id === revisionId);
		return revision ? revision.name ?? revision.label : undefined;
	}

	private currentFileUri(architectureId: string, fileName: string): Uri | undefined {
		const folder = this.host.architectureFolder(architectureId);
		return folder ? Uri.joinPath(folder, fileName) : undefined;
	}

	private async fileExists(uri: Uri | undefined): Promise<boolean> {
		if (!uri) {
			return false;
		}
		try {
			await workspace.fs.stat(uri);
			return true;
		} catch {
			return false;
		}
	}

	/** GitLens "Open File at Revision": the file as it was in that revision, read-only. Nothing is written. */
	async openAt(ref: ArchitectureRef, revisionId: string, fileName: string): Promise<void> {
		const revision = await this.revisionOf(ref, revisionId);
		const label = revision ? `#${revision.sequence} ${revision.name ?? revision.label}` : undefined;
		try {
			const document = await workspace.openTextDocument(this.diffs.revisionUri({ ...ref, revisionId, fileName }, label));
			await window.showTextDocument(document, { preview: true });
		} catch {
			void window.showWarningMessage(l10n.t('{0} is not stored in that revision.', fileName));
		}
	}

	/** The change a revision made to a file (parent → revision), or the revision vs. the file now. */
	async openDiff(ref: ArchitectureRef, revisionId: string, fileName: string, against: 'parent' | 'current'): Promise<void> {
		const revision = await this.revisionOf(ref, revisionId);
		const after = await this.service.readFile(ref, revisionId, fileName);
		if (against === 'current') {
			if (!after.ok) {
				void window.showWarningMessage(after.message);
				return;
			}
			const current = this.currentFileUri(ref.architectureId, fileName);
			await this.diffs.openPair(
				l10n.t('{0} ({1} ↔ Current)', fileName, revision ? `#${revision.sequence}` : l10n.t('Revision')),
				fileName, after.value,
				await this.fileExists(current) ? current : undefined,
			);
			return;
		}
		const renamedFrom = revision?.changes.find(change => change.path === fileName && change.change === 'renamed')?.from;
		const before = revision?.parentId ? await this.service.readFile(ref, revision.parentId, renamedFrom ?? fileName) : undefined;
		await this.diffs.openTexts(
			l10n.t('{0} (#{1})', fileName, revision?.sequence ?? '?'),
			renamedFrom ?? fileName, before?.ok ? before.value : '',
			fileName, after.ok ? after.value : '',
		);
	}

	private async openPairDiff(ref: ArchitectureRef, from: string, to: string, fromName: string, toName: string): Promise<void> {
		const read = async (side: string, name: string): Promise<{ text?: string; uri?: Uri }> => {
			if (side === 'working') {
				const uri = this.currentFileUri(ref.architectureId, name);
				return await this.fileExists(uri) ? { uri } : { text: '' };
			}
			const result = await this.service.readFile(ref, side, name);
			return { text: result.ok ? result.value : '' };
		};
		const left = await read(from, fromName);
		const right = await read(to, toName);
		const label = (side: string) => side === 'working' ? l10n.t('Current') : this.labelOf(side) ?? side.slice(0, 8);
		if (right.uri) {
			await this.diffs.openPair(l10n.t('{0} ({1} ↔ {2})', toName, label(from), label(to)), fromName, left.text ?? '', right.uri);
		} else {
			await this.diffs.openTexts(l10n.t('{0} ({1} ↔ {2})', toName, label(from), label(to)), fromName, left.text ?? '', toName, right.text ?? '');
		}
	}

	private async ensureOpen(ref: ArchitectureRef): Promise<boolean> {
		if (this.host.openArchitectureId() === ref.architectureId) {
			return true;
		}
		const name = this.host.project()?.architectures.find(item => item.architectureId === ref.architectureId)?.displayName ?? '';
		const open = l10n.t('Open {0}', name);
		const choice = await window.showInformationMessage(l10n.t('Restoring writes files, so {0} needs to be the open architecture.', name), open);
		if (choice !== open) {
			return false;
		}
		await commands.executeCommand('cloudforge.openArchitectureCanvas', ref.architectureId);
		return this.host.openArchitectureId() === ref.architectureId;
	}

	async plan(ref: ArchitectureRef, revisionId: string, scope: RestoreScope, files: readonly string[]): Promise<void> {
		if (!await this.ensureOpen(ref)) {
			this.post({ type: 'plan', error: true });
			return;
		}
		await this.recorder.flushAll();
		const result = await this.service.plan(ref, revisionId, scope, files, this.history?.headRevisionId);
		if (!result.ok) {
			if (result.code === 'STALE_SOURCE') {
				await this.refresh(revisionId);
				const retry = await this.service.plan(ref, revisionId, scope, files, this.history?.headRevisionId);
				if (retry.ok) {
					this.post({ type: 'plan', plan: { ...retry.value, sentence: describePlan(retry.value) } });
					return;
				}
			}
			void window.showWarningMessage(result.message);
			this.post({ type: 'plan', error: true });
			return;
		}
		this.post({ type: 'plan', plan: { ...result.value, sentence: describePlan(result.value) } });
	}

	async apply(ref: ArchitectureRef, planToken: string): Promise<boolean> {
		if (this.restoring) {
			return false;
		}
		const blocked = this.host.blockReason(ref.architectureId);
		if (blocked) {
			void window.showWarningMessage(blocked);
			this.post({ type: 'busy', busy: false });
			return false;
		}
		this.restoring = true;
		this.recorder.setEnabled(false);
		try {
			const result = await this.service.apply(ref, planToken, this.recorder.currentCanvas(ref));
			if (!result.ok) {
				void window.showErrorMessage(result.message);
				await this.refresh();
				return false;
			}
			// Read the restored files first, so the canvas reopens on them: a resource the restore brings back
			// then takes its saved place and box instead of being laid out as new against the old graph.
			await this.host.refreshArchitecture(ref);
			if (result.value.canvasDocument) {
				this.recorder.rememberCanvas(ref, result.value.canvasDocument);
				await this.host.applyCanvas(ref, result.value.canvasDocument);
			}
			await this.refresh(result.value.revision.id);
			this.host.onHistoryChanged();
			const undo = l10n.t('Undo restore');
			void window.showInformationMessage(l10n.t('{0}. The state before it is kept as a checkpoint.', result.value.revision.label), undo).then(async choice => {
				if (choice === undo) {
					this.selectedRevision = result.value.checkpointRevisionId;
					await this.open(ref.architectureId, result.value.checkpointRevisionId);
					await this.plan(ref, result.value.checkpointRevisionId, 'full', []);
				}
			});
			return true;
		} finally {
			this.recorder.setEnabled(true);
			this.restoring = false;
		}
	}

	/** Undoes a change from the place that made it, with the same checks as a restore from the graph. */
	async restoreTo(ref: ArchitectureRef, revisionId: string): Promise<boolean> {
		await this.recorder.flushAll();
		const history = await this.service.history(ref, 1);
		const plan = history.ok ? await this.service.plan(ref, revisionId, 'full', [], history.value.headRevisionId) : history;
		if (!plan.ok) {
			void window.showWarningMessage(plan.message);
			return false;
		}
		return this.apply(ref, plan.value.planToken);
	}

	/** Puts back only what a revision deleted. Everything done since stays, and the result is a new revision. */
	async bringBack(ref: ArchitectureRef, revisionId: string): Promise<void> {
		if (this.restoring || !await this.ensureOpen(ref)) {
			return;
		}
		await this.recorder.flushAll();
		const blocked = this.host.blockReason(ref.architectureId);
		if (blocked) {
			void window.showWarningMessage(blocked);
			return;
		}
		const revision = await this.service.revision(ref, revisionId);
		const parentId = (await this.revisionOf(ref, revisionId))?.parentId;
		if (!revision.ok || !parentId) {
			void window.showWarningMessage(revision.ok ? l10n.t('There is no older revision to bring these back from.') : revision.message);
			return;
		}
		const before = new Map<string, string>();
		for (const name of new Set(deletedBlocks(revision.value.resources).map(item => item.file!))) {
			const text = await this.service.readFile(ref, parentId, name);
			if (text.ok) {
				before.set(name, text.value);
			}
		}
		const resources = revision.value.resources;
		const make = (now: ReadonlyMap<string, string>) => planBringBack(resources, before, now);
		const plan = make(await this.host.readFiles(ref));
		if (!plan.addresses.length) {
			void window.showInformationMessage(plan.alreadyThere.length
				? l10n.t('Nothing to bring back: what this change deleted is already in the design.')
				: l10n.t('CloudForge could not read the deleted blocks from the older files. Use "Go to before this change" instead.'));
			return;
		}
		const names = namesOf(plan.addresses);
		await this.writeBlocks(ref, plan, make, {
			question: plan.addresses.length === 1 ? l10n.t('Bring back 1 deleted block?') : l10n.t('Bring back {0} deleted blocks?', plan.addresses.length),
			notes: [
				...plan.files.map(file => file.created ? l10n.t('{0} is created again.', file.name) : l10n.t('Added at the end of {0}.', file.name)),
				l10n.t('Everything else stays as it is now, including edits made since. Nothing is deployed.'),
				l10n.t('References to these from other resources, if the delete removed any, do not come back. The Issues list shows what needs them.'),
				...(plan.alreadyThere.length ? [l10n.t('Already in the design: {0}', plan.alreadyThere.join(', '))] : []),
				...(plan.notFound.length ? [l10n.t('Could not be read: {0}', plan.notFound.join(', '))] : []),
			],
			confirm: l10n.t('Bring back'),
			operation: 'bring-back',
			label: `Brought back ${names}`,
			done: l10n.t('Brought back {0}. Your other edits were kept.', names),
			layoutFrom: parentId,
		});
	}

	/** Restores one block and leaves everything else, in its file and in the others, as it is now. */
	async putBlock(ref: ArchitectureRef, revisionId: string, address: string, side: 'before' | 'after'): Promise<void> {
		if (this.restoring || !await this.ensureOpen(ref)) {
			return;
		}
		await this.recorder.flushAll();
		const revision = await this.revisionOf(ref, revisionId);
		const source = side === 'before' ? revision?.parentId : revisionId;
		const then = source ? await this.filesOf(ref, source) : undefined;
		const blocked = this.host.blockReason(ref.architectureId);
		if (blocked || !source || !then) {
			void window.showWarningMessage(blocked ?? l10n.t('CloudForge could not read the files of this revision.'));
			return;
		}
		const make = (now: ReadonlyMap<string, string>) => planPutBlock(address, then, now);
		const plan = make(await this.host.readFiles(ref));
		if (plan.problem) {
			void window.showInformationMessage(plan.problem === 'same' ? l10n.t('{0} is already like that in the design.', address)
				: plan.problem === 'twice' ? l10n.t('{0} is declared more than once now. Fix that first, then try again.', address)
					: side === 'before' ? l10n.t('{0} did not exist before this change.', address) : l10n.t('{0} is not in this revision.', address));
			return;
		}
		const moment = side === 'before' ? l10n.t('just before #{0}', revision?.sequence ?? '?') : l10n.t('in #{0}', revision?.sequence ?? '?');
		await this.writeBlocks(ref, plan, make, {
			question: l10n.t('Restore {0} as it was {1}?', address, moment),
			notes: [
				plan.replaces ? l10n.t('Its block in {0} is replaced.', plan.files[0].name) : plan.files[0].created ? l10n.t('{0} is created again.', plan.files[0].name) : l10n.t('Added at the end of {0}.', plan.files[0].name),
				l10n.t('Everything else stays as it is now, including edits made since. Nothing is deployed.'),
			],
			confirm: l10n.t('Restore'),
			operation: 'restore-block',
			label: `Restored ${address} from #${revision?.sequence ?? '?'}`,
			done: l10n.t('Restored {0}. Your other edits were kept.', address),
			...(plan.replaces ? {} : { layoutFrom: source }),
		});
	}

	/** Asks, checks that nothing changed meanwhile, writes the planned files and records one revision. */
	private async writeBlocks(ref: ArchitectureRef, plan: BringBackPlan, make: (now: ReadonlyMap<string, string>) => BringBackPlan, words: { readonly question: string; readonly notes: readonly string[]; readonly confirm: string; readonly operation: string; readonly label: string; readonly done: string; /** The revision that has the canvas places of blocks that come back. */ readonly layoutFrom?: string }): Promise<void> {
		const shown = plan.addresses.length > 12 ? [...plan.addresses.slice(0, 12), l10n.t('and {0} more', plan.addresses.length - 12)] : plan.addresses;
		const choice = await window.showInformationMessage(words.question, { modal: true, detail: [...shown, '', ...words.notes].join('\n') }, words.confirm);
		if (choice !== words.confirm) {
			return;
		}
		// The dialog can stay open for a while: do not write over something that changed meanwhile.
		const again = this.host.blockReason(ref.architectureId);
		if (again || JSON.stringify(make(await this.host.readFiles(ref))) !== JSON.stringify(plan)) {
			void window.showWarningMessage(again ?? l10n.t('The files changed while this was open. Try again.'));
			return;
		}
		this.restoring = true;
		try {
			const merged = words.layoutFrom ? mergeReturningLayout(await this.canvasOf(ref, words.layoutFrom), this.recorder.currentCanvas(ref), plan.addresses) : undefined;
			const written = await this.host.writeFiles(ref, plan.files);
			this.recorder.noteWrite(ref, { origin: 'user', operation: words.operation, authoring: 'unknown', label: words.label });
			if (!written) {
				void window.showErrorMessage(l10n.t('CloudForge could not save every file. Check the open editors, then try again.'));
				return;
			}
			await this.host.refreshArchitecture(ref);
			if (merged) {
				this.recorder.rememberCanvas(ref, merged);
				await this.host.applyCanvas(ref, merged);
			}
			await this.recorder.flushArchitecture(ref);
			this.selectedRevision = undefined;
			await this.refresh();
			this.host.onHistoryChanged();
			void window.showInformationMessage(words.done);
		} finally {
			this.restoring = false;
		}
	}

	/** Writes a revision's Terraform files into a new folder of the person's choice. The design is not touched. */
	async exportRevision(ref: ArchitectureRef, revisionId: string): Promise<void> {
		const revision = await this.revisionOf(ref, revisionId);
		const files = await this.filesOf(ref, revisionId);
		if (!revision || !files?.size) {
			void window.showWarningMessage(files ? l10n.t('This revision holds no Terraform file.') : l10n.t('CloudForge could not read the files of this revision.'));
			return;
		}
		const picked = await window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, title: l10n.t('Save a copy of #{0}', revision.sequence), openLabel: l10n.t('Save here') });
		if (!picked?.[0]) {
			return;
		}
		const name = `${(this.nameOf(ref) ?? 'architecture').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'architecture'} revision ${revision.sequence}`;
		let folder = Uri.joinPath(picked[0], name);
		for (let copy = 2; await this.fileExists(folder); copy++) {
			folder = Uri.joinPath(picked[0], `${name} (${copy})`);
		}
		try {
			await workspace.fs.createDirectory(folder);
			for (const [file, text] of files) {
				await workspace.fs.writeFile(Uri.joinPath(folder, file), new TextEncoder().encode(text));
			}
		} catch {
			void window.showErrorMessage(l10n.t('CloudForge could not write to {0}.', folder.fsPath));
			return;
		}
		const show = l10n.t('Show folder');
		if (await window.showInformationMessage(l10n.t('Saved {0} files to {1}.', files.size, folder.fsPath), show) === show) {
			await commands.executeCommand('revealFileInOS', folder);
		}
	}

	private nameOf(ref: ArchitectureRef): string | undefined {
		return this.host.project()?.architectures.find(item => item.architectureId === ref.architectureId)?.displayName;
	}

	/**
	 * A separate architecture from the files and canvas of a revision, to try something beside the original.
	 * It gets a history of its own and shares no Terraform state, so neither can change what the other deployed.
	 */
	async newArchitectureFrom(ref: ArchitectureRef, revisionId: string): Promise<void> {
		const [revision, stored, canvas] = [await this.revisionOf(ref, revisionId), await this.filesOf(ref, revisionId), await this.canvasOf(ref, revisionId)];
		if (!revision || !stored?.size) {
			void window.showWarningMessage(stored ? l10n.t('This revision holds no Terraform file.') : l10n.t('CloudForge could not read the files of this revision.'));
			return;
		}
		const { files, stateSettingsRemoved, localModules } = newArchitectureFiles(stored);
		const original = this.nameOf(ref) ?? l10n.t('the original');
		const from = revision.name ? `"${revision.name}"` : `#${revision.sequence}`;
		const name = await this.host.createArchitecture({
			suggested: `${original} ${revision.name ?? revision.sequence}`,
			prompt: l10n.t('Made from {0} of {1}, with its canvas. {1} stays as it is. Nothing is deployed.', from, original),
			label: l10n.t('Started from {0} of {1}', from, original),
			files,
			...(canvas ? { canvas } : {}),
		});
		if (!name) {
			return;
		}
		void window.showInformationMessage([
			l10n.t('Created {0} from {1}. It has its own history, and nothing is deployed for it.', name, from),
			l10n.t('Its resources still have the names {0} uses. Change them before you deploy both.', original),
			...(stateSettingsRemoved.length ? [l10n.t('The state backend setting was left out of {0}, so the two cannot change each other\'s resources.', stateSettingsRemoved.join(', '))] : []),
			...(localModules.length ? [l10n.t('History does not keep local modules. Copy these from {0}: {1}.', original, localModules.join(', '))] : []),
		].join(' '));
	}

	private async applyCleanUp(ref: ArchitectureRef, cleanupToken: string): Promise<void> {
		const result = await this.service.applyCleanup(ref, cleanupToken);
		if (!result.ok) {
			this.post({ type: 'cleanUpPlan', message: result.message });
			void window.showWarningMessage(result.message);
			return;
		}
		await this.refresh();
		this.host.onHistoryChanged();
		this.post({ type: 'cleanedUp' });
		void window.showInformationMessage(result.value.removed === 1 ? l10n.t('Removed 1 revision from history. {0} are left.', result.value.remaining) : l10n.t('Removed {0} revisions from history. {1} are left.', result.value.removed, result.value.remaining));
	}

	/** Takes one revision out of history for good. The design and the other revisions stay. */
	async removeRevision(ref: ArchitectureRef, revisionId: string): Promise<void> {
		const revision = await this.revisionOf(ref, revisionId);
		const plan = await this.service.planCleanup(ref, { revisionIds: [revisionId] });
		if (!plan.ok || !revision) {
			void window.showWarningMessage(plan.ok ? l10n.t('That revision is no longer available.') : plan.message);
			return;
		}
		if (!plan.value.revisionIds.length) {
			void window.showInformationMessage(plan.value.kept.named ? l10n.t('A named snapshot is never removed. Take its name away first.') : l10n.t('The current revision is your design now, so it stays.'));
			return;
		}
		const remove = l10n.t('Remove from history');
		const choice = await window.showWarningMessage(l10n.t('Remove #{0} from history?', revision.sequence), {
			modal: true,
			detail: [revision.name ?? revisionTitle(revision, this.history?.revisions), '', l10n.t('You cannot go back to this point afterwards, and this cannot be undone. Your design and every other revision stay as they are.')].join('\n'),
		}, remove);
		if (choice === remove) {
			this.selectedRevision = undefined;
			await this.applyCleanUp(ref, plan.value.cleanupToken);
		}
	}

	private async recover(ref: ArchitectureRef, mode: 'rollback' | 'complete'): Promise<void> {
		if (!await this.ensureOpen(ref)) {
			return;
		}
		this.recorder.setEnabled(false);
		try {
			const result = await this.service.recover(ref, mode);
			if (!result.ok) {
				void window.showErrorMessage(result.message);
				return;
			}
			await this.host.refreshArchitecture(ref);
			await this.refresh(result.value.id);
			this.host.onHistoryChanged();
			void window.showInformationMessage(result.value.label);
		} finally {
			this.recorder.setEnabled(true);
		}
	}

	async nameRevision(ref: ArchitectureRef, revisionId: string): Promise<void> {
		const revision = await this.revisionOf(ref, revisionId);
		if (!revision) {
			void window.showWarningMessage(l10n.t('That revision is no longer available.'));
			return;
		}
		const name = await window.showInputBox({
			title: l10n.t('Name this revision'),
			prompt: l10n.t('Named snapshots are kept when older history is cleaned up. Leave empty to remove the name.'),
			value: revision.name ?? '',
			validateInput: value => value.length > 80 ? l10n.t('Use 80 characters or fewer.') : undefined,
		});
		if (name === undefined) {
			return;
		}
		const result = await this.service.name(ref, revisionId, name.trim() || null);
		if (!result.ok) {
			void window.showWarningMessage(result.message);
			return;
		}
		await this.refresh(revisionId);
		this.host.onHistoryChanged();
	}

	async createSnapshot(architectureId?: string): Promise<void> {
		const project = this.host.project();
		const target = architectureId ?? this.architectureId ?? this.host.openArchitectureId();
		if (!project || !target) {
			void window.showInformationMessage(l10n.t('Open a CloudForge architecture to take a snapshot.'));
			return;
		}
		const ref = { workspaceId: project.workspaceId, architectureId: target };
		const name = await window.showInputBox({
			title: l10n.t('Create snapshot'),
			prompt: l10n.t('A named snapshot of the code, files and canvas as they are now. For example: Before networking redesign.'),
			placeHolder: l10n.t('Working Azure architecture'),
			validateInput: value => !value.trim() ? l10n.t('Give the snapshot a name.') : value.length > 80 ? l10n.t('Use 80 characters or fewer.') : undefined,
		});
		if (!name) {
			return;
		}
		await this.recorder.flushAll();
		const recorded = await this.recorder.recordNow(ref, { origin: 'user', operation: 'snapshot', kind: 'snapshot', name: name.trim(), label: name.trim() });
		if (recorded) {
			void window.showInformationMessage(l10n.t('Snapshot "{0}" saved.', name.trim()));
			if (this.panel && this.architectureId === target) {
				await this.refresh(recorded.id);
			}
			this.host.onHistoryChanged();
		}
	}

	async copyRevisionId(revisionId: string): Promise<void> {
		await env.clipboard.writeText(revisionId);
	}
}

function namesOf(addresses: readonly string[]): string {
	return addresses.slice(0, 2).join(', ') + (addresses.length > 2 ? ` and ${addresses.length - 2} more` : '');
}

function withOriginText<T extends RevisionSummary>(revision: T, all?: readonly RevisionSummary[]): T & { readonly originText: string; readonly title: string; readonly deletedCount: number } {
	return { ...revision, originText: describeOrigin(revision), title: revisionTitle(revision, all), deletedCount: revision.parentId ? deletedBlocks(revision.resources).length : 0 };
}
