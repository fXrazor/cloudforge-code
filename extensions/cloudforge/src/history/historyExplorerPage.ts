/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The page of the Restore Center side bar. Pure: no `vscode`, so it is tested in Node. Everything
// that comes from the service or from files goes through `escapeHtml` before it is part of the page.

import { deletedBlocks } from './bringBack.ts';
import type { CanvasMap } from './revisionDetails.ts';
import { describeOrigin, groupRevisionsByDay, recentlyModifiedResources, revisionTitle, type ArchitectureHistory, type RevisionComparison, type RevisionSummary, type WorkingSummary } from './revisionModel.ts';

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character] ?? character);
}

function bytes(value: number): string {
	return value < 1024 * 1024 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`;
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
const clock = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Today "11:12", this week "Tue 11:12", earlier "3 Dec". Under a day heading the day is already said. */
function when(ms: number, now: number, underDay = false): string {
	const midnight = new Date(now).setHours(0, 0, 0, 0);
	if (ms >= midnight || (underDay && ms >= midnight - 86_400_000)) {
		return clock(ms);
	}
	const date = new Date(ms);
	return ms >= midnight - 6 * 86_400_000
		? `${date.toLocaleDateString([], { weekday: 'short' })} ${clock(ms)}`
		: date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
}

/** The lists a revision can stand in. One row is open at a time, and the same revision can be in several lists. */
export type ExplorerList = 'current' | 'snapshots' | 'checkpoints' | 'restores' | 'history';
export const EXPLORER_LISTS: readonly ExplorerList[] = ['current', 'snapshots', 'checkpoints', 'restores', 'history'];

/** What an open row shows beyond the summary, read when it is opened. */
export interface RevisionExtras {
	/** What changed on the canvas, or for a kept state how the canvas looked. */
	readonly map?: CanvasMap;
	/** The revision against the design as it is now. */
	readonly sinceThen?: RevisionComparison;
	readonly message?: string;
}

export interface ExplorerPage {
	readonly architectures: readonly { readonly architectureId: string; readonly name: string; readonly open: boolean }[];
	readonly architectureId?: string;
	readonly history?: ArchitectureHistory;
	readonly working?: WorkingSummary;
	readonly selectedRevisionId?: string;
	readonly opened?: { readonly list: ExplorerList; readonly revisionId: string; readonly extras?: RevisionExtras };
	readonly revisionRetentionLimit?: number;
	readonly error?: string;
	readonly now: number;
}

const SCOPE_WORDS = { full: 'Everything', code: 'Code only', files: 'Chosen files', canvas: 'Canvas only' } as const;

/** The second line of a kept state: what it is for, and how much it holds. */
function subtitle(revision: RevisionSummary, list: ExplorerList, history: ArchitectureHistory): string | undefined {
	const head = history.revisions.find(item => item.id === history.headRevisionId);
	const since = head && head.sequence > revision.sequence ? `${plural(head.sequence - revision.sequence, 'revision')} since` : head?.id === revision.id ? 'Your design now' : '';
	const size = `${plural(revision.resourceCount, 'resource')} in ${plural(revision.fileCount, 'file')}`;
	switch (list) {
		case 'current': return `${describeOrigin(revision)} · ${size}`;
		case 'snapshots': return [size, since].filter(Boolean).join(' · ');
		case 'checkpoints': {
			const restore = history.revisions.find(item => item.kind === 'restore' && item.parentId === revision.id);
			const target = restore && history.revisions.find(item => item.id === restore.restoredFrom);
			return [target ? `Before going back to #${target.sequence}` : undefined, size].filter(Boolean).join(' · ');
		}
		case 'restores': return `${SCOPE_WORDS[revision.restoreScope ?? 'full']} · ${size}`;
		default: return undefined;
	}
}

/** Which filter buttons show a revision. */
function kindsOf(revision: RevisionSummary): string {
	return [
		revision.name || revision.kind === 'snapshot' ? 'snapshot' : '',
		revision.kind === 'restore' || revision.kind === 'checkpoint' ? 'restore' : '',
		revision.origin === 'ai' ? 'ai' : '',
		revision.layoutOnly ? 'layout' : revision.kind === 'revision' ? 'code' : '',
	].filter(Boolean).join(' ');
}

