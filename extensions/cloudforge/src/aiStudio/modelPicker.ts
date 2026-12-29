/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The dialog to choose a model in. One OpenRouter key brings hundreds of them, too many for the quick pick at the top of
// the window. Pure, tested with `node --test`.

import { escapeHtml } from '../agent/agentModel.ts';
import { STAR } from './chatPickers.ts';
import { sourceLabel, type BridgeModel } from './aiStudioModel.ts';

/** One model in the dialog. */
export interface PickerModel {
	readonly value: string;
	readonly name: string;
	/** Where it comes from: Claude, OpenRouter, Ollama. */
	readonly source: string;
	/** Who made it, where one source has the models of many makers. */
	readonly maker?: string;
	/** Tokens it can read at once. */
	readonly context?: number;
	readonly price?: string;
	readonly local?: boolean;
	readonly tools?: boolean;
	readonly sizeBytes?: number;
	/** Its id on OpenRouter while the model lists leave it out. */
	readonly add?: string;
}

/** What the dialog offers besides the models. */
export interface PickerAction {
	readonly value: string;
	readonly label: string;
}

const FREE = 'Free';

/** Describes a model of the engine for the dialog. */
export function pickerModel(value: string, model: { readonly providerID: string; readonly name: string }, facts: BridgeModel | undefined): PickerModel {
	const source = sourceLabel(model.providerID) ?? (facts?.source === 'copilot' ? 'GitHub Copilot' : facts?.source) ?? 'CloudForge';
	const name = model.name.replace(/ \([^()]*\)$/, suffix => source.startsWith(suffix.slice(2, -1)) || facts?.source === suffix.slice(2, -1) ? '' : suffix);
	return {
		value, source, ...(source === 'OpenRouter' ? openRouterName(name) : { name }),
		...(facts ? { context: facts.maxInputTokens, price: facts.price, local: facts.local, tools: facts.tools, sizeBytes: facts.sizeBytes } : {})
	};
}

/** OpenRouter puts the maker in the name, and what a tag here says too: "Google: Gemma 4 (free)". */
export function openRouterName(full: string): { readonly name: string; readonly maker?: string } {
	const name = full.replace(/ \(free\)$/, '');
	const at = name.indexOf(': ');
	return at > 0 ? { maker: name.slice(0, at), name: name.slice(at + 2) } : { name };
}

function tokens(count: number): string {
	return count >= 1e6 ? `${Number((count / 1e6).toFixed(1))}M` : `${Math.round(count / 1000)}K`;
}

function row(model: PickerModel, index: number, current: string | undefined, starred: boolean): string {
	const about = model.price ?? (model.local ? `On this computer${model.sizeBytes ? `, ${(model.sizeBytes / 1e9).toFixed(1)} GB` : ''}` : '');
	const kinds = [model.source, ...(model.price === FREE ? ['free'] : []), ...(model.local ? ['local'] : [])];
	return `<div class="model" role="option" id="m${index}" data-value="${escapeHtml(model.value)}" data-kinds="${escapeHtml(JSON.stringify(kinds))}" data-text="${escapeHtml([model.name, model.maker, model.source, model.add, about].join(' ').toLowerCase())}" aria-selected="${model.value === current}">`
		+ `<span class="who"><span class="name">${escapeHtml(model.name)}</span>${model.value === current ? '<span class="tag now">In use</span>' : ''}${model.price === FREE ? '<span class="tag">Free</span>' : ''}${model.tools === false ? '<span class="tag warn" title="It can answer, but it cannot read or change your architecture.">Chat only</span>' : ''}</span>`
		+ `<span class="context">${model.context ? `<span title="How much it can read at once">${tokens(model.context)} tokens</span>` : ''}</span>`
		+ `<span class="about">${model.price === FREE ? '' : escapeHtml(about)}</span>`
		+ `<button class="star" aria-pressed="${starred}" title="Favourite" aria-label="Favourite: ${escapeHtml(model.name)}">${STAR}</button></div>`;
}

