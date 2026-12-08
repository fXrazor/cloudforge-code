/*---------------------------------------------------------------------------------------------
 *  Restore Center sidebar (activity bar): the History Explorer for one architecture at a time.
 *  Architecture selector, current revision, pending changes, snapshots, checkpoints, restores,
 *  recently changed resources and the latest history. Clicking anything opens the revision
 *  graph editor on it. Service text is escaped before it reaches the page.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, l10n, Uri, window, type ExtensionContext, type WebviewView, type WebviewViewProvider } from 'vscode';
import { describeOrigin, recentlyModifiedResources, summarizeWorkingState, type ArchitectureHistory, type RevisionSummary, type WorkingState, type WorkingSummary } from './revisionModel.ts';
import type { RevisionService } from './revisionService.ts';

export interface HistoryExplorerHost {
	project(): { readonly workspaceId: string; readonly displayName: string; readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[] } | undefined;
	openArchitectureId(): string | undefined;
	/** The architecture the graph editor shows, so both stay on the same one. */
	graphArchitectureId(): string | undefined;
	selectedRevisionId(): string | undefined;
	/** Unsaved editors and canvas, and a save on its way into history (workbench state). */
	workingState(ref: { readonly workspaceId: string; readonly architectureId: string }): WorkingState;
	openGraph(architectureId: string, revisionId?: string): Promise<void>;
	createSnapshot(architectureId: string): Promise<void>;
	recordNow(architectureId: string): Promise<void>;
}

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character] ?? character);
}

function ago(ms: number, now: number): string {
	const diff = now - ms;
	if (diff < 60_000) { return 'just now'; }
	if (diff < 3_600_000) { return `${Math.floor(diff / 60_000)} min ago`; }
	if (diff < 86_400_000) { return `${Math.floor(diff / 3_600_000)} h ago`; }
	return new Date(ms).toLocaleDateString();
}

