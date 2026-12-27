/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What the Restore Center shows about one change: its lines, its canvas and the resources stored in
// it. Zero vscode imports.

import { isSensitiveProperty } from '../canvas/sensitiveNames.ts';
import { scanTerraformBlocks } from '../templates/hclScan.ts';
import { blockAddress } from './bringBack.ts';
import { stableStringify, type RevisionSummary } from './revisionModel.ts';

export interface DiffLine {
	readonly kind: 'same' | 'added' | 'removed';
	readonly text: string;
	/** 1-based line numbers; a removed line has only `before`, an added one only `after`. */
	readonly before?: number;
	readonly after?: number;
}

export interface FileLines {
	readonly hunks: readonly { readonly lines: readonly DiffLine[] }[];
	readonly added: number;
	readonly removed: number;
	/** More changed lines than are listed here. */
	readonly cut: boolean;
}

const CONTEXT = 2;
const MAX_LINES = 400;
/** Beyond this many differing lines the changed part is listed as removed, then added. */
const MAX_EDITS = 1500;

const HIDDEN = '•••';

/**
 * The lines as they are listed here: values that look like secrets are hidden, also the default of a secret
 * variable and a value over several lines. The file itself and the diff editor still show them.
 */
function listed(lines: readonly string[]): string[] {
	let secretVariable = false, until: string | undefined;
	return lines.map(line => {
		if (until !== undefined) {
			const ends = line.trim() === until;
			until = ends ? undefined : until;
			return ends ? line : HIDDEN;
		}
		const variable = /^\s*variable\s+"([^"]+)"/.exec(line);
		if (variable || /^\S/.test(line)) {
			secretVariable = !!variable && isSensitiveProperty(variable[1]);
		}
		const name = /^\s*"?([\w.-]+)"?\s*[=:]\s*/.exec(line);
		if (!name || !(isSensitiveProperty(name[1]) || (secretVariable && name[1] === 'default'))) {
			return line;
		}
		const value = line.slice(name[0].length);
		until = /<<[-~]?\s*"?(\w+)"?\s*$/.exec(value)?.[1];
		return until === undefined && value.includes('"') ? `${name[0]}"${HIDDEN}"` : line;
	});
}

/** Myers: the shortest list of kept, removed and added lines. Undefined when the two differ too much. */
function shortestEdit(before: readonly string[], after: readonly string[]): DiffLine['kind'][] | undefined {
	const n = before.length, m = after.length, max = Math.min(n + m, MAX_EDITS);
	const furthest = new Int32Array(2 * max + 2);
	const trace: Int32Array[] = [];
	for (let edits = 0; edits <= max; edits++) {
		trace.push(furthest.slice(max - edits, max + edits + 2));
		for (let k = -edits; k <= edits; k += 2) {
			const down = k === -edits || (k !== edits && furthest[max + k - 1] < furthest[max + k + 1]);
			let x = down ? furthest[max + k + 1] : furthest[max + k - 1] + 1;
			let y = x - k;
			while (x < n && y < m && before[x] === after[y]) {
				x++;
				y++;
			}
			furthest[max + k] = x;
			if (x >= n && y >= m) {
				const kinds: DiffLine['kind'][] = [];
				for (let step = edits; step > 0; step--) {
					const row = trace[step], at = (key: number) => row[key + step];
					const diagonal = x - y;
					const cameDown = diagonal === -step || (diagonal !== step && at(diagonal - 1) < at(diagonal + 1));
					const previous = cameDown ? diagonal + 1 : diagonal - 1;
					const fromX = at(previous), fromY = fromX - previous;
					while (x > fromX && y > fromY) {
						kinds.push('same');
						x--;
						y--;
					}
					kinds.push(cameDown ? 'added' : 'removed');
					x = fromX;
					y = fromY;
				}
				while (x-- > 0) {
					kinds.push('same');
				}
				return kinds.reverse();
			}
		}
	}
	return undefined;
}

const linesOf = (text: string): string[] => {
	const lines = text.split(/\r\n|\n|\r/);
	if (lines[lines.length - 1] === '') {
		lines.pop();
	}
	return lines;
};

