/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Documents" in the CloudForge side panel: the pages of the open project, by type, by folder or by tag.

import { commands, DataTransferItem, EventEmitter, l10n, ThemeColor, ThemeIcon, TreeItem, TreeItemCollapsibleState, Uri, type DataTransfer, type Disposable, type Memento, type TreeDataProvider, type TreeDragAndDropController } from 'vscode';
import { architecturesOf, architectureState, type CanvasNote } from './canvasPages.ts';
import type { DocumentIndex } from './documentIndex.ts';
import type { PageSummary } from './pageLibrary.ts';
import { folderOf, nameOf, propertyOf } from './pageModel.ts';
import { definitionOf, pageTypes, typeOf, workStatus } from './pageTypes.ts';
import { byUrgency, dayOf, isLate, tagsBelow, valueText } from './pageViews.ts';
import { today, type DocumentActions } from './documentActions.ts';
import type { DocumentsHost } from './documentTabs.ts';
import { byNumber, noteTree, numberOf, type NoteNode } from './zettelkasten.ts';

export type DocumentNode = { readonly kind: 'type'; readonly type: string } | { readonly kind: 'folder'; readonly path: string } | { readonly kind: 'tag'; /** With the tags it belongs to, such as `azure/network`. Empty for pages without a tag. */ readonly tag: string } | { readonly kind: 'page'; readonly page: PageSummary; /** The tag it is listed under: a page with two tags is in the list twice. */ readonly tag?: string; /** The architecture it is listed under. */ readonly architecture?: string }
	| { readonly kind: 'architecture'; /** Empty for pages of the whole project. */ readonly name: string } | { readonly kind: 'notes' } | { readonly kind: 'note'; readonly note: CanvasNote; readonly named: boolean };
export const pageGroups = ['type', 'architecture', 'folder', 'tag'] as const;
export type PageGroup = typeof pageGroups[number];
/** Rows that are dragged inside this list. The name comes from the id of the view. */
const ROWS = 'application/vnd.code.tree.cloudforge.documents';
const GROUP_KEY = 'cloudforge.documents.group';
const statusIcons: Record<string, [string, string?]> = { Backlog: ['circle-large-outline', 'disabledForeground'], 'To do': ['circle-large-outline'], 'In progress': ['play-circle', 'charts.yellow'], Done: ['pass-filled', 'charts.green'], Cancelled: ['circle-slash', 'disabledForeground'] };

export class DocumentsView implements TreeDataProvider<DocumentNode>, TreeDragAndDropController<DocumentNode> {
	readonly dragMimeTypes = ['text/uri-list', 'text/plain']; readonly dropMimeTypes = [ROWS];
	private readonly changed = new EventEmitter<undefined>(); readonly onDidChangeTreeData = this.changed.event; private by: PageGroup;
	constructor(private readonly actions: DocumentActions, private readonly state: Memento, private readonly host: Pick<DocumentsHost, 'architectures' | 'onDidChangeArchitectures' | 'notes' | 'onDidChangeNotes'>) { const kept = state.get<unknown>(GROUP_KEY); this.by = pageGroups.find(group => group === kept) ?? (state.get('cloudforge.documents.byFolder') === true ? 'folder' : 'type'); void commands.executeCommand('setContext', GROUP_KEY, this.by); const again = () => this.changed.fire(undefined); this.index.onDidChange(again); this.parts = [host.onDidChangeArchitectures(again), host.onDidChangeNotes(again)]; }
	private readonly parts: readonly Disposable[]; dispose(): void { for (const part of this.parts) { part.dispose(); } }
	private get index(): DocumentIndex { return this.actions.index; }
	/** The permanent notes as a tree, worked out once for each state of the pages. */ private notes: { pages: readonly PageSummary[]; byPath: ReadonlyMap<string, NoteNode>; top: readonly NoteNode[] } | undefined;
	private get noteTree() { const { pages } = this.index; if (this.notes?.pages !== pages) { this.notes = { pages, ...noteTree(pages, (name, from) => this.index.find(name, from)) }; } return this.notes; }
	group(by: PageGroup): void { this.by = by; void this.state.update(GROUP_KEY, by); void commands.executeCommand('setContext', GROUP_KEY, by); this.changed.fire(undefined); }
	/** Where a page is in the list as it is grouped now. */
	nodeOf(page: PageSummary): DocumentNode { if (this.by === 'architecture') { return { kind: 'page', page, architecture: this.placesOf(page)[0] }; } return this.by === 'tag' ? { kind: 'page', page, tag: page.tags[0]?.toLowerCase() ?? '' } : { kind: 'page', page }; }

