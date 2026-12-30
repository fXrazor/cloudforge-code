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

import { ACTION_LABEL, applyLockNotice, canPlan, describeRunState, formatDuration, groupChanges, groupTargetDestinations, isDestructive, planCheck, progressCounts, reviewGate, secondsLeft, ungroupedTargetBlockers, type CoordinatorCenterState, type DeploymentCenterState, type RunRecord, type TargetConfigGroup } from './deploymentCenterModel.ts';
import { hasNewerWorkspaceEdits, isCoordinatorBatchActive, isCoordinatorBatchTerminal, isCoordinatorRunActive, isCoordinatorRunTerminal, type CoordinatorBatchStatus, type CoordinatorBatchSummary, type CoordinatorEvent, type CoordinatorOperation, type CoordinatorOperationStatus, type CoordinatorRunSnapshot, type CoordinatorRunStatus } from './coordinatorClient.ts';
import { describeTargets, isStateSummaryBlocked, type DeploymentInputSummary, type StateSummary, type TargetBlocker, type TargetVerification } from './deployment.ts';
import { checkLines } from './planChecks.ts';
import { deploySteps } from './deployPlanModel.ts';
import { deployedText, environmentOfVarFile, isEnvironmentUndecided } from './environmentState.ts';

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character] ?? character);
}

/** A resource address, file or state name that may break after a dot, slash or underscore instead of being cut off. */
function breakable(value: string): string {
	return escapeHtml(value).replace(/[._/]/g, '$&<wbr>');
}

