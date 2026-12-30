/*---------------------------------------------------------------------------------------------
 *  Restore Center sidebar (activity bar): the History Explorer for one architecture at a time.
 *  Architecture selector, current revision, pending changes, snapshots, checkpoints, restores,
 *  recently changed resources and the latest history. Clicking a revision shows
 *  its details under it; every action is the graph editor's own. The page is historyExplorerPage.ts.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, l10n, Uri, window, workspace, type ExtensionContext, type WebviewView, type WebviewViewProvider } from 'vscode';
import { buildExplorerHtml, EXPLORER_LISTS, revisionCard, type ExplorerList, type ExplorerPage, type RevisionExtras } from './historyExplorerPage.ts';
import { mapCanvasChange } from './revisionDetails.ts';
import { summarizeWorkingState, type RevisionSummary, type WorkingState } from './revisionModel.ts';
import type { ArchitectureRef, RevisionService } from './revisionService.ts';

/** What the buttons of an open row do; each one is the same function the graph uses. */
export type RevisionAction = 'restore' | 'compareNow' | 'changes' | 'bringBack' | 'newArchitecture' | 'name' | 'export' | 'remove';
const REVISION_ACTIONS: ReadonlySet<unknown> = new Set<RevisionAction>(['restore', 'compareNow', 'changes', 'bringBack', 'newArchitecture', 'name', 'export', 'remove']);

export interface HistoryExplorerHost {
	project(): { readonly workspaceId: string; readonly displayName: string; readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[] } | undefined;
	openArchitectureId(): string | undefined;
	/** The architecture the graph editor shows, so both stay on the same one. */
	graphArchitectureId(): string | undefined;
	selectedRevisionId(): string | undefined;
	/** Unsaved editors and canvas, and a save on its way into history (workbench state). */
	workingState(ref: { readonly workspaceId: string; readonly architectureId: string }): WorkingState;
	openGraph(architectureId: string, revisionId?: string, query?: string): Promise<void>;
	act(action: RevisionAction, ref: ArchitectureRef, revisionId: string): Promise<void>;
	openDiff(ref: ArchitectureRef, revisionId: string, fileName: string): Promise<void>;
	createSnapshot(architectureId: string): Promise<void>;
	recordNow(architectureId: string): Promise<void>;
}

