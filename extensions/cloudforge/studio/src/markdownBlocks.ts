/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Markdown that documentation pages are stored as. One reader and one writer serve the page editor, the
// cards on the canvas and the document view, so a page always looks the same and nothing is lost in between.

import { markColours, type MarkColour } from './pageColours.ts';

export { markColours, type MarkColour };
export interface Marks { readonly link?: string; readonly bold?: true; readonly italic?: true; readonly underline?: true; readonly strike?: true; /** The colour of the letters. */ readonly colour?: MarkColour; readonly highlight?: MarkColour; readonly code?: true; /** The text is a formula, in TeX. */ readonly math?: true }
/** A run of text that looks the same throughout. A line break is a "\n" in the text. */
export interface Run { readonly text: string; readonly marks: Marks }

export const calloutKinds = { note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution' } as const;
export type CalloutKind = keyof typeof calloutKinds;
export type Align = 'left' | 'center' | 'right' | null;

export interface Cell { readonly runs: readonly Run[]; readonly colour?: MarkColour }
export interface ListEntry { readonly runs: readonly Run[]; readonly done?: boolean; readonly below: readonly Block[] }
export type Block =
	| { readonly type: 'paragraph'; readonly runs: readonly Run[] }
	| { readonly type: 'heading'; readonly level: number; readonly runs: readonly Run[] }
	| { readonly type: 'code'; readonly language: string; readonly text: string }
	| { readonly type: 'rule' }
	| { readonly type: 'quote'; readonly blocks: readonly Block[] }
	| { readonly type: 'callout'; readonly kind: CalloutKind; readonly blocks: readonly Block[] }
	/** A line that opens and closes what is below it. */ | { readonly type: 'toggle'; readonly open: boolean; readonly runs: readonly Run[]; readonly blocks: readonly Block[] }
	/** Blocks that belong together. */ | { readonly type: 'group'; readonly blocks: readonly Block[] }
	/** Two to four columns beside each other. The widths are shares, such as 2 and 1. */ | { readonly type: 'columns'; readonly widths?: readonly number[]; readonly columns: readonly (readonly Block[])[] }
	| { readonly type: 'table'; readonly align: readonly Align[]; /** The first row is the header. */ readonly rows: readonly (readonly Cell[])[]; /** The heading of the column the table is grouped by when it shows as a board. */ readonly board?: string }
	| { readonly type: 'list'; readonly ordered: boolean; readonly start: number; readonly items: readonly ListEntry[] };

/** Links that may be opened: secure web pages, mail, and "#…" for another element on the canvas. */
export const safeLink = (link: string) => /^(?:https:\/\/[^\s<>"]+|mailto:[^\s<>"]+|#[^\s<>"]+)$/i.test(link);

// --- Reading text ---------------------------------------------------------------------------------------------

const tags: Record<string, Marks> = { b: { bold: true }, strong: { bold: true }, i: { italic: true }, em: { italic: true }, u: { underline: true }, s: { strike: true }, del: { strike: true }, mark: { highlight: 'yellow' } };
const spaced = (text: string) => !text || /^\s|\s$/.test(text);

/** Where `mark` closes, looking past code, escapes and longer runs of the same character. */
function closing(text: string, from: number, mark: string): number {
	const sign = mark[0];
	for (let at = from; at < text.length;) {
		if (text[at] === '\\') { at += 2; continue; }
		if (text[at] === '`') { const ticks = /^`+/.exec(text.slice(at))![0]; const end = text.indexOf(ticks, at + ticks.length); at = end < 0 ? at + ticks.length : end + ticks.length; continue; }
		if (text[at] === sign) {
			let end = at; while (text[end] === sign) { end++; }
			const length = end - at;
			if (length === mark.length && !/\s/.test(text[at - 1])) { return at; }
			// "**a *b***": the inner one closes first, so the outer one is at the end of the run.
			if (length > mark.length && at > from && !/\s/.test(text[at - 1])) { return mark.length === 2 ? end - 2 : at; }
			at = end; continue;
		}
		at++;
	}
	return -1;
}

export function readText(text: string, marks: Marks = {}): Run[] {
	const out: Run[] = []; let plain = '';
	const flush = () => { if (plain) { out.push({ text: plain, marks }); plain = ''; } };
	const inner = (part: string, more: Marks) => { flush(); out.push(...readText(part, { ...marks, ...more })); };
	for (let at = 0; at < text.length;) {
		const rest = text.slice(at); const char = text[at];
		if (char === '\\' && /[!-/:-@[-`{-~]/.test(text[at + 1] ?? '')) { plain += text[at + 1]; at += 2; continue; }
		if (char === '`') {
			const ticks = /^`+/.exec(rest)![0]; const end = rest.indexOf(ticks, ticks.length);
			if (end > 0) { flush(); const code = rest.slice(ticks.length, end); out.push({ text: ticks.length > 1 ? code.replace(/^ (.*) $/s, '$1') : code, marks: { ...marks, code: true } }); at += end + ticks.length; continue; }
			plain += ticks; at += ticks.length; continue;
		}
		if (char === '$') {
			// "$5 and $10", "$HOME/$USER" and "${name}" are money and variables, not formulas.
			const math = text[at - 1] === '$' ? null : /^\$(?![\s${])((?:\\.|[^$\\\n]){0,400}?(?:\\.|[^$\\\s]))\$(?![\p{L}\p{N}{$(])/u.exec(rest);
			if (math && !/`|^\d[\d.,]*\s*[km]?\s+\p{L}/iu.test(math[1])) { flush(); out.push({ text: math[1], marks: { ...marks, math: true } }); at += math[0].length; continue; }
		}
		if (char === '<') {
			const line = /^<br\s*\/?>/i.exec(rest); if (line) { plain += '\n'; at += line[0].length; continue; }
			const colour = new RegExp(`^<span class="(${markColours.join('|')})">`).exec(rest);
			if (colour) { const end = rest.indexOf('</span>', colour[0].length); if (end > colour[0].length) { inner(rest.slice(colour[0].length, end), { colour: colour[1] as MarkColour }); at += end + 7; continue; } }
			const tag = /^<(b|strong|i|em|u|s|del|mark)(?: class="([a-z]+)")?>/i.exec(rest);
			if (tag) {
				const name = tag[1].toLowerCase(); const end = rest.toLowerCase().indexOf('</' + name + '>', tag[0].length);
				if (end > tag[0].length) { inner(rest.slice(tag[0].length, end), name === 'mark' && markColours.includes(tag[2] as MarkColour) ? { highlight: tag[2] as MarkColour } : tags[name]); at += end + name.length + 3; continue; }
			}
		}
		if (char === '*' || char === '_' || (char === '~' && text[at + 1] === '~') || (char === '=' && text[at + 1] === '=')) {
			const run = /^([*_~=])\1*/.exec(rest)![0]; const word = /[\p{L}\p{N}]/u;
			// "snake_case" is a name, not emphasis.
			const open = char !== '_' || !word.test(text[at - 1] ?? '');
			const size = char === '*' || char === '_' ? Math.min(3, run.length) : run.length === 2 ? 2 : 0;
			let done = false;
			if (open && size && run.length <= 3) {
				const mark = char.repeat(size); let end = -1;
				if (size === 3) { const same = rest.indexOf(mark, 3); end = same > 0 ? at + same : -1; } else { end = closing(text, at + size, mark); }
				if (char === '_' && end > 0 && word.test(text[end + size] ?? '')) { end = -1; }
				const part = end > 0 ? text.slice(at + size, end) : '';
				if (end > 0 && !spaced(part)) { inner(part, char === '~' ? { strike: true } : char === '=' ? { highlight: 'yellow' } : size === 3 ? { bold: true, italic: true } : size === 2 ? { bold: true } : { italic: true }); at = end + size; done = true; }
			}
			if (!done) { plain += run; at += run.length; }
			continue;
		}
		if (char === '[' && !marks.link) {
			const link = /^\[((?:\\.|(`+)(?!`)[^\n]*?[^`]\2(?!`)|[^\]\\`])+)\]\(((?:[^\s()]|\([^\s()]*\))+)\)/.exec(rest);
			if (link && safeLink(link[3])) { inner(link[1], { link: link[3] }); at += link[0].length; continue; }
		}
		if (char === 'h' && !marks.link && !/[\p{L}\p{N}]/u.test(text[at - 1] ?? '')) {
			const bare = /^https:\/\/[^\s<>"|*`\\]*[^\s<>"|*`\\.,;:!?)\]]/.exec(rest);
			if (bare && bare[0].length > 8) { flush(); out.push({ text: bare[0], marks: { ...marks, link: bare[0] } }); at += bare[0].length; continue; }
		}
		plain += char; at++;
	}
	flush(); return joined(out);
}

const keys = ['link', 'bold', 'italic', 'underline', 'strike', 'colour', 'highlight', 'code', 'math'] as const;
const same = (a: Marks, b: Marks) => keys.every(key => a[key] === b[key]);
export function joined(runs: readonly Run[]): Run[] {
	const out: Run[] = [];
	for (const run of runs) { if (!run.text) { continue; } const last = out.at(-1); if (last && !run.marks.math && same(last.marks, run.marks)) { out[out.length - 1] = { text: last.text + run.text, marks: last.marks }; } else { out.push(run); } }
	return out;
}
export const plainText = (runs: readonly Run[]) => runs.map(run => run.text).join('');

// --- Writing text ---------------------------------------------------------------------------------------------

/** A mark does not start or end on a space, so spaces at its edges lose it. */
function trimmed(runs: readonly Run[]): Run[] {
	const chars = joined(runs).flatMap(run => (run.marks.math ? [run.text] : [...run.text]).map(text => ({ text, marks: { ...run.marks } as Record<string, unknown> })));
	for (const key of keys) {
		if (key === 'code' || key === 'math') { continue; }
		for (let from = 0; from < chars.length;) {
			const value = chars[from].marks[key]; if (!value) { from++; continue; }
			let to = from; while (to < chars.length && chars[to].marks[key] === value) { to++; }
			for (let at = from; at < to && /\s/.test(chars[at].text); at++) { delete chars[at].marks[key]; }
			for (let at = to - 1; at >= from && /\s/.test(chars[at].text); at--) { delete chars[at].marks[key]; }
			from = to;
		}
	}
	return joined(chars as Run[]);
}

const escaped = (text: string) => text.replace(/[\\`*]/g, '\\$&').replace(/~~/g, '\\~\\~').replace(/==/g, '\\=\\=').replace(/(^|[^\p{L}\p{N}])(_+)/gu, (_, before: string, marks: string) => before + marks.replace(/_/g, '\\_')).replace(/\[(?=[^\]]*\]\()/g, '\\[').replace(/<(?=\/?(?:br|b|strong|i|em|u|s|del|mark)\b|\/span>|span class=")/gi, '\\<');

function written(runs: readonly Run[], html: boolean, dollars = false): string {
	const open: (typeof keys[number])[] = []; const values: unknown[] = []; let out = ''; const ends: string[] = [];
	const close = (depth: number) => { while (open.length > depth) { open.pop(); values.pop(); out += ends.pop(); } };
	for (const { text, marks } of runs) {
		const wanted = keys.filter(key => key !== 'code' && key !== 'math' && marks[key]); let depth = 0;
		while (depth < open.length && open[depth] === wanted[depth] && values[depth] === marks[wanted[depth]]) { depth++; }
		close(depth);
		for (const key of wanted.slice(depth)) {
			const [start, end] = key === 'link' ? ['[', `](${marks.link})`] : key === 'bold' ? html ? ['<b>', '</b>'] : ['**', '**'] : key === 'italic' ? html ? ['<i>', '</i>'] : ['*', '*'] : key === 'underline' ? ['<u>', '</u>'] : key === 'strike' ? html ? ['<s>', '</s>'] : ['~~', '~~']
				: key === 'colour' ? [`<span class="${marks.colour}">`, '</span>'] : marks.highlight === 'yellow' && !html ? ['==', '=='] : [`<mark class="${marks.highlight}">`, '</mark>'];
			out += start; ends.push(end); open.push(key); values.push(marks[key]);
		}
		if (marks.math) { out += '$' + text + '$'; }
		else if (marks.code) { const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(match => match[0].length)); const ticks = '`'.repeat(longest + 1); out += longest || /^ .* $/s.test(text) ? ticks + (longest ? ' ' + text + ' ' : text) + ticks : ticks + text + ticks; }
		else if (marks.link && text === marks.link && !html) { out += text; }
		else { const plain = dollars ? escaped(text).replace(/\$/g, '\\$') : escaped(text); out += marks.link ? plain.replace(/\]/g, '\\]') : plain; }
	}
	close(0);
	// A web address on its own needs no brackets.
	return html ? out : out.replace(/\[(https:\/\/[^\]\s]+)\]\(\1\)/g, '$1');
}

export function writeText(runs: readonly Run[]): string {
	const clean = trimmed(runs); const kept = (text: string) => { const back = readText(text); return back.length === clean.length && back.every((run, index) => run.text === clean[index].text && same(run.marks, clean[index].marks)); };
	// Some neighbours cannot be told apart with asterisks alone; tags always can. Two dollar signs in plain text could read as a formula.
	const dollars = clean.some(run => !run.marks.math && !run.marks.code && run.text.includes('$')); const ways = [() => written(clean, false), ...(dollars ? [() => written(clean, false, true)] : []), () => written(clean, true), ...(dollars ? [() => written(clean, true, true)] : [])];
	let last = ''; for (const way of ways) { last = way(); if (kept(last)) { return last; } } return last;
}

// --- Reading pages --------------------------------------------------------------------------------------------

const itemLine = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(?:\[([ xX])\](?:\s+|$))?(.*))?$/;
const isItem = (line: string) => /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/.test(line) && !isRule(line);
export const MAX_COLUMNS = 4;
const isGroup = (line: string) => /^<!-- group -->\s*$/.test(line);
const isRule = (line: string) => /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
const isBlock = (line: string) => /^(?:#{1,6}\s|\s*(?:```|~~~)|>|<!-- (?:table |\/?group -->|columns[ \d.]*-->|column -->|\/columns -->)|\$\$|<details(?: open)?>|<\/details>)/.test(line) || isRule(line) || isItem(line);
const isDivision = (line: string | undefined) => !!line && line.includes('-') && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(line);
const width = (space: string) => space.replace(/\t/g, '    ').length;

/** The cells of a table row. A pipe inside code or after a backslash belongs to the text. */
export function rowCells(row: string): string[] {
	const text = row.trim(); const out: string[] = []; let cell = ''; let code = '';
	for (let at = text[0] === '|' ? 1 : 0; at < text.length; at++) {
		if (text[at] === '\\') { if (text[at + 1] === '|') { cell += '|'; } else { cell += text[at] + (text[at + 1] ?? ''); } at++; continue; }
		if (text[at] === '`') { const ticks = /^`+/.exec(text.slice(at))![0]; code = code === ticks ? '' : code || (text.indexOf(ticks, at + ticks.length) > 0 ? ticks : ''); cell += ticks; at += ticks.length - 1; continue; }
		if (text[at] === '|' && !code) { out.push(cell.trim()); cell = ''; if (at === text.length - 1) { return out; } continue; }
		cell += text[at];
	}
	out.push(cell.trim()); return out;
}

/** `each` hears which lines every block (or every pair of joined lists) was read from: up to, not including, `to`. */
export function readPage(text: string, depth = 0, each?: (blocks: readonly Block[], from: number, to: number) => void): Block[] {
	const lines = text.replace(/\r\n?/g, '\n').split('\n'); const out: Block[] = []; let at = 0; let seen = 0; let start = 0;
	const tell = () => { if (out.length > seen) { each?.(out.slice(seen), start, Math.min(at, lines.length)); seen = out.length; } start = at; };
	while (at < lines.length) {
		tell(); const line = lines[at];
		if (!line.trim()) { at++; continue; }
		// Code below a list item is indented along with it; it reads as a block of its own.
		const fence = /^(\s*)(`{3,}|~{3,})\s*([^`]*)$/.exec(line);
		if (fence) { const code: string[] = []; const inside = new RegExp(`^\\s{0,${fence[1].length}}`); at++; while (at < lines.length && !(lines[at].trimStart().startsWith(fence[2]) && !lines[at].trimStart().slice(fence[2].length).trim())) { code.push(lines[at++].replace(inside, '')); } at++; out.push({ type: 'code', language: fence[3].trim().split(/\s/)[0].toLowerCase().slice(0, 30), text: code.join('\n') }); continue; }
		// A formula on lines of its own, the way most Markdown writes it.
		if (/^\s*\$\$/.test(line)) {
			const one = /^\s*\$\$(.+?)\$\$\s*$/.exec(line); if (one) { out.push({ type: 'code', language: 'math', text: one[1].trim() }); at++; continue; }
			const end = lines.findIndex((next, index) => index > at && /\$\$\s*$/.test(next)); if (end > 0) { out.push({ type: 'code', language: 'math', text: [line.replace(/^\s*\$\$/, ''), ...lines.slice(at + 1, end), lines[end].replace(/\$\$\s*$/, '')].join('\n').replace(/^\s*\n|\n\s*$/g, '').trim() }); at = end + 1; continue; }
		}
		if (depth < 6 && isGroup(line)) {
			// A group that never ends is not a group.
			let end = at + 1; let deep = 1; let code = '';
			for (; end < lines.length; end++) { const mark = /^\s*(`{3,}|~{3,})/.exec(lines[end])?.[1]; if (mark && (!code || mark.startsWith(code))) { code = code ? '' : mark; } if (code) { continue; } if (isGroup(lines[end])) { deep++; } else if (/^<!-- \/group -->\s*$/.test(lines[end]) && !--deep) { break; } }
			if (end < lines.length) { out.push({ type: 'group', blocks: readPage(lines.slice(at + 1, end).join('\n'), depth + 1) }); at = end + 1; continue; }
		}
		const columns = depth < 6 && /^<!-- columns([ \d.]*) ?-->\s*$/.exec(line);
		if (columns) {
			// Like a toggle: without its own end it is not a set of columns, and what follows stays as it is.
			let end = at + 1; let deep = 1; let code = ''; const starts: number[] = [];
			for (; end < lines.length; end++) { const mark = /^\s*(`{3,}|~{3,})/.exec(lines[end])?.[1]; if (mark && (!code || mark.startsWith(code))) { code = code ? '' : mark; } if (code) { continue; } if (/^<!-- columns[ \d.]*-->\s*$/.test(lines[end])) { deep++; } else if (/^<!-- \/columns -->\s*$/.test(lines[end]) && !--deep) { break; } else if (deep === 1 && /^<!-- column -->\s*$/.test(lines[end])) { starts.push(end); } }
			if (end < lines.length && starts.length > 1 && starts.length <= MAX_COLUMNS && !lines.slice(at + 1, starts[0]).some(before => before.trim())) {
				const widths = columns[1].trim().split(/\s+/).map(Number); out.push({ type: 'columns', ...(widths.length === starts.length && widths.every(width => width > 0) ? { widths } : {}), columns: starts.map((start, index) => readPage(lines.slice(start + 1, starts[index + 1] ?? end).join('\n'), depth + 1)) }); at = end + 1; continue;
			}
		}
		const heading = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
		if (heading) { out.push({ type: 'heading', level: heading[1].length, runs: readText(heading[2]) }); at++; continue; }
		if (isRule(line)) { out.push({ type: 'rule' }); at++; continue; }
		const toggle = depth < 6 && /^<details( open)?>\s*(<summary>.*)?$/.exec(line);
		if (toggle) {
			// Everything up to its own end belongs to it. A toggle that never ends is text, so nothing below it disappears.
			let end = at + 1; let deep = 1; let code = ''; for (; end < lines.length; end++) { const mark = /^\s*(`{3,}|~{3,})/.exec(lines[end])?.[1]; if (mark && (!code || mark.startsWith(code))) { code = code ? '' : mark; } if (code) { continue; } if (/^<details(?: open)?>/.test(lines[end])) { deep++; } else if (/^<\/details>\s*$/.test(lines[end]) && !--deep) { break; } }
			const first = toggle[2] ? at : at + 1; const summary = /^(?:<details(?: open)?>)?\s*<summary>(.*?)<\/summary>\s*$/.exec(lines[first] ?? '');
			if (end < lines.length && summary && first < end) { out.push({ type: 'toggle', open: !!toggle[1], runs: readText(summary[1]), blocks: readPage(lines.slice(first + 1, end).join('\n'), depth + 1) }); at = end + 1; continue; }
		}
		if (line[0] === '>' && depth < 6) {
			const quote: string[] = []; while (at < lines.length && lines[at][0] === '>') { quote.push(lines[at++].replace(/^>\s?/, '')); }
			const kind = /^\s*\[!([a-z]+)\]\s*$/i.exec(quote[0])?.[1].toLowerCase();
			out.push(kind && Object.hasOwn(calloutKinds, kind) ? { type: 'callout', kind: kind as CalloutKind, blocks: readPage(quote.slice(1).join('\n'), depth + 1) } : { type: 'quote', blocks: readPage(quote.join('\n'), depth + 1) }); continue;
		}
		const noted = /^<!-- table (\{.*\}) -->\s*$/.exec(line); const top = noted ? at + 1 : at;
		if (lines[top]?.includes('|') && isDivision(lines[top + 1])) {
			let extra: { board?: unknown; colours?: Record<string, unknown> } = {}; try { extra = noted ? JSON.parse(noted[1]) : {}; } catch { /* A note broken by hand is ignored; the table is still there. */ }
			const head = rowCells(lines[top]); const align = rowCells(lines[top + 1]).map((cell): Align => /^:.*:$/.test(cell) ? 'center' : cell.endsWith(':') ? 'right' : cell[0] === ':' ? 'left' : null);
			const source = [head]; at = top + 2; while (at < lines.length && lines[at].includes('|') && lines[at].trim()) { source.push(rowCells(lines[at++])); }
			out.push({ type: 'table', align: head.map((_, index) => align[index] ?? null), ...(typeof extra.board === 'string' ? { board: extra.board } : {}),
				rows: source.map((row, y) => head.map((_, x): Cell => { const colour = extra.colours?.[y + '.' + x]; return { runs: readText(row[x] ?? ''), ...(markColours.includes(colour as MarkColour) ? { colour: colour as MarkColour } : {}) }; })) }); continue;
		}
		if (noted) { at++; continue; }
		if (isItem(line)) {
			interface Open { indent: number; runs: string[]; done?: boolean; ordered: boolean; start: number; below: Open[] }
			const root: Open[] = []; const open: { indent: number; list: Open[] }[] = [{ indent: -1, list: root }]; let last: Open | undefined;
			for (; at < lines.length; at++) {
				if (!lines[at].trim()) { const next = lines.slice(at).find(rest => rest.trim()); if (next && isItem(next) && last && /\d/.test(itemLine.exec(next)![2]) === (width(itemLine.exec(next)![1]) > last.indent ? /\d/.test(itemLine.exec(next)![2]) : last.ordered)) { continue; } break; }
				const item = isItem(lines[at]) ? itemLine.exec(lines[at]) : null;
				if (!item) { if (last && width(/^\s*/.exec(lines[at])![0]) > last.indent + 1 && !isBlock(lines[at].trim())) { last.runs.push(lines[at].trim()); continue; } break; }
				const indent = width(item[1]); while (open.length > 1 && indent <= open.at(-1)!.indent) { open.pop(); }
				last = { indent, runs: [item[4] ?? ''], ordered: /\d/.test(item[2]), start: parseInt(item[2], 10) || (item[2][0] === '0' ? 0 : 1), below: [], ...(item[3] ? { done: item[3] !== ' ' } : {}) }; open.at(-1)!.list.push(last); open.push({ indent, list: last.below });
			}
			const lists = (items: readonly Open[]): Block[] => {
				const groups: Open[][] = []; for (const item of items) { if (groups.at(-1)?.[0].ordered === item.ordered) { groups.at(-1)!.push(item); } else { groups.push([item]); } }
				return groups.map(group => ({ type: 'list', ordered: group[0].ordered, start: group[0].start, items: group.map(item => ({ runs: readText(item.runs.join('\n')), ...(item.done === undefined ? {} : { done: item.done }), below: lists(item.below) })) }));
			};
			out.push(...lists(root)); continue;
		}
		const paragraph = [line]; at++; while (at < lines.length && lines[at].trim() && !isBlock(lines[at]) && !(lines[at].includes('|') && isDivision(lines[at + 1]))) { paragraph.push(lines[at++]); }
		out.push({ type: 'paragraph', runs: readText(paragraph.map(part => part.replace(/^\s+|\s+$/g, '')).join('\n')) });
	}
	tell(); return out;
}

