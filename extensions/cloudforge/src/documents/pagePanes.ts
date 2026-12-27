/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The panes beside a page: its links, its outline and the graph around it. They are ordinary views of the workbench
// that follow the page in front, so VS Code itself moves, resizes, stacks and hides them, and remembers the layout.

import { commands, EventEmitter, l10n, MarkdownString, TabInputCustom, TabInputText, ThemeColor, ThemeIcon, TreeItem, TreeItemCollapsibleState, window, type Disposable, type ExtensionContext, type TreeDataProvider, type WebviewView } from 'vscode';
import { PAGE_EDITOR, type DocumentActions } from './documentActions.ts';
import type { DocumentTabs } from './documentTabs.ts';
import { headingTree, type HeadingNode, type LinkedPage, type PageLine } from './pageAround.ts';
import { graphPage, type PageSummary } from './pageLibrary.ts';
import { propertyOf } from './pageModel.ts';
import { fromPage, paneIds, type PaneId, type ToPage } from './pageProtocol.ts';
import { definitionOf, typeOf, workStatus } from './pageTypes.ts';

export const paneViews: Readonly<Record<PaneId, string>> = { links: 'cloudforge.page.links', outline: 'cloudforge.page.outline', graph: 'cloudforge.page.graph' };
type Side = 'right' | 'left' | 'bottom';
const containers: Readonly<Record<Side, string>> = { right: 'workbench.view.extension.cloudforge-page', left: 'workbench.view.extension.cloudforge', bottom: 'workbench.view.extension.cloudforge-page-bottom' };
const SIDE_KEY = 'cloudforge.documents.paneSides'; const SEEN_KEY = 'cloudforge.documents.panesSeen';

type LinkGroup = 'from' | 'mentions' | 'to' | 'missing' | 'resources';
export type LinkNode =
	| { readonly kind: 'group'; readonly group: LinkGroup; readonly children: readonly LinkNode[] }
	| { readonly kind: 'page'; readonly group: LinkGroup; readonly page: PageSummary; readonly lines: readonly PageLine[]; readonly properties: readonly string[] }
	| { readonly kind: 'line'; readonly group: LinkGroup; readonly page: PageSummary; readonly line: PageLine }
	| { readonly kind: 'missing'; readonly name: string }
	| { readonly kind: 'resource'; readonly address: string; /** Its name on the canvas. */ readonly label?: string };

class LinksTree implements TreeDataProvider<LinkNode> {
	private readonly changed = new EventEmitter<undefined>(); readonly onDidChangeTreeData = this.changed.event; private groups: readonly LinkNode[] = [];
	show(groups: readonly LinkNode[]): void { this.groups = groups; this.changed.fire(undefined); }
	getChildren(node?: LinkNode): LinkNode[] { return !node ? [...this.groups] : node.kind === 'group' ? [...node.children] : node.kind === 'page' ? node.lines.map(line => ({ kind: 'line', group: node.group, page: node.page, line })) : []; }
	getTreeItem(node: LinkNode): TreeItem {
		switch (node.kind) {
			case 'group': { const names: Record<LinkGroup, string> = { from: l10n.t('Linked from'), mentions: l10n.t('Named without a link'), to: l10n.t('Links to'), missing: l10n.t('Not written yet'), resources: l10n.t('Resources') }; const item = new TreeItem(names[node.group], TreeItemCollapsibleState.Expanded); item.id = node.group; item.description = String(node.children.length); return item; }
			case 'page': {
				const { page, lines, group } = node; const item = new TreeItem(page.title, lines.length ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.None); item.id = `${group}:${page.path}`; item.iconPath = new ThemeIcon(page.type ? typeOf(page.type).icon : 'markdown'); item.contextValue = group === 'mentions' ? 'cloudforge.document.page.mention' : 'cloudforge.document.page';
				item.description = node.properties.length ? node.properties.map(key => definitionOf(key, undefined, page.type).label).join(', ') : page.type === 'work' ? workStatus(propertyOf(page, 'status')) : ''; item.tooltip = pageTip(page);
				// A page with sentences folds, as a file does in a search. Its sentences open it.
				if (!lines.length) { item.command = { command: 'cloudforge.documents.goTo', title: l10n.t('Open'), arguments: [page.path] }; } return item;
			}
			case 'line': { const { line, page, group } = node; const item = new TreeItem(line.text ? shortLine(line) : page.title); item.id = `${group}:${page.path}:${line.line}`; item.tooltip = line.text; item.contextValue = group === 'mentions' ? 'cloudforge.page.mention' : 'cloudforge.page.line'; item.command = { command: 'cloudforge.documents.goTo', title: l10n.t('Open'), arguments: [page.path, { text: line.text, words: line.words }] }; return item; }
			case 'missing': { const item = new TreeItem(node.name); item.id = 'missing:' + node.name; item.iconPath = new ThemeIcon('new-file', new ThemeColor('disabledForeground')); item.tooltip = l10n.t('Make this page'); item.command = { command: 'cloudforge.documents.make', title: l10n.t('Make this page'), arguments: [node.name] }; return item; }
			case 'resource': { const item = new TreeItem(node.label ?? node.address); item.id = 'resource:' + node.address; item.description = node.label ? node.address : ''; item.iconPath = new ThemeIcon('symbol-structure'); item.tooltip = l10n.t('Show on the canvas'); item.command = { command: 'cloudforge.documents.showResource', title: l10n.t('Show on the canvas'), arguments: [node.address] }; return item; }
		}
	}
}
/** A row is one line high, so it starts a few words before the part that matters. */
function shortLine({ text, mark: [from, to] }: PageLine): { label: string; highlights?: [number, number][] } {
	const before = 16; let start = 0; if (from > before) { const space = text.indexOf(' ', from - before); start = space >= 0 && space < from ? space + 1 : from; } const lead = start && text[start] !== '…' ? '…' : ''; const by = lead.length - start; return { label: lead + text.slice(start), ...(to > from ? { highlights: [[from + by, to + by]] } : {}) };
}
function pageTip(page: PageSummary): MarkdownString { const tip = new MarkdownString(); tip.appendText(page.title); if (page.excerpt) { tip.appendMarkdown('\n\n'); tip.appendText(page.excerpt); } tip.appendMarkdown('\n\n'); tip.appendText(page.path); return tip; }