export function activateHistoryExplorer(context: ExtensionContext, service: RevisionService, host: HistoryExplorerHost): { refresh(): void; refreshWorking(): void; architectureId(): string | undefined } {
	let view: WebviewView | undefined;
	let architectureId: string | undefined;
	let request = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Last page drawn, so a save or keystroke redraws the working status without a service call. */
	let lastPage: ExplorerPage | undefined;
	let lastRef: ArchitectureRef | undefined;
	let opened: { list: ExplorerList; revisionId: string; extras?: RevisionExtras } | undefined;

	function current(): string | undefined {
		const project = host.project();
		const ids = project?.architectures.map(item => item.architectureId) ?? [];
		for (const candidate of [host.graphArchitectureId(), architectureId, host.openArchitectureId(), ids[0]]) {
			if (candidate && ids.includes(candidate)) {
				return candidate;
			}
		}
		return undefined;
	}

	/** What an open row shows beyond the summary: the canvas, and how the design differs now. */
	async function readExtras(ref: ArchitectureRef, revision: RevisionSummary, head: boolean): Promise<RevisionExtras> {
		const kept = revision.kind !== 'revision' || (!revision.changes.length && !revision.layoutOnly);
		const canvasChanged = revision.layoutOnly || revision.subsystems.includes('canvas');
		const [own, before, since] = await Promise.all([
			revision.hasCanvas && (kept || canvasChanged) ? service.readCanvas(ref, revision.id) : undefined,
			!kept && canvasChanged && revision.parentId ? service.readCanvas(ref, revision.parentId) : undefined,
			head ? undefined : service.compare(ref, revision.id, 'working'),
		]);
		const document = own?.ok ? own.value ?? undefined : undefined;
		return {
			...(document ? { map: mapCanvasChange(before ? (before.ok ? before.value ?? undefined : undefined) : document, document) } : {}),
			...(since?.ok ? { sinceThen: since.value } : {}),
			...(own && !own.ok ? { message: own.message } : since && !since.ok ? { message: since.message } : {}),
		};
	}

	/** Reads what the open row still misses and puts it into the page that is shown. */
	async function fillCard(): Promise<void> {
		const target = opened, page = lastPage, ref = lastRef;
		const revision = target && page?.history?.revisions.find(item => item.id === target.revisionId);
		if (!target || !page || !ref || !revision) {
			return;
		}
		const post = () => view?.webview.postMessage({ type: 'card', revisionId: revision.id, list: target.list, html: revisionCard(revision, page, target.extras) });
		void post();
		const extras = await readExtras(ref, revision, page.history?.headRevisionId === revision.id);
		if (opened === target) {
			target.extras = extras;
			void post();
		}
	}

	async function render(): Promise<void> {
		if (!view || !view.visible) {
			return;
		}
		const token = ++request;
		const project = host.project();
		architectureId = current();
		const architectures = (project?.architectures ?? []).map(item => ({ architectureId: item.architectureId, name: item.displayName, open: item.architectureId === host.openArchitectureId() }));
		let page: ExplorerPage = { architectures, now: Date.now(), revisionRetentionLimit: service.revisionRetentionLimit, ...(architectureId ? { architectureId } : {}) };
		if (!project || !architectureId) {
			page = { ...page, error: l10n.t('Open a CloudForge project to see its architecture history.') };
		} else {
			const result = await service.history({ workspaceId: project.workspaceId, architectureId }, 400);
			const ref = { workspaceId: project.workspaceId, architectureId };
			page = result.ok
				? { ...page, history: result.value, working: summarizeWorkingState(host.workingState(ref), result.value.pendingChanges), ...(host.selectedRevisionId() ? { selectedRevisionId: host.selectedRevisionId() } : {}) }
				: { ...page, error: result.message };
			lastRef = ref;
		}
		if (!view || token !== request) {
			return;
		}
		if (opened && !page.history?.revisions.some(item => item.id === opened!.revisionId)) {
			opened = undefined;
		}
		lastPage = page;
		view.webview.html = buildExplorerHtml({ ...page, ...(opened ? { opened } : {}) }, randomBytes(16).toString('base64'), view.webview.cspSource);
		if (opened) {
			// The design moved on, so "Compared with now" may be old.
			void fillCard();
		}
		if (page.history && lastRef && await service.describeLayouts(lastRef, page.history.revisions) && token === request) {
			await render();
		}
	}

	function renderWorking(): void {
		if (!view || !view.visible || !lastPage?.history || !lastRef || lastRef.architectureId !== current()) {
			return;
		}
		const working = summarizeWorkingState(host.workingState(lastRef), lastPage.history.pendingChanges);
		if (lastPage.working && JSON.stringify(lastPage.working) === JSON.stringify(working)) {
			return;
		}
		lastPage = { ...lastPage, working, now: Date.now() };
		view.webview.html = buildExplorerHtml({ ...lastPage, ...(opened ? { opened } : {}) }, randomBytes(16).toString('base64'), view.webview.cspSource);
	}

	const provider: WebviewViewProvider = {
		resolveWebviewView(webviewView) {
			view = webviewView;
			webviewView.webview.options = { enableScripts: true, localResourceRoots: [Uri.joinPath(context.extensionUri, 'resources')] };
			webviewView.webview.onDidReceiveMessage(async (message: { type?: unknown; architectureId?: unknown; revisionId?: unknown; list?: unknown; open?: unknown; fileName?: unknown; address?: unknown }) => {
				const target = current();
				const revisionId = typeof message.revisionId === 'string' && /^[0-9a-f]{32}$/.test(message.revisionId) ? message.revisionId : undefined;
				if (revisionId && lastRef && REVISION_ACTIONS.has(message.type)) {
					await host.act(message.type as RevisionAction, lastRef, revisionId);
					return;
				}
				switch (message.type) {
					case 'toggle':
						if (revisionId && EXPLORER_LISTS.includes(message.list as ExplorerList)) {
							opened = message.open === true ? { list: message.list as ExplorerList, revisionId } : undefined;
							await fillCard();
						}
						return;
					case 'diff':
						if (revisionId && lastRef && typeof message.fileName === 'string') {
							await host.openDiff(lastRef, revisionId, message.fileName);
						}
						return;
					case 'resource':
						if (target && typeof message.address === 'string') {
							await host.openGraph(target, undefined, message.address);
						}
						return;
					case 'architecture':
						if (typeof message.architectureId === 'string' && host.project()?.architectures.some(item => item.architectureId === message.architectureId)) {
							architectureId = message.architectureId;
							opened = undefined;
							await host.openGraph(architectureId);
							void render();
						}
						return;
					case 'graph':
						if (target) {
							await host.openGraph(target, revisionId);
						}
						return;
					case 'snapshot':
						if (target) {
							await host.createSnapshot(target);
						}
						return;
					case 'record':
						if (target) {
							await host.recordNow(target);
							void render();
						}
						return;
					case 'saveAll':
						await commands.executeCommand('workbench.action.files.saveAll');
						return;
					case 'settings':
						await commands.executeCommand('workbench.action.openSettings', 'cloudforge.history');
						return;
					case 'retention':
						await commands.executeCommand('workbench.action.openSettings', '@id:cloudforge.history.maxRevisions');
						return;
					case 'cleanUp':
						await commands.executeCommand('cloudforge.restoreCenter.cleanUp', target);
						return;
					case 'backups':
						await commands.executeCommand('cloudforge.restoreFromHistory');
						return;
				}
			});
			webviewView.onDidChangeVisibility(() => void render());
			webviewView.onDidDispose(() => { view = undefined; });
			void render();
		},
	};
	context.subscriptions.push(
		window.registerWebviewViewProvider('cloudforge.restore', provider, { webviewOptions: { retainContextWhenHidden: false } }),
		commands.registerCommand('cloudforge.refreshRestore', () => render()),
		workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('cloudforge.history.maxRevisions')) { void render(); }
		}),
	);
	return {
		// Saves and layout moves arrive in bursts; one redraw per burst is enough.
		refresh: () => {
			if (timer) {
				clearTimeout(timer);
			}
			timer = setTimeout(() => void render(), 250);
		},
		refreshWorking: () => renderWorking(),
		architectureId: () => current(),
	};
}
