/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import type { SaveAllFile } from './protocol';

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

/** The same cap the Save All message has, so a backup can always be sent back as one. */
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export function backupKey(workspaceId: string, architectureId: string): string {
	return createHash('sha256').update(workspaceId + '\u0000' + architectureId).digest('hex').slice(0, 32);
}

/** Checks a backup read back from disk. Anything unexpected is treated as no backup. */
export function parseCanvasBackup(text: string, workspaceId: string, architectureId: string): CanvasBackup | undefined {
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
	const files = record.files.filter(file => file && typeof file.fileName === 'string' && typeof file.contents === 'string'
		&& /^[A-Za-z0-9._-]+\.tf$/i.test(file.fileName) && !file.fileName.startsWith('.'));
	return files.length === record.files.length ? { version: 1, workspaceId, architectureId, savedMs: record.savedMs, files } : undefined;
}
