/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Stage 15 guarded first deploy: strict parsers and text for `prepareDeployment` and
 * `pollDeployment` replies. The confirmation itself happens in a native dialog owned by
 * Electron main; this extension never sees the confirmation token.
 */

export type DeploymentActionKind = 'create' | 'update' | 'replace' | 'delete' | 'read' | 'noOp';

export interface DeploymentTarget {
	readonly provider: string;
	readonly alias?: string;
	readonly targetName?: string;
	readonly signedInAs?: string;
}

export interface DeploymentDiagnostic {
	readonly severity: string;
	readonly summary: string;
	readonly detail?: string;
	readonly address?: string;
}

export interface PreparedDeployment {
	readonly status: 'ready' | 'noChanges' | 'failed';
	readonly destroy: boolean;
	readonly deploymentId?: string;
	readonly planDigest?: string;
	readonly engine: string;
	readonly engineVersion: string;
	readonly summary: { readonly create: number; readonly update: number; readonly replace: number; readonly delete: number };
	readonly changes: readonly { readonly address: string; readonly actionKind: DeploymentActionKind }[];
	readonly targets: readonly DeploymentTarget[];
	readonly diagnostics: readonly DeploymentDiagnostic[];
	readonly expiresInSeconds?: number;
	/** How long plan + show took in the service. */
	readonly durationMs?: number;
}

export type DeploymentState = 'running' | 'succeeded' | 'failed' | 'interrupted';

export type DeploymentEventKind = 'stage' | 'resource' | 'progress' | 'provisioner' | 'diagnostic' | 'summary' | 'outputs';

/**
 * One live event from `pollDeployment` (`afterSeq`): built by the service from an `apply -json`
 * message. Addresses, actions, statuses, the engine's own elapsed seconds and sanitized
 * diagnostics only.
 */
export interface DeploymentEvent {
	readonly seq: number;
	/** Milliseconds since apply started, measured by the service. */
	readonly atMs: number;
	readonly kind: DeploymentEventKind;
	readonly address?: string;
	readonly action?: string;
	readonly status?: string;
	readonly elapsedSeconds?: number;
	readonly stage?: string;
	readonly provisioner?: string;
	readonly diagnostic?: DeploymentDiagnostic;
	readonly changeSummary?: { readonly add: number; readonly change: number; readonly remove: number };
	readonly count?: number;
	readonly engineAt?: string;
}

export type DeploymentResourceStatus = 'running' | 'complete' | 'errored';

/** One resource operation as the engine reported it; times are the engine's own timestamps. */
export interface DeploymentResource {
	readonly address: string;
	readonly action: string;
	readonly status: DeploymentResourceStatus;
	readonly startedAt?: string;
	readonly finishedAt?: string;
	readonly elapsedSeconds?: number;
}

/** A normalised apply event (built by the service from fields, never from raw engine text). */
export interface CanvasDeploymentEvent {
	readonly seq: number;
	readonly kind: DeploymentResourceStatus | 'diagnostic' | 'summary';
	readonly at?: string;
	readonly address?: string;
	readonly action?: string;
	readonly elapsedSeconds?: number;
	readonly severity?: string;
	readonly summary?: string;
}

export interface DeploymentProgress {
	readonly deploymentId: string;
	readonly state: DeploymentState;
	readonly destroy: boolean;
	readonly durationMs: number;
	/** `elapsedSeconds` is the engine's own count for the resource, when it reported one. */
	readonly resources: readonly DeploymentResource[];
	readonly truncated?: boolean;
	readonly changeSummary?: { readonly add: number; readonly change: number; readonly remove: number };
	readonly outputs: readonly { readonly name: string; readonly sensitive: boolean }[];
	readonly diagnostics: readonly DeploymentDiagnostic[];
	/** Wall clock time the service started apply, when it said. */
	readonly startedAtUnixMs?: number;
	readonly finishedAtUnixMs?: number;
	/** Present only when polled with `afterSeq`. */
	readonly events?: readonly DeploymentEvent[];
	readonly nextSeq?: number;
	readonly cursorGap?: boolean;
}

const actionKinds: ReadonlySet<string> = new Set(['create', 'update', 'replace', 'delete', 'read', 'noOp']);
const states: ReadonlySet<string> = new Set(['running', 'succeeded', 'failed', 'interrupted']);
const resourceStatuses: ReadonlySet<string> = new Set(['running', 'complete', 'errored']);
const maxItems = 500;
const maxEvents = 2000;

/** An engine timestamp (RFC 3339) or nothing. */
function timestamp(value: unknown): string | undefined {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(value) ? value : undefined;
}

function optionalCount(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 512): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const cleaned = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim();
	return cleaned ? cleaned.slice(0, max) : undefined;
}

