/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agents: the page before they run, and the window that then shows only their interface. Pure, tested with `node --test`.

import { escapeHtml } from '../agent/agentModel.ts';
import { formatBytes, type AgentChoice, type AgentsView } from './agentsModel.ts';
import { chatFill } from './aiStudioModel.ts';
import { ASIDE_CSS, renderContext, type ContextUse } from './contextView.ts';
import { PLACES_CSS, PLACES_SCRIPT } from './placesView.ts';

const button = (action: string, label: string, kind: string) => `<button class="${kind}" data-action="${action}">${escapeHtml(label)}</button>`;

const problem = (message: string) => message ? `<p class="notice warning" role="alert">${escapeHtml(message)}</p>` : '';

export interface AgentsBar {
	readonly running: boolean;
	readonly live: boolean;
	readonly activeAgents: number;
	readonly pendingChanges: number;
	readonly issueCount: number;
	readonly selected?: string;
	/** Available agents for quick tasks (CloudForge Agent + detected external CLIs). */
	readonly agents?: readonly AgentChoice[];
	readonly hasArchitecture: boolean;
	readonly away?: boolean;
	readonly usage?: { readonly percent?: number; readonly open?: boolean };
}

export interface AgentsUsagePanel {
	readonly open: boolean;
	readonly measuring: boolean;
	readonly sessions: readonly { readonly id: string; readonly title: string; readonly active?: boolean }[];
	readonly selected?: string;
	readonly use?: ContextUse;
	readonly model?: string;
	readonly daemon?: { readonly attentionCount?: number; readonly orcaChatBytes?: number; readonly codexChatBytes?: number };
}

/** Floating top-right OpenCode-style detailed conversation usage and context graph inside CloudForge Agents. */
export function renderAgentsUsage(panel: AgentsUsagePanel): string {
	if (!panel.open) { return ''; }
	const select = panel.sessions.length
		? `<select class="place task-pick usage-pick" data-usage-session aria-label="Conversation to inspect">${panel.sessions.map(s => `<option value="${escapeHtml(s.id)}"${s.id === panel.selected ? ' selected' : ''}>${escapeHtml(s.active ? `${s.title} (active)` : s.title)}</option>`).join('')}</select>`
		: '';
	const daemonBits = [
		panel.daemon?.attentionCount !== undefined ? `${panel.daemon.attentionCount} needing attention` : '',
		panel.daemon?.orcaChatBytes !== undefined ? `Agents history ${formatBytes(panel.daemon.orcaChatBytes)}` : '',
		panel.daemon?.codexChatBytes !== undefined ? `Codex history ${formatBytes(panel.daemon.codexChatBytes)}` : ''
	].filter(Boolean);
	const daemonBar = daemonBits.length
		? `<div class="muted" style="font-size:11px;padding:4px 0 6px;border-bottom:1px solid var(--vscode-panel-border,rgba(128,128,128,.2));">${escapeHtml(daemonBits.join(' · '))}</div>`
		: '';
	const parts = renderContext(panel.use, { busy: false, working: false, model: panel.model, measuring: panel.measuring })
		.filter(part => part.key !== 'bar')
		.map(part => part.html
			.replace(/<button data-action="compactChat"[^>]*>.*?<\/button>/, '')
			.replace('data-action="tokenSettings"', 'data-action="agentsSkills"'))
		.join('');
	return `<div class="aside-bar"><strong>Usage &amp; Context</strong><button type="button" class="small-btn" data-action="agentsUsageRefresh" title="Refresh context breakdown">Refresh</button><button type="button" class="icon-btn" data-action="agentsUsageClose" title="Close usage graph" aria-label="Close usage graph"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg></button></div>${daemonBar}${select ? `<div class="usage-select">${select}</div>` : ''}${parts}`;
}

export function usagePercent(use: ContextUse | undefined): number | undefined {
	return use ? chatFill(use, false)?.percent : undefined;
}

const CHEVRON_SVG = '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>';
const CHECK_SVG = '<svg class="check" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.2 6.3 4.8 8.8 9.8 3.4"/></svg>';
const SPARK_SVG = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6Z"/></svg>';
const BOLT_SVG = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.2 1.8 3.8 9h4l-.9 5.2L12.2 7h-4l1-5.2Z"/></svg>';

