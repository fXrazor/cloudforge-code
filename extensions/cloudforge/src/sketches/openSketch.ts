/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SketchRecord, SketchSaveResult, SketchStore } from './sketchStore.ts';

export interface OpenSketchSaveOptions {
	readonly name?: string;
	/** Names one sketch on the canvas before it has an id, so a repeated first save never makes two files. */
	readonly key?: number;
	/** The person saved it: it stays when it is closed. */
	readonly keep?: boolean;
	/** Last save on the way out. A sketch that was never saved by the person is then removed. */
	readonly close?: boolean;
}

/**
 * The one sketch open on the start canvas. A new sketch is kept as a draft while it is open, only so
 * a crash does not lose it; closing it without Save removes it. Calls run one after another, so
 * closing right after a change also removes what that change wrote.
 */
export class OpenSketch {
	private readonly store: SketchStore;
	private open: { readonly id: string; readonly key?: number } | undefined;
	private queue: Promise<unknown> = Promise.resolve();

	constructor(store: SketchStore) {
		this.store = store;
	}

	private serial<T>(work: () => Promise<T>): Promise<T> {
		const next = this.queue.then(work, work);
		this.queue = next.catch(() => undefined);
		return next;
	}

	save(sketchId: string | undefined, architecture: unknown, options: OpenSketchSaveOptions = {}): Promise<SketchSaveResult> {
		return this.serial(async () => {
			const id = sketchId ?? (options.key !== undefined && this.open?.key === options.key ? this.open.id : undefined);
			const state = options.keep ? 'keep' : 'draft';
			let result = await this.store.save(id, architecture, options.name, state);
			if (!result.ok && result.reason === 'missing') {
				// Deleted elsewhere while open here: keep the drawing as a new sketch rather than lose it.
				result = await this.store.save(undefined, architecture, options.name, state);
			}
			if (result.ok) {
				this.open = { id: result.sketch.id, ...(options.key !== undefined ? { key: options.key } : {}) };
			}
			if (options.close) {
				await this.leave();
			}
			return result;
		});
	}

	/** Opens a listed sketch. One opened from Deleted is restored, and stays. */
	load(sketchId: string): Promise<SketchRecord | undefined> {
		return this.serial(async () => {
			if (this.open?.id !== sketchId) {
				await this.leave();
			}
			return this.read(sketchId);
		});
	}

	/** The sketch still open on the canvas, for a canvas whose page was loaded again. */
	current(): Promise<SketchRecord | undefined> {
		return this.serial(async () => this.open ? this.read(this.open.id) : undefined);
	}

	/** The canvas was closed or left. */
	close(): Promise<void> {
		return this.serial(() => this.leave());
	}

	/** The open sketch, or the named one, now lives in a project. */
	moved(projectName: string, sketchId?: string): Promise<void> {
		return this.serial(async () => {
			const id = sketchId ?? this.open?.id;
			this.open = undefined;
			if (id) {
				await this.store.markMoved(id, projectName);
			}
		});
	}

	private async read(id: string): Promise<SketchRecord | undefined> {
		const record = await this.store.load(id);
		if (!record) {
			return undefined;
		}
		if (record.deletedAt !== undefined) {
			await this.store.restore(id);
		}
		this.open = { id };
		return record.deletedAt === undefined ? record : await this.store.load(id);
	}

	private async leave(): Promise<void> {
		const id = this.open?.id;
		this.open = undefined;
		if (id) {
			await this.store.discardDraft(id);
		}
	}
}
