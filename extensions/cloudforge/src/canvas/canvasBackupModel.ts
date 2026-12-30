/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import { parseWebviewMessage, type SaveAllFile } from './protocol.ts';

/**
 * Local backup of unsaved canvas edits, the canvas's answer to VS Code's backups of unsaved
 * editors. The Studio sends the Save All files it would write; they are kept on this computer
 * only, outside the project, until the edits are saved, discarded, or recovered and saved.
 * A backup is never a history revision: history only holds what was saved to disk.
 */
export interface CanvasBackup {
	readonly version: 1;
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly savedMs: number;
	readonly files: readonly SaveAllFile[];
}

/** Service grants rotate after a restart. Never match by the display name alone
 * or store the absolute project path in the recovery file. */
export function localBackupScope(projectUri: string, name: string) {
	return {
		workspaceId: backupKey('local-project', projectUri),
		architectureId: backupKey('architecture', name),
	};
}

/** Bound the local record separately from the 16-file guarded review batch. */
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export function backupKey(workspaceId: string, architectureId: string): string {
	return createHash('sha256').update(workspaceId + '\u0000' + architectureId).digest('hex').slice(0, 32);
}

/** Checks a backup read back from disk. Anything unexpected is treated as no backup. */
export function parseCanvasBackup(text: string, workspaceId: string, architectureId: string): CanvasBackup | undefined {
	if (Buffer.byteLength(text, 'utf8') > MAX_BACKUP_BYTES) { return undefined; }
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const record = value as Partial<CanvasBackup>;
	if (record.version !== 1 || record.workspaceId !== workspaceId || record.architectureId !== architectureId
		|| typeof record.savedMs !== 'number' || !Array.isArray(record.files) || record.files.length === 0) {
		return undefined;
	}
	// A local file can have changed since Studio sent it. Reuse all bridge
	// checks, including the duplicate, secret, path and aggregate size limits.
	const parsed = parseWebviewMessage({ type: 'canvasBackup', files: record.files });
	return parsed?.type === 'canvasBackup' ? { version: 1, workspaceId, architectureId, savedMs: record.savedMs, files: parsed.files } : undefined;
}
