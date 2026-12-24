/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment observability for the Deployment Studio: the run's lifecycle status, the stage
 * timeline, the per-resource timeline, the log views and the sanitized export, all derived from
 * events the service reported (`pollDeployment` with `afterSeq`) and the reviewed plan.
 *
 * Rules (Dale's 13 Dec brief): nothing here invents a status, a percentage or a finish time. A
 * stage only has a start or end when one was observed. Suggested explanations for an error are
 * kept apart from the engine's own diagnostic and labelled as suggestions.
 *
 * Pure functions with no `vscode` import, so they are tested directly.
 */

import type { DeploymentDiagnostic, DeploymentEvent, DeploymentProgress, DeploymentState, PreparedDeployment } from './deployment.ts';
import type { DeploymentPhase } from './deploymentCenterModel.ts';

/** Most events kept for the live run in the extension host. */
export const MAX_LIVE_EVENTS = 4000;
/** Most events kept per run in the stored history (workspace state). */
export const MAX_STORED_EVENTS = 300;

/** Adds newly polled events in sequence order, without duplicates, keeping the newest `max`. */
export function mergeEvents(existing: readonly DeploymentEvent[], incoming: readonly DeploymentEvent[], max = MAX_LIVE_EVENTS): DeploymentEvent[] {
	if (!incoming.length) {
		return existing.slice(-max);
	}
	const last = existing.length ? existing[existing.length - 1].seq : 0;
	const fresh = incoming.filter(event => event.seq > last).sort((a, b) => a.seq - b.seq);
	return [...existing, ...fresh].slice(-max);
}

// ---- Job lifecycle -------------------------------------------------------------------------

/**
 * The whole run's lifecycle, kept apart from each resource's status. Only the states CloudForge
 * can observe today are produced: queued, initialising, validating, verifying and cancellation
 * requested are part of the vocabulary (Stage 13) but nothing reports them yet, so they are never
 * shown.
 */
export type JobStatus = 'queued' | 'initialising' | 'validating' | 'planning' | 'awaitingApproval' | 'applying' | 'verifying' | 'completed' | 'failed' | 'cancellationRequested' | 'cancelled' | 'interrupted';

export const JOB_STATUS_LABEL: Readonly<Record<JobStatus, string>> = {
	queued: 'Queued', initialising: 'Initialising', validating: 'Validating', planning: 'Planning',
	awaitingApproval: 'Awaiting approval', applying: 'Applying', verifying: 'Verifying', completed: 'Completed',
	failed: 'Failed', cancellationRequested: 'Cancellation requested', cancelled: 'Cancelled', interrupted: 'Interrupted',
};

export function jobStatus(phase: DeploymentPhase, finalState?: DeploymentState | 'lost' | 'cancelled'): JobStatus | undefined {
	switch (phase) {
		case 'idle': return finalState === 'cancelled' ? 'cancelled' : undefined;
		case 'planning': return 'planning';
		case 'planned':
		case 'confirming': return 'awaitingApproval';
		case 'running': return 'applying';
		case 'finished':
			return finalState === 'succeeded' ? 'completed'
				: finalState === 'failed' ? 'failed'
					: finalState === 'cancelled' ? 'cancelled'
						: 'interrupted';
	}
}

// ---- Stage timeline ------------------------------------------------------------------------

export type StageStatus = 'done' | 'current' | 'failed' | 'cancelled' | 'notRun';

export interface StageRow {
	readonly id: 'plan' | 'approve' | 'apply' | 'result';
	readonly label: string;
	readonly status: StageStatus;
	/** Wall clock, only when observed. */
	readonly startedAt?: number;
	readonly endedAt?: number;
	/** Measured duration, only when both ends were observed (or the service measured it). */
	readonly durationMs?: number;
	readonly warnings: number;
	readonly errors: number;
	readonly note?: string;
}

export interface StageInput {
	readonly phase: DeploymentPhase;
	readonly plan?: PreparedDeployment;
	readonly planStartedAt?: number;
	readonly preparedAt?: number;
	/** When the confirmation dialog was accepted and apply was requested (desktop clock). */
	readonly startedAt?: number;
	readonly progress?: DeploymentProgress;
	readonly events?: readonly DeploymentEvent[];
	readonly finalState?: DeploymentState | 'lost' | 'cancelled';
	readonly endedAt?: number;
	readonly now: number;
}

function countSeverity(diagnostics: readonly DeploymentDiagnostic[], severity: 'warning' | 'error'): number {
	return diagnostics.filter(d => (severity === 'error' ? d.severity === 'error' : d.severity !== 'error')).length;
}

/** Plan → Approve → Apply → Result, with the times CloudForge actually saw. */
export function stageTimeline(input: StageInput): StageRow[] {
	const { phase, plan } = input;
	const planDiagnostics = plan?.diagnostics ?? [];
	const planRow: StageRow = (() => {
		const base = { id: 'plan' as const, label: plan?.destroy ? 'Destroy plan' : 'Plan', warnings: countSeverity(planDiagnostics, 'warning'), errors: countSeverity(planDiagnostics, 'error') };
		if (phase === 'planning') {
			return { ...base, status: 'current', ...(input.planStartedAt ? { startedAt: input.planStartedAt } : {}), note: 'Refresh and state locking are on' };
		}
		if (!plan) {
			return { ...base, status: 'notRun' };
		}
		const startedAt = input.planStartedAt;
		return {
			...base,
			status: plan.status === 'failed' || plan.status === 'denied' ? 'failed' : 'done',
			...(startedAt ? { startedAt } : {}),
			...(input.preparedAt ? { endedAt: input.preparedAt } : {}),
			...(plan.durationMs !== undefined ? { durationMs: plan.durationMs } : {}),
			note: plan.status === 'failed' ? 'The plan failed' : plan.status === 'denied' ? 'Stopped by a company rule' : `${plan.engine} ${plan.engineVersion}`.trim(),
		};
	})();

	const applyStarted = input.progress?.startedAtUnixMs ?? input.startedAt;
	const approveRow: StageRow = (() => {
		const base = { id: 'approve' as const, label: 'Approve', warnings: 0, errors: 0 };
		if (phase === 'planned' || phase === 'confirming') {
			return { ...base, status: 'current', ...(input.preparedAt ? { startedAt: input.preparedAt } : {}), note: phase === 'confirming' ? 'Waiting for your confirmation' : 'Review the changes, then Deploy' };
		}
		if (input.finalState === 'cancelled') {
			return { ...base, status: 'cancelled', ...(input.preparedAt ? { startedAt: input.preparedAt } : {}), ...(input.endedAt ? { endedAt: input.endedAt } : {}), note: 'Plan discarded. Nothing was changed.' };
		}
		if (phase === 'running' || phase === 'finished') {
			return { ...base, status: 'done', ...(input.preparedAt ? { startedAt: input.preparedAt } : {}), ...(input.startedAt ? { endedAt: input.startedAt } : {}), ...(input.preparedAt && input.startedAt ? { durationMs: Math.max(0, input.startedAt - input.preparedAt) } : {}), note: 'Confirmed in the dialog that names the account' };
		}
		return { ...base, status: 'notRun' };
	})();

	const applyDiagnostics = input.progress?.diagnostics ?? [];
	const applyRow: StageRow = (() => {
		const base = { id: 'apply' as const, label: plan?.destroy ? 'Destroy' : 'Apply', warnings: countSeverity(applyDiagnostics, 'warning'), errors: Math.max(countSeverity(applyDiagnostics, 'error'), input.progress?.resources.filter(r => r.status === 'errored').length ?? 0) };
		if (phase === 'running') {
			return { ...base, status: 'current', ...(applyStarted ? { startedAt: applyStarted } : {}), note: 'Applying exactly the reviewed plan' };
		}
		if (phase === 'finished') {
			const ended = input.progress?.finishedAtUnixMs ?? input.endedAt;
			const state = input.finalState ?? input.progress?.state;
			return {
				...base,
				status: state === 'succeeded' ? 'done' : 'failed',
				...(applyStarted ? { startedAt: applyStarted } : {}),
				...(ended ? { endedAt: ended } : {}),
				...(input.progress ? { durationMs: input.progress.durationMs } : {}),
				note: state === 'succeeded' ? 'The engine reported success' : state === 'interrupted' ? 'Interrupted: the outcome is unknown' : state === 'failed' ? 'The engine reported a failure' : 'CloudForge lost track of the run',
			};
		}
		return { ...base, status: 'notRun' };
	})();

	const resultRow: StageRow = (() => {
		const base = { id: 'result' as const, label: 'Result', warnings: 0, errors: 0 };
		if (phase !== 'finished') {
			return { ...base, status: 'notRun' };
		}
		const state = input.finalState ?? input.progress?.state;
		const summary = input.progress?.changeSummary;
		return {
			...base,
			status: state === 'succeeded' ? 'done' : 'failed',
			note: state === 'succeeded'
				? (summary ? `${summary.add} added, ${summary.change} changed, ${summary.remove} destroyed (engine summary). CloudForge does not re-check the cloud after apply: plan again to compare.` : 'CloudForge does not re-check the cloud after apply: plan again to compare.')
				: 'Some resources may have changed. Plan again before retrying: a retry never reuses the old plan.',
		};
	})();
	return [planRow, approveRow, applyRow, resultRow];
}

// ---- Per-resource timeline -----------------------------------------------------------------

export interface ResourceTiming {
	readonly address: string;
	readonly action?: string;
	readonly status: 'running' | 'complete' | 'errored';
	/** ms after apply start when the engine reported the start. */
	readonly startedAtMs?: number;
	readonly endedAtMs?: number;
	/** The engine's own elapsed seconds from its last progress or completion message. */
	readonly elapsedSeconds?: number;
	readonly provisioners: readonly { readonly name: string; readonly status: string }[];
}

/** Each resource's reported start, finish and elapsed time, from the event log. */
export function resourceTimings(events: readonly DeploymentEvent[], reported: DeploymentProgress['resources'] = []): Map<string, ResourceTiming> {
	const out = new Map<string, { address: string; action?: string; status: ResourceTiming['status']; startedAtMs?: number; endedAtMs?: number; elapsedSeconds?: number; provisioners: { name: string; status: string }[] }>();
	for (const event of events) {
		if (!event.address || (event.kind !== 'resource' && event.kind !== 'progress' && event.kind !== 'provisioner')) {
			continue;
		}
		const item = out.get(event.address) ?? { address: event.address, status: 'running' as const, provisioners: [] };
		if (event.kind === 'provisioner') {
			const name = event.provisioner ?? 'provisioner';
			const existing = item.provisioners.find(p => p.name === name);
			if (existing) { existing.status = event.status ?? existing.status; } else { item.provisioners.push({ name, status: event.status ?? 'running' }); }
		} else {
			if (event.action) { item.action = event.action; }
			if (event.elapsedSeconds !== undefined) { item.elapsedSeconds = event.elapsedSeconds; }
			if (event.status === 'running' && item.startedAtMs === undefined) { item.startedAtMs = event.atMs; }
			if (event.status === 'complete' || event.status === 'errored') { item.status = event.status; item.endedAtMs = event.atMs; }
		}
		out.set(event.address, item);
	}
	// The service's resource list also carries the engine's elapsed seconds, which covers
	// resources whose events were dropped from the live window.
	for (const resource of reported) {
		const item = out.get(resource.address);
		if (!item) {
			out.set(resource.address, { address: resource.address, action: resource.action, status: resource.status, provisioners: [], ...(resource.elapsedSeconds !== undefined ? { elapsedSeconds: resource.elapsedSeconds } : {}) });
		} else if (item.elapsedSeconds === undefined && resource.elapsedSeconds !== undefined) {
			item.elapsedSeconds = resource.elapsedSeconds;
		}
	}
	return out as Map<string, ResourceTiming>;
}

/** Rebuilds resource statuses from stored events (history), the same way the service does. */
export function progressFromEvents(events: readonly DeploymentEvent[]): DeploymentProgress['resources'] {
	return [...resourceTimings(events).values()].map(t => ({ address: t.address, action: t.action ?? 'change', status: t.status }));
}

// ---- Logs ----------------------------------------------------------------------------------

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
	readonly seq: number;
	/** ms after apply start, as measured by the service. */
	readonly atMs: number;
	readonly level: LogLevel;
	readonly source: 'stage' | 'resource' | 'provisioner' | 'diagnostic' | 'summary';
	readonly address?: string;
	readonly text: string;
}

