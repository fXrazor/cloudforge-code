/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A page file is somebody's own text. Writing it back as the page editor would write it changes bullets, line
// breaks and tables all over the file. So only the blocks that changed are written anew; the rest stays as it was.

import { fromEditorLinks, toEditorLinks } from '../../../src/documents/pageModel.ts';
import { readPage, writePage, type Block } from '../markdownBlocks.ts';
import { pageDocument, pageMarkdown } from '../pageEditor/pageSchema.ts';

interface Part { readonly written: string; readonly from: number; readonly to: number }

/** The blocks of a page with the lines each one takes up. */
function partsOf(text: string): Part[] {
	const spans: { from: number; to: number; blocks: Block[] }[] = []; readPage(text, 0, (blocks, from, to) => { spans.push({ from, to, blocks: [...blocks] }); });
	return spans.map(({ from, to, blocks }) => ({ written: writePage(blocks), from, to }));
}

/** Pairs of the same block before and after, in order. */
function sameParts(before: readonly Part[], after: readonly Part[]): [number, number][] {
	const same = (a: number, b: number) => before[a].written === after[b].written; const out: [number, number][] = [];
	let start = 0; while (start < before.length && start < after.length && same(start, start)) { out.push([start, start]); start++; }
	let end = 0; while (end < before.length - start && end < after.length - start && same(before.length - 1 - end, after.length - 1 - end)) { end++; }
	const rows = before.length - start - end; const columns = after.length - start - end;
	if (rows && columns && rows * columns <= 4_000_000) {
		const longest = Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1));
		for (let a = rows - 1; a >= 0; a--) { for (let b = columns - 1; b >= 0; b--) { longest[a][b] = same(start + a, start + b) ? longest[a + 1][b + 1] + 1 : Math.max(longest[a + 1][b], longest[a][b + 1]); } }
		for (let a = 0, b = 0; a < rows && b < columns;) { if (same(start + a, start + b)) { out.push([start + a++, start + b++]); } else if (longest[a + 1][b] >= longest[a][b + 1]) { a++; } else { b++; } }
	}
	for (let at = end; at > 0; at--) { out.push([before.length - at, after.length - at]); }
	return out;
}

/** What the page editor makes of a page before anybody types. */
const shownAs = (text: string) => pageMarkdown(pageDocument(text));

/** The file's own Markdown after an edit: `edited` is what the page editor holds, `source` what the file held. */
export function keepSource(source: string, edited: string): string {
	const shown = toEditorLinks(source); const first = shownAs(shown); if (edited === first) { return source; }
	const own = source.split('\n'); const held = partsOf(shown); const before = partsOf(first); const after = partsOf(edited); const next = edited.split('\n');
	// Links are changed within their line only. If that ever fails, the page is written as the editor has it.
	if (shown.split('\n').length !== own.length) { return fromEditorLinks(edited); }
	// Most blocks of the file are one block in the editor. Where that is not so, the ones in between go together.
	const groups: { from: number; to: number; first: number; last: number }[] = []; let a = 0; let b = 0;
	for (const [x, y] of [...sameParts(held, before), [held.length, before.length]]) {
		if (x > a && y > b) { groups.push({ from: held[a].from, to: held[x - 1].to, first: b, last: y - 1 }); } else if (y > b && groups.length) { groups[groups.length - 1].last = y - 1; }
		if (x < held.length) { groups.push({ from: held[x].from, to: held[x].to, first: y, last: y }); } a = x + 1; b = y + 1;
	}
	const kept = new Map(sameParts(before, after).map(([x, y]) => [x, y])); const at = new Map<number, number>();
	groups.forEach((group, index) => { const start = kept.get(group.first); if (start === undefined) { return; } for (let part = group.first; part <= group.last; part++) { if (kept.get(part) !== start + part - group.first) { return; } } at.set(start, index); });
	let out = ''; let last = -2;
	for (let index = 0; index < after.length;) {
		const found = at.get(index); const group = found === undefined ? undefined : groups[found]; const lines = group ? own.slice(group.from, group.to).join('\n') : fromEditorLinks(next.slice(after[index].from, after[index].to).join('\n'));
		// What stood between two blocks that are both still there, such as a comment or an extra empty line, stays.
		if (group && found === last + 1 && index) { const past = groups[last]; out += /\n*$/.exec(own.slice(past.from, past.to).join('\n'))![0] + own.slice(past.to, group.from).map(line => '\n' + line).join('') + '\n'; }
		else if (index) { out += '\n\n'; } else if (group && found === 0) { out += own.slice(0, group.from).map(line => line + '\n').join(''); }
		out += lines.replace(/\n+$/, ''); last = found ?? -2; index += group ? group.last - group.first + 1 : 1;
	}
	return out + (groups.length && last === groups.length - 1 ? own.slice(groups[last].to).map(line => '\n' + line).join('').trimEnd() : '');
}
