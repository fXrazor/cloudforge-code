/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The project graph in the activity bar, and the same graph in a tab of its own. It is read from the service each time
// something in the project changes, and only while somebody looks at it.

import { randomBytes } from 'node:crypto';
import { commands, DiagnosticSeverity, l10n, languages, Range, TextEditorRevealType, ThemeColor, Uri, ViewColumn, window, workspace, type Disposable, type ExtensionContext, type Webview, type WebviewPanel } from 'vscode';
import { SHOW_ISSUE_COMMAND } from '../canvas/issueLinks.ts';
import { fixTask, pathInside, placeChecks, rowSubject, type Check } from './checks.ts';
import { blockLines, fromGraphView, graphChoice, readProjectGraph, taskFor, type FromGraphView, type GraphItem, type ProjectGraph, type ToGraphView } from './projectGraphModel.ts';

export interface ProjectGraphHost {
	/** The project that is open, by the id the service gave it. */ workspaceId(): string | undefined;
	/** The architecture on the canvas. */ openArchitectureId(): string | undefined;
	readonly onDidChange: (listener: () => void) => Disposable;
	callService(method: string, params: Record<string, unknown>): Promise<{ readonly ok: boolean; readonly value?: unknown }>;
	openArchitecture(architectureId: string): Promise<boolean>;
	/** Selects a block of the open architecture on the canvas. */ reveal(address: string): Promise<boolean>;
	architectureFolder(architectureId: string): Uri | undefined;
}

const VIEW = 'cloudforge.projectGraph'; const CHOICE_KEY = 'cloudforge.projectGraph.choice';
const WAIT_MS = 1_000; /** Each check of a design publishes its rows by itself. */ const CHECKS_MS = 250; const MAX_CHECKS = 2_000; /** How long a block stays marked in the code. */ const MARKED_MS = 2_500;
const FILES = ['**/*.{tf,tf.json,tfvars,md}', '**/.cloudforge/{canvas.json,work.jsonl}'];

/** One place where the graph is shown. */
interface Shown { readonly webview: Webview; isVisible(): boolean; /** The column of the tab it is in. */ column?(): ViewColumn | undefined; ready: boolean }