/** The changed lines of one file with a little around each change. */
export function describeFileLines(before: string, after: string): FileLines {
	const left = linesOf(before), right = linesOf(after);
	let start = 0;
	while (start < left.length && start < right.length && left[start] === right[start]) {
		start++;
	}
	let endLeft = left.length, endRight = right.length;
	while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) {
		endLeft--;
		endRight--;
	}
	const kinds = shortestEdit(left.slice(start, endLeft), right.slice(start, endRight))
		?? [...Array<DiffLine['kind']>(endLeft - start).fill('removed'), ...Array<DiffLine['kind']>(endRight - start).fill('added')];
	const from = Math.max(0, start - CONTEXT), to = Math.min(left.length, endLeft + CONTEXT);
	const shownLeft = listed(left), shownRight = listed(right);
	const all: DiffLine[] = [];
	let i = from, j = from;
	const push = (kind: DiffLine['kind']) => {
		all.push(kind === 'same' ? { kind, text: shownLeft[i], before: ++i, after: ++j }
			: kind === 'removed' ? { kind, text: shownLeft[i], before: ++i }
				: { kind, text: shownRight[j], after: ++j });
	};
	for (let line = from; line < start; line++) {
		push('same');
	}
	kinds.forEach(push);
	for (let line = endLeft; line < to; line++) {
		push('same');
	}
	const near = new Uint8Array(all.length);
	all.forEach((line, index) => {
		if (line.kind !== 'same') {
			near.fill(1, Math.max(0, index - CONTEXT), index + CONTEXT + 1);
		}
	});
	const hunks: { lines: DiffLine[] }[] = [];
	let count = 0;
	for (let index = 0; index < all.length && count < MAX_LINES; index++) {
		if (near[index]) {
			if (!index || !near[index - 1]) {
				hunks.push({ lines: [] });
			}
			hunks[hunks.length - 1].lines.push(all[index]);
			count++;
		}
	}
	return {
		hunks,
		added: all.filter(line => line.kind === 'added').length,
		removed: all.filter(line => line.kind === 'removed').length,
		cut: near.reduce((sum, value) => sum + value, 0) > count,
	};
}

export interface CanvasMapBox {
	/** The resource address, or its canvas id when the document does not know it. */
	readonly name: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly container: boolean;
	readonly state: 'same' | 'moved' | 'resized' | 'restyled' | 'added' | 'removed';
	readonly fromX?: number;
	readonly fromY?: number;
}

