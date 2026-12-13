/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Center state: readiness checks, the reviewed plan, live progress and a short run
 * history for one architecture. Pure functions so the view and the tests share one model. The
 * confirmation token never reaches this model (Electron main strips it); nothing here is sent to
 * the cloud, and run history keeps only counts, times, the engine and the account display name.
 */

import type { DeploymentActionKind, DeploymentProgress, DeploymentState, PreparedDeployment } from './deployment.ts';

export type DeploymentPhase = 'idle' | 'planning' | 'planned' | 'confirming' | 'running' | 'finished';

export type CheckTone = 'ok' | 'warn' | 'block';

export interface ReadinessCheck {
	readonly id: 'architecture' | 'canvas' | 'editors' | 'accounts';
	readonly tone: CheckTone;
	readonly label: string;
	readonly detail?: string;
}

export interface ReadinessInput {
	readonly architectureName?: string;
	readonly saveInFlight: boolean;
	readonly canvasUnsaved: boolean;
	readonly editorsUnsaved: boolean;
	/** Display names of the linked cloud accounts the plan would sign in with (`Azure: EXN-Dev`). */
	readonly linkedAccounts: readonly string[];
	/** Clouds the architecture uses that have no linked account (`aws`). */
	readonly unlinkedClouds: readonly string[];
}

export function readinessChecks(input: ReadinessInput): ReadinessCheck[] {
	if (!input.architectureName) {
		return [{ id: 'architecture', tone: 'block', label: 'No architecture open', detail: 'Open an architecture in Studio to plan a deployment.' }];
	}
	const checks: ReadinessCheck[] = [{ id: 'architecture', tone: 'ok', label: input.architectureName }];
	checks.push(input.saveInFlight
		? { id: 'canvas', tone: 'block', label: 'Saving to Terraform…', detail: 'Wait for the save to finish.' }
		: input.canvasUnsaved
			? { id: 'canvas', tone: 'block', label: 'Studio has unsaved changes', detail: 'CloudForge only deploys saved files. Save the canvas first.' }
			: { id: 'canvas', tone: 'ok', label: 'Canvas saved to Terraform' });
	checks.push(input.editorsUnsaved
		? { id: 'editors', tone: 'block', label: 'Unsaved Terraform editors', detail: 'Save or discard them first.' }
		: { id: 'editors', tone: 'ok', label: 'Terraform files saved' });
	if (input.linkedAccounts.length) {
		checks.push({ id: 'accounts', tone: input.unlinkedClouds.length ? 'warn' : 'ok', label: input.linkedAccounts.join(' · '), ...(input.unlinkedClouds.length ? { detail: `No linked account for ${input.unlinkedClouds.join(', ')}: the plan uses your CLI's default sign-in for it.` } : {}) });
	} else {
		checks.push({ id: 'accounts', tone: 'warn', label: 'No linked cloud account', detail: input.unlinkedClouds.length ? `The plan uses your CLI's default sign-in for ${input.unlinkedClouds.join(', ')}. Link an account in Cloud Accounts to pin it.` : 'Only local providers are used.' });
	}
	return checks;
}

export function canPlan(checks: readonly ReadinessCheck[]): boolean {
	return checks.length > 0 && checks.every(check => check.tone !== 'block');
}

export interface ReviewedPlan {
	readonly plan: PreparedDeployment;
	readonly architectureId: string;
	readonly architectureName: string;
	readonly preparedAt: number;
}

/** Seconds left before the service drops the saved plan, or undefined when it did not say. */
export function secondsLeft(reviewed: ReviewedPlan, now: number): number | undefined {
	if (reviewed.plan.expiresInSeconds === undefined) {
		return undefined;
	}
	return Math.max(0, Math.floor((reviewed.preparedAt + reviewed.plan.expiresInSeconds * 1000 - now) / 1000));
}

export const ACTION_ORDER: readonly DeploymentActionKind[] = ['create', 'update', 'replace', 'delete', 'read', 'noOp'];

export const ACTION_LABEL: Readonly<Record<DeploymentActionKind, string>> = {
	create: 'Create', update: 'Update', replace: 'Replace', delete: 'Destroy', read: 'Read', noOp: 'No change',
};

export interface ChangeGroup {
	readonly action: DeploymentActionKind;
	readonly label: string;
	readonly addresses: readonly string[];
}

/** Groups the plan's operations by action in a fixed, risk-first order; reads and no-ops last. */
export function groupChanges(plan: PreparedDeployment): ChangeGroup[] {
	const byAction = new Map<DeploymentActionKind, string[]>();
	for (const change of plan.changes) {
		const list = byAction.get(change.actionKind) ?? [];
		list.push(change.address);
		byAction.set(change.actionKind, list);
	}
	const order: readonly DeploymentActionKind[] = ['delete', 'replace', 'create', 'update', 'read', 'noOp'];
	return order.filter(action => byAction.has(action)).map(action => ({ action, label: ACTION_LABEL[action], addresses: [...byAction.get(action)!].sort() }));
}