function agentSubtitle(id: string): string {
	switch (id) {
		case 'opencode2': return 'Built-in · Connected models';
		case 'claude': return 'Local Claude Code CLI';
		case 'codex': return 'Local Codex CLI';
		case 'gemini': return 'Local Gemini CLI';
		default: return 'Local agent CLI';
	}
}

interface QuickTaskItem {
	readonly id: string;
	readonly label: string;
	readonly detail: string;
	readonly badge?: string;
	readonly tone?: 'warn' | 'accent';
}

/** Contextual interactive controls in the CloudForge Agents top strip: Live Editing toggle, pending changes, selected block handoff, styled agent + quick task picker, split workspace, skills, worktrees, and detailed usage graph. */
export function renderAgentsBar(bar: AgentsBar): string {
	if (!bar.running || !bar.hasArchitecture || bar.away) { return ''; }
	const liveAction = bar.live ? 'agentsLiveOff' : 'agentsLiveOn';
	const liveLabel = bar.live ? 'Live editing' : 'Live: Off';
	const activeNote = bar.activeAgents > 0 ? ` · ${bar.activeAgents} active` : '';
	const pending = bar.pendingChanges > 0
		? `<button type="button" class="pill pending" data-action="agentsReviewChanges" title="Review and apply staged changes on the canvas">${bar.pendingChanges} change${bar.pendingChanges === 1 ? '' : 's'} waiting</button>`
		: '';
	const selected = bar.selected
		? `<button type="button" class="pill" data-action="agentsTaskSelected" title="Send ${escapeHtml(bar.selected)} with its neighbours and file location into a focused agent chat">Ask about ${escapeHtml(bar.selected)}</button>`
		: '';
	const defaultAgent = bar.agents?.[0];
	const agentPicker = bar.agents && bar.agents.length > 1 && defaultAgent
		? `<div class="bar-drop" data-drop="agent"><button type="button" class="combo-btn combo-agent" data-agent-pick data-agent-value="${escapeHtml(defaultAgent.id)}" data-drop-trigger="agent" aria-haspopup="listbox" aria-expanded="false" aria-label="Agent for quick tasks" title="Choose which agent launches quick tasks"><span class="agent-badge${defaultAgent.id === 'opencode2' ? ' is-cf' : ''}" aria-hidden="true">${SPARK_SVG}</span><span class="combo-label" data-agent-label>${escapeHtml(defaultAgent.label)}</span>${CHEVRON_SVG}</button><div class="bar-menu agent-menu" role="listbox" aria-label="Choose agent for quick tasks" hidden><div class="menu-head">Quick task agent</div>${bar.agents.map((choice, index) => `<button type="button" class="menu-item${index === 0 ? ' is-selected' : ''}" role="option" aria-selected="${index === 0}" data-pick-agent="${escapeHtml(choice.id)}" data-pick-label="${escapeHtml(choice.label)}"><span class="agent-badge${choice.id === 'opencode2' ? ' is-cf' : ''}" aria-hidden="true">${SPARK_SVG}</span><span class="menu-copy"><span class="menu-title">${escapeHtml(choice.label)}</span><span class="menu-sub">${escapeHtml(agentSubtitle(choice.id))}</span></span>${CHECK_SVG}</button>`).join('')}</div></div>`
		: '';
	const taskItems: QuickTaskItem[] = [
		...(bar.issueCount > 0 ? [{ id: 'fixIssues', label: `Fix issues (${bar.issueCount})`, detail: 'Resolve validation and design findings', badge: String(bar.issueCount), tone: 'warn' as const }] : []),
		{ id: 'review', label: 'Review security & cost', detail: 'Audit security boundaries, policies, and sizing' },
		{ id: 'tidyCanvas', label: 'Tidy & document canvas', detail: 'Fix overlaps, align stacks, and update notes' },
		{ id: 'organizeFiles', label: 'Organize .tf files', detail: 'Split resources cleanly into topic files' },
		{ id: 'architectureTeam', label: 'Run Architecture Team (Build + Policy + Docs)', detail: 'Coordinate build, reviewer, and writer agents', badge: 'Team', tone: 'accent' },
		...(bar.selected ? [{ id: 'selectedBlock', label: `Work on ${bar.selected}`, detail: 'Inspect and update the selected canvas block' }] : [])
	];
	const taskMenu = `<div class="bar-drop" data-drop="task"><button type="button" class="combo-btn combo-task" data-agent-task data-drop-trigger="task" aria-haspopup="menu" aria-expanded="false" aria-label="Launch quick agent task" title="Launch a focused agent task on this architecture">${BOLT_SVG}<span>Quick task</span>${CHEVRON_SVG}</button><div class="bar-menu task-menu" role="menu" aria-label="Quick tasks" hidden><div class="menu-head"><span>Quick tasks</span><span class="menu-agent-hint" data-task-agent-hint>${escapeHtml(defaultAgent?.label ?? 'CloudForge Agent')}</span></div>${taskItems.map(item => `<button type="button" class="menu-item" role="menuitem" data-run-task="${escapeHtml(item.id)}"><span class="menu-copy"><span class="menu-title">${escapeHtml(item.label)}${item.badge ? `<span class="menu-badge${item.tone ? ` is-${item.tone}` : ''}">${escapeHtml(item.badge)}</span>` : ''}</span><span class="menu-sub">${escapeHtml(item.detail)}</span></span></button>`).join('')}</div></div>`;
	const quickLaunch = `<div class="quick-combo${agentPicker ? ' has-agent' : ''}">${agentPicker}${taskMenu}</div>`;
	const usageLabel = bar.usage?.percent !== undefined ? `Usage · ${bar.usage.percent}%` : 'Usage';
	return `<div class="bar-actions"><button type="button" class="pill${bar.live ? ' live' : ''}" data-action="${liveAction}" aria-pressed="${bar.live}" title="${bar.live ? 'Turn off live editing' : 'Allow agents to edit Terraform and the canvas live'}"><span class="dot" aria-hidden="true"></span>${liveLabel}${activeNote}</button>${pending}${selected}${quickLaunch}<button type="button" class="pill" data-action="agentsReconnect" title="Re-register this architecture's CloudForge MCP tools and live canvas bridge in Agents">Reconnect</button><button type="button" class="pill" data-action="agentsSplit" title="Dock CloudForge Studio canvas on the left and CloudForge Agents on the right">Split canvas</button><button type="button" class="pill" data-action="agentsSkills" title="Switch CloudForge skills and tools on or off for every agent">Skills</button><button type="button" class="pill" data-action="agentsWorkspaces" title="Inspect agent worktree paths on disk and wipe old worktrees">Workspaces</button><button type="button" class="pill" data-action="agentsCanvas" title="Reveal the CloudForge Studio canvas">Show canvas</button><button type="button" class="pill${bar.usage?.open ? ' live' : ''}" data-action="agentsUsage" aria-pressed="${!!bar.usage?.open}" title="Inspect detailed conversation usage and context graph">${usageLabel}</button></div>`;
}