function revisionItem(revision: RevisionSummary, page: ExplorerPage, list: ExplorerList): string {
	const history = page.history!;
	const head = history.headRevisionId === revision.id;
	const open = page.opened?.list === list && page.opened.revisionId === revision.id;
	const title = revision.name || revisionTitle(revision, history.revisions);
	const tags = [
		head && list !== 'current' ? '<span class="tag current">Now</span>' : '',
		revision.name && list === 'history' ? '<span class="tag snapshot">Snapshot</span>' : '',
		revision.origin === 'ai' ? '<span class="tag ai">AI</span>' : '',
	].join('');
	const second = subtitle(revision, list, history);
	const search = list === 'history' ? ` data-kinds="${kindsOf(revision)}" data-search="${escapeHtml([title, `#${revision.sequence}`, revision.label, revision.description, revision.operation, describeOrigin(revision), revision.agent?.task, ...revision.changes.map(change => change.path), ...revision.resources.map(change => change.address)].join(' ').toLowerCase())}"` : '';
	const kind = revision.layoutOnly ? 'layout' : revision.name ? 'snapshot' : revision.kind;
	return `<li class="item"${search}><button type="button" class="rev${page.selectedRevisionId === revision.id ? ' selected' : ''}" aria-expanded="${open}" data-action="toggle" data-list="${list}" data-revision="${escapeHtml(revision.id)}" title="${escapeHtml(`${title}\n${describeOrigin(revision)} · ${new Date(revision.createdMs).toLocaleString()}`)}">
<span class="dot ${kind}${revision.origin === 'ai' ? ' ai' : ''}"></span><span class="lines"><span class="text">${escapeHtml(title)}</span>${second ? `<span class="second">${escapeHtml(second)}</span>` : ''}</span>${tags}<span class="when">${escapeHtml(when(revision.createdMs, page.now, list === 'history'))}</span></button><div class="slot">${open ? revisionCard(revision, page, page.opened?.extras) : ''}</div></li>`;
}

const MAP_WORDS: Record<CanvasMap['boxes'][number]['state'], string> = { added: 'new', removed: 'gone', moved: 'moved', resized: 'resized', restyled: 'new look', same: 'as it was' };

/** The canvas as a small drawing. Colours come from classes, because the page allows no inline style. */
export function canvasPicture(map: CanvasMap, changes: boolean): string {
	const all: { x: number; y: number; width: number; height: number }[] = [...map.boxes, ...map.frames, ...map.boxes.filter(box => box.fromX !== undefined).map(box => ({ ...box, x: box.fromX!, y: box.fromY! }))];
	if (!all.length) {
		return '<p class="note">Nothing is placed on this canvas.</p>';
	}
	const edge = (values: number[], pick: (a: number, b: number) => number) => values.reduce((a, b) => pick(a, b));
	const left = edge(all.map(box => box.x), Math.min) - 30, top = edge(all.map(box => box.y), Math.min) - 30;
	const right = edge(all.map(box => box.x + box.width), Math.max) + 30, bottom = edge(all.map(box => box.y + box.height), Math.max) + 30;
	const rect = (box: { x: number; y: number; width: number; height: number }, className: string, title = '') => `<rect class="${className}" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8">${title ? `<title>${escapeHtml(title)}</title>` : ''}</rect>`;
	const shapes = map.boxes.map(box => {
		const state = changes ? box.state : 'same';
		const from = state === 'moved' ? rect({ ...box, x: box.fromX!, y: box.fromY! }, 'from') + `<line class="from" x1="${box.fromX! + box.width / 2}" y1="${box.fromY! + box.height / 2}" x2="${box.x + box.width / 2}" y2="${box.y + box.height / 2}"/>` : '';
		return from + rect(box, `box ${state}${box.container ? ' container' : ''}`, changes ? `${box.name}: ${MAP_WORDS[state]}` : box.name);
	}).join('');
	const legend = changes ? (Object.keys(MAP_WORDS) as (keyof typeof MAP_WORDS)[]).flatMap(state => {
		const count = map.boxes.filter(box => box.state === state).length;
		return count ? [`<span class="key ${state}">${count} ${MAP_WORDS[state]}</span>`] : [];
	}).join('') + (map.drawingsChanged ? '<span class="key">Drawings or notes changed</span>' : '') : '';
	return `<svg class="map" viewBox="${left} ${top} ${right - left} ${bottom - top}" role="img" aria-label="${changes ? 'The canvas with what changed' : 'The canvas in this revision'}">${map.frames.map(frame => rect(frame, 'frame', frame.title)).join('')}${shapes}</svg>${legend ? `<p class="legend">${legend}</p>` : ''}`;
}

const change = (kind: string, name: string, detail = '', button = ''): string => `<li class="change"><span class="mark ${escapeHtml(kind)}" title="${escapeHtml(kind)}">${escapeHtml(kind[0].toUpperCase())}</span>${button || `<span class="name">${escapeHtml(name)}</span>`}${detail}</li>`;
const lineCounts = (added: number, removed: number): string => `<span class="counts">${added ? `<span class="plus">+${added}</span>` : ''}${removed ? `<span class="minus">−${removed}</span>` : ''}</span>`;

