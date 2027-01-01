/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Standalone full-screen Learning Dashboard webview HTML shell (dedicated editor tab,
// decoupled completely from AI Studio Chat). Uses strict nonce CSP and a self-contained script
// with zero dependencies on AI Studio globals.

import { STUDY_CSS, STUDY_HTML } from '../aiStudio/studyPage.ts';

const DASHBOARD_EXTRA_CSS = `
:root { --violet: #8B5CF6; }
* { box-sizing: border-box; }
html, body { width: 100%; height: 100%; margin: 0; padding: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-editor-background); display: flex; flex-direction: column; overflow: hidden; }
#study { width: 100%; flex: 1; min-height: 0; display: flex !important; flex-direction: column; }
#studyBody { width: 100%; }
#studyMain { width: 100%; padding: 18px 28px 36px; }
#studyMain > .part { max-width: 980px; }
select { background: var(--vscode-dropdown-background, var(--vscode-input-background)); color: var(--vscode-dropdown-foreground, var(--vscode-input-foreground, var(--vscode-foreground))); border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, var(--vscode-panel-border))); border-radius: 5px; padding: 5px 8px; font: inherit; }
select:focus-visible { outline: 1px solid var(--violet); outline-offset: 1px; }
code { font-family: var(--vscode-editor-font-family); font-size: 0.92em; background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
.table { overflow-x: auto; margin: 10px 0 14px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; }
.table table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.table th, .table td { text-align: left; padding: 7px 11px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
.table th { font-weight: 600; background: color-mix(in srgb, var(--vscode-foreground) 5%, transparent); color: var(--vscode-foreground); }
.table tbody tr:last-child td { border-bottom: 0; }
.search-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0 10px; }
.search-bar input { flex: 1; min-width: 240px; padding: 7px 11px; border-radius: 6px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); }
.search-bar input:focus-visible { outline: 1px solid var(--violet); outline-offset: 1px; }
.chip { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 99px; padding: 3px 10px; font-size: 11px; cursor: pointer; }
.chip:hover:not(:disabled) { border-color: var(--violet); background: var(--vscode-list-hoverBackground); }
.chip[aria-pressed=true], .chip.on { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 20%, transparent); }
.addr-pill { font-family: var(--vscode-editor-font-family); font-size: 11px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.scenario-walkthrough { border: 1px solid color-mix(in srgb, var(--violet) 45%, var(--vscode-panel-border)); border-radius: 8px; padding: 14px 16px; margin-top: 14px; background: color-mix(in srgb, var(--violet) 6%, var(--vscode-editor-background)); min-width: 0; overflow-x: hidden; }
.scenario-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.scenario-header h2 { margin: 4px 0 4px; font-size: 15px; }
.scenario-switcher { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.scenario-section { margin-top: 12px; min-width: 0; }
.clue-cards, .option-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px; min-width: 0; }
.clue-card, .opt-card { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 9px 11px; background: var(--vscode-editor-background); min-width: 0; overflow: hidden; }
.clue-card.tone-clue { border-left: 3px solid var(--violet); }
.clue-card.tone-fixed, .opt-card.ok { border-left: 3px solid #22C55E; }
.clue-card.tone-broken, .opt-card.no { border-left: 3px solid #EF4444; }
.clue-card.tone-warning { border-left: 3px solid #F59E0B; }
.clue-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.mech-steps { padding-left: 18px; margin: 6px 0; }
.mech-steps li { margin-bottom: 8px; }
.cli-cmd { margin: 4px 0; padding: 6px 10px; border-radius: 4px; background: var(--vscode-textCodeBlock-background); overflow-x: auto; font-family: var(--vscode-editor-font-family); font-size: 12px; }
.notice { padding: 8px 12px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--violet) 40%, var(--vscode-panel-border)); background: color-mix(in srgb, var(--violet) 8%, transparent); margin-bottom: 10px; font-size: 12.5px; }
.notice.warning { border-color: var(--vscode-editorWarning-foreground); background: color-mix(in srgb, var(--vscode-editorWarning-foreground) 10%, transparent); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.muted { color: var(--vscode-descriptionForeground); }
.small { font-size: 11px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
button { font: inherit; cursor: pointer; padding: 5px 11px; border-radius: 5px; border: 1px solid transparent; }
button:disabled { opacity: 0.55; cursor: not-allowed; }
.search-hit { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 9px 12px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; margin-top: 8px; background: color-mix(in srgb, var(--vscode-foreground) 2%, transparent); }
.search-hit-body { flex: 1; min-width: 0; }
.search-hit-body strong { display: block; margin-bottom: 2px; }

/* Upgraded Multi-Cloud Learning Dashboard */
.dash-hero { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px 16px; flex-wrap: wrap; margin-bottom: 14px; }
.dash-hero h2 { margin: 0 0 4px; font-size: 20px; letter-spacing: -0.01em; }
.dash-hero p { margin: 0; }
.dash-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
.stat-tile { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); background: color-mix(in srgb, var(--vscode-foreground) 2.5%, var(--vscode-editor-background)); text-align: left; min-width: 0; }
.stat-tile.is-btn { cursor: pointer; color: var(--vscode-foreground); transition: border-color 120ms ease, background 120ms ease; }
.stat-tile.is-btn:hover { border-color: color-mix(in srgb, var(--violet) 70%, var(--vscode-panel-border)); background: color-mix(in srgb, var(--violet) 8%, var(--vscode-editor-background)); }
.stat-val { font-size: 20px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.stat-val.is-model { font-size: 13px; font-weight: 600; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.stat-lbl { font-size: 11px; color: var(--vscode-descriptionForeground); }

.cert-section { margin-top: 16px; }
.section-head-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 10px 16px; flex-wrap: wrap; margin-bottom: 10px; }
.section-head-row h3 { margin: 0 0 2px; }
.section-head-row p { margin: 0; }
.cert-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(235px, 1fr)); gap: 10px; }
.cert-card { display: flex; flex-direction: column; gap: 6px; padding: 12px 13px; border-radius: 8px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); background: color-mix(in srgb, var(--vscode-foreground) 2.5%, var(--vscode-editor-background)); transition: border-color 120ms ease, background 120ms ease; min-width: 0; }
.cert-card:hover { border-color: color-mix(in srgb, var(--violet) 65%, var(--vscode-panel-border)); }
.cert-card.is-active { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 7%, var(--vscode-editor-background)); }
.cert-card-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cert-provider { font-size: 10.5px; font-weight: 600; letter-spacing: .02em; padding: 2px 7px; border-radius: 99px; border: 1px solid transparent; }
.prov-azure { color: #38BDF8; background: rgba(14, 165, 233, 0.14); border-color: rgba(56, 189, 248, 0.35); }
.prov-aws { color: #FB923C; background: rgba(249, 115, 22, 0.14); border-color: rgba(251, 146, 60, 0.35); }
.prov-google { color: #34D399; background: rgba(16, 185, 129, 0.14); border-color: rgba(52, 211, 153, 0.35); }
.prov-kubernetes { color: #60A5FA; background: rgba(59, 130, 246, 0.14); border-color: rgba(96, 165, 250, 0.35); }
.prov-terraform { color: #A78BFA; background: rgba(139, 92, 246, 0.16); border-color: rgba(167, 139, 250, 0.4); }
body.vscode-light .prov-azure { color: #0369A1; }
body.vscode-light .prov-aws { color: #C2410C; }
body.vscode-light .prov-google { color: #047857; }
body.vscode-light .prov-kubernetes { color: #1D4ED8; }
body.vscode-light .prov-terraform { color: #6D28D9; }
.cert-code { font-family: var(--vscode-editor-font-family); font-size: 11px; font-weight: 700; color: var(--vscode-foreground); }
.cert-active-pill { font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 99px; background: color-mix(in srgb, var(--violet) 22%, transparent); color: var(--violet); }
.cert-card-top .cert-active-pill { margin-left: auto; }
.cert-title-btn { background: none; border: 0; padding: 0; text-align: left; font-weight: 600; font-size: 13.5px; line-height: 1.35; color: var(--vscode-foreground); cursor: pointer; }
.cert-title-btn:hover { color: var(--violet); }
.cert-card .actions { margin-top: auto; padding-top: 6px; justify-content: space-between; }

.cert-hero { padding: 14px 16px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--violet) 35%, var(--vscode-panel-border)); background: color-mix(in srgb, var(--violet) 5%, var(--vscode-editor-background)); margin-bottom: 14px; }
.cert-hero h2 { margin: 6px 0 10px; }
.domain-list { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.domain-card { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 8px; padding: 11px 13px; background: color-mix(in srgb, var(--vscode-foreground) 2%, var(--vscode-editor-background)); }
.domain-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.domain-weight { display: inline-block; margin-left: 8px; font-size: 11px; padding: 1px 7px; border-radius: 99px; border: 1px solid color-mix(in srgb, var(--violet) 40%, var(--vscode-panel-border)); color: var(--vscode-descriptionForeground); }

/* Dedicated Built-In Learning Studio Study Tutor Pane */
.grip[data-grip="tutor"][hidden] { display: none !important; }
.tutor-pane { flex: none; width: var(--tutor, 360px); max-width: 48vw; min-width: 280px; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
.tutor-pane[hidden] { display: none !important; }
.tutor-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px 6px; }
.tutor-title { display: flex; flex-direction: column; min-width: 0; }
.tutor-title strong { font-size: 13px; }
.tutor-ctx { font-size: 11px; color: var(--vscode-descriptionForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tutor-head-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.tutor-icon-btn { background: transparent; border: 1px solid transparent; color: var(--vscode-descriptionForeground); padding: 2px 7px; font-size: 12px; border-radius: 4px; }
.tutor-icon-btn:hover { color: var(--vscode-foreground); background: var(--vscode-list-hoverBackground); border-color: var(--vscode-panel-border); }
.tutor-model-row { flex: none; padding: 0 12px 9px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
.tutor-model-pill { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 9px; border-radius: 99px; font-size: 11px; background: color-mix(in srgb, var(--vscode-foreground) 5%, transparent); color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
.tutor-model-pill:hover { border-color: var(--violet); }
.tutor-model-pill span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tutor-model-pill.is-off { border-color: var(--vscode-editorWarning-foreground); }
.tutor-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--vscode-editorWarning-foreground); }
.tutor-dot.is-on { background: #22C55E; }
.tutor-messages { flex: 1; min-height: 0; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.tutor-empty { padding: 8px 4px; display: flex; flex-direction: column; gap: 8px; }
.tutor-empty p { margin: 0; line-height: 1.45; }
.tutor-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tutor-chips-compact { margin-bottom: 6px; }
.tutor-msg { border-radius: 8px; padding: 9px 11px; font-size: 12.5px; line-height: 1.5; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); overflow-wrap: anywhere; }
.tutor-msg.is-user { background: color-mix(in srgb, var(--violet) 12%, var(--vscode-editor-background)); border-color: color-mix(in srgb, var(--violet) 38%, var(--vscode-panel-border)); align-self: flex-end; max-width: 92%; }
.tutor-msg.is-assistant { background: var(--vscode-editor-background); }
.tutor-msg-role { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
.tutor-msg-body p { margin: 0 0 6px; }
.tutor-msg-body p:last-child { margin-bottom: 0; }
.tutor-msg-body ul, .tutor-msg-body ol { margin: 4px 0 6px; padding-left: 18px; }
.tutor-msg-body pre { margin: 6px 0; padding: 8px 10px; border-radius: 5px; background: var(--vscode-textCodeBlock-background); overflow-x: auto; font-size: 11.5px; }
.tutor-msg-body table { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 11.5px; }
.tutor-msg-body th, .tutor-msg-body td { padding: 5px 7px; border: 1px solid var(--vscode-panel-border); text-align: left; }
.tutor-busy { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--vscode-descriptionForeground); padding: 4px 2px; }
.tutor-err { margin: 2px 0 0; }
.tutor-compose { flex: none; padding: 9px 12px 12px; border-top: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
.tutor-input-wrap { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 8px; padding: 7px 9px; background: var(--vscode-input-background); }
.tutor-input-wrap:focus-within { border-color: var(--violet); }
#tutor-input { width: 100%; resize: none; border: 0; outline: none; background: transparent; color: var(--vscode-input-foreground); font-family: var(--vscode-font-family); font-size: 12.5px; line-height: 1.4; min-height: 44px; max-height: 160px; }
.tutor-send-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
@media (min-width: 1040px) {
	#studyMain:has([data-part="scenario"]) {
		display: grid;
		grid-template-columns: minmax(420px, 1fr) minmax(380px, 1fr);
		gap: 0 22px;
		align-content: start;
		align-items: start;
	}
	#studyMain:has([data-part="scenario"]) > .part { grid-column: 1; max-width: none; width: 100%; }
	#studyMain:has([data-part="scenario"]) > [data-part="message"] { grid-column: 1 / -1; }
	#studyMain:has([data-part="scenario"]) > [data-part="scenario"] { grid-column: 2; grid-row: 2 / span 8; margin-top: 0; position: sticky; top: 0; }
	#studyMain:has([data-part="scenario"]) .scenario-walkthrough { margin-top: 0; }
}
`;

const DASHBOARD_HTML = STUDY_HTML
	.replace(' hidden', '')
	.replace(/<div class="grip" data-grip="tutor"[\s\S]*?<\/div>/, '')
	.replace(
		'<main id="studyMain" tabindex="-1"></main>',
		'<main id="studyMain" tabindex="-1"></main>\n\t\t<div class="grip" data-grip="tutor" role="separator" aria-orientation="vertical" aria-label="Width of the Study Tutor chat" tabindex="0" hidden></div>\n\t\t<aside id="tutorPane" class="tutor-pane" aria-label="Study Tutor chat" hidden></aside>'
	);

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
<body class="wide on-study">
${DASHBOARD_HTML}
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const saved = vscode.getState() || {};
	const remember = change => vscode.setState({ ...(vscode.getState() || {}), ...change });
	const studyBar = document.getElementById('studyBar');
	const studyList = document.getElementById('studyList');
	const studyMain = document.getElementById('studyMain');
	const tutorPane = document.getElementById('tutorPane');
	const tutorGrip = document.querySelector('.grip[data-grip="tutor"]');

	const act = (action, id, fields, value, answer) => {
		vscode.postMessage({ type: 'action', action, id, fields, value, answer });
	};

	function pane(place) {
		const parts = new Map();
		return (order, changed) => {
			const root = place();
			for (const [key, node] of parts) {
				if (!order.includes(key)) { node.remove(); parts.delete(key); }
			}
			order.forEach((key, i) => {
				let node = parts.get(key);
				if (!node) {
					node = document.createElement('div');
					node.className = 'part';
					node.dataset.part = key;
					parts.set(key, node);
				}
				if (changed[key] !== undefined) {
					const held = node.contains(document.activeElement) ? document.activeElement : undefined;
					const same = held && (held.id ? '#' + CSS.escape(held.id) : held.dataset.action ? '[data-action="' + held.dataset.action + '"]' + (held.dataset.id ? '[data-id="' + CSS.escape(held.dataset.id) + '"]' : '') : '');
					const typed = held && /^(text|search|textarea)$/.test(held.type) ? [held.value, held.selectionStart, held.selectionEnd] : undefined;
					const opened = [...node.querySelectorAll('details')].map(item => item.open);
					node.innerHTML = changed[key];
					node.querySelectorAll('details').forEach((item, at) => { if (opened[at]) { item.open = true; } });
					const next = same && node.querySelector(same + ':not(:disabled)');
					if (next) {
						if (typed && next.type === held.type) { next.value = typed[0]; next.setSelectionRange(typed[1], typed[2]); }
						next.focus({ preventScroll: true });
					}
				}
				if (root.children[i] !== node) { root.insertBefore(node, root.children[i] || null); }
			});
		};
	}

	// Resizable question list and Study Tutor columns.
	const widths = { list: 240, tutor: 360, ...(saved.widths || {}) };
	function setListWidth(value) {
		widths.list = Math.round(Math.min(Math.max(value, 160), Math.min(420, innerWidth * 0.45)));
		document.body.style.setProperty('--list', widths.list + 'px');
	}
	function setTutorWidth(value) {
		widths.tutor = Math.round(Math.min(Math.max(value, 280), Math.min(560, innerWidth * 0.48)));
		document.body.style.setProperty('--tutor', widths.tutor + 'px');
	}
	const listGrip = document.querySelector('.grip[data-grip="list"]');
	if (listGrip) {
		setListWidth(Number(widths.list) || 240);
		listGrip.addEventListener('pointerdown', e => {
			listGrip.setPointerCapture(e.pointerId);
			listGrip.classList.add('held');
			const from = e.clientX, was = widths.list;
			const move = ev => setListWidth(was + (ev.clientX - from));
			listGrip.addEventListener('pointermove', move);
			listGrip.addEventListener('lostpointercapture', () => {
				listGrip.removeEventListener('pointermove', move);
				listGrip.classList.remove('held');
				remember({ widths });
			}, { once: true });
		});
		listGrip.addEventListener('keydown', e => {
			const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
			if (step) { e.preventDefault(); setListWidth(widths.list + step); remember({ widths }); }
		});
	}
	if (tutorGrip) {
		setTutorWidth(Number(widths.tutor) || 360);
		tutorGrip.addEventListener('pointerdown', e => {
			tutorGrip.setPointerCapture(e.pointerId);
			tutorGrip.classList.add('held');
			const from = e.clientX, was = widths.tutor;
			const move = ev => setTutorWidth(was - (ev.clientX - from));
			tutorGrip.addEventListener('pointermove', move);
			tutorGrip.addEventListener('lostpointercapture', () => {
				tutorGrip.removeEventListener('pointermove', move);
				tutorGrip.classList.remove('held');
				remember({ widths });
			}, { once: true });
		});
		tutorGrip.addEventListener('keydown', e => {
			const step = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0;
			if (step) { e.preventDefault(); setTutorWidth(widths.tutor + step); remember({ widths }); }
		});
	}

	function fieldsOf(form) {
		const out = {};
		for (const node of form ? form.querySelectorAll('[data-field]') : []) {
			const name = node.dataset.field;
			if (!name) { continue; }
			if (node.type === 'radio') { if (node.checked) { out[name] = node.value; } }
			else if (node.type !== 'checkbox') { out[name] = node.value; }
			else if ('many' in node.dataset) { out[name] = [...(out[name] || []), ...(node.checked ? [node.value] : [])]; }
			else { out[name] = node.checked; }
		}
		return out;
	}

	function picked() {
		const area = studyMain.querySelector('.answers');
		const sure = studyMain.querySelector('input[name=sure]:checked');
		const out = sure ? { sure: Number(sure.value) } : {};
		const shape = area && area.dataset.shape;
		if (shape === 'options') { out.answer = { type: 'options', ids: [...area.querySelectorAll('input:checked')].map(node => node.value) }; }
		if (shape === 'pairs') { out.answer = { type: 'pairs', pairs: Object.fromEntries([...area.querySelectorAll('select[data-statement], input[data-statement]:checked')].filter(node => node.value).map(node => [node.dataset.statement, node.value])) }; }
		if (shape === 'text') { const inp = area.querySelector('input'); out.answer = { type: 'text', accepted: [inp ? inp.value : ''] }; }
		return out;
	}

	let typing;
	studyMain.addEventListener('change', e => {
		if (e.target && e.target.dataset && e.target.dataset.change) {
			act(e.target.dataset.change, e.target.value);
			return;
		}
		if (e.target && e.target.closest && e.target.closest('.answerbox')) {
			clearTimeout(typing);
			act('studyDraft', undefined, picked());
		}
	});

	studyMain.addEventListener('input', e => {
		if (!e.target) { return; }
		if (e.target.id === 'a-text') {
			clearTimeout(typing);
			typing = setTimeout(() => act('studyDraft', undefined, picked()), 350);
		}
		if (e.target.dataset && 'find' in e.target.dataset) {
			const words = e.target.value.toLowerCase().split(/\\s+/).filter(Boolean);
			for (const row of studyMain.querySelectorAll('[data-row]')) {
				row.hidden = !words.every(word => (row.dataset.words || '').includes(word));
			}
			const nomatch = studyMain.querySelector('[data-nomatch]');
			if (nomatch) { nomatch.hidden = !!studyMain.querySelector('[data-row]:not([hidden])'); }
		}
	});

	studyMain.addEventListener('keydown', e => {
		if (e.key === 'Enter' && e.target && e.target.id === 'a-text' && !e.isComposing) {
			e.preventDefault();
			clearTimeout(typing);
			act('studySubmit', undefined, picked());
		}
		if (e.key === 'Enter' && e.target && e.target.id === 'learning-search-input' && !e.isComposing) {
			e.preventDefault();
			act('learningSearch', undefined, fieldsOf(e.target.closest('[data-form]') || studyMain), e.target.value);
		}
	});

	studyList.addEventListener('change', e => {
		if (e.target && e.target.dataset && 'filter' in e.target.dataset) { studyList.dataset.show = e.target.value; }
	});
	studyBar.addEventListener('click', e => {
		if (e.target && e.target.closest && e.target.closest('[data-toggle=list]')) { document.body.classList.toggle('list-open'); }
	});

	// Drag-and-drop ordering & matching.
	let dragged;
	studyMain.addEventListener('dragstart', e => {
		const node = e.target && e.target.closest ? e.target.closest('[data-drag]') : null;
		if (node) { dragged = node.dataset.drag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragged); }
	});
	const dropTarget = e => dragged && e.target instanceof Element ? e.target.closest('[data-drop], [data-droplist]') : null;
	const clearOver = () => { for (const node of studyMain.querySelectorAll('.over')) { node.classList.remove('over'); } };
	studyMain.addEventListener('dragover', e => { const node = dropTarget(e); clearOver(); if (node) { e.preventDefault(); node.classList.add('over'); } });
	studyMain.addEventListener('dragend', () => { dragged = undefined; clearOver(); });
	studyMain.addEventListener('drop', e => {
		const node = dropTarget(e);
		clearOver();
		if (!node) { return; }
		e.preventDefault();
		if (node.dataset.drop) {
			const sel = node.querySelector('select');
			if (sel) { sel.value = dragged; act('studyDraft', undefined, picked()); }
		} else {
			const ids = [...node.querySelectorAll('[data-drag]')].map(item => item.dataset.drag).filter(id => id !== dragged);
			const before = e.target instanceof Element ? e.target.closest('[data-droplist] [data-drag]') : null;
			ids.splice(before && before.dataset.drag !== dragged ? ids.indexOf(before.dataset.drag) : ids.length, 0, dragged);
			act('studyDraft', undefined, { ...picked(), answer: { type: 'order', ids } });
		}
		dragged = undefined;
	});

	function sendTutorDraft() {
		const input = tutorPane && tutorPane.querySelector('#tutor-input');
		if (!input || input.disabled) { return; }
		const text = input.value.trim();
		if (!text) { return; }
		input.value = '';
		vscode.postMessage({ type: 'tutorSend', text });
	}

	if (tutorPane) {
		tutorPane.addEventListener('keydown', e => {
			if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target && e.target.id === 'tutor-input') {
				e.preventDefault();
				sendTutorDraft();
			}
		});
	}

	document.body.addEventListener('click', e => {
		const btn = e.target instanceof Element ? e.target.closest('button[data-action]') : null;
		if (!btn || btn.disabled) { return; }
		e.preventDefault();
		const action = btn.dataset.action;
		if (action === 'tutorSend') {
			sendTutorDraft();
			return;
		}
		if (action === 'studySubmit') {
			clearTimeout(typing);
			act(action, undefined, picked());
			return;
		}
		const form = btn.closest('[data-form]') || studyMain;
		act(action, btn.dataset.id, fieldsOf(form), btn.dataset.value, btn.dataset.answer);
	});

	let endsAt, late = false;
	setInterval(() => {
		const clock = studyBar.querySelector('[data-timer]');
		if (endsAt === undefined || !clock) { return; }
		const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
		const two = n => String(n).padStart(2, '0');
		clock.textContent = (left >= 3600 ? Math.floor(left / 3600) + ':' + two(Math.floor(left / 60) % 60) : Math.floor(left / 60)) + ':' + two(left % 60);
		clock.classList.toggle('short', left < 300);
		if (!left && !late) { late = true; act('studyTimeUp'); }
	}, 500);

	const drawBar = pane(() => studyBar);
	const drawList = pane(() => studyList);
	const drawMain = pane(() => studyMain);
	let questionKey;

	function drawStudy(next) {
		if (!next || !Array.isArray(next.order) || !next.changed) { return; }
		endsAt = next.seconds === undefined ? undefined : Date.now() + next.seconds * 1000;
		if (next.seconds !== 0) { late = false; }
		drawBar(next.order.filter(key => key === 'bar'), next.changed);
		drawList(next.order.filter(key => key === 'list'), next.changed);
		const middle = next.order.filter(key => key !== 'bar' && key !== 'list');
		drawMain(middle, next.changed);
		const now = middle.find(key => key !== 'message') || '';
		if (now !== questionKey) {
			const moved = questionKey !== undefined && studyMain.contains(document.activeElement);
			questionKey = now;
			studyMain.scrollTop = 0;
			document.body.classList.remove('list-open');
			const row = studyList.querySelector('[aria-current]');
			if (row) { row.scrollIntoView({ block: 'nearest' }); }
			if (moved || document.activeElement === document.body) { studyMain.focus({ preventScroll: true }); }
		}
	}

	let lastTutorCount = 0;
	function drawTutor(next) {
		if (!tutorPane || !next) { return; }
		const open = Boolean(next.open);
		tutorPane.hidden = !open;
		if (tutorGrip) { tutorGrip.hidden = !open; }
		if (!open || typeof next.html !== 'string') { return; }
		const prevInput = tutorPane.querySelector('#tutor-input');
		const wasFocused = prevInput && document.activeElement === prevInput;
		const draft = prevInput ? [prevInput.value, prevInput.selectionStart, prevInput.selectionEnd] : undefined;
		const prevList = tutorPane.querySelector('#tutorMessages');
		const prevScroll = prevList ? prevList.scrollTop : 0;
		const atBottom = !prevList || (prevList.scrollHeight - prevList.scrollTop - prevList.clientHeight) < 40;
		tutorPane.innerHTML = next.html;
		const nextInput = tutorPane.querySelector('#tutor-input');
		if (nextInput && draft && draft[0]) {
			nextInput.value = draft[0];
			if (wasFocused && !nextInput.disabled) {
				nextInput.setSelectionRange(draft[1], draft[2]);
				nextInput.focus({ preventScroll: true });
			}
		} else if (wasFocused && nextInput && !nextInput.disabled) {
			nextInput.focus({ preventScroll: true });
		}
		const nextList = tutorPane.querySelector('#tutorMessages');
		if (nextList) {
			const count = Number(next.count || 0);
			if (count !== lastTutorCount || next.busy || atBottom) {
				nextList.scrollTop = nextList.scrollHeight;
			} else {
				nextList.scrollTop = prevScroll;
			}
			lastTutorCount = count;
		}
	}

	window.addEventListener('message', event => {
		const m = event.data;
		if (!m) { return; }
		if (m.study) { drawStudy(m.study); }
		if (m.tutor) { drawTutor(m.tutor); }
	});

	vscode.postMessage({ type: 'ready' });
}());
</script>
</body>
</html>`;
}
