/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { l10n, Uri, window, workspace, type Disposable, type Memento } from 'vscode';
import { LAYOUT_FILE, LAYOUT_FOLDER, layoutAction, layoutFileText, layoutHash, MAX_LAYOUT_BYTES, parseLayoutFile } from './sharedLayoutModel';

const LAST_KEY = 'cloudforge.sharing.layouts';
const WRITE_DELAY_MS = 1500;

export interface LayoutTarget {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly name: string;
}

export interface LayoutHost {
	/** The layout saved on this computer (positions, frames, notes, drawings, icons), without zoom or selection. */
	saved(target: LayoutTarget): Record<string, unknown> | undefined;
	/** Replaces it. Returns true when an open canvas tab was closed and should be opened again. */
	replace(target: LayoutTarget, layout: Record<string, unknown>): Promise<boolean>;
	hasUnsavedCanvas(target: LayoutTarget): boolean;
	/** The architecture's own folder inside the project; linked repositories have none. */
	folder(name: string): Promise<Uri | undefined>;
	/** True when layouts belong in the project: it is kept in Git, or its project file saves itself. */
	isShared(): boolean;
}

/** Keeps each architecture's canvas layout and its project file (`.cloudforge/canvas.json`) in step. */
export class SharedLayouts implements Disposable {
	private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
	/** One file at a time, so a write never crosses a read of the same layout. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(private readonly state: Memento, private readonly host: LayoutHost) { }

	private inOrder<T>(work: () => Promise<T>): Promise<T> {
		const next = this.queue.then(work, work);
		this.queue = next.catch(() => undefined);
		return next;
	}

	private last(name: string): string | undefined {
		return this.state.get<Record<string, string>>(LAST_KEY, {})[name];
	}

	private async remember(name: string, hash: string): Promise<void> {
		await this.state.update(LAST_KEY, { ...this.state.get<Record<string, string>>(LAST_KEY, {}), [name]: hash });
	}

	private async read(folder: Uri): Promise<{ readonly exists: boolean; readonly layout?: Record<string, unknown> }> {
		const file = Uri.joinPath(folder, LAYOUT_FOLDER, LAYOUT_FILE);
		try {
			if ((await workspace.fs.stat(file)).size > MAX_LAYOUT_BYTES) {
				return { exists: true };
			}
			return { exists: true, layout: parseLayoutFile(new TextDecoder().decode(await workspace.fs.readFile(file))) };
		} catch {
			return { exists: false };
		}
	}

	/** The project file's text for the layout on this computer. */
	fileFor(target: LayoutTarget): string | undefined {
		const layout = this.host.saved(target);
		return layout && layoutFileText(layout);
	}

	/** Studio saved a layout: update the project file once the person pauses. */
	note(target: LayoutTarget): void {
		if (!this.host.isShared()) {
			return;
		}
		clearTimeout(this.timers.get(target.name));
		this.timers.set(target.name, setTimeout(() => {
			this.timers.delete(target.name);
			void this.write(target);
		}, WRITE_DELAY_MS));
	}

	/** Writes the layout on this computer into the project. A layout someone else shared is never overwritten here. */
	write(target: LayoutTarget): Promise<void> {
		clearTimeout(this.timers.get(target.name));
		this.timers.delete(target.name);
		return this.inOrder(async () => {
			const layout = this.host.saved(target);
			const folder = layout && await this.host.folder(target.name);
			if (!layout || !folder) {
				return;
			}
			const file = await this.read(folder);
			if (file.exists && !file.layout) {
				// Conflicted, damaged or written by a newer CloudForge: leave it for the person to decide.
				return;
			}
			const here = layoutHash(layout);
			const there = file.layout && layoutHash(file.layout);
			const action = layoutAction(here, there, this.last(target.name));
			if (action === 'write') {
				const directory = Uri.joinPath(folder, LAYOUT_FOLDER);
				await workspace.fs.createDirectory(directory);
				await workspace.fs.writeFile(Uri.joinPath(directory, LAYOUT_FILE), new TextEncoder().encode(layoutFileText(layout)));
			}
			if (action === 'write' || action === 'none') {
				await this.remember(target.name, here);
			}
		});
	}

	/**
	 * Brings in the layout from the project file when it is newer than the one here. Returns true when
	 * an open canvas tab was closed for it. Call it before a canvas opens and after getting a version.
	 */
	async bringIn(target: LayoutTarget): Promise<boolean> {
		const folder = await this.host.folder(target.name);
		return folder ? this.bringInFrom(folder, target) : false;
	}

	/** The same, from another folder: a cloned repository an architecture was copied out of. */
	bringInFrom(folder: Uri, target: LayoutTarget): Promise<boolean> {
		return this.inOrder(async () => {
			const { layout } = await this.read(folder);
			if (!layout || this.host.hasUnsavedCanvas(target)) {
				return false;
			}
			const saved = this.host.saved(target);
			const there = layoutHash(layout);
			let action = layoutAction(saved && layoutHash(saved), there, this.last(target.name));
			if (action === 'ask') {
				const use = l10n.t('Use Shared Layout');
				const keep = l10n.t('Keep Mine');
				const choice = await window.showInformationMessage(
					l10n.t('{0} was arranged differently here and in the shared version.', target.name),
					{ modal: true, detail: l10n.t('This only changes where things sit on the diagram. The Terraform is the same either way. The Restore Center keeps earlier layouts.') },
					use, keep,
				);
				if (choice === undefined) {
					return false;
				}
				action = choice === use ? 'apply' : 'write';
				if (action === 'write') {
					// From here on this computer's layout is the newer one; it goes out with the next version.
					await this.remember(target.name, there);
					return false;
				}
			}
			if (action === 'none') {
				await this.remember(target.name, there);
			}
			if (action !== 'apply') {
				return false;
			}
			const reopened = await this.host.replace(target, layout);
			await this.remember(target.name, there);
			return reopened;
		});
	}

	dispose(): void {
		for (const timer of this.timers.values()) {
			clearTimeout(timer);
		}
		this.timers.clear();
	}
}