/** 'awaitingApproval' as 'Awaiting approval'. */
function words(status: string): string {
	const text = status.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
	return text.charAt(0).toUpperCase() + text.slice(1);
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

function section(title: string, body: string, options: { open?: boolean; count?: number; className?: string; keep?: string } = {}): string {
	return `<details${options.keep ? ` data-keep="${options.keep}"` : ''}${options.className ? ` class="${options.className}"` : ''}${options.open === false ? '' : ' open'}><summary>${escapeHtml(title)}${options.count !== undefined ? `<span class="count">${options.count}</span>` : ''}</summary>${body}</details>`;
}

function stepBar(state: DeploymentCenterState): string {
	if (state.phase === 'idle') { return ''; }
	const steps = deploySteps(state.phase, state.progress, state.finished);
	return `<ol class="steps" aria-label="Deployment steps">${steps.map(step => `<li class="step ${step.state}"${step.state === 'current' ? ' aria-current="step"' : ''}><span class="dot" aria-hidden="true"></span><span class="step-label">${escapeHtml(step.label)}</span><span class="sr">${step.state === 'done' ? ' (done)' : step.state === 'failed' ? ' (failed)' : step.state === 'current' ? ' (now)' : ''}</span></li>`).join('')}</ol>`;
}

const GRAPH_BUTTON = '<button type="button" class="link" data-action="graph" title="Open the changed resources, stages and activity in an editor tab">Open Deployment Studio</button>';

function formatGroupOperations(group: TargetConfigGroup): string | undefined {
	if (group.operations) {
		const o = group.operations;
		return `+${o.create} ~${o.update} ±${o.replace} −${o.delete}${o.read ? ` · ${o.read} read` : ''}`;
	}
	if (group.operationCount !== undefined && group.operationCount > 0) {
		return `${group.operationCount} change${group.operationCount === 1 ? '' : 's'}`;
	}
	return undefined;
}

function blockerActionsHtml(blocker: TargetBlocker, rowId: string, fallbackProvider?: 'azure' | 'aws' | 'google'): string {
	const buttons: string[] = [];
	if (blocker.sourceFile) {
		const lineAttr = blocker.sourceLine ? ` data-line="${blocker.sourceLine}"` : '';
		const locLabel = blocker.sourceLine ? `${blocker.sourceFile}:${blocker.sourceLine}` : blocker.sourceFile;
		buttons.push(`<button type="button" class="inline-btn" data-action="openFile" data-file="${escapeHtml(blocker.sourceFile)}"${lineAttr} data-row-id="${escapeHtml(rowId)}" aria-label="Open file ${escapeHtml(locLabel)}">Open file</button>`);
	}
	const provider = blocker.provider === 'azure' || blocker.provider === 'azurerm' || blocker.provider === 'azapi' || blocker.provider === 'azuread'
		? 'azure'
		: blocker.provider === 'aws' || blocker.provider === 'awscc'
			? 'aws'
			: blocker.provider === 'google' || blocker.provider === 'google-beta'
				? 'google'
				: fallbackProvider;
	const linkRelated = blocker.code === 'missingLink' || blocker.code === 'targetMismatch' || blocker.code === 'linkStoreUnavailable' || blocker.code === 'identityInputConflict';
	if (provider || linkRelated) {
		const providerAttr = provider ? ` data-provider="${provider}"` : '';
		buttons.push(`<button type="button" class="inline-btn" data-action="openCloudAccounts"${providerAttr} data-row-id="${escapeHtml(rowId)}" aria-label="Open Cloud Accounts${provider ? ` for ${provider}` : ''}">Cloud accounts</button>`);
	}
	return buttons.length ? `<div class="row-actions">${buttons.join('')}</div>` : '';
}

function stateBadgeFor(summary: StateSummary): { readonly label: string; readonly className: 'verified' | 'local' | 'warn' | 'unresolved' } {
	if (isEnvironmentUndecided(summary)) { return { label: 'Asks when you plan', className: 'warn' }; }
	if (isStateSummaryBlocked(summary)) {
		if (summary.ownershipStatus === 'reconciliationRequired') { return { label: 'Needs a check', className: 'unresolved' }; }
		if (summary.ownershipStatus === 'conflict') { return { label: 'Other owner', className: 'unresolved' }; }
		if (summary.ownershipStatus === 'unattributed') { return { label: 'Unknown owner', className: 'unresolved' }; }
		return { label: 'Cannot be used', className: 'unresolved' };
	}
	if (summary.ownershipStatus === 'owned') {
		return { label: 'In use', className: 'local' };
	}
	return { label: 'New', className: 'local' };
}

function stateSummaryHtml(stateSummary: StateSummary | undefined, engineLabel: string | undefined): string {
	if (!stateSummary) {
		return '';
	}
	const badge = stateBadgeFor(stateSummary);
	const details = [`<dt>File</dt><dd class="mono">${breakable(stateSummary.stateLabel)}</dd>`];
	if (engineLabel) {
		details.push(`<dt>Engine</dt><dd>${escapeHtml(engineLabel)}</dd>`);
	}
	// The first blocker is already the explanation of the state check above the rows.
	const blockersHtml = stateSummary.blockers.length > 1
		? `<ul class="blockers">${stateSummary.blockers.slice(1).map(b => `<li class="blocker"><span class="blocker-msg">${escapeHtml(b.message)}</span></li>`).join('')}</ul>`
		: '';
	return `<div class="target-card"><span class="target-head"><span class="target-name">State</span><span class="badge ${badge.className}">${escapeHtml(badge.label)}</span></span><dl class="target-dl">${details.join('')}</dl>${blockersHtml}</div>`;
}

function targetRowsHtml(
	verification: TargetVerification | undefined,
	inputSummary: DeploymentInputSummary | undefined,
	selectedVarFile: string | undefined,
	stateSummary: StateSummary | undefined,
	engineLabel: string | undefined,
): string {
	const stateBlock = stateSummaryHtml(stateSummary, engineLabel);
	if (!verification) {
		return stateBlock ? `<div class="target-summary">${stateBlock}</div>` : '';
	}
	const groups = groupTargetDestinations(verification);
	const ungrouped = ungroupedTargetBlockers(verification, groups);
	const workspaceName = (stateSummary?.workspace && stateSummary.workspace !== 'unresolved' ? stateSummary.workspace : undefined)
		?? inputSummary?.environment
		?? 'default';
	const chosenFile = inputSummary?.selectedFile ?? selectedVarFile;
	const autoFiles = inputSummary?.autoFiles ?? [];
	const rows = groups.map(group => {
		const badgeClass = group.status === 'verified' ? 'verified' : group.status === 'localOnly' ? 'local' : 'unresolved';
		const opText = formatGroupOperations(group);
		const summaryBits = [
			group.accountLabel,
			group.locations.length ? group.locations.join(', ') : undefined,
			opText,
		].filter(Boolean).join(' · ');
		const openAttr = group.status === 'unresolved' ? ' open' : '';
		const details: string[] = [];
		details.push(`<dt>Provider</dt><dd>${escapeHtml(group.alias ? `Alias ${group.alias}` : 'Default')}${group.directoryOnly ? ', directory only' : ''}</dd>`);
		if (group.accountLabel || group.directoryOrRole) {
			const accountText = [group.accountLabel, group.directoryOrRole].filter(Boolean).join(' · ');
			details.push(`<dt>Account</dt><dd>${escapeHtml(accountText)}</dd>`);
		}
		if (group.locations.length) {
			details.push(`<dt>Regions</dt><dd>${escapeHtml(group.locations.join(', '))}</dd>`);
		}
		if (opText) {
			details.push(`<dt>Changes</dt><dd>${escapeHtml(opText)}</dd>`);
		}
		details.push(`<dt>Environment</dt><dd>${escapeHtml(workspaceName)}</dd>`);
		if (chosenFile || autoFiles.length) {
			const parts = [chosenFile, ...autoFiles].filter(file => file !== undefined);
			details.push(`<dt>Values from</dt><dd>${breakable(parts.join(', '))}</dd>`);
		}
		const rowButtons: string[] = [];
		if (group.sourceFile) {
			const lineAttr = group.sourceLine ? ` data-line="${group.sourceLine}"` : '';
			const locLabel = group.sourceLine ? `${group.sourceFile}:${group.sourceLine}` : group.sourceFile;
			rowButtons.push(`<button type="button" class="inline-btn" data-action="openFile" data-file="${escapeHtml(group.sourceFile)}"${lineAttr} data-row-id="${escapeHtml(group.rowId)}" aria-label="Open file ${escapeHtml(locLabel)}">Open file</button>`);
		}
		if (group.cloudAccountProvider) {
			rowButtons.push(`<button type="button" class="inline-btn" data-action="openCloudAccounts" data-provider="${group.cloudAccountProvider}" data-row-id="${escapeHtml(group.rowId)}" aria-label="Open Cloud Accounts for ${group.cloudAccountProvider}">Cloud accounts</button>`);
		}
		const blockersHtml = group.blockers.length
			? `<ul class="blockers">${group.blockers.map(b => `<li class="blocker"><span class="blocker-msg">${escapeHtml(b.message)}</span>${b.sourceFile ? `<span class="note mono">${breakable(b.sourceLine ? `${b.sourceFile}:${b.sourceLine}` : b.sourceFile)}</span>` : ''}${blockerActionsHtml(b, group.rowId, group.cloudAccountProvider)}</li>`).join('')}</ul>`
			: '';
		return `<details class="target-row" data-row-id="${escapeHtml(group.rowId)}"${openAttr}><summary><span class="target-head"><span class="target-name mono">${breakable(group.label)}</span><span class="badge ${badgeClass}">${escapeHtml(group.statusBadge)}</span></span>${summaryBits ? `<span class="note">${escapeHtml(summaryBits)}</span>` : ''}</summary><div class="target-body"><dl class="target-dl">${details.join('')}</dl>${blockersHtml}${rowButtons.length && !group.blockers.length ? `<div class="row-actions">${rowButtons.join('')}</div>` : ''}</div></details>`;
	}).join('');
	const ungroupedHtml = ungrouped.length
		? `<ul class="blockers">${ungrouped.map((b, i) => {
			const rowId = `target-blocker-${i}`;
			return `<li class="blocker" data-row-id="${rowId}" tabindex="-1"><span class="blocker-msg">${escapeHtml(b.message)}</span>${b.sourceFile ? `<span class="note mono">${breakable(b.sourceLine ? `${b.sourceFile}:${b.sourceLine}` : b.sourceFile)}</span>` : ''}${blockerActionsHtml(b, rowId)}</li>`;
		}).join('')}</ul>`
		: '';
	return `<div class="target-summary">${ungroupedHtml}${rows}${stateBlock}</div>`;
}

function inputSelectorHtml(state: DeploymentCenterState, busy: boolean): string {
	const files = state.varFiles ?? [];
	const autoFiles = files.filter(f => f.autoLoaded).map(f => f.file);
	const selectable = files.filter(f => !f.autoLoaded).map(f => f.file);
	const parts: string[] = [];
	if (selectable.length) {
		const label = (name: string, file: string | undefined) => {
			const deployed = deployedText(state.environments, file);
			return deployed ? `${name} · ${deployed}` : name;
		};
		const options = [`<option value="">${escapeHtml(label('No environment', undefined))}</option>`, ...selectable.map(file => `<option value="${escapeHtml(file)}"${state.selectedVarFile === file ? ' selected' : ''}>${escapeHtml(label(environmentOfVarFile(file) ?? file, file))}</option>`)].join('');
		parts.push(`<label class="varfile-picker"><span>Environment</span><select aria-label="Environment" data-action="selectVarFile"${busy ? ' disabled' : ''}>${options}</select></label>`);
	}
	if (autoFiles.length) {
		parts.push(`<p class="note">Values are also read from <span class="mono">${breakable(autoFiles.join(', '))}</span></p>`);
	}
	if (state.engineLabel) {
		parts.push(`<p class="setting"><span class="setting-label">Engine</span><span>${escapeHtml(state.engineLabel)}</span><button type="button" class="inline-btn" data-action="chooseEngine" aria-label="Change engine"${busy ? ' disabled' : ''}>Change</button></p>`);
	}
	return parts.join('');
}

function formatIsoTimestamp(iso: string | undefined, now: number): string {
	if (!iso) { return ''; }
	const parsed = Date.parse(iso);
	return Number.isFinite(parsed) ? ago(parsed, now) : iso;
}

function coordinatorPillTone(status: CoordinatorRunStatus | CoordinatorBatchStatus): 'active' | 'warn' | 'ok' | 'bad' | 'neutral' {
	switch (status) {
		case 'succeeded': return 'ok';
		case 'failed':
		case 'blocked': return 'bad';
		case 'awaitingApproval':
		case 'interrupted':
		case 'partiallyCompleted': return 'warn';
		case 'queued':
		case 'capturing':
		case 'planning':
		case 'applying':
		case 'running': return 'active';
		default: return 'neutral';
	}
}

function formatOperationStatus(status: CoordinatorOperationStatus): string {
	switch (status) {
		case 'planned': return 'Planned';
		case 'queued': return 'Queued';
		case 'active': return 'Active';
		case 'applied': return 'Applied';
		case 'blocked': return 'Blocked';
		case 'failed': return 'Failed';
		default: return 'Unknown';
	}
}

function formatCoordinatorTargetProviders(run: CoordinatorRunSnapshot): string {
	if (!run.target.cloudProviders.length) {
		return 'Local-only (no cloud providers)';
	}
	return run.target.cloudProviders
		.map(p => p.alias ? `${p.provider} (${p.alias})` : p.provider)
		.join(', ');
}

function formatCoordinatorEngine(run: CoordinatorRunSnapshot): string | undefined {
	if (!run.engine) { return undefined; }
	const label = run.engine.name === 'openTofu' ? 'OpenTofu' : 'Terraform';
	return run.engine.version ? `${label} ${run.engine.version}` : label;
}

function formatCoordinatorEvent(event: CoordinatorEvent): string {
	const bits: string[] = [`#${event.sequence}`, event.kind];
	if (event.runId) { bits.push(event.runId); }
	if (event.stage) { bits.push(`stage=${event.stage}`); }
	if (event.status) { bits.push(`status=${event.status}`); }
	if (event.resourceRef) { bits.push(event.resourceRef); }
	if (event.operationStatus) { bits.push(event.operationStatus); }
	if (event.diagnosticCode) { bits.push(event.diagnosticCode); }
	return bits.join(' · ');
}

function formatBatchBlocker(code: string): string {
	switch (code) {
		case 'WAITING_ON_DEPENDENCY': return 'Waiting for prerequisite architectures to succeed before planning.';
		case 'SAME_STATE_ACTIVE': return 'Another active run already uses the same state.';
		case 'DEPENDENCY_FAILED': return 'A prerequisite architecture did not succeed.';
		case 'BATCH_CANCELLED': return 'Batch was cancelled before this architecture started.';
		default: return code;
	}
}

function formatBatchSummaryTitle(batch: CoordinatorBatchSummary): string {
	const names = batch.children.slice(0, 3).map(child => child.displayName);
	const suffix = batch.children.length > names.length ? ` +${batch.children.length - names.length}` : '';
	return `${names.join(', ')}${suffix}`;
}

function sharedBatchComposerHtml(coordinator: CoordinatorCenterState, busy: boolean): string {
	const archs = coordinator.batchArchitectures ?? [];
	if (archs.length < 2) {
		return '';
	}
	const rows = archs.map(arch => {
		const others = archs.filter(other => other.architectureId !== arch.architectureId);
		const depOptions = [
			'<option value="">No prerequisite</option>',
			...others.map(other => `<option value="${escapeHtml(other.architectureId)}">Depends on ${escapeHtml(other.displayName)}</option>`),
		].join('');
		const disabledAttr = arch.activeRunId ? ' disabled' : '';
		const activeNote = arch.activeRunId ? ' <span class="note inline-note">(active run)</span>' : '';
		return `<li class="batch-composer-row"><label class="batch-arch-label"><input type="checkbox" class="batch-arch-check" data-batch-arch="${escapeHtml(arch.architectureId)}"${disabledAttr}><span>${escapeHtml(arch.displayName)}${activeNote}</span></label><select class="batch-dep-select" data-batch-dep-for="${escapeHtml(arch.architectureId)}" aria-label="Depends on for ${escapeHtml(arch.displayName)}"${disabledAttr}>${depOptions}</select></li>`;
	}).join('');
	const submitDisabled = busy || !!coordinator.unavailableMessage;
	return `<details class="batch-composer"><summary>Start architecture batch<span class="count">${archs.length}</span></summary><div class="batch-composer-body"><p class="note">Dependent architectures plan only after prerequisites succeed. Each architecture requires its own exact-plan approval — there is no batch-level approval.</p><ul class="batch-composer-list" aria-label="Batch architectures">${rows}</ul><p class="notice error" id="batch-composer-error" role="alert" hidden></p><div class="row-actions"><button type="button" class="primary" data-action="startSharedBatch"${submitDisabled ? ' disabled' : ''}>Start shared batch</button></div></div></details>`;
}

/** A finished run leaves the panel for the run history. */
const FINISHED_ACTIONS = '<div class="row-actions"><button type="button" class="secondary" data-action="history">Open run history</button><button type="button" class="secondary" data-action="closeSharedRun">Close</button></div>';

function sharedBatchDetailHtml(coordinator: CoordinatorCenterState, now: number): string {
	const batch = coordinator.selectedBatch;
	if (!batch) {
		return '';
	}
	const active = isCoordinatorBatchActive(batch.status);
	const terminal = isCoordinatorBatchTerminal(batch.status);
	const tone = coordinatorPillTone(batch.status);
	const cancelBadge = batch.cancelRequested ? '<span class="badge warn">Cancel requested</span>' : '';

	let phaseHtml = '';
	if (active) {
		const cancelNote = batch.cancelRequested
			? '<p class="callout" role="status">Cancellation requested. Cancellation stops queued and active work and does not roll back already-applied resources.</p>'
			: '<p class="note">Cancellation stops queued and active work and does not roll back already-applied resources.</p>';
		phaseHtml = `<p class="status" role="status"><span class="spinner" aria-hidden="true"></span>Batch ${escapeHtml(batch.status)} (${batch.children.length} ${batch.children.length === 1 ? 'architecture' : 'architectures'})</p>${cancelNote}<div class="row-actions"><button type="button" class="secondary" data-action="cancelSharedBatch" data-batch-id="${escapeHtml(batch.batchId)}"${batch.cancelRequested ? ' disabled' : ''}>${batch.cancelRequested ? 'Cancelling…' : 'Cancel Batch'}</button></div>`;
	} else if (terminal) {
		if (batch.status === 'succeeded') {
			phaseHtml = '<div class="result ok" role="status"><strong>Shared batch succeeded</strong><span class="note">All child runs finished. Plan again any time to verify live cloud state.</span></div>';
		} else if (batch.status === 'partiallyCompleted') {
			phaseHtml = '<div class="result bad" role="alert"><strong>Shared batch partially completed</strong><span class="note">Completed child outcomes are preserved. Cancellation does not roll back already-applied resources. Open individual child runs to inspect or reconcile state.</span></div>';
		} else if (batch.status === 'cancelled') {
			phaseHtml = '<div class="result bad" role="status"><strong>Shared batch cancelled</strong><span class="note">Queued children were stopped from starting. Cancellation does not roll back already-applied resources.</span></div>';
		} else if (batch.status === 'interrupted' || batch.status === 'failed') {
			phaseHtml = `<div class="result bad" role="alert"><strong>Shared batch ${escapeHtml(batch.status)}</strong><span class="note">Open affected child runs to reconcile state before applying again. Cancellation does not roll back already-applied resources.</span></div>`;
		} else {
			phaseHtml = '<div class="result bad" role="alert"><strong>Shared batch blocked</strong><span class="note">Resolve child blockers before starting a new batch.</span></div>';
		}
	}

	const childrenHtml = `<ul class="batch-children" aria-label="Batch child runs">${batch.children.map(child => {
		const title = child.displayName ?? child.childKey;
		const keySub = child.displayName && child.displayName !== child.childKey
			? `<span class="note mono">${escapeHtml(child.childKey)}</span>`
			: '';
		const childTone = coordinatorPillTone(child.status);
		const depsHtml = child.dependsOn.length
			? `<div class="batch-meta-row"><span class="note inline-note">Depends on:</span>${child.dependsOn.map(dep => `<span class="badge local">${escapeHtml(dep)}</span>`).join('')}</div>`
			: '';
		const blockersHtml = child.blockers.length
			? `<div class="batch-meta-row">${child.blockers.map(code => `<span class="badge unresolved" title="${escapeHtml(formatBatchBlocker(code))}">${escapeHtml(code)}</span>`).join('')}</div>`
			: '';
		return `<li class="batch-child"><div class="batch-child-head"><span class="shared-run-main"><span class="shared-run-name">${escapeHtml(title)}</span>${keySub}<span class="pill ${childTone}">${words(child.status)}</span></span><button type="button" class="inline-btn" data-action="selectSharedRun" data-run-id="${escapeHtml(child.runId)}">Open run / review plan</button></div>${depsHtml}${blockersHtml}</li>`;
	}).join('')}</ul>`;

	const batchEvents = coordinator.selectedBatchEvents ?? [];
	const eventsBlock = batchEvents.length || coordinator.selectedBatchCursorGap
		? `<div class="shared-events"><span class="note">Recent batch events</span>${coordinator.selectedBatchCursorGap ? '<p class="note">Earlier events were pruned; batch state was resynchronized from the latest coordinator snapshot.</p>' : ''}${batchEvents.length ? `<ul class="event-list">${batchEvents.slice(-20).map(event => `<li class="mono"><span class="event-msg">${escapeHtml(formatCoordinatorEvent(event))}</span><span class="when" title="${escapeHtml(event.at)}">${escapeHtml(formatIsoTimestamp(event.at, now))}</span></li>`).join('')}</ul>` : ''}</div>`
		: '';

	return `<div class="shared-detail" aria-label="Selected shared batch details"><div class="shared-detail-head"><span class="shared-title">Batch · ${batch.children.length} ${batch.children.length === 1 ? 'architecture' : 'architectures'}</span><span class="shared-run-main">${cancelBadge}<span class="pill ${tone}">${words(batch.status)}</span></span></div><span class="note mono">Batch ${escapeHtml(batch.batchId)}</span><p class="note"><strong>Each architecture requires its own exact-plan approval</strong> — there is no batch-level approval. Open a child run below to review and approve its plan.</p>${phaseHtml}${childrenHtml}${terminal ? FINISHED_ACTIONS : eventsBlock}</div>`;
}

function sharedOperationsHtml(
	run: CoordinatorRunSnapshot,
	operations: readonly CoordinatorOperation[],
	nextOperationCursor: string | undefined,
	coordinator: CoordinatorCenterState,
): string {
	const initialFilter = coordinator.operationFilter ?? '';
	const initialQuery = coordinator.operationQuery ?? '';
	const rows = operations.map(op => {
		const resourceTitle = `${op.type}.${op.label}`;
		const searchText = `${resourceTitle} ${op.action} ${op.status} ${op.changedAttributePaths.join(' ')}`.toLowerCase();
		const attrs = op.changedAttributePaths.length
			? `<span class="note mono">${escapeHtml(op.changedAttributePaths.join(', '))}</span>`
			: '';
		const sensitive = op.hasSensitiveAttributes
			? `<span class="badge warn">Sensitive</span>`
			: '';
		const hidden = (initialFilter && op.action !== initialFilter) || (initialQuery && !searchText.includes(initialQuery.toLowerCase()));
		return `<li data-shared-action="${escapeHtml(op.action)}" data-shared-search="${escapeHtml(searchText)}"${hidden ? ' hidden' : ''}><span class="mark ${escapeHtml(op.action)}">${escapeHtml(ACTION_LABEL[op.action])}</span><span class="op-main"><span class="mono addr" title="${escapeHtml(resourceTitle)}">${breakable(resourceTitle)}</span>${attrs}</span><span class="op-meta">${sensitive}<span class="pill op-${escapeHtml(op.status)}">${escapeHtml(formatOperationStatus(op.status))}</span></span></li>`;
	}).join('');

	const loadMore = nextOperationCursor
		? `<button type="button" class="secondary load-more" data-action="loadMoreSharedOps" data-run-id="${escapeHtml(run.runId)}" data-cursor="${escapeHtml(nextOperationCursor)}"${coordinator.loadingMoreOps ? ' disabled' : ''}>Load more operations</button>`
		: '';

	if (!operations.length) {
		return `<p class="note">No resource operations reported yet.</p>${loadMore}`;
	}
	return `<input type="search" id="shared-filter" value="${escapeHtml(initialQuery)}" placeholder="Filter shared run operations" aria-label="Filter shared run operations"><ul class="ops shared-ops" id="shared-ops">${rows}</ul><p class="note" id="no-shared-ops" hidden>No operations match.</p>${loadMore}`;
}

function sharedRunDetailHtml(coordinator: CoordinatorCenterState, now: number): string {
	const run = coordinator.selectedRun;
	if (!run) { return ''; }
	const active = isCoordinatorRunActive(run.status);
	const terminal = isCoordinatorRunTerminal(run.status);
	const tone = coordinatorPillTone(run.status);
	const engineLabel = formatCoordinatorEngine(run);
	const driftBanner = hasNewerWorkspaceEdits(run, coordinator.currentSourceRevision)
		? `<p class="callout" role="note"><strong>Workspace changed after capture</strong> — newer edits will apply in a later run (captured <span class="mono">${escapeHtml(run.sourceRevision.slice(0, 8))}</span>, live <span class="mono">${escapeHtml(coordinator.currentSourceRevision!.slice(0, 8))}</span>).</p>`
		: '';

	const metaRows: string[] = [
		`<dt>Workspace</dt><dd>${escapeHtml(run.target.terraformWorkspace)}</dd>`,
		`<dt>Providers</dt><dd>${escapeHtml(formatCoordinatorTargetProviders(run))}</dd>`,
	];
	if (run.target.variableFiles.length) {
		metaRows.push(`<dt>Variable files</dt><dd class="mono">${escapeHtml(run.target.variableFiles.join(', '))}</dd>`);
	}
	if (engineLabel) {
		metaRows.push(`<dt>Engine</dt><dd>${escapeHtml(engineLabel)}</dd>`);
	}
	metaRows.push(`<dt>Captured rev</dt><dd class="mono">${escapeHtml(run.sourceRevision.slice(0, 12))}</dd>`);
	if (run.plan) {
		metaRows.push(`<dt>Plan digest</dt><dd class="mono">${escapeHtml(run.plan.planDigest.slice(0, 12))}</dd>`);
	}

	let phaseHtml = '';
	if (run.status === 'awaitingApproval' && run.plan) {
		const summary = run.plan.summary;
		const tilesHtml = summary
			? `<div class="tiles shared-tiles" role="group" aria-label="Proposed plan summary">${([
				['create', summary.create],
				['update', summary.update],
				['replace', summary.replace],
				['delete', summary.delete],
				['read', summary.read],
				['noOp', summary.noOp],
			] as const).map(([action, count]) => `<button type="button" class="tile ${action}${count ? '' : ' zero'}" data-shared-filter="${action}" aria-pressed="${coordinator.operationFilter === action ? 'true' : 'false'}" title="Show only ${ACTION_LABEL[action].toLowerCase()}"><span class="n">${count}</span><span class="k">${ACTION_LABEL[action]}</span></button>`).join('')}</div>`
			: '';
		const destructive = summary && (summary.delete > 0 || summary.replace > 0)
			? '<p class="callout" role="note"><strong>This plan destroys or replaces resources.</strong> Check every operation before approving.</p>'
			: '';
		phaseHtml = `<p class="note"><strong>Proposed plan, not deployed state.</strong> Review all planned operations before approving.</p>${tilesHtml}${destructive}<div class="row-actions"><button type="button" class="primary" data-action="approveSharedRun" data-run-id="${escapeHtml(run.runId)}" data-plan-digest="${escapeHtml(run.plan.planDigest)}"${run.cancelRequested ? ' disabled' : ''}>Approve &amp; Apply</button><button type="button" class="secondary" data-action="cancelSharedRun" data-run-id="${escapeHtml(run.runId)}"${run.cancelRequested ? ' disabled' : ''}>Cancel run</button></div>`;
	} else if (active) {
		const stageLabel = run.stage ?? run.status;
		const cancelNote = run.cancelRequested
			? '<p class="callout" role="status">Cancellation requested. Cancellation does not roll back already-applied resources.</p>'
			: run.status === 'applying'
				? '<p class="note">Cancellation does not roll back already-applied resources.</p>'
				: '';
		phaseHtml = `<p class="status" role="status"><span class="spinner" aria-hidden="true"></span>Stage: ${escapeHtml(stageLabel)} (in progress)</p>${cancelNote}<div class="row-actions"><button type="button" class="secondary" data-action="cancelSharedRun" data-run-id="${escapeHtml(run.runId)}"${run.cancelRequested ? ' disabled' : ''}>${run.cancelRequested ? 'Cancelling…' : 'Cancel run'}</button></div>`;
	} else if (terminal) {
		if (run.status === 'succeeded') {
			phaseHtml = '<div class="result ok" role="status"><strong>Shared run succeeded</strong><span class="note">Status reflects the coordinator record; plan again any time to verify live cloud state.</span></div>';
		} else if (run.status === 'cancelled') {
			phaseHtml = '<div class="result bad" role="status"><strong>Shared run cancelled</strong><span class="note">Cancellation does not roll back already-applied resources.</span></div>';
		} else if (run.status === 'interrupted' || run.status === 'failed') {
			phaseHtml = `<div class="result bad" role="alert"><strong>Reconciliation required (${escapeHtml(run.status)})</strong><span class="note">Some resources may have changed before this run stopped. Reconcile state before applying again. Cancellation does not roll back already-applied resources.</span></div>`;
		} else {
			phaseHtml = '<div class="result bad" role="alert"><strong>Shared run blocked</strong><span class="note">Resolve the safety or state blocker before starting a new run.</span></div>';
		}
	}

	const opsBlock = (coordinator.operations.length > 0 || run.plan || run.status === 'applying')
		? sharedOperationsHtml(run, coordinator.operations, coordinator.nextOperationCursor, coordinator)
		: '';

	const eventsBlock = coordinator.events.length || coordinator.cursorGap
		? `<div class="shared-events"><span class="note">Recent coordinator events</span>${coordinator.cursorGap ? '<p class="note">Earlier events were pruned; state was resynchronized from the latest coordinator snapshot.</p>' : ''}${coordinator.events.length ? `<ul class="event-list">${coordinator.events.slice(-20).map(event => `<li class="mono"><span class="event-msg">${escapeHtml(formatCoordinatorEvent(event))}</span><span class="when" title="${escapeHtml(event.at)}">${escapeHtml(formatIsoTimestamp(event.at, now))}</span></li>`).join('')}</ul>` : ''}</div>`
		: '';

	if (terminal) {
		return `<div class="shared-detail" aria-label="Selected shared run details"><div class="shared-detail-head"><span class="shared-title">${escapeHtml(run.displayName)}</span><span class="pill ${tone}">${words(run.status)}</span></div>${phaseHtml}${FINISHED_ACTIONS}</div>`;
	}
	return `<div class="shared-detail" aria-label="Selected shared run details"><div class="shared-detail-head"><span class="shared-title">${escapeHtml(run.displayName)}</span><span class="pill ${tone}">${words(run.status)}</span></div><span class="note mono">Run ${escapeHtml(run.runId)}${run.stage ? ` · stage ${escapeHtml(run.stage)}` : ''}</span>${driftBanner}<dl class="target-dl">${metaRows.join('')}</dl>${phaseHtml}${opsBlock}${eventsBlock}</div>`;
}

function sharedRunsSectionHtml(state: DeploymentCenterState, ready: boolean, busy: boolean): string {
	const coordinator = state.coordinator;
	if (!coordinator) {
		return '';
	}
	const targetArchId = coordinator.currentCoordinatorArchitectureId ?? state.architectureId;
	const activeForCurrent = targetArchId
		? coordinator.runs.find(run => run.architectureId === targetArchId && isCoordinatorRunActive(run.status))
			?? (coordinator.selectedRun && coordinator.selectedRun.architectureId === targetArchId && isCoordinatorRunActive(coordinator.selectedRun.status)
				? {
					type: 'run' as const,
					runId: coordinator.selectedRun.runId,
					architectureId: coordinator.selectedRun.architectureId,
					displayName: coordinator.selectedRun.displayName,
					status: coordinator.selectedRun.status,
					createdAt: coordinator.selectedRun.createdAt ?? '',
					updatedAt: coordinator.selectedRun.updatedAt ?? '',
				}
				: undefined)
		: undefined;

	const startDisabled = !ready || busy || !!activeForCurrent || !!coordinator.unavailableMessage;
	const unavailableHtml = coordinator.unavailableMessage
		? `<p class="notice warn" role="status">${escapeHtml(coordinator.unavailableMessage)}</p>`
		: '';
	const activeBanner = activeForCurrent
		? `<div class="callout" role="status"><strong>Active shared run in progress</strong> — duplicate apply is blocked for this architecture. <button type="button" class="link" data-action="selectSharedRun" data-run-id="${escapeHtml(activeForCurrent.runId)}">Open active run (${escapeHtml(activeForCurrent.status)})</button></div>`
		: '';
	const actionsRow = `<div class="row-actions"><button type="button" class="primary" data-action="startSharedRun"${startDisabled ? ' disabled' : ''}>Start shared run</button><button type="button" class="secondary" data-action="refreshSharedRuns">Refresh</button></div>`;
	const batchComposer = sharedBatchComposerHtml(coordinator, busy);
	// Only what is going on now: finished runs are in the run history.
	const batches = (coordinator.batches ?? []).filter(batch => isCoordinatorBatchActive(batch.status));
	const activeRuns = coordinator.runs.filter(run => isCoordinatorRunActive(run.status));
	const listItems: string[] = [
		...batches.map(batch => {
			const selected = coordinator.selectedBatch?.batchId === batch.batchId;
			const tone = coordinatorPillTone(batch.status);
			const countLabel = `Batch · ${batch.children.length} ${batch.children.length === 1 ? 'architecture' : 'architectures'}`;
			return `<li><button type="button" class="shared-run-item${selected ? ' selected' : ''}" data-action="selectSharedBatch" data-batch-id="${escapeHtml(batch.batchId)}" aria-current="${selected ? 'true' : 'false'}"><span class="shared-run-main"><span class="badge local">${escapeHtml(countLabel)}</span><span class="shared-run-name">${escapeHtml(formatBatchSummaryTitle(batch))}</span><span class="pill ${tone}">${words(batch.status)}</span></span><span class="when" title="${escapeHtml(batch.updatedAt)}">${escapeHtml(formatIsoTimestamp(batch.updatedAt, state.now))}</span></button></li>`;
		}),
		...activeRuns.map(run => {
			const selected = coordinator.selectedRun?.runId === run.runId;
			const tone = coordinatorPillTone(run.status);
			return `<li><button type="button" class="shared-run-item${selected ? ' selected' : ''}" data-action="selectSharedRun" data-run-id="${escapeHtml(run.runId)}" aria-current="${selected ? 'true' : 'false'}"><span class="shared-run-main"><span class="shared-run-name">${escapeHtml(run.displayName)}</span><span class="pill ${tone}">${words(run.status)}</span></span><span class="when" title="${escapeHtml(run.updatedAt)}">${escapeHtml(formatIsoTimestamp(run.updatedAt, state.now))}</span></button></li>`;
		}),
	];
	const runsList = listItems.length
		? `<ul class="shared-runs" aria-label="Shared deployment runs of this project">${listItems.join('')}</ul>`
		: '<p class="note">No shared run is in progress.</p>';
	const batchDetail = sharedBatchDetailHtml(coordinator, state.now);
	const detail = sharedRunDetailHtml(coordinator, state.now);
	const totalEntries = listItems.length;

	return section('Shared runs', `${unavailableHtml}${actionsRow}${activeBanner}${batchComposer}${runsList}${batchDetail}${detail}`, {
		open: totalEntries > 0 || !!coordinator.selectedRun || !!coordinator.selectedBatch || !!coordinator.unavailableMessage,
		count: totalEntries || undefined,
		keep: 'shared',
	});
}

export function buildDeploymentCenterHtml(state: DeploymentCenterState, nonce: string, cspSource: string): string {
	// The section below lists every cloud account problem with its file and actions, so the check only points to it.
	const listedBelow = new Set(state.targetVerification?.blockers.map(blocker => blocker.message));
	const checks = state.checks.map(check => `<li class="check ${check.tone}"><span class="glyph">${CHECK_ICON[check.tone]}</span><span class="sr">${check.tone === 'ok' ? 'Ready: ' : check.tone === 'warn' ? 'Note: ' : 'Blocked: '}</span><span><span class="check-label">${escapeHtml(check.label)}</span>${check.detail ? `<span class="note">${escapeHtml(listedBelow.has(check.detail) ? 'See the problem under Where it deploys.' : check.detail)}</span>` : ''}</span></li>`).join('');
	const busy = state.phase === 'planning' || state.phase === 'confirming' || state.phase === 'running';
	const ready = canPlan(state.checks);
	const effectiveVerification = state.reviewed?.targetVerification ?? state.reviewed?.plan.targetVerification ?? state.targetVerification;
	const effectiveInputs = state.reviewed?.inputSummary ?? state.reviewed?.plan.inputSummary ?? state.inputSummary;
	const effectiveState = state.reviewed?.stateSummary ?? state.reviewed?.plan.stateSummary ?? state.stateSummary;
	const effectiveEngine = state.reviewed
		? `${state.reviewed.plan.engine} ${state.reviewed.plan.engineVersion}`.trim()
		: state.engineLabel;
	const targetBody = `<ul class="checks" aria-label="Readiness">${checks}</ul>${inputSelectorHtml(state, busy)}`;
	const where = targetRowsHtml(effectiveVerification, effectiveInputs, state.selectedVarFile, effectiveState, effectiveEngine);
	let body = stepBar(state) + section('Before you deploy', targetBody, { open: true }) + (where ? section('Where it deploys', where, { open: effectiveVerification?.status === 'unresolved' || (effectiveState?.blockers.length ?? 0) > 1 }) : '') + sharedRunsSectionHtml(state, ready, busy);

	const reviewed = state.reviewed;
	if (state.phase === 'planning') {
		body += `<p class="status" role="status"><span class="spinner" aria-hidden="true"></span>Planning. Comparing your files with the cloud…</p>`;
	}
	if (reviewed && (state.phase === 'planned' || state.phase === 'confirming')) {
		const plan = reviewed.plan;
		const left = secondsLeft(reviewed, state.now);
		const groups = groupChanges(plan);
		const destructive = isDestructive(plan);
		const tiles = [
			['create', plan.summary.create], ['update', plan.summary.update], ['replace', plan.summary.replace], ['delete', plan.summary.delete],
			...(plan.summary.import ? [['import', plan.summary.import] as const] : []),
		] as const;
		const summary = `<div class="tiles" role="group" aria-label="Plan summary">${tiles.map(([action, count]) => `<button type="button" class="tile ${action}${count ? '' : ' zero'}" data-filter="${action}" aria-pressed="false" title="Show only ${ACTION_LABEL[action].toLowerCase()}"><span class="n">${count}</span><span class="k">${ACTION_LABEL[action]}</span></button>`).join('')}</div>`;
		const identityChanges = plan.changes.filter(change => /(?:^|\.)(?:azuread_|azurerm_(?:role_|user_assigned_identity|federated_identity)|aws_iam_|google_(?:service_account|project_iam|iam_))/.test(change.address));
		const identityNote = identityChanges.length ? `<p class="note">${identityChanges.length} ${identityChanges.length === 1 ? 'change affects' : 'changes affect'} who has access. Check the people, apps and permissions before you approve.</p>` : '';
		const planVerification = reviewed.targetVerification ?? plan.targetVerification;
		const planState = reviewed.stateSummary ?? plan.stateSummary ?? state.stateSummary;
		const meta = identityNote + `<p class="note">${escapeHtml(`${plan.engine} ${plan.engineVersion}`.trim())} · ${escapeHtml(describeTargets(plan.targets, planVerification))}${plan.planDigest ? ` · plan <span class="mono">${escapeHtml(plan.planDigest.slice(0, 12))}</span>` : ''}</p>`;
		const stateNotice = planState && isStateSummaryBlocked(planState)
			? `<ul class="blockers">${planState.blockers.map(b => `<li class="blocker"><span class="blocker-msg">${escapeHtml(b.message)}</span><span class="note mono">${escapeHtml(b.code)}</span></li>`).join('')}</ul>`
			: planState?.ownershipStatus === 'owned'
				? `<p class="note">Reuses existing local state. Other environments are not touched.</p>`
				: '';
		const acked = new Set(state.acknowledged ?? []);
		const gate = reviewGate(plan, acked);
		const impactOf = new Map((state.impact ?? []).map(i => [i.address, i]));
		const riskyRow = (address: string) => {
			const impact = impactOf.get(address);
			const on = acked.has(address);
			const deps = impact?.dependents.length ? `${impact.dependents.length} resource${impact.dependents.length === 1 ? '' : 's'} in the design depend${impact.dependents.length === 1 ? 's' : ''} on it${impact.untouched.length ? ` (${impact.untouched.length} not in this plan)` : ''}` : impact ? 'Nothing in the design depends on it' : '';
			return `<div class="review"><button type="button" class="ack${on ? ' on' : ''}" data-ack="${escapeHtml(address)}" aria-pressed="${on}" title="${on ? 'Marked reviewed' : 'Mark as reviewed'}">${on ? CHECK_ICON.ok : '<span class="box" aria-hidden="true"></span>'}${on ? 'Reviewed' : 'Mark reviewed'}</button>${deps ? `<span class="note" title="${escapeHtml(impact!.dependents.join(', '))}">${escapeHtml(deps)}</span>` : ''}</div>`;
		};
		const ops = groups.length
			? `<input type="search" id="filter" placeholder="Filter resources" aria-label="Filter planned resources"><ul class="ops" id="ops">${groups.map(group => group.addresses.map(address => `<li data-action="${group.action}" data-search="${escapeHtml(address.toLowerCase())}"${gate.total && (group.action === 'replace' || group.action === 'delete') ? ' class="risky"' : ''}><span class="mark ${group.action}">${escapeHtml(group.label)}</span><span class="mono addr" title="${escapeHtml(address)}">${breakable(address)}</span>${gate.total && (group.action === 'replace' || group.action === 'delete') ? riskyRow(address) : ''}</li>`).join('')).join('')}</ul><p class="note" id="no-ops" hidden>No resources match.</p>`
			: '<p class="note">The service listed no resource operations.</p>';
		const check = planCheck(plan);
		const listedTotal = check.listed.create + check.listed.update + check.listed.replace + check.listed.delete;
		const checkLine = `<p class="check-line ${check.matches ? 'ok' : 'warn'}">${check.matches ? CHECK_ICON.ok : CHECK_ICON.warn}<span>${check.matches ? `${listedTotal} change${listedTotal === 1 ? '' : 's'} listed, the same number the engine reported` : escapeHtml(check.note ?? '')}</span></p>`;
		const guardLines = checkLines(plan.rules, plan.needs ?? [], reviewed.limits).map(line => `<p class="check-line ${line.tone}">${CHECK_ICON[line.tone]}<span>${escapeHtml(line.text)}</span></p>`).join('')
			+ (plan.needs && !reviewed.limits ? '<p class="note" role="status">Checking the quota left in the region…</p>' : '')
			+ (plan.rules
				? '<p class="note"><button type="button" class="link" data-action="companyRules">Edit rules</button> · <button type="button" class="link" data-action="syncCloudPolicies">Sync from cloud</button> · <button type="button" class="link" data-action="managePolicies">Packs &amp; mode</button></p>'
				: '<p class="note">No company rules. <button type="button" class="link" data-action="companyRules">Add rules</button> · <button type="button" class="link" data-action="syncCloudPolicies">Sync from cloud</button> · <button type="button" class="link" data-action="managePolicies">Policy packs</button></p>');
		const cost = state.cost;
		const fmt = (n: number, c: string) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n); } catch { return `${n.toFixed(2)} ${c}`; } };
		const signed = (amount: number) => (amount > 0 ? '+' : amount < 0 ? '−' : '±') + fmt(Math.abs(amount), cost?.currency ?? 'USD');
		const deltaLine = cost?.delta ? `<p class="cost-line"><span class="k">Cost change</span><span><b>${escapeHtml(signed(cost.delta.monthly))}/mo</b> since the last deploy${cost.delta.unknown ? ` <span class="warn-text">+ ${cost.delta.unknown} not estimated</span>` : ''}</span></p>` : '';
		const costLine = deltaLine + (cost && (cost.creates.count || cost.destroys) ? `<p class="cost-line"><span class="k">List price</span><span>${cost.creates.count ? `<b>+${escapeHtml(fmt(cost.creates.monthly, cost.currency))}/mo</b> for what this creates${cost.creates.unpriced ? ` <span class="warn-text">+ ${cost.creates.unpriced} not estimated</span>` : ''}` : ''}${cost.destroys ? `${cost.creates.count ? ' · ' : ''}${cost.destroys} destroyed${cost.delta ? '' : ' (not priced)'}` : ''}</span></p>` : '');
		const gateLine = gate.total ? `<p class="gate ${gate.pending.length ? 'pending' : 'done'}" role="status"><span class="gate-bar" aria-hidden="true"><span style="width:${Math.round(gate.reviewed / gate.total * 100)}%"></span></span><span><strong>This plan destroys or replaces resources.</strong> ${gate.pending.length ? `Mark ${gate.pending.length} more as reviewed before you deploy.` : 'You reviewed all of them.'}</span><span class="note">${gate.reviewed} of ${gate.total}</span></p>` : '';
		const diags = plan.diagnostics.length ? `<ul class="diags">${plan.diagnostics.map(d => `<li class="${escapeHtml(d.severity)}">${d.address ? `<span class="mono">${breakable(d.address)}</span>` : ''}<span>${escapeHtml(d.summary)}</span></li>`).join('')}</ul>` : '';
		const freshness = left !== undefined
			? `<p class="note" id="expiry" data-deadline="${reviewed.preparedAt + (plan.expiresInSeconds ?? 0) * 1000}">Plan valid for ${Math.floor(left / 60)} min ${String(left % 60).padStart(2, '0')} s · prepared ${escapeHtml(ago(reviewed.preparedAt, state.now))}</p>`
			: `<p class="note">Prepared ${escapeHtml(ago(reviewed.preparedAt, state.now))}</p>`;
		body += section(plan.destroy ? 'Destroy plan' : 'Reviewed plan', `${summary}${gateLine}${destructive && !gate.total ? `<p class="callout" role="note"><strong>${plan.destroy ? 'This removes every resource in the state.' : 'This plan destroys or replaces resources.'}</strong> Check the list before you continue.</p>` : ''}${freshness}${GRAPH_BUTTON}${diags}${ops}<div class="plan-facts">${checkLine}${guardLines}${costLine}${meta}${stateNotice}</div>`, { count: plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read').length, className: 'grow' });
	}
	if (reviewed?.plan.status === 'denied' && state.phase === 'idle') {
		const { denied = [], warned = [] } = reviewed.plan.rules ?? {};
		const row = (tone: string) => ({ message, file }: { message: string; file: string }) => `<li class="${tone}"><span>${escapeHtml(message)}</span><span class="note mono">${breakable(file)}</span></li>`;
		body += section('Stopped by company rules', `<p class="callout" role="note"><strong>This plan cannot be deployed.</strong> Change the design and plan again. Nothing was changed in the cloud.</p><ul class="diags">${denied.map(row('error')).join('')}${warned.map(row('warning')).join('')}</ul><p><button type="button" class="link" data-action="companyRules">Open the rules</button> · <button type="button" class="link" data-action="managePolicies">Packs &amp; mode</button> · <button type="button" class="link" data-action="syncCloudPolicies">Sync from cloud</button></p>`, { count: denied.length + warned.length, className: 'grow' });
	}
	if (state.progress && (state.phase === 'running' || state.phase === 'finished')) {
		const progress = state.progress;
		const counts = progressCounts(progress);
		const rows = [...progress.resources].sort((a, b) => (a.status === 'running' ? 0 : a.status === 'errored' ? 1 : 2) - (b.status === 'running' ? 0 : b.status === 'errored' ? 1 : 2));
		body += section(state.phase === 'running' ? (progress.destroy ? 'Destroying' : 'Deploying') : 'Last run', `${GRAPH_BUTTON}<p class="status" role="status">${state.phase === 'running' ? '<span class="spinner" aria-hidden="true"></span>' : ''}${escapeHtml(formatDuration(progress.durationMs))} · ${counts.complete} done${counts.running ? ` · ${counts.running} in progress` : ''}${counts.errored ? ` · <strong class="err">${counts.errored} failed</strong>` : ''}</p>${state.phase === 'running' ? '<p class="note">Keep this window open. CloudForge never retries an apply on its own.</p>' : ''}${progress.diagnostics.length ? `<ul class="diags">${progress.diagnostics.map(d => `<li class="${escapeHtml(d.severity)}">${d.address ? `<span class="mono">${breakable(d.address)}</span>` : ''}<span>${escapeHtml(d.summary)}</span></li>`).join('')}</ul>` : ''}${rows.length ? `<ul class="ops">${rows.map(r => `<li><span class="mark st-${escapeHtml(r.status)}">${escapeHtml(r.status === 'complete' ? 'Done' : r.status === 'errored' ? 'Failed' : 'Running')}</span><span class="mono addr" title="${escapeHtml(r.address)}">${breakable(r.address)}</span></li>`).join('')}</ul>` : ''}${progress.outputs.length ? `<p class="note">Outputs, the values stay in the state: ${escapeHtml(progress.outputs.map(o => o.sensitive ? `${o.name} (sensitive)` : o.name).join(', '))}</p>` : ''}`, { className: 'grow' });
	}
	if (state.finished && state.phase === 'finished') {
		const run = state.finished;
		const tone = run.state === 'succeeded' ? 'ok' : 'bad';
		const again = run.state === 'failed' || run.state === 'interrupted' ? applyLockNotice('finished', run.state) : undefined;
		const note = run.state === 'succeeded' ? 'Plan again any time to check the cloud still matches.' : run.state === 'lost' ? 'CloudForge lost track of the run. Check the cloud and plan again before retrying.' : run.state === 'cancelled' ? 'This apply was cancelled. Plan again from the saved files when you are ready.' : again ?? 'Some resources may have changed. Plan again before retrying.';
		body = `<div class="result ${tone}" role="status"><strong>${escapeHtml(describeRunState(run.state, run.kind))}</strong><span class="note">${escapeHtml(note)}</span></div>` + body;
	}
	const repeated = state.phase === 'finished' && (state.finished?.state === 'failed' || state.finished?.state === 'interrupted') ? applyLockNotice('finished', state.finished.state) : undefined;
	if (state.notice && state.notice.text !== repeated) {
		body += `<p class="notice ${state.notice.tone}" role="${state.notice.tone === 'error' ? 'alert' : 'status'}">${escapeHtml(state.notice.text)}</p>`;
	}
	// Past runs are listed in the Deployment Studio; here only the last one and the way there.
	const last = state.history.reduce<RunRecord | undefined>((newest, run) => !newest || run.startedAt > newest.startedAt ? run : newest, undefined);
	const runCount = state.history.length + (state.coordinator?.runs.length ?? 0) + (state.coordinator?.batches?.length ?? 0);
	body += `<div class="history-line"><span class="note">${last ? `${escapeHtml(describeRunState(last.state, last.kind))} ${escapeHtml(ago(last.startedAt, state.now))}` : runCount ? 'Past runs of this project' : 'No deployments from this project yet.'}</span>${runCount ? `<button type="button" class="link" data-action="history" title="Look through past runs and delete them, in the Deployment Studio. Nothing in the cloud changes.">Run history (${runCount})</button>` : ''}</div>`;
	body += section('Destroy', `<p class="note">Plans the removal of everything this architecture deployed. You review the list, then confirm in a window that names the account.</p><button type="button" class="danger" data-action="planDestroy"${ready && !busy ? '' : ' disabled'}>Plan destroy…</button>`, { open: false, className: 'danger-zone' });

	let footer: string;
	const reviewedStateBlocked = isStateSummaryBlocked(reviewed?.stateSummary ?? reviewed?.plan.stateSummary ?? state.stateSummary);
	if (reviewed && state.phase === 'planned') {
		const pending = reviewGate(reviewed.plan, new Set(state.acknowledged ?? [])).pending.length;
		const confirmDisabled = reviewedStateBlocked || pending > 0;
		const confirmTitle = reviewedStateBlocked
			? 'Fix the state problem before you deploy'
			: pending ? 'Mark each replaced or destroyed resource as reviewed first' : '';
		footer = `<button type="button" class="${reviewed.plan.destroy ? 'danger' : 'primary'}" data-action="confirm"${confirmDisabled ? ` disabled${confirmTitle ? ` title="${confirmTitle}"` : ''}` : ''}>${reviewed.plan.destroy ? 'Destroy…' : pending ? `${pending} left to review` : 'Deploy…'}</button><button type="button" class="secondary" data-action="discard">Discard plan</button>`;
	} else if (state.phase === 'confirming') {
		footer = '<button type="button" class="primary" disabled>Waiting for your confirmation…</button>';
	} else if (state.phase === 'running') {
		footer = `<button type="button" class="primary" disabled>${state.progress?.destroy ? 'Destroying…' : 'Deploying…'}</button><button type="button" class="secondary" data-action="log">Open log</button><span class="note">${escapeHtml(applyLockNotice('running') ?? '')}</span>`;
	} else {
		footer = `<button type="button" class="primary" data-action="plan"${ready && !busy ? '' : ' disabled'} title="Run a plan you can review before anything changes">${state.phase === 'planning' ? 'Planning…' : 'Plan deployment'}</button><button type="button" class="secondary" data-action="log">Open log</button>`;
	}

	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
:root { --gap: 8px; --create: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); --update: var(--vscode-gitDecoration-modifiedResourceForeground, #d29922); --delete: var(--vscode-errorForeground, #f85149); --replace: var(--vscode-charts-orange, #db6d28); }
html, body { height: 100%; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; font: var(--vscode-font-size)/1.45 var(--vscode-font-family); color: var(--vscode-foreground); display: flex; flex-direction: column; }
main { flex: 1; min-width: 0; overflow: hidden auto; padding: 8px 14px 14px; overflow-wrap: anywhere; }
p { margin: 0; }
footer { display: flex; flex-wrap: wrap; gap: var(--gap); padding: 10px 14px; border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border)); background: var(--vscode-sideBar-background); }
main > details { border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border)); padding: 8px 0; }
main > details:first-of-type { border-top: 0; }
main > details[open] { padding-bottom: 16px; }
main > details > :not(summary) { margin-top: 10px; margin-bottom: 0; }
summary { cursor: pointer; font-weight: 600; color: var(--vscode-foreground); padding: 2px 0; list-style-position: inside; }
summary:focus-visible, button:focus-visible, input:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.count { margin-left: 6px; padding: 0 6px; border-radius: 9px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-weight: 500; }
ul { list-style: none; margin: 0; padding: 0; }
.note { display: block; color: var(--vscode-descriptionForeground); font-size: 12px; line-height: 1.5; }
.mono { font-family: var(--vscode-editor-font-family); font-size: 12px; }
.checks { display: grid; gap: 8px; }
.checks li { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 8px; align-items: start; }
.check .sr + span { grid-column: 2; }
.glyph { flex: none; width: 16px; height: 16px; margin-top: 2px; display: inline-flex; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.check.ok .glyph { color: var(--create); } .check.warn .glyph { color: var(--update); } .check.block .glyph { color: var(--delete); }
.check-label { display: block; }
.setting { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.setting-label { color: var(--vscode-descriptionForeground); font-size: 12px; }
.setting .inline-btn { margin-left: auto; }
.steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin: 4px 0 8px; padding: 0; list-style: none; }
.step { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--vscode-descriptionForeground); min-width: 0; }
.step .dot { height: 3px; border-radius: 2px; background: var(--vscode-panel-border); }
.step.done .dot { background: var(--create); }
.step.current .dot { background: var(--vscode-progressBar-background); }
.step.failed .dot { background: var(--delete); }
.step.current .step-label, .step.done .step-label { color: var(--vscode-foreground); }
.step.failed .step-label { color: var(--vscode-errorForeground); }
.step-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.link { display: block; margin: 0; padding: 0; border: 0; background: none; color: var(--vscode-textLink-foreground); cursor: pointer; }
button.link:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.tile { display: flex; flex-direction: column; align-items: flex-start; gap: 0; min-width: 0; padding: 6px 8px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; background: transparent; color: inherit; cursor: pointer; text-align: left; }
.tile .n { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tile .k { font-size: 12px; color: var(--vscode-descriptionForeground); }
.tile.create .n { color: var(--create); } .tile.update .n { color: var(--update); } .tile.replace .n { color: var(--replace); } .tile.delete .n { color: var(--delete); }
.tile.zero .n { color: var(--vscode-disabledForeground); }
.tile[aria-pressed="true"] { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
input[type=search] { width: 100%; box-sizing: border-box; padding: 6px 8px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; }
.ops li { display: flex; gap: 8px; align-items: baseline; padding: 6px 0; min-width: 0; }
.ops li + li { border-top: 1px solid color-mix(in srgb, var(--vscode-panel-border) 60%, transparent); }
.addr { flex: 1; min-width: 0; }
.mark { flex: none; width: 54px; font-size: 12px; font-weight: 600; }
.mark.create, .mark.st-complete { color: var(--create); } .mark.update { color: var(--update); } .mark.replace { color: var(--replace); } .mark.delete, .mark.st-errored { color: var(--delete); } .mark.read, .mark.import, .mark.noOp { color: var(--vscode-descriptionForeground); } .mark.st-running { color: var(--vscode-progressBar-background); }
.callout { padding: 10px 12px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--update) 45%, transparent); background: color-mix(in srgb, var(--update) 10%, transparent); }
.result { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; margin: 8px 0; border-radius: 6px; border: 1px solid; }
.result.ok { border-color: color-mix(in srgb, var(--create) 45%, transparent); background: color-mix(in srgb, var(--create) 10%, transparent); }
.result.bad { border-color: color-mix(in srgb, var(--delete) 45%, transparent); background: color-mix(in srgb, var(--delete) 10%, transparent); }
body, .tile .n, .when, .status { font-variant-numeric: tabular-nums; }
::selection { background: var(--vscode-editor-selectionBackground); }
.status { display: flex; align-items: center; gap: 8px; }
main > .status { margin: 10px 0; }
.err { color: var(--delete); }
.spinner { width: 12px; height: 12px; border: 2px solid var(--vscode-progressBar-background); border-right-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
.diags { display: grid; gap: 8px; }
.diags li { display: grid; gap: 4px; padding: 10px 12px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--update) 45%, transparent); background: color-mix(in srgb, var(--update) 8%, transparent); }
.diags li.error { border-color: color-mix(in srgb, var(--delete) 45%, transparent); background: color-mix(in srgb, var(--delete) 8%, transparent); }
.diags .mono { font-weight: 600; }
.notice { margin: 10px 0; } .notice.error { color: var(--vscode-errorForeground); } .notice.warn { color: var(--update); }
.run-main { flex: 1; min-width: 0; } .run-title { display: block; }
.state { flex: none; width: 8px; height: 8px; margin-top: 6px; border-radius: 50%; background: var(--vscode-descriptionForeground); }
.state.succeeded { background: var(--create); } .state.failed, .state.lost { background: var(--delete); } .state.interrupted { background: var(--update); }
.when { flex: none; color: var(--vscode-descriptionForeground); font-size: 12px; }
button { font: inherit; border-radius: 4px; padding: 4px 12px; cursor: pointer; border: 1px solid transparent; }
button:disabled { opacity: .5; cursor: default; }
footer button { min-height: 30px; }
footer button.primary, footer button.danger { flex: 1 1 150px; font-weight: 600; }
footer button.secondary { flex: 0 1 auto; }
.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
.secondary, .inline-btn { background: color-mix(in srgb, var(--vscode-button-background) 16%, transparent); color: var(--vscode-foreground); border-color: color-mix(in srgb, var(--vscode-button-background) 55%, transparent); }
:is(.secondary, .inline-btn):hover:not(:disabled) { background: color-mix(in srgb, var(--vscode-button-background) 30%, transparent); }
.danger { background: transparent; color: var(--delete); border-color: var(--delete); }
footer .danger { background: var(--delete); color: var(--vscode-button-foreground, #fff); }
.danger-zone summary { color: var(--delete); }
.check-line { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; }
.check-line svg { flex: none; margin-top: 1px; } .check-line.ok svg { color: var(--create); } .check-line.warn { color: var(--update); }
.plan-facts { display: grid; gap: 6px; padding: 10px 12px; border-radius: 6px; background: color-mix(in srgb, var(--vscode-foreground) 4%, transparent); }
.cost-line { display: flex; flex-wrap: wrap; gap: 2px 8px; font-size: 12px; } .cost-line .k { color: var(--vscode-descriptionForeground); flex: none; }
.warn-text { color: var(--update); }
.gate { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: end; padding: 10px 12px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--replace) 45%, transparent); background: color-mix(in srgb, var(--replace) 8%, transparent); }
.gate.done { border-color: color-mix(in srgb, var(--create) 45%, transparent); background: color-mix(in srgb, var(--create) 8%, transparent); }
.gate .note { margin: 0; }
.gate-bar { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--vscode-panel-border); overflow: hidden; }
.gate-bar span { display: block; height: 100%; background: var(--replace); } .gate.done .gate-bar span { background: var(--create); }
.ops li.risky { flex-wrap: wrap; }
.review { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding-left: 62px; }
.ack { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; font-size: 12px; border-radius: 999px; border: 1px solid var(--vscode-panel-border); background: transparent; color: inherit; }
.ack .box { width: 10px; height: 10px; border: 1.5px solid currentColor; border-radius: 2px; }
.ack.on { color: var(--create); border-color: color-mix(in srgb, var(--create) 50%, transparent); }
.ack svg { width: 12px; height: 12px; }
.history-line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; padding: 10px 0; border-top: 1px solid var(--vscode-panel-border); }
select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.varfile-picker { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.varfile-picker select { width: 100%; min-width: 0; padding: 6px 8px; font: inherit; font-size: 13px; color: var(--vscode-dropdown-foreground, var(--vscode-foreground)); background: var(--vscode-dropdown-background, var(--vscode-input-background)); border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent)); border-radius: 2px; }
.target-summary { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.badge { display: inline-block; padding: 1px 8px; border-radius: 9px; font-size: 12px; font-weight: 500; }
.badge.verified { background: color-mix(in srgb, var(--create) 18%, transparent); color: var(--create); }
.badge.local { background: color-mix(in srgb, var(--vscode-descriptionForeground) 18%, transparent); color: var(--vscode-foreground); }
.badge.warn { background: color-mix(in srgb, var(--update) 18%, transparent); color: var(--update); }
.badge.unresolved { background: color-mix(in srgb, var(--delete) 18%, transparent); color: var(--delete); }
.target-card, .target-row { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 10px 12px; }
.target-row summary { font-weight: 400; padding: 0; list-style: none; }
.target-row summary::-webkit-details-marker { display: none; }
.target-head { display: flex; align-items: baseline; justify-content: space-between; gap: 2px 8px; flex-wrap: wrap; }
.target-row .target-name::before { content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 8px 2px 1px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); }
.target-row[open] .target-name::before { transform: rotate(45deg); }
.target-name { font-weight: 600; }
.target-body { padding-top: 8px; }
.target-dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin: 8px 0 0; font-size: 12px; }
.target-body .target-dl { margin-top: 0; }
.target-dl dt { color: var(--vscode-descriptionForeground); }
.target-dl dd { margin: 0; min-width: 0; }
.blockers { display: grid; gap: 8px; }
.target-dl + .blockers { margin-top: 8px; }
.blocker { padding: 10px 12px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--delete) 45%, transparent); background: color-mix(in srgb, var(--delete) 8%, transparent); }
.blocker-msg { display: block; color: var(--vscode-foreground); }
.row-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.inline-btn { padding: 3px 10px; font-size: 12px; }
.shared-runs { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.shared-run-item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; text-align: left; background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border); border-radius: 4px; }
.shared-run-item:hover { background: var(--vscode-list-hoverBackground); }
.shared-run-item.selected { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
.shared-run-main { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
.shared-run-name { font-weight: 500; min-width: 0; }
.shared-detail { margin-top: 8px; padding: 8px; border: 1px solid var(--vscode-panel-border); border-radius: 4px; display: flex; flex-direction: column; gap: 4px; }
.shared-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.shared-title { font-weight: 600; }
.shared-tiles { grid-template-columns: repeat(3, 1fr); }
.pill { display: inline-block; padding: 1px 8px; border-radius: 9px; font-size: 12px; font-weight: 500; }
.pill.ok, .pill.op-applied { background: color-mix(in srgb, var(--create) 18%, transparent); color: var(--create); }
.pill.warn, .pill.op-planned, .pill.op-unknown { background: color-mix(in srgb, var(--update) 18%, transparent); color: var(--update); }
.pill.bad, .pill.op-failed, .pill.op-blocked { background: color-mix(in srgb, var(--delete) 18%, transparent); color: var(--delete); }
.pill.active, .pill.op-active { background: color-mix(in srgb, var(--vscode-progressBar-background) 20%, transparent); color: var(--vscode-progressBar-background); }
.pill.neutral, .pill.op-queued { background: color-mix(in srgb, var(--vscode-descriptionForeground) 18%, transparent); color: var(--vscode-foreground); }
.shared-ops li { align-items: flex-start; justify-content: space-between; }
.op-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.op-meta { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.load-more { margin-top: 6px; width: 100%; }
.shared-events { margin-top: 6px; border-top: 1px solid var(--vscode-panel-border); padding-top: 6px; }
.event-list { display: flex; flex-direction: column; gap: 2px; max-height: 160px; overflow: auto; }
.event-list li { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; }
.event-msg { min-width: 0; }
.batch-composer { margin: 6px 0; padding: 4px 8px; border: 1px solid var(--vscode-panel-border); border-radius: 4px; }
.batch-composer summary { font-size: 12px; font-weight: 500; text-transform: none; letter-spacing: 0; color: var(--vscode-foreground); }
.batch-composer-body { padding: 4px 0 2px; display: flex; flex-direction: column; gap: 6px; }
.batch-composer-list { display: flex; flex-direction: column; gap: 6px; margin: 2px 0; }
.batch-composer-row { display: flex; flex-direction: column; gap: 4px; padding: 4px 6px; border: 1px solid var(--vscode-panel-border); border-radius: 3px; }
.batch-arch-label { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
.batch-dep-select { width: 100%; padding: 3px 6px; font: inherit; font-size: 12px; color: var(--vscode-dropdown-foreground, var(--vscode-foreground)); background: var(--vscode-dropdown-background, var(--vscode-input-background)); border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent)); border-radius: 2px; }
.inline-note { display: inline; margin: 0; }
.batch-children { display: flex; flex-direction: column; gap: 6px; margin: 4px 0; }
.batch-child { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; border: 1px solid var(--vscode-panel-border); border-radius: 4px; }
.batch-child-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.batch-meta-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
@media (max-width: 290px) {
	.tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.ops li { flex-wrap: wrap; gap: 0 8px; }
	.ops .addr { flex-basis: 100%; }
	.review { padding-left: 0; padding-top: 4px; }
	.target-dl { grid-template-columns: minmax(0, 1fr); gap: 0; }
	.target-dl dd { margin-bottom: 6px; }
}
</style></head><body>
<main${state.focusRowId ? ` data-focus-row="${escapeHtml(state.focusRowId)}"` : ''}>${body}</main>
<footer>${footer}</footer>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
// The page is written again on every update, so a section the person opened is opened again.
document.querySelectorAll('details[data-keep]').forEach(details => {
	const kept = vscode.getState() || {};
	if (kept[details.dataset.keep]) { details.open = true; }
	details.addEventListener('toggle', () => vscode.setState({ ...(vscode.getState() || {}), [details.dataset.keep]: details.open }));
});
document.addEventListener('click', event => {
	const ack = event.target.closest('[data-ack]');
	if (ack) { vscode.postMessage({ type: 'ack', value: ack.dataset.ack, on: ack.getAttribute('aria-pressed') !== 'true' }); return; }
	const target = event.target.closest('[data-action]');
	if (target && !target.disabled && target.tagName !== 'SELECT') {
		const action = target.dataset.action;
		if (action === 'openFile') {
			const msg = { type: 'openFile', file: target.dataset.file };
			if (target.dataset.line) { msg.line = Number(target.dataset.line); }
			if (target.dataset.rowId) { msg.rowId = target.dataset.rowId; }
			vscode.postMessage(msg);
		} else if (action === 'openCloudAccounts') {
			const msg = { type: 'openCloudAccounts' };
			if (target.dataset.provider) { msg.provider = target.dataset.provider; }
			if (target.dataset.rowId) { msg.rowId = target.dataset.rowId; }
			vscode.postMessage(msg);
		} else if (action === 'selectSharedRun' || action === 'cancelSharedRun') {
			vscode.postMessage({ type: action, runId: target.dataset.runId });
		} else if (action === 'selectSharedBatch' || action === 'cancelSharedBatch') {
			vscode.postMessage({ type: action, batchId: target.dataset.batchId });
		} else if (action === 'startSharedBatch') {
			const errEl = document.getElementById('batch-composer-error');
			const setErr = text => { if (errEl) { errEl.textContent = text; errEl.hidden = !text; } };
			const checks = Array.from(document.querySelectorAll('.batch-arch-check:checked'));
			if (!checks.length) {
				setErr('Select at least one architecture for the batch.');
				return;
			}
			const selectedIds = new Set(checks.map(el => el.dataset.batchArch));
			const depById = new Map();
			const children = [];
			for (const check of checks) {
				const archId = check.dataset.batchArch;
				const sel = Array.from(document.querySelectorAll('.batch-dep-select')).find(el => el.dataset.batchDepFor === archId);
				const dep = sel && sel.value ? sel.value : '';
				if (dep && !selectedIds.has(dep)) {
					setErr('Every prerequisite architecture must also be selected in the batch.');
					return;
				}
				depById.set(archId, dep || undefined);
				children.push(dep ? { architectureId: archId, dependsOn: dep } : { architectureId: archId });
			}
			for (const child of children) {
				const seen = new Set([child.architectureId]);
				let cur = child.dependsOn;
				while (cur) {
					if (seen.has(cur)) {
						setErr('Batch dependencies cannot form a cycle.');
						return;
					}
					seen.add(cur);
					cur = depById.get(cur);
				}
			}
			setErr('');
			vscode.postMessage({ type: 'startSharedBatch', children });
		} else if (action === 'loadMoreSharedOps') {
			vscode.postMessage({ type: 'loadMoreSharedOps', runId: target.dataset.runId, cursor: target.dataset.cursor });
		} else if (action === 'approveSharedRun') {
			vscode.postMessage({ type: 'approveSharedRun', runId: target.dataset.runId, planDigest: target.dataset.planDigest });
		} else if (action === 'forgetRun') {
			vscode.postMessage({ type: 'forgetRun', runId: target.dataset.runId });
		} else {
			vscode.postMessage({ type: action });
		}
	}
	const tile = event.target.closest('[data-filter]');
	if (tile) { const on = tile.getAttribute('aria-pressed') !== 'true'; document.querySelectorAll('[data-filter]').forEach(t => t.setAttribute('aria-pressed', 'false')); tile.setAttribute('aria-pressed', String(on)); applyFilter(); }
	const sharedTile = event.target.closest('[data-shared-filter]');
	if (sharedTile) { const on = sharedTile.getAttribute('aria-pressed') !== 'true'; document.querySelectorAll('[data-shared-filter]').forEach(t => t.setAttribute('aria-pressed', 'false')); sharedTile.setAttribute('aria-pressed', String(on)); applySharedFilter(); }
});
document.addEventListener('change', event => {
	const select = event.target.closest('select[data-action="selectVarFile"]');
	if (select && !select.disabled) {
		vscode.postMessage({ type: 'selectVarFile', varFile: select.value || undefined });
	}
});
const mainEl = document.querySelector('main');
if (mainEl && mainEl.dataset.focusRow) {
	const rowId = mainEl.dataset.focusRow;
	const row = Array.from(document.querySelectorAll('[data-row-id]')).find(el => el.dataset.rowId === rowId);
	if (row) {
		const focusTarget = row.tagName === 'DETAILS' ? row.querySelector('summary') : row;
		if (focusTarget && typeof focusTarget.focus === 'function') { focusTarget.focus(); }
	}
}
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
const sharedFilter = document.getElementById('shared-filter');
function applySharedFilter() {
	const q = (sharedFilter && sharedFilter.value || '').trim().toLowerCase();
	const pressed = document.querySelector('[data-shared-filter][aria-pressed="true"]');
	const action = pressed ? pressed.dataset.sharedFilter : '';
	let shown = 0;
	document.querySelectorAll('#shared-ops li').forEach(li => { const ok = (!q || li.dataset.sharedSearch.includes(q)) && (!action || li.dataset.sharedAction === action); li.hidden = !ok; if (ok) { shown++; } });
	const none = document.getElementById('no-shared-ops'); if (none) { none.hidden = shown > 0; }
}
if (sharedFilter) { sharedFilter.addEventListener('input', applySharedFilter); }
const expiry = document.getElementById('expiry');
if (expiry) {
	const deadline = Number(expiry.dataset.deadline);
	const tick = () => { const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000)); expiry.textContent = left ? 'Plan valid for ' + Math.floor(left / 60) + ' min ' + String(left % 60).padStart(2, '0') + ' s' : 'Plan expired. Plan again before you deploy.'; if (left) { setTimeout(tick, 1000); } };
	tick();
}
</script></body></html>`;
}

