/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Center sidebar page (rocket in the activity bar). No `vscode` import, so tests load it. List-first, as the Stage 13 design asks:
 * readiness, the reviewed plan (action summary + filterable operations), live resource progress
 * and run history. No second topology. Every service or account string is escaped before it
 * reaches the page; the page only posts action names back.
 */

import { ACTION_LABEL, canPlan, describeRunState, formatDuration, groupChanges, isDestructive, planCheck, progressCounts, reviewGate, runStats, secondsLeft, type DeploymentCenterState, type RunRecord } from './deploymentCenterModel.ts';
import { describeTargets } from './deployment.ts';
import { deploySteps } from './deployPlanModel.ts';

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character] ?? character);
}

function ago(ms: number, now: number): string {
	const diff = now - ms;
	if (diff < 60_000) { return 'just now'; }
	if (diff < 3_600_000) { return `${Math.floor(diff / 60_000)} min ago`; }
	if (diff < 86_400_000) { return `${Math.floor(diff / 3_600_000)} h ago`; }
	return new Date(ms).toLocaleDateString();
}

/** Authored 16px icons (one 1.5px stroke family) instead of text glyphs. */
const CHECK_ICON = {
	ok: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.2 8.2l1.9 1.9 3.7-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
	warn: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.9l6.3 11.2H1.7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.3v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.3" r=".85" fill="currentColor"/></svg>',
	block: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
} as const;

function section(title: string, body: string, options: { open?: boolean; count?: number; className?: string } = {}): string {
	return `<details${options.className ? ` class="${options.className}"` : ''}${options.open === false ? '' : ' open'}><summary>${escapeHtml(title)}${options.count !== undefined ? `<span class="count">${options.count}</span>` : ''}</summary>${body}</details>`;
}

function runRow(run: RunRecord, now: number): string {
	const counts = run.kind === 'destroy' ? `${run.remove} destroyed` : `+${run.add} ~${run.change} −${run.remove}`;
	return `<li class="run"><span class="state ${escapeHtml(run.state)}" aria-hidden="true"></span><span class="run-main"><span class="run-title">${escapeHtml(describeRunState(run.state, run.kind))}</span><span class="note">${escapeHtml(run.architectureName)} · ${escapeHtml(counts)} · ${escapeHtml(formatDuration(run.durationMs))}${run.errors ? ` · ${run.errors} error${run.errors === 1 ? '' : 's'}` : ''}</span>${run.target ? `<span class="note">${escapeHtml(run.target)}</span>` : ''}</span><span class="when" title="${escapeHtml(new Date(run.startedAt).toLocaleString())}">${escapeHtml(ago(run.startedAt, now))}</span></li>`;
}

function stepBar(state: DeploymentCenterState): string {
	if (state.phase === 'idle') { return ''; }
	const steps = deploySteps(state.phase, state.progress, state.finished);
	return `<ol class="steps" aria-label="Deployment steps">${steps.map(step => `<li class="step ${step.state}"${step.state === 'current' ? ' aria-current="step"' : ''}><span class="dot" aria-hidden="true"></span><span class="step-label">${escapeHtml(step.label)}</span><span class="sr">${step.state === 'done' ? ' (done)' : step.state === 'failed' ? ' (failed)' : step.state === 'current' ? ' (now)' : ''}</span></li>`).join('')}</ol>`;
}

const GRAPH_BUTTON = '<button type="button" class="link" data-action="graph" title="Open the changed resources, stages and activity in an editor tab">Open Deployment Studio</button>';