function count(value: unknown): number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function parseDiagnostics(value: unknown): DeploymentDiagnostic[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.slice(0, 100).filter(isRecord).flatMap(item => {
		const summary = text(item.summary);
		if (!summary) {
			return [];
		}
		const detail = text(item.detail);
		const address = text(item.address);
		return [{ severity: text(item.severity, 16) ?? 'error', summary, ...(detail ? { detail } : {}), ...(address ? { address } : {}) }];
	});
}

function parseTargets(value: unknown): DeploymentTarget[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.slice(0, 8).filter(isRecord).flatMap(item => {
		const provider = text(item.provider, 16);
		if (!provider) {
			return [];
		}
		const alias = text(item.alias, 64);
		const targetName = text(item.targetName, 160);
		const signedInAs = text(item.signedInAs, 160);
		return [{ provider, ...(alias ? { alias } : {}), ...(targetName ? { targetName } : {}), ...(signedInAs ? { signedInAs } : {}) }];
	});
}

/** Strictly parses a `prepareDeployment` reply. A token, if one slipped through, is dropped. */
export function parsePreparedDeployment(value: unknown): PreparedDeployment | undefined {
	if (!isRecord(value) || (value.status !== 'ready' && value.status !== 'noChanges' && value.status !== 'failed')) {
		return undefined;
	}
	const ready = value.status === 'ready';
	if (ready && (typeof value.deploymentId !== 'string' || !/^[0-9a-f]{32}$/.test(value.deploymentId))) {
		return undefined;
	}
	const summary = isRecord(value.summary) ? value.summary : {};
	const changes = Array.isArray(value.resourceChanges)
		? value.resourceChanges.slice(0, maxItems).filter(isRecord).flatMap(item => {
			const address = text(item.address);
			return address && typeof item.actionKind === 'string' && actionKinds.has(item.actionKind)
				? [{ address, actionKind: item.actionKind as DeploymentActionKind }]
				: [];
		})
		: [];
	return {
		status: value.status,
		destroy: value.destroy === true,
		...(ready ? { deploymentId: value.deploymentId as string } : {}),
		...(typeof value.planDigest === 'string' && /^[0-9a-f]{64}$/.test(value.planDigest) ? { planDigest: value.planDigest } : {}),
		engine: value.engine === 'openTofu' ? 'OpenTofu' : 'Terraform',
		engineVersion: text(value.engineVersion, 32) ?? '',
		summary: { create: count(summary.create), update: count(summary.update), replace: count(summary.replace), delete: count(summary.delete) },
		changes,
		targets: parseTargets(value.cloudTargets),
		diagnostics: parseDiagnostics(value.diagnostics),
		...(typeof value.expiresInSeconds === 'number' ? { expiresInSeconds: count(value.expiresInSeconds) } : {}),
		...(typeof value.durationMs === 'number' ? { durationMs: count(value.durationMs) } : {}),
	};
}

const eventKinds: ReadonlySet<string> = new Set(['stage', 'resource', 'progress', 'provisioner', 'diagnostic', 'summary', 'outputs']);

function parseEvents(value: unknown): DeploymentEvent[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.slice(0, 512).filter(isRecord).flatMap(item => {
		if (typeof item.kind !== 'string' || !eventKinds.has(item.kind) || typeof item.seq !== 'number' || !Number.isSafeInteger(item.seq) || item.seq < 1) {
			return [];
		}
		const address = text(item.address);
		const action = text(item.action, 32);
		const status = text(item.status, 32);
		const stage = text(item.stage, 32);
		const provisioner = text(item.provisioner, 64);
		const diagnostic = isRecord(item.diagnostic) ? parseDiagnostics([item.diagnostic])[0] : undefined;
		const change = isRecord(item.changeSummary) ? item.changeSummary : undefined;
		const engineAt = timestamp(item.engineAt);
		const event: DeploymentEvent = {
			...(engineAt ? { engineAt } : {}),
			seq: item.seq,
			atMs: count(item.atMs),
			kind: item.kind as DeploymentEventKind,
			...(address ? { address } : {}),
			...(action ? { action } : {}),
			...(status ? { status } : {}),
			...(typeof item.elapsedSeconds === 'number' ? { elapsedSeconds: count(item.elapsedSeconds) } : {}),
			...(stage ? { stage } : {}),
			...(provisioner ? { provisioner } : {}),
			...(diagnostic ? { diagnostic } : {}),
			...(change ? { changeSummary: { add: count(change.add), change: count(change.change), remove: count(change.remove) } } : {}),
			...(typeof item.count === 'number' ? { count: count(item.count) } : {}),
		};
		return [event];
	});
}