/** How the design differs now from a kept state. */
function sinceThen(comparison: RevisionComparison): string {
	const { fileChanges, resourceChanges } = comparison;
	if (!fileChanges.length) {
		return `<p class="note">${comparison.canvas.changed ? 'The Terraform is the same as now. Only the canvas differs.' : 'The Terraform is the same as now.'}</p>`;
	}
	const count = (kinds: readonly string[], word: string) => {
		const amount = resourceChanges.filter(item => kinds.includes(item.change)).length;
		return amount ? [`${amount} ${word}`] : [];
	};
	const words = [...count(['added'], 'added'), ...count(['removed'], 'deleted'), ...count(['modified', 'renamed', 'moved'], 'edited')];
	const names = resourceChanges.slice(0, 5).map(item => change(item.change, item.address)).join('');
	return `<p class="note">${words.length ? `Resources since then: ${words.join(', ')}` : 'No resource changed since then'}, in ${plural(fileChanges.length, 'file')}.</p>${names ? `<ul>${names}</ul>` : ''}${resourceChanges.length > 5 ? `<p class="note">and ${resourceChanges.length - 5} more</p>` : ''}`;
}

/** Everything about one revision, under its row. `extras` is missing while it is being read. */
export function revisionCard(revision: RevisionSummary, page: ExplorerPage, extras?: RevisionExtras): string {
	const history = page.history!;
	const head = history.headRevisionId === revision.id;
	const id = escapeHtml(revision.id);
	const kept = revision.kind !== 'revision' || (!revision.changes.length && !revision.layoutOnly);
	const title = revisionTitle(revision, history.revisions);
	const button = (action: string, text: string, hint: string, className = 'small') => `<button type="button" class="${className}" data-action="${action}" data-revision="${id}" title="${escapeHtml(hint)}">${escapeHtml(text)}</button>`;
	const facts = [`#${revision.sequence}`, describeOrigin(revision), new Date(revision.createdMs).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })];
	const files = revision.changes.slice(0, 6).map(item => change(item.change, item.path, lineCounts(item.addedLines, item.removedLines),
		`<button type="button" class="name link-name" data-action="diff" data-revision="${id}" data-file="${escapeHtml(item.path)}" title="Show what changed in this file">${escapeHtml(item.from ? `${item.from} → ${item.path}` : item.path)}</button>`)).join('');
	const resources = revision.resources.slice(0, 6).map(item => change(item.change, item.from ? `${item.from} → ${item.address}` : item.address)
		+ item.attributes.slice(0, 3).map(attribute => `<li class="attribute"><span>${escapeHtml(attribute.path)}</span> <del>${escapeHtml(attribute.before ?? 'not set')}</del> → <ins>${escapeHtml(attribute.after ?? 'not set')}</ins></li>`).join('')
		+ (item.attributes.length > 3 ? `<li class="attribute">and ${plural(item.attributes.length - 3, 'more setting')}</li>` : '')).join('');
	const more = (total: number, what: string) => total > 6 ? `<p class="note">and ${plural(total - 6, `more ${what}`)}, in the graph</p>` : '';
	const showsChanges = !kept && !!revision.parentId;
	const wantsMap = revision.hasCanvas && (kept || revision.subsystems.includes('canvas') || revision.layoutOnly);
	const body = [
		title !== revision.name ? `<p class="card-title">${escapeHtml(title)}</p>` : '',
		`<p class="facts">${escapeHtml(facts.join(' · '))}</p>`,
		revision.description ? `<p class="description">${escapeHtml(revision.description)}</p>` : '',
		revision.agent?.task ? `<p class="description">Asked for: ${escapeHtml(revision.agent.task)}</p>` : '',
		`<p class="note">Holds ${plural(revision.resourceCount, 'resource')} in ${plural(revision.fileCount, 'file')}${revision.hasCanvas ? ' and the canvas layout' : ', without a canvas layout'}.</p>`,
		extras?.message ? `<p class="note">${escapeHtml(extras.message)}</p>` : '',
		wantsMap ? extras ? extras.map ? canvasPicture(extras.map, showsChanges) : '' : '<p class="note" role="status">Drawing the canvas…</p>' : '',
		files ? `<h4>Files</h4><ul>${files}</ul>${more(revision.changes.length, 'file')}` : '',
		resources ? `<h4>Resources</h4><ul>${resources}</ul>${more(revision.resources.length, 'resource')}` : '',
		!head && extras?.sinceThen ? `<h4>Compared with now</h4>${sinceThen(extras.sinceThen)}` : '',
	].join('');
	return `<div class="card">${body}<div class="actions">${[
		head ? '' : button('restore', 'Go back to this…', 'Shows what will change first. Your design as it is now is kept as a checkpoint, and nothing is deployed', 'small main'),
		button('graph', 'Open in graph', 'Every detail, single resources and comparisons in the Restore Center'),
		head ? '' : button('compareNow', 'Compare with now', 'See every file next to the file as it is now'),
		revision.changes.length ? button('changes', 'See changes', 'See what this revision changed in every file') : '',
		deletedBlocks(revision.resources).length ? button('bringBack', 'Bring back what it deleted', 'Puts back only what this deleted and keeps everything since') : '',
		button('newArchitecture', 'New architecture from this…', 'Makes a separate architecture in this project from these files and this canvas. The original stays as it is'),
		button('name', revision.name ? 'Rename…' : 'Keep as a snapshot…', 'A named snapshot stays when old history is cleaned up'),
		button('export', 'Save a copy…', 'Writes the Terraform files of this revision into a folder you choose'),
		head || revision.name ? '' : button('remove', 'Remove…', 'Takes this revision out of history. Your design stays as it is'),
	].join('')}</div></div>`;
}