export interface CanvasMap {
	readonly boxes: readonly CanvasMapBox[];
	readonly frames: readonly { readonly title: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }[];
	readonly drawingsChanged: boolean;
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const number = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined;
const read = (document: string | undefined): Json => {
	try {
		const value: unknown = document ? JSON.parse(document) : undefined;
		return isRecord(value) ? value : {};
	} catch {
		return {};
	}
};

const CARD = { width: 160, height: 64 };
const MAX_BOXES = 2000;

interface Placed {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly container: boolean;
	readonly look: string;
}

/** Every placed resource by address, so an element id that was numbered again still matches itself. */
function placed(document: Json, view: 'visual' | 'technical' = 'visual'): Map<string, Placed> {
	const views = isRecord(document.nodePositions) ? document.nodePositions : {};
	const positions = isRecord(views[view]) ? views[view] : view === 'visual' ? Object.values(views).find(isRecord) ?? {} : {};
	const addresses = isRecord(document.addresses) ? document.addresses : {};
	const appearance = isRecord(document.appearance) ? document.appearance : {};
	const result = new Map<string, Placed>();
	for (const [key, point] of Object.entries(positions)) {
		const x = isRecord(point) ? number(point.x) : undefined, y = isRecord(point) ? number(point.y) : undefined;
		if (x === undefined || y === undefined || result.size >= MAX_BOXES) {
			continue;
		}
		const name = typeof addresses[key] === 'string' ? addresses[key] : key;
		const own = appearance[key] ?? appearance[name];
		const { containerSize, ...look } = isRecord(own) ? own : {} as Json;
		const size = isRecord(containerSize) ? { width: number(containerSize.width), height: number(containerSize.height) } : undefined;
		const container = !!size?.width && !!size.height;
		result.set(name, { x, y, width: size?.width || CARD.width, height: size?.height || CARD.height, container, look: stableStringify(look) });
	}
	return result;
}

/** Two canvas documents laid over each other: what stayed, moved, came and went. */
export function mapCanvasChange(before: string | undefined, after: string | undefined): CanvasMap {
	const old = read(before), now = read(after);
	const left = placed(old), right = placed(now);
	const boxes: CanvasMapBox[] = [];
	for (const [name, { look, ...box }] of right) {
		const from = left.get(name);
		const moved = !!from && (from.x !== box.x || from.y !== box.y);
		const state = !from ? 'added' : moved ? 'moved' : from.width !== box.width || from.height !== box.height ? 'resized' : from.look !== look ? 'restyled' : 'same';
		boxes.push({ name, ...box, state, ...(moved ? { fromX: from.x, fromY: from.y } : {}) });
	}
	for (const [name, { look: _look, ...box }] of left) {
		if (!right.has(name)) {
			boxes.push({ name, ...box, state: 'removed' });
		}
	}
	// Large containers first, so what is inside them is drawn on top.
	boxes.sort((a, b) => b.width * b.height - a.width * a.height);
	const drawings = (document: Json) => stableStringify([document.frames ?? [], document.annotations ?? [], document.board ?? null]);
	const frames = (Array.isArray(now.frames) ? now.frames : []).slice(0, 200).flatMap(frame => {
		const [x, y, width, height] = isRecord(frame) ? [frame.x, frame.y, frame.width, frame.height].map(number) : [];
		return x === undefined || y === undefined || !width || !height ? [] : [{ title: String((frame as Json).title ?? '').slice(0, 80), x, y, width, height }];
	});
	return { boxes, frames, drawingsChanged: drawings(old) !== drawings(now) };
}

export interface LayoutWords {
	/** One short line for a list, such as "Moved 3 resources: a, b and 1 more". */
	readonly label: string;
	/** Every kind of change, when there is more than one. */
	readonly description?: string;
	/** False when only the view differs (a graph lens, a folded group, a hidden layer) or nothing at all. */
	readonly design: boolean;
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

function listNames(names: readonly string[], one: string): string {
	// An element without an address only has a generated id, which says nothing to a person.
	const readable = names.filter(name => /^[\w-]+\.[\w.\-[\]"]+$/.test(name));
	if (!readable.length) {
		return plural(names.length, one);
	}
	if (names.length === 1) {
		return readable[0];
	}
	const rest = names.length - Math.min(2, readable.length);
	return `${plural(names.length, one)}: ${readable.slice(0, 2).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

/** The container everything else that moved sits in, when all of it moved by the same distance. */
function movedTogether(moved: readonly CanvasMapBox[]): CanvasMapBox | undefined {
	const outer = moved.filter(box => box.container).sort((a, b) => b.width * b.height - a.width * a.height)[0];
	const by = (box: CanvasMapBox) => `${box.x - box.fromX!} ${box.y - box.fromY!}`;
	return outer && moved.length > 1 && moved.every(box => by(box) === by(outer)
		&& box.x >= outer.x && box.y >= outer.y && box.x <= outer.x + outer.width && box.y <= outer.y + outer.height) ? outer : undefined;
}

/** Added, removed and changed entries of a list whose entries have ids. */
function listChanges(before: unknown, after: unknown): { added: number; removed: number; changed: number } {
	const byId = (value: unknown) => new Map((Array.isArray(value) ? value : []).map((item, index) => [isRecord(item) && typeof item.id === 'string' ? item.id : String(index), stableStringify(item)]));
	const old = byId(before), now = byId(after);
	return {
		added: [...now.keys()].filter(id => !old.has(id)).length,
		removed: [...old.keys()].filter(id => !now.has(id)).length,
		changed: [...now].filter(([id, text]) => old.has(id) && old.get(id) !== text).length,
	};
}

/** What one layout change did, in words. */
export function describeLayoutChange(before: string | undefined, after: string | undefined): LayoutWords {
	const old = read(before), now = read(after);
	const { boxes } = mapCanvasChange(before, after);
	const of = (state: CanvasMapBox['state']) => boxes.filter(box => box.state === state);
	const parts: string[] = [];
	const names = (list: readonly CanvasMapBox[]) => listNames(list.map(box => box.name), 'resource');
	const [moved, resized, restyled, added, removed] = (['moved', 'resized', 'restyled', 'added', 'removed'] as const).map(of);
	const together = movedTogether(moved);
	if (added.length) {
		parts.push(`Placed ${names(added)}`);
	}
	if (removed.length) {
		parts.push(`Took ${names(removed)} off the canvas`);
	}
	if (together) {
		parts.push(`Moved ${names([together])} with ${plural(moved.length - 1, 'resource')} in it`);
	} else if (moved.length >= 6 && moved.length >= boxes.length * .8) {
		parts.push(`Rearranged the canvas: ${plural(moved.length, 'resource')} moved`);
	} else if (moved.length) {
		parts.push(`Moved ${names(moved)}`);
	}
	if (resized.length) {
		parts.push(`Resized ${names(resized)}`);
	}
	if (restyled.length) {
		parts.push(`Changed the look or notes of ${names(restyled)}`);
	}
	const oldBoard = isRecord(old.board) ? old.board : {}, board = isRecord(now.board) ? now.board : {};
	for (const [one, left, right] of [
		['frame', old.frames, now.frames],
		['note', old.annotations, now.annotations],
		['drawing', oldBoard.items, board.items],
		['line', oldBoard.connections, board.connections],
		['group', oldBoard.groups, board.groups],
		['saved view', oldBoard.views, board.views],
	] as const) {
		const count = listChanges(left, right);
		for (const [word, amount] of [['Added', count.added], ['Removed', count.removed], ['Changed', count.changed]] as const) {
			if (amount) {
				parts.push(`${word} ${plural(amount, one)}`);
			}
		}
	}
	if (stableStringify(oldBoard.dependencyStyles ?? {}) !== stableStringify(board.dependencyStyles ?? {})) {
		parts.push('Changed the look of the dependency lines');
	}
	if (stableStringify(oldBoard.layerOrder ?? []) !== stableStringify(board.layerOrder ?? [])) {
		parts.push('Changed what is in front');
	}
	const technical = placed(old, 'technical'), pins = (document: Json) => isRecord(document.graph) ? stableStringify(document.graph.pins ?? {}) : '{}';
	const rearranged = [...placed(now, 'technical')].filter(([name, box]) => {
		const from = technical.get(name);
		return !!from && (from.x !== box.x || from.y !== box.y);
	}).length;
	if (rearranged || pins(old) !== pins(now)) {
		parts.push(rearranged ? `Moved ${plural(rearranged, 'resource')} in the Technical Graph` : 'Moved resources in the Technical Graph');
	}
	if (parts.length) {
		const [first, ...rest] = parts;
		const more = rest.length ? ` and ${plural(rest.length, 'other change')}` : '';
		return { label: `${first.slice(0, 158 - more.length)}${more}`, design: true, ...(rest.length ? { description: parts.join('. ').slice(0, 600) } : {}) };
	}
	const view = ['graph', 'collapsedGroups', 'hiddenLayers'].some(key => stableStringify(old[key] ?? null) !== stableStringify(now[key] ?? null));
	return { label: view ? 'Changed how the canvas is shown, nothing moved' : 'Saved the canvas again, nothing moved', design: false };
}

export interface StoredBlock {
	readonly address: string;
	readonly file: string;
	/** This block compared with the files on disk: 'gone' is not declared there any more. */
	readonly now: 'same' | 'different' | 'gone';
}

const plain = (text: string): string => text.replace(/\r\n/g, '\n');

/** Everything declared in one revision's files, and how each differs from the files on disk. */
export function storedBlocks(then: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): readonly StoredBlock[] {
	const current = new Map<string, string>();
	const each = (files: ReadonlyMap<string, string>, visit: (address: string, body: string, file: string) => void) => {
		for (const [name, text] of files) {
			if (/\.json$/i.test(name)) {
				continue;
			}
			for (const block of scanTerraformBlocks(text, name)) {
				const address = blockAddress(block);
				if (address) {
					visit(address, plain(text.slice(block.start, block.end)), name);
				}
			}
		}
	};
	each(now, (address, body) => current.set(address, body));
	const result: StoredBlock[] = [];
	each(then, (address, body, file) => {
		const today = current.get(address);
		result.push({ address, file, now: today === undefined ? 'gone' : today === body ? 'same' : 'different' });
	});
	return result.sort((a, b) => a.address.localeCompare(b.address));
}

/** The ids of the revisions that touched one resource, followed back through its renames. `revisions` is newest first. */
export function resourceTrail(revisions: readonly RevisionSummary[], address: string): readonly string[] {
	const names = new Set([address]);
	return revisions.filter(revision => {
		const touched = revision.resources.filter(change => names.has(change.address) || (!!change.from && names.has(change.from)));
		for (const change of touched) {
			if (change.from) {
				names.add(change.from);
			}
		}
		return touched.length > 0;
	}).map(revision => revision.id);
}