function verb(action: string | undefined, status: string | undefined): string {
	const done = status === 'complete';
	switch (action) {
		case 'create': return done ? 'Created' : 'Creating';
		case 'update': return done ? 'Updated' : 'Updating';
		case 'replace': return done ? 'Replaced' : 'Replacing';
		case 'delete': return done ? 'Destroyed' : 'Destroying';
		case 'read': return done ? 'Read' : 'Reading';
		default: return done ? 'Finished' : 'Working on';
	}
}

/** The structured log: one line per reported event, in words. */
export function logEntries(events: readonly DeploymentEvent[]): LogEntry[] {
	const out: LogEntry[] = [];
	for (const event of events) {
		const base = { seq: event.seq, atMs: event.atMs };
		switch (event.kind) {
			case 'stage':
				out.push({ ...base, source: 'stage', level: event.status === 'failed' || event.status === 'interrupted' ? 'error' : 'info', text: event.status === 'started' ? 'Apply started' : `Apply ${event.status ?? 'finished'}` });
				break;
			case 'resource':
				out.push({ ...base, source: 'resource', address: event.address, level: event.status === 'errored' ? 'error' : 'info', text: event.status === 'errored' ? `Failed: ${event.address}` : `${verb(event.action, event.status)} ${event.address}${event.status === 'complete' && event.elapsedSeconds !== undefined ? ` after ${event.elapsedSeconds} s` : ''}` });
				break;
			case 'progress':
				out.push({ ...base, source: 'resource', address: event.address, level: 'info', text: `Still ${verb(event.action, 'running').toLowerCase()} ${event.address}${event.elapsedSeconds !== undefined ? ` (${event.elapsedSeconds} s, reported by the engine)` : ''}` });
				break;
			case 'provisioner':
				out.push({ ...base, source: 'provisioner', address: event.address, level: event.status === 'errored' ? 'error' : 'info', text: `Provisioner ${event.provisioner ?? ''} ${event.status === 'complete' ? 'finished' : event.status === 'errored' ? 'failed' : 'started'} on ${event.address}`.replace(/\s+/g, ' ') });
				break;
			case 'diagnostic': {
				const d = event.diagnostic;
				if (d) {
					out.push({ ...base, source: 'diagnostic', ...(d.address ? { address: d.address } : {}), level: d.severity === 'error' ? 'error' : 'warn', text: d.summary });
				}
				break;
			}
			case 'summary':
				if (event.changeSummary) {
					out.push({ ...base, source: 'summary', level: 'info', text: `Engine summary: ${event.changeSummary.add} added, ${event.changeSummary.change} changed, ${event.changeSummary.remove} destroyed` });
				}
				break;
			case 'outputs':
				out.push({ ...base, source: 'summary', level: 'info', text: `${event.count ?? 0} outputs reported (names only; values are never read)` });
				break;
		}
	}
	return out;
}

