/*---------------------------------------------------------------------------------------------
 *  Restore center markup. Every architecture name and step label is escaped.
 *  The lane is the graph. The side pane is the selected step.
 *--------------------------------------------------------------------------------------------*/

import { describeStepDetail, type RestoreArchitectureView, type RestoreSaveStatus, type RestoreStepView } from './restoreModel.ts';

/** Lane colours, one per architecture, like branch lanes in a commit graph. */
const LANES = 5;

export interface RestorePage {
	readonly projectName?: string;
	readonly architectures: readonly RestoreArchitectureView[];
	readonly message?: string;
}

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => {
		switch (character) {
			case '&': return '&amp;';
			case '<': return '&lt;';
			case '>': return '&gt;';
			case '"': return '&quot;';
			default: return '&#39;';
		}
	});
}

function fileItems(names: readonly string[] | undefined, kind: 'added' | 'changed'): string {
	return (names ?? []).map(name => `<li data-kind="${kind}">${escapeHtml(name)}</li>`).join('');
}

function countChips(detail: string): string {
	if (detail === '1 file') {
		return '<span class="chip changed">~1</span>';
	}
	const created = /^\+(\d+)/.exec(detail);
	const changed = /~(\d+)/.exec(detail);
	const chips: string[] = [];
	if (created) {
		chips.push(`<span class="chip added">+${created[1]}</span>`);
	}
	if (changed) {
		chips.push(`<span class="chip changed">~${changed[1]}</span>`);
	}
	return chips.join('');
}

function fileGroup(item: RestoreArchitectureView, title: string, names: readonly string[] | undefined, kind: 'added' | 'changed', stepId?: string): string {
	if (!names || names.length === 0) {
		return '';
	}
	const mark = kind === 'added' ? 'A' : 'M';
	const step = stepId ? ` data-step="${escapeHtml(stepId)}"` : '';
	const tip = escapeHtml(stepId
		? 'Compare this saved copy with the current file. This does not change the file.'
		: 'Compare unsaved edits with the file on disk, or open the file.');
	const rows = names.map(name => `<li data-kind="${kind}"><button type="button" class="file-row" data-action="reveal" data-architecture="${escapeHtml(item.architectureId)}" data-name="${escapeHtml(item.name)}" data-file="${escapeHtml(name)}"${step} title="${tip}"><span class="mark">${mark}</span><span class="path">${escapeHtml(name)}</span></button></li>`).join('');
	return `<h4 class="kind">${title}</h4><ul class="inspect-files">${rows}</ul>`;
}

function includesFile(step: RestoreStepView, fileName: string): boolean {
	const wanted = fileName.toLowerCase();
	return [...step.added, ...step.changed].some(name => name.toLowerCase() === wanted);
}

function openFileSentence(fileName: string | undefined, step: RestoreStepView | undefined): string {
	if (!fileName) {
		return '';
	}
	if (!step) {
		return `The open file is ${fileName}.`;
	}
	return includesFile(step, fileName) ? `This step includes ${fileName}.` : `This step does not include ${fileName}.`;
}

function stepRow(item: RestoreArchitectureView, step: RestoreStepView, selected: boolean): string {
	const words = describeStepDetail(step.detail);
	return `<li>
		<button type="button" class="row" title="Select this step. Undo puts only this one back. Other steps stay." data-action="select" data-architecture="${escapeHtml(item.architectureId)}" data-name="${escapeHtml(item.name)}" data-step="${escapeHtml(step.id)}" aria-selected="${selected ? 'true' : 'false'}">
			<span class="lane" aria-hidden="true"><span class="dot"></span></span>
			<span class="face">
				<span class="label">${escapeHtml(step.label)}</span>
				<span class="chips">${countChips(step.detail)}</span>
				<span class="age" data-at="${String(step.at)}"></span>
			</span>
			<span class="words">${escapeHtml(words)}</span>
			<time data-at="${String(step.at)}" hidden></time>
			<ul class="names" hidden>${fileItems(step.added, 'added')}${fileItems(step.changed, 'changed')}</ul>
		</button>
	</li>`;
}

