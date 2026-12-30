/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What is around one page: which pages link to it or only name it, each with the sentence it happens in, and its
// headings as a tree. No vscode imports, so the browser preview shows the same.

import type { PageSummary, ReadFile } from './pageLibrary.ts';
import { folderOf, linkPlaces, linkTo, listOf, nameOf, pageBodyStart, plainLine, propertyOf, readPageText, relativePath, textOnly, type PageHeading, type PageNames } from './pageModel.ts';
import { isDay } from './pageTypes.ts';

/** One line of a page, as it reads, with the part of it that matters. */
export interface PageLine {
	/** Counted from 0 in the whole file. */ readonly line: number; readonly text: string; /** From and to, in `text`. */ readonly mark: readonly [number, number];
	/** The same part in the line as it is written. */ readonly column: number; readonly words: string;
}
export interface LinkedPage { readonly page: PageSummary; readonly lines: readonly PageLine[]; /** The properties that hold the link. */ readonly properties: readonly string[] }
export interface PageAround { readonly from: readonly LinkedPage[]; readonly mentions: readonly LinkedPage[]; readonly to: readonly PageSummary[]; readonly missing: readonly string[]; readonly resources: readonly string[] }

const SHOWN = 150; const MAX_LINES = 20; const MAX_MENTIONS = 50;
function readable(raw: string, from: number, to: number): Pick<PageLine, 'text' | 'mark'> {
	// The part is wrapped in two signs that no page has, which come through everything that is taken away.
	const line = plainLine((raw.slice(0, from) + '\u0001' + raw.slice(from, to) + '\u0002' + raw.slice(to)).replace(/^[\s>]*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|\|\s*)?/, '').replace(/\s+/g, ' '));
	let start = line.indexOf('\u0001'); let end = line.indexOf('\u0002') - 1; let text = line.replace(/[\u0001\u0002]/g, ''); if (start < 0 || end < start) { return { text: text.slice(0, SHOWN), mark: [0, 0] }; }
	if (text.length > SHOWN && start > SHOWN / 2) { const space = text.indexOf(' ', start - SHOWN / 2); const cut = space >= 0 && space < start ? space + 1 : start; text = '…' + text.slice(cut); start += 1 - cut; end += 1 - cut; }
	return { text: text.length > SHOWN + 1 ? text.slice(0, Math.max(SHOWN, end)).trimEnd() + '…' : text, mark: [start, end] };
}
/** The lines that hold these places, one entry for each line. */
function linesAt(text: string, places: Iterable<{ readonly at: number; readonly length: number }>): PageLine[] {
	const lines = new Map<number, PageLine>(); let line = 0; let start = 0;
	for (const { at, length } of places) {
		for (let next = text.indexOf('\n', start); next >= 0 && next < at; next = text.indexOf('\n', start)) { line++; start = next + 1; } if (lines.has(line)) { continue; } if (lines.size >= MAX_LINES) { break; }
		const stop = text.indexOf('\n', at); const raw = text.slice(start, stop < 0 ? undefined : stop).replace(/\r$/, ''); const column = at - start; lines.set(line, { line, column, words: raw.slice(column, column + length), ...readable(raw, column, Math.min(raw.length, column + length)) });
	}
	return [...lines.values()];
}