function bytes(value: number): string {
	return value < 1024 * 1024 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export interface ExplorerPage {
	readonly architectures: readonly { readonly architectureId: string; readonly name: string; readonly open: boolean }[];
	readonly architectureId?: string;
	readonly history?: ArchitectureHistory;
	readonly working?: WorkingSummary;
	readonly selectedRevisionId?: string;
	readonly error?: string;
	readonly now: number;
}

function revisionItem(revision: RevisionSummary, page: ExplorerPage, extra = ''): string {
	const head = page.history?.headRevisionId === revision.id;
	const selected = page.selectedRevisionId === revision.id;
	const tags = [
		head ? '<span class="tag current">Current</span>' : '',
		revision.name ? `<span class="tag snapshot">${escapeHtml(revision.name)}</span>` : '',
		revision.kind === 'checkpoint' ? '<span class="tag">Checkpoint</span>' : '',
		revision.kind === 'restore' ? '<span class="tag restore">Restore</span>' : '',
		revision.origin === 'ai' ? '<span class="tag ai">AI</span>' : '',
		revision.layoutOnly ? '<span class="tag">Layout</span>' : '',
	].join('');
	return `<li><button type="button" class="rev${selected ? ' selected' : ''}" data-action="reveal" data-revision="${escapeHtml(revision.id)}" title="${escapeHtml(`${revision.label}\n${describeOrigin(revision)} · ${new Date(revision.createdMs).toLocaleString()}`)}">
<span class="dot ${escapeHtml(revision.kind)}${revision.origin === 'ai' ? ' ai' : ''}"></span><span class="text">${escapeHtml(revision.name && revision.kind === 'snapshot' ? revision.label : revision.label)}</span>${tags}${extra}<span class="when">${escapeHtml(ago(revision.createdMs, page.now))}</span></button></li>`;
}

function group(title: string, body: string, open = true, count?: number): string {
	return `<details${open ? ' open' : ''}><summary>${escapeHtml(title)}${count !== undefined ? `<span class="count">${count}</span>` : ''}</summary>${body}</details>`;
}

export function buildExplorerHtml(page: ExplorerPage, nonce: string, cspSource: string): string {
	const options = page.architectures.map(item => `<option value="${escapeHtml(item.architectureId)}"${item.architectureId === page.architectureId ? ' selected' : ''}>${escapeHtml(item.name)}${item.open ? ' (open)' : ''}</option>`).join('');
	const history = page.history;
	let body = '';
	if (page.error) {
		body = `<p class="note">${escapeHtml(page.error)}</p>`;
	} else if (!history) {
		body = '<p class="note">Loading history…</p>';
	} else {
		const revisions = history.revisions;
		const head = revisions.find(item => item.id === history.headRevisionId);
		if (history.recovery) {
			body += `<div class="warn" role="alert"><strong>A restore was interrupted.</strong> Open the revision graph to roll it back or finish it.<button type="button" class="link" data-action="graph">Open revision graph</button></div>`;
		}
		body += group('Current revision', head
			? `<ul>${revisionItem(head, page)}</ul><p class="note">${escapeHtml(describeOrigin(head))} · ${head.resourceCount} resources · ${head.fileCount} files</p>`
			: '<p class="note">No revision yet. The first save or snapshot starts the history.</p>');
		const working = page.working;
		if (working) {
			const files = working.files.map(file => `<li class="file"><span class="mark ${file.state === 'unsaved' ? 'unsaved' : 'saved'}" title="${file.state === 'unsaved' ? 'Unsaved in the editor' : 'Saved'}">${file.state === 'unsaved' ? '●' : '✓'}</span>${escapeHtml(file.path)}</li>`).join('');
			body += group('Working changes', `<p class="status ${escapeHtml(working.tone)}" role="status"><strong>${escapeHtml(working.title)}</strong> · ${escapeHtml(working.detail)}</p>${files ? `<ul>${files}</ul>` : ''}${working.tone === 'unsaved' ? '<button type="button" class="link" data-action="saveAll">Save all</button>' : ''}${working.canRecord ? '<button type="button" class="link" data-action="record">Add to history now</button>' : ''}`, working.tone !== 'clean', working.files.length || undefined);
		}
		const snapshots = revisions.filter(item => item.kind === 'snapshot' || item.name);
		body += group('Named snapshots', snapshots.length ? `<ul>${snapshots.map(item => revisionItem(item, page)).join('')}</ul>` : '<p class="note">None yet. Create one before a big change.</p>', true, snapshots.length);
		const checkpoints = revisions.filter(item => item.kind === 'checkpoint').slice(0, 8);
		body += group('Automatic checkpoints', checkpoints.length ? `<ul>${checkpoints.map(item => revisionItem(item, page)).join('')}</ul>` : '<p class="note">CloudForge takes one before every restore.</p>', false, checkpoints.length);
		const restores = revisions.filter(item => item.kind === 'restore').slice(0, 8);
		body += group('Restoration history', restores.length ? `<ul>${restores.map(item => revisionItem(item, page)).join('')}</ul>` : '<p class="note">Nothing restored yet.</p>', false, restores.length);
		const resources = recentlyModifiedResources(revisions);
		body += group('Recently modified resources', resources.length
			? `<ul>${resources.map(item => `<li><button type="button" class="rev" data-action="reveal" data-revision="${escapeHtml(item.revisionId)}"><span class="mark ${escapeHtml(item.change)}">${escapeHtml(item.change[0].toUpperCase())}</span><span class="text mono">${escapeHtml(item.address)}</span><span class="when">${escapeHtml(ago(item.at, page.now))}</span></button></li>`).join('')}</ul>`
			: '<p class="note">No resource changes recorded yet.</p>', false, resources.length);
		body += group('Architecture history', revisions.length
			? `<input type="search" id="filter" placeholder="Filter history" aria-label="Filter history"><ul id="history">${revisions.slice(0, 60).map(item => revisionItem(item, page)).join('')}</ul>${revisions.length > 60 || history.truncated ? '<button type="button" class="link" data-action="graph">Show all in the revision graph</button>' : ''}`
			: '<p class="note">No revisions yet.</p>', true, history.total);
		body += group('Storage and settings', `<p class="note">${history.total} revisions · ${escapeHtml(bytes(history.storageBytes))} on this computer, outside the project folder. Git is not needed.${history.corruptRecords ? ` ${history.corruptRecords} damaged records skipped.` : ''}</p>
<button type="button" class="link" data-action="settings">History settings</button><button type="button" class="link" data-action="backups">Older file backups…</button>`, false);
	}
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body { padding: 0 0 12px; color: var(--vscode-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
.top { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; position: sticky; top: 0; background: var(--vscode-sideBar-background); z-index: 1; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); }
select, input { width: 100%; box-sizing: border-box; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); padding: 3px 6px; font: inherit; }
select:focus, input:focus, button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.buttons { display: flex; gap: 6px; }
.primary { flex: 1; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 4px 8px; cursor: pointer; font: inherit; }
.primary:hover { background: var(--vscode-button-hoverBackground); }
.secondary { flex: 1; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 4px 8px; cursor: pointer; font: inherit; }
details { border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-widget-border, transparent)); }
summary { padding: 5px 12px; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; cursor: pointer; display: flex; }
summary .count { margin-left: auto; font-weight: 400; color: var(--vscode-descriptionForeground); }
ul { list-style: none; margin: 0; padding: 0 0 4px; }
details input { margin: 2px 12px 4px; width: calc(100% - 24px); }
.rev { width: 100%; display: flex; align-items: center; gap: 6px; padding: 2px 12px; border: none; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; }
.rev:hover { background: var(--vscode-list-hoverBackground); }
.rev.selected { background: var(--vscode-list-inactiveSelectionBackground); }
.text { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mono { font-family: var(--vscode-editor-font-family); font-size: 11px; }
.when { color: var(--vscode-descriptionForeground); font-size: 11px; white-space: nowrap; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vscode-charts-green); flex: none; }
.dot.snapshot { background: var(--vscode-charts-yellow); transform: rotate(45deg); border-radius: 1px; }
.dot.checkpoint { background: transparent; border: 2px solid var(--vscode-descriptionForeground); border-radius: 1px; width: 6px; height: 6px; }
.dot.restore { background: var(--vscode-charts-orange); }
.dot.ai { background: var(--vscode-charts-purple); }
.tag { font-size: 10px; border: 1px solid currentColor; border-radius: 3px; padding: 0 4px; white-space: nowrap; color: var(--vscode-descriptionForeground); }
.tag.current { background: var(--vscode-charts-green); color: var(--vscode-editor-background); border-color: transparent; }
.tag.snapshot { color: var(--vscode-charts-yellow); }
.tag.restore { color: var(--vscode-charts-orange); }
.tag.ai { color: var(--vscode-charts-purple); }
.file { padding: 2px 12px; display: flex; gap: 6px; align-items: baseline; }
.mark { font-weight: 700; font-size: 11px; width: 10px; }
.mark.added { color: var(--vscode-gitDecoration-addedResourceForeground); }
.mark.modified, .mark.moved, .mark.unsaved { color: var(--vscode-gitDecoration-modifiedResourceForeground); }
.mark.saved { color: var(--vscode-gitDecoration-addedResourceForeground); }
.status { margin: 2px 12px 4px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.status strong { color: var(--vscode-foreground); font-weight: 600; }
.status.unsaved strong { color: var(--vscode-gitDecoration-modifiedResourceForeground); }
.mark.deleted, .mark.removed { color: var(--vscode-gitDecoration-deletedResourceForeground); }
.mark.renamed { color: var(--vscode-gitDecoration-renamedResourceForeground); }
.note { color: var(--vscode-descriptionForeground); margin: 4px 12px; font-size: 12px; }
.link { background: none; border: none; color: var(--vscode-textLink-foreground); cursor: pointer; padding: 2px 12px; font: inherit; display: block; }
.warn { margin: 8px 12px; padding: 8px; border-left: 3px solid var(--vscode-inputValidation-warningBorder); background: var(--vscode-inputValidation-warningBackground); }
</style></head><body>
<div class="top">
<select id="architecture" aria-label="Architecture to inspect">${options}</select>
<div class="buttons"><button type="button" class="primary" data-action="graph">Open revision graph</button><button type="button" class="secondary" data-action="snapshot" title="Name the current state">Snapshot</button></div>
</div>
${body}
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.getElementById('architecture').addEventListener('change', event => vscode.postMessage({ type: 'architecture', architectureId: event.target.value }));
document.addEventListener('click', event => {
	const target = event.target.closest('[data-action]');
	if (!target) return;
	vscode.postMessage({ type: target.dataset.action, revisionId: target.dataset.revision });
});
const filter = document.getElementById('filter');
if (filter) filter.addEventListener('input', () => {
	const query = filter.value.toLowerCase();
	for (const item of document.querySelectorAll('#history li')) item.hidden = query && !item.textContent.toLowerCase().includes(query);
});
</script></body></html>`;
}

export function activateHistoryExplorer(context: ExtensionContext, service: RevisionService, host: HistoryExplorerHost): { refresh(): void; refreshWorking(): void; architectureId(): string | undefined } {
	let view: WebviewView | undefined;
	let architectureId: string | undefined;
	let request = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Last page drawn, so a save or keystroke redraws the working status without a service call. */
	let lastPage: ExplorerPage | undefined;
	let lastRef: { workspaceId: string; architectureId: string } | undefined;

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

	async function render(): Promise<void> {
		if (!view || !view.visible) {
			return;
		}
		const token = ++request;
		const project = host.project();
		architectureId = current();
		const architectures = (project?.architectures ?? []).map(item => ({ architectureId: item.architectureId, name: item.displayName, open: item.architectureId === host.openArchitectureId() }));
		let page: ExplorerPage = { architectures, now: Date.now(), ...(architectureId ? { architectureId } : {}) };
		if (!project || !architectureId) {
			page = { ...page, error: l10n.t('Open a CloudForge project to see its architecture history.') };
		} else {
			const result = await service.history({ workspaceId: project.workspaceId, architectureId }, 200);
			const ref = { workspaceId: project.workspaceId, architectureId };
			page = result.ok
				? { ...page, history: result.value, working: summarizeWorkingState(host.workingState(ref), result.value.pendingChanges), ...(host.selectedRevisionId() ? { selectedRevisionId: host.selectedRevisionId() } : {}) }
				: { ...page, error: result.message };
			lastRef = ref;
		}
		if (!view || token !== request) {
			return;
		}
		lastPage = page;
		view.webview.html = buildExplorerHtml(page, randomBytes(16).toString('base64'), view.webview.cspSource);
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
		view.webview.html = buildExplorerHtml(lastPage, randomBytes(16).toString('base64'), view.webview.cspSource);
	}

	const provider: WebviewViewProvider = {
		resolveWebviewView(webviewView) {
			view = webviewView;
			webviewView.webview.options = { enableScripts: true, localResourceRoots: [Uri.joinPath(context.extensionUri, 'resources')] };
			webviewView.webview.onDidReceiveMessage(async (message: { type?: unknown; architectureId?: unknown; revisionId?: unknown }) => {
				const target = current();
				const revisionId = typeof message.revisionId === 'string' && /^[0-9a-f]{32}$/.test(message.revisionId) ? message.revisionId : undefined;
				switch (message.type) {
					case 'architecture':
						if (typeof message.architectureId === 'string' && host.project()?.architectures.some(item => item.architectureId === message.architectureId)) {
							architectureId = message.architectureId;
							await host.openGraph(architectureId);
							void render();
						}
						return;
					case 'reveal':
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