function workingRow(item: RestoreArchitectureView, selected: boolean): string {
	const copy = item.workingCopy;
	if (!copy) {
		return '';
	}
	const count = copy.files.length;
	const tone = copy.tone === 'warning' ? 'warning' : 'work';
	const chip = tone === 'warning' ? 'warn' : 'work';
	return `<li>
		<button type="button" class="row" title="${tone === 'warning' ? 'Unsaved edits need attention. They are not in history yet.' : 'Unsaved edits. They are not in history until you save.'}" data-action="select" data-wip="true" data-tone="${tone}" aria-selected="${selected ? 'true' : 'false'}">
			<span class="lane" aria-hidden="true"><span class="dot"></span></span>
			<span class="face">
				<span class="label">Working copy</span>
				<span class="chips"><span class="chip ${chip}">WIP</span>${count > 0 ? `<span class="chip changed">~${count}</span>` : ''}</span>
				<span class="age">now</span>
			</span>
			<span class="words">${escapeHtml(copy.detail)}</span>
			<ul class="names" hidden>${fileItems(copy.files, 'changed')}</ul>
		</button>
	</li>`;
}

function inspector(item: RestoreArchitectureView, step: RestoreStepView | undefined, working: boolean): string {
	const copy = working ? item.workingCopy : undefined;
	const title = copy ? 'Working copy' : step ? escapeHtml(step.label) : 'You are here';
	const words = copy ? escapeHtml(copy.detail) : step ? escapeHtml(describeStepDetail(step.detail)) : 'Current saved files';
	const clock = !copy && step ? `<time class="inspect-time" data-at="${String(step.at)}"></time>` : '';
	const files = copy
		? fileGroup(item, 'Changed', copy.files, 'changed')
		: step
			? `${fileGroup(item, 'Added', step.added, 'added', step.id)}${fileGroup(item, 'Changed', step.changed, 'changed', step.id)}${(step.added.length === 0 && step.changed.length === 0) ? '<p class="muted empty-files">No file list for this step.</p>' : ''}`
			: (item.steps.length === 0 ? '<p class="muted empty-files">No saved steps yet. Every save shows up here.</p>' : '');
	const note = copy ? 'Not in history yet. Saving keeps a step on its own, so you never save twice.' : openFileSentence(item.activeFile, step);
	const undo = !copy && step
		? `<button type="button" title="Put only this step back. Other steps stay. This does not run Terraform." data-action="undo" data-architecture="${escapeHtml(item.architectureId)}" data-name="${escapeHtml(item.name)}" data-step="${escapeHtml(step.id)}">Undo</button>`
		: '<button type="button" data-action="undo" hidden>Undo</button>';
	const changes = !copy && step
		? `<button type="button" title="Show every file of this step before and after, side by side. This does not change any file." data-action="changes" data-architecture="${escapeHtml(item.architectureId)}" data-name="${escapeHtml(item.name)}" data-step="${escapeHtml(step.id)}">Open Changes</button>`
		: '<button type="button" data-action="changes" hidden>Open Changes</button>';
	return `<aside class="inspector" aria-live="polite">
		<h3 class="inspect-title">${title}</h3>
		<p class="inspect-words">${words}</p>
		${clock}
		<div class="files">${files}</div>
		<p class="inspect-note">${note ? escapeHtml(note) : ''}</p>
		<div class="actions">${changes}${undo}</div>
	</aside>`;
}

function saveState(status: RestoreSaveStatus | undefined): string {
	return status ? `<span class="state" data-kind="${status.kind}" role="status" title="${escapeHtml(status.tip)}">${escapeHtml(status.text)}</span>` : '';
}

