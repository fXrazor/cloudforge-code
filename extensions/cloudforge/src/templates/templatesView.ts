/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Templates view in its own activity bar container: Featured, My Library, Downloaded and
// Sources, modelled on the Providers view. It is optional: everything here is also on the
// Template Library page and in the Command Palette.

import { DataTransferItem, EventEmitter, l10n, MarkdownString, ThemeIcon, TreeItem, TreeItemCollapsibleState, type DataTransfer, type Event, type TreeDataProvider, type TreeDragAndDropController } from 'vscode';
import { TEMPLATE_TREE_MIME } from './libraryProtocol';
import { availableOnlinePackages, catalogueIndexNeedsReload, type OnlineTemplatePackage, type TemplateSourceInfo, type TemplateSummary } from './model';
import { sectionTemplates, templateDescription, type TemplateSection } from './sections';
import type { TemplateStore } from './store';

type Section = TemplateSection | 'available' | 'sources';

export type TemplatesNode =
	| { readonly kind: 'section'; readonly section: Section }
	| { readonly kind: 'template'; readonly template: TemplateSummary }
	| { readonly kind: 'available'; readonly pack: OnlineTemplatePackage }
	| { readonly kind: 'source'; readonly source: TemplateSourceInfo }
	| { readonly kind: 'message'; readonly text: string };

export class TemplatesViewProvider implements TreeDataProvider<TemplatesNode>, TreeDragAndDropController<TemplatesNode> {
	readonly dragMimeTypes = [TEMPLATE_TREE_MIME];
	readonly dropMimeTypes = [];
	private readonly changeEmitter = new EventEmitter<TemplatesNode | undefined>();
	readonly onDidChangeTreeData: Event<TemplatesNode | undefined> = this.changeEmitter.event;
	private onlineKicked = false;

	constructor(private readonly store: TemplateStore) {
		store.onDidChange(() => this.changeEmitter.fire(undefined));
	}

	/** Read the catalogue index once. Reload it only after a refresh that wrote packages. */
	private kickOnline(): void {
		if (this.onlineKicked) {
			return;
		}
		this.onlineKicked = true;
		void this.store.loadOnline();
		void this.store.refreshOnline().then(report => {
			if (catalogueIndexNeedsReload(report)) {
				void this.store.loadOnline(true);
			}
		});
	}

	handleDrag(source: readonly TemplatesNode[], transfer: DataTransfer): void {
		if (source.length === 1 && source[0].kind === 'template') {
			const { id: templateId, version } = source[0].template;
			transfer.set(TEMPLATE_TREE_MIME, new DataTransferItem(JSON.stringify({ templateId, version })));
		}
	}

	async getChildren(node?: TemplatesNode): Promise<TemplatesNode[]> {
		if (!node) {
			// A failed read leaves no page and fires a change. Calling load again here would retry forever.
			if (!this.store.current && !this.store.error) {
				await this.store.load();
			}
			this.kickOnline();
			if (!this.store.current) {
				return [{ kind: 'message', text: this.store.error ?? l10n.t('The template library is not available.') }];
			}
			return (['featured', 'mine', 'downloaded', 'available', 'sources'] as const).map(section => ({ kind: 'section', section }));
		}
		if (node.kind !== 'section') {
			return [];
		}
		const page = this.store.current;
		if (!page) {
			return [];
		}
		if (node.section === 'available') {
			const shelf = availableOnlinePackages(this.store.onlinePackages);
			if (!shelf.packages.length) {
				const text = this.store.onlinePackagesError
					? this.store.onlinePackagesError
					: this.store.isRefreshing || this.store.isOnlineLoading
						? l10n.t('Checking the online catalogue…')
						: l10n.t('Nothing waiting to download');
				return [{ kind: 'message', text }];
			}
			const nodes: TemplatesNode[] = shelf.packages.map(pack => ({ kind: 'available', pack }));
			if (shelf.total > shelf.packages.length) {
				nodes.push({ kind: 'message', text: l10n.t('Showing {0} of {1}', shelf.packages.length, shelf.total) });
			}
			return nodes;
		}
		if (node.section === 'sources') {
			const sources: TemplatesNode[] = page.sources.map(source => ({ kind: 'source', source }));
			const online = this.store.online;
			if (this.store.isRefreshing) {
				sources.push({ kind: 'message', text: l10n.t('Checking the online catalogue…') });
			} else if (!online || online.state === 'notConfigured') {
				sources.push({ kind: 'message', text: l10n.t('CloudForge official catalogue: not set up yet') });
			} else if (online.state === 'neverFetched') {
				sources.push({ kind: 'message', text: l10n.t('CloudForge official catalogue: not downloaded yet (Refresh)') });
			} else if (online.lastError || online.state === 'invalid') {
				sources.push({ kind: 'message', text: online.state === 'invalid' ? online.message : l10n.t('Last online check failed; using the saved copy') });
			}
			return sources;
		}
		const items = sectionTemplates(page.templates, node.section);
		if (!items.length) {
			return [{ kind: 'message', text: node.section === 'mine' ? l10n.t('Import a template file to add one') : l10n.t('Nothing downloaded yet') }];
		}
		return items.map(template => ({ kind: 'template', template }));
	}

