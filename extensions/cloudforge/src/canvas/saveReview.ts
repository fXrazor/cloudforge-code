/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { DraftSavePreviewResult, SaveAllPreviewResult } from './protocol.ts';

const emptyFile = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

// Only the service knows the final merged contents. Never infer a safe write from the webview draft.
export class SaveReview {
	private readonly pending = new Map<string, { revision: string; files: string[]; target?: string }>();

	remember(preview: DraftSavePreviewResult | SaveAllPreviewResult): void {
		const single = 'fileName' in preview;
		const files = (single ? [preview] : preview.files).filter(file => !file.created && (
			file.merge?.removed.length ||
			('afterSha256' in file ? file.afterSha256 === emptyFile && file.beforeSha256 !== emptyFile : file.removedLines > 0 && !file.addedLines)
		)).map(file => file.fileName);
		this.pending.set(preview.previewToken, { revision: preview.sourceRevision, files, target: single ? preview.fileName : undefined });
		if (this.pending.size > 16) { this.pending.delete(this.pending.keys().next().value!); }
	}

	async check(token: string, revision: string, target: string | undefined, auto: boolean, confirm: (files: string[]) => Promise<boolean>) {
		const entry = this.pending.get(token);
		this.pending.delete(token);
		if (!entry || entry.revision !== revision || entry.target !== target) { return 'stale'; }
		if (!entry.files.length) { return 'allow'; }
		if (auto) { return 'pause'; }
		return await confirm(entry.files) ? 'allow' : 'cancel';
	}
}
