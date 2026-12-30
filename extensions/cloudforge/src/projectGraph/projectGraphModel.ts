/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The graph of the whole project: every architecture, page and piece of work, and what is still open. The service
// makes it from the index the agents ask (`readProjectGraph`), so a person and an agent look at the same thing.
// Here is what the view shows of it. No VS Code and no page code, so that both sides and the tests can use it.

import type { GraphEdge, GraphNode, PageGraph } from '../documents/pageViews.ts';
import { levels, readChecks, type Check, type Level } from './checks.ts';

export type ItemKind = 'block' | 'value' | 'page' | 'section' | 'note' | 'text';
export interface Change { readonly at: string; readonly who: string; readonly what: string }
export interface GraphItem {
	readonly id: string; readonly kind: ItemKind; readonly title: string; readonly path: string; readonly line: number; /** The last line of a Terraform block. */ readonly end?: number;
	/** Its place in `architectures`. A page of the project has none. */ readonly architecture?: number;
	/** The address of a Terraform block. */ readonly address?: string;
	/** The part of the design it is in, by its place in `groups` of the architecture. */ readonly group?: number;
	/** Nearly everything refers to it, such as a resource group. */ readonly shared?: boolean;
	/** The change that gave it the form it has now, when that is known. */ readonly changed?: Change;
}
export const pointKinds = ['missing', 'waiting', 'oldName', 'oldPage', 'comment', 'noValue', 'alone', 'noPage', 'turnedDown'] as const;
export type PointKind = typeof pointKinds[number];
export interface Point { readonly kind: PointKind; readonly text: string; readonly about: readonly number[] }
export interface GraphArchitecture {
	readonly architectureId: string; readonly name: string; /** It could not be read now. */ readonly unavailable: boolean;
	/** The parts of the design, each by the address of its busiest block. */ readonly groups: readonly string[];
	/** What is wrong in its files. Nothing when they could not be checked. */ readonly checks?: readonly Check[];
	readonly points: readonly Point[]; /** Newest first. */ readonly done: readonly string[]; readonly atWork: readonly string[];
}
export interface ProjectGraph {
	readonly stamp: string; readonly architectures: readonly GraphArchitecture[]; readonly items: readonly GraphItem[];
	/** From what refers to what it refers to. */ readonly edges: readonly (readonly [number, number])[];
	/** More than the view can show. */ readonly leftOut: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const texts = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const itemKinds: readonly string[] = ['block', 'value', 'page', 'section', 'note', 'text'] satisfies ItemKind[];

/** Checks what the service sent. Nothing when it is no graph. */
export function readProjectGraph(value: unknown): ProjectGraph | undefined {
	if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges) || !Array.isArray(value.architectures) || typeof value.stamp !== 'string') { return undefined; }
	const items: GraphItem[] = [];
	for (const node of value.nodes) {
		if (!isRecord(node) || typeof node.id !== 'string' || !itemKinds.includes(text(node.kind))) { return undefined; }
		const changed = isRecord(node.changed) ? { at: text(node.changed.at), who: text(node.changed.who), what: text(node.changed.what) } : undefined;
		items.push({
			id: node.id, kind: node.kind as ItemKind, title: text(node.title) || node.id, path: text(node.path), line: typeof node.line === 'number' ? node.line : 1, ...(typeof node.end === 'number' ? { end: node.end } : {}),
			...(typeof node.architecture === 'number' ? { architecture: node.architecture } : {}), ...(typeof node.address === 'string' ? { address: node.address } : {}),
			...(typeof node.group === 'number' ? { group: node.group } : {}), ...(node.shared === true ? { shared: true } : {}), ...(changed ? { changed } : {})
		});
	}
	const isPlace = (at: unknown): at is number => typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < items.length;
	return {
		stamp: value.stamp, items, leftOut: typeof value.leftOut === 'number' ? value.leftOut : 0,
		edges: value.edges.flatMap(edge => Array.isArray(edge) && isPlace(edge[0]) && isPlace(edge[1]) ? [[edge[0], edge[1]] as const] : []),
		architectures: value.architectures.filter(isRecord).map(item => ({
			...(Array.isArray(item.checks) ? { checks: readChecks(item.checks, text(item.architectureId)) } : {}), architectureId: text(item.architectureId), name: text(item.name), unavailable: item.unavailable === true, groups: texts(item.groups), done: texts(item.done), atWork: texts(item.atWork),
			points: (Array.isArray(item.points) ? item.points : []).filter(isRecord).flatMap(point => pointKinds.includes(point.kind as PointKind) ? [{ kind: point.kind as PointKind, text: text(point.text), about: Array.isArray(point.about) ? point.about.filter(isPlace) : [] }] : [])
		}))
	};
}

