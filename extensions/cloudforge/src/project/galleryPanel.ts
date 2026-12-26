/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, Disposable, l10n, Uri, ViewColumn, window, type WebviewPanel } from 'vscode';
import type { ProjectController } from './controller';
import { buildGalleryCards, providerLabel, relativeTime } from './gallery';
import type { CanvasPictures } from './canvasPictures';
import { loadIconCatalogue } from '../templates/iconCatalogue';
import { shortLabel, type CatalogueLookup } from '../templates/preview';
import { studioAssets } from '../templates/studioAssets';
import { buildGalleryHtml } from './galleryHtml';

type GalleryMessage =
	| { readonly type: 'ready' | 'newArchitecture' | 'openTemplates' | 'refresh' | 'deleteProject' | 'protectProject' }
	| { readonly type: 'restoreDeleted' | 'discardDeleted'; readonly deletedId: string }
	| { readonly type: 'open' | 'delete' | 'details' | 'history'; readonly architectureId: string };

function parseMessage(value: unknown): GalleryMessage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as { type?: unknown; architectureId?: unknown; deletedId?: unknown };
	switch (message.type) {
		case 'ready': case 'newArchitecture': case 'openTemplates': case 'refresh': case 'deleteProject': case 'protectProject':
			return { type: message.type };
		case 'open': case 'delete': case 'details': case 'history':
			return typeof message.architectureId === 'string' ? { type: message.type, architectureId: message.architectureId } : undefined;
		case 'restoreDeleted': case 'discardDeleted':
			return typeof message.deletedId === 'string' ? { type: message.type, deletedId: message.deletedId } : undefined;
		default:
			return undefined;
	}
}

/**
 * The Projects / <project> architecture gallery: one card per architecture, with counts and providers
 * from the Rust service's read-only `summarizeArchitectures`. The extension reads no files itself.
 */
export class ProjectGalleryPanel implements Disposable {
	private panel: WebviewPanel | undefined;
	private revealDeleted = false;
	private readonly subscriptions: Disposable[] = [];

	private readonly assets: Uri | undefined;
	private catalogue: CatalogueLookup | undefined;
	private postTicket = 0;

	constructor(private readonly controller: ProjectController, private readonly extensionUri: Uri, private readonly pictures?: CanvasPictures) {
		this.assets = studioAssets(extensionUri);
		if (pictures) {
			this.subscriptions.push(pictures.onDidChange(() => void this.post()));
		}
		this.subscriptions.push(controller.onDidChange(() => {
			if (this.panel) {
				void this.post();
			}
		}));
	}

	/** Opens the dashboard. `deleted` goes straight to the deleted architectures. */
	show(deleted = false): void {
		this.revealDeleted = deleted;
		if (!this.controller.current) {
			void window.showInformationMessage(l10n.t('Open a CloudForge project to browse its architectures.'));
			return;
		}
		if (this.panel) {
			this.panel.reveal();
			void this.post();
			return;
		}
		const panel = window.createWebviewPanel('cloudforge.projectGallery', l10n.t('Architectures'), ViewColumn.Active, {
			enableScripts: true,
			retainContextWhenHidden: false,
			localResourceRoots: [this.assets, this.pictures?.folder].filter(uri => uri !== undefined),
		});
		panel.iconPath = Uri.joinPath(this.extensionUri, 'resources', 'brand', 'cloudforge-editor.svg');
		this.panel = panel;
		panel.webview.html = buildGalleryHtml({ nonce: randomBytes(16).toString('base64'), cspSource: panel.webview.cspSource });
		const messageSub = panel.webview.onDidReceiveMessage(value => this.handle(parseMessage(value)));
		const disposeSub = panel.onDidDispose(() => {
			if (this.panel === panel) {
				this.panel = undefined;
			}
			messageSub.dispose();
			disposeSub.dispose();
		});
	}

	private async handle(message: GalleryMessage | undefined): Promise<void> {
		switch (message?.type) {
			case 'ready':
				void this.post();
				break;
			case 'refresh':
				await this.controller.refresh();
				break;
			case 'open':
				if (this.controller.current?.architectures.some(item => item.architectureId === message.architectureId)) {
					await this.controller.openArchitectureCanvas(message.architectureId);
				}
				break;
			case 'delete':
				if (this.controller.current?.architectures.some(item => item.architectureId === message.architectureId)) {
					await this.controller.deleteArchitecture(message.architectureId);
				}
				break;
			case 'details': {
				const deployed = await this.controller.deploymentsOf(message.architectureId);
				void this.panel?.webview.postMessage({ type: 'deployed', architectureId: message.architectureId, known: !!deployed, ...deployed });
				break;
			}
			case 'history':
				await commands.executeCommand('cloudforge.restoreCenter.open', message.architectureId);
				break;
			case 'restoreDeleted':
				await this.controller.restoreDeletedArchitecture(message.deletedId);
				break;
			case 'discardDeleted':
				await this.controller.discardDeletedArchitecture(message.deletedId);
				break;
			case 'deleteProject':
				await this.controller.deleteProject();
				break;
			case 'protectProject':
				await commands.executeCommand('cloudforge.saveProtectedPackage');
				break;
			case 'newArchitecture':
				await this.controller.addArchitecture();
				break;
			case 'openTemplates':
				await commands.executeCommand('cloudforge.openTemplateLibrary');
				break;
		}
	}

	private async post(): Promise<void> {
		const ticket = ++this.postTicket;
		this.catalogue ??= await loadIconCatalogue(this.assets?.fsPath);
		const project = this.controller.current;
		const webview = this.panel?.webview;
		if (!webview || !project) {
			return;
		}
		const catalogue = this.catalogue;
		const now = Date.now();
		const picture = async (key: string) => {
			const found = await this.pictures?.find(key);
			// The time in the address makes the page load a picture that was taken again.
			return found && { src: webview.asWebviewUri(found.uri).with({ query: `t=${found.takenMs}` }).toString(), when: relativeTime(new Date(found.takenMs).toISOString(), now) };
		};
		const cards = await Promise.all(buildGalleryCards(project, this.controller.architectureSummaries()).map(async card => {
			const diagnostics = this.controller.architectureDiagnostics(card.architectureId);
			return {
				...card,
				providerLabels: card.providers.map(providerLabel),
				resourceTypes: card.resourceTypes.map(item => {
					const known = catalogue(item.type);
					return { ...item, label: shortLabel(item.type, known?.label), icon: known?.icon && this.assets ? webview.asWebviewUri(Uri.joinPath(this.assets, ...known.icon.split('/'))).toString() : undefined };
				}),
				picture: await picture(`name:${card.displayName}`),
				edited: relativeTime(card.lastModified, now),
				errors: diagnostics?.errors ?? 0,
				warnings: diagnostics?.warnings ?? 0,
			};
		}));
		const deleted = await Promise.all(this.controller.deletedArchitectures.map(async item => ({ ...item, picture: await picture(item.deletedId), when: relativeTime(new Date(item.deletedMs).toISOString(), now) })));
		if (ticket !== this.postTicket || this.panel?.webview !== webview) {
			return;
		}
		this.panel.title = l10n.t('Architectures · {0}', project.displayName);
		void webview.postMessage({
			type: 'state',
			projectName: project.displayName,
			activeId: this.controller.activeArchitectureId,
			cards,
			deleted,
			revealDeleted: this.revealDeleted,
		});
		this.revealDeleted = false;
	}

	dispose(): void {
		this.panel?.dispose();
		Disposable.from(...this.subscriptions).dispose();
	}
}
