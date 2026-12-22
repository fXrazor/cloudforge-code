/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agent Studio (Stage 18A): panel items and HTML. Pure, so it is unit-tested with
// `node --test`. Every piece of text is escaped here; the webview only inserts this HTML.

import { escapeHtml, renderMarkdown, type AgentMode, type Verification } from './agentModel.ts';

export type AgentItem =
	| { readonly kind: 'user'; readonly id: string; readonly text: string }
	| { readonly kind: 'assistant'; readonly id: string; readonly markdown: string; readonly unknown: readonly string[] }
	| { readonly kind: 'tool'; readonly id: string; readonly label: string; readonly status: 'running' | 'ok' | 'fail'; readonly detail?: string }
	| {
		readonly kind: 'verification';
		readonly id: string;
		readonly title: string;
		readonly summary: string;
		readonly files: readonly { readonly fileName: string; readonly lines: number }[];
		readonly verification: Verification;
		readonly state: 'ready' | 'submitted' | 'discarded' | 'failed';
		readonly note?: string;
	}
	| { readonly kind: 'notice'; readonly id: string; readonly text: string; readonly tone: 'info' | 'warning' | 'error' };

export interface AgentHeader {
	readonly mode: AgentMode;
	readonly running: boolean;
	readonly models: readonly { readonly id: string; readonly name: string }[];
	readonly modelId?: string;
	readonly architecture?: {
		readonly name: string;
		readonly resourceCount: number;
		readonly providers: readonly string[];
		readonly problemCount: number;
		readonly revision: string;
	};
}

const ICONS = {
	ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 11.4 3 8.2l1-1 2.2 2.2L12 3.6l1 1z"/></svg>',
	fail: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 7 3.5-3.5 1 1L9 8l3.5 3.5-1 1L8 9l-3.5 3.5-1-1L7 8 3.5 4.5l1-1z"/></svg>',
	skip: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 7.3h10v1.4H3z"/></svg>'
};

function checkIcon(status: 'pass' | 'fail' | 'skipped'): string {
	return status === 'pass' ? ICONS.ok : status === 'fail' ? ICONS.fail : ICONS.skip;
}

