/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


import type { TemplateLayoutSeed } from '../templates/libraryPanel';

export interface PendingCanvasDraft {
	readonly files: readonly { readonly fileName: string; readonly contents: string }[];
	readonly layout: TemplateLayoutSeed;
	readonly createdAt: number;
	/** The project the draft is going to; unset means the next project opened in this app. */
	readonly workspaceFile?: string;
}

/**
 * Whether a stored draft belongs to the project now open: it must be recent and, when it names a
 * project, that project. Paths compare case-insensitively (Windows).
 */
export function pendingDraftMatches(draft: unknown, workspaceFsPath: string | undefined, now: number, lifetimeMs: number, toFsPath: (uri: string) => string): draft is PendingCanvasDraft {
	if (!draft || typeof draft !== 'object') { return false; }
	const value = draft as Partial<PendingCanvasDraft>;
	if (!Array.isArray(value.files) || !value.layout || typeof value.createdAt !== 'number') { return false; }
	if (now - value.createdAt >= lifetimeMs || now < value.createdAt) { return false; }
	if (value.workspaceFile === undefined) { return true; }
	if (!workspaceFsPath) { return false; }
	try {
		return toFsPath(value.workspaceFile).toLowerCase() === workspaceFsPath.toLowerCase();
	} catch {
		return false;
	}
}
