/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash, randomBytes } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { cleanSketchName, describeSketchArchitecture, MAX_SKETCH_BYTES } from './sketchStore.ts';

/**
 * A sketch as a file of its own (`.cfsketch`), to keep anywhere, send to someone or put in Git. It is
 * readable JSON with the whole canvas. The Studio leaves secret values out before it gets here.
 */
export const SKETCH_FILE_EXTENSION = '.cfsketch';
export const SKETCH_FILE_FORMAT = 'cloudforge.sketch';
export const SKETCH_FILE_VERSION = 1;

export interface SketchFile {
	readonly name: string;
	readonly architecture: Readonly<Record<string, unknown>>;
}

export type SketchFileProblem = 'missing' | 'changed' | 'invalid' | 'newer' | 'tooLarge' | 'io';

export function serializeSketchFile(sketch: SketchFile): string {
	return JSON.stringify({ format: SKETCH_FILE_FORMAT, version: SKETCH_FILE_VERSION, name: sketch.name, architecture: sketch.architecture }, null, 2) + '\n';
}

export function parseSketchFile(text: string, fallbackName: string): SketchFile | SketchFileProblem {
	let value: unknown;
	try {
		value = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return 'invalid';
	}
	const file = value as { format?: unknown; version?: unknown; name?: unknown; architecture?: unknown } | null;
	if (file?.format !== SKETCH_FILE_FORMAT || typeof file.version !== 'number') {
		return 'invalid';
	}
	if (file.version > SKETCH_FILE_VERSION) {
		return 'newer';
	}
	return describeSketchArchitecture(file.architecture)
		? { name: cleanSketchName(file.name) ?? cleanSketchName(fallbackName) ?? 'Sketch', architecture: file.architecture as Record<string, unknown> }
		: 'invalid';
}

/** "Shop.cfsketch" to "Shop". */
export function sketchNameOfFile(file: string): string {
	const name = basename(file.replace(/\\/g, '/'));
	return name.toLowerCase().endsWith(SKETCH_FILE_EXTENSION) ? name.slice(0, -SKETCH_FILE_EXTENSION.length) : name;
}

/** A file name Windows accepts: "Sketch, 8 Dec 20:41" becomes "Sketch, 8 Dec 20.41.cfsketch". */
export function sketchFileName(name: string): string {
	const clean = name.replace(/:/g, '.').replace(/[\u0000-\u001f<>"/\\|?*]/g, '-').replace(/[. ]+$/, '').trim();
	return (!clean || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean) ? 'Sketch' : clean) + SKETCH_FILE_EXTENSION;
}

export const hashSketchText = (text: string) => createHash('sha256').update(text).digest('hex');

export async function readSketchFile(file: string): Promise<{ readonly sketch: SketchFile; readonly hash: string } | SketchFileProblem> {
	try {
		if ((await stat(file)).size > MAX_SKETCH_BYTES * 2) {
			return 'tooLarge';
		}
		const text = await readFile(file, 'utf8');
		const sketch = parseSketchFile(text, sketchNameOfFile(file));
		return typeof sketch === 'string' ? sketch : { sketch, hash: hashSketchText(text) };
	} catch (error) {
		return (error as { code?: unknown }).code === 'ENOENT' ? 'missing' : 'io';
	}
}

/**
 * Writes a sketch file. With `expected`, the hash of what this canvas last read or wrote, a file that
 * something else changed or moved is left alone.
 */
export async function writeSketchFile(file: string, sketch: SketchFile, expected?: string): Promise<{ readonly hash: string } | SketchFileProblem> {
	const text = serializeSketchFile(sketch);
	const hash = hashSketchText(text);
	try {
		if (expected !== undefined) {
			const now = hashSketchText(await readFile(file, 'utf8'));
			if (now === hash) {
				return { hash };
			}
			if (now !== expected) {
				return 'changed';
			}
		}
		const temporary = join(dirname(file), `.${basename(file)}.${randomBytes(4).toString('hex')}.tmp`);
		try {
			await writeFile(temporary, text, 'utf8');
			await rename(temporary, file);
		} catch (error) {
			await rm(temporary, { force: true }).catch(() => undefined);
			throw error;
		}
		return { hash };
	} catch (error) {
		return expected !== undefined && (error as { code?: unknown }).code === 'ENOENT' ? 'missing' : 'io';
	}
}