function architectureSection(item: RestoreArchitectureView, index: number): string {
	const file = item.activeFile ? `<p class="file">File open: ${escapeHtml(item.activeFile)}</p>` : '';
	const badge = item.open ? '<span class="badge" title="This architecture is open on the canvas.">Open</span>' : `<button type="button" title="Open this architecture on the canvas before undoing a step here." data-action="open" data-architecture="${escapeHtml(item.architectureId)}">Open</button>`;
	const working = Boolean(item.workingCopy);
	const selected = working ? undefined : item.steps[0];
	const rows = item.steps.map(step => stepRow(item, step, step === selected)).join('');
	const body = item.error
		? `<p class="muted">${escapeHtml(item.error)}</p>`
		: `<div class="split">
			<div class="graph-box">
			<div class="columns" aria-hidden="true"><span></span><span>Step</span><span>Changes</span><span>When</span></div>
			<ol class="graph">
				${workingRow(item, working)}
				<li>
					<button type="button" class="row" title="You are here. These are the current saved files. There is nothing to undo." data-action="select" data-current="true" aria-selected="${!working && !selected ? 'true' : 'false'}">
						<span class="lane" aria-hidden="true"><span class="dot"></span></span>
						<span class="face">
							<span class="label">You are here</span>
							<span class="chips"><span class="chip head">HEAD</span></span>
							<span class="age">now</span>
						</span>
						<span class="words">Current saved files</span>
					</button>
				</li>
				${rows}
			</ol>
			</div>
			${inspector(item, selected, working)}
		</div>`;
	return `<section class="lane-${index % LANES}${item.open ? ' open' : ''}" data-architecture="${escapeHtml(item.architectureId)}" data-name="${escapeHtml(item.name)}" data-open-file="${item.activeFile ? escapeHtml(item.activeFile) : ''}">
		<header><h2>${escapeHtml(item.name)}</h2><span class="tools">${saveState(item.status)}${badge}</span></header>
		${file}
		${body}
	</section>`;
}