// ----- what is shown

export const colourings = ['service', 'kind', 'architecture', 'part', 'agent', 'open', 'checks'] as const;
export type Colouring = typeof colourings[number];
export const sizings = ['links', 'reach', 'same'] as const;
/** What the size of a dot stands for. */
export type Sizing = typeof sizings[number];
/** From, to and step of everything that is set with a slider. */
export const choiceRanges = { text: [.8, 1.8, .1], dots: [.5, 2.5, .1], lines: [.5, 4, .25], distance: [40, 200, 5], push: [.2, 3, .1] } as const;
export interface GraphChoice {
	/** The id of one architecture, or '' for the whole project. */ readonly architecture: string;
	readonly colours: Colouring;
	readonly pages: boolean; readonly values: boolean; readonly notes: boolean; /** Blocks nearly everything refers to, which tie all of a design together. */ readonly shared: boolean;
	/** Only what is near the item that is chosen, this many steps away. 0 is everything. */ readonly near: number;
	/** A click on a block in the picture shows it in the code. */ readonly follow: boolean;
	/** Seen in depth, so that it can be turned around. */ readonly deep: boolean; /** Turns slowly by itself. */ readonly turning: boolean; /** Small lights run along the links. */ readonly flow: boolean; readonly arrows: boolean;
	readonly sizes: Sizing; /** 0 is no names, 1 the main ones, 3 all there is room for. */ readonly names: number; /** How large the names are. */ readonly text: number; readonly dots: number; readonly lines: number; /** How long links want to be. */ readonly distance: number; readonly push: number;
}
export const firstChoice: GraphChoice = { architecture: '', colours: 'service', pages: true, values: false, notes: true, shared: true, near: 0, follow: true, deep: false, turning: false, flow: true, arrows: true, sizes: 'links', names: 1, text: 1, dots: 1, lines: 1, distance: 60, push: 1 };
export function graphChoice(value: unknown): GraphChoice {
	const held = isRecord(value) ? value : {}; const flag = (key: 'pages' | 'values' | 'notes' | 'shared' | 'follow' | 'deep' | 'turning' | 'flow' | 'arrows') => typeof held[key] === 'boolean' ? held[key] : firstChoice[key];
	const slide = (key: keyof typeof choiceRanges) => { const number = held[key]; const [least, most] = choiceRanges[key]; return typeof number === 'number' && Number.isFinite(number) ? Math.min(most, Math.max(least, number)) : firstChoice[key]; };
	return {
		architecture: text(held.architecture).slice(0, 200), colours: colourings.includes(held.colours as Colouring) ? held.colours as Colouring : firstChoice.colours, pages: flag('pages'), values: flag('values'), notes: flag('notes'), shared: flag('shared'),
		near: typeof held.near === 'number' && Number.isInteger(held.near) ? Math.min(4, Math.max(0, held.near)) : 0,
		follow: flag('follow'), deep: flag('deep'), turning: flag('turning'), flow: flag('flow'), arrows: flag('arrows'), sizes: sizings.includes(held.sizes as Sizing) ? held.sizes as Sizing : firstChoice.sizes, names: [0, 1, 3].includes(held.names as number) ? held.names as number : firstChoice.names,
		text: slide('text'), dots: slide('dots'), lines: slide('lines'), distance: slide('distance'), push: slide('push')
	};
}

