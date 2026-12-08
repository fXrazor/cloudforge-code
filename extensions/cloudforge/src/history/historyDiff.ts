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
const MAX_CACHED_DIFFS = 16;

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

	/** Restore Center: a revision's text on the left, the file on disk (or nothing) on the right. Writes nothing. */
	async openPair(title: string, leftName: string, leftText: string, current: Uri | undefined): Promise<void> {
		const id = randomBytes(4).toString('hex');
		const left = Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/${encodeURIComponent(leftName)}`);
		this.remember(left, leftText);
		const right = current ?? Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/empty?side=empty`);
		await commands.executeCommand('vscode.diff', left, right, title, { preview: true });
	}

	/** Restore Center: two stored texts side by side (read-only, nothing is written). */
	async openTexts(title: string, leftName: string, leftText: string, rightName: string, rightText: string): Promise<void> {
		const id = randomBytes(4).toString('hex');
		const left = Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/a/${encodeURIComponent(leftName)}`);
		const right = Uri.parse(`${CLOUDFORGE_HISTORY_SCHEME}:/${id}/b/${encodeURIComponent(rightName)}`);
		this.remember(left, leftText);
		this.remember(right, rightText);
		await commands.executeCommand('vscode.diff', left, right, title, { preview: true });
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