export function buildDeploymentCenterHtml(state: DeploymentCenterState, nonce: string, cspSource: string): string {
	const checks = state.checks.map(check => `<li class="check ${check.tone}"><span class="glyph">${CHECK_ICON[check.tone]}</span><span class="sr">${check.tone === 'ok' ? 'Ready: ' : check.tone === 'warn' ? 'Note: ' : 'Blocked: '}</span><span><span class="check-label">${escapeHtml(check.label)}</span>${check.detail ? `<span class="note">${escapeHtml(check.detail)}</span>` : ''}</span></li>`).join('');
	const busy = state.phase === 'planning' || state.phase === 'confirming' || state.phase === 'running';
	const ready = canPlan(state.checks);
	let body = stepBar(state) + section('Target', `<ul class="checks" aria-label="Readiness">${checks}</ul>`, { open: true });

	const reviewed = state.reviewed;
	if (state.phase === 'planning') {
		body += `<p class="status" role="status"><span class="spinner" aria-hidden="true"></span>Planning: running a refresh plan with locking…</p>`;
	}
	if (reviewed && (state.phase === 'planned' || state.phase === 'confirming')) {
		const plan = reviewed.plan;
		const left = secondsLeft(reviewed, state.now);
		const groups = groupChanges(plan);
		const destructive = isDestructive(plan);
		const tiles = [
			['create', plan.summary.create], ['update', plan.summary.update], ['replace', plan.summary.replace], ['delete', plan.summary.delete],
		] as const;
		const summary = `<div class="tiles" role="group" aria-label="Plan summary">${tiles.map(([action, count]) => `<button type="button" class="tile ${action}${count ? '' : ' zero'}" data-filter="${action}" aria-pressed="false" title="Show only ${ACTION_LABEL[action].toLowerCase()}"><span class="n">${count}</span><span class="k">${ACTION_LABEL[action]}</span></button>`).join('')}</div>`;
		const identityChanges = plan.changes.filter(change => /(?:^|\.)(?:azuread_|azurerm_(?:role_|user_assigned_identity|federated_identity)|aws_iam_|google_(?:service_account|project_iam|iam_))/.test(change.address));
		const identityNote = identityChanges.length ? `<p class="note">Identity and access · ${identityChanges.length} operations. Check changes to principals, trust and permission scope before approval.</p>` : '';
		const meta = identityNote + `<p class="note">${escapeHtml(`${plan.engine} ${plan.engineVersion}`.trim())} · ${escapeHtml(describeTargets(plan.targets))}${plan.planDigest ? ` · plan <span class="mono">${escapeHtml(plan.planDigest.slice(0, 12))}</span>` : ''}</p>`;
		const acked = new Set(state.acknowledged ?? []);
		const gate = reviewGate(plan, acked);
		const impactOf = new Map((state.impact ?? []).map(i => [i.address, i]));
		const riskyRow = (address: string) => {
			const impact = impactOf.get(address);
			const on = acked.has(address);
			const deps = impact?.dependents.length ? `${impact.dependents.length} resource${impact.dependents.length === 1 ? '' : 's'} in the design depend${impact.dependents.length === 1 ? 's' : ''} on it${impact.untouched.length ? `, ${impact.untouched.length} not in this plan` : ''}` : impact ? 'Nothing in the design depends on it' : '';
			return `<div class="review"><button type="button" class="ack${on ? ' on' : ''}" data-ack="${escapeHtml(address)}" aria-pressed="${on}" title="${on ? 'Marked reviewed' : 'Mark as reviewed'}">${on ? CHECK_ICON.ok : '<span class="box" aria-hidden="true"></span>'}${on ? 'Reviewed' : 'Mark reviewed'}</button>${deps ? `<span class="note" title="${escapeHtml(impact!.dependents.join(', '))}">${escapeHtml(deps)}</span>` : ''}</div>`;
		};
		const ops = groups.length
			? `<input type="search" id="filter" placeholder="Filter resources" aria-label="Filter planned resources"><ul class="ops" id="ops">${groups.map(group => group.addresses.map(address => `<li data-action="${group.action}" data-search="${escapeHtml(address.toLowerCase())}"${gate.total && (group.action === 'replace' || group.action === 'delete') ? ' class="risky"' : ''}><span class="mark ${group.action}">${escapeHtml(group.label)}</span><span class="mono addr" title="${escapeHtml(address)}">${escapeHtml(address)}</span>${gate.total && (group.action === 'replace' || group.action === 'delete') ? riskyRow(address) : ''}</li>`).join('')).join('')}</ul><p class="note" id="no-ops" hidden>No resources match.</p>`
			: '<p class="note">The service listed no resource operations.</p>';
		const check = planCheck(plan);
		const listedTotal = check.listed.create + check.listed.update + check.listed.replace + check.listed.delete;
		const checkLine = `<p class="check-line ${check.matches ? 'ok' : 'warn'}">${check.matches ? CHECK_ICON.ok : CHECK_ICON.warn}<span>${check.matches ? `${listedTotal} change${listedTotal === 1 ? '' : 's'} listed, matching the engine's summary` : `The list has ${listedTotal} changes but the engine's summary counts ${check.summary.create + check.summary.update + check.summary.replace + check.summary.delete}. Open the log before you deploy.`}</span></p>`;
		const cost = state.cost;
		const fmt = (n: number, c: string) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n); } catch { return `${n.toFixed(2)} ${c}`; } };
		const signed = (amount: number) => (amount > 0 ? '+' : amount < 0 ? '−' : '±') + fmt(Math.abs(amount), cost?.currency ?? 'USD');
		const deltaLine = cost?.delta ? `<p class="cost-line"><span class="k">Cost change</span><span><b>${escapeHtml(signed(cost.delta.monthly))}/mo</b> since the last deploy${cost.delta.unknown ? ` <span class="warn-text">+ ${cost.delta.unknown} not estimated</span>` : ''}</span></p>` : '';
		const costLine = deltaLine + (cost && (cost.creates.count || cost.destroys) ? `<p class="cost-line"><span class="k">List price</span><span>${cost.creates.count ? `<b>+${escapeHtml(fmt(cost.creates.monthly, cost.currency))}/mo</b> for what this creates${cost.creates.unpriced ? ` <span class="warn-text">+ ${cost.creates.unpriced} not estimated</span>` : ''}` : ''}${cost.destroys ? `${cost.creates.count ? ' · ' : ''}${cost.destroys} destroyed${cost.delta ? '' : ' (not priced)'}` : ''}</span></p>` : '');
		const gateLine = gate.total ? `<p class="gate ${gate.pending.length ? 'pending' : 'done'}" role="status"><span class="gate-bar" aria-hidden="true"><span style="width:${Math.round(gate.reviewed / gate.total * 100)}%"></span></span>${gate.pending.length ? `Review ${gate.pending.length} replaced or destroyed resource${gate.pending.length === 1 ? '' : 's'} before you deploy` : 'Every replaced or destroyed resource is reviewed'}<span class="note">${gate.reviewed} of ${gate.total}</span></p>` : '';
		const diags = plan.diagnostics.length ? `<ul class="diags">${plan.diagnostics.map(d => `<li class="${escapeHtml(d.severity)}">${d.address ? `<span class="mono">${escapeHtml(d.address)}</span> ` : ''}${escapeHtml(d.summary)}</li>`).join('')}</ul>` : '';
		body += section(plan.destroy ? 'Destroy plan' : 'Reviewed plan', `${summary}${checkLine}${costLine}${meta}${GRAPH_BUTTON}${gateLine}${destructive ? `<p class="callout" role="note"><strong>${plan.destroy ? 'This removes every resource in the state.' : 'This plan destroys or replaces resources.'}</strong> Check the list before you continue.</p>` : ''}${left !== undefined ? `<p class="note" id="expiry" data-deadline="${reviewed.preparedAt + (plan.expiresInSeconds ?? 0) * 1000}">Plan valid for ${Math.floor(left / 60)} min ${String(left % 60).padStart(2, '0')} s</p>` : ''}${ops}${diags}`, { count: plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read').length, className: 'grow' });
	}
	if (state.progress && (state.phase === 'running' || state.phase === 'finished')) {
		const progress = state.progress;
		const counts = progressCounts(progress);
		const rows = [...progress.resources].sort((a, b) => (a.status === 'running' ? 0 : a.status === 'errored' ? 1 : 2) - (b.status === 'running' ? 0 : b.status === 'errored' ? 1 : 2));
		body += section(state.phase === 'running' ? (progress.destroy ? 'Destroying' : 'Deploying') : 'Last run', `${GRAPH_BUTTON}<p class="status" role="status">${state.phase === 'running' ? '<span class="spinner" aria-hidden="true"></span>' : ''}${escapeHtml(formatDuration(progress.durationMs))} · ${counts.complete} done${counts.running ? ` · ${counts.running} in progress` : ''}${counts.errored ? ` · <strong class="err">${counts.errored} failed</strong>` : ''}</p>${state.phase === 'running' ? '<p class="note">Keep this window open. CloudForge never retries an apply on its own.</p>' : ''}${rows.length ? `<ul class="ops">${rows.map(r => `<li><span class="mark st-${escapeHtml(r.status)}">${escapeHtml(r.status === 'complete' ? 'Done' : r.status === 'errored' ? 'Failed' : 'Running')}</span><span class="mono addr" title="${escapeHtml(r.address)}">${escapeHtml(r.address)}</span></li>`).join('')}</ul>` : ''}${progress.outputs.length ? `<p class="note">Outputs (values stay in local state): ${escapeHtml(progress.outputs.map(o => o.sensitive ? `${o.name} (sensitive)` : o.name).join(', '))}</p>` : ''}${progress.diagnostics.length ? `<ul class="diags">${progress.diagnostics.map(d => `<li class="${escapeHtml(d.severity)}">${d.address ? `<span class="mono">${escapeHtml(d.address)}</span> ` : ''}${escapeHtml(d.summary)}</li>`).join('')}</ul>` : ''}`, { className: 'grow' });
	}
	if (state.finished && state.phase === 'finished') {
		const run = state.finished;
		const tone = run.state === 'succeeded' ? 'ok' : 'bad';
		body = `<div class="result ${tone}" role="status"><strong>${escapeHtml(describeRunState(run.state, run.kind))}</strong><span class="note">${run.state === 'succeeded' ? 'Plan again any time to check the cloud still matches.' : run.state === 'lost' ? 'CloudForge lost track of the run. Check the cloud and plan again before retrying.' : 'Some resources may have changed. Plan again before retrying.'}</span></div>` + body;
	}
	if (state.notice) {
		body += `<p class="notice ${state.notice.tone}" role="${state.notice.tone === 'error' ? 'alert' : 'status'}">${escapeHtml(state.notice.text)}</p>`;
	}
	const history = state.history.filter(run => !state.architectureId || run.architectureId === state.architectureId);
	const stats = runStats(history);
	const statsLine = stats.runs ? `<div class="stats" role="group" aria-label="Recent runs"><span><b>${stats.succeeded}</b> succeeded</span><span><b class="${stats.failed ? 'err' : ''}">${stats.failed}</b> failed</span>${stats.cancelled ? `<span><b>${stats.cancelled}</b> discarded</span>` : ''}${stats.medianMs !== undefined ? `<span title="Median time of successful runs"><b>${escapeHtml(formatDuration(stats.medianMs))}</b> typical</span>` : ''}</div>${stats.lastSuccessAt ? `<p class="note">Last success ${escapeHtml(ago(stats.lastSuccessAt, state.now))}${stats.runs > 1 ? ` · newest ${stats.runs} runs` : ''}</p>` : ''}` : '';
	body += section('Run history', history.length ? `${statsLine}<ul class="runs">${history.map(run => runRow(run, state.now)).join('')}</ul>` : '<p class="note">No deployments from this project yet.</p>', { open: history.length > 0, count: history.length || undefined });
	body += section('Danger zone', `<p class="note">Destroy plans the removal of everything in this architecture's local state. You review the list, then confirm in a native dialog that names the account.</p><button type="button" class="danger" data-action="planDestroy"${ready && !busy ? '' : ' disabled'}>Plan destroy…</button>`, { open: false, className: 'danger-zone' });

	let footer: string;
	if (reviewed && state.phase === 'planned') {
		const pending = reviewGate(reviewed.plan, new Set(state.acknowledged ?? [])).pending.length;
		footer = `<button type="button" class="${reviewed.plan.destroy ? 'danger' : 'primary'}" data-action="confirm"${pending ? ` disabled title="Mark each replaced or destroyed resource as reviewed first"` : ''}>${reviewed.plan.destroy ? 'Destroy…' : pending ? `Review ${pending} more to deploy` : 'Deploy…'}</button><button type="button" class="secondary" data-action="discard">Discard plan</button>`;
	} else if (state.phase === 'confirming') {
		footer = '<button type="button" class="primary" disabled>Waiting for your confirmation…</button>';
	} else if (state.phase === 'running') {
		footer = `<button type="button" class="primary" disabled>${state.progress?.destroy ? 'Destroying…' : 'Deploying…'}</button><button type="button" class="secondary" data-action="log">Open log</button>`;
	} else {
		footer = `<button type="button" class="primary" data-action="plan"${ready && !busy ? '' : ' disabled'} title="Run a plan you can review before anything changes">${state.phase === 'planning' ? 'Planning…' : 'Plan deployment'}</button><button type="button" class="secondary" data-action="log">Open log</button>`;
	}

	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
:root { --gap: 8px; --create: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); --update: var(--vscode-gitDecoration-modifiedResourceForeground, #d29922); --delete: var(--vscode-gitDecoration-deletedResourceForeground, #f85149); --replace: var(--vscode-charts-orange, #db6d28); }
html, body { height: 100%; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; font: var(--vscode-font-size)/1.45 var(--vscode-font-family); color: var(--vscode-foreground); display: flex; flex-direction: column; }
main { flex: 1; overflow: auto; padding: 4px 12px 12px; }
footer { display: flex; gap: var(--gap); padding: 10px 12px; border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border)); background: var(--vscode-sideBar-background); }
details { border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); padding: 6px 0; }
summary { cursor: pointer; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-sideBarTitle-foreground, var(--vscode-foreground)); padding: 4px 0; list-style-position: inside; }
summary:focus-visible, button:focus-visible, input:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.count { margin-left: 6px; padding: 0 6px; border-radius: 9px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-weight: 500; }
ul { list-style: none; margin: 4px 0; padding: 0; }
.note { display: block; color: var(--vscode-descriptionForeground); font-size: 12px; margin: 2px 0; }
.mono { font-family: var(--vscode-editor-font-family); font-size: 12px; }
.checks li { display: flex; gap: 8px; align-items: flex-start; padding: 3px 0; }
.glyph { flex: none; width: 16px; height: 16px; margin-top: 2px; display: inline-flex; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.check.ok .glyph { color: var(--create); } .check.warn .glyph { color: var(--update); } .check.block .glyph { color: var(--delete); }
.check-label { display: block; }
.steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 2px 0 10px; padding: 0; list-style: none; }
.step { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--vscode-descriptionForeground); min-width: 0; }
.step .dot { height: 3px; border-radius: 2px; background: var(--vscode-panel-border); }
.step.done .dot { background: var(--create); }
.step.current .dot { background: var(--vscode-progressBar-background); }
.step.failed .dot { background: var(--delete); }
.step.current .step-label, .step.done .step-label { color: var(--vscode-foreground); }
.step.failed .step-label { color: var(--vscode-errorForeground); }
.step-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.link { display: inline-block; margin: 2px 0 6px; padding: 0; border: 0; background: none; color: var(--vscode-textLink-foreground); cursor: pointer; }
button.link:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 6px 0; }
.tile { display: flex; flex-direction: column; align-items: flex-start; gap: 0; padding: 6px 8px; border: 1px solid var(--vscode-panel-border); border-radius: 4px; background: transparent; color: inherit; cursor: pointer; text-align: left; }
.tile .n { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tile .k { font-size: 11px; color: var(--vscode-descriptionForeground); }
.tile.create .n { color: var(--create); } .tile.update .n { color: var(--update); } .tile.replace .n { color: var(--replace); } .tile.delete .n { color: var(--delete); }
.tile.zero .n { color: var(--vscode-disabledForeground); }
.tile[aria-pressed="true"] { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
input[type=search] { width: 100%; box-sizing: border-box; margin: 6px 0; padding: 4px 6px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; }
.ops li { display: flex; gap: 8px; align-items: baseline; padding: 2px 0; min-width: 0; }
.addr { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.mark { flex: none; width: 58px; font-size: 11px; font-weight: 600; }
.mark.create, .mark.st-complete { color: var(--create); } .mark.update { color: var(--update); } .mark.replace { color: var(--replace); } .mark.delete, .mark.st-errored { color: var(--delete); } .mark.read, .mark.noOp { color: var(--vscode-descriptionForeground); } .mark.st-running { color: var(--vscode-progressBar-background); }
.callout { padding: 6px 8px; margin: 6px 0; border-radius: 4px; border: 1px solid color-mix(in srgb, var(--update) 45%, transparent); background: color-mix(in srgb, var(--update) 10%, transparent); }
.result { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; margin: 8px 0 4px; border-radius: 4px; border: 1px solid; }
.result.ok { border-color: color-mix(in srgb, var(--create) 45%, transparent); background: color-mix(in srgb, var(--create) 10%, transparent); }
.result.bad { border-color: color-mix(in srgb, var(--delete) 45%, transparent); background: color-mix(in srgb, var(--delete) 10%, transparent); }
body, .tile .n, .when, .status { font-variant-numeric: tabular-nums; }
::selection { background: var(--vscode-editor-selectionBackground); }
.status { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
.err { color: var(--delete); }
.spinner { width: 12px; height: 12px; border: 2px solid var(--vscode-progressBar-background); border-right-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
.diags li { padding: 2px 0; font-size: 12px; } .diags li.error { color: var(--vscode-errorForeground); } .diags li.warning { color: var(--update); }
.notice { margin: 8px 0; font-size: 12px; } .notice.error { color: var(--vscode-errorForeground); } .notice.warn { color: var(--update); }
.runs .run { display: flex; gap: 8px; align-items: flex-start; padding: 4px 0; }
.run-main { flex: 1; min-width: 0; } .run-title { display: block; }
.state { flex: none; width: 8px; height: 8px; margin-top: 6px; border-radius: 50%; background: var(--vscode-descriptionForeground); }
.state.succeeded { background: var(--create); } .state.failed, .state.lost { background: var(--delete); } .state.interrupted { background: var(--update); }
.when { flex: none; color: var(--vscode-descriptionForeground); font-size: 11px; }
button { font: inherit; border-radius: 2px; padding: 4px 12px; cursor: pointer; border: 1px solid transparent; }
button:disabled { opacity: .5; cursor: default; }
footer button.primary, footer button.danger { flex: 1; }
.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
.danger { background: transparent; color: var(--delete); border-color: var(--delete); }
footer .danger { background: var(--delete); color: var(--vscode-button-foreground, #fff); }
.danger-zone summary { color: var(--delete); }
.check-line { display: flex; gap: 6px; align-items: flex-start; margin: 4px 0; font-size: 12px; }
.check-line svg { flex: none; margin-top: 1px; } .check-line.ok svg { color: var(--create); } .check-line.warn { color: var(--update); }
.cost-line { display: flex; gap: 8px; margin: 4px 0; font-size: 12px; } .cost-line .k { color: var(--vscode-descriptionForeground); flex: none; }
.warn-text { color: var(--update); }
.gate { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; align-items: center; margin: 8px 0; padding: 8px 10px; border-radius: 6px; font-size: 12px; border: 1px solid color-mix(in srgb, var(--replace) 45%, transparent); background: color-mix(in srgb, var(--replace) 8%, transparent); }
.gate.done { border-color: color-mix(in srgb, var(--create) 45%, transparent); background: color-mix(in srgb, var(--create) 8%, transparent); }
.gate .note { margin: 0; }
.gate-bar { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--vscode-panel-border); overflow: hidden; }
.gate-bar span { display: block; height: 100%; background: var(--replace); } .gate.done .gate-bar span { background: var(--create); }
.ops li.risky { flex-wrap: wrap; padding: 6px 0; border-top: 1px solid var(--vscode-panel-border); }
.ops li.risky + li:not(.risky) { border-top: 1px solid var(--vscode-panel-border); }
.review { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding-left: 66px; }
.ack { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; font-size: 11px; border-radius: 10px; border: 1px solid var(--vscode-panel-border); background: transparent; color: inherit; }
.ack .box { width: 10px; height: 10px; border: 1.5px solid currentColor; border-radius: 2px; }
.ack.on { color: var(--create); border-color: color-mix(in srgb, var(--create) 50%, transparent); }
.ack svg { width: 12px; height: 12px; }
.stats { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 4px 0 2px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.stats b { color: var(--vscode-foreground); font-variant-numeric: tabular-nums; } .stats b.err { color: var(--delete); }
</style></head><body>
<main>${body}</main>
<footer>${footer}</footer>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', event => {
	const ack = event.target.closest('[data-ack]');
	if (ack) { vscode.postMessage({ type: 'ack', value: ack.dataset.ack, on: ack.getAttribute('aria-pressed') !== 'true' }); return; }
	const target = event.target.closest('[data-action]');
	if (target && !target.disabled) { vscode.postMessage({ type: target.dataset.action }); }
	const tile = event.target.closest('[data-filter]');
	if (tile) { const on = tile.getAttribute('aria-pressed') !== 'true'; document.querySelectorAll('[data-filter]').forEach(t => t.setAttribute('aria-pressed', 'false')); tile.setAttribute('aria-pressed', String(on)); applyFilter(); }
});
const filter = document.getElementById('filter');
function applyFilter() {
	const q = (filter && filter.value || '').trim().toLowerCase();
	const pressed = document.querySelector('[data-filter][aria-pressed="true"]');
	const action = pressed ? pressed.dataset.filter : '';
	let shown = 0;
	document.querySelectorAll('#ops li').forEach(li => { const ok = (!q || li.dataset.search.includes(q)) && (!action || li.dataset.action === action); li.hidden = !ok; if (ok) { shown++; } });
	const none = document.getElementById('no-ops'); if (none) { none.hidden = shown > 0; }
}
if (filter) { filter.addEventListener('input', applyFilter); }
const expiry = document.getElementById('expiry');
if (expiry) {
	const deadline = Number(expiry.dataset.deadline);
	const tick = () => { const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000)); expiry.textContent = left ? 'Plan valid for ' + Math.floor(left / 60) + ' min ' + String(left % 60).padStart(2, '0') + ' s' : 'Plan expired. Plan again before you deploy.'; if (left) { setTimeout(tick, 1000); } };
	tick();
}
</script></body></html>`;
}

