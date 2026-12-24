/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Making, renaming, changing and removing the documents of a project. Every change goes through the editor of
// VS Code, so it can be undone there and shows in Git like any other edit.

import { commands, env, l10n, Range, ThemeIcon, Uri, ViewColumn, window, workspace, WorkspaceEdit, type TextDocument } from 'vscode';
import type { DocumentIndex } from './documentIndex.ts';
import { withMention, type PageLine } from './pageAround.ts';
import { folderOf, joinPath, nameOf, newPageText, pageBody, pageFileName, plainLine, propertyOf, readProperties, relinkPage, smallestChange, withBody, withHeading, withProperty, withStatus, withTask, type PropertyValue } from './pageModel.ts';
import type { PageSummary } from './pageLibrary.ts';
import type { KeptPage } from './pageProtocol.ts';
import { firstProperties, pageTypes, typeOf, type PageType } from './pageTypes.ts';
import { localDay, searchPages, sortPages, valueText } from './pageViews.ts';

export const PAGE_EDITOR = 'cloudforge.page';
export const autoSave = () => workspace.getConfiguration('cloudforge').get<boolean>('documents.autoSave', true);
export const today = () => localDay(new Date());

/** Where to go in a page: a heading by its place or as a link writes it, or a line by what it says. */
export type PagePlace = { readonly index: number } | { readonly heading: string } | { readonly text: string; readonly words: string };

/** Changes only the part of a file that differs. Resolves to whether the file now holds `next`. */
export async function writeText(document: TextDocument, next: string): Promise<boolean> {
	const change = smallestChange(document.getText(), next); if (!change) { return true; }
	const edit = new WorkspaceEdit(); edit.replace(document.uri, new Range(document.positionAt(change.from), document.positionAt(change.to)), change.text); return workspace.applyEdit(edit);
}

export class DocumentActions {
	/** Scrolls an open page to a place. The tabs take care of it. */ goTo: (uri: Uri, place: PagePlace) => void = () => undefined;
	constructor(readonly index: DocumentIndex) { }

	async open(path: string, options: { beside?: boolean; preview?: boolean; asText?: boolean; place?: PagePlace } = {}): Promise<void> {
		const uri = this.index.uriOf(path); if (!uri) { return; } const place = { viewColumn: options.beside ? ViewColumn.Beside : ViewColumn.Active, preview: options.preview ?? false };
		if (options.asText) { await window.showTextDocument(uri, place); } else { await commands.executeCommand('vscode.openWith', uri, PAGE_EDITOR, place); if (options.place) { this.goTo(uri, options.place); } }
	}

	/** Changes the text of a page wherever it is open. A page that had no unsaved changes is saved again. */
	async change(path: string, change: (text: string) => string): Promise<boolean> {
		const uri = this.index.uriOf(path); if (!uri) { return false; }
		try { const document = await workspace.openTextDocument(uri); const clean = !document.isDirty; const next = change(document.getText()); if (next === document.getText()) { return true; } const done = await writeText(document, next); if (done && (clean || autoSave())) { await document.save(); } return done; }
		catch { void window.showErrorMessage(l10n.t('CloudForge could not change {0}. Check that the file is there and that you may write to it.', nameOf(path))); return false; }
	}
	property(path: string, key: string, value: PropertyValue | undefined): Promise<boolean> { return this.change(path, text => key.toLowerCase() === 'status' ? withStatus(text, valueText(value), today()) : withProperty(text, key, value === '' ? undefined : value)); }
	async tick(path: string, line: number, words: string, done: boolean): Promise<void> {
		let found = true; await this.change(path, text => { const next = withTask(text, { line, text: words, done: !done }, done); found = next !== text; return next; }); if (!found) { void window.showInformationMessage(l10n.t('This to-do changed in the meantime. The list now shows the page as it is.')); }
	}

