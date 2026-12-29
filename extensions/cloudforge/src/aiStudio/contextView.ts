/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The two pages beside a conversation: what fills it, and the earlier ones. Pure, tested with `node --test`.
// The idea of the first is OpenCode's Context tab; the numbers come from the same place in the engine.

import { escapeHtml } from '../agent/agentModel.ts';
import { plainTool, type Breakdown, type Part } from './agentParts.ts';
import { chatFill, toolLabel, type ThreadPart } from './aiStudioModel.ts';

/** One call of the model: what it read, and how much of that it still had from the call before. */
export interface Step { readonly read: number; readonly added: number; readonly cached: number; readonly group?: string; readonly label: string }

/** What the engine says about one chat. */
export interface ContextUse extends Breakdown {
	readonly model?: string;
	/** What the model counted itself. 0 when it never answered, or does not say. */
	readonly counted: number;
	/** What the engine makes of all parts together. */
	readonly estimated: number;
	readonly groups: readonly { readonly id: string; readonly tokens: number; readonly count: number; readonly items: readonly Part[] }[];
	readonly cache: { readonly last: number; readonly lastAll: number; readonly chat: number; readonly chatAll: number };
	readonly steps: readonly Step[];
	readonly summaries: number;
	readonly cost: number;
}

export interface Chat {
	readonly id: string;
	readonly title: string;
	readonly updated: number;
	/** An agent works on it in CloudForge Agents or in another window. */
	readonly elsewhere: boolean;
	/** Something happened in it since the person last looked. */
	readonly unread?: boolean;
	/** The architecture it is about, when that is not the open one. */
	readonly where?: string;
}

interface Kind { readonly id: string; readonly name: string; readonly about: string; /** Goes along with every message. */ readonly setup?: boolean }

/** In the order of the bar. The first eight have a colour of their own, in an order that colour blind people can follow. */
const KINDS: readonly Kind[] = [
	{ id: 'tools', name: 'Tool descriptions', about: 'What each tool does and how to call it.', setup: true },
	{ id: 'rules', name: 'Rules for the agent', about: 'How CloudForge\'s agent works, the open folder and the date.', setup: true },
	{ id: 'skills', name: 'Skills it has read', about: 'Guides the agent looked up for this work.' },
	{ id: 'talk', name: 'Messages', about: 'What you and the agent wrote, with the parts of your design that went along.' },
	{ id: 'results', name: 'Tool results', about: 'What the agent asked CloudForge, and the answers.' },
	{ id: 'files', name: 'Files', about: 'Files the agent read or changed.' },
	{ id: 'summary', name: 'Summary of earlier messages', about: 'Stands in for the start of the chat.' },
	{ id: 'thinking', name: 'Thinking', about: 'The model\'s own notes before it answers.' },
	{ id: 'shell', name: 'Commands', about: 'Commands the agent ran, and what they printed.' },
	{ id: 'helpers', name: 'Helper agents', about: 'What other agents reported back.' },
	{ id: 'media', name: 'Pictures and documents', about: 'Pictures and PDF files in the chat.' },
	{ id: 'notes', name: 'Notes from the engine', about: 'Short notes, such as a change of model.' },
	{ id: 'project', name: 'Project instructions', about: 'AGENTS.md files.', setup: true },
	{ id: 'servers', name: 'Tool server instructions', about: 'What connected tool servers say about themselves.', setup: true },
	{ id: 'rest', name: 'Not assigned', about: 'The model counted more than the parts add up to.' }
];
const COLOURED = 8;

/** The engine's names for the groups. */
const ENGINE: Readonly<Record<string, string>> = {
	cm_catalog: 'tools', baseline: 'rules', skills: 'skills', chat: 'talk', codemode: 'results', files: 'files', compaction: 'summary', reasoning: 'thinking',
	shell: 'shell', agents: 'helpers', media: 'media', notices: 'notes', agents_global: 'project', agents_local: 'project', mcp: 'servers'
};
const READS_SKILLS = new Set(['cloudforge_skill', 'cloudforge_superpower']);

export interface UseRow extends Kind { readonly tokens: number; readonly items: readonly Part[]; readonly colour: string }