/** `azurerm_virtual_network.hub` as `virtual_network.hub`: the provider is the same on nearly every dot. */
export function shortName(item: Pick<GraphItem, 'kind' | 'title'>): string {
	if (item.kind !== 'block') { return item.title.replace(/^variable\./, 'var.'); }
	const data = item.title.startsWith('data.'); const name = data ? item.title.slice(5) : item.title; const [, short] = /^[a-z0-9]+_(.+)$/.exec(name) ?? [];
	return (data ? 'data.' : '') + (short?.includes('.') ? short : name);
}

/** Every word has to be in the name, the address, the file or what was done to it last. */
export function findItems(graph: ProjectGraph, query: string): number[] {
	const words = query.toLowerCase().split(/\s+/).filter(word => word); if (!words.length) { return []; }
	return graph.items.flatMap((item, at) => {
		const names = (item.title + '\n' + (item.address ?? '')).toLowerCase(); const all = [names, item.path, item.changed?.who, item.changed?.what, item.architecture === undefined ? '' : graph.architectures[item.architecture]?.name].join('\n').toLowerCase();
		return words.every(word => all.includes(word)) ? [{ at, score: words.filter(word => names.includes(word)).length * 10 - names.length / 1000 }] : [];
	}).sort((a, b) => b.score - a.score || a.at - b.at).map(({ at }) => at);
}

export interface Around { /** What it refers to. */ readonly uses: readonly number[]; /** What refers to it, and so what a change of it reaches. */ readonly usedBy: readonly number[]; /** Pages and notes that name it. */ readonly writtenIn: readonly number[]; readonly pages: readonly number[] }
const isWritten = (item: GraphItem) => item.kind === 'page' || item.kind === 'section' || item.kind === 'note';
/** What one item is tied to. */
export function around(graph: ProjectGraph, at: number): Around {
	const to = graph.edges.flatMap(([from, other]) => from === at ? [other] : []); const from = graph.edges.flatMap(([other, end]) => end === at ? [other] : []); const written = isWritten(graph.items[at]);
	return { uses: to.filter(other => written ? !isWritten(graph.items[other]) : true), pages: written ? to.filter(other => isWritten(graph.items[other])) : [], usedBy: from.filter(other => !isWritten(graph.items[other])), writtenIn: from.filter(other => isWritten(graph.items[other])) };
}

