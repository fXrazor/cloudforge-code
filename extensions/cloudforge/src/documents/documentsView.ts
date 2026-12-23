/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Documents" in the CloudForge side panel: the pages of the open project, by type or by folder.

import { commands, DataTransferItem, EventEmitter, l10n, ThemeColor, ThemeIcon, TreeItem, TreeItemCollapsibleState, Uri, type DataTransfer, type Memento, type TreeDataProvider, type TreeDragAndDropController } from 'vscode';
import type { DocumentIndex } from './documentIndex.ts';
import type { PageSummary } from './pageLibrary.ts';
import { nameOf, propertyOf } from './pageModel.ts';
import { definitionOf, pageTypes, typeOf, workStatus } from './pageTypes.ts';
import { byUrgency, dayOf, isLate, valueText } from './pageViews.ts';
import { today } from './documentActions.ts';

export type DocumentNode = { readonly kind: 'type'; readonly type: string } | { readonly kind: 'folder'; readonly path: string } | { readonly kind: 'page'; readonly page: PageSummary };
const GROUP_KEY = 'cloudforge.documents.byFolder';
const statusIcons: Record<string, [string, string?]> = { Backlog: ['circle-large-outline', 'disabledForeground'], 'To do': ['circle-large-outline'], 'In progress': ['play-circle', 'charts.yellow'], Done: ['pass-filled', 'charts.green'], Cancelled: ['circle-slash', 'disabledForeground'] };

export class DocumentsView implements TreeDataProvider<DocumentNode>, TreeDragAndDropController<DocumentNode> {
	readonly dragMimeTypes = ['text/uri-list', 'text/plain']; readonly dropMimeTypes: string[] = [];
	private readonly changed = new EventEmitter<undefined>(); readonly onDidChangeTreeData = this.changed.event; private byFolder: boolean;
	constructor(private readonly index: DocumentIndex, private readonly state: Memento) { this.byFolder = state.get(GROUP_KEY, false); void commands.executeCommand('setContext', GROUP_KEY, this.byFolder); index.onDidChange(() => this.changed.fire(undefined)); }
	group(byFolder: boolean): void { this.byFolder = byFolder; void this.state.update(GROUP_KEY, byFolder); void commands.executeCommand('setContext', GROUP_KEY, byFolder); this.changed.fire(undefined); }

	handleDrag(nodes: readonly DocumentNode[], transfer: DataTransfer): void {
		const pages = nodes.flatMap(node => node.kind === 'page' ? [node.page] : []); const uris = pages.map(page => this.index.uriOf(page.path)).filter(uri => uri !== undefined); if (!uris.length) { return; }
		transfer.set('text/uri-list', new DataTransferItem(uris.map(String).join('\r\n'))); transfer.set('text/plain', new DataTransferItem(pages.map(page => `[[${nameOf(page.path)}]]`).join('\n')));
	}
	getChildren(node?: DocumentNode): DocumentNode[] {
		const { pages } = this.index; const asNodes = (items: readonly PageSummary[]): DocumentNode[] => items.map(page => ({ kind: 'page', page }));
		if (node?.kind === 'page') { return []; }
		if (node?.kind === 'type') { return asNodes(this.sorted(pages.filter(page => page.type === node.type), node.type)); }
		if (this.byFolder) {
			const inside = node ? node.path + '/' : ''; const folders = new Set<string>(); const here: PageSummary[] = [];
			for (const page of pages) { if (!page.path.startsWith(inside)) { continue; } const rest = page.path.slice(inside.length); const at = rest.indexOf('/'); if (at < 0) { here.push(page); } else { folders.add(inside + rest.slice(0, at)); } }
			return [...[...folders].sort((a, b) => a.localeCompare(b)).map((path): DocumentNode => ({ kind: 'folder', path })), ...asNodes(here)];
		}
		const order = pageTypes.map(type => type.id); const types = [...new Set(pages.map(page => page.type))].sort((a, b) => { const one = order.indexOf(a); const two = order.indexOf(b); return a === '' ? 1 : b === '' ? -1 : (one < 0 ? 99 : one) - (two < 0 ? 99 : two) || a.localeCompare(b); });
		return types.map(type => ({ kind: 'type', type }));
	}
	getParent(node: DocumentNode): DocumentNode | undefined { if (node.kind !== 'page') { return undefined; } if (!this.byFolder) { return { kind: 'type', type: node.page.type }; } const at = node.page.path.lastIndexOf('/'); return at < 0 ? undefined : { kind: 'folder', path: node.page.path.slice(0, at) }; }
	/** Work that is open comes first, newest days first, and everything else by title. */
	private sorted(pages: PageSummary[], type: string): PageSummary[] { const rank = (page: PageSummary) => ['In progress', 'To do', 'Backlog', 'Done', 'Cancelled'].indexOf(workStatus(propertyOf(page, 'status'))); return type === 'work' ? pages.sort((a, b) => rank(a) - rank(b) || byUrgency(a, b)) : type === 'daily' || type === 'meeting' || type === 'incident' ? pages.sort((a, b) => (dayOf(b, 'date') || dayOf(b, 'started') || b.title).localeCompare(dayOf(a, 'date') || dayOf(a, 'started') || a.title)) : pages; }

