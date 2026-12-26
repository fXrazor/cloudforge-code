/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The two kinds of tab for documents: a page (an editor of the Markdown file itself, so saving, undo, history and
// Git work as for any file) and the project's documents together: board, table, timeline, calendar, to-dos and graph.

import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { commands, EventEmitter, l10n, Uri, ViewColumn, window, workspace, type CustomTextEditorProvider, type Disposable, type Event, type ExtensionContext, type TextDocument, type Webview, type WebviewPanel } from 'vscode';
import { answerPage } from '../aiStudio/pageAnswer.ts';
import { autoSave, today, writeText, type DocumentActions, type PagePlace } from './documentActions.ts';
import { architecturesOf, architectureState, type ArchitectureNames, type CanvasNote } from './canvasPages.ts';
import { graphSettings, type GraphKind } from './graphSettings.ts';
import { headingIndex } from './pageAround.ts';
import { slimPage, type PageSummary } from './pageLibrary.ts';
import { folderOf, nameOf, pageBody, pageFileName, propertyOf, readProperties, relativePath, withBody, withProperty, withStatus } from './pageModel.ts';
import { fromPage, MAX_BODY, MAX_PEEK, pictureKind, pageLook, type FromPage, type LibraryViewId, type OpenPage, type PaneId, type ResourceRef, type ToPage } from './pageProtocol.ts';
import { typeOf } from './pageTypes.ts';
import { valueText } from './pageViews.ts';

export interface DocumentsHost {
	/** The resources of the open architecture, which pages can link to. */ resources(): readonly ResourceRef[]; readonly onDidChangeResources: (listener: () => void) => Disposable;
	/** The architectures of the project, which pages can belong to. */ architectures(): ArchitectureNames; readonly onDidChangeArchitectures: (listener: () => void) => Disposable;
	/** What is written on the canvases without being a file. */ notes(): readonly CanvasNote[]; readonly onDidChangeNotes: (listener: () => void) => Disposable;
	/** The project page that a card or a resource of the open canvas shows. */ pageOn(ref: string): string | undefined;
	/** Opens the canvas a note is on and shows it there, or makes a project page of it. */ showNote(note: Pick<CanvasNote, 'architecture' | 'ref'>, keep: boolean): Promise<boolean>;
	/** Opens an architecture by its name. */ openArchitecture(name: string): Promise<boolean>;
	/** Selects a resource on the canvas. */ reveal(address: string): Promise<boolean>; projectName(): string | undefined;
}

const GRAPH_KEY = 'cloudforge.documents.graph.'; const LOOK_KEY = 'cloudforge.documents.look';
export type DocumentsPage = 'page' | 'library' | 'graph';
export function buildDocumentsHtml(params: { nonce: string; cspSource: string; baseUri: string; scriptUri: string; styleUri: string; view: DocumentsPage; title: string }): string {
	const csp = [`default-src 'none'`, `base-uri ${params.cspSource}`, `img-src ${params.cspSource} data:`, `font-src ${params.cspSource} data:`, `style-src ${params.cspSource} 'unsafe-inline'`, `script-src ${params.cspSource} 'nonce-${params.nonce}'`].join('; ');
	const base = params.baseUri.endsWith('/') ? params.baseUri : params.baseUri + '/'; const title = params.title.replace(/[&<>"]/g, sign => `&#${sign.charCodeAt(0)};`);
	return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><base href="${base}">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title><link rel="stylesheet" href="${params.styleUri}"></head>
<body><div id="root" data-view="${params.view}"></div><script type="module" nonce="${params.nonce}" src="${params.scriptUri}"></script></body></html>`;
}

export class DocumentTabs implements CustomTextEditorProvider {
	private readonly root: Uri; private library: { panel: WebviewPanel; post(message: ToPage): void } | undefined; private readonly pages = new Map<WebviewPanel, { uri: Uri; ready: boolean; post(message: ToPage): void }>(); private wanted: { view: LibraryViewId; pageType?: string } | undefined;
	/** What a page has to do once it is there, by the address of its file. */ private readonly waiting = new Map<string, ToPage>(); private shown: readonly PaneId[] = [];
	private readonly paneWanted = new EventEmitter<PaneId>(); readonly onDidWantPane = this.paneWanted.event; private readonly read = new EventEmitter<{ readonly path: string; readonly heading: number }>(); /** Another heading came to the top of a page. */ readonly onDidRead = this.read.event;
	private readonly graphChanged = new EventEmitter<{ readonly kind: GraphKind; readonly from: Webview }>(); readonly onDidChangeGraph = this.graphChanged.event;
	constructor(private readonly context: ExtensionContext, private readonly actions: DocumentActions, private readonly host: DocumentsHost) { this.root = Uri.joinPath(context.extensionUri, 'media', 'studio'); actions.goTo = (uri, place) => this.goTo(uri, place); context.subscriptions.push(this.paneWanted, this.read, this.graphChanged); }
	private get index() { return this.actions.index; }

	/** The settings of a graph, kept with the project. */
	graphMessage(kind: GraphKind): ToPage { return { type: 'graph', kind, settings: graphSettings(this.context.workspaceState.get(GRAPH_KEY + kind), kind) }; }
	/** How pages are shown. It is the same in every project. */
	private lookMessage(): ToPage { return { type: 'look', look: pageLook(this.context.globalState.get(LOOK_KEY)) }; }
	/** Tells every page which panes can be seen, for the buttons above it. */
	showPanes(shown: readonly PaneId[]): void { this.shown = shown; for (const page of this.pages.values()) { page.post({ type: 'panes', shown }); } }

	/** Gives a page something to do. A tab that is still opening does it once its page is there. */
	private tell(uri: Uri, message: ToPage): void {
		const open = [...this.pages].filter(([, page]) => page.uri.toString() === uri.toString()); const [, page] = open.find(([panel]) => panel.active) ?? open.find(([panel]) => panel.visible) ?? open[0] ?? []; if (page?.ready) { page.post(message); } else { this.waiting.set(uri.toString(), message); }
	}
	private goTo(uri: Uri, place: PagePlace): void {
		if ('text' in place) { this.tell(uri, { type: 'do', action: 'line', ...place }); return; } const path = this.index.pathOf(uri); const headings = path === undefined ? [] : this.index.headings(path);
		const index = 'index' in place ? place.index : headingIndex(headings, place.heading); if (index >= 0) { this.tell(uri, { type: 'do', action: 'heading', index }); }
	}

	async prepare(webview: Webview, view: DocumentsPage, title: string): Promise<void> {
		webview.options = { enableScripts: true, localResourceRoots: [this.root, ...(workspace.workspaceFolders ?? []).map(folder => folder.uri)] }; const script = Uri.joinPath(this.root, 'documents.js'); const style = Uri.joinPath(this.root, 'documents.css');
		if (!await Promise.all([workspace.fs.stat(script), workspace.fs.stat(style)]).then(() => true, () => false)) { webview.html = `<p>${l10n.t('The documents page is not built in this checkout. Run node extensions/cloudforge/esbuild.webview.mts and reload the window.')}</p>`; return; }
		webview.html = buildDocumentsHtml({ nonce: randomBytes(16).toString('base64'), cspSource: webview.cspSource, baseUri: webview.asWebviewUri(this.root).toString(), scriptUri: webview.asWebviewUri(script).toString(), styleUri: webview.asWebviewUri(style).toString(), view, title });
	}
	private libraryMessage(part: (page: PageSummary) => PageSummary, root: string): ToPage { return { type: 'library', pages: this.index.pages.map(part), folder: this.index.folder, resources: this.host.resources(), root, project: this.host.projectName() ?? workspace.workspaceFolders?.[0]?.name ?? '', architectures: this.host.architectures() }; }

	/** Keeps a tab or a pane up to date while it can be seen, and at once when it comes back into view. */
	follow(panel: { readonly webview: Webview; readonly visible: boolean }, onDidShow: Event<unknown>, part: (page: PageSummary) => PageSummary, root: string, more: () => void): { post(message: ToPage): void; start(): void; parts: Disposable[] } {
		let ready = false; let behind = false; let sent = ''; const post = (message: ToPage) => { if (ready) { void panel.webview.postMessage(message); } };
		// Most changes are somebody typing, which leaves the list of pages as it was.
		const update = () => { if (!ready) { return; } if (!panel.visible) { behind = true; return; } behind = false; const library = this.libraryMessage(part, root); const next = JSON.stringify(library); if (next !== sent) { sent = next; post(library); } more(); };
		return { post, start: () => { ready = true; sent = ''; update(); }, parts: [this.index.onDidChange(update), this.host.onDidChangeResources(update), this.host.onDidChangeArchitectures(update), onDidShow(() => { if (behind) { update(); } })] };
	}

	/** What every tab and pane can ask for. */
	async common(message: FromPage, from: string, webview: Webview): Promise<void> {
		switch (message.type) {
			case 'open': if (message.path !== undefined) { await this.actions.open(message.path, { beside: message.beside, ...(message.heading ? { place: { heading: message.heading } } : {}) }); } else if (message.name) { await this.actions.openName(message.name, from, message.beside, message.heading); } return;
			case 'peek': { const text = this.index.text(message.path); if (text !== undefined) { const reply: ToPage = { type: 'peek', path: message.path, body: pageBody(text).slice(0, MAX_PEEK) }; void webview.postMessage(reply); } return; }
			case 'file': await this.actions.openFile(message.link, from); return;
			case 'resource': await this.reveal(message.address, from); return;
			case 'create': if (message.quiet && message.title) { await this.actions.create(typeOf(message.pageType), message.title, message.properties); } else { await this.actions.createAndOpen(message.pageType, message.title, message.properties); } return;
			case 'search': this.actions.search(message.query); return;
			case 'continue': await this.actions.continueNote(message.path ?? from); return;
			case 'keep': await this.actions.keepNote(message.path ?? from); return;
			case 'tick': await this.actions.tick(message.path, message.line, message.text, message.done); return;
			case 'property': if (message.path !== undefined && this.index.page(message.path)) { await this.actions.property(message.path, message.key, message.value); } return;
			case 'download': await this.saveFile(message.name, message.html); return;
			case 'graph': await this.context.workspaceState.update(GRAPH_KEY + message.kind, message.settings); this.graphChanged.fire({ kind: message.kind, from: webview }); return;
		}
	}
	/** What a resource is called on the canvas. */ labelOf(address: string): string | undefined { return this.host.resources().find(item => item.address === address)?.label; }
	async reveal(address: string, from = ''): Promise<void> {
		// The same address can be in several architectures. A page says which one it means.
		const page = this.index.page(from); const names = this.host.architectures(); const own = page ? architecturesOf(page) : []; const states = own.map(name => architectureState(name, names)); const other = states.includes('open') ? undefined : own[states.indexOf('here')];
		if (!other && await this.host.reveal(address)) { return; }
		if (other) { const open = l10n.t('Open {0}', other); if (await window.showInformationMessage(l10n.t('This page is about {0}, which is not open.', other), open) === open && await this.host.openArchitecture(other) && !await this.host.reveal(address)) { void window.showInformationMessage(l10n.t('{0} is not in {1} any more.', address, other)); } return; }
		void window.showInformationMessage(states.includes('deleted') ? l10n.t('{0} was in {1}, which was deleted. The page stays in the project.', address, own[states.indexOf('deleted')]) : l10n.t('{0} is not in the architecture that is open.', address));
	}
	private async saveFile(name: string, html: string): Promise<void> {
		const target = await window.showSaveDialog({ title: l10n.t('Save encrypted file'), saveLabel: l10n.t('Save'), defaultUri: Uri.file(join(homedir(), 'Documents', pageFileName(name.replace(/\.html$/, '')) + '.html')), filters: { [l10n.t('Encrypted document')]: ['html'] } }); if (!target) { return; }
		try { await workspace.fs.writeFile(target, new TextEncoder().encode(html)); const show = l10n.t('Show in folder'); if (await window.showInformationMessage(l10n.t('Saved. Send the password separately from the file.'), show) === show) { await commands.executeCommand('revealFileInOS', target); } }
		catch { void window.showErrorMessage(l10n.t('CloudForge could not save the file there.')); }
	}

	async showLibrary(view?: LibraryViewId, pageType?: string): Promise<void> {
		this.wanted = view && { view, ...(pageType ? { pageType } : {}) };
		if (this.library) { this.library.panel.reveal(); if (this.wanted) { this.library.post({ type: 'show', ...this.wanted }); } return; }
		const panel = window.createWebviewPanel('cloudforge.documentLibrary', l10n.t('Project documents'), ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true }); panel.iconPath = Uri.joinPath(this.context.extensionUri, 'resources', 'documents', 'documents-mark-purple.svg');
		const tab = this.follow(panel, panel.onDidChangeViewState, page => page, '', () => undefined); this.library = { panel, post: tab.post }; await this.prepare(panel.webview, 'library', l10n.t('Project documents'));
		tab.parts.push(panel.webview.onDidReceiveMessage((raw: unknown) => { const message = fromPage(raw); if (message?.type === 'ready') { void this.index.ready.then(() => { tab.start(); tab.post(this.graphMessage('all')); if (this.wanted) { tab.post({ type: 'show', ...this.wanted }); } }); } else if (message) { void this.common(message, '', panel.webview); } }));
		panel.onDidDispose(() => { this.library = undefined; for (const part of tab.parts) { part.dispose(); } });
	}

	/** Opens the dialog that makes an encrypted file of a page. */
	async send(path: string): Promise<void> { const uri = this.index.uriOf(path); if (!uri) { return; } await this.actions.open(path); this.tell(uri, { type: 'do', action: 'send' }); }

	async resolveCustomTextEditor(document: TextDocument, panel: WebviewPanel): Promise<void> {
		const path = this.index.pathOf(document.uri) ?? nameOf(document.uri.path) + '.md'; let rev = 1; let body = pageBody(document.getText()); let own = 0; let timer: ReturnType<typeof setTimeout> | undefined; let work: Promise<unknown> = Promise.resolve();
		const readOnly = workspace.fs.isWritableFileSystem(document.uri.scheme) === false;
		const page = (): OpenPage => { const text = document.getText(); const known = this.index.page(path); const properties = readProperties(text); const title = propertyOf({ properties }, 'title'); const type = propertyOf({ properties }, 'type');
			return { rev, path, title: typeof title === 'string' && title.trim() ? title.trim() : nameOf(path), type: typeof type === 'string' && type.trim() ? type.trim().toLowerCase() : known?.type ?? '', body: body.length > MAX_BODY ? body.slice(0, MAX_BODY) : body, properties, created: known?.created ?? 0, updated: known?.updated ?? 0, readOnly: readOnly || body.length > MAX_BODY }; };
		const tab = this.follow(panel, panel.onDidChangeViewState, slimPage, panel.webview.asWebviewUri(Uri.joinPath(document.uri, '..')).toString().replace(/\/?$/, '/'), () => tab.post({ type: 'page', page: page() })); const open = { uri: document.uri, ready: false, post: tab.post }; this.pages.set(panel, open);
		const saveSoon = () => { clearTimeout(timer); if (autoSave() && !document.isUntitled) { timer = setTimeout(() => { void document.save(); }, 900); } };
		// One change at a time, in the order they were made.
		const change = (next: (text: string) => string) => { work = work.then(async () => { own++; try { const text = next(document.getText()); body = pageBody(text); if (!await writeText(document, text)) { throw new Error('refused'); } saveSoon(); } catch { body = pageBody(document.getText()); rev++; tab.post({ type: 'page', page: page() }); void window.showErrorMessage(l10n.t('CloudForge could not change {0}.', nameOf(path))); } finally { own--; } }); return work; };
		tab.parts.push(workspace.onDidChangeTextDocument(event => { if (event.document !== document || !event.contentChanges.length) { return; } if (!own) { const now = pageBody(document.getText()); if (now !== body) { body = now; rev++; } } tab.post({ type: 'page', page: page() }); }));
		tab.parts.push(panel.webview.onDidReceiveMessage((raw: unknown) => {
			const message = fromPage(raw); if (!message) { return; }
			switch (message.type) {
				case 'ready': void this.index.ready.then(() => { tab.start(); open.ready = true; tab.post({ type: 'panes', shown: this.shown }); tab.post(this.lookMessage()); const key = document.uri.toString(); const next = this.waiting.get(key); if (next && this.waiting.delete(key)) { tab.post(next); } }); return;
				case 'look': void this.context.globalState.update(LOOK_KEY, message.look); for (const [other, { post }] of this.pages) { if (other !== panel) { post({ type: 'look', look: message.look }); } } return;
				case 'move': void work.then(() => this.actions.move(path)); return;
				// What was typed last goes into the file first.
				case 'continue': case 'keep': void work.then(() => this.common(message, path, panel.webview)); return;
				case 'pane': this.paneWanted.fire(message.pane); return;
				case 'at': this.read.fire({ path, heading: message.heading }); return;
				// An edit made on a page that has changed since would undo that change, so the tab shows the page again.
				case 'edit': if (readOnly) { return; } if (message.rev !== rev) { tab.post({ type: 'page', page: page() }); return; } void change(text => withBody(text, message.body)); return;
				case 'property': if (message.path !== undefined && message.path !== path) { break; } if (!readOnly) { void change(text => message.key.toLowerCase() === 'status' ? withStatus(text, valueText(message.value), today()) : withProperty(text, message.key, message.value === '' ? undefined : message.value)); } return;
				case 'save': void work.then(() => { clearTimeout(timer); return document.save(); }); return;
				case 'text': void work.then(() => commands.executeCommand('vscode.openWith', document.uri, 'default', { viewColumn: panel.viewColumn, preview: false })); return;
				case 'pageAsk': void work.then(() => answerPage(message.ask, path)).then(answer => tab.post({ type: 'pageAnswer', answer })); return;
				case 'pageStop': void commands.executeCommand('cloudforge.aiStudio.stopPage', message.id); return;
				case 'chat': void work.then(() => this.actions.chat(path, page().title, message.text, message.task)); return;
				case 'ask': { const page = this.actions.index.pathOf(document.uri); if (page) { void this.actions.ask(page); } return; }
				case 'reveal': void commands.executeCommand('revealInExplorer', document.uri); return;
				case 'rename': void work.then(async () => { const known = this.index.page(path); if (known) { if (await this.actions.rename({ ...known, title: page().title }, message.title) === undefined) { tab.post({ type: 'page', page: page() }); } } else { await change(text => withProperty(text, 'title', message.title.trim())); } }); return;
				case 'split': void work.then(() => this.actions.split(path, message.pageType, message.title, message.body)).then(made => tab.post({ type: 'split', id: message.id, ...(made ? { path: made } : {}) }), () => tab.post({ type: 'split', id: message.id })); return;
				case 'picture': void this.keepPicture(path, message.name, message.data).then(link => tab.post({ type: 'picture', id: message.id, ...(link ? { link } : {}) })); return;
			}
			void this.common(message, path, panel.webview);
		}));
		panel.onDidDispose(() => { this.pages.delete(panel); clearTimeout(timer); if (document.isDirty && autoSave() && timer) { void document.save(); } for (const part of tab.parts) { part.dispose(); } });
		await this.prepare(panel.webview, 'page', nameOf(path));
	}

	/** Saves a pasted picture in `docs/assets` and gives back the link to it, seen from the page. */
	private async keepPicture(path: string, name: string, data: string): Promise<string | undefined> {
		const bytes = Buffer.from(data, 'base64'); const kind = pictureKind(bytes); if (!kind) { void window.showWarningMessage(l10n.t('Only PNG, JPEG, GIF and WebP pictures can be added to a page.')); return undefined; }
		const base = pageFileName(/^image\.\w+$/i.test(name) || !name ? nameOf(path) : name.replace(/\.\w+$/, '')).replace(/\s+/g, '-').toLowerCase(); const folder = this.index.folder + '/assets';
		try { for (let count = 1; count < 1000; count++) { const to = `${folder}/${base}${count > 1 ? '-' + count : ''}.${kind}`; const uri = this.index.uriOf(to); if (!uri) { return undefined; } if (await workspace.fs.stat(uri).then(() => true, () => false)) { continue; } await workspace.fs.writeFile(uri, bytes); return relativePath(folderOf(path), to); } }
		catch { void window.showErrorMessage(l10n.t('CloudForge could not save the picture in {0}.', folder)); } return undefined;
	}
}