/** Strictly parses a `startDeployment` or `pollDeployment` reply. */
export function parseDeploymentProgress(value: unknown): DeploymentProgress | undefined {
	if (!isRecord(value) || typeof value.deploymentId !== 'string' || !/^[0-9a-f]{32}$/.test(value.deploymentId) || typeof value.state !== 'string' || !states.has(value.state)) {
		return undefined;
	}
	const resources = Array.isArray(value.resources)
		? value.resources.slice(0, maxItems).filter(isRecord).flatMap(item => {
			const address = text(item.address);
			const action = text(item.action, 32) ?? 'change';
			if (!address || typeof item.status !== 'string' || !resourceStatuses.has(item.status)) {
				return [];
			}
			const startedAt = timestamp(item.startedAt);
			const finishedAt = timestamp(item.finishedAt);
			const elapsedSeconds = optionalCount(item.elapsedSeconds);
			return [{ address, action, status: item.status as DeploymentResourceStatus, ...(startedAt ? { startedAt } : {}), ...(finishedAt ? { finishedAt } : {}), ...(elapsedSeconds !== undefined ? { elapsedSeconds } : {}) }];
		})
		: [];
	const outputs = Array.isArray(value.outputs)
		? value.outputs.slice(0, 200).filter(isRecord).flatMap(item => {
			const name = text(item.name, 128);
			return name ? [{ name, sensitive: item.sensitive !== false }] : [];
		})
		: [];
	const change = isRecord(value.changeSummary) ? value.changeSummary : undefined;
	return {
		deploymentId: value.deploymentId,
		state: value.state as DeploymentState,
		destroy: value.destroy === true,
		durationMs: count(value.durationMs),
		resources,
		...(change ? { changeSummary: { add: count(change.add), change: count(change.change), remove: count(change.remove) } } : {}),
		outputs,
		diagnostics: parseDiagnostics(value.diagnostics),
		...(typeof value.startedAtUnixMs === 'number' && value.startedAtUnixMs > 0 ? { startedAtUnixMs: count(value.startedAtUnixMs) } : {}),
		...(typeof value.finishedAtUnixMs === 'number' && value.finishedAtUnixMs > 0 ? { finishedAtUnixMs: count(value.finishedAtUnixMs) } : {}),
		...(Array.isArray(value.events) ? { events: parseEvents(value.events) } : {}),
		...(typeof value.nextSeq === 'number' ? { nextSeq: count(value.nextSeq) } : {}),
		...(value.cursorGap === true ? { cursorGap: true } : {}),
		...(value.truncated === true ? { truncated: true } : {}),
	};
}

/**
 * Where a guarded deploy has got to, from planning to the engine's final state. `planExpired`
 * means the reviewed plan could not be used (nothing ran); `lost` means polling stopped
 * answering, so the outcome is unknown.
 */
export type DeploymentStage = 'planning' | 'planFailed' | 'noChanges' | 'awaitingApproval' | 'cancelled' | 'planExpired' | 'applying' | 'succeeded' | 'failed' | 'interrupted' | 'lost';

/**
 * What the Studio's Deployment Centre shows for one deploy or destroy. Times are this window's
 * clock in epoch milliseconds; resource times inside `progress` are the engine's. The account
 * names who is signed in only in the native confirmation, so `signedInAs` is left out here.
 */
export interface DeploymentView {
	readonly architectureId: string;
	readonly architectureName: string;
	readonly destroy: boolean;
	readonly stage: DeploymentStage;
	readonly engine?: string;
	readonly engineVersion?: string;
	readonly deploymentId?: string;
	readonly targets: readonly Omit<DeploymentTarget, 'signedInAs'>[];
	readonly changes: PreparedDeployment['changes'];
	readonly planDiagnostics: readonly DeploymentDiagnostic[];
	readonly times: { readonly planStarted: number; readonly planFinished?: number; readonly applyStarted?: number; readonly finished?: number };
	readonly progress?: Omit<DeploymentProgress, 'events' | 'truncated'> & { readonly events: readonly CanvasDeploymentEvent[]; readonly truncated: boolean };
}

/** The view after a plan reply: failed, nothing to do, or waiting for the native confirmation. */
export function viewForPlan(base: DeploymentView, plan: PreparedDeployment, now: number): DeploymentView {
	return {
		...base,
		stage: plan.status === 'failed' ? 'planFailed' : plan.status === 'noChanges' || !plan.deploymentId ? 'noChanges' : 'awaitingApproval',
		engine: plan.engine,
		engineVersion: plan.engineVersion,
		...(plan.deploymentId ? { deploymentId: plan.deploymentId } : {}),
		targets: plan.targets.map(({ signedInAs: _signedInAs, ...target }) => target),
		changes: plan.changes,
		planDiagnostics: plan.diagnostics,
		times: { ...base.times, planFinished: now },
	};
}