	private get pageNotes() { return this.host.notes().filter(note => !note.sticky); }
	/** The architectures a page is listed under, each as the project writes its name. */
	private placesOf(page: PageSummary): string[] { const { here } = this.host.architectures(); const names = architecturesOf(page).map(name => here.find(item => item.toLowerCase() === name.toLowerCase()) ?? name); return names.length ? names : ['']; }
	/** Said beside a page whose only architectures are gone. */
	private lost(page: PageSummary): string { const names = architecturesOf(page); const all = this.host.architectures(); return names.length && names.every(name => architectureState(name, all) === 'deleted') ? l10n.t('architecture deleted') : ''; }
	/** The architectures of the project, then the ones that are gone and still have pages, then the pages of the whole project. */
	private architectureNodes(): DocumentNode[] {
		const names = this.host.architectures(); const listed = new Set(this.index.pages.filter(page => page.type || architecturesOf(page).length).flatMap(page => this.placesOf(page))); const gone = [...listed].filter(name => name && !names.here.includes(name)).sort((a, b) => a.localeCompare(b));
		return [...names.here, ...gone, ...listed.has('') ? [''] : []].map(name => ({ kind: 'architecture', name }));
	}

	handleDrag(nodes: readonly DocumentNode[], transfer: DataTransfer): void {
		transfer.set(ROWS, new DataTransferItem(nodes));
		const pages = nodes.flatMap(node => node.kind === 'page' ? [node.page] : []); const uris = pages.map(page => this.index.uriOf(page.path)).filter(uri => uri !== undefined); if (!uris.length) { return; }
		transfer.set('text/uri-list', new DataTransferItem(uris.map(String).join('\r\n'))); transfer.set('text/plain', new DataTransferItem(pages.map(page => `[[${nameOf(page.path)}]]`).join('\n')));
	}
	/** A page or a folder that is dropped on a folder, or on a page in it, goes there. */
	async handleDrop(target: DocumentNode | undefined, transfer: DataTransfer): Promise<void> {
		if (this.by !== 'folder') { return; } const folder = target?.kind === 'folder' ? target.path : target?.kind === 'page' ? folderOf(target.page.path) : this.index.folder; if (!folder) { return; }
		for (const node of transfer.get(ROWS)?.value as readonly DocumentNode[] | undefined ?? []) { const path = node.kind === 'page' ? node.page.path : node.kind === 'folder' && this.isOwn(node.path) ? node.path : undefined; if (path && folderOf(path) !== folder && path !== folder) { await this.actions.moveInto(path, folder); } }
	}
	/** A folder that belongs to the documents, so it can be renamed, moved and deleted here. */
	private isOwn(path: string): boolean { return path.startsWith(this.index.folder + '/'); }
	getChildren(node?: DocumentNode): DocumentNode[] {
		const { pages } = this.index; const asNodes = (items: readonly PageSummary[]): DocumentNode[] => items.map(page => ({ kind: 'page', page }));
		if (node?.kind === 'page') { return this.by === 'type' ? asNodes(this.noteTree.byPath.get(node.page.path)?.children.map(note => note.page) ?? []) : []; }
		if (node?.kind === 'note') { return []; }
		if (node?.kind === 'notes') { return this.pageNotes.map(note => ({ kind: 'note', note, named: true })); }
		if (node?.kind === 'architecture') { return [...this.sorted(pages.filter(page => (page.type || architecturesOf(page).length) && this.placesOf(page).includes(node.name)), '').map((page): DocumentNode => ({ kind: 'page', page, architecture: node.name })), ...this.pageNotes.filter(note => note.architecture === node.name).map((note): DocumentNode => ({ kind: 'note', note, named: false }))]; }
		if (this.by === 'architecture') { return this.architectureNodes(); }
		if (this.by === 'tag' && node?.kind !== 'type' && node?.kind !== 'folder') {
			const tag = node?.tag; const { tags, here } = tagsBelow(pages, tag); return [...tags.map((below): DocumentNode => ({ kind: 'tag', tag: below })), ...here.map((page): DocumentNode => ({ kind: 'page', page, tag: tag ?? '' }))];
		}
		if (node?.kind === 'type' && node.type === 'permanent') { return asNodes(this.noteTree.top.map(note => note.page)); }
		if (node?.kind === 'type') { return asNodes(this.sorted(pages.filter(page => page.type === node.type), node.type)); }
		if (this.by === 'folder') {
			const inside = node?.kind === 'folder' ? node.path + '/' : ''; const folders = new Set<string>(); const here: PageSummary[] = [];
			for (const page of pages) { if (!page.path.startsWith(inside)) { continue; } const rest = page.path.slice(inside.length); const at = rest.indexOf('/'); if (at < 0) { here.push(page); } else { folders.add(inside + rest.slice(0, at)); } }
			for (const folder of this.index.folders) { if (folder.startsWith(inside)) { folders.add(inside + folder.slice(inside.length).split('/')[0]); } }
			if (inside.startsWith(this.index.folder + '/') && here.every(page => page.type === 'permanent')) { here.sort(byNumber); }
			return [...[...folders].sort((a, b) => a.localeCompare(b)).map((path): DocumentNode => ({ kind: 'folder', path })), ...asNodes(here)];
		}
		const order = pageTypes.map(type => type.id); const types = [...new Set(pages.map(page => page.type))].sort((a, b) => { const one = order.indexOf(a); const two = order.indexOf(b); return a === '' ? 1 : b === '' ? -1 : (one < 0 ? 99 : one) - (two < 0 ? 99 : two) || a.localeCompare(b); });
		return [...types.map((type): DocumentNode => ({ kind: 'type', type })), ...this.pageNotes.length ? [{ kind: 'notes' } as const] : []];
	}
	getParent(node: DocumentNode): DocumentNode | undefined {
		if (node.kind === 'folder') { const above = folderOf(node.path); return above ? { kind: 'folder', path: above } : undefined; }
		if (node.kind === 'tag') { const at = node.tag.lastIndexOf('/'); return at < 0 ? undefined : { kind: 'tag', tag: node.tag.slice(0, at) }; } if (node.kind === 'note') { return node.named ? { kind: 'notes' } : { kind: 'architecture', name: node.note.architecture }; } if (node.kind !== 'page') { return undefined; } if (node.architecture !== undefined) { return { kind: 'architecture', name: node.architecture }; } if (node.tag !== undefined) { return { kind: 'tag', tag: node.tag }; } if (this.by === 'type') { const above = this.noteTree.byPath.get(node.page.path)?.parent; if (above) { return { kind: 'page', page: above.page }; } }
		if (this.by !== 'folder') { return { kind: 'type', type: node.page.type }; } const at = node.page.path.lastIndexOf('/'); return at < 0 ? undefined : { kind: 'folder', path: node.page.path.slice(0, at) };
	}
	/** Work that is open comes first, newest days first, and everything else by title. */
	private sorted(pages: PageSummary[], type: string): PageSummary[] { const rank = (page: PageSummary) => ['In progress', 'To do', 'Backlog', 'Done', 'Cancelled'].indexOf(workStatus(propertyOf(page, 'status'))); return type === 'work' ? pages.sort((a, b) => rank(a) - rank(b) || byUrgency(a, b)) : type === 'daily' || type === 'meeting' || type === 'incident' ? pages.sort((a, b) => (dayOf(b, 'date') || dayOf(b, 'started') || b.title).localeCompare(dayOf(a, 'date') || dayOf(a, 'started') || a.title)) : pages; }