function group(id: string, title: string, body: string, open = true, count?: number, className?: string): string {
	return `<details class="group${className ? ` ${className}` : ''}" data-group="${id}"${open ? ' open' : ''}><summary>${escapeHtml(title)}${count !== undefined ? `<span class="count">${count}</span>` : ''}</summary>${body}</details>`;
}

const RESTORE_GUIDE = `<ol class="guide">
<li><strong>Pick a revision</strong> in the history below, or open the revision graph for the whole picture. Every canvas save, code save, layout change, AI change and template import is one revision.</li>
<li><strong>Look before you restore.</strong> Click a revision to see its canvas, files and resources, and how it differs from now. Click a file to see its lines. Comparing never changes anything.</li>
<li><strong>Choose Go back to this…</strong> and pick what comes back: everything, code only, chosen files or the canvas only. The plan lists every file that will change. Nothing is written yet.</li>
<li><strong>Confirm.</strong> CloudForge first saves your current state as an automatic checkpoint, then restores. The restore is a new revision; nothing is deleted.</li>
<li><strong>Changed your mind?</strong> Choose Undo restore in the revision graph, or restore the checkpoint.</li>
</ol>
<p class="note">Restore only changes files in this project. It never runs Terraform and does not change what is deployed. Name a snapshot before a big change so it is easy to find. To try an idea without touching this design, choose New architecture from this.</p>`;

/** Three or more layout changes in a row take one line, unless one of them is open, named, the current one or was gone back to. */
function historyRows(revisions: readonly RevisionSummary[], page: ExplorerPage): string {
	const restored = new Set(page.history!.revisions.map(item => item.restoredFrom));
	const folds = (item: RevisionSummary) => item.layoutOnly && !item.name && item.kind === 'revision' && item.id !== page.history!.headRevisionId && !restored.has(item.id);
	const rows: string[] = [];
	for (let start = 0; start < revisions.length;) {
		let end = start;
		while (end < revisions.length && folds(revisions[end])) {
			end++;
		}
		const run = revisions.slice(start, end);
		if (run.length >= 3) {
			const open = page.opened?.list === 'history' && run.some(item => item.id === page.opened!.revisionId);
			rows.push(`<li class="fold"><details data-fold="${escapeHtml(run[run.length - 1].id)}"${open ? ' open' : ''}><summary><span class="dot layout"></span><span class="text">${run.length} layout changes</span><span class="when">${escapeHtml(`${when(run[run.length - 1].createdMs, page.now, true)} – ${when(run[0].createdMs, page.now, true)}`)}</span></summary><ul>${run.map(item => revisionItem(item, page, 'history')).join('')}</ul></details></li>`);
		} else {
			rows.push(...run.map(item => revisionItem(item, page, 'history')));
		}
		if (end < revisions.length) {
			rows.push(revisionItem(revisions[end], page, 'history'));
		}
		start = end + 1;
	}
	return rows.join('');
}

const FILTERS = [['', 'All'], ['code', 'Edits'], ['ai', 'AI'], ['snapshot', 'Snapshots'], ['restore', 'Restores'], ['layout', 'Layout']] as const;