// --- Writing pages -------------------------------------------------------------------------------------------

/** Text that would read as a heading, a list or the like gets a backslash in front. */
const safeLines = (text: string) => text.split('\n').map(line => line.replace(/^\s+/, '')).filter((line, index, all) => line || index === all.length - 1 && all.length === 1).map(line => isBlock(line) || isDivision(line) || /^\[!/.test(line) ? /^\d/.test(line) ? line.replace(/^(\d+)([.)])/, '$1\\$2') : '\\' + line : line).join('\n');
const single = (runs: readonly Run[]) => writeText(runs.map(run => ({ ...run, text: run.text.replace(/\s*\n\s*/g, ' ') }))).trim();

export function writePage(blocks: readonly Block[]): string {
	const out: string[] = [];
	blocks.forEach((block, index) => {
		const text = writeBlock(block); if (!text) { return; }
		// Two lists in a row would read as one.
		const before = blocks[index - 1]; if (block.type === 'list' && before?.type === 'list' && before.ordered === block.ordered && out.length) { out.push('<!-- -->'); }
		out.push(text);
	});
	return out.join('\n\n');
}

function writeBlock(block: Block): string {
	switch (block.type) {
		case 'paragraph': return safeLines(writeText(block.runs));
		case 'heading': return '#'.repeat(block.level) + ' ' + single(block.runs);
		case 'rule': return '---';
		case 'code': { const fence = '`'.repeat(Math.max(3, ...[...block.text.matchAll(/^`+/gm)].map(match => match[0].length + 1))); return fence + block.language + '\n' + block.text + '\n' + fence; }
		case 'quote': case 'callout': return [...(block.type === 'callout' ? [`[!${block.kind.toUpperCase()}]`] : []), ...writePage(block.blocks).split('\n')].map(line => line ? '> ' + line : '>').join('\n');
		case 'toggle': { const inside = writePage(block.blocks); return `<details${block.open ? ' open' : ''}>\n<summary>${single(block.runs).replace(/<(?=\/summary>)/g, '\\<')}</summary>\n${inside ? '\n' + inside + '\n' : ''}\n</details>`; }
		case 'group': { const inside = writePage(block.blocks); return '<!-- group -->\n\n' + (inside ? inside + '\n\n' : '') + '<!-- /group -->'; }
		// A viewer that does not know columns shows them below each other.
		case 'columns': return [`<!-- columns${block.widths ? ' ' + block.widths.join(' ') : ''} -->`, ...block.columns.flatMap(column => { const text = writePage(column); return ['<!-- column -->', ...(text ? [text] : [])]; }), '<!-- /columns -->'].join('\n\n');
		case 'list': return writeList(block, '');
		case 'table': {
			const cell = (runs: readonly Run[]) => writeText(runs).trim().replace(/\n/g, '<br>').replace(/\|/g, '\\|') || ' '; const row = (cells: readonly string[]) => '| ' + cells.join(' | ') + ' |';
			const colours = Object.fromEntries(block.rows.flatMap((cells, y) => cells.flatMap((item, x) => item.colour ? [[y + '.' + x, item.colour]] : [])));
			const extra = { ...(block.board ? { board: block.board } : {}), ...(Object.keys(colours).length ? { colours } : {}) };
			return [...(Object.keys(extra).length ? [`<!-- table ${JSON.stringify(extra).replace(/--/g, '\\u002d\\u002d')} -->`] : []), row(block.rows[0].map(item => cell(item.runs))), row(block.align.map(align => align === 'center' ? ':---:' : align === 'right' ? '---:' : align === 'left' ? ':---' : '---')), ...block.rows.slice(1).map(cells => row(cells.map(item => cell(item.runs))))].join('\n');
		}
	}
}

function writeList(list: Extract<Block, { type: 'list' }>, indent: string): string {
	return list.items.map((item, index) => {
		const mark = list.ordered ? list.start + index + '. ' : '- '; const inside = indent + ' '.repeat(list.ordered ? Math.max(3, mark.length) : 2);
		const text = writeText(item.runs).split('\n').map(line => line.trim()).filter((line, at) => line || !at).map((line, at) => at ? inside + (isBlock(line) ? '\\' + line : line) : /^\[[ xX]\](?:\s|$)/.test(line) || isBlock(line) ? '\\' + line : line).join('\n');
		return indent + mark + (item.done === undefined ? '' : item.done ? '[x] ' : '[ ] ') + text + item.below.map(block => block.type === 'list' ? '\n' + writeList(block, inside) : '').join('');
	}).join('\n');
}