/**
 * The raw view: each event exactly as the service sent it. The service already dropped every
 * attribute, output, id and state value; this pass also masks anything that still looks like a
 * secret, so a later service bug cannot leak through the log or an export.
 */
export function rawEventLines(events: readonly DeploymentEvent[]): string[] {
	return events.map(event => redact(JSON.stringify(event)));
}

const SECRET_PATTERNS: readonly RegExp[] = [
	// Key, then an optional closing quote (JSON keys, also escaped inside JSON strings), then the whole
	// value: a double-quoted string (escaped or not, spaces allowed), a single-quoted string, or a bare word.
	/(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|connection[_-]?string|sas)(?:\\?"|')?\s*[=:]\s*(?:\\?"(?:[^"\\]|\\(?!"))*\\?"|'[^']*'|[^\s",;]+)/gi,
	/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
	/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
	/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
	/AccountKey=[^;"\s]+/gi,
];

/** Masks credential-like text and subscription or tenant GUIDs. */
export function redact(text: string): string {
	let out = text;
	for (const pattern of SECRET_PATTERNS) {
		out = out.replace(pattern, match => {
			const at = match.search(/[=:]/);
			return at > 0 && !/^AccountKey/i.test(match) ? `${match.slice(0, at + 1)}[redacted]` : '[redacted]';
		});
	}
	return out;
}