class OutlineTree implements TreeDataProvider<HeadingNode> {
	private readonly changed = new EventEmitter<undefined>(); readonly onDidChangeTreeData = this.changed.event; path = ''; private top: readonly HeadingNode[] = []; all: readonly HeadingNode[] = [];
	show(path: string, headings: ReturnType<typeof headingTree>): void { this.path = path; this.top = headings.top; this.all = headings.all; this.changed.fire(undefined); }
	getChildren(node?: HeadingNode): HeadingNode[] { return [...node ? node.children : this.top]; }
	getParent(node: HeadingNode): HeadingNode | undefined { return node.parent; }
	getTreeItem(node: HeadingNode): TreeItem { const item = new TreeItem(node.text || l10n.t('Untitled'), node.children.length ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.None); item.id = `${this.path}#${node.index}`; item.tooltip = node.text; item.command = { command: 'cloudforge.documents.goTo', title: l10n.t('Go to heading'), arguments: [this.path, { index: node.index }] }; return item; }
}

export class PagePanes {
	private path: string | undefined; private readonly links = new LinksTree(); private readonly outline = new OutlineTree(); private readonly linksView; private readonly outlineView; private graph: { view: WebviewView; post(message: ToPage): void } | undefined; private linksShown = ''; private outlineShown = ''; private asked = false; private marking: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly context: ExtensionContext, private readonly actions: DocumentActions, private readonly tabs: DocumentTabs) {
		this.linksView = window.createTreeView(paneViews.links, { treeDataProvider: this.links, showCollapseAll: true }); this.outlineView = window.createTreeView(paneViews.outline, { treeDataProvider: this.outline, showCollapseAll: true });
		const parts: Disposable[] = [this.linksView, this.outlineView, this.index.onDidChange(() => this.follow()), window.tabGroups.onDidChangeTabs(() => this.follow()), window.tabGroups.onDidChangeTabGroups(() => this.follow()),
			this.linksView.onDidChangeVisibility(() => this.seen()), this.outlineView.onDidChangeVisibility(() => this.seen()), window.registerWebviewViewProvider(paneViews.graph, { resolveWebviewView: view => this.openGraph(view) }, { webviewOptions: { retainContextWhenHidden: true } }),
			tabs.onDidWantPane(pane => { void this.toggle(pane); }), tabs.onDidChangeGraph(({ kind, from }) => { if (kind === 'page' && this.graph && this.graph.view.webview !== from) { this.graph.post(tabs.graphMessage('page')); } }),
			tabs.onDidRead(({ path, heading }) => { clearTimeout(this.marking); if (path === this.path) { this.marking = setTimeout(() => this.mark(path, heading), 150); } }), { dispose: () => clearTimeout(this.marking) }];
		context.subscriptions.push(...parts); void this.index.ready.then(() => this.follow());
	}
	private get index() { return this.actions.index; }

	/** The page in front. While something else is in front, such as the canvas, the page that was there last stays. */
	private current(): string | undefined {
		const pathOf = (input: unknown) => { const uri = input instanceof TabInputCustom || input instanceof TabInputText ? input.uri : undefined; const path = uri && this.index.pathOf(uri); return path !== undefined && this.index.page(path) ? path : undefined; }; const groups = window.tabGroups.all; const front = pathOf(window.tabGroups.activeTabGroup.activeTab?.input); if (front) { return front; }
		if (this.path !== undefined && groups.some(group => group.tabs.some(tab => pathOf(tab.input) === this.path))) { return this.path; } return groups.map(group => pathOf(group.activeTab?.input)).find(path => path !== undefined);
	}
	private follow(): void {
		const path = this.current(); const moved = path !== this.path; this.path = path; this.update(); if (moved) { this.graph?.post({ type: 'around', ...(path === undefined ? {} : { path }) }); const title = this.page?.title; if (this.graph) { this.graph.view.description = title; } }
		const front = window.tabGroups.activeTabGroup.activeTab?.input; if (path !== undefined && front instanceof TabInputCustom && front.viewType === PAGE_EDITOR) { void this.introduce(); }
	}
	private get page(): PageSummary | undefined { return this.path === undefined ? undefined : this.index.page(this.path); }

	/** Only a pane that can be seen is worked out. Its rows are replaced when something in them changed, so that they do not jump. */
	private update(): void {
		const { page } = this;
		if (this.linksView.visible) {
			const around = page && this.index.around(page); const pages = (group: LinkGroup, items: readonly LinkedPage[]): LinkNode[] => items.map(item => ({ kind: 'page', group, ...item }));
			const groups: LinkNode[] = around ? ([['from', pages('from', around.from)], ['mentions', pages('mentions', around.mentions)], ['to', pages('to', around.to.map(item => ({ page: item, lines: [], properties: [] })))], ['missing', around.missing.map(name => ({ kind: 'missing', name }))], ['resources', around.resources.map(address => ({ kind: 'resource', address, label: this.tabs.labelOf(address) }))]] satisfies [LinkGroup, LinkNode[]][]).flatMap(([group, children]) => children.length ? [{ kind: 'group' as const, group, children }] : []) : [];
			const next = this.path + JSON.stringify(groups, (key, value: unknown) => key === 'updated' || key === 'words' && typeof value === 'number' || key === 'tasks' ? undefined : value); if (next !== this.linksShown) { this.linksShown = next; this.links.show(groups); }
			this.linksView.description = page?.title; this.linksView.message = !page ? l10n.t('Open a page to see its links.') : around!.from.length ? undefined : l10n.t('No page links here yet. Type [[ on another page to link to this one.');
		}
		if (this.outlineView.visible) {
			const headings = page ? this.index.headings(page.path) : []; const next = this.path + JSON.stringify(headings.map(({ level, text }) => [level, text])); if (next !== this.outlineShown) { this.outlineShown = next; this.outline.show(page?.path ?? '', headingTree(headings)); }
			this.outlineView.description = page?.title; this.outlineView.message = !page ? l10n.t('Open a page to see its headings.') : headings.length ? undefined : l10n.t('This page has no headings yet. Type # and a space to make one.');
		}
	}

	private async openGraph(view: WebviewView): Promise<void> {
		const pane = this.tabs.follow(view, view.onDidChangeVisibility, graphPage, '', () => undefined); const graph = { view, post: pane.post }; this.graph = graph; view.description = this.page?.title;
		pane.parts.push(view.onDidChangeVisibility(() => this.seen()), view.webview.onDidReceiveMessage((raw: unknown) => { const message = fromPage(raw); if (message?.type === 'ready') { void this.index.ready.then(() => { pane.start(); pane.post(this.tabs.graphMessage('page')); pane.post({ type: 'around', ...(this.path === undefined ? {} : { path: this.path }) }); }); } else if (message) { void this.tabs.common(message, this.path ?? '', view.webview); } }));
		view.onDidDispose(() => { if (this.graph === graph) { this.graph = undefined; } for (const part of pane.parts) { part.dispose(); } this.seen(); }); this.seen(); await this.tabs.prepare(view.webview, 'graph', l10n.t('Graph'));
	}

	/** Marks the heading that is being read. Only in an outline that can be seen, because marking a row would open it. */
	private mark(path: string, heading: number): void { const node = path === this.outline.path ? this.outline.all[heading] : undefined; if (node && this.outlineView.visible) { void Promise.resolve(this.outlineView.reveal(node, { select: true, focus: false })).catch(() => undefined); } }

	private visible(pane: PaneId): boolean { return pane === 'links' ? this.linksView.visible : pane === 'outline' ? this.outlineView.visible : !!this.graph?.view.visible; }
	private seen(): void { this.tabs.showPanes(paneIds.filter(pane => this.visible(pane))); this.update(); }
	/** Asked of the workbench, because a pane can be dragged by its title without the extension being told. */
	private async sideOf(pane: PaneId): Promise<Side> { return await commands.executeCommand<Side | undefined>('_cloudforge.viewSide', paneViews[pane]) ?? this.context.globalState.get<Partial<Record<PaneId, Side>>>(SIDE_KEY, {})[pane] ?? 'right'; }
	private async show(pane: PaneId): Promise<void> { await commands.executeCommand(paneViews[pane] + '.focus', { preserveFocus: true }); }
	/** The first page that is opened in a project brings the panes with it. After that they stay as they were left. */
	private async introduce(): Promise<void> { if (this.asked) { return; } this.asked = true; if (this.context.workspaceState.get(SEEN_KEY)) { return; } await this.context.workspaceState.update(SEEN_KEY, true); if (!paneIds.some(pane => this.visible(pane))) { await this.show('links'); } }

	/** Shows a pane, or hides it when it can be seen. The last pane of a side takes the side with it. */
	async toggle(pane: PaneId): Promise<void> {
		if (!this.visible(pane)) { await this.show(pane); return; } const side = await this.sideOf(pane); clearTimeout(this.marking);
		const others = await Promise.all(paneIds.filter(other => other !== pane && this.visible(other)).map(other => this.sideOf(other)));
		if (side !== 'left' && !others.includes(side)) { await commands.executeCommand(side === 'right' ? 'workbench.action.closeAuxiliaryBar' : 'workbench.action.closePanel'); } else { await commands.executeCommand(paneViews[pane] + '.removeView'); }
	}
	async move(pane: PaneId): Promise<void> {
		const now = await this.sideOf(pane); const places: readonly { side: Side; label: string; icon: string }[] = [{ side: 'right', label: l10n.t('Right side'), icon: 'layout-sidebar-right' }, { side: 'left', label: l10n.t('Left side, with the list of documents'), icon: 'layout-sidebar-left' }, { side: 'bottom', label: l10n.t('Bottom'), icon: 'layout-panel' }];
		const picked = await window.showQuickPick(places.map(place => ({ ...place, iconPath: new ThemeIcon(place.icon), description: place.side === now ? l10n.t('now') : '' })), { title: l10n.t('Move this pane'), placeHolder: l10n.t('You can also drag a pane by its title') }); if (picked) { await this.place([pane], picked.side); }
	}
	private async place(panes: readonly PaneId[], side: Side): Promise<void> { await this.context.globalState.update(SIDE_KEY, { ...this.context.globalState.get<Partial<Record<PaneId, Side>>>(SIDE_KEY, {}), ...Object.fromEntries(panes.map(pane => [pane, side])) }); await commands.executeCommand('vscode.moveViews', { viewIds: panes.map(pane => paneViews[pane]), destinationId: containers[side] }); for (const pane of panes) { await this.show(pane); } }
	/** Every pane back on the right, in the order they started in. */
	async reset(): Promise<void> { await this.place(paneIds, 'right'); }
	/** Turns a name into a link to the page in front: the one that was picked, or the first one on a page. */
	async link(node: LinkNode | undefined): Promise<void> { const line = node?.kind === 'line' ? node.line : node?.kind === 'page' ? node.lines[0] : undefined; if (line && this.path !== undefined && (node?.kind === 'line' || node?.kind === 'page')) { await this.actions.link(node.page.path, line, this.path); } }
}