const PARTS: readonly (readonly [RegExp, string])[] = [
	[/^Agent prompt: (.+)$/, 'Instructions of the agent'], [/^Base harness prompt$/, 'Instructions of the agent'], [/^Model system prompt/, 'Instructions for this model'],
	[/^Model identity$/, 'Name of the model'], [/^environment$/, 'Folder, system and date'], [/^date$/, 'Date'], [/^Compaction checkpoint$|^Native compaction window$/, 'Summary']
];

function named(group: string, item: Part): string {
	if (group === 'tools' || group === 'results' || group === 'skills') { return toolLabel(plainTool(item.name)); }
	return PARTS.find(([known]) => known.test(item.name))?.[1] ?? item.name;
}

/** The groups that hold something, in a fixed order. Together they are what the model counted, when it did. */
export function useRows(use: ContextUse): { readonly rows: readonly UseRow[]; readonly total: number } {
	const found = new Map<string, { tokens: number; items: Part[] }>();
	const put = (id: string, tokens: number, items: readonly Part[]) => {
		const at = found.get(id) ?? { tokens: 0, items: [] };
		found.set(id, { tokens: at.tokens + tokens, items: [...at.items, ...items] });
	};
	for (const group of use.groups) {
		const id = ENGINE[group.id] ?? 'notes';
		if (id === 'results') {
			const skills = group.items.filter(item => READS_SKILLS.has(plainTool(item.name)));
			const read = skills.reduce((sum, item) => sum + item.tokens, 0);
			if (read) { put('skills', read, skills); }
			if (group.tokens > read) { put('results', group.tokens - read, group.items.filter(item => !skills.includes(item))); }
		} else { put(id, group.tokens, id === 'tools' && use.tools.length ? use.tools : group.items); }
	}
	// The parts are estimates. A little too much is spread over all of them; when they are far off, they stay as they are.
	const over = use.counted ? use.estimated / use.counted : 1;
	const scale = over > 1 && over <= 1.15 ? 1 / over : 1;
	const rest = Math.max(0, use.counted - use.estimated);
	if (rest) { put('rest', rest, []); }
	const rows = KINDS.flatMap((kind, index) => {
		const at = found.get(kind.id);
		const tokens = Math.round((at?.tokens ?? 0) * scale);
		return at && tokens > 0 ? [{ ...kind, tokens, colour: index < COLOURED ? kind.id : 'other', items: at.items.map(item => ({ name: named(kind.id, item), tokens: Math.round(item.tokens * scale) })).filter(item => item.tokens > 0).sort((a, b) => b.tokens - a.tokens) }] : [];
	});
	return { rows, total: rows.reduce((sum, row) => sum + row.tokens, 0) };
}

