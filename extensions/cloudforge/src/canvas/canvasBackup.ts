/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Uri, workspace } from 'vscode';
import type { SaveAllFile } from './protocol';
import { backupKey, MAX_BACKUP_BYTES, parseCanvasBackup, type CanvasBackup } from './canvasBackupModel';

export type { CanvasBackup } from './canvasBackupModel';

export class CanvasBackupStore {
	private readonly root: Uri;
	/** Writes per architecture run one after another, so a late write never revives a deleted backup. */
	private readonly queues = new Map<string, Promise<void>>();

	constructor(storageRoot: Uri, private readonly onFailure: () => void) {
		this.root = Uri.joinPath(storageRoot, 'canvas-backups');
	}

	private uri(workspaceId: string, architectureId: string): Uri {
		return Uri.joinPath(this.root, backupKey(workspaceId, architectureId) + '.json');
	}

	private enqueue(key: string, work: () => Promise<void>): Promise<void> {
		const next = (this.queues.get(key) ?? Promise.resolve()).then(work, work).catch(this.onFailure);
		this.queues.set(key, next);
		return next;
	}

	/** Keeps the files, or deletes the backup when the list is empty. */
	update(workspaceId: string, architectureId: string, files: readonly SaveAllFile[], now = Date.now()): Promise<void> {
		const target = this.uri(workspaceId, architectureId);
		return this.enqueue(target.toString(), async () => {
			if (!files.length) {
				try { await workspace.fs.delete(target, { useTrash: false }); }
				catch (error) { if ((error as { code?: string }).code !== 'FileNotFound') { throw error; } }
				return;
			}
			const backup: CanvasBackup = { version: 1, workspaceId, architectureId, savedMs: now, files };
			const text = JSON.stringify(backup);
			if (Buffer.byteLength(text, 'utf8') > MAX_BACKUP_BYTES) {
				this.onFailure();
				return;
			}
			await workspace.fs.createDirectory(this.root);
			// Write then rename, so a crash mid-write leaves the previous backup intact.
			const temp = Uri.joinPath(this.root, backupKey(workspaceId, architectureId) + '.tmp');
			await workspace.fs.writeFile(temp, new TextEncoder().encode(text));
			await workspace.fs.rename(temp, target, { overwrite: true });
		});
	}

	async read(workspaceId: string, architectureId: string): Promise<CanvasBackup | undefined> {
		const target = this.uri(workspaceId, architectureId);
		await this.queues.get(target.toString());
		try {
			const bytes = await workspace.fs.readFile(target);
			return parseCanvasBackup(new TextDecoder().decode(bytes), workspaceId, architectureId);
		} catch (error) {
			if ((error as { code?: string }).code !== 'FileNotFound') { this.onFailure(); }
			return undefined;
		}
	}

	discard(workspaceId: string, architectureId: string): Promise<void> {
		return this.update(workspaceId, architectureId, []);
	}
}