export function renderItem(item: AgentItem): string {
	switch (item.kind) {
		case 'user':
			return `<div class="msg user"><div class="bubble">${escapeHtml(item.text).replace(/\n/g, '<br>')}</div></div>`;
		case 'assistant': {
			const unknown = new Set(item.unknown);
			const body = item.markdown.trim() ? renderMarkdown(item.markdown, unknown) : '<p class="muted">Thinking…</p>';
			const warn = item.unknown.length > 0
				? `<div class="evidence" role="note">Not found in this architecture: ${item.unknown.map(a => `<code>${escapeHtml(a)}</code>`).join(', ')}. Treat those parts of the answer as unverified.</div>`
				: '';
			return `<div class="msg assistant">${body}${warn}</div>`;
		}
		case 'tool': {
			const status = item.status === 'running' ? '<span class="spin" aria-label="Running"></span>' : item.status === 'ok' ? ICONS.ok : ICONS.fail;
			const detail = item.detail && item.status === 'fail' ? `<div class="tool-detail">${escapeHtml(item.detail)}</div>` : '';
			return `<div class="tool ${item.status}"><span class="tool-icon">${status}</span><span class="tool-label">${escapeHtml(item.label)}</span>${detail}</div>`;
		}
		case 'verification': {
			const v = item.verification;
			const checks = v.checks.map(c => {
				const findings = c.findings.slice(0, 8).map(f =>
					`<li class="${f.level}"><span class="where">${escapeHtml(f.file)}${f.line ? `:${f.line}` : ''}</span> ${escapeHtml(f.message)}</li>`
				).join('');
				const more = c.findings.length > 8 ? `<li class="muted">${c.findings.length - 8} more</li>` : '';
				const note = c.note ? `<div class="note">${escapeHtml(c.note)}</div>` : '';
				return `<li class="check ${c.status}"><span class="check-icon">${checkIcon(c.status)}</span><span>${escapeHtml(c.label)}</span>${note}${findings || more ? `<ul class="findings">${findings}${more}</ul>` : ''}</li>`;
			}).join('');
			const files = item.files.map(f => `<li><code>${escapeHtml(f.fileName)}</code> <span class="muted">${f.lines} lines</span></li>`).join('');
			let actions = '';
			if (v.passed && item.state === 'ready') {
				actions = `<div class="actions"><button class="primary" data-action="submit" data-id="${escapeHtml(item.id)}">Send to review</button><button data-action="discard" data-id="${escapeHtml(item.id)}">Discard</button></div>`;
			} else if (item.state === 'submitted') {
				actions = `<div class="actions"><span class="pill ok">Sent to review</span><button data-action="openProposals">Open proposals</button></div>`;
			} else if (item.state === 'discarded') {
				actions = '<div class="actions"><span class="pill">Discarded</span></div>';
			}
			const headline = v.passed
				? `<span class="pill ok">Verified</span> ${v.warningCount ? `<span class="muted">${v.warningCount} warning${v.warningCount === 1 ? '' : 's'}</span>` : ''}`
				: `<span class="pill bad">${v.errorCount} error${v.errorCount === 1 ? '' : 's'}</span> <span class="muted">sent back to the agent</span>`;
			const stale = v.stale ? '<div class="note">The architecture changed while the agent worked. Review carefully.</div>' : '';
			const note = item.note ? `<div class="note">${escapeHtml(item.note)}</div>` : '';
			return `<section class="card verification ${v.passed ? 'passed' : 'failed'}" aria-label="Change set ${escapeHtml(item.title)}">
<header><strong>${escapeHtml(item.title)}</strong><span class="headline">${headline}</span></header>
<p>${escapeHtml(item.summary)}</p>
<ul class="files">${files}</ul>
<ul class="checks">${checks}</ul>${stale}${note}${actions}</section>`;
		}
		case 'notice':
			return `<div class="notice ${item.tone}" role="${item.tone === 'error' ? 'alert' : 'status'}">${escapeHtml(item.text)}</div>`;
	}
}

export function renderHeader(header: AgentHeader): string {
	const arch = header.architecture
		? `<div class="context" title="The agent reads this architecture through the CloudForge engine. Revision ${escapeHtml(header.architecture.revision.slice(0, 12))}"><strong>${escapeHtml(header.architecture.name)}</strong><span>${header.architecture.resourceCount} blocks</span>${header.architecture.providers.length ? `<span>${escapeHtml(header.architecture.providers.join(', '))}</span>` : ''}${header.architecture.problemCount ? `<span class="warn">${header.architecture.problemCount} problems</span>` : ''}</div>`
		: '<div class="context muted">No architecture open. Open one so the agent can read it.</div>';
	return arch;
}

export function renderEmptyState(hasArchitecture: boolean): string {
	const suggestions = hasArchitecture
		? ['Explain this architecture', 'How can I improve this architecture?', 'What depends on the main virtual network?', 'Add a subnet for private endpoints']
		: ['What is a hub and spoke network?', 'When should I use a NAT gateway?'];
	return `<div class="empty"><h2>CloudForge Agent</h2><p>Answers come from your architecture and the provider schema. Every change is checked by the CloudForge engine before you see it, and nothing is written until you accept it.</p><div class="chips">${suggestions.map(s => `<button class="chip" data-action="suggest" data-text="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}</div></div>`;
}

