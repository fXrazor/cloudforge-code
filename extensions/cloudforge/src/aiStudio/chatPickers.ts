/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The two popovers above the chat composer: which agent answers, and which model it uses.
// Models use an Orca-style provider icon rail on the left to filter by provider in one click,
// with Favourites and Recent at the top, Free filter chip, search, and compact context/price info.

/** One line in a list. */
export interface Choice {
	readonly value: string;
	readonly name: string;
	/** What an agent is for, or who made a model (e.g. Anthropic, Google, Meta). */
	readonly about?: string;
	readonly tag?: string;
	/** It can look at pictures. */
	readonly pictures?: boolean;
	/** The heading / provider it stands under (e.g. Claude, ChatGPT, OpenRouter). */
	readonly group?: string;
	/** Compact context size or price hint (e.g. "200K · $3/$15"). */
	readonly meta?: string;
	/** True when this model is free to call. */
	readonly free?: boolean;
}

export interface ChoiceGroup { readonly name: string; readonly rows: readonly (Choice & { readonly starred: boolean })[] }

const RECENT = 5;

/** What was used last comes first, once. */
export function withRecent(recent: readonly string[], value: string): string[] {
	return [value, ...recent.filter(item => item !== value)].slice(0, RECENT);
}

/** Puts a favourite in the list, or takes it out. */
export function withFavourite(favourites: readonly string[], value: string): string[] {
	return favourites.includes(value) ? favourites.filter(item => item !== value) : [...favourites, value];
}

/** Each choice stands in one place only: a favourite, else a recent one, else under its own heading. */
export function choiceGroups(choices: readonly Choice[], favourites: readonly string[], recent: readonly string[] = []): ChoiceGroup[] {
	const find = (values: readonly string[]) => values.flatMap(value => choices.find(choice => choice.value === value) ?? []);
	const starred = find(favourites);
	const used = find(recent.filter(value => !favourites.includes(value)));
	const groups = new Map<string, Choice[]>([['Favourites', starred], ['Recent', used]]);
	for (const choice of choices) {
		if (starred.includes(choice) || used.includes(choice)) { continue; }
		const name = choice.group ?? '';
		groups.set(name, [...groups.get(name) ?? [], choice]);
	}
	return [...groups].filter(([, rows]) => rows.length).map(([name, rows]) => ({ name, rows: rows.map(row => ({ ...row, starred: favourites.includes(row.value) })) }));
}

export const STAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>';