/** The dots and lines for a choice. Ids are the places in `items`, as text. `chosen` always stays in. */
export function shownGraph(graph: ProjectGraph, choice: GraphChoice, chosen?: number, /** More that has to stay in, such as a way between two items. */ also: readonly number[] = []): PageGraph {
	const only = graph.architectures.findIndex(item => item.architectureId === choice.architecture);
	const inside = (item: GraphItem) => {
		if (item.kind === 'value' ? !choice.values : item.kind === 'block' ? !!item.shared && !choice.shared : item.kind === 'page' || item.kind === 'section' ? !choice.pages : !choice.notes) { return false; }
		return only < 0 || item.architecture === undefined || item.architecture === only;
	};
	let kept = new Set(graph.items.flatMap((item, at) => at === chosen || inside(item) ? [at] : []));
	if (only >= 0) {
		// Of the project's pages, those that say something about this architecture.
		const named = new Set(graph.edges.flatMap(([from, to]) => graph.items[to].architecture === only ? [from] : graph.items[from].architecture === only ? [to] : []));
		kept = new Set([...kept].filter(at => at === chosen || graph.items[at].architecture !== undefined || named.has(at)));
	}
	if (choice.near && chosen !== undefined && kept.has(chosen)) {
		const beside = new Map<number, number[]>(); const tie = (a: number, b: number) => { const held = beside.get(a); if (held) { held.push(b); } else { beside.set(a, [b]); } };
		for (const [from, to] of graph.edges) { if (kept.has(from) && kept.has(to)) { tie(from, to); tie(to, from); } }
		const seen = new Set([chosen]); let last = [chosen];
		// A resource group is near everything, so the way does not go on through it.
		for (let step = 0; step < choice.near; step++) { last = last.filter(at => at === chosen || !graph.items[at].shared).flatMap(at => beside.get(at) ?? []).filter(at => !seen.has(at) && !!seen.add(at)); }
		kept = seen;
	}
	for (const at of also) { kept.add(at); }
	const order = [...kept].sort((a, b) => a - b); const places = new Map(order.map((at, place) => [at, place])); const edges = new Map<string, GraphEdge>();
	for (const [from, to] of graph.edges) {
		const a = places.get(from); const b = places.get(to); if (a === undefined || b === undefined) { continue; }
		const back = edges.get(`${b},${a}`); if (back) { edges.set(`${b},${a}`, [b, a, true]); } else { edges.set(`${a},${b}`, [a, b, false]); }
	}
	const links = order.map(() => 0); for (const [a, b] of edges.values()) { links[a]++; links[b]++; }
	// Each architecture has an area of its own. A page about one of them lies there too.
	const areas = [...new Set(order.flatMap(at => graph.items[at].architecture ?? []))].sort((a, b) => a - b); const about = new Map<number, number | undefined>();
	for (const [a, b] of edges.values()) {
		for (const [page, other] of [[order[a], order[b]], [order[b], order[a]]]) {
			const architecture = graph.items[other].architecture; if (graph.items[page].architecture !== undefined || architecture === undefined) { continue; }
			about.set(page, about.has(page) && about.get(page) !== architecture ? undefined : architecture);
		}
	}
	const areaOf = (at: number) => { const found = areas.indexOf(graph.items[at].architecture ?? about.get(at) ?? -1); return areas.length > 1 && found >= 0 ? { area: found } : {}; };
	// The parts of a design lie together, each with the name of its busiest block.
	const parts = new Map<string, number>(); const names: string[] = [];
	const partOf = (at: number) => {
		const { architecture, group } = graph.items[at]; const centre = architecture === undefined || group === undefined ? undefined : graph.architectures[architecture]?.groups[group]; if (!centre) { return {}; }
		const key = `${architecture}/${group}`; let part = parts.get(key); if (part === undefined) { part = names.push(shortName({ kind: 'block', title: centre })) - 1; parts.set(key, part); } return { part };
	};
	const weights = choice.sizes === 'reach' ? reaches(graph) : choice.sizes === 'same' ? graph.items.map(() => 3) : undefined;
	const nodes = order.map((at, place): GraphNode => ({ id: String(at), title: shortName(graph.items[at]), kind: graph.items[at].kind, links: links[place], ...(weights ? { weight: weights[at] } : isWritten(graph.items[at]) ? { weight: Math.max(PAGE_WEIGHT, links[place]) } : {}), ...areaOf(at), ...partOf(at) }));
	return { nodes, edges: [...edges.values()], ...(areas.length > 1 ? { areas: areas.map(area => graph.architectures[area].name) } : {}), ...(names.length ? { parts: names } : {}) };
}

const beside = (graph: ProjectGraph): number[][] => { const out: number[][] = graph.items.map(() => []); for (const [from, to] of graph.edges) { out[from].push(to); out[to].push(from); } return out; };
/** The shortest way from one item to another, both included. A resource group ties everything together and explains nothing, so it is only used when there is no other way. */
export function wayBetween(graph: ProjectGraph, from: number, to: number): number[] | undefined {
	const near = beside(graph);
	for (const through of [(at: number) => !graph.items[at].shared, () => true]) {
		const came = new Map<number, number>([[from, from]]); let last = [from];
		while (last.length && !came.has(to)) { last = last.filter(at => at === from || through(at)).flatMap(at => near[at].filter(other => !came.has(other) && !!came.set(other, at))); }
		if (came.has(to)) { const way = [to]; while (way[0] !== from) { way.unshift(came.get(way[0])!); } return way; }
	}
	return undefined;
}

/** Few links lead to a page, and it has to be found all the same. */ const PAGE_WEIGHT = 8;
/** More than this makes no dot larger. */ const FAR_REACH = 110;
/** How many items a change of each one reaches, over all steps. */
export function reaches(graph: ProjectGraph): number[] {
	const usedBy: number[][] = graph.items.map(() => []); for (const [from, to] of graph.edges) { usedBy[to].push(from); } const seen = new Int32Array(graph.items.length).fill(-1);
	return graph.items.map((_, at) => { const found = [at]; seen[at] = at; for (let next = 0; next < found.length && found.length <= FAR_REACH; next++) { for (const other of usedBy[found[next]]) { if (seen[other] !== at) { seen[other] = at; found.push(other); } } } return Math.min(FAR_REACH, found.length - 1); });
}