export function buildRestoreHtml(page: RestorePage, nonce: string, cspSource: string): string {
	const intro = page.message
		? `<p class="muted">${escapeHtml(page.message)}</p>`
		: `<p class="lead">${page.projectName ? `${escapeHtml(page.projectName)}. ` : ''}Each architecture has its own graph. Every save, from the canvas or the editor, adds a step on its own. Select a step to see its files. Undo puts that one save back. The dotted Working copy row is unsaved work, not a restore point.</p>
			<details class="guide"><summary>How Restore works</summary><ul>
				<li>Select a step to read its time and files. Undo puts only that step back.</li>
				<li>Click a file on a saved step to compare the saved copy with the file on disk. The file stays as it is until you choose Undo.</li>
				<li>Saving adds a step on its own, from the canvas or the editor. Editor auto-saves of one file within five minutes are one step.</li>
				<li>Working copy and You are here are not restore points. Discarding unsaved work leaves history as it was.</li>
				<li>Closing a file, the canvas, this view or CloudForge never removes a step.</li>
				<li>Ctrl+Z undoes unsaved canvas edits. After Undo, it starts from the restored files.</li>
				<li>Restore does not run Terraform and does not change what is deployed.</li>
			</ul></details>
			${page.architectures.map((item, index) => architectureSection(item, index)).join('')}`;
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}' ${cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Restore</title>
<style nonce="${nonce}">
	:root { --added: var(--vscode-gitDecoration-addedResourceForeground, var(--vscode-charts-green, #3fb950)); --changed: var(--vscode-gitDecoration-modifiedResourceForeground, var(--vscode-charts-yellow, #d29922)); --surface: var(--vscode-sideBar-background, var(--vscode-editor-background)); --row: 24px; --rail: 26px; --dot: 10px; }
	body { margin: 0; padding: 0 0 12px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: 13px; background: var(--surface); }
	h1 { margin: 0; padding: 8px 12px 0; font-size: 11px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--vscode-descriptionForeground); }
	.lead, .file, .inspect-note, .empty-files { color: var(--vscode-descriptionForeground); line-height: 1.4; }
	.lead { margin: 2px 12px 8px; font-size: 12px; }
	details.guide { margin: 0 12px 8px; font-size: 12px; color: var(--vscode-descriptionForeground); }
	details.guide summary { cursor: pointer; }
	details.guide ul { margin: 4px 0 0; padding-left: 18px; }
	details.guide li { margin: 2px 0; }
	.file { margin: 0; padding: 0 10px 4px; font-size: 11px; }
	section { --lane: var(--vscode-charts-blue, #3794ff); container-type: inline-size; margin: 0; padding: 0; border: 0; border-top: 1px solid var(--vscode-panel-border, transparent); }
	section.lane-1 { --lane: var(--vscode-charts-purple, #b180d7); }
	section.lane-2 { --lane: var(--vscode-charts-green, #89d185); }
	section.lane-3 { --lane: var(--vscode-charts-orange, #d18616); }
	section.lane-4 { --lane: var(--vscode-charts-yellow, #cca700); }
	section header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 26px; padding: 0 10px; background: var(--vscode-sideBarSectionHeader-background, var(--vscode-editorWidget-background)); }
	section header h2::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--lane); }
	section.open header h2::before { background: var(--lane); }
	h2 { margin: 0; min-width: 0; font-size: 12px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.tools { display: flex; align-items: center; gap: 8px; flex: none; }
	.badge { font-size: 10px; line-height: 16px; padding: 0 6px; border-radius: 4px; color: var(--lane); box-shadow: inset 0 0 0 1px var(--lane); }
	.state { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
	.state::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--added); }
	.state[data-kind="unsaved"]::before { background: var(--changed); }
	.state[data-kind="saving"]::before { background: transparent; box-shadow: inset 0 0 0 1.5px var(--lane); animation: pulse 0.9s ease-in-out infinite alternate; }
	.state[data-kind="failed"] { color: var(--vscode-errorForeground); }
	.state[data-kind="failed"]::before { background: var(--vscode-errorForeground); }
	@keyframes pulse { to { opacity: 0.35; } }
	@media (prefers-reduced-motion: reduce) { .state[data-kind="saving"]::before { animation: none; } .dot, .chip.head { transition: none; } }
	.split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(200px, 280px); align-items: start; }
	@container (max-width: 640px) {
		.split { grid-template-columns: minmax(0, 1fr); }
		.inspector { border-left: 0; border-top: 1px solid var(--vscode-panel-border, transparent); }
		.graph { max-height: 280px; }
	}
	.graph-box { min-width: 0; }
	.columns { display: grid; grid-template-columns: var(--rail) minmax(0, 1fr) 56px 92px; gap: 8px; align-items: center; height: 22px; padding-right: 10px; font-size: 11px; color: var(--vscode-descriptionForeground); border-bottom: 1px solid var(--vscode-panel-border, transparent); }
	.graph { position: relative; list-style: none; margin: 0; padding: 0; max-height: min(70vh, 640px); overflow: auto; }
	.graph::before { content: ''; position: absolute; left: calc(var(--rail) / 2 - 1px); top: calc(var(--row) / 2); bottom: calc(var(--row) / 2); width: 2px; background: var(--lane); opacity: 0.78; pointer-events: none; }
	.graph > li:nth-child(even) .face { background: color-mix(in srgb, var(--lane) 4%, transparent); }
	.row { position: relative; display: grid; grid-template-columns: var(--rail) minmax(0, 1fr); align-items: center; width: 100%; height: var(--row); margin: 0; padding: 0; text-align: left; color: inherit; font: inherit; background: transparent; border: 0; cursor: pointer; }
	.row:hover .face { background: var(--vscode-list-hoverBackground); color: var(--vscode-list-hoverForeground, inherit); }
	.row[aria-selected="true"] .face { background: var(--vscode-list-inactiveSelectionBackground); color: var(--vscode-list-inactiveSelectionForeground, inherit); }
	.graph:focus-within .row[aria-selected="true"] .face { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground, inherit); }
	.row[aria-selected="true"] .age { color: inherit; }
	.lane { position: relative; width: var(--rail); height: var(--row); }
	.dot { position: absolute; left: calc((var(--rail) - var(--dot)) / 2); top: calc((var(--row) - var(--dot)) / 2); width: var(--dot); height: var(--dot); box-sizing: border-box; border-radius: 50%; background: var(--surface); border: 2px solid var(--lane); z-index: 1; transition: transform 120ms ease-out; }
	.row:hover .dot { transform: scale(1.18); }
	.row[data-current="true"] .dot { background: var(--lane); }
	.row[data-wip="true"] .dot { border: 1.75px dotted var(--lane); }
	.row[data-wip="true"][data-tone="warning"] .dot { border-color: var(--vscode-editorWarning-foreground, var(--changed)); }
	.row[data-wip="true"] .label { font-style: italic; }
	.face { display: grid; grid-template-columns: minmax(0, 1fr) 56px 92px; gap: 8px; align-items: center; height: 100%; min-width: 0; padding-right: 10px; }
	.label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chips { display: flex; gap: 4px; }
	.chip { font-family: var(--vscode-editor-font-family); font-size: 10px; line-height: 16px; padding: 0 4px; border-radius: 3px; }
	.chip.added { color: var(--added); background: color-mix(in srgb, var(--added) 18%, transparent); }
	.chip.changed { color: var(--changed); background: color-mix(in srgb, var(--changed) 18%, transparent); }
	.chip.work { color: var(--lane); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--lane) 60%, transparent); }
	.chip.warn { color: var(--changed); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--changed) 60%, transparent); }
	.chip.head { font-family: var(--vscode-font-family); font-weight: 600; padding: 0 6px; border-radius: 4px; color: var(--lane); box-shadow: inset 0 0 0 1px var(--lane); transition: background-color 120ms ease-out, color 120ms ease-out; }
	.row:hover .chip.head, .row[aria-selected="true"] .chip.head { color: var(--surface); background: var(--lane); }
	.age, .inspect-time { font-size: 11px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.words, .names { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
	.inspector { position: sticky; top: 0; border-left: 1px solid var(--vscode-panel-border, transparent); padding: 10px 12px 12px; min-width: 0; }
	.inspect-title { margin: 0 0 4px; font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
	.inspect-words { margin: 0; color: var(--vscode-descriptionForeground); }
	.inspect-time { display: block; margin-top: 4px; }
	.kind { margin: 12px 0 4px; font-size: 11px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; color: var(--vscode-descriptionForeground); }
	.inspect-files { list-style: none; margin: 0; padding: 0; }
	.file-row { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 6px; align-items: center; width: 100%; height: 22px; margin: 0; padding: 0 4px; border: 0; background: transparent; color: inherit; font: inherit; font-family: var(--vscode-editor-font-family); font-size: 12px; text-align: left; cursor: pointer; }
	.file-row:hover { background: var(--vscode-list-hoverBackground); }
	.path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.mark { font-weight: 700; }
	li[data-kind="added"] .mark { color: var(--added); }
	li[data-kind="changed"] .mark { color: var(--changed); }
	.inspect-note { margin: 8px 0 0; min-height: 1em; font-size: 12px; }
	button[data-action="open"], button[data-action="undo"] { font: inherit; font-size: 12px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 4px; padding: 4px 10px; cursor: pointer; }
	.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
	button[data-action="changes"] { font: inherit; font-size: 12px; border: 0; border-radius: 4px; padding: 4px 10px; cursor: pointer; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
	button[data-action="changes"]:hover { background: var(--vscode-button-secondaryHoverBackground); }
	button[hidden] { display: none; }
	button[data-action="undo"]:hover { background: var(--vscode-button-hoverBackground); }
	button[data-action="open"] { font-size: 11px; padding: 1px 8px; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
	button[data-action="open"]:hover { background: var(--vscode-button-secondaryHoverBackground); }
	button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
	.row:focus-visible { outline: none; }
	.row:focus-visible .face { outline: 1px solid var(--vscode-list-focusOutline, var(--vscode-focusBorder)); outline-offset: -1px; }
</style>
</head>
<body>
	<h1>Restore</h1>
	${intro}
	<script nonce="${nonce}">
		const vscode = acquireVsCodeApi();
		const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
		const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		const pad = value => String(value).padStart(2, '0');
		const clockText = at => {
			const date = new Date(at);
			return weekdays[date.getDay()] + ' ' + date.getDate() + ' ' + months[date.getMonth()] + ' ' + date.getFullYear() + ', ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
		};
		const ageText = (at, now) => {
			const delta = now - at;
			if (!Number.isFinite(delta) || delta < 45000) { return 'just now'; }
			const phrase = (count, unit) => count + ' ' + unit + ' ago';
			if (delta < 3600000) {
				const count = Math.max(1, Math.round(delta / 60000));
				return phrase(count, count === 1 ? 'minute' : 'minutes');
			}
			if (delta < 86400000) {
				const count = Math.max(1, Math.round(delta / 3600000));
				return phrase(count, count === 1 ? 'hour' : 'hours');
			}
			const count = Math.max(1, Math.round(delta / 86400000));
			return phrase(count, count === 1 ? 'day' : 'days');
		};
		const now = Date.now();
		for (const node of document.querySelectorAll('[data-at]')) {
			const at = Number(node.dataset.at);
			if (!Number.isFinite(at)) { continue; }
			if (node.tagName === 'TIME') {
				node.dateTime = new Date(at).toISOString();
				node.textContent = clockText(at);
			} else {
				node.textContent = ageText(at, now);
			}
		}
		function group(section, box, row, title, items, kind) {
			if (items.length === 0) { return; }
			const heading = document.createElement('h4');
			heading.className = 'kind';
			heading.textContent = title;
			const list = document.createElement('ul');
			list.className = 'inspect-files';
			for (const item of items) {
				const line = document.createElement('li');
				line.dataset.kind = kind;
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'file-row';
				button.dataset.action = 'reveal';
				button.dataset.architecture = section ? section.dataset.architecture || '' : '';
				button.dataset.name = section ? section.dataset.name || '' : '';
				button.dataset.file = item.textContent || '';
				if (row.dataset.step) { button.dataset.step = row.dataset.step; }
				button.title = row.dataset.step ? 'Compare this saved copy with the current file. This does not change the file.' : 'Compare unsaved edits with the file on disk, or open the file.';
				const mark = document.createElement('span');
				mark.className = 'mark';
				mark.textContent = kind === 'added' ? 'A' : 'M';
				const path = document.createElement('span');
				path.className = 'path';
				path.textContent = item.textContent;
				button.append(mark, path);
				line.append(button);
				list.append(line);
			}
			box.append(heading, list);
		}
		function show(row) {
			const section = row.closest('section');
			const pane = section ? section.querySelector('.inspector') : null;
			if (!section || !pane) { return; }
			for (const other of section.querySelectorAll('.row')) { other.setAttribute('aria-selected', 'false'); }
			row.setAttribute('aria-selected', 'true');
			const title = row.querySelector('.label');
			const words = row.querySelector('.words');
			const clock = row.querySelector('time');
			pane.querySelector('.inspect-title').textContent = title ? title.textContent : '';
			pane.querySelector('.inspect-words').textContent = words ? words.textContent : '';
			let when = pane.querySelector('.inspect-time');
			if (clock) {
				if (!when) {
					when = document.createElement('time');
					when.className = 'inspect-time';
					pane.querySelector('.inspect-words').after(when);
				}
				when.dateTime = clock.dateTime;
				when.textContent = clock.textContent;
			} else if (when) {
				when.remove();
			}
			const box = pane.querySelector('.files');
			box.replaceChildren();
			const added = [...row.querySelectorAll('.names li[data-kind="added"]')];
			const changed = [...row.querySelectorAll('.names li[data-kind="changed"]')];
			group(section, box, row, 'Added', added, 'added');
			group(section, box, row, 'Changed', changed, 'changed');
			if (row.dataset.current !== 'true' && added.length === 0 && changed.length === 0) {
				const empty = document.createElement('p');
				empty.className = 'muted empty-files';
				empty.textContent = 'No file list for this step.';
				box.append(empty);
			}
			if (row.dataset.current === 'true' && !section.querySelector('.row[data-step]')) {
				const empty = document.createElement('p');
				empty.className = 'muted empty-files';
				empty.textContent = 'No saved steps yet. Every save shows up here.';
				box.append(empty);
			}
			const openFile = section.dataset.openFile || '';
			const names = [...added, ...changed].map(item => (item.textContent || '').toLowerCase());
			const note = pane.querySelector('.inspect-note');
			if (row.dataset.wip === 'true') {
				note.textContent = 'Not in history yet. Saving keeps a step on its own, so you never save twice.';
			} else if (!openFile) {
				note.textContent = '';
			} else if (row.dataset.current === 'true') {
				note.textContent = 'The open file is ' + openFile + '.';
			} else {
				note.textContent = names.includes(openFile.toLowerCase()) ? 'This step includes ' + openFile + '.' : 'This step does not include ' + openFile + '.';
			}
			for (const action of pane.querySelectorAll('button[data-action="undo"], button[data-action="changes"]')) {
				if (row.dataset.current === 'true' || row.dataset.wip === 'true') {
					action.hidden = true;
				} else {
					action.hidden = false;
					action.dataset.architecture = row.dataset.architecture || '';
					action.dataset.name = row.dataset.name || '';
					action.dataset.step = row.dataset.step || '';
				}
			}
			const saved = vscode.getState() || {};
			const picks = Object.assign({}, saved.picks);
			picks[section.dataset.architecture || ''] = row.dataset.wip === 'true' ? 'wip' : row.dataset.current === 'true' ? 'current' : (row.dataset.step || '');
			vscode.setState({ picks });
		}
		const picks = (vscode.getState() || {}).picks || {};
		for (const section of document.querySelectorAll('section[data-architecture]')) {
			const picked = picks[section.dataset.architecture || ''];
			const rows = [...section.querySelectorAll('.row')];
			const remembered = picked ? rows.find(row => picked === 'wip' ? row.dataset.wip === 'true' : picked === 'current' ? row.dataset.current === 'true' : row.dataset.step === picked) : undefined;
			const fallback = section.querySelector('.row[data-wip]') || section.querySelector('.row[data-step]') || section.querySelector('.row[data-current]');
			if (remembered) { show(remembered); }
			else if (fallback && !section.querySelector('.row[aria-selected="true"]')) { show(fallback); }
		}
		document.body.addEventListener('click', event => {
			const button = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
			if (!button) { return; }
			if (button.dataset.action === 'select') {
				show(button);
				return;
			}
			vscode.postMessage({
				type: button.dataset.action,
				architectureId: button.dataset.architecture,
				architectureName: button.dataset.name,
				stepId: button.dataset.step,
				fileName: button.dataset.file,
			});
		});
		document.body.addEventListener('keydown', event => {
			if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; }
			const current = event.target instanceof Element ? event.target.closest('.row') : null;
			if (!current) { return; }
			const graph = current.closest('.graph');
			if (!graph) { return; }
			const rows = [...graph.querySelectorAll('.row')];
			const index = rows.indexOf(current);
			const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)];
			if (!next) { return; }
			event.preventDefault();
			next.focus();
			show(next);
		});
	</script>
</body>
</html>`;
}