/** Crisp monochrome SVG provider marks shared between the bottom-bar picker rail and Agent settings. */
export const PROVIDER_ICONS: Readonly<Record<string, string>> = {
	all: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1.2" fill="currentColor"/><rect x="9" y="2" width="5" height="5" rx="1.2" fill="currentColor"/><rect x="2" y="9" width="5" height="5" rx="1.2" fill="currentColor"/><rect x="9" y="9" width="5" height="5" rx="1.2" fill="currentColor"/></svg>',
	claude: '<svg viewBox="-11.5 -11.5 123 123" aria-hidden="true"><path d="m19.6 66.5 19.7-11 .3-1-.3-.5h-1l-3.3-.2-11.2-.3L14 53l-9.5-.5-2.4-.5L0 49l.2-1.5 2-1.3 2.9.2 6.3.5 9.5.6 6.9.4L38 49.1h1.6l.2-.7-.5-.4-.4-.4L29 41l-10.6-7-5.6-4.1-3-2-1.5-2-.6-4.2 2.7-3 3.7.3.9.2 3.7 2.9 8 6.1L37 36l1.5 1.2.6-.4.1-.3-.7-1.1L33 25l-6-10.4-2.7-4.3-.7-2.6c-.3-1-.4-2-.4-3l3-4.2L28 0l4.2.6L33.8 2l2.6 6 4.1 9.3L47 29.9l2 3.8 1 3.4.3 1h.7v-.5l.5-7.2 1-8.7 1-11.2.3-3.2 1.6-3.8 3-2L61 2.6l2 2.9-.3 1.8-1.1 7.7L59 27.1l-1.5 8.2h.9l1-1.1 4.1-5.4 6.9-8.6 3-3.5L77 13l2.3-1.8h4.3l3.1 4.7-1.4 4.9-4.4 5.6-3.7 4.7-5.3 7.1-3.2 5.7.3.4h.7l12-2.6 6.4-1.1 7.6-1.3 3.5 1.6.4 1.6-1.4 3.4-8.2 2-9.6 2-14.3 3.3-.2.1.2.3 6.4.6 2.8.2h6.8l12.6 1 3.3 2 1.9 2.7-.3 2-5.1 2.6-6.8-1.6-16-3.8-5.4-1.3h-.8v.4l4.6 4.5 8.3 7.5L89 80.1l.5 2.4-1.3 2-1.4-.2-9.2-7-3.6-3-8-6.8h-.5v.7l1.8 2.7 9.8 14.7.5 4.5-.7 1.4-2.6 1-2.7-.6-5.8-8-6-9-4.7-8.2-.5.4-2.9 30.2-1.3 1.5-3 1.2-2.5-2-1.4-3 1.4-6.2 1.6-8 1.3-6.4 1.2-7.9.7-2.6v-.2H49L43 72l-9 12.3-7.2 7.6-1.7.7-3-1.5.3-2.8L24 86l10-12.8 6-7.9 4-4.6-.1-.5h-.3L17.2 77.4l-4.7.6-2-2 .2-3 1-1 8-5.5Z" fill="currentColor"/></svg>',
	anthropic: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M26.96 9.88H22.13L30.78 31.78H35.49L26.96 9.88ZM13.03 9.88L4.49 31.78H9.32L11.23 27.18H20.22L22.01 31.67H26.84L18.08 9.88H13.03ZM12.58 23.14L15.5 15.39L18.53 23.14H12.58Z" fill="currentColor"/></svg>',
	openai: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M32.84 17.28c.37-1.03.47-2.06.37-3.09a8.7 8.7 0 0 0-.94-3 8.9 8.9 0 0 0-3.47-3.19 8.7 8.7 0 0 0-4.68-.47A8.8 8.8 0 0 0 18.5 5a8.6 8.6 0 0 0-7.22 5.16 8.7 8.7 0 0 0-5.07 3.65 8.8 8.8 0 0 0 .94 8.91 8.5 8.5 0 0 0 .56 6.09 8.9 8.9 0 0 0 3.47 3.19 8.7 8.7 0 0 0 4.69.47A8.8 8.8 0 0 0 21.5 35a8.6 8.6 0 0 0 7.21-5.16 8.7 8.7 0 0 0 4.97-3.65 8.8 8.8 0 0 0-.84-8.91ZM21.59 33.03c-1.5 0-2.63-.47-3.66-1.31l.19-.1 6-3.46c.3-.15.5-.46.47-.85v-8.44l2.53 1.5v6.94a6.4 6.4 0 0 1-5.53 5.72ZM9.49 27.87a6.4 6.4 0 0 1-.65-3.75l.18.1 6 3.47c.29.15.65.15.94 0l7.31-4.22v2.9l-6.09 3.57a6.4 6.4 0 0 1-7.69-2.07ZM7.9 14.84a6.4 6.4 0 0 1 2.91-2.43v7.12c0 .37.19.7.47.85l7.31 4.21-2.53 1.5-6-3.46a6.4 6.4 0 0 1-2.16-7.79Zm20.72 4.79-7.31-4.22 2.53-1.5 6 3.46a6.4 6.4 0 0 1-.85 10.13v-7.12c0-.37-.18-.65-.37-.75Zm2.53-3.76-.19-.09-6-3.47a1 1 0 0 0-.94 0l-7.31 4.22v-2.9l6.1-3.57a6.4 6.4 0 0 1 8.34 5.81Zm-15.75 5.25-2.53-1.5v-7.03a6.4 6.4 0 0 1 9.19-4.31l-.19.1-6 3.46a1 1 0 0 0-.47.85v8.43Zm1.31-3 3.28-1.87 3.29 1.87v3.75l-3.29 1.88-3.28-1.88v-3.75Z" fill="currentColor"/></svg>',
	google: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M37 20.03C27.88 20.58 20.58 27.88 20.03 37h-.06C19.42 27.88 12.12 20.58 3 20.03v-.06C12.12 19.42 19.42 12.12 19.97 3h.06c.55 9.12 7.85 16.42 16.97 16.97v.06Z" fill="currentColor"/></svg>',
	github: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4.47C11.44 4.47 4.5 11.41 4.5 19.97a15.5 15.5 0 0 0 10.6 14.71c.78.13 1.07-.33 1.07-.74 0-.37-.02-1.59-.02-2.89-3.9.72-4.9-.95-5.21-1.82-.18-.45-.94-1.82-1.59-2.19-.54-.29-1.32-1-.02-1.02 1.22-.02 2.09 1.12 2.38 1.59 1.4 2.34 3.62 1.68 4.51 1.28.14-1.01.54-1.68.99-2.07-3.45-.39-7.05-1.73-7.05-7.66 0-1.68.6-3.08 1.59-4.16-.16-.39-.7-1.98.15-4.11 0 0 1.3-.41 4.26 1.59a14.6 14.6 0 0 1 7.75 0c2.97-2.02 4.26-1.59 4.26-1.59.86 2.13.31 3.72.16 4.11.99 1.08 1.59 2.46 1.59 4.16 0 5.95-3.62 7.27-7.07 7.66.56.48 1.05 1.41 1.05 2.86 0 2.08-.02 3.74-.02 4.27 0 .4.29.89 1.07.73a15.5 15.5 0 0 0 10.55-14.7c0-8.56-6.93-15.5-15.5-15.5Z" fill="currentColor"/></svg>',
	openrouter: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M728.04 234c91.29 0 165.28 74.62 165.28 166.67 0 92.05-74 166.67-165.28 166.67l163.94 165.32c20.83 21 6.08 56.9-23.37 56.9H397.47C245.33 789.56 122 665.19 122 511.78S245.33 234 397.47 234h330.57ZM397.47 345.11c-91.28 0-165.28 74.62-165.28 166.67s74 166.67 165.28 166.67c91.29 0 165.29-74.62 165.29-166.67s-74-166.67-165.29-166.67Z" fill="currentColor" transform="scale(0.0234375)"/></svg>',
	opencode: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.4 17.4h10.8V21H4.8v-7.2h3.6v3.6Zm7.2-7.2v3.6H8.4v-3.6h7.2Zm3.6 0h-3.6V6.6H4.8V3h14.4v7.2Z" fill="currentColor"/></svg>',
	vercel: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M35.5 33.59H4.5L20 6.41l15.5 27.18Z" fill="currentColor"/></svg>',
	xai: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M12.46 15.6 26.15 35h-6.08L6.37 15.6h6.09Zm-.01 10.78L15.5 30.69 12.46 35H6.36l6.09-8.62ZM33.64 7.16V35h-4.99V14.22l4.99-7.06Zm0-2.16L20.07 24.22l-3.05-4.31L27.55 5h6.09Z" fill="currentColor"/></svg>',
	mistral: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8.93 8.88h4.43v4.43h4.43v4.43h4.43v-4.43h4.42V8.88h4.43v17.71H35.5v4.43H22.21v-4.42h-4.42v-4.43h-4.43v4.42h4.43v4.43H4.5v-4.43h4.43V8.88Zm13.28 17.72h4.43v-4.43h-4.43v4.43Z" fill="currentColor"/></svg>',
	local: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="8.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
	cloud: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 12h7.3a2.7 2.7 0 0 0 .4-5.37A4.2 4.2 0 0 0 4.2 5.4a3.3 3.3 0 0 0 .3 6.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'
};

