/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, Disposable, l10n, Uri, ViewColumn, window, type WebviewPanel } from 'vscode';
import type { ProjectController } from './controller';
import { buildGalleryCards, providerLabel, relativeTime } from './gallery';
import { buildGalleryHtml } from './galleryHtml';

type GalleryMessage =
	| { readonly type: 'ready' | 'newArchitecture' | 'openTemplates' | 'refresh' | 'deleteProject' }
	| { readonly type: 'restoreDeleted' | 'discardDeleted'; readonly deletedId: string }
	| { readonly type: 'open'; readonly architectureId: string }
	| { readonly type: 'delete'; readonly architectureId: string };

function parseMessage(value: unknown): GalleryMessage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as { type?: unknown; architectureId?: unknown; deletedId?: unknown };
	switch (message.type) {
		case 'ready': case 'newArchitecture': case 'openTemplates': case 'refresh': case 'deleteProject':
			return { type: message.type };
		case 'open':
			return typeof message.architectureId === 'string' ? { type: 'open', architectureId: message.architectureId } : undefined;
		case 'delete':
			return typeof message.architectureId === 'string' ? { type: 'delete', architectureId: message.architectureId } : undefined;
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

	constructor(private readonly controller: ProjectController, private readonly extensionUri: Uri) {
		this.subscriptions.push(controller.onDidChange(() => {
			if (this.panel) {
				this.post();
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
			this.post();
			return;
		}
		const panel = window.createWebviewPanel('cloudforge.projectGallery', l10n.t('Architectures'), ViewColumn.Active, {
			enableScripts: true,
			retainContextWhenHidden: false,
			localResourceRoots: [],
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
				this.post();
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
			case 'restoreDeleted':
				await this.controller.restoreDeletedArchitecture(message.deletedId);
				break;
			case 'discardDeleted':
				await this.controller.discardDeletedArchitecture(message.deletedId);
				break;
			case 'deleteProject':
				await this.controller.deleteProject();
				break;
			case 'newArchitecture':
				await this.controller.addArchitecture();
				break;
			case 'openTemplates':
				await commands.executeCommand('cloudforge.openTemplateLibrary');
				break;
		}
	}

	private post(): void {
		const project = this.controller.current;
		if (!this.panel || !project) {
			return;
		}
		const summaries = this.controller.architectureSummaries();
		const now = Date.now();
		const cards = buildGalleryCards(project, summaries).map(card => {
			const diagnostics = this.controller.architectureDiagnostics(card.architectureId);
			return {
				...card,
				providerLabels: card.providers.map(providerLabel),
				edited: relativeTime(card.lastModified, now),
				errors: diagnostics?.errors ?? 0,
				warnings: diagnostics?.warnings ?? 0,
			};
		});
		this.panel.title = l10n.t('Architectures · {0}', project.displayName);
		void this.panel.webview.postMessage({
			type: 'state',
			projectName: project.displayName,
			activeId: this.controller.activeArchitectureId,
			cards,
			deleted: this.controller.deletedArchitectures.map(item => ({ ...item, when: relativeTime(new Date(item.deletedMs).toISOString(), now) })),
			revealDeleted: this.revealDeleted,
		});
		this.revealDeleted = false;
	}

	dispose(): void {
		this.panel?.dispose();
		Disposable.from(...this.subscriptions).dispose();
	}
}