export interface Busy { readonly at: number; readonly links: number }
/** What most is connected to, and so what a change reaches furthest. */
export function busiest(graph: ProjectGraph, architecture = '', most = 8): Busy[] {
	const only = graph.architectures.findIndex(item => item.architectureId === architecture); const near = beside(graph);
	return graph.items.flatMap((item, at) => item.kind === 'block' && !item.shared && (only < 0 || item.architecture === only) ? [{ at, links: new Set(near[at]).size }] : []).filter(({ links }) => links > 1).sort((a, b) => b.links - a.links || a.at - b.at).slice(0, most);
}

/** One architecture, or one part of its design. */
export interface Section { readonly architecture: number; readonly group?: number }
export interface SectionSummary {
	readonly name: string; readonly items: readonly number[]; /** Links between two of its own items. */ readonly links: number; /** Links from or to other Terraform and notes outside of it. */ readonly out: number;
	/** The parts of an architecture, the largest first. */ readonly parts: readonly { readonly section: Section; readonly name: string; readonly count: number }[];
	/** What it is linked to outside of itself, the most links first. For a part these are other parts too. */ readonly beside: readonly { readonly section: Section; readonly name: string; readonly links: number }[];
	/** What most in it is connected to. */ readonly busy: readonly Busy[]; /** Pages and notes outside of it that name something in it. */ readonly written: readonly number[]; readonly points: readonly OpenPoint[];
}
const partName = (graph: ProjectGraph, { architecture, group }: Section) => group === undefined ? graph.architectures[architecture].name : shortName({ kind: 'block', title: graph.architectures[architecture].groups[group] ?? '' });
/** What there is to know about one section. Nothing when it is not there any more. */
export function sectionOf(graph: ProjectGraph, section: Section): SectionSummary | undefined {
	const { architecture, group } = section; const own = graph.architectures[architecture]; if (!own || group !== undefined && own.groups[group] === undefined) { return undefined; }
	const isIn = (item: GraphItem) => item.architecture === architecture && (group === undefined || item.group === group); const items = graph.items.flatMap((item, at) => isIn(item) ? [at] : []); const inside = new Set(items);
	const near = new Map(items.map(at => [at, new Set<number>()])); const outside = new Map<string, { section: Section; links: number }>(); const written = new Set<number>(); let links = 0; let out = 0;
	for (const [from, to] of graph.edges) {
		near.get(from)?.add(to); near.get(to)?.add(from); if (inside.has(from) && inside.has(to)) { links++; continue; } if (!inside.has(from) && !inside.has(to)) { continue; } const other = inside.has(from) ? to : from; const item = graph.items[other];
		if (item.architecture === undefined || group !== undefined && item.architecture === architecture && item.group === undefined) { if (other === from && isWritten(item)) { written.add(other); } else { out++; } continue; } out++;
		const place: Section = item.architecture === architecture ? { architecture, group: item.group! } : { architecture: item.architecture }; const key = `${place.architecture}/${place.group ?? ''}`; const held = outside.get(key); if (held) { held.links++; } else { outside.set(key, { section: place, links: 1 }); }
	}
	const counts = own.groups.map(() => 0); if (group === undefined) { for (const at of items) { const { group: part } = graph.items[at]; if (part !== undefined && part < counts.length) { counts[part]++; } } }
	return {
		name: partName(graph, section), items, links, out, written: [...written],
		parts: counts.flatMap((count, part) => count > 1 ? [{ section: { architecture, group: part }, name: partName(graph, { architecture, group: part }), count }] : []).sort((a, b) => b.count - a.count),
		beside: [...outside.values()].map(({ section, links }) => ({ section, links, name: partName(graph, section) })).sort((a, b) => b.links - a.links || a.name.localeCompare(b.name)),
		busy: items.flatMap(at => graph.items[at].kind === 'block' && !graph.items[at].shared ? [{ at, links: near.get(at)!.size }] : []).filter(({ links }) => links > 1).sort((a, b) => b.links - a.links || a.at - b.at).slice(0, 8),
		points: own.points.filter(point => point.kind !== 'turnedDown' && (group === undefined || point.about.some(at => inside.has(at)))).map(point => ({ ...point, architecture }))
	};
}

