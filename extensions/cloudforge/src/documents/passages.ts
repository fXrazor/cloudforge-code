/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Finds the parts of the project's documents that a question is about, so that the AI knows what the team wrote down.
//
// It ranks by words (BM25), over the pages CloudForge already holds in memory. That is good at what these pages are full
// of: names, addresses and error codes. A page about a resource that is tagged, or one that a good page links to, moves up.
// Beside that it ranks by meaning, with a small model on this computer, for a question in other words than the page. What
// both find comes first (reciprocal rank fusion). No account, and no copy of the documents elsewhere.

import { nearness, type Meaning } from './meaning.ts';
import { pageBodyStart, plainLine } from './pageModel.ts';

export interface PassagePage { readonly path: string; readonly title: string; readonly text: string; readonly type?: string; /** Addresses the page is about. */ readonly resources?: readonly string[]; /** Paths it links to. */ readonly links?: readonly string[]; /** The architectures it belongs to. */ readonly architectures?: readonly string[] }
export interface Passage { readonly architectures?: readonly string[]; readonly path: string; readonly title: string; readonly heading: string; /** In the file, from 1. */ readonly line: number; readonly text: string; readonly score: number }

const MAX_PART = 1400; /** Of a page the person added to the message, and of all of those together. */ const MAX_WHOLE = 12_000; const MAX_ALL_WHOLE = 40_000; const K1 = 1.2; const B = 0.75;
/** A passage this far from the question, or this much further than the best one, says nothing about it. Measured on questions about pages like these. */
const NEAR = .23; const NEAR_BEST = .72; const RANKED = 12; const FUSE = 60;
/** Words that are in every question and tell nothing apart. */
const common = new Set('a about all an and any are as at be been but by can could did do does for from get give had has have how i if in into is it its let make me my need no not of on or our please should so some tell than that the their them then there these they this to up us use used was we what when where which who why will with would you your'.split(' '));
/** "logs" finds "log", and "aws_s3_bucket.logs" finds its parts too. */
const stem = (word: string) => word.length > 4 ? word.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '') : word.length > 3 ? word.replace(/s$/, '') : word;
export function wordsOf(text: string): string[] {
	return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_.-]*/gu) ?? []).flatMap(word => { const whole = word.replace(/[._-]+$/, ''); const parts = whole.split(/[._-]+/); return parts.length > 1 ? [whole, ...parts] : [whole]; }).filter(word => (word.length > 1 || /\p{L}/u.test(word) && word.charCodeAt(0) > 0x2e80) && !common.has(word)).map(stem);
}