/** Everything around the frame: nothing while all is well. What people switch is in the window's tab row. The frame itself stays in the page, so a redraw never reloads it. */
export function renderAgents(view: AgentsView): string {
	switch (view.state) {
		case 'ready':
			return view.message ? `<div class="notice warning said" role="alert"><span>${escapeHtml(view.message)}</span>${button('agentsDismiss', 'Dismiss', 'small-btn')}</div>` : '';
		case 'starting':
			return '<div class="empty"><span class="spin"></span> Starting CloudForge Agents…</div>';
		case 'missing':
			return `<div class="empty"><h2>CloudForge Agents is not installed</h2><p>It ships with the CloudForge installer. For a development build, set <code>cloudforge.aiStudio.agentsPath</code> to a folder with <code>orcad</code>, <code>runtimes</code> and <code>web</code>.</p><p class="muted">Looked in: ${view.searched.map(s => `<code>${escapeHtml(s)}</code>`).join(', ')}</p></div>`;
		default:
			return `<div class="empty">${view.state === 'failed' ? `<h2>CloudForge Agents stopped</h2>${problem(view.message)}` : '<h2>CloudForge Agents</h2>'}
<p>Run several agents side by side on the architecture you have open: CloudForge Agent with your connected models, and Claude Code, Codex or another agent installed on this computer.</p>
<ul class="plain"><li>They work in the architecture's folder and ask before they run a command or change a file.</li><li>They read the architecture through CloudForge. Changes come as proposals, until you turn on live editing at the top right of this window.</li><li>With live editing on, two agents never change the same block at once, and each live change can be undone in Restore Center.</li><li>They keep working when you close this window. They end when you stop them or close CloudForge.</li></ul>
<div class="chips">${view.architecture ? button('agentsStart', view.state === 'failed' ? 'Start again' : `Start agents on ${view.architecture}`, 'primary') : button('agentsChoose', 'Choose an architecture', 'primary')}</div></div>`;
	}
}