export function buildExplorerHtml(page: ExplorerPage, nonce: string, cspSource: string): string {
	const options = page.architectures.map(item => `<option value="${escapeHtml(item.architectureId)}"${item.architectureId === page.architectureId ? ' selected' : ''}>${escapeHtml(item.name)}${item.open ? ' (open)' : ''}</option>`).join('');
	const history = page.history;
	let body = '';
	if (page.error) {
		body = `<p class="note">${escapeHtml(page.error)}</p>`;
	} else if (!history) {
		body = '<p class="note">Loading history…</p>';
	} else {
		const revisions = history.revisions;
		const head = revisions.find(item => item.id === history.headRevisionId);
		if (history.recovery) {
			body += `<div class="warn" role="alert"><strong>A restore was interrupted.</strong> Open the revision graph to roll it back or finish it.<button type="button" class="link" data-action="graph">Open revision graph</button></div>`;
		}
		body += group('guide', 'How Restore works', RESTORE_GUIDE, revisions.length < 2);
		body += group('current', 'Your design now', head
			? `<ul>${revisionItem(head, page, 'current')}</ul>`
			: '<p class="note">No revision yet. The first save or snapshot starts the history.</p>');
		const working = page.working;
		if (working) {
			const files = working.files.map(file => `<li class="file"><span class="mark ${file.state === 'unsaved' ? 'unsaved' : 'saved'}" title="${file.state === 'unsaved' ? 'Unsaved in the editor' : 'Saved'}">${file.state === 'unsaved' ? '●' : '✓'}</span>${escapeHtml(file.path)}</li>`).join('');
			body += group('working', 'Working changes', `<p class="status ${escapeHtml(working.tone)}" role="status"><strong>${escapeHtml(working.title)}</strong> · ${escapeHtml(working.detail)}</p>${files ? `<ul>${files}</ul>` : ''}${working.tone === 'unsaved' ? '<button type="button" class="link" data-action="saveAll">Save all</button>' : ''}${working.canRecord ? '<button type="button" class="link" data-action="record">Add to history now</button>' : ''}`, working.tone !== 'clean', working.files.length || undefined);
		}
		const listOf = (items: readonly RevisionSummary[], list: ExplorerList) => `<ul>${items.map(item => revisionItem(item, page, list)).join('')}</ul>`;
		const snapshots = revisions.filter(item => item.kind === 'snapshot' || item.name);
		body += group('snapshots', 'Named snapshots', snapshots.length ? listOf(snapshots, 'snapshots') : '<p class="note">None yet. A snapshot keeps your code and canvas as they are now under a name, so you can go back to it or start a new architecture from it.</p><button type="button" class="link" data-action="snapshot">Create the first snapshot…</button>', true, snapshots.length);
		const checkpoints = revisions.filter(item => item.kind === 'checkpoint').slice(0, 20);
		body += group('checkpoints', 'Automatic checkpoints', checkpoints.length ? listOf(checkpoints, 'checkpoints') : '<p class="note">CloudForge takes one before every restore.</p>', false, checkpoints.length);
		const restores = revisions.filter(item => item.kind === 'restore').slice(0, 20);
		body += group('restores', 'Restoration history', restores.length ? listOf(restores, 'restores') : '<p class="note">Nothing restored yet.</p>', false, restores.length);
		const resources = recentlyModifiedResources(revisions);
		body += group('resources', 'Recently modified resources', resources.length
			? `<ul>${resources.map(item => {
				const touched = revisions.filter(revision => revision.resources.some(entry => entry.address === item.address)).length;
				return `<li><button type="button" class="rev" data-action="resource" data-address="${escapeHtml(item.address)}" title="${escapeHtml(`Show every change to ${item.address} in the graph`)}"><span class="mark ${escapeHtml(item.change)}">${escapeHtml(item.change[0].toUpperCase())}</span><span class="lines"><span class="text mono">${escapeHtml(item.address)}</span><span class="second">${plural(touched, 'change')}</span></span><span class="when">${escapeHtml(when(item.at, page.now))}</span></button></li>`;
			}).join('')}</ul>`
			: '<p class="note">No resource changes recorded yet.</p>', false, resources.length);
		body += group('retention', 'History retention', `<p class="note">${history.total} revisions · ${escapeHtml(bytes(history.storageBytes))} stored on this computer.${history.corruptRecords ? ` ${history.corruptRecords} damaged records skipped.` : ''}</p>
${page.revisionRetentionLimit !== undefined ? `<p class="note">Target per architecture: <strong>${page.revisionRetentionLimit} revisions</strong></p>` : ''}
<p class="note">When a new revision is recorded, CloudForge trims the oldest eligible revisions. Named snapshots, the current revision, and recent restores with their undo checkpoints are kept.</p>
<button type="button" class="link" data-action="cleanUp" title="See what a clean-up would remove before anything goes">Clean up history…</button><button type="button" class="link" data-action="retention">Change retention limit</button><button type="button" class="link" data-action="settings">History settings</button><button type="button" class="link" data-action="backups">Older file backups…</button>`, false);
		const present = new Set(revisions.flatMap(item => kindsOf(item).split(' ')));
		const chips = FILTERS.filter(([kind]) => !kind || present.has(kind)).map(([kind, text]) => `<button type="button" class="chip" data-kind="${kind}" aria-pressed="${!kind}">${text}</button>`).join('');
		body += group('history', 'Architecture history', revisions.length
			? `<input type="search" id="filter" placeholder="Filter revisions, files, resources" aria-label="Filter history"><div class="chips" role="group" aria-label="Show">${chips}</div><p class="note" id="no-results" role="status" hidden>No revisions match.</p><ul id="history">${groupRevisionsByDay(revisions, page.now).map(day => `<li class="day" role="presentation">${escapeHtml(day.label)}</li>${historyRows(day.revisions, page)}`).join('')}</ul>${history.truncated ? '<button type="button" class="link" data-action="graph">Older ones are in the revision graph</button>' : ''}`
			: '<p class="note">No revisions yet.</p>', true, history.total, 'grow');
	}
	const headId = page.history?.headRevisionId;
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
html, body { height: 100%; }
/* The view fills the whole side bar: selector on top, history in the middle, buttons at the very bottom. */
body { margin: 0; padding: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--vscode-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
.top { flex: none; padding: 8px 12px; background: var(--vscode-sideBar-background); border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); }
.scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
.bottom { flex: none; display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 12px; background: var(--vscode-sideBar-background); border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-widget-border, transparent)); }
.bottom .secondary { flex: 1 1 auto; }
.bottom .primary { flex: 1 1 100%; }
.day { padding: 6px 12px 2px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.guide { margin: 2px 12px 4px; padding-left: 18px; font-size: 12px; line-height: 1.45; }
.guide li { margin: 3px 0; }
select, input { width: 100%; box-sizing: border-box; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); padding: 3px 6px; font: inherit; }
select:focus, input:focus, button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.primary { flex: 1; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 4px 8px; cursor: pointer; font: inherit; }
.primary:hover { background: var(--vscode-button-hoverBackground); }
.secondary { flex: 1; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 4px 8px; cursor: pointer; font: inherit; }
.group { border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-widget-border, transparent)); }
.group > summary { padding: 5px 12px; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; cursor: pointer; display: flex; }
.group > summary::before { content: ""; width: 5px; height: 5px; margin: 4px 8px 0 1px; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: rotate(-45deg); flex: none; }
.group[open] > summary::before { margin-top: 2px; transform: rotate(45deg); }
summary .count { margin-left: auto; font-weight: 400; color: var(--vscode-descriptionForeground); }
ul { list-style: none; margin: 0; padding: 0 0 4px; }
.group input { margin: 2px 12px 4px; width: calc(100% - 24px); }
.rev { width: 100%; display: flex; align-items: center; gap: 6px; padding: 2px 12px; border: none; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; }
.lines { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.second { color: var(--vscode-descriptionForeground); font-size: 11px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.rev[aria-expanded="true"] { background: var(--vscode-list-inactiveSelectionBackground); }
.rev[aria-expanded="true"] .text, .rev[aria-expanded="true"] .second { white-space: normal; overflow-wrap: anywhere; }
.rev:hover { background: var(--vscode-list-hoverBackground); }
.rev.selected { background: var(--vscode-list-inactiveSelectionBackground); }
.text { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mono { font-family: var(--vscode-editor-font-family); font-size: 11px; }
.when { color: var(--vscode-descriptionForeground); font-size: 11px; white-space: nowrap; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vscode-charts-green); flex: none; }
.dot.snapshot { background: var(--vscode-charts-yellow); transform: rotate(45deg); border-radius: 1px; }
.dot.checkpoint { background: transparent; border: 2px solid var(--vscode-descriptionForeground); border-radius: 1px; width: 6px; height: 6px; }
.dot.restore { background: var(--vscode-charts-orange); }
.dot.layout { background: transparent; border: 1px solid var(--vscode-descriptionForeground); width: 6px; height: 6px; }
.dot.ai { background: var(--vscode-charts-purple); }
.tag { font-size: 10px; border: 1px solid currentColor; border-radius: 3px; padding: 0 4px; white-space: nowrap; color: var(--vscode-descriptionForeground); }
.tag.current { background: var(--vscode-charts-green); color: var(--vscode-editor-background); border-color: transparent; }
.tag.snapshot { color: var(--vscode-charts-yellow); }
.tag.restore { color: var(--vscode-charts-orange); }
.tag.ai { color: var(--vscode-charts-purple); }
.file { padding: 2px 12px; display: flex; gap: 6px; align-items: baseline; }
.mark { font-weight: 700; font-size: 11px; width: 10px; }
.mark.added { color: var(--vscode-gitDecoration-addedResourceForeground); }
.mark.modified, .mark.moved, .mark.unsaved { color: var(--vscode-gitDecoration-modifiedResourceForeground); }
.mark.saved { color: var(--vscode-gitDecoration-addedResourceForeground); }
.status { margin: 2px 12px 4px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.status strong { color: var(--vscode-foreground); font-weight: 600; }
.status.unsaved strong { color: var(--vscode-gitDecoration-modifiedResourceForeground); }
.mark.deleted, .mark.removed { color: var(--vscode-errorForeground); }
.mark.renamed { color: var(--vscode-gitDecoration-renamedResourceForeground); }
.note { color: var(--vscode-descriptionForeground); margin: 4px 12px; font-size: 12px; }
.link { background: none; border: none; color: var(--vscode-textLink-foreground); cursor: pointer; padding: 2px 12px; font: inherit; display: block; }
.warn { margin: 8px 12px; padding: 8px; border-left: 3px solid var(--vscode-inputValidation-warningBorder); background: var(--vscode-inputValidation-warningBackground); }
.fold > details > summary { display: flex; align-items: center; gap: 6px; padding: 2px 12px; cursor: pointer; color: var(--vscode-descriptionForeground); list-style: none; }
.fold > details > summary:hover { background: var(--vscode-list-hoverBackground); }
.fold > details > ul { margin-left: 15px; border-left: 1px solid var(--vscode-tree-indentGuidesStroke, var(--vscode-widget-border)); }
.chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 12px 4px; }
.chip { font: inherit; font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground)); background: transparent; color: var(--vscode-foreground); cursor: pointer; }
.chip[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
.card { margin: 0 12px 8px; padding: 6px 8px 8px; border: 1px solid var(--vscode-widget-border, transparent); border-top: none; background: var(--vscode-editor-background); overflow-wrap: anywhere; }
.card p, .card h4, .card ul { margin: 4px 0; padding: 0; }
.card h4 { font-size: 11px; font-weight: 600; margin-top: 8px; }
.card-title { font-weight: 600; }
.facts, .legend { color: var(--vscode-descriptionForeground); font-size: 11px; }
.description { font-size: 12px; }
.change { display: flex; gap: 6px; align-items: baseline; font-size: 12px; }
.change .name { flex: 1; min-width: 0; text-align: left; font-family: var(--vscode-editor-font-family); font-size: 11px; }
.link-name { background: none; border: none; padding: 0; color: var(--vscode-textLink-foreground); cursor: pointer; }
.link-name:hover { text-decoration: underline; }
.counts { font-size: 11px; white-space: nowrap; display: flex; gap: 4px; }
.plus, .attribute ins { color: var(--vscode-gitDecoration-addedResourceForeground); text-decoration: none; }
.minus, .attribute del { color: var(--vscode-errorForeground); }
.attribute { margin-left: 16px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.small { font: inherit; font-size: 11px; padding: 3px 8px; border: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground)); border-radius: 2px; background: transparent; color: var(--vscode-foreground); cursor: pointer; }
.small:hover { background: var(--vscode-list-hoverBackground); }
.small.main { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-color: transparent; }
.small.main:hover { background: var(--vscode-button-hoverBackground); }
.map { display: block; width: 100%; max-height: 170px; margin: 6px 0 2px; background: var(--vscode-sideBar-background); border: 1px solid var(--vscode-widget-border, transparent); box-sizing: border-box; }
.map rect, .map line { vector-effect: non-scaling-stroke; }
.map { --box: var(--vscode-descriptionForeground); }
.map .added { --box: var(--vscode-charts-green); }
.map .removed { --box: var(--vscode-charts-red); stroke-dasharray: 4 3; }
.map .moved { --box: var(--vscode-charts-yellow); }
.map .resized { --box: var(--vscode-charts-blue); }
.map .restyled { --box: var(--vscode-charts-purple); }
.map .box { fill: var(--box); fill-opacity: .75; stroke: var(--box); }
.map .box.same { fill-opacity: .3; stroke-opacity: .6; }
.map .box.container { fill-opacity: .06; }
.map .from { fill: none; stroke: var(--vscode-charts-yellow); stroke-dasharray: 3 3; stroke-opacity: .7; }
.map .frame { fill: none; stroke: var(--vscode-descriptionForeground); stroke-dasharray: 2 3; stroke-opacity: .6; }
.key { margin-right: 8px; white-space: nowrap; }
.key::before { content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 4px; border-radius: 1px; background: var(--vscode-descriptionForeground); }
.key.added::before { background: var(--vscode-charts-green); }
.key.removed::before { background: var(--vscode-charts-red); }
.key.moved::before { background: var(--vscode-charts-yellow); }
.key.resized::before { background: var(--vscode-charts-blue); }
.key.restyled::before { background: var(--vscode-charts-purple); }
</style></head><body>
<div class="top">
<select id="architecture" aria-label="Architecture to inspect">${options}</select>
</div>
<main class="scroll">${body}</main>
<footer class="bottom"><button type="button" class="primary" data-action="graph" title="Open the revision graph: compare revisions and restore">Open revision graph</button><button type="button" class="secondary" data-action="snapshot" title="Name the current state so it is easy to find and restore">Snapshot</button>${headId ? `<button type="button" class="secondary" data-action="graph" data-revision="${escapeHtml(headId)}" title="Show your design now in the revision graph">Go to current</button>` : ''}</footer>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const architecture = document.getElementById('architecture').value;
// The page is drawn again after every save: keep what was open, filtered and scrolled to.
const before = vscode.getState();
const kept = before && before.architecture === architecture ? before : { architecture, query: '', kind: '', groups: {}, folds: {}, scroll: 0 };
const save = () => vscode.setState(kept);
const scroll = document.querySelector('.scroll');
for (const item of document.querySelectorAll('details')) {
	const [store, id] = item.dataset.group ? ['groups', item.dataset.group] : ['folds', item.dataset.fold];
	if (id in kept[store] && !(item.dataset.fold && item.open)) item.open = kept[store][id];
	item.addEventListener('toggle', () => { if (!filtering()) { kept[store][id] = item.open; save(); } });
}
scroll.addEventListener('scroll', () => { kept.scroll = scroll.scrollTop; save(); });