const short = (value: number): string => {
	const size = Math.abs(value);
	return size >= 1e6 ? `${Number((value / 1e6).toFixed(1))}M` : size >= 9950 ? `${Math.round(value / 1000)}k` : size >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
};
const share = (part: number, whole: number) => { const value = part / Math.max(1, whole) * 100; return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`; };
const swatch = (colour: string) => `<i class="use-${colour}" aria-hidden="true"></i>`;

/** Tiles by size. What is too small for a tile of its own shares the last column. */
function map(rows: readonly UseRow[], total: number): string {
	const sorted = [...rows].sort((a, b) => b.tokens - a.tokens);
	const large = sorted.filter((row, index) => index < 4 && row.tokens / total >= 0.12);
	const small = sorted.filter(row => !large.includes(row));
	const tile = (row: UseRow, plain = false) => `<button type="button" class="tile use-${row.colour}" data-show="${row.id}" data-grow="${row.tokens}" title="${escapeHtml(row.name)}: ${short(row.tokens)} tokens, ${share(row.tokens, total)}" aria-label="${escapeHtml(row.name)}, ${share(row.tokens, total)}. Show what is in it">${plain ? '' : `<span>${escapeHtml(row.name)}</span><b>${share(row.tokens, total)}</b>`}</button>`;
	const rest = small.reduce((sum, row) => sum + row.tokens, 0);
	return `<div class="map">${large.map(row => tile(row)).join('')}${small.length ? `<div class="pile" data-grow="${Math.max(rest, total * 0.08)}">${small.slice(0, 6).map(row => tile(row, small.length > 1)).join('')}</div>` : ''}</div>`;
}

const SHOWN_STEPS = 40;
const MODES = [{ id: 'added', label: 'Added' }, { id: 'read', label: 'Total' }, { id: 'cached', label: 'Read again' }] as const;

function chart(steps: readonly Step[]): string {
	if (!steps.length) { return ''; }
	const shown = steps.slice(-SHOWN_STEPS);
	const first = steps.length - shown.length + 1;
	const kind = (step: Step) => KINDS.find(item => item.id === ENGINE[step.group ?? ''])?.name.toLowerCase();
	const says = (step: Step, index: number) => `Call ${first + index}: ${step.added < 0 ? `${short(-step.added)} fewer than before` : `${short(step.added)} added${kind(step) ? `, mostly ${kind(step)}` : ''}`}. ${short(step.read)} in all, ${share(step.cached, step.read)} read again at the lower price.`;
	const plots = MODES.map(({ id, label }) => {
		const value = (step: Step) => id === 'cached' ? step.cached / Math.max(1, step.read) : Math.max(0, step[id]);
		const top = id === 'cached' ? 1 : Math.max(1, ...shown.map(value));
		return `<div class="plot" data-mode="${id}" role="img" aria-label="${label}, call ${first} to ${steps.length}"><span class="top">${id === 'cached' ? '100%' : short(top)}</span>${shown.map((step, index) => `<span class="bar" data-says="${escapeHtml(says(step, index))}"><i data-tall="${value(step) / top * 100}"></i></span>`).join('')}</div>`;
	}).join('');
	const table = `<details id="context-calls"><summary>Every call as a list</summary><div class="scroll"><table><thead><tr><th>Call</th><th>Added</th><th>Total</th><th>Read again</th></tr></thead><tbody>${shown.map((step, index) => `<tr><td>${first + index}</td><td>${short(step.added)}</td><td>${short(step.read)}</td><td>${share(step.cached, step.read)}</td></tr>`).join('')}</tbody></table></div></details>`;
	return `<section><div class="head"><h3>Over time</h3><span class="modes" role="group" aria-label="What the bars show">${MODES.map(({ id, label }) => `<button type="button" data-chart="${id}">${label}</button>`).join('')}</span></div>${plots}<p class="says muted small" data-usual="${escapeHtml(says(shown.at(-1)!, shown.length - 1))}">${escapeHtml(says(shown.at(-1)!, shown.length - 1))}</p>${table}</section>`;
}

function ledger(title: string, rows: readonly UseRow[], total: number): string {
	if (!rows.length) { return ''; }
	const line = (row: UseRow) => `${swatch(row.colour)}<span class="what">${escapeHtml(row.name)}</span><span class="track" aria-hidden="true"><i class="use-${row.colour}" data-wide="${row.tokens / total * 100}"></i></span><b>${short(row.tokens)}</b><span class="share">${share(row.tokens, total)}</span>`;
	return `<section><div class="head"><h3>${title}</h3><span class="muted small">${short(rows.reduce((sum, row) => sum + row.tokens, 0))}</span></div><div class="ledger">${[...rows].sort((a, b) => b.tokens - a.tokens).map(row => `<details id="context-${row.id}"><summary>${line(row)}</summary><p class="muted small">${escapeHtml(row.about)}</p>${row.items.length ? `<ul>${row.items.slice(0, 12).map(item => `<li><span title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span><b>${short(item.tokens)}</b></li>`).join('')}</ul>` : ''}</details>`).join('')}</div></section>`;
}

export const asideBar = (title: string, more = '', close = 'closeAside') => `<div class="aside-bar"><strong>${title}</strong>${more}<button type="button" class="icon-btn" data-action="${close}" title="Back to the chat" aria-label="Close ${title}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg></button></div>`;

/** What fills the chat. `model` is the name the person chose it by. */
export function renderContext(use: ContextUse | undefined, state: { readonly busy: boolean; readonly working: boolean; readonly model?: string; readonly measuring: boolean }): ThreadPart[] {
	const parts: ThreadPart[] = [{ key: 'bar', html: asideBar('Context') }];
	const { rows, total } = use ? useRows(use) : { rows: [], total: 0 };
	if (!use || !total) {
		return [...parts, { key: 'none', html: `<p class="muted">${state.measuring ? '<span class="spin" aria-hidden="true"></span> Measuring this chat…' : 'Nothing is measured yet. After the first answer you see here what the model reads with each message, and what fills up the chat.'}</p>` }];
	}
	const fill = chatFill(use, state.working);
	const limit = Math.max(use.full || use.limit, total);
	const off = state.busy || state.working ? ' disabled' : '';
	const facts = [state.model ?? use.model ?? '', use.cache.lastAll ? `${share(use.cache.last, use.cache.lastAll)} read again at the lower price` : '', use.summaries ? `summed up ${use.summaries === 1 ? 'once' : `${use.summaries} times`}` : '', use.cost >= 0.005 ? `$${use.cost.toFixed(2)} so far` : ''].filter(Boolean);
	parts.push({
		key: 'head', html: `<p class="full"><b>${fill ? `${fill.percent}%` : short(total)}</b> ${fill ? `full, ${short(use.used)} of ${short(use.full)} tokens` : 'tokens'}</p>
		<div class="use-bar" role="img" aria-label="${escapeHtml(rows.map(row => `${row.name} ${short(row.tokens)}`).join(', '))}">${rows.map(row => `<i class="use-${row.colour}" data-grow="${row.tokens}" title="${escapeHtml(row.name)}: ${short(row.tokens)}"></i>`).join('')}<i class="use-free" data-grow="${Math.max(0, limit - total)}" title="Free: ${short(Math.max(0, limit - total))}"></i></div>
		<p class="muted small">${facts.map(fact => escapeHtml(fact)).join(' · ')}</p>
		${fill ? `<p class="muted small">When it is full, the start of the chat is summed up to make room, and details can get lost.${use.limit > use.full ? ` The model itself can read ${short(use.limit)}.` : ''}</p>` : ''}
		<div class="actions"><button data-action="compactChat"${off}>${state.working ? 'Summing up…' : 'Sum up now'}</button><button data-action="tokenSettings">Skills and tools</button></div>`
	});
	parts.push({ key: 'map', html: `<section><div class="head"><h3>What is in it</h3></div>${map(rows, total)}</section>` });
	if (use.steps.length) { parts.push({ key: 'steps', html: chart(use.steps) }); }
	parts.push({ key: 'talk', html: ledger('This chat', rows.filter(row => !row.setup), total) }, { key: 'setup', html: ledger('Goes along with every message', rows.filter(row => row.setup), total) });
	parts.push({ key: 'note', html: `<p class="muted small">${use.counted ? 'The model counted the total. The parts are estimates.' : 'All sizes are estimates. This model does not say what it counted.'}</p>` });
	return parts.filter(part => part.html);
}

const DAY = 86_400_000;

/** Today, yesterday, the last week and what is older, by the person's own clock. */
export function chatDays(chats: readonly Chat[], now: number): { readonly name: string; readonly chats: readonly Chat[] }[] {
	const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
	const today = midnight.getTime();
	const name = (at: number) => at >= today ? 'Today' : at >= today - DAY ? 'Yesterday' : at >= today - 6 * DAY ? 'Last 7 days' : 'Older';
	const sorted = [...chats].sort((a, b) => b.updated - a.updated);
	return ['Today', 'Yesterday', 'Last 7 days', 'Older'].map(day => ({ name: day, chats: sorted.filter(chat => name(chat.updated) === day) })).filter(day => day.chats.length);
}

const PENCIL = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 13 .6-3L10.5 3l2.5 2.5L6 12.4z"/></svg>';
const BIN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.6 9h5.8l.6-9M7 7v4M9 7v4"/></svg>';

/** The chats of this architecture, or of all projects. `chats` is undefined while the engine looks them up. */
export function renderChats(chats: readonly Chat[] | undefined, state: { readonly search: string; readonly current?: string; readonly busy: boolean; readonly architecture?: string; readonly everywhere?: boolean }, now = Date.now()): ThreadPart[] {
	const when = (at: number) => new Date(at).toLocaleString('en-GB', now - at < 7 * DAY ? { weekday: now - at < DAY ? undefined : 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
	const row = (chat: Chat) => {
		const id = escapeHtml(chat.id); const current = chat.id === state.current;
		const tools = chat.where ? '' : `<span class="chat-tools"><button type="button" class="icon-btn" data-action="renameChat" data-id="${id}" title="Rename" aria-label="Rename ${escapeHtml(chat.title)}">${PENCIL}</button><button type="button" class="icon-btn" data-action="deleteChat" data-id="${id}"${chat.elsewhere || current && state.busy ? ' disabled' : ''} title="Delete" aria-label="Delete ${escapeHtml(chat.title)}">${BIN}</button></span>`;
		return `<div class="chat-row${current ? ' now' : ''}"><button type="button" class="chat" data-action="openChat" data-id="${id}"${current ? ' aria-current="true"' : ''}${state.busy ? ' disabled' : ''} title="${escapeHtml(chat.where ? `${chat.title}\n${chat.where}` : chat.title)}"><i class="dot${chat.unread ? ' new' : ''}"${chat.unread ? ' role="img" aria-label="New"' : ''}></i><span class="what">${escapeHtml(chat.title)}${chat.where ? `<span class="where muted small">${escapeHtml(chat.where)}</span>` : ''}</span>${chat.elsewhere ? '<span class="pill" title="An agent works on it. Opening it here makes a copy.">In use</span>' : ''}<span class="when muted small">${escapeHtml(when(chat.updated))}</span></button>${tools}</div>`;
	};
	const scope = (everywhere: boolean, label: string) => `<button type="button" data-action="${everywhere ? 'chatsEverywhere' : 'chatsHere'}" aria-pressed="${!!state.everywhere === everywhere}">${label}</button>`;
	return [
		{ key: 'bar', html: asideBar('Chats', '', 'closeChats') },
		// Never drawn again, so that what is typed stays.
		{ key: 'find', html: '<input id="chat-search" type="search" placeholder="Search chats" aria-label="Search chats" autocomplete="off" spellcheck="false">' },
		...(state.architecture ? [{ key: 'scope', html: `<div class="modes" role="group" aria-label="Which chats">${scope(false, 'This architecture')}${scope(true, 'All projects')}</div>` }] : []),
		...(chats === undefined ? [{ key: 'none', html: '<p class="muted"><span class="spin" aria-hidden="true"></span> Looking up your chats…</p>' }]
			: chats.length ? chatDays(chats, now).map(day => ({ key: 'day:' + day.name, html: `<section><h3>${day.name}</h3>${day.chats.map(row).join('')}</section>` }))
				: [{ key: 'none', html: `<p class="muted">${state.search ? 'No chat matches that.' : `No chats yet${state.architecture && !state.everywhere ? ` about ${escapeHtml(state.architecture)}` : ''}.`}</p>` }])
	];
}

/** How a thinking level is called in the list. */
export function levelName(level: string): string {
	const known: Readonly<Record<string, string>> = { none: 'No thinking', minimal: 'Minimal thinking', low: 'Little thinking', medium: 'Medium thinking', high: 'Much thinking', xhigh: 'Very much thinking', max: 'Most thinking' };
	return known[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
}

/** Colours in an order that passes for colour blindness, on light and on dark. */
export const ASIDE_CSS = `
.middle { flex: 1; min-height: 0; display: flex; }
#list { min-width: 0; overflow-y: auto; padding: 0 10px 12px; }
.on-study #list { display: none; }
@media (min-width: 760px) { #list { flex: 0 0 264px; border-right: 1px solid var(--vscode-panel-border, transparent); } }
@media (min-width: 760px) and (max-width: 1119px) { #chat:has(.middle.with-aside) #list { display: none; } }
@media (max-width: 759px) { #list { flex: 1; } body:not(.on-study) .with-list .talk { display: none; } }
.middle #thread { min-width: 0; }
#aside { --use-tools: #338ced; --use-rules: #e76624; --use-skills: #00a888; --use-talk: #d28e05; --use-results: #e24d8b; --use-files: #0aac23; --use-summary: #9887ef; --use-thinking: #eb6263; --use-other: #8a8a8a; flex: 1; min-width: 0; overflow-y: auto; padding: 0 12px 12px; container-type: inline-size; }
.vscode-light #aside, .vscode-high-contrast-light #aside { --use-tools: #257de0; --use-rules: #f47230; --use-skills: #00b894; --use-talk: #f2a600; --use-results: #ee7fac; --use-files: #008a17; --use-summary: #6a4ce2; --use-thinking: #ec4647; }
${['tools', 'rules', 'skills', 'talk', 'results', 'files', 'summary', 'thinking', 'other'].map(id => `#aside .use-${id} { --use: var(--use-${id}); background: var(--use); }`).join('\n')}
@media (max-width: 759px) { .middle.with-aside #thread, .talk:has(.side-ask) .composer { display: none; } }
@media (min-width: 760px) { #aside { flex: 0 0 min(46%, 640px); border-left: 1px solid var(--vscode-panel-border, transparent); } }
.aside-bar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 6px; margin: 0 -12px; padding: 6px 8px 6px 12px; background: var(--vscode-sideBar-background); }
.aside-bar strong { flex: 1; }
.aside-bar .icon-btn { flex: none; width: 26px; height: 26px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: transparent; }
#aside section, #list section { margin-top: 16px; }
#aside h3, #list h3 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--vscode-descriptionForeground); }
#aside .small { margin-top: 6px !important; }
.head { display: flex; align-items: baseline; justify-content: space-between; }
.head .small { margin: 0 !important; }
.full { margin: 6px 0 8px; } .full b { font-size: 22px; font-weight: 600; }
.use-bar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; background: transparent; }
.use-bar i { flex: 1 1 0; min-width: 2px; } .use-bar .use-free { min-width: 0; background: color-mix(in srgb, var(--vscode-foreground) 12%, transparent); }
.map { display: flex; gap: 2px; height: 84px; border-radius: 6px; overflow: hidden; }
.pile { display: flex; flex-direction: column; gap: 2px; flex: 1 1 0; min-width: 22px; }
#aside button.tile { flex: 1 1 0; min-width: 0; min-height: 3px; display: flex; flex-direction: column; justify-content: space-between; gap: 2px; padding: 6px 7px; border: 0; border-radius: 0; overflow: hidden; text-align: left; color: var(--vscode-foreground); background: color-mix(in srgb, var(--use) 38%, var(--vscode-sideBar-background)); }
#aside .pile button.tile:not(:only-child) { padding: 0; }
#aside button.tile:hover:not(:disabled) { background: color-mix(in srgb, var(--use) 52%, var(--vscode-sideBar-background)); }
#aside button.tile:focus-visible { outline-offset: -2px; }
.tile span { font-size: 11px; color: inherit; line-height: 1.25; overflow: hidden; } .tile b { font-size: 13px; }
.modes { display: flex; gap: 2px; }
.modes button { padding: 1px 7px; border: 0; background: transparent; color: var(--vscode-descriptionForeground); font-size: 11px; }
.modes button[aria-pressed=true] { background: var(--vscode-toolbar-hoverBackground); color: var(--vscode-foreground); }
.plot { position: relative; display: flex; gap: 2px; height: 72px; padding-top: 14px; border-bottom: 1px solid color-mix(in srgb, var(--vscode-foreground) 25%, transparent); }
.plot .top { position: absolute; top: 0; left: 0; font-size: 10px; color: var(--vscode-descriptionForeground); }
.bar { flex: 1 1 0; max-width: 26px; height: 100%; display: flex; align-items: flex-end; }
.bar i { width: 100%; min-height: 1px; border-radius: 3px 3px 0 0; background: var(--use-tools); }
.bar:hover i { filter: brightness(1.25); }
.says { min-height: 2.6em; }
#aside table { width: 100%; border-collapse: collapse; font-size: 11px; font-variant-numeric: tabular-nums; } #aside th, #aside td { padding: 2px 4px; text-align: right; } #aside th:first-child, #aside td:first-child { text-align: left; } .scroll { max-height: 200px; overflow-y: auto; }
#aside details > summary { cursor: pointer; font-size: 12px; }
.ledger details { border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.2)); }
.ledger summary { display: grid; grid-template-columns: 9px minmax(0, 1fr) 72px 42px 34px; align-items: center; gap: 8px; padding: 6px 4px; list-style: none; border-radius: 4px; font-variant-numeric: tabular-nums; }
.ledger summary:hover { background: var(--vscode-list-hoverBackground); }
.ledger summary > i { width: 9px; height: 9px; border-radius: 2px; } .ledger b, .share { text-align: right; } .share { color: var(--vscode-descriptionForeground); }
.track { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--vscode-foreground) 12%, transparent); } .track i { display: block; height: 100%; min-width: 2px; border-radius: 2px; }
@container (max-width: 300px) { .ledger summary { grid-template-columns: 9px minmax(0, 1fr) 42px 34px; } .track { display: none; } }
.ledger p { margin: 0 4px 6px 21px; } .ledger ul { margin: 0 4px 8px 21px; padding: 0; list-style: none; font-size: 11px; }
.ledger li { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; } .ledger li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .ledger li b { font-weight: normal; }
#chat-search { width: 100%; padding: 6px 9px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 26%, transparent); border-radius: 8px; }
#chat-search:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: 0; }
.chat-row { position: relative; border-radius: 6px; }
.chat-row:hover, .chat-row:focus-within { background: var(--vscode-list-hoverBackground); }
.chat-row.now { background: color-mix(in srgb, var(--violet) 18%, transparent); }
button.chat { width: 100%; display: flex; align-items: center; gap: 7px; padding: 6px 8px 6px 4px; border: 0; background: transparent; text-align: left; }
button.chat:hover:not(:disabled):not(.chip):not(.primary):not([aria-pressed]) { background: transparent; }
.dot { flex: none; width: 7px; height: 7px; border-radius: 50%; } .dot.new { background: var(--violet); }
.chat .where { display: block; overflow: hidden; text-overflow: ellipsis; }
.chat-tools { position: absolute; top: 0; right: 4px; bottom: 0; display: flex; align-items: center; opacity: 0; }
.chat-row:hover .chat-tools, .chat-row:focus-within .chat-tools { opacity: 1; }
.chat-row:hover:has(.chat-tools) .when, .chat-row:focus-within:has(.chat-tools) .when { visibility: hidden; }
.chat-tools .icon-btn { width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 5px; background: transparent; }
.chat-tools .icon-btn:hover:not(:disabled) { background: var(--vscode-toolbar-hoverBackground); } .chat-tools .icon-btn svg { width: 14px; height: 14px; }
#list .modes { margin-top: 8px; }
.chat .what, .ledger .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } #list .chat .small { margin: 0 !important; white-space: nowrap; }
.note button { margin-right: 4px; }
#aside:has(.side-ask) { display: flex; flex-direction: column; gap: 10px; padding-bottom: 0; }
.part:has(> .side-ask) { position: sticky; bottom: 0; margin-top: auto; padding: 6px 0 10px; background: var(--vscode-sideBar-background); }
.side-ask { display: flex; align-items: flex-end; gap: 4px; padding: 8px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 26%, transparent); border-radius: 12px; background: var(--vscode-input-background); }
.side-ask:focus-within { border-color: var(--violet); }
.side-ask textarea { flex: 1; min-width: 0; min-height: 20px; max-height: 30vh; padding: 2px 4px; border: 0; outline: none; background: transparent; resize: none; field-sizing: content; }
.side-ask .icon-btn, .side-ask .icon-btn:hover:not(:disabled) { flex: none; width: 28px; height: 28px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--violet); color: #fff; }
`;

/** Runs in the page. `drawAside` and `drawChats` get the parts, or nothing when the page is closed. */
export const ASIDE_SCRIPT = `
	const middle = document.querySelector('.middle'), aside = document.getElementById('aside'), list = document.getElementById('list');
	const drawParts = pane(() => aside), drawRows = pane(() => list);
	const roomy = matchMedia('(min-width: 760px)');
	let chartMode = (vscode.getState() || {}).chart || 'added', looking;
	// Two places can show the chat. A narrow one shows the list only when it was opened there, else it would cover the conversation.
	let listHere = false, listOpen = false;
	function size(root) {
		// The page's policy refuses style attributes, so sizes come as data.
		for (const node of root.querySelectorAll('[data-grow]')) { node.style.flexGrow = node.dataset.grow; }
		for (const node of root.querySelectorAll('[data-wide]')) { node.style.width = node.dataset.wide + '%'; }
		for (const node of root.querySelectorAll('[data-tall]')) { node.style.height = node.dataset.tall + '%'; }
		for (const node of root.querySelectorAll('[data-chart]')) { node.setAttribute('aria-pressed', String(node.dataset.chart === chartMode)); }
		for (const node of root.querySelectorAll('.plot')) { node.hidden = node.dataset.mode !== chartMode; }
	}
	function drawAside(m) {
		const was = !aside.hidden;
		aside.hidden = !m; middle.classList.toggle('with-aside', !!m);
		if (!m) { if (was) { drawParts([], {}); input.focus(); } return; }
		const asking = aside.querySelector('#side-ask'), below = aside.scrollHeight - aside.scrollTop - aside.clientHeight < 40;
		const open = new Set([...aside.querySelectorAll('details[id][open]')].map(node => node.id));
		drawParts(m.order, m.changed);
		for (const node of aside.querySelectorAll('details[id]')) { node.open = open.has(node.id); }
		size(aside);
		const ask = aside.querySelector('#side-ask');
		aside.setAttribute('aria-label', ask ? 'Side question' : 'Context');
		if (ask && !asking) { ask.focus({ preventScroll: true }); }
		if (ask && (below || !asking)) { aside.scrollTop = aside.scrollHeight; }
		if (!was && !ask) { aside.scrollTop = 0; aside.querySelector('.aside-bar button').focus({ preventScroll: true }); }
	}
	function placeList() {
		const was = !list.hidden;
		list.hidden = !(listOpen && (roomy.matches || listHere));
		document.getElementById('chat').classList.toggle('with-list', !list.hidden);
		document.getElementById('history').setAttribute('aria-pressed', String(!list.hidden));
		if (!list.hidden && !was && listHere) { list.scrollTop = 0; const find = list.querySelector('#chat-search'); if (find) { find.focus({ preventScroll: true }); } }
		if (list.hidden && was && listHere) { input.focus(); }
	}
	function drawChats(m) {
		drawRows(m ? m.order : [], m ? m.changed : {});
		if (listOpen !== !!m) { listOpen = !!m; if (roomy.matches) { remember({ list: listOpen }); } placeList(); if (!m) { listHere = false; } }
	}
	/** Opens the list here, or closes it when it shows here. */
	function toggleList() {
		if (!list.hidden) { vscode.postMessage({ ...targetState, type: 'action', action: 'closeChats' }); return; }
		listHere = true;
		if (listOpen) { placeList(); } else { vscode.postMessage({ ...targetState, type: 'action', action: 'history' }); }
	}
	/** A narrow place goes back to the conversation once a chat is chosen. */
	function leaveList() { if (!roomy.matches && listHere) { listHere = false; placeList(); } }
	roomy.addEventListener('change', placeList);
	aside.addEventListener('click', e => {
		const chart = e.target.closest('[data-chart]'), tile = e.target.closest('[data-show]');
		if (chart) { chartMode = chart.dataset.chart; remember({ chart: chartMode }); size(aside); }
		if (tile) { const row = document.getElementById('context-' + tile.dataset.show); if (row) { row.open = true; row.scrollIntoView({ block: 'nearest' }); row.querySelector('summary').focus({ preventScroll: true }); } }
	});
	aside.addEventListener('mouseover', e => { const bar = e.target.closest('.bar'), says = aside.querySelector('.says'); if (says) { says.textContent = bar ? bar.dataset.says : says.dataset.usual; } });
	aside.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.id === 'side-ask') { e.preventDefault(); aside.querySelector('[data-action=sideAsk]').click(); return; } if (e.key === 'Escape') { e.preventDefault(); vscode.postMessage({ ...targetState, type: 'action', action: 'closeAside' }); } });
	list.addEventListener('input', e => { if (e.target.id !== 'chat-search') { return; } clearTimeout(looking); const id = e.target.value; looking = setTimeout(() => vscode.postMessage({ ...targetState, type: 'action', action: 'searchChats', id }), 200); });
	list.addEventListener('keydown', e => {
		if (e.key === 'Escape') { e.preventDefault(); toggleList(); return; }
		const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!step) { return; }
		const rows = [list.querySelector('#chat-search'), ...list.querySelectorAll('button.chat:not(:disabled)')]; const next = rows[rows.indexOf(document.activeElement) + step]; if (next) { e.preventDefault(); next.focus(); }
	});
`;