// ---- Diagnostics: confirmed vs suggested ---------------------------------------------------

export interface DiagnosticView {
	readonly severity: 'error' | 'warning';
	/** The engine's own words (sanitized): confirmed. */
	readonly summary: string;
	readonly detail?: string;
	readonly address?: string;
	/** CloudForge's guess at a cause and next step, labelled as a suggestion. */
	readonly suggestion?: string;
}

const SUGGESTIONS: readonly { readonly test: RegExp; readonly text: string }[] = [
	{ test: /quota|limit exceeded|QuotaExceeded|exceeds.*limit/i, text: 'This often means the subscription or region quota is used up. Check the quota for this SKU and region, or pick another size or region.' },
	{ test: /already exists|AlreadyExists|ResourceGroupAlreadyExists|conflict/i, text: 'A resource with this name may already exist outside this state. Import it or choose a different name.' },
	{ test: /authoriz|forbidden|AuthorizationFailed|AccessDenied|permission/i, text: 'The signed-in account may lack a role on this scope. Check its role assignments.' },
	{ test: /not registered|MissingSubscriptionRegistration/i, text: 'The resource provider may not be registered for this subscription. Register it, then plan again.' },
	{ test: /lock|state.*locked|ConditionalCheckFailed/i, text: 'Another run may hold the state lock. Wait for it to finish; force-unlock only if you are sure nothing else is running.' },
	{ test: /not available|SkuNotAvailable|unsupported.*region|LocationNotAvailable/i, text: 'This SKU may not be offered in this region or zone. Try another size, zone or region.' },
	{ test: /timeout|timed out|context deadline/i, text: 'The provider timed out. The resource may still be finishing in the cloud: plan again to see its real state.' },
	{ test: /invalid|InvalidParameter|validation/i, text: 'A value may not be accepted by the provider. Check the attribute named in the detail.' },
];

