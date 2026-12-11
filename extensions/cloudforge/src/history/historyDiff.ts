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
/** Revision file texts kept for diff editors (GitLens keeps 50 for its revision file system). */
const MAX_CACHED_REVISION_FILES = 64;

export interface RevisionFileRef {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly revisionId: string;
	readonly fileName: string;
}

/** Reads one file of one revision from the service (hash-verified there). */
export type RevisionFileReader = (file: RevisionFileRef) => Promise<string | undefined>;

/** One row of VS Code's multi-file changes editor: what it is called, the old side, the new side. */
export interface ChangesEntry {
	readonly label: Uri;
	readonly left: Uri | undefined;
	readonly right: Uri | undefined;
}

export class HistoryDiffProvider implements TextDocumentContentProvider, Disposable {
	private readonly changeEmitter = new EventEmitter<Uri>();
	readonly onDidChange = this.changeEmitter.event;
	private readonly documents = new Map<string, string>();
	private readonly registration: Disposable;
	private readonly revisionTexts = new Map<string, string>();
	private reader: RevisionFileReader | undefined;

	constructor() {
		this.registration = workspace.registerTextDocumentContentProvider(CLOUDFORGE_HISTORY_SCHEME, this);
	}

	provideTextDocumentContent(uri: Uri): string | Promise<string> {
		if (uri.query === 'side=empty') {
			return '';
		}
		const revision = parseRevisionUri(uri);
		if (revision) {
			return this.readRevision(uri.toString(), revision);
		}
		return this.documents.get(uri.toString()) ?? '';
	}

	/** Lets revision URIs load their text on demand, like GitLens's read-only revision files. */
	setRevisionReader(reader: RevisionFileReader): void {
		this.reader = reader;
	}

	/**
	 * A stable, read-only URI for one file of one revision. Revisions are immutable, so the same
	 * URI always shows the same text and VS Code can reuse open diff editors.
	 */
	revisionUri(file: RevisionFileRef, label?: string): Uri {
		return Uri.from({
			scheme: CLOUDFORGE_HISTORY_SCHEME,
			path: `/rev/${encodeURIComponent(file.workspaceId)}/${encodeURIComponent(file.architectureId)}/${file.revisionId}/${encodeURIComponent(file.fileName)}`,
			...(label ? { fragment: label } : {}),
		});
	}

	/** An empty side for a file that does not exist in one of the two states. */
	emptyUri(fileName: string): Uri {
		return Uri.from({ scheme: CLOUDFORGE_HISTORY_SCHEME, path: `/empty/${encodeURIComponent(fileName)}`, query: 'side=empty' });
	}

	/** VS Code's multi-file changes editor (the one Source Control uses), read-only, nothing is written. */
	async openChanges(title: string, entries: readonly ChangesEntry[]): Promise<void> {
		const rows = entries.map(entry => [entry.label, entry.left ?? this.emptyUri(entry.label.path.split('/').pop() ?? 'file'), entry.right ?? this.emptyUri(entry.label.path.split('/').pop() ?? 'file')]);
		await commands.executeCommand('vscode.changes', title, rows);
	}

	private async readRevision(key: string, file: RevisionFileRef): Promise<string> {
		const cached = this.revisionTexts.get(key);
		if (cached !== undefined) {
			this.revisionTexts.delete(key);
			this.revisionTexts.set(key, cached);
			return cached;
		}
		const text = await this.reader?.(file) ?? '';
		this.revisionTexts.set(key, text);
		while (this.revisionTexts.size > MAX_CACHED_REVISION_FILES) {
			const oldest = this.revisionTexts.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.revisionTexts.delete(oldest);
		}
		return text;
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
		this.revisionTexts.clear();
		this.registration.dispose();
		this.changeEmitter.dispose();
	}
}

/** `cloudforge-history:/rev/<workspace>/<architecture>/<revision>/<file>` → its parts. */
export function parseRevisionUri(uri: { readonly path: string }): RevisionFileRef | undefined {
	const match = /^\/rev\/([^/]+)\/([^/]+)\/([0-9a-f]{32})\/([^/]+)$/.exec(uri.path);
	if (!match) {
		return undefined;
	}
	try {
		const fileName = decodeURIComponent(match[4]);
		if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,200}\.tf(\.json)?$/i.test(fileName)) {
			return undefined;
		}
		return { workspaceId: decodeURIComponent(match[1]), architectureId: decodeURIComponent(match[2]), revisionId: match[3], fileName };
	} catch {
		return undefined;
	}
}