/** Tabs of AI Studio. */
export const TABS_CSS = `
.tabs { display: flex; gap: 2px; padding: 0 8px; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border, transparent)); flex: none; }
.tabs [role=tab] { background: none; color: var(--vscode-descriptionForeground); border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 7px 10px 5px; }
.tabs [role=tab]:hover:not(:disabled):not(.chip):not([aria-pressed]) { background: none; color: var(--vscode-foreground); }
.tabs [role=tab][aria-selected=true] { color: var(--vscode-foreground); border-bottom-color: var(--violet); }
`;

const AGENTS_CSS = `
#agents { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#agents > div { flex: none; }
#agents .empty { padding: 16px 14px; overflow-y: auto; }
#agents .plain { margin: 0 0 14px; padding-left: 18px; color: var(--vscode-descriptionForeground); line-height: 1.5; }
#frame iframe { flex: 1; min-height: 0; width: 100%; border: 0; }
#agents .said { display: flex; align-items: center; gap: 10px; margin: 6px 10px; }
#agents .said span { flex: 1; }
#agents > #place { position: relative; z-index: 30; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 10px; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
#place .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 140px; font-size: 12px; }
#place .bar-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
#place .pill { display: inline-flex; align-items: center; gap: 5px; height: 27px; font-size: 12px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3)); background: transparent; color: var(--vscode-foreground); transition: background-color .12s ease, border-color .12s ease; }
#place .pill:hover { background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,.16)); border-color: color-mix(in srgb, var(--vscode-foreground) 22%, var(--vscode-panel-border, transparent)); }
#place .pill.live { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 18%, transparent); color: var(--vscode-foreground); }
#place .pill.pending { border-color: #d97706; background: color-mix(in srgb, #d97706 16%, transparent); }
#place .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--vscode-descriptionForeground); }
#place .pill.live .dot { background: #22c55e; }
#place .quick-combo { display: inline-flex; align-items: stretch; height: 27px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--violet) 38%, var(--vscode-panel-border, rgba(128,128,128,.35))); background: color-mix(in srgb, var(--vscode-sideBar-background, var(--vscode-editor-background)) 82%, var(--violet) 6%); }
#place .quick-combo:has([aria-expanded="true"]) { border-color: var(--violet); box-shadow: 0 0 0 2px color-mix(in srgb, var(--violet) 22%, transparent); }
#place .bar-drop { position: relative; display: flex; align-items: stretch; }
#place .combo-btn { display: inline-flex; align-items: center; gap: 6px; height: 100%; padding: 0 10px; border: 0; border-radius: 999px; background: transparent; color: var(--vscode-foreground); font-size: 12px; font-weight: 500; white-space: nowrap; transition: background-color .12s ease, color .12s ease; }
#place .quick-combo.has-agent .combo-agent { border-radius: 999px 0 0 999px; padding: 0 9px 0 7px; border-right: 1px solid color-mix(in srgb, var(--vscode-panel-border, rgba(128,128,128,.35)) 85%, transparent); }
#place .quick-combo.has-agent .combo-task { border-radius: 0 999px 999px 0; padding: 0 10px 0 9px; }
#place .combo-btn:hover, #place .combo-btn[aria-expanded="true"] { background: color-mix(in srgb, var(--violet) 16%, transparent); }
#place .combo-btn .ico { width: 13px; height: 13px; flex: none; fill: currentColor; opacity: .88; }
#place .combo-task .ico { color: var(--violet); opacity: 1; }
#place .combo-btn .chev { width: 11px; height: 11px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; opacity: .68; transition: transform .14s ease; }
#place .combo-btn[aria-expanded="true"] .chev { transform: rotate(180deg); opacity: 1; }
#place .agent-badge { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 999px; background: color-mix(in srgb, var(--vscode-foreground) 12%, transparent); color: var(--vscode-foreground); flex: none; }
#place .agent-badge.is-cf { background: color-mix(in srgb, var(--violet) 26%, transparent); color: #b79eff; }
#place .agent-badge .ico { width: 11px; height: 11px; }
#place .bar-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 50; min-width: 248px; max-width: min(330px, calc(100vw - 24px)); padding: 5px; border-radius: 11px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 14%, var(--vscode-panel-border, rgba(128,128,128,.35))); background: var(--vscode-menu-background, var(--vscode-sideBar-background, var(--vscode-editor-background))); color: var(--vscode-menu-foreground, var(--vscode-foreground)); box-shadow: 0 14px 36px rgba(0, 0, 0, .42), 0 2px 8px rgba(0, 0, 0, .24); display: flex; flex-direction: column; gap: 2px; }
#place .agent-menu { left: 0; right: auto; min-width: 236px; }
#place .task-menu { min-width: 288px; }
#place .menu-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px 6px; font-size: 11px; font-weight: 600; letter-spacing: .03em; text-transform: uppercase; color: var(--vscode-descriptionForeground); border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border, rgba(128,128,128,.25)) 80%, transparent); margin-bottom: 3px; }
#place .menu-agent-hint { text-transform: none; letter-spacing: 0; font-weight: 500; padding: 1px 7px; border-radius: 999px; background: color-mix(in srgb, var(--violet) 16%, transparent); color: color-mix(in srgb, var(--violet) 55%, var(--vscode-foreground)); max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#place .menu-item { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px; border: 0; border-radius: 7px; background: transparent; color: inherit; text-align: left; cursor: pointer; transition: background-color .1s ease; }
#place .menu-item:hover, #place .menu-item:focus-visible { background: color-mix(in srgb, var(--violet) 16%, transparent); outline: none; }
#place .menu-item.is-selected { background: color-mix(in srgb, var(--violet) 14%, transparent); }
#place .menu-copy { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
#place .menu-title { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; line-height: 1.25; color: var(--vscode-foreground); }
#place .menu-sub { font-size: 11.5px; line-height: 1.3; color: var(--vscode-descriptionForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#place .menu-item .check { width: 13px; height: 13px; flex: none; fill: none; stroke: var(--violet); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; opacity: 0; }
#place .menu-item.is-selected .check { opacity: 1; }
#place .menu-badge { display: inline-flex; align-items: center; padding: 0 6px; height: 16px; border-radius: 999px; font-size: 10.5px; font-weight: 600; background: color-mix(in srgb, var(--vscode-foreground) 12%, transparent); color: var(--vscode-foreground); flex: none; }
#place .menu-badge.is-accent { background: color-mix(in srgb, var(--violet) 22%, transparent); color: color-mix(in srgb, var(--violet) 45%, var(--vscode-foreground)); }
#place .menu-badge.is-warn { background: color-mix(in srgb, #d97706 24%, transparent); color: #f59e0b; }
#place select.place { height: 27px; padding: 0 8px; border-radius: 7px; font-size: 12.5px; font-weight: 500; }
@media (prefers-reduced-motion: reduce) { #place .pill, #place .combo-btn, #place .combo-btn .chev, #place .menu-item { transition: none; } }
#agents > #frame { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
#cover { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px; background: var(--vscode-editor-background); color: var(--vscode-descriptionForeground); }
#usage-pop { position: absolute; top: 8px; right: 8px; z-index: 20; width: min(420px, calc(100% - 16px)); max-height: calc(100% - 16px); display: flex; flex-direction: column; border-radius: 10px; border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35)); background: var(--vscode-sideBar-background, var(--vscode-editor-background)); box-shadow: 0 12px 32px rgba(0,0,0,.35); overflow: hidden; }
#usage-pop #aside { flex: 1 1 auto; border-left: 0; max-width: none; padding: 0 12px 12px; }
#usage-pop .aside-bar { background: var(--vscode-sideBar-background, var(--vscode-editor-background)); border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.2)); }
#usage-pop .aside-bar svg { width: 14px; height: 14px; stroke: currentColor; stroke-width: 1.6; fill: none; }
#usage-pop .usage-select { padding: 8px 0 4px; }
#usage-pop .usage-pick { width: 100%; border-radius: 6px; padding: 4px 8px; }
#usage-pop .actions { display: flex; gap: 6px; margin-top: 8px; }
`;