export function buildAgentViewHtml(nonce: string, cspSource: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${nonce}">
:root { --violet: #8B5CF6; --gap: 8px; }
* { box-sizing: border-box; }
body { margin: 0; padding: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); display: flex; flex-direction: column; height: 100vh; }
.top { padding: 8px 10px; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; gap: 6px; align-items: center; }
.seg { display: inline-flex; border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, transparent)); border-radius: 4px; overflow: hidden; }
.seg button { border: 0; border-radius: 0; background: transparent; color: var(--vscode-foreground); padding: 3px 10px; }
.seg button[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
select { flex: 1; min-width: 0; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border, transparent); padding: 2px 4px; border-radius: 3px; }
.context { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.context strong { color: var(--vscode-foreground); }
.context .warn { color: var(--vscode-editorWarning-foreground); }
#thread { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
.msg.user { display: flex; justify-content: flex-end; }
.bubble { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 8px; padding: 6px 10px; max-width: 90%; white-space: normal; }
.msg.assistant { line-height: 1.5; }
.msg.assistant p { margin: 0 0 6px; }
.msg.assistant ul, .msg.assistant ol { margin: 0 0 6px; padding-left: 18px; }
.msg.assistant h3, .msg.assistant h4, .msg.assistant h5 { margin: 8px 0 4px; font-size: 1em; }
pre { background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px; overflow-x: auto; }
code { font-family: var(--vscode-editor-font-family); font-size: 0.92em; background: var(--vscode-textCodeBlock-background); padding: 0 3px; border-radius: 3px; }
pre code { background: none; padding: 0; }
code.unknown { text-decoration: wavy underline var(--vscode-editorWarning-foreground); }
.evidence { margin-top: 6px; font-size: 11px; color: var(--vscode-editorWarning-foreground); }
.tool { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.tool svg, .check-icon svg { width: 14px; height: 14px; fill: currentColor; vertical-align: middle; }
.tool.ok .tool-icon { color: var(--vscode-testing-iconPassed, #3fb950); }
.tool.fail .tool-icon { color: var(--vscode-errorForeground); }
.tool-detail { flex-basis: 100%; padding-left: 20px; }
.spin { display: inline-block; width: 10px; height: 10px; border: 2px solid var(--violet); border-right-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
.card { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 6px; padding: 8px 10px; background: var(--vscode-editor-background); }
.card.passed { border-left: 3px solid var(--vscode-testing-iconPassed, #3fb950); }
.card.failed { border-left: 3px solid var(--vscode-errorForeground); }
.card header { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.card p { margin: 4px 0; }
.files, .checks, .findings { list-style: none; margin: 4px 0; padding: 0; }
.files li { font-size: 11px; }
.check { font-size: 12px; margin: 2px 0; }
.check.pass .check-icon { color: var(--vscode-testing-iconPassed, #3fb950); }
.check.fail .check-icon { color: var(--vscode-errorForeground); }
.check.skipped .check-icon { color: var(--vscode-descriptionForeground); }
.findings { padding-left: 20px; }
.findings li { font-size: 11px; }
.findings li.error { color: var(--vscode-errorForeground); }
.findings li.warning { color: var(--vscode-editorWarning-foreground); }
.where { font-family: var(--vscode-editor-font-family); opacity: 0.8; }
.note { font-size: 11px; color: var(--vscode-descriptionForeground); padding-left: 20px; }
.pill { font-size: 10px; padding: 1px 6px; border-radius: 8px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.pill.ok { background: var(--vscode-testing-iconPassed, #3fb950); color: #fff; }
.pill.bad { background: var(--vscode-errorForeground); color: #fff; }
.actions { display: flex; gap: 6px; margin-top: 8px; align-items: center; }
button { font: inherit; cursor: pointer; border-radius: 3px; border: 1px solid var(--vscode-button-border, transparent); background: var(--vscode-button-background); color: var(--vscode-button-foreground); padding: 3px 10px; }
button:hover:not(:disabled):not(.chip):not([aria-pressed]) { background: var(--vscode-button-hoverBackground); }
button:focus-visible, textarea:focus-visible, select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
button:disabled { opacity: 0.5; cursor: default; }
.notice { font-size: 12px; padding: 6px 8px; border-radius: 4px; background: var(--vscode-inputValidation-infoBackground, transparent); }
.notice.warning { background: var(--vscode-inputValidation-warningBackground, transparent); }
.notice.error { background: var(--vscode-inputValidation-errorBackground, transparent); }
.muted { color: var(--vscode-descriptionForeground); }
.empty { padding: 16px 4px; }
.empty h2 { font-size: 14px; margin: 0 0 6px; }
.empty p { color: var(--vscode-descriptionForeground); margin: 0 0 12px; line-height: 1.5; }
.chips { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.chip { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--violet); text-align: left; }
.composer { border-top: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
textarea { width: 100%; min-height: 54px; max-height: 200px; resize: vertical; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; padding: 6px; }
.composer .row { justify-content: space-between; }
.hint { font-size: 11px; color: var(--vscode-descriptionForeground); }
</style>
</head>
<body>
<div class="top">
	<div class="row">
		<div class="seg" role="group" aria-label="Agent mode">
			<button id="mode-ask" data-action="mode" data-mode="ask" aria-pressed="true" title="Answer, explain and review. Never changes files.">Ask</button>
			<button id="mode-build" data-action="mode" data-mode="build" aria-pressed="false" title="Propose verified changes for you to review.">Build</button>
		</div>
		<select id="model" aria-label="Model"></select>
		<button id="new" data-action="new" title="New conversation">New</button>
	</div>
	<div id="header"></div>
</div>
<main id="thread" aria-live="polite"></main>
<div class="composer">
	<textarea id="input" placeholder="Ask about this architecture, or switch to Build to change it" aria-label="Message the CloudForge agent"></textarea>
	<div class="row">
		<span class="hint" id="hint">Enter to send, Shift+Enter for a new line</span>
		<span>
			<button id="models" data-action="configureModels" title="Add or connect AI models">Models…</button>
			<button id="send" class="primary" data-action="send">Send</button>
		</span>
	</div>
</div>
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const thread = document.getElementById('thread');
	const header = document.getElementById('header');
	const input = document.getElementById('input');
	const send = document.getElementById('send');
	const model = document.getElementById('model');
	let running = false;
	let stick = true;
	const saved = vscode.getState();
	if (saved && typeof saved.draft === 'string') { input.value = saved.draft; }
	thread.addEventListener('scroll', () => { stick = thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 24; });
	function submit() {
		if (running) { vscode.postMessage({ type: 'stop' }); return; }
		const text = input.value.trim();
		if (!text) { return; }
		vscode.postMessage({ type: 'send', text, modelId: model.value });
		input.value = '';
		vscode.setState({ draft: '' });
		stick = true;
	}
	input.addEventListener('input', () => vscode.setState({ draft: input.value }));
	input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
	model.addEventListener('change', () => vscode.postMessage({ type: 'model', modelId: model.value }));
	document.body.addEventListener('click', e => {
		const target = e.target instanceof Element ? e.target.closest('[data-action]') : null;
		if (!target) { return; }
		const action = target.getAttribute('data-action');
		if (action === 'send') { submit(); return; }
		if (action === 'suggest') { input.value = target.getAttribute('data-text') || ''; input.focus(); return; }
		vscode.postMessage({ type: 'action', action, id: target.getAttribute('data-id') || undefined, mode: target.getAttribute('data-mode') || undefined });
	});
	window.addEventListener('message', event => {
		const m = event.data;
		if (!m || m.type !== 'render') { return; }
		running = !!m.running;
		send.textContent = running ? 'Stop' : 'Send';
		send.className = running ? '' : 'primary';
		header.innerHTML = m.headerHtml;
		thread.innerHTML = m.threadHtml;
		document.getElementById('mode-ask').setAttribute('aria-pressed', String(m.mode === 'ask'));
		document.getElementById('mode-build').setAttribute('aria-pressed', String(m.mode === 'build'));
		input.placeholder = m.mode === 'build' ? 'Describe the change. The agent proposes it and CloudForge verifies it.' : 'Ask about this architecture, or switch to Build to change it';
		const current = model.value;
		model.innerHTML = '';
		if (!m.models.length) {
			const o = document.createElement('option'); o.value = ''; o.textContent = 'No model connected'; model.appendChild(o);
		}
		for (const item of m.models) {
			const o = document.createElement('option'); o.value = item.id; o.textContent = item.name; model.appendChild(o);
		}
		model.value = m.modelId || current || (m.models[0] && m.models[0].id) || '';
		if (stick) { thread.scrollTop = thread.scrollHeight; }
	});
	vscode.postMessage({ type: 'ready' });
}());
</script>
</body>
</html>`;
}