/** Maps a provider id or display label to its monochrome SVG icon. */
export function providerIconSvg(idOrLabel: string): string {
	const key = idOrLabel.toLowerCase();
	if (key === 'all' || !key) { return PROVIDER_ICONS.all; }
	if (key.includes('claude')) { return PROVIDER_ICONS.claude; }
	if (key.includes('anthropic')) { return PROVIDER_ICONS.anthropic; }
	if (key.includes('chatgpt') || key.includes('codex') || key.includes('openai')) { return PROVIDER_ICONS.openai; }
	if (key.includes('google') || key.includes('gemini')) { return PROVIDER_ICONS.google; }
	if (key.includes('github') || key.includes('copilot')) { return PROVIDER_ICONS.github; }
	if (key.includes('openrouter')) { return PROVIDER_ICONS.openrouter; }
	if (key.includes('opencode')) { return PROVIDER_ICONS.opencode; }
	if (key.includes('vercel')) { return PROVIDER_ICONS.vercel; }
	if (key.includes('xai') || key.includes('grok')) { return PROVIDER_ICONS.xai; }
	if (key.includes('mistral')) { return PROVIDER_ICONS.mistral; }
	if (key.includes('ollama') || key.includes('lm studio') || key.includes('lmstudio') || key.includes('local') || key.includes('computer')) { return PROVIDER_ICONS.local; }
	return PROVIDER_ICONS.cloud;
}

