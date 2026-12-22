/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readSketchFile, sketchNameOfFile, writeSketchFile, type SketchFileProblem } from './sketchFile.ts';
import type { SketchRecord, SketchSaveResult, SketchStore } from './sketchStore.ts';

export interface OpenSketchSaveOptions {
	readonly name?: string;
	/** Names one sketch on the canvas before it has an id, so a repeated first save never makes two files. */
	readonly key?: number;
	/** The person saved it: it stays when it is closed. */
	readonly keep?: boolean;
	/** Last save on the way out. A sketch that was never saved by the person is then removed. */
	readonly close?: boolean;
	/** Save into this file, and keep the sketch there from now on. */
	readonly toFile?: string;
}

/** The sketch itself was kept on this computer, but its file could not be read or written. */
export interface WithFileProblem { readonly fileProblem?: SketchFileProblem }

/**
 * The one sketch open on the start canvas. A new sketch is kept as a draft while it is open, only so
 * a crash does not lose it; closing it without Save removes it. A sketch saved to a file is written
 * there with every change. Calls run one after another, so closing right after a change also removes
 * what that change wrote.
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

	save(sketchId: string | undefined, architecture: unknown, options: OpenSketchSaveOptions = {}): Promise<SketchSaveResult & WithFileProblem> {
		return this.serial(async () => {
			const id = this.idOf(sketchId, options.key);
			// A sketch becomes a saved one only when its file is really there.
			const state = options.keep && options.toFile === undefined ? 'keep' : 'draft';
			let result: SketchSaveResult & WithFileProblem = await this.store.save(id, architecture, options.name, state);
			if (!result.ok && result.reason === 'missing') {
				// Deleted elsewhere while open here: keep the drawing as a new sketch rather than lose it.
				result = await this.store.save(undefined, architecture, options.name, state);
			}
			if (result.ok) {
				this.open = { id: result.sketch.id, ...(options.key !== undefined ? { key: options.key } : {}) };
				result = await this.writeFile(result.sketch.id, options.toFile) ?? result;
			}
			if (options.close) {
				await this.leave();
			}
			return result;
		});
	}

	/** The file the open sketch is kept in, if it has one that can be written. */
	fileOf(sketchId: string | undefined, key?: number): Promise<string | undefined> {
		return this.serial(async () => {
			const id = this.idOf(sketchId, key);
			return id ? (await this.store.load(id))?.file : undefined;
		});
	}

	/** Adds a sketch file to the listed sketches, or finds it there. `load` then opens it. */
	addFile(file: string): Promise<{ readonly id: string } | SketchFileProblem> {
		return this.serial(async () => {
			const read = await readSketchFile(file);
			if (typeof read === 'string') {
				return read;
			}
			const known = await this.store.findFile(file);
			const saved = await this.store.save(known, read.sketch.architecture, read.sketch.name, 'keep');
			if (!saved.ok) {
				return saved.reason === 'tooLarge' ? 'tooLarge' : 'io';
			}
			await this.store.linkFile(saved.sketch.id, file, read.hash);
			return { id: saved.sketch.id };
		});
	}

	/** Opens a listed sketch. One opened from Deleted is restored, and stays. */
	load(sketchId: string): Promise<SketchRecord & WithFileProblem | undefined> {
		return this.serial(async () => {
			if (this.open?.id !== sketchId) {
				await this.leave();
			}
			return this.read(sketchId);
		});
	}

	/** The sketch still open on the canvas, for a canvas whose page was loaded again. */
	current(): Promise<SketchRecord & WithFileProblem | undefined> {
		return this.serial(async () => this.open ? this.read(this.open.id) : undefined);
	}

	/** The canvas was closed or left. */
	close(): Promise<void> {
		return this.serial(() => this.leave());
	}

	rename(sketchId: string, name: string): Promise<SketchSaveResult & WithFileProblem> {
		return this.serial(async () => {
			const result = await this.store.rename(sketchId, name);
			return result.ok ? await this.writeFile(sketchId) ?? result : result;
		});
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

	private idOf(sketchId: string | undefined, key: number | undefined): string | undefined {
		return sketchId ?? (key !== undefined && this.open?.key === key ? this.open.id : undefined);
	}

	/** Writes the file of a sketch that has one, or makes `to` its file. Nothing to do for the others. */
	private async writeFile(id: string, to?: string): Promise<SketchSaveResult & WithFileProblem | undefined> {
		const record = await this.store.load(id);
		const file = to ?? record?.file;
		if (!record || file === undefined) {
			return undefined;
		}
		const { version: _version, architecture, ...sketch } = record;
		const written = await writeSketchFile(file, { name: to === undefined ? record.name : sketchNameOfFile(to), architecture }, to === undefined ? record.fileHash : undefined);
		return typeof written === 'string' ? { ok: true, sketch, fileProblem: written } : this.store.linkFile(id, file, written.hash, to === undefined ? undefined : sketchNameOfFile(to));
	}

	private async read(id: string): Promise<SketchRecord & WithFileProblem | undefined> {
		let record = await this.store.load(id);
		if (!record) {
			return undefined;
		}
		if (record.deletedAt !== undefined) {
			await this.store.restore(id);
		}
		let fileProblem: SketchFileProblem | undefined;
		if (record.file !== undefined) {
			// The file is the sketch; the copy kept here is for when it is gone.
			const read = await readSketchFile(record.file);
			if (typeof read === 'string') {
				fileProblem = read;
			} else if (read.hash !== record.fileHash) {
				await this.store.save(id, read.sketch.architecture, read.sketch.name, 'keep');
				await this.store.linkFile(id, record.file, read.hash);
			}
		}
		this.open = { id };
		record = await this.store.load(id);
		return record && fileProblem ? { ...record, fileProblem } : record;
	}

	private async leave(): Promise<void> {
		const id = this.open?.id;
		this.open = undefined;
		if (id) {
			await this.store.discardDraft(id);
		}
	}
}
