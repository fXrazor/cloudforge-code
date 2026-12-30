/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Project documents: ordinary Markdown files with properties at the top, linked to each other and to the
// resources of an architecture. This file reads and changes their text. It never writes a file, keeps every
// line it does not understand, and has no vscode imports.

export type PropertyValue = string | number | boolean | readonly string[];
/** `value` is missing for YAML that is richer than one value or a list; it is kept as written and not edited here. */
export interface PageProperty { readonly key: string; readonly value?: PropertyValue }
export interface PageTask { /** Counted from 0 in the whole file. */ readonly line: number; readonly text: string; readonly done: boolean }
export interface PageLink { readonly kind: 'page' | 'resource'; /** A page: what was written, without label and heading. A resource: its Terraform address. */ readonly target: string; readonly wiki?: boolean }
/** `line` is counted from 0 in the whole file. */
export interface PageHeading { readonly level: number; readonly text: string; readonly line: number }
export interface PageText {
	readonly properties: readonly PageProperty[]; readonly tags: readonly string[]; readonly links: readonly PageLink[]; readonly tasks: readonly PageTask[];
	readonly headings: readonly PageHeading[]; readonly words: number;
}

export const MAX_PAGE_CHARS = 1_000_000;
const KEY = /^([\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,59}):(?:[ \t]+(.*))?$/u;

interface Entry { readonly key: string; readonly value?: PropertyValue; readonly from: number; readonly to: number }
interface Front { /** Where the first property starts. */ readonly open: number; /** Where the closing line starts. */ readonly close: number; /** Where the page itself starts. */ readonly body: number; readonly entries: readonly Entry[] }

const newline = (text: string) => /\r\n/.test(text) ? '\r\n' : '\n';