export function diagnosticViews(diagnostics: readonly DeploymentDiagnostic[]): DiagnosticView[] {
	return diagnostics.map(d => {
		const haystack = `${d.summary} ${d.detail ?? ''}`;
		const suggestion = d.severity === 'error' ? SUGGESTIONS.find(rule => rule.test.test(haystack))?.text : undefined;
		return {
			severity: d.severity === 'error' ? 'error' : 'warning',
			summary: redact(d.summary),
			...(d.detail ? { detail: redact(d.detail) } : {}),
			...(d.address ? { address: d.address } : {}),
			...(suggestion ? { suggestion } : {}),
		};
	});
}

// ---- Export --------------------------------------------------------------------------------

export interface RunExport {
	readonly format: 'cloudforge.deployment-run';
	readonly version: 1;
	readonly architectureName: string;
	readonly kind: 'deploy' | 'destroy';
	readonly status: string;
	readonly engine?: string;
	readonly target?: string;
	readonly startedAt?: string;
	readonly durationMs?: number;
	readonly operations: readonly { readonly address: string; readonly action: string; readonly status?: string }[];
	readonly diagnostics: readonly DiagnosticView[];
	readonly events: readonly DeploymentEvent[];
	readonly note: string;
}

/** A shareable record of one run: addresses, actions, statuses, times and sanitized diagnostics. */
export function buildRunExport(input: { architectureName: string; destroy: boolean; status: string; engine?: string; target?: string; startedAt?: number; durationMs?: number; operations: readonly { address: string; action: string; status?: string }[]; diagnostics: readonly DeploymentDiagnostic[]; events: readonly DeploymentEvent[] }): RunExport {
	const events = rawEventLines(input.events).map(line => JSON.parse(line) as DeploymentEvent);
	return {
		format: 'cloudforge.deployment-run',
		version: 1,
		architectureName: input.architectureName,
		kind: input.destroy ? 'destroy' : 'deploy',
		status: input.status,
		...(input.engine ? { engine: input.engine } : {}),
		...(input.target ? { target: redact(input.target) } : {}),
		...(input.startedAt ? { startedAt: new Date(input.startedAt).toISOString() } : {}),
		...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
		operations: input.operations.map(op => ({ ...op })),
		diagnostics: diagnosticViews(input.diagnostics),
		events,
		note: 'Exported by CloudForge. Contains resource addresses, actions, statuses and sanitized diagnostics only: no attribute, output, state or credential values.',
	};
}
