/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The canvas layout as a project file. Studio keeps the layout in this computer's workspace storage;
// a shared project also needs it beside the Terraform, in `<architecture>/.cloudforge/canvas.json`,
// or the next person would open the right resources in the wrong places. Pure: no `vscode` import.

import { createHash } from 'node:crypto';

export const LAYOUT_FOLDER = '.cloudforge';
export const LAYOUT_FILE = 'canvas.json';
const FORMAT = 'cloudforge.canvas';
const FORMAT_VERSION = 1;
export const MAX_LAYOUT_BYTES = 4 * 1024 * 1024;

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Same content, same text: sorted keys, one value per line, so Git shows and merges small changes. */
function sorted(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map(sorted);
	}
	return isRecord(value) ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, sorted(value[key])])) : value;
}

/** What people typed. It stays as written, even when a note reads `node-7`. */
const WORDS: ReadonlySet<string> = new Set(['text', 'title', 'label', 'note', 'name']);

/**
 * Resource ids (`node-7`) are numbered by position, so adding one resource renumbers the rest. The
 * file names resources by Terraform address instead: people on other computers get the same names,
 * and Git sees one moved resource rather than a rewritten file. Studio follows addresses on load.
 */
export function portableLayout(layout: Json): Json {
	const addresses = isRecord(layout.addresses) ? layout.addresses : {};
	const names = new Map(Object.entries(addresses).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
	const rename = (value: unknown, field?: string): unknown => {
		if (field !== undefined && WORDS.has(field)) {
			return value;
		}
		if (typeof value === 'string') {
			return names.get(value) ?? value;
		}
		if (Array.isArray(value)) {
			return value.map(item => rename(item));
		}
		return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [names.get(key) ?? key, rename(item, key)])) : value;
	};
	return sorted(rename(layout)) as Json;
}

export function layoutFileText(layout: Json): string {
	return `${JSON.stringify({ format: FORMAT, formatVersion: FORMAT_VERSION, layout: portableLayout(layout) }, null, '\t')}\n`;
}

/** The layout in a file, or `undefined` for a damaged, conflicted or newer-format file. */
export function parseLayoutFile(text: string): Json | undefined {
	if (text.length > MAX_LAYOUT_BYTES) {
		return undefined;
	}
	try {
		const value: unknown = JSON.parse(text);
		return isRecord(value) && value.format === FORMAT && value.formatVersion === FORMAT_VERSION && isRecord(value.layout) ? value.layout : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Whether two layouts are the same arrangement. How someone looks at the technical graph (lens, zoom,
 * spacing) is their own choice, so only its pinned resources count, and an empty part equals a missing one.
 */
export function layoutHash(layout: Json): string {
	const { graph, ...rest } = portableLayout(layout);
	const parts = { ...rest, pins: isRecord(graph) ? graph.pins : undefined };
	const filled = Object.entries(parts).filter(([, value]) => isRecord(value) || Array.isArray(value) ? Object.keys(value).length > 0 : value !== undefined);
	return createHash('sha256').update(JSON.stringify(filled)).digest('hex');
}

export type LayoutAction = 'none' | 'write' | 'apply' | 'ask';

/**
 * What to do with the layout on this computer and the one in the project file. `last` is the file's
 * hash when the two last agreed, so a change on one side only never needs a question.
 */
export function layoutAction(here: string | undefined, file: string | undefined, last: string | undefined): LayoutAction {
	if (here === file) {
		return 'none';
	}
	if (file === undefined) {
		return 'write';
	}
	if (here === undefined) {
		return 'apply';
	}
	if (last === file) {
		return 'write';
	}
	return last === here ? 'apply' : 'ask';
}