function scalar(raw: string): PropertyValue | undefined {
	const text = raw.trim();
	if (text[0] === '"') { try { const value: unknown = JSON.parse(text); return typeof value === 'string' ? value : undefined; } catch { return undefined; } }
	if (text[0] === '\'') { return /^'(?:[^']|'')*'$/.test(text) ? text.slice(1, -1).replace(/''/g, '\'') : undefined; }
	if (/^(?:true|false)$/i.test(text)) { return text.toLowerCase() === 'true'; }
	if (/^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(text)) { return Number(text); }
	if (/^(?:~|null)?$/i.test(text)) { return ''; }
	return /^[|>&*!%@`{[]/.test(text) || /:\s|\s#/.test(text) ? undefined : text;
}
function flowList(raw: string): readonly string[] | undefined {
	const inner = /^\[(.*)\]$/.exec(raw.trim())?.[1]; if (inner === undefined || /^\[/.test(raw.trim().slice(1)) || /[{}]/.test(inner)) { return undefined; }
	const parts = inner.match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)/g) ?? []; const values = parts.map(part => part.trim()).filter(Boolean).map(scalar);
	return values.every(value => value !== undefined) ? values.map(String) : undefined;
}

function readFront(text: string): Front | undefined {
	const start = /^\uFEFF?---[ \t]*\r?\n/.exec(text); if (!start) { return undefined; }
	const entries: Entry[] = []; const open = start[0].length; let at = open;
	while (at < text.length) {
		const end = text.indexOf('\n', at); const next = end < 0 ? text.length : end + 1; const line = text.slice(at, end < 0 ? text.length : end).replace(/\r$/, '');
		if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) { return { open, close: at, body: next, entries }; }
		const match = KEY.exec(line);
		if (!match) { if (line.trim() && !/^\s*#/.test(line)) { return undefined; } at = next; continue; }
		// Lines below that are indented, or items of a list, belong to this property.
		let to = next; const below: string[] = [];
		while (to < text.length) { const stop = text.indexOf('\n', to); const more = text.slice(to, stop < 0 ? text.length : stop).replace(/\r$/, ''); if (!/^(?:[ \t]+\S|- |-$)/.test(more) || /^---/.test(more)) { break; } below.push(more); to = stop < 0 ? text.length : stop + 1; }
		const raw = match[2] ?? ''; const items = below.map(item => /^\s*-(?:\s+(.*))?$/.exec(item)).map(item => item ? scalar(item[1] ?? '') : undefined);
		const value = below.length ? !raw.trim() && items.every(item => item !== undefined) ? items.map(String) : undefined : flowList(raw) ?? scalar(raw);
		entries.push({ key: match[1].trim(), ...(value === undefined ? {} : { value }), from: at, to }); at = to;
	}
	return undefined;
}

/** Where the page itself starts, below its properties. */
export const pageBodyStart = (text: string) => readFront(text)?.body ?? 0;
export const readProperties = (text: string): PageProperty[] => (readFront(text)?.entries ?? []).map(({ key, value }) => ({ key, ...(value === undefined ? {} : { value }) }));

// Some YAML readers take 1e2 for a number, and the number of a note can look like that.
const plainScalar = (value: string) => !/^\d+e\d+$/i.test(value) && /^[\p{L}\p{N}_/][^\r\n]*$/u.test(value) && !/:(?:\s|$)|\s#|\s$/.test(value) && typeof scalar(value) === 'string';
const written = (value: string | number | boolean) => typeof value !== 'string' ? String(value) : value && plainScalar(value) ? value : JSON.stringify(value);

/** The text with one property set, or removed when `value` is undefined. Every other line stays as it was. */
export function withProperty(text: string, key: string, value: PropertyValue | undefined): string {
	if (!KEY.test(key + ':')) { return text; }
	const line = newline(text); const front = readFront(text); const entry = front?.entries.find(item => item.key.toLowerCase() === key.toLowerCase());
	const lines = value === undefined ? '' : Array.isArray(value) ? value.length ? key + ':' + line + value.map(item => '  - ' + written(item)).join(line) + line : key + ': []' + line : key + ': ' + written(value as string | number | boolean) + line;
	if (entry) { return text.slice(0, entry.from) + lines + text.slice(entry.to); }
	if (!lines) { return text; }
	if (front) { return text.slice(0, front.close) + lines + text.slice(front.close); }
	return '---' + line + lines + '---' + line + (text.trim() ? line + text.replace(/^\uFEFF/, '') : '');
}

export function withBody(text: string, body: string): string {
	const start = pageBodyStart(text); const line = newline(text); const page = body.replace(/\r?\n/g, line).trimEnd();
	return text.slice(0, start) + (start && page ? line : '') + page + (page ? line : '');
}
export const pageBody = (text: string) => text.slice(pageBodyStart(text)).replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd();

// --- Links ---------------------------------------------------------------------------------------------------

/** Code, wiki links, then Markdown links and pictures. Code is matched so that nothing inside it counts. */
const PARTS = /(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[ \t]*$|(?![\s\S])))|(`+)(?!`)[^\n]*?[^`]\3(?!`)|(!?)\[\[([^\][\n|]+)(?:\|([^\][\n]+))?\]\]|(!?)\[((?:\\.|[^\]\\\n])*)\]\((<[^>\n]+>|(?:[^\s()]|\([^\s()]*\))+)((?:\s+"[^"\n]*")?)\)/gm;
const isWeb = (link: string) => /^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//');
const bare = (link: string) => link[0] === '<' ? link.slice(1, -1) : link;
const decoded = (link: string) => { try { return decodeURIComponent(link); } catch { return link; } };
const isPage = (link: string) => /\.(?:md|markdown)$/i.test(link.replace(/#.*$/, ''));

export interface LinkPlace { readonly link: PageLink; readonly at: number; readonly length: number }
/** Every link to a page or a resource, and where it stands in the text. */
export function linkPlaces(body: string): LinkPlace[] {
	const found: LinkPlace[] = [];
	for (const match of body.matchAll(PARTS)) {
		const add = (link: PageLink) => { if (link.target) { found.push({ link, at: match.index, length: match[0].length }); } };
		if (match[5] !== undefined) { if (!match[4]) { add({ kind: 'page', target: match[5].replace(/#.*$/, '').trim(), wiki: true }); } continue; }
		if (match[9] === undefined || match[7]) { continue; }
		const link = bare(match[9]);
		if (/^#[a-z][a-z0-9_]*(?:\.[\w-]+)+(?:\[[^\]]*\])?$/i.test(link)) { add({ kind: 'resource', target: link.slice(1) }); } else if (!isWeb(link) && isPage(link)) { add({ kind: 'page', target: decoded(link.replace(/#.*$/, '')) }); }
	}
	return found;
}
export const pageLinks = (body: string): PageLink[] => [...new Map(linkPlaces(body).map(({ link }) => [link.kind + ':' + link.target, link])).values()];
/** The text with spaces in place of code, links, web addresses and comments, so that what is left keeps its place. */
export const textOnly = (body: string) => [PARTS, /<!--[\s\S]*?-->/g, /\bhttps?:\S+/gi].reduce((text, part) => text.replace(part, found => found.replace(/[^\n]/g, ' ')), body);

/** `docs/work/../a.md` as `docs/a.md`; undefined when it leaves the project. */
export function joinPath(folder: string, link: string): string | undefined {
	const out = link[0] === '/' ? [] : folder.split('/').filter(Boolean);
	for (const part of link.split(/[\\/]/)) { if (part === '..') { if (!out.length) { return undefined; } out.pop(); } else if (part && part !== '.') { out.push(part); } }
	return out.join('/');
}
export const folderOf = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.(?:md|markdown)$/i, '');
export function relativePath(folder: string, path: string): string {
	const from = folder.split('/').filter(Boolean); const to = path.split('/'); let same = 0; while (same < from.length && same < to.length - 1 && from[same] === to[same]) { same++; }
	return '../'.repeat(from.length - same) + to.slice(same).join('/');
}

/** Finds the page a link means. Wiki links go by name, as in Obsidian; the nearest page wins when names repeat. */
export class PageNames {
	private readonly byName = new Map<string, string[]>(); private readonly paths = new Map<string, string>();
	constructor(pages: Iterable<{ readonly path: string; readonly title: string; readonly aliases?: readonly string[] }>) {
		for (const { path, title, aliases } of pages) {
			this.paths.set(path.toLowerCase(), path);
			for (const name of new Set([nameOf(path), title, ...(aliases ?? [])].map(item => item.toLowerCase()))) { this.byName.set(name, [...this.byName.get(name) ?? [], path]); }
		}
	}
	find(link: PageLink, from: string): string | undefined {
		if (link.kind !== 'page') { return undefined; }
		if (!link.wiki) { const path = joinPath(folderOf(from), link.target); return path === undefined ? undefined : this.paths.get(path.toLowerCase()); }
		const target = link.target.replace(/\\/g, '/').replace(/\.(?:md|markdown)$/i, '').toLowerCase(); const same = this.byName.get(target.slice(target.lastIndexOf('/') + 1)) ?? [];
		const fits = target.includes('/') ? same.filter(path => ('/' + path.toLowerCase().replace(/\.(?:md|markdown)$/, '')).endsWith('/' + target)) : same;
		return [...fits].sort((a, b) => Number(folderOf(b) === folderOf(from)) - Number(folderOf(a) === folderOf(from)) || a.length - b.length || a.localeCompare(b))[0];
	}
}

/** The heading on top of a page is often its title again. When the page gets another title, that heading follows. */
export function withHeading(text: string, before: string, after: string): string {
	const start = pageBodyStart(text); const heading = /^\s*#[ \t]+([^\r\n]+?)[ \t]*(?=\r?\n|$)/.exec(text.slice(start));
	if (heading?.[1] !== before) { return text; } const from = start + heading[0].lastIndexOf(before); return text.slice(0, from) + after + text.slice(from + before.length);
}

/** A page or a whole folder that gets another path. */
export interface Move { readonly before: string; readonly after: string }
/** Where a file is after the move. */
export function movedPath(path: string, { before, after }: Move): string {
	const now = path.toLowerCase(); const from = before.toLowerCase(); return now === from ? after : now.startsWith(from + '/') ? after + path.slice(before.length) : path;
}

/**
 * The text of a page after a page or a folder moved: every link still leads to what it led to. With `later`, the names
 * as they are after the move, a wiki link gets the whole path when its name alone would now find another page.
 */
export function relinkPage(text: string, path: string, moved: Move, names: PageNames, later?: PageNames): string {
	const place = movedPath(path, moved);
	const wikiName = (written: string): string | undefined => {
		const target = written.trim(); const now = names.find({ kind: 'page', target, wiki: true }, path); if (now === undefined) { return undefined; } const goal = movedPath(now, moved); const whole = goal.replace(/\.(?:md|markdown)$/i, '');
		const name = nameOf(now) !== nameOf(goal) ? nameOf(goal) : goal !== now && /[\\/]/.test(target) ? whole : target; const next = later && later.find({ kind: 'page', target: name, wiki: true }, place) !== goal ? whole : name; return next === target ? undefined : next;
	};
	for (const { key, value } of readProperties(text)) {
		if (typeof value !== 'string' && !Array.isArray(value)) { continue; }
		const next = (Array.isArray(value) ? value : [value]).map((item: string) => item.replace(/\[\[([^\][\n|#]+)([^\][\n]*)\]\]/g, (whole, name: string, rest: string) => { const to = wikiName(name); return to === undefined ? whole : `[[${to}${rest}]]`; }));
		if (next.join('\n') !== (Array.isArray(value) ? value.join('\n') : value)) { text = withProperty(text, key, Array.isArray(value) ? next : next[0]); }
	}
	const start = pageBodyStart(text); const folder = folderOf(place);
	const body = text.slice(start).replace(PARTS, (whole: string, ...parts: unknown[]) => {
		const [, , , , wiki, label, , words, link, title] = parts as (string | undefined)[]; const picture = whole[0] === '!' ? '!' : '';
		if (wiki !== undefined) { const [target, ...heading] = wiki.split('#'); const to = target.trim() ? wikiName(target) : undefined; return to === undefined ? whole : `${picture}[[${to}${heading.length ? '#' + heading.join('#') : ''}${label ? '|' + label : ''}]]`; }
		if (link === undefined || isWeb(bare(link)) || bare(link)[0] === '#') { return whole; }
		const [target, ...heading] = bare(link).split('#'); const meant = joinPath(folderOf(path), decoded(target)); if (meant === undefined) { return whole; }
		const goal = movedPath(meant, moved); if (joinPath(folder, decoded(target))?.toLowerCase() === goal.toLowerCase()) { return whole; }
		return `${picture}[${words}](${target[0] === '/' ? '/' + linkTo(goal) : linkTo(relativePath(folder, goal))}${/[\\/]$/.test(target) ? '/' : ''}${heading.length ? '#' + heading.join('#') : ''}${title ?? ''})`;
	});
	return text.slice(0, start) + body;
}
export const linkTo = (path: string) => encodeURI(path).replace(/[()#?]/g, sign => '%' + sign.charCodeAt(0).toString(16).toUpperCase());

/** Links the page editor does not know, as "#…" links that it keeps. `fromEditorLinks` turns them back. */
const packed = (text: string) => encodeURIComponent(text).replace(/[()'!*~]/g, sign => '%' + sign.charCodeAt(0).toString(16).toUpperCase());
export const wikiRef = (name: string) => 'wiki/' + packed(name);
export const pictureRef = (target: string) => 'picture/1' + packed(target);
/** What a "#…" link of the page editor stands for: a page, a picture, a file, or a resource when it is none of these. */
export function editorRef(ref: string): { readonly kind: 'wiki' | 'embed' | 'picture' | 'file' | 'resource'; readonly target: string } {
	const match = /^(wiki|embed|picture|file)\/(.*)$/s.exec(ref); if (!match) { return { kind: 'resource', target: ref }; }
	return { kind: match[1] as 'wiki', target: decoded(match[1] === 'picture' ? match[2].slice(1) : match[2]).split('\n')[0] };
}
export function toEditorLinks(body: string): string {
	return body.replace(PARTS, (whole: string, ...parts: unknown[]) => {
		const [, , , , wiki, label, , words, link, title] = parts as (string | undefined)[]; const picture = whole[0] === '!';
		if (wiki !== undefined) { return picture ? `[${wiki}](#embed/${packed(label ? wiki + '|' + label : wiki)})` : `[${label ?? wiki.replace(/^[^#]*\//, '')}](#wiki/${packed(wiki)})`; }
		if (link === undefined) { return whole; }
		const target = bare(link); if (picture) { return `[${words || target}](#picture/${words ? '1' : '0'}${packed(target + (title ? '\n' + title.trim().slice(1, -1) : ''))})`; }
		return /^(?:https:\/\/|mailto:|#)/i.test(target) && !title && link[0] !== '<' ? whole : `[${words}](#file/${packed(target + (title ? '\n' + title.trim().slice(1, -1) : ''))})`;
	});
}
const angled = (target: string) => /[\s()]/.test(target) ? `<${target}>` : target;
export function fromEditorLinks(body: string): string {
	return body.replace(/\[((?:\\.|[^\]\\\n])*)\]\(#(wiki|embed|picture|file)\/([^\s()]*)\)/g, (_, words: string, kind: string, ref: string) => {
		const value = decoded(ref); const [target, title] = value.replace(/^[01](?=[\s\S])/, kind === 'picture' ? '' : '$&').split('\n'); const end = title ? ` "${title}"` : '';
		switch (kind) {
			case 'wiki': return words.replace(/\\(.)/g, '$1') === value.replace(/^[^#]*\//, '') ? `[[${value}]]` : `[[${value}|${words.replace(/\\(.)/g, '$1').replace(/[\][|]/g, '')}]]`;
			case 'embed': return `![[${value}]]`;
			case 'picture': return `![${ref[0] === '1' ? words : ''}](${angled(target)}${end})`;
			default: return `[${words}](${angled(target)}${end})`;
		}
	});
}

// --- What a page holds ---------------------------------------------------------------------------------------

export const listOf = (value: PropertyValue | undefined): string[] => value === undefined || value === '' ? [] : Array.isArray(value) ? value.map(String) : String(value).split(',').map(item => item.trim()).filter(Boolean);
export const propertyOf = (page: Pick<PageText, 'properties'>, key: string) => page.properties.find(item => item.key.toLowerCase() === key)?.value;

export function readPageText(text: string): PageText {
	const properties = readProperties(text); const start = pageBodyStart(text); const body = text.slice(start); const first = text.slice(0, start).split('\n').length - 1;
	const tasks: PageTask[] = []; const headings: PageHeading[] = []; const tags = new Set(listOf(properties.find(item => item.key.toLowerCase() === 'tags')?.value).map(tag => tag.replace(/^#/, ''))); let fence = ''; let words = 0; let toggle = 0; let ends = body.match(/^<\/details>\s*$/gm)?.length ?? 0;
	body.split('\n').forEach((raw, index) => {
		const line = raw.replace(/\r$/, ''); const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) { if (mark?.startsWith(fence)) { fence = ''; } return; } if (mark) { fence = mark; return; }
		words += line.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
		const task = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(line); if (task) { tasks.push({ line: first + index, text: plainLine(task[2]), done: task[1] !== ' ' }); }
		// A heading inside a toggle belongs to the toggle, as one in a quote belongs to the quote.
		if (/^<details(?: open)?>/.test(line) && ends > toggle) { toggle++; return; } if (/^<\/details>\s*$/.test(line)) { ends--; toggle = Math.max(0, toggle - 1); return; }
		const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line); if (heading && !toggle) { headings.push({ level: heading[1].length, text: plainLine(heading[2]), line: first + index }); return; }
		for (const [, tag] of line.replace(/`[^`]*`|\]\([^)]*\)|https?:\S+/g, ' ').matchAll(/(?:^|\s)#(\p{L}[\p{L}\p{N}_/-]{0,59})/gu)) { tags.add(tag); }
	});
	return { properties, tags: [...tags], links: pageLinks(body), tasks, headings, words };
}
export const plainLine = (text: string) => text.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, name: string, label?: string) => label ?? name).replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1').replace(/<\/?(?:mark|span|u|br)(?: class="[a-z]*")?\s*\/?>/g, '').replace(/(\*\*|__|~~|==|`)/g, '').replace(/\\([!-/:-@[-`{-~])/g, '$1').trim();

/** The text with one to-do ticked or cleared. Nothing changes when the line is no longer that to-do. */
export function withTask(text: string, task: PageTask, done: boolean): string {
	const lines = text.split('\n'); const line = lines[task.line] ?? ''; const match = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[ xX](\]\s+)(.+?)(\r?)$/.exec(line);
	if (!match || plainLine(match[3]) !== task.text) { return text; }
	lines[task.line] = match[1] + (done ? 'x' : ' ') + match[2] + match[3] + match[4]; return lines.join('\n');
}

/** A file name a page can have on Windows, macOS and in Git, also usable in a wiki link. */
export function pageFileName(title: string): string {
	const name = title.normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '');
	return !name || name[0] === '.' ? 'Untitled' : /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? name + ' page' : name;
}

/** A page moved to another step. The day it was finished is kept, so the project can look back. */
export function withStatus(text: string, status: string, today: string): string {
	const done = /^(?:done|resolved)$/i.test(status); const day = /^resolved$/i.test(status) ? 'resolved' : 'finished'; const before = propertyOf({ properties: readProperties(text) }, day); const next = withProperty(text, 'status', status || undefined);
	return done ? before ? next : withProperty(next, day, today) : before !== undefined && before !== '' ? withProperty(next, day, undefined) : next;
}

/** The smallest change that turns one text into another, so that the rest of an open file is left alone. */
export function smallestChange(before: string, after: string): { readonly from: number; readonly to: number; readonly text: string } | undefined {
	if (before === after) { return undefined; }
	const most = Math.min(before.length, after.length); let from = 0; while (from < most && before[from] === after[from]) { from++; }
	let end = 0; while (end < most - from && before[before.length - 1 - end] === after[after.length - 1 - end]) { end++; }
	// Never between the two halves of a line break or of a character.
	if (from && /[\r\ud800-\udbff]/.test(before[from - 1])) { from--; } if (end && /[\n\udc00-\udfff]/.test(before[before.length - end])) { end--; }
	return { from, to: before.length - end, text: after.slice(from, after.length - end) };
}

/** The text of a new page. The title is only written down when the file name cannot say it. */
export function newPageText(title: string, properties: Readonly<Record<string, PropertyValue>>, body: string): string {
	let text = ''; if (pageFileName(title) !== title.trim()) { text = withProperty(text, 'title', title.trim()); } for (const [key, value] of Object.entries(properties)) { text = withProperty(text, key, value); }
	return withBody(text, body.trimEnd()) || '\n';
}