interface Part { readonly path: string; readonly title: string; readonly heading: string; readonly line: number; readonly text: string }
/** A page cut at its headings, and long parts again at an empty line. */
export function partsOf({ path, title, text }: Pick<PassagePage, 'path' | 'title' | 'text'>): Part[] {
	const begin = pageBodyStart(text); const lines = text.slice(begin).split(/\r?\n/); const first = text.slice(0, begin).split('\n').length; const out: Part[] = []; const trail: string[] = []; let from = 0; let size = 0; let fence = '';
	const close = (to: number) => { const own = lines.slice(from, to).join('\n').trim(); if (own.replace(/^#{1,6} .*$/gm, '').trim()) { let start = from; while (!lines[start].trim()) { start++; } out.push({ path, title, heading: trail.filter(Boolean).join(' › '), line: first + start, text: own.slice(0, MAX_PART * 2) }); } from = to; size = 0; };
	lines.forEach((line, at) => {
		const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]; if (mark && (!fence || mark.startsWith(fence))) { fence = fence ? '' : mark; }
		const heading = !fence && /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
		if (heading) { close(at); trail.length = Math.min(trail.length, heading[1].length - 1); trail[heading[1].length - 1] = plainLine(heading[2]); } else if (!fence && !line.trim() && size > MAX_PART) { close(at); }
		size += line.length + 1;
	});
	close(lines.length); return out;
}

/** What was made of a page, for as long as its text stays the same. */
interface Counted { readonly text: string; readonly title: string; readonly parts: readonly { /** Worked out when it is first needed. */ meaning?: Float32Array | null; readonly part: Part; readonly counts: ReadonlyMap<string, number>; readonly length: number }[] }
export class PassageFinder {
	private readonly held = new Map<string, Counted>();
	private count(page: PassagePage): Counted {
		const known = this.held.get(page.path); if (known?.text === page.text && known.title === page.title) { return known; }
		const parts = partsOf(page).map(part => { const counts = new Map<string, number>(); let length = 0; const add = (words: readonly string[], weight: number) => { for (const word of words) { counts.set(word, (counts.get(word) ?? 0) + weight); length += weight; } }; add(wordsOf(part.text), 1); add(wordsOf(part.heading), 2); add(wordsOf(page.title), 2); return { part, counts, length }; });
		const made = { text: page.text, title: page.title, parts }; this.held.set(page.path, made); return made;
	}

	find(pages: readonly PassagePage[], question: string, { meaning, about = [], limit = 4, each = 2, without, open }: { /** Without it only words count. */ readonly meaning?: Meaning; /** The architecture on the canvas: its pages come before those of another one. */ readonly open?: string; /** Addresses of resources the question is about. */ readonly about?: readonly string[]; readonly limit?: number; /** At most this many of one page. */ readonly each?: number; readonly without?: string } = {}): Passage[] {
		const seen = new Set(pages.map(page => page.path)); for (const path of this.held.keys()) { if (!seen.has(path)) { this.held.delete(path); } }
		const wanted = [...new Set([...wordsOf(question), ...about.flatMap(wordsOf)])]; if (!wanted.length) { return []; }
		const used = pages.filter(page => page.path !== without); const all = used.flatMap(page => this.count(page).parts.map(item => ({ item, page, counts: item.counts, length: item.length, part: item.part }))); if (!all.length) { return []; }
		const usual = all.reduce((sum, item) => sum + item.length, 0) / all.length; const rare = new Map(wanted.map(word => { const having = all.reduce((sum, item) => sum + (item.counts.has(word) ? 1 : 0), 0); return [word, having ? Math.log(1 + (all.length - having + .5) / (having + .5)) : 0]; }));
		const whole = wanted.reduce((sum, word) => sum + rare.get(word)!, 0); const tagged = new Set(about);
		const here = ({ architectures: own = [] }: PassagePage) => open === undefined || !own.length ? 1 : own.some(name => name.toLowerCase() === open.toLowerCase()) ? 1.25 : .8;
		const scored = all.map(item => {
			let score = 0; let met = 0; for (const word of wanted) { const count = item.counts.get(word); if (count) { score += rare.get(word)! * count * (K1 + 1) / (count + K1 * (1 - B + B * item.length / usual)); met += rare.get(word)!; } }
			const named = !!item.page.resources?.some(address => tagged.has(address));
			// One shared word in a long question is chance, not an answer.
			return { ...item, score: score * (named ? 1.6 : 1) * here(item.page), fits: named && score > 0 || met >= whole * .34 };
		}).filter(item => item.score > 0 && item.fits);
		const top = Math.max(0, ...scored.map(item => item.score)); const strong = scored.filter(item => item.score >= top * .6); const linked = new Set(strong.flatMap(item => item.page.links ?? []));
		const order = (a: { score: number; part: Part }, b: { score: number; part: Part }) => b.score - a.score || a.part.path.localeCompare(b.part.path) || a.part.line - b.part.line;
		const byWords = scored.map(item => ({ ...item, score: item.score * (linked.has(item.page.path) ? 1.15 : 1) })).filter(item => item.score >= top * .35).sort(order);
		const fused = new Map<Part, { part: Part; page: PassagePage; score: number }>(); const add = (list: readonly { part: Part; page: PassagePage }[]) => list.slice(0, RANKED).forEach(({ part, page }, rank) => { const known = fused.get(part); fused.set(part, { part, page, score: (known?.score ?? 0) + 1 / (FUSE + rank + 1) }); });
		add(byWords); if (meaning) { add(this.byMeaning(all, question, meaning, here).sort(order)); }
		const counted = new Map<string, number>(); const out: Passage[] = [];
		for (const { part, page, score } of [...fused.values()].sort(order)) {
			if (out.length >= limit) { break; } const taken = counted.get(page.path) ?? 0; if (taken >= each) { continue; }
			counted.set(page.path, taken + 1); out.push({ ...part, score, ...(page.architectures?.length ? { architectures: page.architectures } : {}) });
		}
		return out;
	}
	private byMeaning(all: readonly { readonly item: Counted['parts'][number]; readonly part: Part; readonly page: PassagePage }[], question: string, meaning: Meaning, here: (page: PassagePage) => number) {
		const asked = meaning.of(question); if (!asked) { return []; }
		const near = all.map(({ item, part, page }) => { if (item.meaning === undefined) { item.meaning = meaning.of([page.title, part.heading, part.text].join('\n')) ?? null; } return { part, page, near: nearness(asked, item.meaning ?? undefined) }; });
		const best = Math.max(0, ...near.map(item => item.near)); return near.filter(item => item.near >= NEAR && item.near >= best * NEAR_BEST).map(({ part, page, near }) => ({ part, page, score: near * here(page) }));
	}
}

/** The passages as the model reads them, each with the place it came from. */
export function passagesText(passages: readonly Passage[], max = 5000, place?: (passage: Passage) => string): string | undefined {
	let out = ''; let own = 0; for (const passage of passages) { const most = passage.score === Infinity ? MAX_WHOLE : MAX_PART; const { path, heading, line, text, title } = passage; const at = path.startsWith('canvas:') ? 'canvas note ' + JSON.stringify(title) : `${path}:${line}`; const next = `[${at}${heading ? ' · ' + heading : ''}${place ? ' · ' + place(passage) : ''}]\n${text.length > most ? text.slice(0, most) + (most === MAX_PART ? ' …' : '\n… (cut here, read the file for the rest)') : text}`; if (passage.score === Infinity ? own && own + next.length > MAX_ALL_WHOLE : out && out.length - own + next.length > max) { continue; } if (passage.score === Infinity) { own += next.length + 2; } out += (out ? '\n\n' : '') + next; } return out || undefined;
}