document.getElementById('architecture').addEventListener('change', event => vscode.postMessage({ type: 'architecture', architectureId: event.target.value }));
document.addEventListener('click', event => {
	const target = event.target.closest('[data-action]');
	if (!target) return;
	const { action, revision, list, file, address } = target.dataset;
	if (action === 'toggle') {
		const open = target.getAttribute('aria-expanded') !== 'true';
		for (const row of document.querySelectorAll('.rev[aria-expanded="true"]')) close(row);
		target.setAttribute('aria-expanded', String(open));
		vscode.postMessage({ type: 'toggle', revisionId: revision, list, open });
		return;
	}
	vscode.postMessage({ type: action, revisionId: revision, fileName: file, address });
});
document.addEventListener('dblclick', event => {
	const row = event.target.closest('.rev[data-revision]');
	if (row) vscode.postMessage({ type: 'graph', revisionId: row.dataset.revision });
});
function close(row) {
	row.setAttribute('aria-expanded', 'false');
	row.nextElementSibling.replaceChildren();
}
window.addEventListener('message', ({ data }) => {
	if (data.type !== 'card') return;
	const row = [...document.querySelectorAll('.rev[aria-expanded="true"]')].find(item => item.dataset.revision === data.revisionId && item.dataset.list === data.list);
	if (!row) return;
	// Written by revisionCard, which escapes every text; the page policy allows no script or style in it.
	row.nextElementSibling.innerHTML = data.html;
	row.scrollIntoView({ block: 'nearest' });
});