// ----- what is open

export interface OpenPoint extends Point { readonly architecture: number }
export const pointTitles: Readonly<Record<PointKind, string>> = {
	missing: 'Refers to something that is not there', waiting: 'Waits for you', oldName: 'Pages that name something that is gone', oldPage: 'Pages older than what they describe', comment: 'Left in the comments',
	noValue: 'Variables without a value', alone: 'Connected to nothing', noPage: 'Not described yet', turnedDown: 'Turned down by you'
};
/** Decisions that are the person's own, and what they decided already. */
const forPerson: readonly PointKind[] = ['waiting', 'turnedDown'];
export const isForAgents = (kind: PointKind) => !forPerson.includes(kind);
/** Everything that is open, the worst first. What the person turned down is no open point. */
export function openPoints(graph: ProjectGraph, architecture = ''): { readonly kind: PointKind; readonly points: readonly OpenPoint[] }[] {
	const all = graph.architectures.flatMap((item, at) => architecture && item.architectureId !== architecture ? [] : item.points.map(point => ({ ...point, architecture: at })));
	return pointKinds.filter(kind => kind !== 'turnedDown').flatMap(kind => { const points = all.filter(point => point.kind === kind); return points.length ? [{ kind, points }] : []; });
}

const advice: Partial<Record<PointKind, string>> = {
	missing: 'Add what is missing, or correct the name when it was renamed.', oldName: 'Correct the page: name what is there now, or take the sentence out.', oldPage: 'Compare the page with the blocks as they are now and correct what is not right any more.',
	comment: 'Do what the comment asks when it is clear, and take the comment out. Ask me when it is not.', noValue: 'Tell me which value each one needs and suggest one. Never write a secret in a file.',
	alone: 'Say for each whether it is still needed. Connect what belongs to the design, and ask me before you remove anything.', noPage: 'Write one page with why it is built like this. Name the blocks by their address.'
};
const MAX_TASK = 12;
/** A message for an agent that works on one architecture. The person reads it before it is sent. */
export function taskFor(points: readonly Point[]): string {
	const kinds = [...new Set(points.map(point => point.kind))].filter(isForAgents); const lines: string[] = [];
	for (const kind of kinds) {
		const all = points.filter(point => point.kind === kind); lines.push(`${pointTitles[kind]}:`, ...all.slice(0, MAX_TASK).map(point => `- ${point.text}`), ...(all.length > MAX_TASK ? [`- and ${all.length - MAX_TASK} more, which cloudforge_explore lists`] : []), advice[kind] ?? '', '');
	}
	return lines.length ? `Please deal with these open points of this architecture. Look each one up with cloudforge_explore first.\n\n${lines.join('\n').trim()}` : '';
}

// ----- where an item is in the code

/** If an item has a block of Terraform to go to. */
export const isInCode = (item: Pick<GraphItem, 'kind'>): boolean => item.kind === 'block' || item.kind === 'value';
/** If an item can be on the canvas of its architecture. What is inside a module is not. */
export const isOnCanvas = (item: Pick<GraphItem, 'kind' | 'address'>): boolean => item.kind === 'note' || item.kind === 'block' && !item.address?.includes('::');