export const CHOICES_HTML = `<div id="choices" class="choices" role="dialog" hidden>
			<div class="choices-head">
				<input id="choicesFind" type="text" role="combobox" aria-expanded="true" aria-controls="choicesList" autocomplete="off" spellcheck="false">
				<button id="choicesFree" type="button" class="choices-pill" aria-pressed="false" hidden>Free</button>
			</div>
			<div class="choices-body">
				<nav id="choicesRail" class="choices-rail" aria-label="Filter by provider" hidden></nav>
				<div id="choicesList" role="listbox"></div>
			</div>
			<div class="choices-foot">
				<span id="choicesCount" class="choices-count"></span>
				<button id="choicesMore" type="button"></button>
			</div>
		</div>`;

export const CHOICES_CSS = `
.choices { position: absolute; left: -1px; bottom: calc(100% + 6px); z-index: 7; width: min(42rem, calc(100vw - 20px)); max-height: min(460px, 66vh); display: flex; flex-direction: column; border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border)); border-radius: 10px; background: var(--vscode-editorWidget-background); box-shadow: 0 8px 28px var(--vscode-widget-shadow); overflow: hidden; }
.choices-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 8px 7px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.18)); }
#choicesFind { flex: 1; min-width: 0; padding: 6px 9px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 22%, transparent); border-radius: 7px; }
#choicesFind:focus { outline: 1px solid var(--violet); outline-offset: 0; border-color: var(--violet); }
.choices-pill { flex: none; padding: 5px 9px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 20%, transparent); background: transparent; color: var(--vscode-descriptionForeground); font-size: 11px; font-weight: 600; cursor: pointer; }
.choices-pill:hover { background: var(--vscode-list-hoverBackground); color: var(--vscode-foreground); }
.choices-pill[aria-pressed=true] { background: color-mix(in srgb, var(--violet) 22%, transparent); border-color: var(--violet); color: var(--vscode-foreground); }
.choices-body { flex: 1; min-height: 0; display: flex; }
.choices-rail { flex: none; width: 44px; padding: 6px 4px; border-right: 1px solid var(--vscode-panel-border, rgba(128,128,128,.18)); display: flex; flex-direction: column; align-items: center; gap: 3px; overflow-y: auto; background: color-mix(in srgb, var(--vscode-foreground) 2%, transparent); }
.rail-item { position: relative; width: 34px; height: 34px; display: grid; place-items: center; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--vscode-descriptionForeground); cursor: pointer; }
.rail-item:hover { background: var(--vscode-list-hoverBackground); color: var(--vscode-foreground); }
.rail-item[aria-pressed=true] { background: color-mix(in srgb, var(--violet) 22%, transparent); border-color: color-mix(in srgb, var(--violet) 55%, transparent); color: var(--vscode-foreground); }
.rail-item[aria-pressed=true]::before { content: ''; position: absolute; left: -5px; top: 7px; bottom: 7px; width: 3px; border-radius: 0 3px 3px 0; background: var(--violet); }
.rail-item svg { width: 17px; height: 17px; }
#choicesList { flex: 1; min-width: 0; overflow-y: auto; padding: 4px 6px; }
#choicesList h4 { position: sticky; top: 0; z-index: 1; margin: 0; padding: 7px 8px 3px; font-size: 11px; font-weight: 600; color: var(--vscode-descriptionForeground); background: var(--vscode-editorWidget-background); }
.choice { display: flex; align-items: center; gap: 7px; min-height: 32px; padding: 4px 4px 4px 8px; border-radius: 7px; cursor: pointer; }
.choice:hover { background: var(--vscode-list-hoverBackground); }
.choice.at { background: color-mix(in srgb, var(--violet) 20%, transparent); }
.choice .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.choice small { margin-left: 6px; color: var(--vscode-descriptionForeground); font-size: 11px; }
.choices.tall .choice small { display: block; margin: 1px 0 0; white-space: normal; }
.choice .meta { flex: none; font-size: 10.5px; color: var(--vscode-descriptionForeground); opacity: 0.85; }
.choice .tag { flex: none; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; background: color-mix(in srgb, var(--vscode-foreground) 9%, transparent); color: var(--vscode-descriptionForeground); }
.choice .tag.free { background: color-mix(in srgb, var(--violet) 20%, transparent); color: var(--vscode-foreground); }
.choice .tick { flex: none; width: 12px; color: var(--violet); font-weight: 700; }
#choicesList button.star { flex: none; width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border: 0; background: transparent; color: var(--vscode-descriptionForeground); opacity: 0; cursor: pointer; }
.choice:hover button.star, .choice.at button.star, #choicesList button.star:focus-visible, #choicesList button.star[aria-pressed=true] { opacity: 1; }
#choicesList button.star svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linejoin: round; }
#choicesList button.star[aria-pressed=true] { color: var(--violet); } #choicesList button.star[aria-pressed=true] svg { fill: currentColor; }
#choicesList p { margin: 12px 8px; color: var(--vscode-descriptionForeground); }
.choices-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.18)); }
.choices-count { font-size: 11px; color: var(--vscode-descriptionForeground); }
#choicesMore { flex: none; padding: 4px 10px; border-radius: 6px; font-size: 12px; }
`;

