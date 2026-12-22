/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Quick sketches: canvases drawn without a project. Each one is a JSON file in the extension's
 * global storage (`<globalStorage>/sketches/<id>.json`), written with write-then-rename, so a
 * cleared webview, a crash or a closed tab never loses it. Sketches are never deleted on their own:
 * Delete moves one to a Deleted list that is emptied after 30 days.
 */

export const SKETCH_FORMAT_VERSION = 1;
/** Same cap as the unsaved canvas backup. */
export const MAX_SKETCH_BYTES = 8 * 1024 * 1024;
export const MAX_SKETCHES = 200;
export const MAX_SKETCH_NAME = 80;
export const DELETED_SKETCH_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const SKETCH_ID = /^[a-f0-9]{16}$/;

export interface SketchSummary {
	readonly id: string;
	readonly name: string;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly resources: number;
	readonly drawings: number;
	/** Set once the sketch was saved into a project; it stays listed so nothing seems to vanish. */
	readonly movedTo?: string;
	/** Set by Delete; the file is removed 30 days later. */
	readonly deletedAt?: number;
}

export interface SketchRecord extends SketchSummary {
	readonly version: typeof SKETCH_FORMAT_VERSION;
	/** The Studio canvas model, kept as the webview sent it (validated for shape only). */
	readonly architecture: Readonly<Record<string, unknown>>;
}

export function isSketchId(value: unknown): value is string {
	return typeof value === 'string' && SKETCH_ID.test(value);
}

/** Trims a typed name to one line of at most 80 characters, or undefined when nothing is left. */
export function cleanSketchName(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_SKETCH_NAME).trim();
	return name || undefined;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sketch, 8 Dec 20:41" in local time. */
