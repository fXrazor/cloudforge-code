/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The two short lists above the message box: which agent answers, and with which model. Favourites come first, then what
// was used last. The dialog of `modelPicker.ts` stays the place with prices and every model there is.

/** One line in a list. */
export interface Choice {
	readonly value: string;
	readonly name: string;
	/** What an agent is for, or where a model comes from. */
	readonly about?: string;
	readonly tag?: string;
	/** It can look at pictures. */
	readonly pictures?: boolean;
	/** The heading it stands under. */
	readonly group?: string;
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

export const CHOICES_HTML = `<div id="choices" class="choices" role="dialog" hidden>
			<input id="choicesFind" type="text" role="combobox" aria-expanded="true" aria-controls="choicesList" autocomplete="off" spellcheck="false">
			<div id="choicesList" role="listbox"></div>
			<button id="choicesMore" type="button"></button>
		</div>`;

export const CHOICES_CSS = `
.choices { position: absolute; left: -1px; bottom: calc(100% + 6px); z-index: 7; width: min(480px, calc(100% + 2px)); max-height: min(440px, 62vh); display: flex; flex-direction: column; padding: 8px; border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border)); border-radius: 10px; background: var(--vscode-editorWidget-background); box-shadow: 0 6px 24px var(--vscode-widget-shadow); }
#choicesFind { flex: none; padding: 6px 9px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 26%, transparent); border-radius: 7px; }
#choicesFind:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: 0; }
#choicesList { flex: 1; min-height: 0; overflow-y: auto; margin-top: 4px; }
#choicesList h4 { margin: 0; padding: 8px 8px 4px; font-size: 11px; font-weight: 600; color: var(--vscode-descriptionForeground); }
.choice { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 3px 4px 3px 8px; border-radius: 6px; cursor: pointer; }
.choice:hover { background: var(--vscode-list-hoverBackground); }
.choice.at { background: color-mix(in srgb, var(--violet) 20%, transparent); }
.choice .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.choice small { margin-left: 7px; color: var(--vscode-descriptionForeground); font-size: 11px; }
.choices.tall .choice small { display: block; margin: 1px 0 0; white-space: normal; }
.choice .tag { flex: none; font-size: 11px; color: var(--vscode-descriptionForeground); }
.choice .tick { flex: none; width: 12px; }
#choicesList button.star { flex: none; width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border: 0; background: transparent; color: var(--vscode-descriptionForeground); opacity: 0; }
.choice:hover button.star, .choice.at button.star, #choicesList button.star:focus-visible, #choicesList button.star[aria-pressed=true] { opacity: 1; }
#choicesList button.star svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linejoin: round; }
#choicesList button.star[aria-pressed=true] { color: var(--violet); } #choicesList button.star[aria-pressed=true] svg { fill: currentColor; }
#choicesList p { margin: 10px 8px; color: var(--vscode-descriptionForeground); }
#choicesMore { flex: none; margin-top: 6px; }
`;

/** Runs in the page. The lists are asked for when they open, since there can be hundreds of models. */
export const CHOICES_SCRIPT = `
	const choicesBox = document.getElementById('choices'), choicesFind = document.getElementById('choicesFind'), choicesList = document.getElementById('choicesList'), choicesMore = document.getElementById('choicesMore');
	let choiceKind = '', choiceGroups = [], choiceAt = '';
	const opener = kind => kind === 'agent' ? agent : model;
	function openChoices(kind) {
		choiceKind = kind; choiceGroups = []; choiceAt = kind === 'agent' ? agentNow : targetState.modelKey || '';
		choicesBox.hidden = false; choicesBox.classList.toggle('tall', kind === 'agent');
		choicesBox.setAttribute('aria-label', kind === 'agent' ? 'Choose an agent' : 'Choose a model');
		choicesFind.value = ''; choicesFind.placeholder = kind === 'agent' ? 'Search agents' : 'Search models'; choicesFind.setAttribute('aria-label', choicesFind.placeholder);
		choicesMore.textContent = kind === 'agent' ? 'Agent settings…' : 'All models, prices and connections…';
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
	function drawChoices(into) {
		const words = choicesFind.value.toLowerCase().split(/\\s+/).filter(Boolean); const now = choiceKind === 'agent' ? agentNow : targetState.modelKey; const top = choicesList.scrollTop;
		choicesList.textContent = ''; let count = 0;
		for (const group of choiceGroups) {
			const rows = group.rows.filter(row => (choiceKind !== 'model' || !shots.length || row.pictures) && words.every(word => (row.name + ' ' + (row.about || '') + ' ' + (row.tag || '') + ' ' + (row.group || '')).toLowerCase().includes(word)));
			if (!rows.length) { continue; }
			if (group.name) { const title = document.createElement('h4'); title.textContent = group.name; choicesList.append(title); }
			for (const row of rows) {
				const line = document.createElement('div'); line.className = 'choice'; line.id = 'choice-' + count++; line.dataset.value = row.value; line.setAttribute('role', 'option'); line.setAttribute('aria-selected', String(row.value === now));
				const tick = document.createElement('span'); tick.className = 'tick'; tick.textContent = row.value === now ? '✓' : '';
				const text = document.createElement('span'); text.className = 'text'; text.title = row.name; text.append(row.name);
				if (row.about) { const about = document.createElement('small'); about.textContent = row.about; text.append(about); }
				line.append(tick, text);
				if (row.tag) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = row.tag; line.append(tag); }
				const star = document.createElement('button'); star.type = 'button'; star.className = 'star'; star.innerHTML = '${STAR}'; star.setAttribute('aria-pressed', String(row.starred)); star.title = row.starred ? 'Remove from favourites' : 'Add to favourites'; star.setAttribute('aria-label', star.title + ': ' + row.name);
				if (!row.value.startsWith('@')) { line.append(star); } choicesList.append(line);
			}
		}
		if (!count) { const none = document.createElement('p'); none.textContent = choiceGroups.length ? shots.length && !words.length && choiceKind === 'model' ? 'No connected model can look at pictures.' : 'Nothing fits. Try another word.' : choiceKind === 'agent' ? 'The agents are still loading.' : 'No model is connected yet.'; choicesList.append(none); }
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
	choicesMore.addEventListener('click', () => { vscode.postMessage({ ...targetState, type: 'action', action: choiceKind === 'agent' ? 'configureModels' : 'chooseModel' }); closeChoices(); });
	document.addEventListener('mousedown', e => { if (!choicesBox.contains(e.target) && !agent.contains(e.target) && !model.contains(e.target)) { closeChoices(); } });
	window.addEventListener('message', ({ data }) => { if (data.type === 'choices' && data.kind === choiceKind && !choicesBox.hidden) { const first = !choiceGroups.length; choiceGroups = data.groups; drawChoices(first); } });
`;