	getTreeItem(node: TemplatesNode): TreeItem {
		switch (node.kind) {
			case 'section': {
				const label = { featured: l10n.t('Featured'), mine: l10n.t('My Library'), downloaded: l10n.t('Downloaded'), available: l10n.t('Available to download'), sources: l10n.t('Sources') }[node.section];
				const item = new TreeItem(label, node.section === 'downloaded' || node.section === 'available' ? TreeItemCollapsibleState.Collapsed : TreeItemCollapsibleState.Expanded);
				const page = this.store.current;
				if (node.section === 'available') {
					item.description = String(availableOnlinePackages(this.store.onlinePackages).total);
				} else if (page) {
					const count = node.section === 'sources' ? page.sources.length : sectionTemplates(page.templates, node.section).length;
					item.description = String(count);
				}
				item.contextValue = 'cloudforge.templates.section';
				return item;
			}
			case 'available': {
				const pack = node.pack;
				const item = new TreeItem(pack.name, TreeItemCollapsibleState.None);
				item.description = pack.version;
				item.iconPath = new ThemeIcon('cloud-download');
				item.tooltip = new MarkdownString(`**${escapeMarkdown(pack.name)}** · v${pack.version}\n\n${escapeMarkdown(pack.summary)}\n\n${l10n.t('Downloads this package onto this PC. It does not create an architecture.')}`);
				item.contextValue = 'cloudforge.template.available';
				item.command = { command: 'cloudforge.templates.fetchOnline', title: l10n.t('Download Template'), arguments: [pack.templateId, pack.version] };
				item.accessibilityInformation = { label: l10n.t('{0}, version {1}, not downloaded', pack.name, pack.version) };
				return item;
			}
			case 'template': {
				const t = node.template;
				const item = new TreeItem(t.name, TreeItemCollapsibleState.None);
				item.description = templateDescription(t);
				item.iconPath = new ThemeIcon(t.source === 'local' ? 'library' : 'layout');
				item.tooltip = new MarkdownString(`**${escapeMarkdown(t.name)}** · v${t.version}\n\n${escapeMarkdown(t.summary)}\n\n${t.resourceCount} resources · ${t.difficulty}`);
				item.contextValue = t.source === 'local' ? 'cloudforge.template.local' : 'cloudforge.template';
				item.command = { command: 'cloudforge.templates.openTemplate', title: l10n.t('Open Template'), arguments: [t.id, t.version] };
				item.accessibilityInformation = { label: `${t.name}, ${t.trust}, ${t.difficulty}, ${t.resourceCount} resources` };
				return item;
			}
			case 'source': {
				const s = node.source;
				const item = new TreeItem(s.id === 'builtin' ? l10n.t('Built in') : s.name, TreeItemCollapsibleState.None);
				item.description = l10n.t('{0} templates', s.templateCount);
				item.iconPath = new ThemeIcon('database');
				item.tooltip = s.offline ? l10n.t('Available offline') : l10n.t('Needs a connection to refresh');
				item.contextValue = 'cloudforge.templates.source';
				return item;
			}
			case 'message': {
				const item = new TreeItem(node.text, TreeItemCollapsibleState.None);
				item.iconPath = new ThemeIcon('info');
				return item;
			}
		}
	}
}

function escapeMarkdown(text: string): string {
	return text.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, ch => '\\' + ch);
}
