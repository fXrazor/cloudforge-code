/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What the board, the table, the timeline, the calendar, the to-do list and the graph show for a set of pages.

import { listOf, propertyOf, type PropertyValue } from './pageModel.ts';
import type { PageSummary } from './pageLibrary.ts';
import { definitionOf, isDay, typeOf, workStatus, workStatuses } from './pageTypes.ts';

export const valueText = (value: PropertyValue | undefined): string => value === undefined ? '' : Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value);
/** `[[Launch|the launch]]` as `Launch`: how a property points to another page. */
export const linkedName = (value: string) => /^\s*\[\[([^\]|#]+)[^\]]*\]\]\s*$/.exec(value)?.[1].trim() ?? value.trim();
export const dayOf = (page: Pick<PageSummary, 'properties'>, key: string) => { const value = propertyOf(page, key); const day = typeof value === 'string' ? value.slice(0, 10) : ''; return isDay(day) ? day : ''; };

const NO_VALUE = '';
/** The columns of a board, in a sensible order, and the pages in each. A page with two tags is in two columns. */
export function boardColumns(pages: readonly PageSummary[], key: string, type = ''): { value: string; pages: PageSummary[] }[] {
	const name = key.toLowerCase(); const work = name === 'status' && type === 'work'; const { choices } = definitionOf(name, undefined, type); const columns = new Map<string, PageSummary[]>((choices ?? []).map(choice => [choice, []]));
	for (const page of pages) {
		const value = name === 'type' ? typeOf(page.type).label : propertyOf(page, name); const values = work ? [workStatus(value)] : Array.isArray(value) ? value.map(linkedName) : [linkedName(valueText(value))];
		for (const raw of new Set(values.length ? values : [NO_VALUE])) { const known = [...columns.keys()].find(item => item.toLowerCase() === raw.toLowerCase()) ?? raw; columns.set(known, [...columns.get(known) ?? [], page]); }
	}
	const named = [...columns].filter(([value]) => value !== NO_VALUE); const fixed = choices?.length ?? 0;
	const ordered = [...named.slice(0, fixed), ...named.slice(fixed).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))];
	return [...columns.has(NO_VALUE) ? [[NO_VALUE, columns.get(NO_VALUE)!] as const] : [], ...ordered].map(([value, inside]) => ({ value, pages: [...inside].sort(byUrgency) }));
}

const urgency = ['urgent', 'high', 'medium', 'low'];
const rank = (page: PageSummary) => { const at = urgency.indexOf(valueText(propertyOf(page, 'priority')).toLowerCase()); return at < 0 ? urgency.length : at; };
/** What to look at first: the most urgent, then what is due soonest. */
export const byUrgency = (a: PageSummary, b: PageSummary) => rank(a) - rank(b) || (dayOf(a, 'due') || '9999').localeCompare(dayOf(b, 'due') || '9999') || a.title.localeCompare(b.title, undefined, { numeric: true });

export const isLate = (page: PageSummary, today: string) => { const due = dayOf(page, 'due'); const status = workStatus(propertyOf(page, 'status')); return !!due && due < today && status !== 'Done' && status !== 'Cancelled'; };

export interface WorkTotals { readonly open: number; readonly doing: number; readonly done: number; readonly late: number; readonly blocked: number; /** 0 to 100; work that was cancelled does not count. */ readonly percent: number }
export function workTotals(pages: readonly PageSummary[], today: string, find: (name: string, from: string) => PageSummary | undefined): WorkTotals {
	let open = 0; let doing = 0; let done = 0; let late = 0; let blocked = 0;
	for (const page of pages) { const status = workStatus(propertyOf(page, 'status')); if (status === 'Cancelled') { continue; } if (status === 'Done') { done++; continue; } open++; if (status === 'In progress') { doing++; } if (isLate(page, today)) { late++; } if (blockersOf(page, find).length) { blocked++; } }
	return { open, doing, done, late, blocked, percent: open + done ? Math.round(done / (open + done) * 100) : 0 };
}
/** The work this page still waits for. */
export const blockersOf = (page: PageSummary, find: (name: string, from: string) => PageSummary | undefined): PageSummary[] => listOf(propertyOf(page, 'blocked by')).flatMap(item => { const other = find(linkedName(item), page.path); const status = other && workStatus(propertyOf(other, 'status')); return other && status !== 'Done' && status !== 'Cancelled' ? [other] : []; });

/** How far a page is: its smaller parts when it has any, or else its own to-dos. */
export function progressOf(page: PageSummary, pages: readonly PageSummary[], find: (name: string, from: string) => PageSummary | undefined): { done: number; all: number } | undefined {
	const parts = pages.filter(item => item !== page && listOf(propertyOf(item, 'part of')).some(name => find(linkedName(name), item.path)?.path === page.path)).map(item => workStatus(propertyOf(item, 'status'))).filter(status => status !== 'Cancelled');
	if (parts.length) { return { done: parts.filter(status => status === 'Done').length, all: parts.length }; }
	return page.tasks.length ? { done: page.tasks.filter(task => task.done).length, all: page.tasks.length } : undefined;
}

/** Words that must all be there, and `key:value` for a property. `-` in front turns either around. */
export function searchPages(pages: readonly PageSummary[], query: string): PageSummary[] {
	const parts = [...query.matchAll(/(-?)(?:([\p{L}_][\p{L}\p{N}_]*):)?(?:"([^"]*)"|(\S+))/gu)].map(([, not, key, quoted, word]) => ({ not: !!not, key: key?.toLowerCase(), value: (quoted ?? word ?? '').toLowerCase() })).filter(part => part.value || part.key);
	if (!parts.length) { return [...pages]; }
	return pages.filter(page => {
		const all = [page.title, page.path, page.excerpt, ...page.tags, ...page.properties.map(item => valueText(item.value)), ...page.tasks.map(task => task.text)].join('\n').toLowerCase();
		return parts.every(({ not, key, value }) => {
			const inside = !key ? all.includes(value) : key === 'type' ? (page.type + '\n' + typeOf(page.type).label).toLowerCase().includes(value) : key === 'tag' || key === 'tags' ? page.tags.some(tag => tag.toLowerCase() === value.replace(/^#/, '') || tag.toLowerCase().startsWith(value.replace(/^#/, '') + '/')) : key === 'about' ? page.resources.some(item => item.toLowerCase().includes(value))
				: page.properties.some(item => item.key.toLowerCase().replace(/ /g, '_') === key && valueText(item.value).toLowerCase().includes(value));
			return inside !== not;
		});
	});
}

export function sortPages(pages: readonly PageSummary[], key: string, down: boolean): PageSummary[] {
	const value = (page: PageSummary): string | number => { if (key === 'title') { return page.title; } if (key === 'updated' || key === 'created') { return page[key]; } if (key === 'type') { return typeOf(page.type).label; } const found = propertyOf(page, key); if (key === 'priority') { return rank(page); } if (key === 'status') { const at = workStatuses.findIndex(item => item === workStatus(found)); return page.type === 'work' ? at : valueText(found); } return typeof found === 'number' ? found : valueText(found); };
	return [...pages].sort((a, b) => { const one = value(a); const two = value(b); if ((one === '') !== (two === '')) { return one === '' ? 1 : -1; } const order = typeof one === 'number' && typeof two === 'number' ? one - two : String(one).localeCompare(String(two), undefined, { numeric: true, sensitivity: 'base' }); return (down ? -order : order) || a.title.localeCompare(b.title); });
}

// --- Days ----------------------------------------------------------------------------------------------------

const DAY = 86_400_000; const stamp = (day: string) => Date.parse(day + 'T00:00:00Z');
export const addDays = (day: string, count: number) => new Date(stamp(day) + count * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((stamp(to) - stamp(from)) / DAY);
export const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export interface TimelineBar { readonly page: PageSummary; readonly from: string; readonly to: string; /** Only one of the two days is set. */ readonly point: boolean }
/** Work with a start or a due day, and the days the timeline runs over: whole weeks, with today in them. */
export function timeline(pages: readonly PageSummary[], today: string): { bars: TimelineBar[]; from: string; days: number } {
	const bars = pages.flatMap((page): TimelineBar[] => { const start = dayOf(page, 'start') || dayOf(page, 'started') || dayOf(page, 'date'); const end = dayOf(page, 'due') || dayOf(page, 'finished') || dayOf(page, 'resolved'); if (!start && !end) { return []; } const from = start && end && end < start ? end : start || end; return [{ page, from, to: start && end ? end < start ? start : end : from, point: !start || !end }]; }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
	// Bars far away in time would squeeze the rest, so the timeline keeps to about a year around today.
	const first = [today, ...bars.map(bar => bar.from)].reduce((a, b) => a < b ? a : b); const last = [today, ...bars.map(bar => bar.to)].reduce((a, b) => a > b ? a : b);
	const start = addDays(first < addDays(today, -180) ? addDays(today, -180) : first, -3); const monday = addDays(start, -((new Date(stamp(start)).getUTCDay() + 6) % 7)); const end = last > addDays(today, 365) ? addDays(today, 365) : last;
	return { bars: bars.filter(bar => bar.to >= monday && bar.from <= end), from: monday, days: Math.max(42, Math.ceil((daysBetween(monday, end) + 8) / 7) * 7) };
}

/** The six weeks a month is drawn in, starting on a Monday. `month` is `2026-12`. */
export function monthDays(month: string): string[] { const first = month + '-01'; const start = addDays(first, -((new Date(stamp(first)).getUTCDay() + 6) % 7)); return Array.from({ length: 42 }, (_, at) => addDays(start, at)); }
export const addMonths = (month: string, count: number) => { const [year, at] = month.split('-').map(Number); const all = year * 12 + at - 1 + count; return `${Math.floor(all / 12)}-${String(all % 12 + 1).padStart(2, '0')}`; };

// --- Graph ---------------------------------------------------------------------------------------------------

export interface PageGraph { readonly nodes: readonly { readonly id: string; readonly title: string; readonly kind: string; readonly links: number }[]; readonly edges: readonly (readonly [number, number])[] }
/** Pages and what they link to. Around one page it stops after `depth` steps; resources and tags are optional. */
export function pageGraph(pages: readonly PageSummary[], options: { around?: string; depth?: number; resources?: boolean; tags?: boolean; missing?: boolean } = {}): PageGraph {
	const nodes = new Map<string, { id: string; title: string; kind: string; links: number }>(pages.map(page => [page.path, { id: page.path, title: page.title, kind: page.type || 'file', links: 0 }])); const pairs = new Map<string, [string, string]>();
	const add = (from: string, to: string) => { if (from !== to && !pairs.has(to + '\n' + from)) { pairs.set(from + '\n' + to, [from, to]); } };
	for (const page of pages) {
		for (const to of page.links) { if (nodes.has(to)) { add(page.path, to); } }
		const extra = (kind: string, names: readonly string[]) => { for (const name of names) { const id = kind + ':' + name.toLowerCase(); if (!nodes.has(id)) { nodes.set(id, { id, title: name, kind, links: 0 }); } add(page.path, id); } };
		if (options.resources) { extra('resource', page.resources); } if (options.tags) { extra('tag', page.tags); } if (options.missing) { extra('missing', page.missing); }
	}
	const near = new Set(options.around === undefined ? [] : [options.around]);
	for (let step = 0; near.size && step < (options.depth ?? 1); step++) { const now = [...near]; const before = new Set(now); for (const [from, to] of pairs.values()) { if (before.has(from)) { near.add(to); } if (before.has(to)) { near.add(from); } } }
	const kept = [...nodes.values()].filter(node => !near.size || near.has(node.id)); const at = new Map(kept.map((node, index) => [node.id, index])); const edges = [...pairs.values()].flatMap(([from, to]) => { const a = at.get(from); const b = at.get(to); if (a === undefined || b === undefined) { return []; } kept[a].links++; kept[b].links++; return [[a, b] as const]; });
	return { nodes: kept, edges };
}
