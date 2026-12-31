/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Standalone full-screen Learning Dashboard webview HTML shell (dedicated editor tab,
// decoupled completely from AI Studio Chat). Uses strict nonce CSP and reuses STUDY_CSS/STUDY_SCRIPT.

import { STUDY_CSS, STUDY_HTML, STUDY_SCRIPT } from '../aiStudio/studyPage.ts';

const DASHBOARD_EXTRA_CSS = `
:root { --violet: #8B5CF6; }
html, body { height: 100%; margin: 0; padding: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-editor-background); display: flex; flex-direction: column; overflow: hidden; }
#study { flex: 1; min-height: 0; display: flex !important; flex-direction: column; }
.search-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0 12px; }
.search-bar input { flex: 1; min-width: 220px; padding: 6px 10px; border-radius: 6px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); }
.chip { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 99px; padding: 3px 10px; font-size: 11px; cursor: pointer; }
.chip[aria-pressed=true], .chip.on { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 18%, transparent); }
.addr-pill { font-family: var(--vscode-editor-font-family); font-size: 11px; }
.scenario-walkthrough { border: 1px solid color-mix(in srgb, var(--violet) 45%, var(--vscode-panel-border)); border-radius: 8px; padding: 14px 16px; margin-top: 14px; background: color-mix(in srgb, var(--violet) 5%, var(--vscode-editor-background)); }
.scenario-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.scenario-switcher { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.scenario-section { margin-top: 12px; }
.clue-cards, .option-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
.clue-card, .opt-card { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 8px 10px; background: var(--vscode-editor-background); }
.clue-card.tone-clue { border-left: 3px solid var(--violet); }
.clue-card.tone-fixed, .opt-card.ok { border-left: 3px solid #22C55E; }
.clue-card.tone-broken, .opt-card.no { border-left: 3px solid #EF4444; }
.clue-card.tone-warning { border-left: 3px solid #F59E0B; }
.clue-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.mech-steps { padding-left: 18px; margin: 6px 0; }
.mech-steps li { margin-bottom: 8px; }
.cli-cmd { margin: 4px 0; padding: 6px 8px; border-radius: 4px; background: var(--vscode-textCodeBlock-background); overflow-x: auto; font-family: var(--vscode-editor-font-family); font-size: 12px; }
.notice { padding: 8px 12px; border-radius: 6px; border: 1px solid var(--vscode-panel-border); margin-bottom: 10px; }
.notice.warning { border-color: var(--vscode-editorWarning-foreground); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.muted { color: var(--vscode-descriptionForeground); }
.small { font-size: 11px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
button { font: inherit; cursor: pointer; padding: 5px 11px; border-radius: 5px; border: 1px solid transparent; }
button:disabled { opacity: 0.55; cursor: not-allowed; }
.search-hit { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 6px; }
.search-hit-body { flex: 1; min-width: 0; }
.search-hit-body strong { display: block; margin-bottom: 2px; }
`;

export function buildLearningDashboardHtml(nonce: string, cspSource: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
${STUDY_CSS}
${DASHBOARD_EXTRA_CSS}
</style>
</head>
<body class="wide">
${STUDY_HTML.replace(' hidden', '')}
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const host = { postMessage: message => vscode.postMessage(message) };
function act(action, id, value, fields) {
	vscode.postMessage({ type: 'action', action, id, value, fields });
}
function fieldsOf(container) {
	const out = {};
	if (!container) return out;
	for (const el of container.querySelectorAll('[data-field]')) {
		const key = el.dataset.field;
		if (!key) continue;
		out[key] = el.type === 'checkbox' ? el.checked : el.value;
	}
	return out;
}
${STUDY_SCRIPT}
document.body.addEventListener('click', event => {
	const btn = event.target.closest('button[data-action]');
	if (!btn || btn.disabled) return;
	const action = btn.dataset.action;
	if (action === 'studySubmit') { act(action, undefined, typeof picked === 'function' ? picked() : undefined); return; }
	const form = btn.closest('[data-form]') || document.getElementById('studyMain');
	act(action, btn.dataset.id, btn.dataset.value, fieldsOf(form));
});
document.body.addEventListener('keydown', event => {
	if (event.key === 'Enter' && event.target && event.target.id === 'learning-search-input') {
		event.preventDefault();
		act('learningSearch', undefined, event.target.value, fieldsOf(document.getElementById('studyMain')));
	}
});
window.addEventListener('message', event => {
	const m = event.data;
	if (!m) return;
	if (m.study && typeof drawStudy === 'function') { drawStudy(m.study); }
});
vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}
