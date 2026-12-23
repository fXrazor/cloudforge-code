/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// All the pages of a project together: which link to which, and what the lists, the board and the graph show.

import { listOf, nameOf, pageBody, PageNames, plainLine, propertyOf, readPageText, type PageProperty, type PageTask, type PageText } from './pageModel.ts';
import { isDay } from './pageTypes.ts';

export interface PageFile { readonly path: string; readonly text: string; readonly created: number; readonly updated: number }
export interface PageSummary {
	readonly path: string; readonly title: string; readonly type: string; readonly properties: readonly PageProperty[]; readonly tags: readonly string[]; readonly tasks: readonly PageTask[];
	/** Pages it links to, by path. */ readonly links: readonly string[]; /** Names it links to that no page has yet. */ readonly missing: readonly string[]; /** Terraform addresses. */ readonly resources: readonly string[];
	readonly words: number; readonly created: number; readonly updated: number; /** The first lines, for a card. */ readonly excerpt: string;
}
export interface ReadFile extends PageFile { readonly read: PageText }

export const readFile = (file: PageFile): ReadFile => ({ ...file, read: readPageText(file.text) });
const titleOf = ({ path, read }: ReadFile) => { const title = propertyOf(read, 'title'); return typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : nameOf(path); };
/** A page without a type is a note in the documents folder, and otherwise just a Markdown file (''). */
function typeOfFile({ path, read }: ReadFile, folder: string): string {
	const type = propertyOf(read, 'type'); if (typeof type === 'string' && type.trim()) { return type.trim().toLowerCase().slice(0, 40); }
	return !folder || path.toLowerCase().startsWith(folder.toLowerCase() + '/') || path.toLowerCase().includes('/' + folder.toLowerCase() + '/') ? isDay(nameOf(path)) ? 'daily' : 'note' : '';
}
/** Links written in a property, such as `part of: "[[Launch]]"`, count like links in the text. */
const inProperties = (read: PageText) => read.properties.flatMap(({ value }) => (Array.isArray(value) ? value : [value]).flatMap(item => typeof item === 'string' ? [...item.matchAll(/\[\[([^\][\n|#]+)[^\][\n]*\]\]/g)].map(match => ({ kind: 'page' as const, target: match[1].trim(), wiki: true })) : []));

export function pageLibrary(files: readonly ReadFile[], folder: string): { pages: PageSummary[]; names: PageNames } {
	const named = files.map(file => ({ file, title: titleOf(file) })); const names = new PageNames(named.map(({ file, title }) => ({ path: file.path, title, aliases: listOf(propertyOf(file.read, 'aliases')) })));
	const pages = named.map(({ file, title }): PageSummary => {
		const links = new Set<string>(); const missing = new Set<string>(); const about = listOf(propertyOf(file.read, 'about')).map(item => item.replace(/^#/, ''));
		for (const link of [...file.read.links, ...inProperties(file.read)]) { if (link.kind !== 'page') { continue; } const path = names.find(link, file.path); if (path && path !== file.path) { links.add(path); } else if (!path && link.wiki) { missing.add(link.target); } }
		const resources = [...new Set([...file.read.links.flatMap(link => link.kind === 'resource' ? [link.target] : []), ...about.filter(item => /^[a-z][\w-]*(?:\.[\w-]+)+/i.test(item))])];
		const excerpt = pageBody(file.text.slice(0, 4000)).split('\n').filter(line => line.trim() && !/^(?:#|```|~~~|\||<!--|---|!\[)/.test(line.trim())).slice(0, 3).map(line => plainLine(line.replace(/^\s*(?:[-*+>]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, ''))).filter(Boolean).reduce((all, line) => !all ? line : all + (/[.!?:,;]$/.test(all) ? ' ' : ' · ') + line, '').slice(0, 200);
		return { path: file.path, title, type: typeOfFile(file, folder), properties: file.read.properties, tags: file.read.tags, tasks: file.read.tasks, links: [...links], missing: [...missing], resources, words: file.read.words, created: file.created, updated: file.updated, excerpt };
	});
	return { pages: pages.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })), names };
}

const letters = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Pages that name this one without linking to it. Short names would match everywhere, so they are left out. */
export function mentionsOf(page: PageSummary, files: readonly ReadFile[], pages: readonly PageSummary[]): string[] {
	const names = [...new Set([page.title, nameOf(page.path)])].filter(name => name.length >= 4 && !isDay(name)); if (!names.length) { return []; }
	const match = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(letters).join('|')})(?![\\p{L}\\p{N}])`, 'iu'); const linked = new Set(pages.filter(item => item.links.includes(page.path)).map(item => item.path));
	return files.filter(file => file.path !== page.path && !linked.has(file.path) && match.test(file.text)).slice(0, 50).map(file => file.path);
}

/** Only what other pages need to know about a page: enough for links, backlinks and the graph. */
export const slimPage = (page: PageSummary): PageSummary => ({ ...page, properties: page.properties.filter(item => ['status', 'due', 'aliases', 'part of', 'blocked by'].includes(item.key.toLowerCase())), tasks: [], missing: [], resources: [], excerpt: '' });
