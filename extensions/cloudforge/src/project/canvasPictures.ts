/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { EventEmitter, Uri, workspace } from 'vscode';

/**
 * Pictures of each architecture's canvas as it was last seen, for the project dashboard. They are kept
 * in this window's storage under the architecture's name, like its canvas layout, never in the project.
 */
export class CanvasPictures {
	private readonly changed = new EventEmitter<void>();
	readonly onDidChange = this.changed.event;

	constructor(readonly folder: Uri | undefined) { }

	private file(key: string): Uri | undefined {
		return this.folder && Uri.joinPath(this.folder, `${createHash('sha256').update(key.toLowerCase()).digest('hex').slice(0, 32)}.webp`);
	}

	/** The picture and when it was taken, or undefined when the canvas was never open here. */
	async find(key: string): Promise<{ readonly uri: Uri; readonly takenMs: number } | undefined> {
		const uri = this.file(key);
		if (!uri) {
			return undefined;
		}
		try {
			return { uri, takenMs: (await workspace.fs.stat(uri)).mtime };
		} catch {
			return undefined;
		}
	}

	/** Saves a picture; empty bytes mean there is nothing on the canvas any more. */
	async save(key: string, bytes: Uint8Array): Promise<void> {
		const uri = this.file(key);
		if (!uri) {
			return;
		}
		if (!bytes.length) {
			await this.remove(key);
			return;
		}
		await this.quietly(workspace.fs.writeFile(uri, bytes));
	}

	async move(from: string, to: string): Promise<void> {
		const source = this.file(from);
		const target = this.file(to);
		if (source && target) {
			await this.quietly(workspace.fs.rename(source, target, { overwrite: true }));
		}
	}

	async remove(key: string): Promise<void> {
		const uri = this.file(key);
		if (uri) {
			await this.quietly(workspace.fs.delete(uri));
		}
	}

	async clear(): Promise<void> {
		if (this.folder) {
			await this.quietly(workspace.fs.delete(this.folder, { recursive: true }));
		}
	}

	/** A missing picture is normal, and a failed one only means the dashboard draws icons instead. */
	private async quietly(work: Thenable<void>): Promise<void> {
		try {
			await work;
			this.changed.fire();
		} catch {
			// Nothing to tell the person.
		}
	}

	dispose(): void {
		this.changed.dispose();
	}
}