/** Where a page links to another one. */
export function linksTo(file: ReadFile, to: string, names: PageNames): Omit<LinkedPage, 'page'> {
	const start = pageBodyStart(file.text); const places = linkPlaces(file.text.slice(start)).filter(({ link }) => names.find(link, file.path) === to).map(({ at, length }) => ({ at: start + at, length }));
	const properties = file.read.properties.filter(({ value }) => listOf(value).some(item => [...item.matchAll(/\[\[([^\][\n|#]+)[^\][\n]*\]\]/g)].some(match => names.find({ kind: 'page', target: match[1].trim(), wiki: true }, file.path) === to))).map(({ key }) => key);
	return { lines: linesAt(file.text, places), properties };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Pages that name this one without linking to it. Short names would match everywhere, so they are left out. */
export function mentionsOf(page: PageSummary, files: Iterable<ReadFile>, pages: readonly PageSummary[]): LinkedPage[] {
	const names = [...new Set([page.title, nameOf(page.path), ...listOf(propertyOf(page, 'aliases'))].map(name => name.trim()))].filter(name => name.length >= 4 && !isDay(name)).sort((a, b) => b.length - a.length); if (!names.length) { return []; }
	const match = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'giu'); const others = new Map(pages.filter(item => item.path !== page.path && !item.links.includes(page.path)).map(item => [item.path, item])); const found: LinkedPage[] = [];
	for (const file of files) {
		const other = others.get(file.path); if (!other || file.text.search(match) < 0) { continue; } const start = pageBodyStart(file.text);
		const lines = linesAt(file.text, [...textOnly(file.text.slice(start)).matchAll(match)].map(item => ({ at: start + item.index, length: item[0].length }))); if (lines.length) { found.push({ page: other, lines, properties: [] }); } if (found.length >= MAX_MENTIONS) { break; }
	}
	return found;
}

export function pageAround(page: PageSummary, files: ReadonlyMap<string, ReadFile>, pages: readonly PageSummary[], names: PageNames): PageAround {
	const from = pages.filter(item => item.links.includes(page.path)).map((item): LinkedPage => { const file = files.get(item.path); return { page: item, ...(file ? linksTo(file, page.path, names) : { lines: [], properties: [] }) }; });
	const links = new Set(page.links); return { from, mentions: mentionsOf(page, files.values(), pages), to: pages.filter(item => links.has(item.path)), missing: page.missing, resources: page.resources };
}

/** The text with a name turned into a link to that page. Nothing changes when the name is no longer in its place. */
export function withMention(text: string, path: string, { line, column, words }: Pick<PageLine, 'line' | 'column' | 'words'>, to: string, names: PageNames): string {
	const lines = text.split('\n'); const raw = lines[line]; if (!words || raw?.slice(column, column + words.length) !== words) { return text; }
	const short = nameOf(to); const name = names.find({ kind: 'page', target: short, wiki: true }, path) === to ? short : to.replace(/\.[^./]+$/, '');
	// A bar would start a new column in a table, and brackets would end a wiki link.
	const link = /^\s*\|/.test(raw) || /[\][|]/.test(words + name) ? `[${words.replace(/[\][]/g, '\\$&')}](${linkTo(relativePath(folderOf(path), to))})` : words === name ? `[[${name}]]` : `[[${name}|${words}]]`;
	lines[line] = raw.slice(0, column) + link + raw.slice(column + words.length); return lines.join('\n');
}

export interface HeadingNode extends PageHeading { /** Counted from 0 over all headings of the page. */ readonly index: number; readonly parent?: HeadingNode; readonly children: HeadingNode[] }
/** Headings below the heading they belong to. A page that skips a level still gives a sensible tree. */
export function headingTree(headings: readonly PageHeading[]): { readonly top: readonly HeadingNode[]; readonly all: readonly HeadingNode[] } {
	const top: HeadingNode[] = []; const all: HeadingNode[] = []; const open: HeadingNode[] = [];
	headings.forEach((heading, index) => { while (open.length && open.at(-1)!.level >= heading.level) { open.pop(); } const parent = open.at(-1); const node: HeadingNode = { ...heading, index, children: [], ...(parent ? { parent } : {}) }; (parent?.children ?? top).push(node); all.push(node); open.push(node); }); return { top, all };
}
const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
/** The part of a page below one heading, up to the next one that is not smaller. All of it when there is no such heading. */
export function partOf(text: string, wanted: string): string {
	const { headings } = readPageText(text); const at = wanted ? headingIndex(headings, wanted) : -1; if (at < 0) { return text; } const { level, line } = headings[at]; const end = headings.find((heading, index) => index > at && heading.level <= level); return text.split('\n').slice(line, end?.line).join('\n').trim();
}
/** The heading a link such as `[[Page#Roll back]]` or `page.md#roll-back` means, or -1. */
export const headingIndex = (headings: readonly Pick<PageHeading, 'text'>[], wanted: string): number => { const name = slug(wanted.slice(wanted.lastIndexOf('#') + 1)); return name ? headings.findIndex(heading => slug(heading.text) === name) : -1; };
