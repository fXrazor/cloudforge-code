/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Read-only diff of one saved history copy against the file on disk.
// The saved text lives in this provider until the editor asks for it. It is not put in the webview.

import { randomBytes } from 'node:crypto';
import {
	commands,
	EventEmitter,
	l10n,
	Uri,
	workspace,
	type Disposable,
	type TextDocumentContentProvider
} from 'vscode';

export const CLOUDFORGE_HISTORY_SCHEME = 'cloudforge-history';
const MAX_CACHED_DIFFS = 8;

export class HistoryDiffProvider implements TextDocumentContentProvider, Disposable {
	private readonly changeEmitter = new EventEmitter<Uri>();
	readonly onDidChange = this.changeEmitter.event;
	private readonly documents = new Map<string, string>();
	private readonly registration: Disposable;

	constructor() {
		this.registration = workspace.registerTextDocumentContentProvider(CLOUDFORGE_HISTORY_SCHEME, this);
	}

	provideTextDocumentContent(uri: Uri): string {
		if (uri.query === 'side=empty') {
			return '';
		}
		return this.documents.get(uri.toString()) ?? '';
	}

	/** Older snapshot on the left. The file on disk, when it exists, on the right. Writes nothing. */
	async openSavedCopy(fileName: string, savedText: string, current: Uri | undefined): Promise<void> {
		const id = randomBytes(4).toString('hex');
		const safeName = encodeURIComponent(fileName);
		const left = Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/${safeName}`);
		this.remember(left, savedText);
		const right = current ?? Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/empty?side=empty`);
		const title = current
			? l10n.t('{0} (Saved copy ↔ Current)', fileName)
			: l10n.t('{0} (Saved copy ↔ Not on disk)', fileName);
		await commands.executeCommand('vscode.diff', left, right, title, { preview: true });
	}

	/**
	 * Every file of one step in VS Code's changes editor: the text before the step on the left, the text it
	 * left behind on the right (a later saved copy, or the file on disk). Undefined before means the step added it.
	 */
	async openChanges(title: string, files: readonly { readonly fileName: string; readonly before?: string; readonly after: string | Uri }[]): Promise<void> {
		const id = randomBytes(4).toString('hex');
		const side = (name: string, which: string, text: string | undefined): Uri => {
			const uri = Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/${which}/${encodeURIComponent(name)}${text === undefined ? '?side=empty' : ''}`);
			if (text !== undefined) {
				this.documents.set(uri.toString(), text);
			}
			return uri;
		};
		const resources = files.map(file => {
			const right = typeof file.after === 'string' ? side(file.fileName, 'after', file.after) : file.after;
			return [right, side(file.fileName, 'before', file.before), right];
		});
		while (this.documents.size > Math.max(MAX_CACHED_DIFFS, files.length * 2)) {
			const oldest = this.documents.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.documents.delete(oldest);
		}
		await commands.executeCommand('vscode.changes', title, resources);
	}

	private remember(uri: Uri, text: string): void {
		const key = uri.toString();
		this.documents.delete(key);
		while (this.documents.size >= MAX_CACHED_DIFFS) {
			const oldest = this.documents.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.documents.delete(oldest);
		}
		this.documents.set(key, text);
		this.changeEmitter.fire(uri);
	}

	dispose(): void {
		this.documents.clear();
		this.registration.dispose();
		this.changeEmitter.dispose();
	}
}