	getTreeItem(node: DocumentNode): TreeItem {
		if (node.kind === 'folder') { const item = new TreeItem(node.path.slice(node.path.lastIndexOf('/') + 1), node.path === this.index.folder ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed); item.id = 'folder:' + node.path; item.iconPath = ThemeIcon.Folder; item.contextValue = this.isOwn(node.path) ? 'cloudforge.document.folder.own' : 'cloudforge.document.folder'; return item; }
		if (node.kind === 'tag') {
			const { tag } = node; const count = this.index.pages.filter(page => tag ? page.tags.some(item => item.toLowerCase() === tag || item.toLowerCase().startsWith(tag + '/')) : !page.tags.length).length;
			const item = new TreeItem(tag ? tag.slice(tag.lastIndexOf('/') + 1) : l10n.t('Without a tag'), TreeItemCollapsibleState.Collapsed); item.id = 'tag:' + tag; item.iconPath = new ThemeIcon(tag ? 'tag' : 'file'); item.description = String(count); item.tooltip = tag && '#' + tag; item.contextValue = 'cloudforge.document.tag'; return item;
		}
		if (node.kind === 'type') {
			const type = typeOf(node.type); const pages = this.index.pages.filter(page => page.type === node.type); const item = new TreeItem(node.type ? type.plural : l10n.t('Other Markdown files'), node.type ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed);
			const open = node.type === 'work' ? pages.filter(page => !['Done', 'Cancelled'].includes(workStatus(propertyOf(page, 'status')))).length : 0; item.id = 'type:' + node.type; item.iconPath = new ThemeIcon(node.type ? type.icon : 'markdown'); item.description = node.type === 'work' ? l10n.t('{0} open of {1}', open, pages.length) : String(pages.length); item.contextValue = node.type ? 'cloudforge.document.type' : 'cloudforge.document.files'; return item;
		}
		if (node.kind === 'architecture') {
			const { name } = node; const names = this.host.architectures(); const state = architectureState(name, names); const count = this.getChildren(node).length; const item = new TreeItem(name || l10n.t('Whole project'), count ? state === 'open' || !name ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed : TreeItemCollapsibleState.None); item.id = 'architecture:' + name; item.contextValue = 'cloudforge.document.architecture' + (name && state !== 'deleted' && state !== 'gone' ? '' : '.none');
			item.iconPath = new ThemeIcon(!name ? 'folder-library' : state === 'deleted' || state === 'gone' ? 'archive' : 'type-hierarchy'); item.description = [state === 'open' ? l10n.t('open') : name && state === 'deleted' ? l10n.t('architecture deleted') : name && state === 'gone' ? l10n.t('not in this project') : '', String(count)].filter(Boolean).join(' · ');
			item.tooltip = !name ? l10n.t('Pages that belong to no architecture') : state === 'deleted' ? l10n.t('{0} was deleted. Its pages stay in the project, and belong to it again when you restore it.', name) : name; return item;
		}
		if (node.kind === 'notes') { const item = new TreeItem(l10n.t('Notes on canvases'), TreeItemCollapsibleState.Collapsed); item.id = 'notes'; item.iconPath = new ThemeIcon('note'); item.description = String(this.pageNotes.length); item.tooltip = l10n.t('These are part of their canvas and are deleted with it. Keep one as a project page to give it a file of its own.'); return item; }
		if (node.kind === 'note') {
			const { note } = node; const item = new TreeItem(note.title); item.id = `note:${node.named}:${note.architecture}/${note.ref}`; item.iconPath = new ThemeIcon('note'); item.description = node.named ? note.architecture : l10n.t('on the canvas'); item.contextValue = 'cloudforge.document.note'; item.command = { command: 'cloudforge.documents.showNote', title: l10n.t('Show on Canvas'), arguments: [node] };
			item.tooltip = [note.title, l10n.t('Written on the canvas of {0}. It is deleted with that architecture, unless you keep it as a project page.', note.architecture), '', note.body.slice(0, 300)].join('\n'); item.accessibilityInformation = { label: `${note.title}, ${l10n.t('note on the canvas of {0}', note.architecture)}` }; return item;
		}
		const { page } = node; const uri = this.index.uriOf(page.path); const number = page.type === 'permanent' ? numberOf(page) : ''; const goesOn = this.by === 'type' && !!this.noteTree.byPath.get(page.path)?.children.length; const item = new TreeItem(number ? `${number}  ${page.title}` : page.title, goesOn ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.None); item.id = `page:${page.path}${node.tag === undefined ? '' : '#' + node.tag}${node.architecture === undefined ? '' : '@' + node.architecture}`; item.resourceUri = uri; item.contextValue = ['permanent', 'literature', 'fleeting'].includes(page.type) ? 'cloudforge.document.page.' + page.type : 'cloudforge.document.page';
		item.command = { command: 'cloudforge.documents.open', title: l10n.t('Open'), arguments: [node] }; const status = propertyOf(page, 'status'); const work = page.type === 'work'; const [icon, colour] = work ? statusIcons[workStatus(status)] : [page.type ? typeOf(page.type).icon : 'markdown']; item.iconPath = new ThemeIcon(icon, colour ? new ThemeColor(colour) : undefined);
		const due = work ? dayOf(page, 'due') : ''; const late = work && isLate(page, today()); const review = dayOf(page, 'next review'); const tasks = page.tasks.length ? `${page.tasks.filter(task => task.done).length}/${page.tasks.length}` : '';
		item.description = work ? [workStatus(status), late ? l10n.t('late, was due {0}', due) : due && l10n.t('due {0}', due), tasks].filter(Boolean).join(' · ') : [node.architecture === undefined && this.lost(page), valueText(status), review && review <= today() ? l10n.t('review due') : '', tasks].filter(Boolean).join(' · ') || !page.type && page.path || '';
		const facts = page.properties.filter(property => property.value !== undefined && !['type', 'title'].includes(property.key.toLowerCase()) && valueText(property.value)).slice(0, 8).map(property => `${definitionOf(property.key, property.value, page.type).label}: ${valueText(property.value)}`); item.tooltip = [page.title, page.path, ...facts, ...page.excerpt ? ['', page.excerpt] : []].join('\n');
		item.accessibilityInformation = { label: [page.title, page.type ? typeOf(page.type).label : l10n.t('Markdown file'), item.description].filter(Boolean).join(', ') }; return item;
	}
}
export const nodeUri = (index: DocumentIndex, node: DocumentNode | Uri | undefined): Uri | undefined => node instanceof Uri ? node : node?.kind === 'page' ? index.uriOf(node.page.path) : node?.kind === 'folder' ? index.uriOf(node.path) : undefined;