class ProjectGraphView {
	private readonly shown = new Set<Shown>(); private graph: ProjectGraph | undefined; private of: string | undefined; private last: ToGraphView = { type: 'reading' };
	/** The errors and warnings of the Problems view, and when to look again. */ private checks: readonly Check[] = []; private recheck: ReturnType<typeof setTimeout> | undefined;
	/** Something changed since the graph was read. */ private behind = true; private reading = false; private timer: ReturnType<typeof setTimeout> | undefined; private panel: WebviewPanel | undefined;
	private readonly mark = window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new ThemeColor('editor.rangeHighlightBackground') }); private unmark: ReturnType<typeof setTimeout> | undefined; /** The last block that was asked for. */ private asked = 0;

	constructor(private readonly context: ExtensionContext, private readonly host: ProjectGraphHost) {
		const changed = () => this.changed();
		context.subscriptions.push(host.onDidChange(changed), languages.onDidChangeDiagnostics(() => { clearTimeout(this.recheck); this.recheck = setTimeout(() => this.lookAtChecks(), CHECKS_MS); }), { dispose: () => { clearTimeout(this.timer); clearTimeout(this.recheck); clearTimeout(this.unmark); } }, this.mark, ...FILES.flatMap(pattern => { const watcher = workspace.createFileSystemWatcher(pattern); return [watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed)]; }),
			window.registerWebviewViewProvider(VIEW, { resolveWebviewView: view => { const shown = this.add(view.webview, () => view.visible); view.onDidChangeVisibility(() => { if (view.visible) { void this.read(); } }); view.onDidDispose(() => this.shown.delete(shown)); return this.prepare(view.webview); } }, { webviewOptions: { retainContextWhenHidden: true } }),
			commands.registerCommand('cloudforge.projectGraph.wide', () => this.openWide()), commands.registerCommand('cloudforge.projectGraph.refresh', () => { this.behind = true; return this.read(); }));
	}

	private changed(): void {
		this.behind = true;
		// An agent that builds writes several files after each other.
		clearTimeout(this.timer); this.timer = setTimeout(() => { void this.read(); }, WAIT_MS);
	}

	private send(message: ToGraphView): void { for (const { webview, ready } of this.shown) { if (ready) { void webview.postMessage(message); } } }
	private tell(message: ToGraphView): void { this.last = message; this.send(message); }

	/** Reads the graph when something changed and somebody can see it. */
	private async read(): Promise<void> {
		if (!this.behind || this.reading || ![...this.shown].some(item => item.ready && item.isVisible())) { return; }
		const workspaceId = this.host.workspaceId(); this.behind = false;
		if (!workspaceId) { this.graph = undefined; this.tell({ type: 'none' }); return; }
		if (this.of !== workspaceId) { this.graph = undefined; this.of = workspaceId; this.tell({ type: 'reading' }); }
		this.reading = true;
		try {
			const result = await this.host.callService('readProjectGraph', { workspaceId, ...(this.graph ? { known: this.graph.stamp } : {}) });
			// Another project was opened in the meantime.
			if (this.host.workspaceId() !== workspaceId) { this.behind = true; return; }
			const same = result.ok && (result.value as { same?: unknown } | undefined)?.same === true; const graph = result.ok && !same ? readProjectGraph(result.value) : undefined;
			if (graph) { this.graph = graph; } else if (!same) { this.graph = undefined; this.tell({ type: 'failed' }); return; }
			const open = this.host.openArchitectureId(); if (this.graph) { this.tell({ type: 'graph', graph: this.graph, ...(open ? { open } : {}) }); this.lookAtChecks(); }
		} catch { this.graph = undefined; this.tell({ type: 'failed' }); } finally {
			this.reading = false;
			if (this.behind) { this.changed(); }
		}
	}

	/** Takes the errors and warnings of this project from the Problems view, and sends them when they changed. */
	private lookAtChecks(): void {
		if (!this.graph || !this.shown.size) { return; }
		const folders = this.graph.architectures.flatMap(({ architectureId }) => { const folder = this.host.architectureFolder(architectureId); return folder ? [{ architectureId, path: folder.path }] : []; }); const found: Check[] = [];
		for (const [uri, rows] of languages.getDiagnostics()) {
			const bad = rows.filter(row => row.severity === DiagnosticSeverity.Error || row.severity === DiagnosticSeverity.Warning); if (!bad.length || uri.scheme !== 'file') { continue; }
			const place = folders.flatMap(({ architectureId, path }) => { const inside = pathInside(path, uri.path); return inside ? [{ architectureId, path: inside }] : []; }).at(0); if (!place) { continue; }
			for (const { severity, message, range, code, source } of bad) {
				const link = typeof code === 'object' && code.target.scheme === 'command' && code.target.path === SHOW_ISSUE_COMMAND ? code : undefined; let resourceId: unknown; try { resourceId = link && JSON.parse(link.target.query)[1]; } catch { /* It still has its line. */ }
				found.push({ ...place, level: severity === DiagnosticSeverity.Error ? 'error' : 'warning', text: message, line: range.start.line + 1, ...(link ? rowSubject(String(link.value)) : {}), ...(typeof resourceId === 'string' ? { resourceId } : {}), ...(source && !/^CloudForge( canvas)?$/.test(source) ? { source } : {}) });
			}
		}
		found.splice(MAX_CHECKS); if (JSON.stringify(found) === JSON.stringify(this.checks)) { return; } this.checks = found; this.send({ type: 'checks', checks: found });
	}

	private add(webview: Webview, isVisible: () => boolean, column?: () => ViewColumn | undefined): Shown {
		const shown: Shown = { webview, isVisible, ...(column ? { column } : {}), ready: false }; this.shown.add(shown);
		webview.onDidReceiveMessage((raw: unknown) => {
			const message = fromGraphView(raw); if (!message) { return; }
			if (message.type === 'ready') { shown.ready = true; void webview.postMessage({ type: 'choice', choice: this.choice } satisfies ToGraphView); void webview.postMessage(this.last); void webview.postMessage({ type: 'checks', checks: this.checks } satisfies ToGraphView); void this.read(); return; }
			if (message.type === 'choice') { void this.context.workspaceState.update(CHOICE_KEY, message.choice); for (const other of this.shown) { if (other !== shown && other.ready) { void other.webview.postMessage(message satisfies ToGraphView); } } return; }
			void this.act(message, shown.column?.());
		}); return shown;
	}
	private get choice() { return graphChoice(this.context.workspaceState.get(CHOICE_KEY)); }

	private async act(message: Exclude<FromGraphView, { type: 'ready' | 'choice' }>, column?: ViewColumn): Promise<void> {
		switch (message.type) {
			case 'refresh': this.behind = true; await this.read(); return;
			case 'wide': await this.openWide(); return;
			case 'architecture': await this.open(message.architectureId); return;
			case 'check': {
				const check = this.graph && placeChecks(this.graph, this.checks).all.find(item => item.id === message.id); if (!check) { return; }
				if (message.form && check.resourceId) { await commands.executeCommand(SHOW_ISSUE_COMMAND, check.architectureId, check.resourceId, ...(check.field ? [check.field] : [])); return; }
				if (check.path) { await this.openLines(check.architectureId, check.path, () => [Math.max(0, (check.line ?? 1) - 1), Math.max(0, (check.line ?? 1) - 1)], false, column); } return;
			}
			case 'fix': {
				const checks = this.graph ? placeChecks(this.graph, this.checks).all.filter(item => item.architectureId === message.architectureId && (!message.level || item.level === message.level) && (!message.id || item.id === message.id)) : []; const task = fixTask(checks);
				// The chat works on the architecture that is open.
				if (task && await this.open(message.architectureId)) { await commands.executeCommand('cloudforge.aiStudio.open', task, true); } return;
			}
			case 'give': {
				const found = this.graph?.architectures.find(item => item.architectureId === message.architectureId); if (!found) { return; }
				const task = taskFor(found.points.filter(point => (!message.kind || point.kind === message.kind) && (message.text === undefined || point.text === message.text)));
				// The chat works on the architecture that is open.
				if (task && await this.open(message.architectureId)) { await commands.executeCommand('cloudforge.aiStudio.open', task, true); } return;
			}
		}
		const item = this.graph?.items.find(item => item.id === message.id); if (!item) { return; }
		if (message.type === 'file' || message.type === 'follow') { await this.openFile(item, message.type === 'follow', column); return; }
		const architecture = item.architecture === undefined ? undefined : this.graph?.architectures[item.architecture];
		if (message.type === 'ask') {
			if (architecture && !await this.open(architecture.architectureId)) { return; }
			await commands.executeCommand('cloudforge.aiStudio.open', item.address ? l10n.t('About {0}: ', item.address) : l10n.t('About the page "{0}" ({1}): ', item.title, item.path), true); return;
		}
		if (!architecture) { await commands.executeCommand('cloudforge.documents.goTo', item.path); return; }
		if (item.kind === 'note') { await this.open(architecture.architectureId); return; }
		// What is in a module, a variable or a page of the architecture is not on the canvas.
		if (item.kind !== 'block' || item.address?.includes('::') || !await this.open(architecture.architectureId) || !await this.host.reveal(item.address ?? '')) { await this.openFile(item, false, column); }
	}

	private async open(architectureId: string): Promise<boolean> { return this.host.openArchitectureId() === architectureId || await this.host.openArchitecture(architectureId); }

	/** Shows the block of an item in its file, or the page. A graph in a tab stays in view: the code comes beside it. */
	private async openFile(item: GraphItem, keepFocus = false, column?: ViewColumn): Promise<void> {
		const architecture = item.architecture === undefined ? undefined : this.graph?.architectures[item.architecture];
		if (!architecture) { await commands.executeCommand('cloudforge.documents.goTo', item.path); return; }
		await this.openLines(architecture.architectureId, item.path, code => blockLines(code, item.address, item.line), keepFocus, column);
	}

	/** Shows some lines of a file of an architecture and marks them for a moment. */
	private async openLines(architectureId: string, path: string, lines: (code: string) => readonly [number, number], keepFocus: boolean, column?: ViewColumn): Promise<void> {
		const folder = this.host.architectureFolder(architectureId); const parts = path.split('/'); if (parts.includes('..')) { return; }
		if (!folder) { void window.showInformationMessage(l10n.t('The folder of {0} cannot be opened now.', this.graph?.architectures.find(item => item.architectureId === architectureId)?.name ?? path)); return; }
		const uri = Uri.joinPath(folder, ...parts); const asked = ++this.asked;
		try {
			const document = await workspace.openTextDocument(uri); if (asked !== this.asked) { return; }
			const [first, last] = lines(document.getText()).map(line => Math.min(line, document.lineCount - 1)); const shown = window.visibleTextEditors.filter(editor => editor.viewColumn !== undefined && editor.viewColumn !== column); const beside = shown.find(editor => editor.document === document) ?? (column === undefined ? undefined : shown[0]);
			const editor = await window.showTextDocument(document, { selection: new Range(first, 0, first, 0), preserveFocus: keepFocus, preview: true, viewColumn: beside?.viewColumn ?? (column === undefined ? ViewColumn.Active : ViewColumn.Beside) });
			const block = new Range(first, 0, last, 0); editor.revealRange(block, TextEditorRevealType.InCenterIfOutsideViewport); editor.setDecorations(this.mark, [block]);
			clearTimeout(this.unmark); this.unmark = setTimeout(() => { for (const editor of window.visibleTextEditors) { editor.setDecorations(this.mark, []); } }, MARKED_MS);
		} catch { void window.showInformationMessage(l10n.t('{0} is not there any more.', path)); this.changed(); }
	}

	private async openWide(): Promise<void> {
		if (this.panel) { this.panel.reveal(); return; }
		const panel = window.createWebviewPanel(VIEW + '.wide', l10n.t('Project graph'), ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true }); this.panel = panel; panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'graph', 'graph-mark-purple.svg');
		const shown = this.add(panel.webview, () => panel.visible, () => panel.viewColumn); panel.onDidChangeViewState(() => { if (panel.visible) { void this.read(); } }); panel.onDidDispose(() => { this.panel = undefined; this.shown.delete(shown); }); await this.prepare(panel.webview);
	}

	private async prepare(webview: Webview): Promise<void> {
		const root = Uri.joinPath(this.context.extensionUri, 'media', 'studio'); webview.options = { enableScripts: true, localResourceRoots: [root] }; const script = Uri.joinPath(root, 'project-graph.js'); const style = Uri.joinPath(root, 'project-graph.css');
		if (!await Promise.all([workspace.fs.stat(script), workspace.fs.stat(style)]).then(() => true, () => false)) { webview.html = `<p>${l10n.t('The project graph is not built in this checkout. Run node extensions/cloudforge/esbuild.webview.mts and reload the window.')}</p>`; return; }
		const nonce = randomBytes(16).toString('base64'); const { cspSource } = webview;
		const csp = [`default-src 'none'`, `img-src ${cspSource} data:`, `font-src ${cspSource} data:`, `style-src ${cspSource} 'unsafe-inline'`, `script-src ${cspSource} 'nonce-${nonce}'`].join('; ');
		webview.html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Project graph</title><link rel="stylesheet" href="${webview.asWebviewUri(style).toString()}"></head>
<body><div id="root"></div><script type="module" nonce="${nonce}" src="${webview.asWebviewUri(script).toString()}"></script></body></html>`;
	}
}

export function activateProjectGraph(context: ExtensionContext, host: ProjectGraphHost): void { new ProjectGraphView(context, host); }
