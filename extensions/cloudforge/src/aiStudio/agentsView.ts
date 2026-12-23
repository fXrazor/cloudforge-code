/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// AI Studio, Agents tab: the bar above Agent Studio, and the page before it runs. Pure, tested with `node --test`.

import { escapeHtml } from '../agent/agentModel.ts';
import type { AgentsView, LiveEvent } from './agentsModel.ts';

const button = (action: string, label: string, kind = '', title = '') => `<button${kind ? ` class="${kind}"` : ''} data-action="${action}"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(label)}</button>`;

function time(at: string): string {
	const date = new Date(at);
	return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function eventLine(event: LiveEvent): string {
	return `<li class="${event.kind}"><time>${escapeHtml(time(event.at))}</time> <strong>${escapeHtml(event.agent)}</strong> ${escapeHtml(event.text)}</li>`;
}

/** Who edits what, newest first. The canvas marks the same blocks. */
function renderRoom(view: AgentsView): string {
	if (!view.live) { return ''; }
	const { agents, events } = view.room;
	const summary = agents.length
		? agents.map(a => `<span class="agent" title="${escapeHtml(a.claims.join(', '))}"><strong>${escapeHtml(a.name)}</strong>${a.doing ? ` ${escapeHtml(a.doing)}` : a.claims.length ? ` holds ${a.claims.length} block${a.claims.length === 1 ? '' : 's'}` : ' is here'}</span>`).join('')
		: '<span class="muted">No agent edits yet. Ask one to change the architecture.</span>';
	const log = events.length
		? `<details class="room-log"><summary>Changes (${events.filter(e => e.kind === 'edited').length})</summary><ul>${events.slice(-20).reverse().map(eventLine).join('')}</ul>${button('restoreCenter', 'Undo in Restore Center', 'small-btn')}</details>`
		: '';
	return `<div class="room" role="status">${summary}</div>${log}`;
}

function renderBar(view: AgentsView): string {
	const name = view.elsewhere ?? view.architecture;
	const go = view.architecture && view.elsewhere ? button('agentsShow', `Go to ${view.architecture}`, 'small-btn') : '';
	const live = name
		? `<button role="switch" aria-checked="${view.live}" class="switch" data-action="agentsLive" title="On: agents change the Terraform files directly, one block at a time, and every change can be undone in Restore Center. Off: they send proposals.">Live editing ${view.live ? 'on' : 'off'}</button>`
		: '';
	return `<div class="agents-bar"><span class="agents-name">${name ? escapeHtml(name) : 'No architecture open'}</span>${go}<span class="grow"></span>${live}${button('agentsStop', view.shared ? 'Leave' : 'Stop', 'small-btn', view.shared ? 'Another CloudForge window started these agents. They keep working there.' : 'Ends every agent. Their conversations are kept.')}</div>`;
}

const problem = (message: string) => message ? `<p class="notice warning" role="alert">${escapeHtml(message)}</p>` : '';

/** Everything around the frame. The frame itself stays in the page, so a redraw never reloads it. */
export function renderAgents(view: AgentsView): string {
	switch (view.state) {
		case 'ready':
			return renderBar(view) + problem(view.message) + renderRoom(view);
		case 'starting':
			return '<div class="empty"><span class="spin"></span> Starting Agent Studio…</div>';
		case 'missing':
			return `<div class="empty"><h2>Agent Studio is not installed</h2><p>It ships with the CloudForge installer. For a development build, set <code>cloudforge.aiStudio.agentsPath</code> to a folder with <code>orcad</code>, <code>runtimes</code> and <code>web</code>.</p><p class="muted">Looked in: ${view.searched.map(s => `<code>${escapeHtml(s)}</code>`).join(', ')}</p></div>`;
		default:
			return `<div class="empty">${view.state === 'failed' ? `<h2>Agent Studio stopped</h2>${problem(view.message)}` : '<h2>Agents</h2>'}
<p>Run several agents side by side on the architecture you have open: CloudForge Agent with your connected models, and Claude Code, Codex or another agent installed on this computer.</p>
<ul class="plain"><li>They work in the architecture's folder and ask before they run a command or change a file.</li><li>They read the architecture through CloudForge. Changes come as proposals, until you turn on live editing.</li><li>With live editing on, two agents never change the same block at once, and each live change can be undone in Restore Center.</li><li>Agents end when you stop them or close CloudForge.</li></ul>
<div class="chips">${view.architecture ? button('agentsStart', view.state === 'failed' ? 'Start again' : `Start agents on ${view.architecture}`, 'primary') : '<p class="muted">Open an architecture first, so the agents have something to work on.</p>'}</div></div>`;
	}
}

export const AGENTS_CSS = `
.tabs { display: flex; gap: 2px; padding: 0 8px; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border, transparent)); flex: none; }
.tabs [role=tab] { background: none; color: var(--vscode-descriptionForeground); border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 7px 10px 5px; }
.tabs [role=tab]:hover:not(:disabled):not(.chip):not([aria-pressed]) { background: none; color: var(--vscode-foreground); }
.tabs [role=tab][aria-selected=true] { color: var(--vscode-foreground); border-bottom-color: var(--violet); }
#agents { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#agents > div { flex: none; }
#agents .empty, #agentsWide { padding: 16px 14px; overflow-y: auto; }
#agents .plain { margin: 0 0 14px; padding-left: 18px; color: var(--vscode-descriptionForeground); line-height: 1.5; }
#agents iframe { flex: 1; min-height: 0; width: 100%; border: 0; }
.agents-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 10px; }
.agents-bar .grow { flex: 1; }
.agents-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.switch { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border, var(--violet)); border-radius: 10px; padding: 1px 10px; font-size: 11px; }
.switch::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; background: var(--vscode-descriptionForeground); }
.switch[aria-checked=true] { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 18%, transparent); }
.switch[aria-checked=true]::before { background: var(--violet); }
#agents button.switch:hover { background: color-mix(in srgb, var(--violet) 26%, transparent); }
.room { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 0 10px 6px; font-size: 11px; }
.room .agent::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 5px; background: var(--violet); }
.room-log { padding: 0 10px 6px; font-size: 11px; }
.room-log ul { list-style: none; margin: 4px 0; padding: 0; max-height: 140px; overflow-y: auto; }
.room-log .refused { color: var(--vscode-editorWarning-foreground); }
.room-log time { color: var(--vscode-descriptionForeground); }
#agents .notice { margin: 0 10px 6px; }
`;