/** The workbench colors that the agents' interface takes over, so its window has the theme of the workbench. */
const THEME_COLORS = [
	'editor.background', 'editor.foreground', 'editor.selectionBackground', 'foreground', 'descriptionForeground', 'focusBorder', 'textLink.foreground',
	'sideBar.background', 'sideBar.foreground', 'panel.border', 'input.border', 'menu.background', 'menu.foreground', 'button.background', 'button.foreground',
	'list.activeSelectionBackground', 'list.activeSelectionForeground', 'editorGroupHeader.tabsBackground', 'tab.activeBackground', 'tab.activeForeground', 'tab.inactiveForeground',
	'terminal.background', 'terminal.foreground', 'terminal.selectionBackground', 'terminalCursor.foreground',
	...['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'].flatMap(name => [`terminal.ansi${name}`, `terminal.ansiBright${name}`])
];

/** The page in the window of its own. The agents' interface is a page from this computer in a frame. */
export function buildAgentsHtml(nonce: string, cspSource: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; frame-src http://127.0.0.1:*;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${nonce}">
:root { --violet: #7c5cfc; }
html, body { height: 100%; margin: 0; padding: 0; }
body { color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); background: var(--vscode-editor-background); }
main { height: 100%; }
[hidden] { display: none !important; }
button { font: inherit; padding: 4px 10px; border: 1px solid transparent; border-radius: 4px; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button:hover { background: var(--vscode-button-hoverBackground); }
button.primary { color: #fff; background: var(--violet); }
button.primary:hover { background: color-mix(in srgb, var(--violet) 88%, #000); }
button.small-btn { padding: 1px 8px; font-size: 11px; }
button:focus-visible, summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
.muted { color: var(--vscode-descriptionForeground); }
.notice { border-left: 3px solid var(--vscode-editorWarning-foreground); padding: 4px 8px; }
#agents .empty { max-width: 620px; margin: 8vh auto 0; }
.spin { display: inline-block; width: 11px; height: 11px; border: 2px solid var(--violet); border-right-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; vertical-align: -1px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
${ASIDE_CSS}${AGENTS_CSS}${PLACES_CSS}</style>
</head>
<body>
<main id="agents"><div id="place"></div><div id="head"></div><div id="frame"><div id="cover" role="status" hidden><span class="spin"></span> Opening CloudForge Agents…</div><aside id="usage-pop" aria-label="Conversation usage and context" hidden><div id="aside"></div></aside></div></main>
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const pane = document.getElementById('frame');
	const place = document.getElementById('place');
	const head = document.getElementById('head');
	const cover = document.getElementById('cover');
	const usagePop = document.getElementById('usage-pop');
	const aside = document.getElementById('aside');
	const names = ${JSON.stringify(THEME_COLORS)};
	let studio = { generation: 0, ready: false }, frame, asked = 0, chartMode = 'added';
	function sizeUsage() {
		for (const node of aside.querySelectorAll('[data-grow]')) { node.style.flexGrow = node.dataset.grow; }
		for (const node of aside.querySelectorAll('[data-wide]')) { node.style.width = node.dataset.wide + '%'; }
		for (const node of aside.querySelectorAll('[data-tall]')) { node.style.height = node.dataset.tall + '%'; }
		for (const node of aside.querySelectorAll('[data-chart]')) { node.setAttribute('aria-pressed', String(node.dataset.chart === chartMode)); }
		for (const node of aside.querySelectorAll('.plot')) { node.hidden = node.dataset.mode !== chartMode; }
	}
	const theme = () => {
		const css = getComputedStyle(document.documentElement), colors = {};
		for (const name of names) {
			const color = css.getPropertyValue('--vscode-' + name.replace(/\\./g, '-')).trim();
			if (color) { colors[name] = color; }
		}
		return { theme: /vscode-(light|high-contrast-light)/.test(document.body.className) ? 'light' : 'dark', colors };
	};
	// The interface needs a moment to load. Until it is there, the window shows this page in the theme of the workbench.
	let covered;
	function uncover() { clearTimeout(covered); covered = undefined; cover.hidden = true; }
	// The agents a person added take part there too, so "@" lists them.
	const tellOwn = () => { if (frame) { frame.node.contentWindow.postMessage({ type: 'cloudforge-agents-own', names: studio.own || [] }, frame.origin); } };
	// One frame per server; a new server needs a new address.
	function frameAgents() {
		if (frame && frame.generation !== (studio.ready ? studio.generation : 0)) { frame.node.remove(); frame = undefined; }
		if (!studio.ready) { uncover(); }
		if (studio.ready && !frame && asked !== studio.generation) {
			asked = studio.generation;
			cover.hidden = false;
			covered = setTimeout(uncover, 15000);
			vscode.postMessage({ type: 'agentsFrame' });
		}
	}
	function openFrame(m) {
		if (!studio.ready || m.generation !== studio.generation || frame) { return; }
		const node = document.createElement('iframe');
		node.title = 'CloudForge Agents';
		node.allow = 'clipboard-read; clipboard-write; local-network-access; microphone';
		const url = new URL(m.url);
		const now = theme();
		url.searchParams.set('theme', now.theme);
		url.searchParams.set('colors', JSON.stringify(now.colors));
		node.src = url.href;
		pane.appendChild(node);
		frame = { node, origin: url.origin, generation: m.generation };
	}
${PLACES_SCRIPT}	const themes = new MutationObserver(() => { if (frame) { frame.node.contentWindow.postMessage({ type: 'cloudforge-agents-theme', ...theme() }, frame.origin); } });
	themes.observe(document.body, { attributes: true, attributeFilter: ['class'] });
	themes.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
	let chosenAgent = '';
	const closeMenus = () => {
		for (const trigger of place.querySelectorAll('[data-drop-trigger]')) { trigger.setAttribute('aria-expanded', 'false'); }
		for (const menu of place.querySelectorAll('.bar-menu')) { menu.hidden = true; }
	};
	const syncAgentSelection = () => {
		const trigger = place.querySelector('[data-agent-pick]');
		if (!trigger) { return; }
		const options = [...place.querySelectorAll('[data-pick-agent]')];
		if (!options.length) { return; }
		const active = options.find(opt => opt.getAttribute('data-pick-agent') === chosenAgent) || options[0];
		const id = active.getAttribute('data-pick-agent') || '';
		const label = active.getAttribute('data-pick-label') || '';
		chosenAgent = id;
		trigger.setAttribute('data-agent-value', id);
		const labelEl = trigger.querySelector('[data-agent-label]');
		if (labelEl) { labelEl.textContent = label; }
		const badgeEl = trigger.querySelector('.agent-badge');
		if (badgeEl) { badgeEl.classList.toggle('is-cf', id === 'opencode2'); }
		const hintEl = place.querySelector('[data-task-agent-hint]');
		if (hintEl) { hintEl.textContent = label; }
		for (const opt of options) {
			const on = opt === active;
			opt.classList.toggle('is-selected', on);
			opt.setAttribute('aria-selected', String(on));
		}
	};
	const pickedAgent = () => {
		const el = place.querySelector('[data-agent-pick]');
		return (el && el.getAttribute('data-agent-value')) || chosenAgent || undefined;
	};
	document.body.addEventListener('change', e => {
		if (!(e.target instanceof HTMLSelectElement)) { return; }
		if (e.target.matches('[data-usage-session]') && e.target.value) {
			vscode.postMessage({ type: 'agentsUsageSession', text: e.target.value });
		}
	});
	window.addEventListener('blur', closeMenus);
	document.addEventListener('pointerdown', e => {
		if (!(e.target instanceof Element) || !e.target.closest('.bar-drop')) { closeMenus(); }
	});
	aside.addEventListener('click', e => {
		const chart = e.target instanceof Element ? e.target.closest('[data-chart]') : null;
		const tile = e.target instanceof Element ? e.target.closest('[data-show]') : null;
		if (chart) { chartMode = chart.getAttribute('data-chart') || 'added'; sizeUsage(); return; }
		if (tile) {
			const row = document.getElementById('context-' + tile.getAttribute('data-show'));
			if (row) { row.open = true; row.scrollIntoView({ block: 'nearest' }); }
		}
	});
	aside.addEventListener('mouseover', e => {
		const bar = e.target instanceof Element ? e.target.closest('.bar') : null;
		const says = aside.querySelector('.says');
		if (says) { says.textContent = bar ? bar.getAttribute('data-says') : says.getAttribute('data-usual'); }
	});
	document.addEventListener('keydown', e => {
		if (e.key === 'Escape') {
			const anyMenu = place.querySelector('.bar-menu:not([hidden])');
			if (anyMenu) { e.preventDefault(); closeMenus(); return; }
			if (!usagePop.hidden) {
				e.preventDefault();
				vscode.postMessage({ type: 'action', action: 'agentsUsageClose' });
			}
		}
	});
	document.body.addEventListener('click', e => {
		if (!(e.target instanceof Element)) { return; }
		const trigger = e.target.closest('[data-drop-trigger]');
		if (trigger) {
			e.preventDefault();
			const wrap = trigger.closest('.bar-drop');
			const menu = wrap && wrap.querySelector('.bar-menu');
			const wasOpen = menu && !menu.hidden;
			closeMenus();
			if (menu && !wasOpen) {
				menu.hidden = false;
				trigger.setAttribute('aria-expanded', 'true');
			}
			return;
		}
		const pick = e.target.closest('[data-pick-agent]');
		if (pick) {
			e.preventDefault();
			chosenAgent = pick.getAttribute('data-pick-agent') || '';
			syncAgentSelection();
			closeMenus();
			return;
		}
		const taskBtn = e.target.closest('[data-run-task]');
		if (taskBtn) {
			e.preventDefault();
			const task = taskBtn.getAttribute('data-run-task');
			closeMenus();
			if (task) { vscode.postMessage({ type: 'agentsTask', text: task, agent: pickedAgent() }); }
			return;
		}
		const target = e.target.closest('[data-action]');
		if (target) { e.preventDefault(); closeMenus(); vscode.postMessage({ type: 'action', action: target.getAttribute('data-action'), agent: pickedAgent() }); }
	});
	window.addEventListener('message', event => {
		const m = event.data;
		if (!m) { return; }
		if (frame && event.source === frame.node.contentWindow) {
			// The page in the frame can say that it is connected, which project was chosen, ask to open a web link, or reveal a resource on the canvas.
			if (event.origin !== frame.origin) { return; }
			if (m.type === 'cloudforge-agents-ready') { uncover(); tellOwn(); vscode.postMessage({ type: 'agentsReady' }); }
			if (m.type === 'cloudforge-agents-place' && typeof m.worktree === 'string') { vscode.postMessage({ type: 'agentsPlace', text: m.worktree }); }
			if (m.type === 'cloudforge-agents-open' && typeof m.url === 'string') { vscode.postMessage({ type: 'agentsOpen', text: m.url }); }
			if (m.type === 'cloudforge-agents-reveal' && typeof m.address === 'string') { vscode.postMessage({ type: 'agentsReveal', text: m.address }); }
			if (m.type === 'cloudforge-agents-create' && (m.kind === 'architecture' || m.kind === 'project')) { vscode.postMessage({ type: 'agentsCreate', text: m.kind }); }
			return;
		}
		if (m.type === 'agentsFrame') { openFrame(m); return; }
		if (m.type !== 'agents') { return; }
		if (m.place !== studio.place) { place.innerHTML = m.place; syncAgentSelection(); }
		if (m.html !== studio.html) {
			const held = head.contains(document.activeElement) ? document.activeElement.getAttribute('data-action') : null;
			head.innerHTML = m.html;
			if (held) { (head.querySelector('[data-action="' + held + '"]') || head.querySelector('button'))?.focus(); }
		}
		if (m.usage !== studio.usage) {
			usagePop.hidden = !m.usage;
			if (m.usage) {
				const open = new Set([...aside.querySelectorAll('details[id][open]')].map(node => node.id));
				aside.innerHTML = m.usage;
				for (const node of aside.querySelectorAll('details[id]')) { node.open = open.has(node.id); }
				sizeUsage();
			} else {
				aside.innerHTML = '';
			}
		}
		studio = m;
		frameAgents();
		tellOwn();
	});
	vscode.postMessage({ type: 'agentsHello' });
}());
</script>
</body>
</html>`;
}