/** The whole page: the search, where models come from on the left, and the models under their maker. */
export function buildModelPicker(nonce: string, cspSource: string, title: string, models: readonly PickerModel[], current: string | undefined, actions: readonly PickerAction[], favourites: readonly string[] = [], recent: readonly string[] = []): string {
	const headings = new Map<string, PickerModel[]>();
	for (const model of models) {
		const heading = model.maker ? `${model.source} · ${model.maker}` : model.source;
		headings.set(heading, [...headings.get(heading) ?? [], model]);
	}
	const sources = new Map<string, number>();
	for (const model of models) { sources.set(model.source, (sources.get(model.source) ?? 0) + 1); }
	const kind = (value: string, label: string, count: number) => count ? `<button class="kind" data-kind="${escapeHtml(value)}" aria-pressed="${value === ''}"><span>${escapeHtml(label)}</span><span class="count">${count}</span></button>` : '';
	let index = 0;
	const find = (values: readonly string[]) => values.flatMap(value => models.find(model => model.value === value) ?? []);
	const section = (heading: string, group: readonly PickerModel[], short = false) => group.length ? `<section role="group" aria-label="${escapeHtml(heading)}"${short ? ' data-short' : ''}><h2>${escapeHtml(heading)}</h2>${group.map(model => row(model, index++, current, favourites.includes(model.value))).join('')}</section>` : '';
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style nonce="${nonce}">
* { box-sizing: border-box; }
body { margin: 0; padding: 0; height: 100vh; display: flex; flex-direction: column; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
[hidden] { display: none !important; }
#find { margin: 16px 20px 12px; padding: 9px 12px; font: inherit; font-size: 1.1em; border: 1px solid var(--vscode-input-border, color-mix(in srgb, var(--vscode-foreground) 26%, transparent)); border-radius: 8px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); }
#find:focus, button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.columns { flex: 1; min-height: 0; display: flex; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
nav { flex: 0 0 210px; overflow-y: auto; padding: 12px 10px 12px 20px; border-right: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); display: flex; flex-direction: column; gap: 2px; }
nav hr { width: 100%; margin: 8px 0; border: 0; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
button { font: inherit; cursor: pointer; color: var(--vscode-foreground); }
.kind { display: flex; justify-content: space-between; gap: 8px; padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; text-align: left; }
.kind:hover { background: var(--vscode-list-hoverBackground); }
/* The light theme's own selection colour is that of the page. */
.kind[aria-pressed=true], .model.at { background: color-mix(in srgb, var(--vscode-button-background) 22%, transparent); }
.count, .context, .about, h2, #none { color: var(--vscode-descriptionForeground); }
.kind[aria-pressed=true] .count { color: inherit; }
#list { flex: 1; min-width: 0; overflow-y: auto; padding: 0 20px 12px 12px; }
h2 { position: sticky; top: 0; margin: 0; padding: 12px 10px 6px; font-size: 0.92em; font-weight: 600; background: var(--vscode-editor-background); }
.model { display: grid; grid-template-columns: minmax(0, 1fr) 110px minmax(0, 260px) 24px; gap: 12px; align-items: center; padding: 7px 10px; border-radius: 6px; cursor: pointer; }
.model:hover { background: var(--vscode-list-hoverBackground); }
.model.at .context, .model.at .about { color: inherit; }
.name, .about { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.context, .about { font-size: 0.92em; text-align: right; }
.who { display: flex; gap: 8px; align-items: center; min-width: 0; }
.tag { flex: none; padding: 1px 7px; border-radius: 8px; font-size: 0.85em; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.tag.warn { background: transparent; border: 1px solid var(--vscode-editorWarning-foreground); color: inherit; }
button.star { width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border: 0; background: transparent; color: var(--vscode-descriptionForeground); }
button.star svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linejoin: round; }
button.star[aria-pressed=true] { color: #8b5cf6; } button.star[aria-pressed=true] svg { fill: currentColor; }
#none { padding: 24px 10px; }
footer { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 12px 20px; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, transparent)); }
footer button { padding: 4px 10px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 18%, transparent); border-radius: 6px; background: transparent; }
footer button:hover { border-color: var(--vscode-focusBorder); background: var(--vscode-list-hoverBackground); }
@media (max-width: 720px) { .context { display: none; } .model { grid-template-columns: minmax(0, 1fr) minmax(0, 180px) 24px; } nav { flex-basis: 150px; padding-left: 10px; } }
</style>
</head>
<body>
<input id="find" type="text" role="combobox" aria-expanded="true" aria-controls="list" aria-label="${escapeHtml(title)}" placeholder="Search by name, maker or price" autocomplete="off" spellcheck="false">
<div class="columns">
<nav aria-label="Where models come from">${kind('', 'All models', models.length)}${kind('free', 'Free', models.filter(m => m.price === FREE).length)}${kind('local', 'On this computer', models.filter(m => m.local).length)}<hr>${[...sources].map(([source, count]) => kind(source, source, count)).join('')}</nav>
<div id="list" role="listbox" aria-label="Models">${section('Favourites', find(favourites), true)}${section('Recent', find(recent.filter(value => !favourites.includes(value))), true)}${[...headings].map(([heading, group]) => section(heading, group)).join('')}<p id="none" role="status" hidden>No model fits. Try another word, or choose All models.</p></div>
</div>
${actions.length ? `<footer>${actions.map(action => `<button data-action="${escapeHtml(action.value)}">${escapeHtml(action.label)}</button>`).join('')}</footer>` : ''}
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const find = document.getElementById('find');
	const rows = [...document.querySelectorAll('.model')];
	const kinds = [...document.querySelectorAll('.kind')];
	let kind = '', at;
	const shown = () => rows.filter(row => !row.hidden && !row.closest('section').hidden);
	function go(row, block) {
		at?.classList.remove('at');
		at = row;
		if (row) { row.classList.add('at'); row.scrollIntoView({ block: block || 'nearest' }); find.setAttribute('aria-activedescendant', row.id); } else { find.removeAttribute('aria-activedescendant'); }
	}
	function filter() {
		const words = find.value.toLowerCase().split(/\\s+/).filter(Boolean);
		for (const row of rows) { row.hidden = !!kind && !JSON.parse(row.dataset.kinds).includes(kind) || !words.every(word => row.dataset.text.includes(word)); }
		for (const section of document.querySelectorAll('section')) { section.hidden = 'short' in section.dataset && (!!kind || words.length > 0) || !section.querySelector('.model:not([hidden])'); }
		const left = shown();
		document.getElementById('none').hidden = left.length > 0;
		go(left.find(row => row.getAttribute('aria-selected') === 'true') || left[0], 'center');
	}
	find.addEventListener('input', filter);
	document.addEventListener('keydown', e => {
		if (e.key === 'Escape') { vscode.postMessage({ type: 'close' }); return; }
		if (e.target !== find) { return; }
		if (e.key === 'Enter' && at) { vscode.postMessage({ type: 'model', value: at.dataset.value }); return; }
		const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
		if (!step) { return; }
		e.preventDefault();
		const left = shown();
		go(left[Math.max(0, Math.min(left.length - 1, left.indexOf(at) + step))]);
	});
	document.addEventListener('click', e => {
		const row = e.target.closest('.model'), button = e.target.closest('button');
		if (button?.classList.contains('star')) {
			const on = button.getAttribute('aria-pressed') !== 'true';
			for (const other of rows) { if (other.dataset.value === row.dataset.value) { other.querySelector('.star').setAttribute('aria-pressed', String(on)); } }
			vscode.postMessage({ type: 'favourite', value: row.dataset.value });
			find.focus();
		} else if (row) { vscode.postMessage({ type: 'model', value: row.dataset.value }); }
		else if (button?.dataset.action) { vscode.postMessage({ type: 'action', value: button.dataset.action }); }
		else if (button) {
			kind = button.dataset.kind;
			for (const other of kinds) { other.setAttribute('aria-pressed', String(other === button)); }
			filter();
			find.focus();
		}
	});
	window.addEventListener('focus', () => find.focus());
	filter();
	find.focus();
}());
</script>
</body>
</html>`;
}