export function defaultSketchName(now: Date): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `Sketch, ${now.getDate()} ${MONTHS[now.getMonth()]} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Counts what a canvas holds; false when it is not a Studio canvas model at all. */
export function describeSketchArchitecture(value: unknown): { readonly resources: number; readonly drawings: number } | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	const record = value as Record<string, unknown>;
	if (typeof record.name !== 'string' || !Array.isArray(record.resources) || !Array.isArray(record.items) || !Array.isArray(record.connections)) {
		return undefined;
	}
	return { resources: record.resources.length, drawings: record.items.length };
}

/** Reads one stored sketch file; undefined when it is damaged or from an unknown version. */
export function parseSketchRecord(text: string, expectedId: string): SketchRecord | undefined {
	if (text.length > MAX_SKETCH_BYTES + 4096) {
		return undefined;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!parsed || typeof parsed !== 'object') {
		return undefined;
	}
	const value = parsed as Record<string, unknown>;
	const counts = describeSketchArchitecture(value.architecture);
	const name = cleanSketchName(value.name);
	if (
		value.version !== SKETCH_FORMAT_VERSION
		|| value.id !== expectedId
		|| !name
		|| !counts
		|| typeof value.createdAt !== 'number'
		|| typeof value.updatedAt !== 'number'
		|| (value.movedTo !== undefined && typeof value.movedTo !== 'string')
		|| (value.deletedAt !== undefined && typeof value.deletedAt !== 'number')
	) {
		return undefined;
	}
	return {
		version: SKETCH_FORMAT_VERSION,
		id: expectedId,
		name,
		createdAt: value.createdAt,
		updatedAt: value.updatedAt,
		resources: counts.resources,
		drawings: counts.drawings,
		...(typeof value.movedTo === 'string' ? { movedTo: cleanSketchName(value.movedTo) ?? 'a project' } : {}),
		...(typeof value.deletedAt === 'number' ? { deletedAt: value.deletedAt } : {}),
		architecture: value.architecture as Record<string, unknown>,
	};
}

export function summarizeSketch(record: SketchRecord): SketchSummary {
	const { version: _version, architecture: _architecture, ...summary } = record;
	return summary;
}

export type SketchSaveResult =
	| { readonly ok: true; readonly sketch: SketchSummary }
	| { readonly ok: false; readonly reason: 'tooLarge' | 'invalid' | 'full' | 'missing' | 'io' };

export class SketchStore {
	private readonly folder: string;
	private readonly now: () => number;
	/** One write at a time, so a slow write never lands after a newer one. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(globalStoragePath: string, now: () => number = Date.now, folder: 'sketches' | 'components' = 'sketches') {
		this.now = now;
		this.folder = join(globalStoragePath, folder);
	}

	private file(id: string): string {
		return join(this.folder, `${id}.json`);
	}

	private serial<T>(work: () => Promise<T>): Promise<T> {
		const next = this.queue.then(work, work);
		this.queue = next.catch(() => undefined);
		return next;
	}

	async load(id: string): Promise<SketchRecord | undefined> {
		if (!isSketchId(id)) {
			return undefined;
		}
		try {
			return parseSketchRecord(await readFile(this.file(id), 'utf8'), id);
		} catch {
			return undefined;
		}
	}

	/** Every readable sketch, newest first. Deleted ones only with `deleted`. */
	async list(options?: { readonly deleted?: boolean }): Promise<SketchSummary[]> {
		let names: string[];
		try {
			names = await readdir(this.folder);
		} catch {
			return [];
		}
		const out: SketchSummary[] = [];
		for (const name of names) {
			const id = name.endsWith('.json') ? name.slice(0, -5) : '';
			if (!isSketchId(id)) {
				continue;
			}
			const record = await this.load(id);
			if (record && (record.deletedAt !== undefined) === (options?.deleted === true)) {
				out.push(summarizeSketch(record));
			}
		}
		return out.sort((a, b) => b.updatedAt - a.updatedAt);
	}

	/** Creates a sketch (no id) or replaces the canvas of an existing one. */
	save(id: string | undefined, architecture: unknown, name?: string): Promise<SketchSaveResult> {
		return this.serial(async () => {
			const counts = describeSketchArchitecture(architecture);
			if (!counts) {
				return { ok: false, reason: 'invalid' } as const;
			}
			const now = this.now();
			let existing: SketchRecord | undefined;
			if (id !== undefined) {
				existing = await this.load(id);
				if (!existing) {
					return { ok: false, reason: 'missing' } as const;
				}
			} else if ((await this.countFiles()) >= MAX_SKETCHES) {
				return { ok: false, reason: 'full' } as const;
			}
			const record: SketchRecord = {
				version: SKETCH_FORMAT_VERSION,
				id: existing?.id ?? randomBytes(8).toString('hex'),
				name: cleanSketchName(name) ?? existing?.name ?? defaultSketchName(new Date(now)),
				createdAt: existing?.createdAt ?? now,
				updatedAt: now,
				resources: counts.resources,
				drawings: counts.drawings,
				// Drawing again in a sketch that went into a project, or one in Deleted, brings it back.
				architecture: architecture as Record<string, unknown>,
			};
			return this.write(record);
		});
	}

	rename(id: string, name: string): Promise<SketchSaveResult> {
		return this.update(id, record => {
			const clean = cleanSketchName(name);
			return clean ? { ...record, name: clean } : undefined;
		});
	}

	/** Moves a sketch to Deleted. */
	delete(id: string): Promise<SketchSaveResult> {
		return this.update(id, record => ({ ...record, deletedAt: this.now() }));
	}

	restore(id: string): Promise<SketchSaveResult> {
		return this.update(id, ({ deletedAt: _deletedAt, ...record }) => record);
	}

	/** Notes that the sketch now lives in a project; it stays listed with that note. */
	markMoved(id: string, projectName: string): Promise<SketchSaveResult> {
		return this.update(id, record => ({ ...record, movedTo: cleanSketchName(projectName) ?? 'a project' }));
	}

	/** Removes sketches deleted more than 30 days ago. Returns how many went. */
	purgeDeleted(): Promise<number> {
		return this.serial(async () => {
			const cutoff = this.now() - DELETED_SKETCH_LIFETIME_MS;
			let removed = 0;
			for (const sketch of await this.list({ deleted: true })) {
				if (sketch.deletedAt !== undefined && sketch.deletedAt <= cutoff) {
					await rm(this.file(sketch.id), { force: true });
					removed++;
				}
			}
			await this.removeStaleTemporaryFiles();
			return removed;
		});
	}

	private update(id: string, change: (record: SketchRecord) => SketchRecord | undefined): Promise<SketchSaveResult> {
		return this.serial(async () => {
			const record = await this.load(id);
			if (!record) {
				return { ok: false, reason: 'missing' } as const;
			}
			const next = change(record);
			return next ? this.write(next) : { ok: false, reason: 'invalid' } as const;
		});
	}

	private async write(record: SketchRecord): Promise<SketchSaveResult> {
		const text = JSON.stringify(record);
		if (text.length > MAX_SKETCH_BYTES) {
			return { ok: false, reason: 'tooLarge' };
		}
		try {
			await mkdir(this.folder, { recursive: true });
			const temporary = join(this.folder, `${record.id}.${randomBytes(4).toString('hex')}.tmp`);
			await writeFile(temporary, text, 'utf8');
			await rename(temporary, this.file(record.id));
			return { ok: true, sketch: summarizeSketch(record) };
		} catch {
			return { ok: false, reason: 'io' };
		}
	}

	private async countFiles(): Promise<number> {
		try {
			return (await readdir(this.folder)).filter(name => isSketchId(name.slice(0, -5)) && name.endsWith('.json')).length;
		} catch {
			return 0;
		}
	}

	/** A crash between write and rename leaves a `.tmp`; those older than an hour are removed. */
	private async removeStaleTemporaryFiles(): Promise<void> {
		let names: string[];
		try {
			names = await readdir(this.folder);
		} catch {
			return;
		}
		for (const name of names.filter(item => item.endsWith('.tmp'))) {
			try {
				const info = await stat(join(this.folder, name));
				if (this.now() - info.mtimeMs > 60 * 60 * 1000) {
					await rm(join(this.folder, name), { force: true });
				}
			} catch {
				// Another window removed it.
			}
		}
	}
}