	/** Turns a name in a page into a link to the page it names. */
	async link(path: string, line: PageLine, to: string): Promise<void> {
		let done = false; const changed = await this.change(path, text => { const next = withMention(text, path, line, to, this.index.names); done = next !== text; return next; }); if (changed && !done) { void window.showInformationMessage(l10n.t('This page changed in the meantime. The list now shows it as it is.')); }
	}

	/** Makes a page and gives its path back. */
	async create(type: PageType, title: string, properties: Readonly<Record<string, PropertyValue>> = {}, body?: string): Promise<string | undefined> {
		const { home } = this.index; if (!home) { void window.showInformationMessage(l10n.t('Open or make a project first. Its documents are kept with it.')); return undefined; }
		const folder = [this.index.folder, type.folder].filter(Boolean).join('/'); const name = pageFileName(title);
		const own = this.index.template(type.label); const start = { ...Object.fromEntries(readProperties(own ?? '').flatMap(item => item.value === undefined ? [] : [[item.key, item.value]])), ...firstProperties(type, today()), ...properties };
		try {
			let path = ''; for (let count = 1; count < 1000; count++) { path = `${folder}/${name}${count > 1 ? ' ' + count : ''}.md`; const uri = this.index.uriOf(path); if (!uri) { return undefined; } if (!await workspace.fs.stat(uri).then(() => true, () => false)) { break; } }
			await workspace.fs.writeFile(this.index.uriOf(path)!, new TextEncoder().encode(newPageText(title, start, body ?? (own === undefined ? type.body : pageBody(own))))); return path;
		} catch { void window.showErrorMessage(l10n.t('CloudForge could not make the page in {0}. Check that you may write to that folder.', folder)); return undefined; }
	}
	/** Puts the page in front of the AI. The person reads the message and sends it. */
	async ask(path: string): Promise<void> {
		const page = this.index.page(path); if (!page) { return; } const name = `“${page.title}” (${path})`;
		const text = page.type === 'work' ? l10n.t('Do the work item {0}. Read the page first, and keep its status and steps true while you work.', name) : l10n.t('Read the page {0}. ', name);
		try { await commands.executeCommand('cloudforge.aiStudio.open', text, true); } catch { void window.showInformationMessage(l10n.t('AI Studio is not available in this window.')); }
	}
	/** Writes a page of the canvas as a file. A page of the same name is never overwritten without asking. */
	async keep({ pageType, title, body, about }: KeptPage): Promise<void> {
		await this.index.ready; const type = typeOf(pageType); const known = this.index.pages.find(page => page.type === type.id && page.title.toLowerCase() === title.toLowerCase()); let path: string | undefined;
		if (known) {
			const replace = l10n.t('Replace its text'); const both = l10n.t('Keep both'); const picked = await window.showInformationMessage(l10n.t('The project documents already have a page named “{0}”.', known.title), { modal: true, detail: l10n.t('Replacing keeps its properties and can be undone in its tab.') }, replace, both); if (!picked) { return; }
			if (picked === replace) { if (await this.change(known.path, text => withBody(text, body))) { path = known.path; } else { return; } }
		}
		path ??= await this.create(type, title, about ? { about } : {}, body); if (!path) { return; }
		const open = l10n.t('Open'); if (await window.showInformationMessage(l10n.t('Kept in {0}.', path), open) === open) { await this.open(path); }
	}
	private types(): PageType[] { const known = new Set(pageTypes.map(type => type.id)); return [...pageTypes, ...[...new Set(this.index.pages.map(page => page.type))].filter(id => id && !known.has(id)).sort().map(typeOf)]; }
	async pickType(title: string): Promise<PageType | undefined> { return (await window.showQuickPick(this.types().map(type => ({ label: type.label, iconPath: new ThemeIcon(type.icon), type })), { title, placeHolder: l10n.t('What kind of page?') }))?.type; }
	async askTitle(type: PageType): Promise<string | undefined> { return (await window.showInputBox({ title: l10n.t('New {0}', type.label.toLowerCase()), prompt: l10n.t('The title. It is also the name of the file.'), placeHolder: type.label, ignoreFocusOut: true, validateInput: value => value.trim().length > 200 ? l10n.t('Keep the title under 200 characters.') : undefined }))?.trim(); }
	async createAndOpen(typeId?: string, title?: string, properties?: Readonly<Record<string, PropertyValue>>, beside = false): Promise<void> {
		const type = typeId === undefined ? await this.pickType(title ? l10n.t('Make “{0}”', title) : l10n.t('New page')) : typeOf(typeId); if (!type) { return; } if (type.id === 'daily' && !title) { await this.daily(); return; }
		const name = title?.trim() || await this.askTitle(type); if (!name) { return; } const path = await this.create(type, name, properties); if (path) { await this.open(path, { beside }); }
	}
	async daily(): Promise<void> { const day = today(); const known = this.index.pages.find(page => page.type === 'daily' && nameOf(page.path) === day)?.path; const path = known ?? await this.create(typeOf('daily'), day); if (path) { await this.open(path); } }
	/** Follows a link to a page by name. A page that is not there yet can be made on the spot. */
	async openName(name: string, from: string, beside = false, heading?: string): Promise<void> { const page = this.index.find(name, from); if (page) { await this.open(page.path, { beside, ...(heading ? { place: { heading } } : {}) }); } else { await this.createAndOpen(undefined, nameOf(name.replace(/#.*$/, '')), undefined, beside); } }

	/** A file a page links to. Nothing outside the project is opened, and web pages open in the browser. */
	async openFile(link: string, from: string): Promise<void> {
		if (/^https?:\/\//i.test(link)) { await env.openExternal(Uri.parse(link, true)); return; } if (/^[a-z][a-z0-9+.-]*:/i.test(link)) { return; }
		const [path, heading] = link.split('#'); const full = joinPath(folderOf(from), decode(path)); const uri = full && this.index.uriOf(full); if (!uri) { void window.showInformationMessage(l10n.t('This link points outside the project.')); return; }
		if (this.index.page(full)) { await this.open(full, heading ? { place: { heading: decode(heading) } } : {}); return; } if (!await workspace.fs.stat(uri).then(() => true, () => false)) { void window.showInformationMessage(l10n.t('{0} is not in the project.', full)); return; }
		await commands.executeCommand(/\/$/.test(path) ? 'revealInExplorer' : 'vscode.open', uri);
	}

	/** Gives a page another title, and its file the same name. Links to it follow. */
	async rename(page: PageSummary, title: string): Promise<string | undefined> {
		const wanted = title.trim(); const from = this.index.uriOf(page.path); if (!wanted || !from || wanted === page.title) { return page.path; }
		const name = pageFileName(wanted); const end = /\.[^.]+$/.exec(page.path)?.[0] ?? '.md'; const path = [folderOf(page.path), name + end].filter(Boolean).join('/'); const to = this.index.uriOf(path); if (!to) { return undefined; }
		const moves = path !== page.path; if (moves && path.toLowerCase() !== page.path.toLowerCase() && await workspace.fs.stat(to).then(() => true, () => false)) { void window.showWarningMessage(l10n.t('There is already a page named {0} in this folder.', name)); return undefined; }
		const titled = (text: string) => withProperty(withHeading(text, page.title, wanted), 'title', name === wanted ? undefined : wanted); const edit = new WorkspaceEdit(); const touched: TextDocument[] = []; const { names } = this.index;
		try {
			for (const other of this.index.pages) {
				const text = this.index.text(other.path) ?? ''; const self = other.path === page.path; const next = (value: string) => { const linked = moves ? relinkPage(value, other.path, { before: page.path, after: path }, names) : value; return self ? titled(linked) : linked; };
				if (next(text) === text) { continue; } const document = await workspace.openTextDocument(this.index.uriOf(other.path)!); const change = smallestChange(document.getText(), next(document.getText())); if (change) { edit.replace(document.uri, new Range(document.positionAt(change.from), document.positionAt(change.to)), change.text); touched.push(document); }
			}
			const clean = touched.filter(document => !document.isDirty).map(document => document.uri.toString()); if (moves) { edit.renameFile(from, to); } if (!await workspace.applyEdit(edit)) { throw new Error('refused'); }
			for (const key of clean) { const now = key === from.toString() && moves ? to.toString() : key; await workspace.textDocuments.find(document => document.uri.toString() === now)?.save(); } return path;
		} catch { void window.showErrorMessage(l10n.t('CloudForge could not rename {0}. It may be open in another program.', page.title)); return undefined; }
	}

	async remove(page: PageSummary): Promise<void> {
		const uri = this.index.uriOf(page.path); if (!uri) { return; } const links = this.index.pages.filter(item => item.links.includes(page.path)).length; const move = l10n.t('Move to Recycle Bin');
		const detail = links ? links === 1 ? l10n.t('One page links to it. That link will point to a page that is not there.') : l10n.t('{0} pages link to it. Those links will point to a page that is not there.', links) : l10n.t('You can restore it from the Recycle Bin.');
		if (await window.showWarningMessage(l10n.t('Delete “{0}”?', page.title), { modal: true, detail }, move) !== move) { return; }
		try { await workspace.fs.delete(uri, { useTrash: true }); } catch { void window.showErrorMessage(l10n.t('CloudForge could not delete {0}.', page.title)); }
	}

	/** Search by words and by property, with the text of every page. */
	search(from?: string): void {
		const pick = window.createQuickPick<{ label: string; description?: string; detail?: string; path?: string; line?: string; iconPath?: ThemeIcon; alwaysShow?: boolean }>(); pick.title = l10n.t('Search documents'); pick.placeholder = l10n.t('Words, or type:runbook, tag:network, status:done, owner:sam'); pick.matchOnDescription = true; pick.matchOnDetail = true; if (from) { pick.value = from; }
		const show = () => {
			const query = pick.value.trim(); const words = query.toLowerCase().split(/\s+/).filter(word => word && !word.includes(':')); const found = new Set(searchPages(this.index.pages, query).map(page => page.path));
			if (words.length && !query.includes(':')) { for (const page of this.index.pages) { const text = this.index.text(page.path)?.toLowerCase() ?? ''; if (words.every(word => text.includes(word))) { found.add(page.path); } } }
			const items = sortPages(this.index.pages.filter(page => found.has(page.path)), 'updated', true).slice(0, 200).map(page => { const line = words.length ? this.index.text(page.path)?.split('\n').find(item => words.some(word => item.toLowerCase().includes(word)))?.trim().slice(0, 140) : ''; const status = valueText(propertyOf(page, 'status')); return { label: page.title, description: [typeOf(page.type || 'Markdown file').label, status].filter(Boolean).join(' · '), detail: line || page.path, path: page.path, line, iconPath: new ThemeIcon(page.type ? typeOf(page.type).icon : 'markdown'), alwaysShow: true }; });
			pick.items = items.length ? items : [{ label: l10n.t('Make a page named “{0}”', query), iconPath: new ThemeIcon('add'), alwaysShow: true }];
		};
		pick.onDidChangeValue(show); pick.onDidHide(() => pick.dispose()); pick.onDidAccept(() => { const [item] = pick.selectedItems; const { value } = pick; pick.hide(); if (item?.path) { void this.open(item.path, item.line ? { place: { text: plainLine(item.line.replace(/^(?:[-*+>]|\d+[.)]|#{1,6})\s+(?:\[[ xX]\]\s+)?/, '')), words: value.trim().split(/\s+/)[0] } } : {}); } else if (item && value.trim()) { void this.createAndOpen(undefined, value.trim()); } }); show(); pick.show();
	}
}
const decode = (link: string) => { try { return decodeURIComponent(link); } catch { return link; } };
