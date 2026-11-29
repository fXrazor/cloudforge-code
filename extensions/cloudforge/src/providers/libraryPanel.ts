/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, Uri, ViewColumn, window, l10n, type Disposable, type ExtensionContext, type WebviewPanel } from 'vscode';
import { formatMirrorBytes } from '../providerMirror/model';
import { buildLibraryHtml } from '../templates/libraryHtml';
import { LOCAL_PLATFORM, parseProviderLibraryMessage, projectNextAction, projectStatusLabel, shortProviderName } from './model';
import type { ProvidersNode, ProvidersViewProvider } from './providersView';

export class ProviderLibraryPanel implements Disposable {
	private panel: WebviewPanel | undefined;
	private readonly modelChanges: Disposable;

	constructor(private readonly context: ExtensionContext, private readonly providers: ProvidersViewProvider) {
		this.modelChanges = providers.onDidChangeModel(() => void this.sendInventory());
	}

	show(): void {
		if (this.panel) {
			this.panel.reveal();
			return;
		}
		const resources = Uri.joinPath(this.context.extensionUri, 'resources', 'providers');
		const library = Uri.joinPath(this.context.extensionUri, 'resources', 'templates');
		const title = l10n.t('Provider Library');
		const panel = window.createWebviewPanel('cloudforge.providerLibrary', title, ViewColumn.Active, {
			enableScripts: true,
			localResourceRoots: [resources, library],
		});
		this.panel = panel;
		const webview = panel.webview;
		webview.html = buildLibraryHtml({
			title,
			nonce: randomBytes(16).toString('base64'),
			cspSource: webview.cspSource,
			scriptUri: webview.asWebviewUri(Uri.joinPath(resources, 'library.js')).toString(),
			styleUri: webview.asWebviewUri(Uri.joinPath(library, 'library.css')).toString(),
			extraStyleUri: webview.asWebviewUri(Uri.joinPath(resources, 'library.css')).toString(),
			markUri: webview.asWebviewUri(Uri.joinPath(resources, 'terraform-mark.svg')).toString(),
		});
		const messages = webview.onDidReceiveMessage(value => {
			void this.handle(panel, value).catch(() => {
				void panel.webview.postMessage({ type: 'notice', message: l10n.t('The provider request failed. Try again.') });
			});
		});
		panel.onDidDispose(() => {
			messages.dispose();
			this.panel = undefined;
		});
	}

	private async sendInventory(): Promise<void> {
		const current = this.providers.current;
		const model = current && {
			...current,
			project: current.project.map(row => ({ ...row, label: projectStatusLabel(row), next: projectNextAction(row) })),
			installed: current.installed.map(provider => ({
				...provider,
				versions: provider.versions.map(version => ({
					...version,
					bytesLabel: version.sizeBytes ? formatMirrorBytes(version.sizeBytes) : '',
					extractable: !version.hasSchema && version.platforms.includes(LOCAL_PLATFORM),
				})),
			})),
		};
		await this.panel?.webview.postMessage({ type: 'inventory', model, groups: this.providers.browseGroups });
	}

	private async handle(panel: WebviewPanel, value: unknown): Promise<void> {
		const message = parseProviderLibraryMessage(value);
		if (!message) {
			return;
		}
		switch (message.type) {
			case 'ready':
				if (this.providers.current) {
					await this.sendInventory();
				}
				await this.providers.refresh();
				return;
			case 'refresh':
				await this.providers.refresh();
				return;
			case 'versions': {
				this.providers.addBrowseProvider(message.address);
				const versions = await this.providers.versionsFor(message.address, message.refresh);
				await panel.webview.postMessage({ type: 'versions', address: message.address, result: versions, groups: this.providers.browseGroups });
				return;
			}
			case 'browseOther': {
				const address = await commands.executeCommand<string | undefined>('cloudforge.providers.browseOther');
				if (address) {
					await panel.webview.postMessage({ type: 'browseSelection', address, groups: this.providers.browseGroups });
				}
				return;
			}
			case 'importSchema':
				await commands.executeCommand('cloudforge.providers.importSchemaFile');
				return;
			case 'chooseVersion': {
				const address = message.address;
				const node: ProvidersNode = { type: 'browseProvider', provider: { address, label: shortProviderName(address), description: address } };
				await commands.executeCommand('cloudforge.providers.download', node);
				return;
			}
			case 'download': {
				const node: ProvidersNode = { type: 'browseVersion', address: message.address, version: message.version, latest: false };
				await commands.executeCommand('cloudforge.providers.download', node);
				return;
			}
			case 'extract':
			case 'registry': {
				const row = this.providers.current?.installed.find(provider => provider.address === message.address)?.versions.find(version => version.version === message.version);
				if (row && (message.type === 'registry' || (!row.hasSchema && row.platforms.includes(LOCAL_PLATFORM)))) {
					const node: ProvidersNode = { type: 'version', row };
					await commands.executeCommand(message.type === 'extract' ? 'cloudforge.providers.extractSchema' : 'cloudforge.providers.openRegistry', node);
					if (message.type === 'extract') {
						await this.providers.refresh();
					}
				}
				return;
			}
		}
	}

	dispose(): void {
		this.modelChanges.dispose();
		this.panel?.dispose();
	}
}