const filter = document.getElementById('filter');
const filtering = () => !!filter && (!!filter.value.trim() || !!kept.kind);
function applyFilter() {
	const query = filter.value.trim().toLowerCase();
	let found = 0;
	for (const chip of document.querySelectorAll('.chip')) chip.setAttribute('aria-pressed', String(chip.dataset.kind === kept.kind));
	for (const item of document.querySelectorAll('#history .item')) {
		item.hidden = (!!query && !item.dataset.search.includes(query)) || (!!kept.kind && !item.dataset.kinds.split(' ').includes(kept.kind));
		if (!item.hidden) found++;
	}
	for (const fold of document.querySelectorAll('#history .fold')) {
		fold.hidden = !fold.querySelector('.item:not([hidden])');
		const details = fold.firstElementChild;
		details.open = filtering() ? true : kept.folds[details.dataset.fold] ?? !!fold.querySelector('.rev[aria-expanded="true"]');
	}
	let day, any = false;
	for (const item of document.querySelectorAll('#history > li')) {
		if (item.classList.contains('day')) { if (day) day.hidden = !any; day = item; any = false; }
		else any = any || !item.hidden;
	}
	if (day) day.hidden = !any;
	document.getElementById('no-results').hidden = found > 0;
	kept.query = filter.value;
	save();
}
if (filter) {
	filter.value = kept.query;
	filter.addEventListener('input', applyFilter);
	for (const chip of document.querySelectorAll('.chip')) chip.addEventListener('click', () => { kept.kind = chip.dataset.kind; applyFilter(); });
	if (kept.kind && !document.querySelector('.chip[data-kind="' + kept.kind + '"]')) kept.kind = '';
	applyFilter();
}
scroll.scrollTop = kept.scroll;
// GitLens-style keys: / filters, arrows move between revisions, Enter opens or closes the one with the focus.
document.addEventListener('keydown', event => {
	if (event.target.matches('input, select, textarea')) return;
	if (event.key === '/' && filter && document.activeElement !== filter) { filter.focus(); event.preventDefault(); return; }
	if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
	const rows = [...document.querySelectorAll('.rev, .fold summary')].filter(row => row.offsetParent);
	const index = rows.indexOf(document.activeElement);
	const next = rows[index < 0 ? 0 : index + (event.key === 'ArrowDown' ? 1 : -1)];
	if (next) { next.focus(); event.preventDefault(); }
});
</script></body></html>`;
}