/** True when the plan removes or replaces anything, so the view can say so before Deploy. */
export function isDestructive(plan: PreparedDeployment): boolean {
	return plan.summary.delete > 0 || plan.summary.replace > 0;
}

/** Resource rows for the live list: counts per status and the resources still running first. */
export function progressCounts(progress: DeploymentProgress): { running: number; complete: number; errored: number } {
	let running = 0, complete = 0, errored = 0;
	for (const resource of progress.resources) {
		if (resource.status === 'running') { running++; } else if (resource.status === 'complete') { complete++; } else { errored++; }
	}
	return { running, complete, errored };
}

// ---- Run history ---------------------------------------------------------------------------

export interface RunRecord {
	readonly id: string;
	readonly architectureId: string;
	readonly architectureName: string;
	readonly kind: 'deploy' | 'destroy';
	readonly state: DeploymentState | 'lost';
	readonly startedAt: number;
	readonly durationMs: number;
	readonly engine: string;
	readonly add: number;
	readonly change: number;
	readonly remove: number;
	readonly errors: number;
	/** Account display names (`azure: EXN-Dev`), never the signed-in user. */
	readonly target: string;
}

export const MAX_RUNS = 30;

const ID_RE = /^[0-9a-f]{32}$/;
const RUN_STATES: ReadonlySet<string> = new Set(['running', 'succeeded', 'failed', 'interrupted', 'lost']);

function str(value: unknown, max: number): string | undefined {
	return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

function nat(value: unknown): number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** Validates history read back from workspace state (untrusted: any extension version wrote it). */
export function parseRunHistory(value: unknown): RunRecord[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const out: RunRecord[] = [];
	for (const raw of value.slice(0, MAX_RUNS)) {
		if (!raw || typeof raw !== 'object') { continue; }
		const r = raw as Record<string, unknown>;
		const id = str(r.id, 32);
		const architectureId = str(r.architectureId, 128);
		const state = str(r.state, 16);
		if (!id || !ID_RE.test(id) || !architectureId || !state || !RUN_STATES.has(state) || (r.kind !== 'deploy' && r.kind !== 'destroy')) { continue; }
		out.push({
			id, architectureId, architectureName: str(r.architectureName, 160) ?? architectureId,
			kind: r.kind, state: state as RunRecord['state'], startedAt: nat(r.startedAt), durationMs: nat(r.durationMs),
			engine: str(r.engine, 48) ?? '', add: nat(r.add), change: nat(r.change), remove: nat(r.remove), errors: nat(r.errors),
			target: str(r.target, 400) ?? '',
		});
	}
	return out;
}

export function recordRun(history: readonly RunRecord[], record: RunRecord): RunRecord[] {
	return [record, ...history.filter(item => item.id !== record.id)].slice(0, MAX_RUNS);
}

export function runFromProgress(reviewed: ReviewedPlan, startedAt: number, target: string, progress: DeploymentProgress | undefined, now: number): RunRecord {
	const plan = reviewed.plan;
	return {
		id: plan.deploymentId ?? '0'.repeat(32),
		architectureId: reviewed.architectureId,
		architectureName: reviewed.architectureName,
		kind: plan.destroy ? 'destroy' : 'deploy',
		state: progress ? progress.state : 'lost',
		startedAt,
		durationMs: progress ? progress.durationMs : Math.max(0, now - startedAt),
		engine: `${plan.engine} ${plan.engineVersion}`.trim(),
		add: progress?.changeSummary?.add ?? 0,
		change: progress?.changeSummary?.change ?? 0,
		remove: progress?.changeSummary?.remove ?? 0,
		errors: progress ? progress.resources.filter(resource => resource.status === 'errored').length + progress.diagnostics.filter(d => d.severity === 'error').length : 0,
		target,
	};
}

export function formatDuration(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) { return `${seconds} s`; }
	const minutes = Math.floor(seconds / 60);
	return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
}

export function describeRunState(state: RunRecord['state'], kind: RunRecord['kind']): string {
	const verb = kind === 'destroy' ? 'Destroy' : 'Deploy';
	switch (state) {
		case 'succeeded': return `${verb} succeeded`;
		case 'failed': return `${verb} failed`;
		case 'interrupted': return `${verb} interrupted`;
		case 'running': return `${verb} running`;
		default: return `${verb} outcome unknown`;
	}
}

// ---- View state ----------------------------------------------------------------------------

export interface DeploymentCenterState {
	readonly phase: DeploymentPhase;
	readonly architectureId?: string;
	readonly checks: readonly ReadinessCheck[];
	readonly reviewed?: ReviewedPlan;
	readonly progress?: DeploymentProgress;
	/** The last finished run in this window, kept on screen until the next plan. */
	readonly finished?: RunRecord;
	readonly history: readonly RunRecord[];
	/** One-line note under the actions (an error, a cancel, "nothing to deploy"). */
	readonly notice?: { readonly tone: 'info' | 'warn' | 'error'; readonly text: string };
	readonly now: number;
}