const ICONS_JSON = JSON.stringify(PROVIDER_ICONS);

/** Runs in the page. Models show a left provider icon rail (Orca style) so switching providers is one click. */
export const CHOICES_SCRIPT = `
	const choicesBox = document.getElementById('choices'), choicesFind = document.getElementById('choicesFind'), choicesFree = document.getElementById('choicesFree'), choicesRail = document.getElementById('choicesRail'), choicesList = document.getElementById('choicesList'), choicesCount = document.getElementById('choicesCount'), choicesMore = document.getElementById('choicesMore');
	const PROVIDER_SVGS = ${ICONS_JSON};
	function iconForProvider(label) {
		const k = String(label || '').toLowerCase();
		if (!k || k === 'all') { return PROVIDER_SVGS.all; }
		if (k.includes('claude')) { return PROVIDER_SVGS.claude; }
		if (k.includes('anthropic')) { return PROVIDER_SVGS.anthropic; }
		if (k.includes('chatgpt') || k.includes('codex') || k.includes('openai')) { return PROVIDER_SVGS.openai; }
		if (k.includes('google') || k.includes('gemini')) { return PROVIDER_SVGS.google; }
		if (k.includes('github') || k.includes('copilot')) { return PROVIDER_SVGS.github; }
		if (k.includes('openrouter')) { return PROVIDER_SVGS.openrouter; }
		if (k.includes('opencode')) { return PROVIDER_SVGS.opencode; }
		if (k.includes('vercel')) { return PROVIDER_SVGS.vercel; }
		if (k.includes('xai') || k.includes('grok')) { return PROVIDER_SVGS.xai; }
		if (k.includes('mistral')) { return PROVIDER_SVGS.mistral; }
		if (k.includes('ollama') || k.includes('lm studio') || k.includes('local') || k.includes('computer')) { return PROVIDER_SVGS.local; }
		return PROVIDER_SVGS.cloud;
	}
	let choiceKind = '', choiceGroups = [], choiceAt = '', choiceProvider = '', choiceFreeOnly = false;
	const opener = kind => kind === 'agent' ? agent : model;
	function openChoices(kind) {
		choiceKind = kind; choiceGroups = []; choiceAt = kind === 'agent' ? agentNow : targetState.modelKey || ''; choiceProvider = ''; choiceFreeOnly = false;
		choicesBox.hidden = false; choicesBox.classList.toggle('tall', kind === 'agent');
		choicesBox.setAttribute('aria-label', kind === 'agent' ? 'Choose an agent' : 'Choose a model');
		choicesFind.value = ''; choicesFind.placeholder = kind === 'agent' ? 'Search agents' : 'Search all models and providers…'; choicesFind.setAttribute('aria-label', choicesFind.placeholder);
		choicesFree.hidden = true; choicesFree.setAttribute('aria-pressed', 'false');
		choicesRail.hidden = true; choicesRail.textContent = '';
		choicesCount.textContent = '';
		choicesMore.textContent = kind === 'agent' ? 'Agent settings…' : 'Manage providers…';
		choicesList.textContent = '';
		opener(kind).setAttribute('aria-expanded', 'true');
		vscode.postMessage({ type: 'choices', text: kind });
		choicesFind.focus();
	}
	function closeChoices(back) {
		if (choicesBox.hidden) { return; }
		choicesBox.hidden = true; opener(choiceKind).setAttribute('aria-expanded', 'false');
		if (back) { (back === true ? input : back).focus(); }
	}
	const choiceRows = () => [...choicesList.querySelectorAll('.choice')];
	function markChoice(value, into) {
		const rows = choiceRows(); const at = rows.find(row => row.dataset.value === value) || rows[0];
		choiceAt = at ? at.dataset.value : '';
		for (const row of rows) { row.classList.toggle('at', row === at); }
		if (at) { choicesFind.setAttribute('aria-activedescendant', at.id); if (into) { at.scrollIntoView({ block: 'nearest' }); } } else { choicesFind.removeAttribute('aria-activedescendant'); }
	}
	function drawRail() {
		if (choiceKind !== 'model') { choicesRail.hidden = true; choicesFree.hidden = true; return; }
		const allRows = choiceGroups.flatMap(g => g.rows);
		const counts = new Map();
		const freeByProvider = new Map();
		let freeAll = 0;
		for (const row of allRows) {
			const p = row.group || 'Other';
			counts.set(p, (counts.get(p) || 0) + 1);
			if (row.free) {
				freeAll++;
				freeByProvider.set(p, (freeByProvider.get(p) || 0) + 1);
			}
		}
		const freeTotal = choiceProvider ? (freeByProvider.get(choiceProvider) || 0) : freeAll;
		if (choiceFreeOnly && freeTotal === 0) { choiceFreeOnly = false; }
		choicesFree.hidden = freeTotal === 0;
		choicesFree.textContent = 'Free (' + freeTotal + ')';
		choicesFree.setAttribute('aria-pressed', String(choiceFreeOnly));
		if (counts.size < 2) { choicesRail.hidden = true; return; }
		choicesRail.hidden = false;
		choicesRail.textContent = '';
		const addBtn = (id, label, count) => {
			const btn = document.createElement('button');
			btn.type = 'button'; btn.className = 'rail-item'; btn.dataset.provider = id;
			btn.setAttribute('aria-pressed', String(choiceProvider === id));
			btn.title = label + ' (' + count + ')';
			btn.setAttribute('aria-label', label + ' (' + count + ')');
			btn.innerHTML = iconForProvider(id || 'all');
			choicesRail.append(btn);
		};
		addBtn('', 'All providers', allRows.length);
		for (const [provider, count] of counts) { addBtn(provider, provider, count); }
	}
	function drawChoices(into) {
		drawRail();
		const words = choicesFind.value.toLowerCase().split(/\\s+/).filter(Boolean); const now = choiceKind === 'agent' ? agentNow : targetState.modelKey; const top = choicesList.scrollTop;
		choicesList.textContent = ''; let count = 0;
		const matches = row => {
			if (choiceKind === 'model' && shots.length && !row.pictures) { return false; }
			if (choiceKind === 'model' && choiceProvider && (row.group || 'Other') !== choiceProvider) { return false; }
			if (choiceKind === 'model' && choiceFreeOnly && !row.free) { return false; }
			return words.every(word => (row.name + ' ' + (row.about || '') + ' ' + (row.tag || '') + ' ' + (row.group || '') + ' ' + (row.meta || '')).toLowerCase().includes(word));
		};
		let sections = choiceGroups.map(group => ({ name: group.name, rows: group.rows.filter(matches) })).filter(g => g.rows.length);
		// When filtered to one provider (e.g. OpenRouter), regroup by maker so hundreds of models stay scannable.
		if (choiceKind === 'model' && choiceProvider) {
			const flat = sections.flatMap(s => s.rows);
			const byMaker = new Map();
			for (const row of flat) {
				const key = row.about || choiceProvider;
				byMaker.set(key, [...(byMaker.get(key) || []), row]);
			}
			sections = [...byMaker].map(([name, rows]) => ({ name, rows }));
		}
		for (const group of sections) {
			if (group.name) { const title = document.createElement('h4'); title.textContent = group.name; choicesList.append(title); }
			for (const row of group.rows) {
				const line = document.createElement('div'); line.className = 'choice'; line.id = 'choice-' + count++; line.dataset.value = row.value; line.setAttribute('role', 'option'); line.setAttribute('aria-selected', String(row.value === now));
				const tick = document.createElement('span'); tick.className = 'tick'; tick.textContent = row.value === now ? '✓' : '';
				const text = document.createElement('span'); text.className = 'text'; text.title = row.name; text.append(row.name);
				if (row.about && !choiceProvider) { const about = document.createElement('small'); about.textContent = row.about; text.append(about); }
				line.append(tick, text);
				if (row.meta) { const meta = document.createElement('span'); meta.className = 'meta'; meta.textContent = row.meta; line.append(meta); }
				if (row.tag) { const tag = document.createElement('span'); tag.className = 'tag' + (row.free ? ' free' : ''); tag.textContent = row.tag; line.append(tag); }
				const star = document.createElement('button'); star.type = 'button'; star.className = 'star'; star.innerHTML = '${STAR}'; star.setAttribute('aria-pressed', String(row.starred)); star.title = row.starred ? 'Remove from favourites' : 'Add to favourites'; star.setAttribute('aria-label', star.title + ': ' + row.name);
				if (!row.value.startsWith('@')) { line.append(star); } choicesList.append(line);
			}
		}
		choicesCount.textContent = choiceKind === 'model' ? (choiceProvider ? choiceProvider + ' · ' : '') + count + ' model' + (count === 1 ? '' : 's') : '';
		if (!count) { const none = document.createElement('p'); none.textContent = choiceGroups.length ? shots.length && !words.length && choiceKind === 'model' ? 'No connected model can look at pictures.' : 'Nothing fits. Try another word or provider.' : choiceKind === 'agent' ? 'The agents are still loading.' : 'No model is connected yet.'; choicesList.append(none); }
		choicesList.scrollTop = top; markChoice(choiceAt, into);
	}
	function takeChoice(value) {
		if (!value) { return; }
		// One that works along gets its part in the message. The agent of the chat stays.
		if (value.startsWith('@')) { closeChoices(true); write(input.value + (/\\S$/.test(input.value) ? ' ' : '') + value + ' '); return; }
		vscode.postMessage(choiceKind === 'agent' ? { ...targetState, type: 'agent', id: value } : { ...targetState, type: 'model', key: value });
		closeChoices(true);
	}
	for (const [button, kind] of [[agent, 'agent'], [model, 'model']]) {
		button.addEventListener('click', () => {
			if (!choicesBox.hidden && choiceKind === kind) { closeChoices(true); return; }
			closeChoices();
			if (kind === 'model' && (guiding || !hasModels)) { vscode.postMessage({ ...targetState, type: 'action', action: 'chooseModel' }); } else { openChoices(kind); }
		});
	}
	choicesFind.addEventListener('input', () => { choiceAt = ''; choicesList.scrollTop = 0; drawChoices(true); });
	choicesFree.addEventListener('click', () => { choiceFreeOnly = !choiceFreeOnly; choiceAt = ''; choicesList.scrollTop = 0; drawChoices(true); choicesFind.focus(); });
	choicesRail.addEventListener('click', e => {
		const btn = e.target.closest('.rail-item'); if (!btn) { return; }
		const next = btn.dataset.provider || '';
		choiceProvider = choiceProvider === next && next ? '' : next;
		choiceAt = ''; choicesList.scrollTop = 0; drawChoices(true); choicesFind.focus();
	});
	choicesBox.addEventListener('keydown', e => {
		if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeChoices(opener(choiceKind)); return; }
		if (e.target !== choicesFind || e.isComposing) { return; }
		if (e.key === 'Enter') { e.preventDefault(); takeChoice(choiceAt); return; }
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) { return; }
		e.preventDefault(); const rows = choiceRows(); const next = rows[Math.max(0, Math.min(rows.length - 1, rows.findIndex(row => row.classList.contains('at')) + step))]; if (next) { markChoice(next.dataset.value, true); }
	});
	choicesList.addEventListener('click', e => {
		const row = e.target.closest('.choice'); if (!row) { return; }
		if (e.target.closest('.star')) { choiceAt = row.dataset.value; vscode.postMessage({ type: 'favourite', text: choiceKind, value: row.dataset.value }); choicesFind.focus(); return; }
		takeChoice(row.dataset.value);
	});
	choicesMore.addEventListener('click', () => { vscode.postMessage({ ...targetState, type: 'action', action: 'configureModels' }); closeChoices(); });
	document.addEventListener('mousedown', e => { if (!choicesBox.contains(e.target) && !agent.contains(e.target) && !model.contains(e.target)) { closeChoices(); } });
	window.addEventListener('message', ({ data }) => { if (data.type === 'choices' && data.kind === choiceKind && !choicesBox.hidden) { const first = !choiceGroups.length; choiceGroups = data.groups; drawChoices(first); } });
`;