	getTreeItem(node: DocumentNode): TreeItem {
		if (node.kind === 'folder') { const item = new TreeItem(node.path.slice(node.path.lastIndexOf('/') + 1), node.path === this.index.folder ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed); item.id = 'folder:' + node.path; item.iconPath = ThemeIcon.Folder; item.contextValue = 'cloudforge.document.folder'; return item; }
		if (node.kind === 'type') {
			const type = typeOf(node.type); const pages = this.index.pages.filter(page => page.type === node.type); const item = new TreeItem(node.type ? type.plural : l10n.t('Other Markdown files'), node.type ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed);
			const open = node.type === 'work' ? pages.filter(page => !['Done', 'Cancelled'].includes(workStatus(propertyOf(page, 'status')))).length : 0; item.id = 'type:' + node.type; item.iconPath = new ThemeIcon(node.type ? type.icon : 'markdown'); item.description = node.type === 'work' ? l10n.t('{0} open of {1}', open, pages.length) : String(pages.length); item.contextValue = node.type ? 'cloudforge.document.type' : 'cloudforge.document.files'; return item;
		}
		const { page } = node; const uri = this.index.uriOf(page.path); const item = new TreeItem(page.title, TreeItemCollapsibleState.None); item.id = 'page:' + page.path; item.resourceUri = uri; item.contextValue = 'cloudforge.document.page';
		item.command = { command: 'cloudforge.documents.open', title: l10n.t('Open'), arguments: [node] }; const status = propertyOf(page, 'status'); const work = page.type === 'work'; const [icon, colour] = work ? statusIcons[workStatus(status)] : [page.type ? typeOf(page.type).icon : 'markdown']; item.iconPath = new ThemeIcon(icon, colour ? new ThemeColor(colour) : undefined);
		const due = work ? dayOf(page, 'due') : ''; const late = work && isLate(page, today()); const review = dayOf(page, 'next review'); const tasks = page.tasks.length ? `${page.tasks.filter(task => task.done).length}/${page.tasks.length}` : '';
		item.description = work ? [workStatus(status), late ? l10n.t('late, was due {0}', due) : due && l10n.t('due {0}', due), tasks].filter(Boolean).join(' · ') : [valueText(status), review && review <= today() ? l10n.t('review due') : '', tasks].filter(Boolean).join(' · ') || !page.type && page.path || '';
		const facts = page.properties.filter(property => property.value !== undefined && !['type', 'title'].includes(property.key.toLowerCase()) && valueText(property.value)).slice(0, 8).map(property => `${definitionOf(property.key, property.value, page.type).label}: ${valueText(property.value)}`); item.tooltip = [page.title, page.path, ...facts, ...page.excerpt ? ['', page.excerpt] : []].join('\n');
		item.accessibilityInformation = { label: [page.title, page.type ? typeOf(page.type).label : l10n.t('Markdown file'), item.description].filter(Boolean).join(', ') }; return item;
	}
}
export const nodeUri = (index: DocumentIndex, node: DocumentNode | Uri | undefined): Uri | undefined => node instanceof Uri ? node : node?.kind === 'page' ? index.uriOf(node.page.path) : node?.kind === 'folder' ? index.uriOf(node.path) : undefined;
