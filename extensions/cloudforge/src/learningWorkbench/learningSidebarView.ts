/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Compact Learning Studio Activity Bar sidebar view. Gives 1-click access to the full-screen
// Learning Dashboard, PDF/Notes import, Pasting questions, your Question Banks, and Saved Scenarios.

import { escapeHtml } from '../agent/agentModel.ts';
import type { SessionSummary, StudyBank } from '../learning/study.ts';

export interface SavedScenarioSummary {
	readonly id: string;
	readonly bankId: string;
	readonly questionId: string;
	readonly title: string;
	readonly provider: string;
	readonly updatedAt: string;
}

export interface LearningSidebarState {
	readonly banks: readonly StudyBank[];
	readonly sessions: readonly SessionSummary[];
	readonly scenarios: readonly SavedScenarioSummary[];
	readonly model?: string;
}

export function renderLearningSidebarHtml(state: LearningSidebarState, nonce: string, cspSource: string): string {
	const openSessions = state.sessions.filter(s => !s.finishedAt).slice(0, 4);
	const banksHtml = state.banks.length
		? state.banks.slice(0, 12).map(bank => `<button type="button" class="row" data-action="openBank" data-id="${escapeHtml(bank.id)}">
			<span class="name">${escapeHtml(bank.name)}</span>
			<span class="meta">${bank.questions}</span>
		</button>`).join('')
		: '<p class="muted">No question banks yet. Import a PDF or paste questions to begin.</p>';

	const scenariosHtml = state.scenarios.length
		? state.scenarios.slice(0, 10).map(s => `<button type="button" class="row" data-action="openScenario" data-id="${escapeHtml(s.id)}">
			<span class="name">${escapeHtml(s.title)}</span>
			<span class="pill">${escapeHtml(s.provider)}</span>
		</button>`).join('')
		: '<p class="muted">Open any question and click Build Clue Map on Canvas to create an interactive lab.</p>';

	const sessionsHtml = openSessions.length
		? `<section><h3>In Progress</h3>${openSessions.map(s => `<button type="button" class="row" data-action="resumeSession" data-id="${escapeHtml(s.id)}">
			<span class="name">${escapeHtml(s.title)}</span>
			<span class="meta">${s.answered}/${s.questions}</span>
		</button>`).join('')}</section>`
		: '';

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
:root { --violet: #8B5CF6; }
body { margin: 0; padding: 10px 12px 24px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); line-height: 1.45; }
.actions { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
button { font: inherit; cursor: pointer; border-radius: 5px; border: 1px solid var(--vscode-panel-border, transparent); }
button.primary { background: var(--violet); color: #fff; padding: 6px 10px; font-weight: 600; text-align: center; }
button.primary:hover { filter: brightness(1.08); }
button.plain { background: transparent; color: var(--vscode-foreground); border-color: var(--vscode-widget-border, var(--vscode-panel-border)); padding: 5px 10px; text-align: left; }
button.plain:hover { background: var(--vscode-list-hoverBackground); }
section { margin-top: 14px; }
h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); margin: 0 0 6px; }
.row { width: 100%; display: flex; align-items: center; gap: 8px; padding: 5px 6px; background: transparent; border: 0; color: var(--vscode-foreground); text-align: left; border-radius: 4px; }
.row:hover { background: var(--vscode-list-hoverBackground); }
.row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row .meta { font-size: 11px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; }
.pill { font-size: 10px; padding: 1px 6px; border-radius: 99px; border: 1px solid var(--violet); color: var(--violet); }
.muted { font-size: 12px; color: var(--vscode-descriptionForeground); margin: 4px 0; }
.model-btn { margin-top: 16px; width: 100%; display: flex; align-items: center; gap: 7px; padding: 6px 8px; border-radius: 6px; font-size: 11px; color: var(--vscode-foreground); background: color-mix(in srgb, var(--vscode-foreground) 4%, transparent); border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); text-align: left; }
.model-btn:hover { border-color: var(--violet); }
.model-btn span:last-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--vscode-editorWarning-foreground); }
.dot.on { background: #22C55E; }
</style>
</head>
<body>
<div class="actions">
	<button type="button" class="primary" data-action="openDashboard">Open Learning Dashboard</button>
	<button type="button" class="plain" data-action="openTutor">Open Study Tutor</button>
	<button type="button" class="plain" data-action="importPdf">Import PDF or Notes…</button>
	<button type="button" class="plain" data-action="pasteQuestion">Paste Question(s)…</button>
</div>
${sessionsHtml}
<section><h3>Your Question Banks (${state.banks.length})</h3>${banksHtml}</section>
<section><h3>Saved Canvas Scenarios (${state.scenarios.length})</h3>${scenariosHtml}</section>
<button type="button" class="model-btn" data-action="configureModels" title="Manage AI models in Agent settings">
	<span class="dot${state.model ? ' on' : ''}" aria-hidden="true"></span>
	<span>${state.model ? escapeHtml(state.model) : 'Connect AI model in Agent settings'}</span>
</button>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.body.addEventListener('click', event => {
	const btn = event.target.closest('button[data-action]');
	if (!btn) return;
	vscode.postMessage({ type: 'sidebarAction', action: btn.dataset.action, id: btn.dataset.id });
});
</script>
</body>
</html>`;
}