/** The first and the last line of a block, from 0. The file may have changed since the graph was read, so the name goes before the line. */
export function blockLines(code: string, address: string | undefined, line: number): readonly [number, number] {
	const lines = code.split(/\r?\n/); const last = lines.length - 1; const parts = (address ?? '').split('::').at(-1)!.split('.'); const [kind, name] = parts; const isLocal = kind === 'local' && parts.length === 2;
	const labels = kind === 'data' && parts.length === 3 ? parts : ['variable', 'output', 'module', 'provider'].includes(kind) && parts.length === 2 ? parts : parts.length === 2 ? ['resource', ...parts] : [];
	const starts = (text: string) => isLocal ? new RegExp(`^\\s+${escaped(name)}\\s*=`).test(text) : labels.length > 0 && new RegExp(`^\\s*${labels[0]}\\s+${labels.slice(1).map(label => `"?${escaped(label)}"?`).join('\\s+')}\\s*(\\{|$)`).test(text);
	const told = Math.min(last, Math.max(0, line - 1)); const found = starts(lines[told]) ? told : lines.findIndex(starts); const start = found < 0 ? told : found; const opening = lines[start].replace(/\s*(#|\/\/).*$/, '');
	if (!/[{[(]\s*$/.test(opening)) { return [start, start]; }
	// Formatted code closes a block as far to the right as it opened it.
	const [indent] = /^\s*/.exec(lines[start])!; const end = lines.findIndex((text, at) => at > start && text.startsWith(indent) && /^[}\])]/.test(text.slice(indent.length))); return [start, end < 0 ? start : end];
}
const escaped = (value: string): string => value.replace(/[^\w-]/g, '\\$&');

// ----- messages between the view and the extension

export type ToGraphView =
	| { readonly type: 'graph'; readonly graph: ProjectGraph; /** The architecture that is open. */ readonly open?: string }
	| { readonly type: 'none' | 'failed' | 'reading' }
	/** The errors and warnings the desktop shows now. */ | { readonly type: 'checks'; readonly checks: readonly Check[] }
	| { readonly type: 'choice'; readonly choice: GraphChoice };
export type FromGraphView =
	| { readonly type: 'ready' } | { readonly type: 'refresh' } | { readonly type: 'wide' }
	| { readonly type: 'choice'; readonly choice: GraphChoice }
	/** Shows an item where it lives: on the canvas, in the page or in its file. */ | { readonly type: 'show' | 'file'; readonly id: string }
	/** Shows a block in the code beside the graph, which keeps the keyboard. */ | { readonly type: 'follow'; readonly id: string }
	| { readonly type: 'architecture'; readonly architectureId: string }
	/** Puts open points in the message box of the AI. */ | { readonly type: 'give'; readonly architectureId: string; readonly kind?: PointKind; /** One point of this kind, by its text. */ readonly text?: string }
	/** Shows an error or a warning in the code, or in the form of its block. */ | { readonly type: 'check'; readonly id: string; readonly form: boolean }
	/** Puts errors and warnings in the message box of the AI: one, all of a level, or all. */ | { readonly type: 'fix'; readonly architectureId: string; readonly level?: Level; readonly id?: string }
	| { readonly type: 'ask'; readonly id: string };

const MAX_CHECK_ID = 5_000;
export function fromGraphView(raw: unknown): FromGraphView | undefined {
	if (!isRecord(raw)) { return undefined; } const id = text(raw.id); const architectureId = text(raw.architectureId);
	switch (raw.type) {
		case 'ready': case 'refresh': case 'wide': return { type: raw.type };
		case 'choice': return { type: 'choice', choice: graphChoice(raw.choice) };
		case 'show': case 'file': case 'follow': case 'ask': return id && id.length <= 1000 ? { type: raw.type, id } : undefined;
		case 'check': return id && id.length <= MAX_CHECK_ID ? { type: 'check', id, form: raw.form === true } : undefined;
		case 'fix': return architectureId ? { type: 'fix', architectureId, ...(levels.includes(raw.level as Level) ? { level: raw.level as Level } : {}), ...(id && id.length <= MAX_CHECK_ID ? { id } : {}) } : undefined;
		case 'architecture': return architectureId ? { type: 'architecture', architectureId } : undefined;
		case 'give': return architectureId && (raw.kind === undefined || pointKinds.includes(raw.kind as PointKind)) ? { type: 'give', architectureId, ...(raw.kind ? { kind: raw.kind as PointKind } : {}), ...(typeof raw.text === 'string' ? { text: raw.text.slice(0, 2000) } : {}) } : undefined;
		default: return undefined;
	}
}