/** The view after a poll; `undefined` progress means polling failed and the outcome is unknown. */
export function viewForProgress(base: DeploymentView, progress: DeploymentProgress | undefined, now: number): DeploymentView {
	if (!progress) {
		return { ...base, stage: 'lost', times: { ...base.times, finished: now } };
	}
	const stage: DeploymentStage = progress.state === 'running' ? 'applying' : progress.state;
	const stream = progress.events ?? [];
	const events = stream.slice(-maxEvents).flatMap((event): CanvasDeploymentEvent[] => {
		const { seq, address, action, elapsedSeconds, engineAt, diagnostic, status } = event;
		if (event.kind === 'resource' && (status === 'running' || status === 'complete' || status === 'errored')) {
			return [{ seq, kind: status, address, action, ...(engineAt ? { at: engineAt } : {}), ...(elapsedSeconds !== undefined ? { elapsedSeconds } : {}) }];
		}
		if (event.kind === 'diagnostic' && diagnostic) {
			return [{ seq, kind: 'diagnostic', severity: diagnostic.severity, summary: diagnostic.summary, address: diagnostic.address ?? address }];
		}
		return event.kind === 'summary' ? [{ seq, kind: 'summary' }] : [];
	});
	const truncated = !!progress.truncated || !!progress.cursorGap || stream.length > maxEvents;
	return { ...base, stage, progress: { ...progress, events, truncated }, times: stage === 'applying' ? base.times : { ...base.times, finished: now } };
}

export function describeTargets(targets: readonly DeploymentTarget[]): string {
	if (!targets.length) {
		return 'no linked cloud account (local providers only)';
	}
	return targets.map(target => `${target.provider}${target.alias ? ` (${target.alias})` : ''}: ${target.targetName ?? 'unknown target'}${target.signedInAs ? `, signed in as ${target.signedInAs}` : ''}`).join('; ');
}

export function formatPreparedDeployment(prepared: PreparedDeployment, architectureName: string): string {
	const lines = [
		`${prepared.destroy ? 'Destroy' : 'Deploy'} plan for ${architectureName}`,
		`Engine: ${prepared.engine} ${prepared.engineVersion}`.trimEnd(),
		`Account: ${describeTargets(prepared.targets)}`,
		`Changes: ${prepared.summary.create} to create, ${prepared.summary.update} to update, ${prepared.summary.replace} to replace, ${prepared.summary.delete} to destroy`,
	];
	if (prepared.planDigest) {
		lines.push(`Plan digest: ${prepared.planDigest}`);
	}
	const changed = prepared.changes.filter(change => change.actionKind !== 'noOp' && change.actionKind !== 'read');
	if (changed.length) {
		lines.push('', ...changed.map(change => `  ${change.actionKind.padEnd(8)} ${change.address}`));
	}
	if (prepared.diagnostics.length) {
		lines.push('', 'Diagnostics:', ...prepared.diagnostics.map(d => `  [${d.severity}] ${d.address ? `${d.address}: ` : ''}${d.summary}${d.detail ? ` — ${d.detail}` : ''}`));
	}
	return lines.join('\n') + '\n';
}

export function formatDeploymentResult(progress: DeploymentProgress): string {
	const verb = progress.destroy ? 'Destroy' : 'Deploy';
	const headline = progress.state === 'succeeded'
		? `${verb} succeeded`
		: progress.state === 'interrupted'
			? `${verb} was interrupted: the outcome is unknown and some resources may have changed. Review the state and plan again before retrying.`
			: progress.state === 'failed'
				? `${verb} failed: some resources may have changed. Plan again before retrying.`
				: `${verb} is running`;
	const lines = [`${headline} (${Math.round(progress.durationMs / 1000)} s)`];
	if (progress.changeSummary) {
		lines.push(`Applied: ${progress.changeSummary.add} added, ${progress.changeSummary.change} changed, ${progress.changeSummary.remove} destroyed`);
	}
	if (progress.resources.length) {
		lines.push('', ...progress.resources.map(r => `  ${r.status.padEnd(8)} ${r.action.padEnd(8)} ${r.address}`));
	}
	if (progress.outputs.length) {
		lines.push('', `Outputs (values stay in local state): ${progress.outputs.map(o => o.sensitive ? `${o.name} (sensitive)` : o.name).join(', ')}`);
	}
	if (progress.diagnostics.length) {
		lines.push('', 'Diagnostics:', ...progress.diagnostics.map(d => `  [${d.severity}] ${d.address ? `${d.address}: ` : ''}${d.summary}${d.detail ? ` — ${d.detail}` : ''}`));
	}
	return lines.join('\n') + '\n';
}
