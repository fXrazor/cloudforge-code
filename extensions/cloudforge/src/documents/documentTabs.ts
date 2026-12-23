/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The two kinds of tab for documents: a page (an editor of the Markdown file itself, so saving, undo, history and
// Git work as for any file) and the project's documents together: board, table, timeline, calendar, to-dos and graph.

import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { commands, l10n, Uri, ViewColumn, window, workspace, type CustomTextEditorProvider, type Disposable, type ExtensionContext, type TextDocument, type Webview, type WebviewPanel } from 'vscode';
import { autoSave, today, writeText, type DocumentActions } from './documentActions.ts';
import { slimPage } from './pageLibrary.ts';
import { folderOf, nameOf, pageBody, pageFileName, propertyOf, readProperties, relativePath, withBody, withProperty, withStatus } from './pageModel.ts';
import { fromPage, MAX_BODY, pictureKind, type FromPage, type LibraryViewId, type OpenPage, type ResourceRef, type ToPage } from './pageProtocol.ts';
import { typeOf } from './pageTypes.ts';
import { valueText } from './pageViews.ts';

export interface DocumentsHost {
	/** The resources of the open architecture, which pages can link to. */ resources(): readonly ResourceRef[]; readonly onDidChangeResources: (listener: () => void) => Disposable;
	/** Selects a resource on the canvas. */ reveal(address: string): Promise<boolean>; projectName(): string | undefined;
}

export function buildDocumentsHtml(params: { nonce: string; cspSource: string; baseUri: string; scriptUri: string; styleUri: string; view: 'page' | 'library'; title: string }): string {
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
	private readonly root: Uri; private library: { panel: WebviewPanel; post(message: ToPage): void } | undefined; private readonly pages = new Map<WebviewPanel, { uri: Uri; post(message: ToPage): void }>(); private wanted: { view: LibraryViewId; pageType?: string } | undefined; private sending = '';
	constructor(private readonly context: ExtensionContext, private readonly actions: DocumentActions, private readonly host: DocumentsHost) { this.root = Uri.joinPath(context.extensionUri, 'media', 'studio'); }
	private get index() { return this.actions.index; }

	private async prepare(webview: Webview, view: 'page' | 'library', title: string): Promise<void> {
		webview.options = { enableScripts: true, localResourceRoots: [this.root, ...(workspace.workspaceFolders ?? []).map(folder => folder.uri)] }; const script = Uri.joinPath(this.root, 'documents.js'); const style = Uri.joinPath(this.root, 'documents.css');
		if (!await Promise.all([workspace.fs.stat(script), workspace.fs.stat(style)]).then(() => true, () => false)) { webview.html = `<p>${l10n.t('The documents page is not built in this checkout. Run node extensions/cloudforge/esbuild.webview.mts and reload the window.')}</p>`; return; }
		webview.html = buildDocumentsHtml({ nonce: randomBytes(16).toString('base64'), cspSource: webview.cspSource, baseUri: webview.asWebviewUri(this.root).toString(), scriptUri: webview.asWebviewUri(script).toString(), styleUri: webview.asWebviewUri(style).toString(), view, title });
	}
	private libraryMessage(slim: boolean, root: string): ToPage { return { type: 'library', pages: slim ? this.index.pages.map(slimPage) : this.index.pages, folder: this.index.folder, resources: this.host.resources(), root, project: this.host.projectName() ?? workspace.workspaceFolders?.[0]?.name ?? '' }; }

	/** Keeps a tab up to date while it can be seen, and at once when it comes back into view. */
	private follow(panel: WebviewPanel, slim: boolean, root: string, more: () => void): { post(message: ToPage): void; start(): void; parts: Disposable[] } {
		let ready = false; let behind = false; const post = (message: ToPage) => { if (ready) { void panel.webview.postMessage(message); } };
		const update = () => { if (!ready) { return; } if (!panel.visible) { behind = true; return; } behind = false; post(this.libraryMessage(slim, root)); more(); };
		return { post, start: () => { ready = true; update(); }, parts: [this.index.onDidChange(update), this.host.onDidChangeResources(update), panel.onDidChangeViewState(() => { if (behind) { update(); } })] };
	}

	/** What both kinds of tab can ask for. */
	private async common(message: FromPage, from: string): Promise<void> {
		switch (message.type) {
			case 'open': if (message.path !== undefined) { await this.actions.open(message.path, { beside: message.beside }); } else if (message.name) { await this.actions.openName(message.name, from, message.beside); } return;
			case 'file': await this.actions.openFile(message.link, from); return;
			case 'resource': if (!await this.host.reveal(message.address)) { void window.showInformationMessage(l10n.t('{0} is not in the architecture that is open.', message.address)); } return;
			case 'create': if (message.quiet && message.title) { await this.actions.create(typeOf(message.pageType), message.title, message.properties); } else { await this.actions.createAndOpen(message.pageType, message.title, message.properties); } return;
			case 'tick': await this.actions.tick(message.path, message.line, message.text, message.done); return;
			case 'property': if (message.path !== undefined && this.index.page(message.path)) { await this.actions.property(message.path, message.key, message.value); } return;
			case 'download': await this.saveFile(message.name, message.html); return;
		}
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
		const tab = this.follow(panel, false, '', () => undefined); this.library = { panel, post: tab.post }; await this.prepare(panel.webview, 'library', l10n.t('Project documents'));
		tab.parts.push(panel.webview.onDidReceiveMessage((raw: unknown) => { const message = fromPage(raw); if (message?.type === 'ready') { void this.index.ready.then(() => { tab.start(); if (this.wanted) { tab.post({ type: 'show', ...this.wanted }); } }); } else if (message) { void this.common(message, ''); } }));
		panel.onDidDispose(() => { this.library = undefined; for (const part of tab.parts) { part.dispose(); } });
	}

	/** Opens the dialog that makes an encrypted file of a page. */
	async send(path: string): Promise<void> { const uri = this.index.uriOf(path); if (!uri) { return; } this.sending = uri.toString(); await this.actions.open(path); const open = [...this.pages.values()].find(page => page.uri.toString() === this.sending); if (open) { this.sending = ''; open.post({ type: 'do', action: 'send' }); } }

	async resolveCustomTextEditor(document: TextDocument, panel: WebviewPanel): Promise<void> {
		const path = this.index.pathOf(document.uri) ?? nameOf(document.uri.path) + '.md'; let rev = 1; let body = pageBody(document.getText()); let own = 0; let timer: ReturnType<typeof setTimeout> | undefined; let work: Promise<unknown> = Promise.resolve();
		const readOnly = workspace.fs.isWritableFileSystem(document.uri.scheme) === false;
		const page = (): OpenPage => { const text = document.getText(); const known = this.index.page(path); const properties = readProperties(text); const title = propertyOf({ properties }, 'title'); const type = propertyOf({ properties }, 'type');
			return { rev, path, title: typeof title === 'string' && title.trim() ? title.trim() : nameOf(path), type: typeof type === 'string' && type.trim() ? type.trim().toLowerCase() : known?.type ?? '', body: body.length > MAX_BODY ? body.slice(0, MAX_BODY) : body, properties, created: known?.created ?? 0, updated: known?.updated ?? 0, mentions: known ? this.index.mentions(known) : [], readOnly: readOnly || body.length > MAX_BODY }; };
		const tab = this.follow(panel, true, panel.webview.asWebviewUri(Uri.joinPath(document.uri, '..')).toString().replace(/\/?$/, '/'), () => tab.post({ type: 'page', page: page() })); this.pages.set(panel, { uri: document.uri, post: tab.post });
		const saveSoon = () => { clearTimeout(timer); if (autoSave() && !document.isUntitled) { timer = setTimeout(() => { void document.save(); }, 900); } };
		// One change at a time, in the order they were made.
		const change = (next: (text: string) => string) => { work = work.then(async () => { own++; try { const text = next(document.getText()); body = pageBody(text); if (!await writeText(document, text)) { throw new Error('refused'); } saveSoon(); } catch { body = pageBody(document.getText()); rev++; tab.post({ type: 'page', page: page() }); void window.showErrorMessage(l10n.t('CloudForge could not change {0}.', nameOf(path))); } finally { own--; } }); return work; };
		tab.parts.push(workspace.onDidChangeTextDocument(event => { if (event.document !== document || !event.contentChanges.length) { return; } if (!own) { const now = pageBody(document.getText()); if (now !== body) { body = now; rev++; } } tab.post({ type: 'page', page: page() }); }));
		tab.parts.push(panel.webview.onDidReceiveMessage((raw: unknown) => {
			const message = fromPage(raw); if (!message) { return; }
			switch (message.type) {
				case 'ready': void this.index.ready.then(() => { tab.start(); if (this.sending === document.uri.toString()) { this.sending = ''; tab.post({ type: 'do', action: 'send' }); } }); return;
				// An edit made on a page that has changed since would undo that change, so the tab shows the page again.
				case 'edit': if (readOnly) { return; } if (message.rev !== rev) { tab.post({ type: 'page', page: page() }); return; } void change(text => withBody(text, message.body)); return;
				case 'property': if (message.path !== undefined && message.path !== path) { break; } if (!readOnly) { void change(text => message.key.toLowerCase() === 'status' ? withStatus(text, valueText(message.value), today()) : withProperty(text, message.key, message.value === '' ? undefined : message.value)); } return;
				case 'save': void work.then(() => { clearTimeout(timer); return document.save(); }); return;
				case 'text': void work.then(() => commands.executeCommand('vscode.openWith', document.uri, 'default', { viewColumn: panel.viewColumn, preview: false })); return;
				case 'ask': { const page = this.actions.index.pathOf(document.uri); if (page) { void this.actions.ask(page); } return; }
				case 'reveal': void commands.executeCommand('revealInExplorer', document.uri); return;
				case 'rename': void work.then(async () => { const known = this.index.page(path); if (known) { if (await this.actions.rename({ ...known, title: page().title }, message.title) === undefined) { tab.post({ type: 'page', page: page() }); } } else { await change(text => withProperty(text, 'title', message.title.trim())); } }); return;
				case 'picture': void this.keepPicture(path, message.name, message.data).then(link => tab.post({ type: 'picture', id: message.id, ...(link ? { link } : {}) })); return;
			}
			void this.common(message, path);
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
