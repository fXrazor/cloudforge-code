/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Run history of the open project, for the Runs page of the Deployment Studio: this window's runs
 * (workspace state) and the shared runs and batches (the deployment coordinator) in one list.
 * Pure functions, no `vscode` import. Shared by the extension host and the Studio bundle.
 */

import { isCoordinatorBatchActive, isCoordinatorRunActive, type CoordinatorBatchSnapshot, type CoordinatorBatchStatus, type CoordinatorBatchSummary, type CoordinatorGetRunResult, type CoordinatorOperation, type CoordinatorRunStatus, type CoordinatorRunSummary } from './coordinatorClient.ts';
import { ACTION_LABEL, describeRunState, type RunRecord } from './deploymentCenterModel.ts';
import { diagnosticViews, progressFromEvents, type DiagnosticView } from './deployObservability.ts';

/** `attention`: the outcome is not certain, so CloudForge keeps the record. */
export type RunOutcome = 'succeeded' | 'failed' | 'cancelled' | 'active' | 'attention';

export interface RunRow {
	/** `run:<id>`, `shared:<id>` or `batch:<id>`. */
	readonly key: string;
	readonly kind: 'run' | 'shared' | 'batch';
	readonly title: string;
	readonly architectures: readonly string[];
	readonly outcome: RunOutcome;
	readonly startedAt: number;
	readonly durationMs?: number;
	readonly summary: string;
	/** The run kept enough to draw its graph again. */
	readonly openable: boolean;
	readonly deletable: boolean;
}

export interface RunDetail {
	readonly key: string;
	readonly facts: readonly (readonly [label: string, value: string])[];
	readonly operations: readonly { readonly address: string; readonly action: string; readonly status?: string }[];
	/** More operations exist than are listed here. */
	readonly more?: boolean;
	readonly problems: readonly DiagnosticView[];
	readonly note?: string;
}

const LOCAL_OUTCOME: Record<RunRecord['state'], RunOutcome> = { succeeded: 'succeeded', failed: 'failed', cancelled: 'cancelled', running: 'active', interrupted: 'attention', lost: 'attention' };

function sharedOutcome(status: CoordinatorRunStatus | CoordinatorBatchStatus, active: boolean): RunOutcome {
	if (active) { return 'active'; }
	switch (status) {
		case 'succeeded': return 'succeeded';
		case 'cancelled': return 'cancelled';
		case 'interrupted': return 'attention';
		default: return 'failed';
	}
}

const OUTCOME_TITLE: Record<string, string> = { succeeded: 'succeeded', failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted', blocked: 'blocked', partiallyCompleted: 'partly completed', awaitingApproval: 'waiting for approval' };

function time(iso: string): number {
	const parsed = Date.parse(iso);
	return Number.isFinite(parsed) ? parsed : 0;
}

function countWords(counts: readonly (readonly [number, string])[]): string {
	return counts.filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`).join(', ');
}

/** Every run of the project, newest first. */
export function runRows(runs: readonly RunRecord[], sharedRuns: readonly CoordinatorRunSummary[], batches: readonly CoordinatorBatchSummary[]): RunRow[] {
	const rows: RunRow[] = [
		...runs.map((run): RunRow => ({
			key: `run:${run.id}`, kind: 'run', title: describeRunState(run.state, run.kind), architectures: [run.architectureName],
			outcome: LOCAL_OUTCOME[run.state], startedAt: run.startedAt, durationMs: run.durationMs,
			summary: run.state === 'cancelled' ? 'Nothing applied' : countWords([[run.add, 'added'], [run.change, 'changed'], [run.remove, 'destroyed'], [run.errors, run.errors === 1 ? 'error' : 'errors']]) || (run.state === 'succeeded' ? 'Nothing changed' : 'No changes reported'),
			openable: !!run.operations, deletable: run.state !== 'running',
		})),
		...sharedRuns.map((run): RunRow => {
			const active = isCoordinatorRunActive(run.status);
			return {
				key: `shared:${run.runId}`, kind: 'shared', title: `Shared run ${OUTCOME_TITLE[run.status] ?? run.status}`, architectures: [run.displayName],
				outcome: sharedOutcome(run.status, active), startedAt: time(run.createdAt), ...(active ? {} : { durationMs: Math.max(0, time(run.updatedAt) - time(run.createdAt)) }),
				summary: '', openable: false, deletable: !active && run.status !== 'interrupted',
			};
		}),
		...batches.map((batch): RunRow => {
			const active = isCoordinatorBatchActive(batch.status);
			const done = batch.children.filter(child => child.status === 'succeeded').length;
			return {
				key: `batch:${batch.batchId}`, kind: 'batch', title: `Shared batch ${OUTCOME_TITLE[batch.status] ?? batch.status}`, architectures: batch.children.map(child => child.displayName),
				outcome: sharedOutcome(batch.status, active), startedAt: time(batch.createdAt), ...(active ? {} : { durationMs: Math.max(0, time(batch.updatedAt) - time(batch.createdAt)) }),
				summary: `${done} of ${batch.children.length} succeeded`, openable: false,
				deletable: !active && batch.status !== 'interrupted' && batch.children.every(child => child.status !== 'interrupted'),
			};
		}),
	];
	return rows.sort((a, b) => b.startedAt - a.startedAt);
}

const RUN_KEY = /^(run:[0-9a-f]{32}|(shared|batch):[A-Za-z0-9_-]{1,128})$/;
const MAX_KEYS = 500;

export function isRunKey(value: unknown): value is string {
	return typeof value === 'string' && RUN_KEY.test(value);
}

/** Splits keys posted by the page into the ids of each store; `undefined` for anything malformed. */
export function parseRunKeys(value: unknown): { readonly runs: string[]; readonly shared: string[]; readonly batches: string[] } | undefined {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_KEYS || !value.every(isRunKey)) {
		return undefined;
	}
	const ids = (kind: string) => [...new Set(value.filter(key => key.startsWith(`${kind}:`)).map(key => key.slice(kind.length + 1)))];
	return { runs: ids('run'), shared: ids('shared'), batches: ids('batch') };
}

const LOCAL_STATUS: Record<string, string> = { complete: 'Done', errored: 'Failed', running: 'Not finished' };

export function localRunDetail(run: RunRecord): RunDetail {
	const statuses = new Map(progressFromEvents(run.events ?? []).map(resource => [resource.address, resource.status]));
	return {
		key: `run:${run.id}`,
		facts: [['Engine', run.engine], ['Account', run.target]].filter((fact): fact is [string, string] => !!fact[1]),
		operations: (run.operations ?? []).map(operation => {
			const status = statuses.get(operation.address);
			return { address: operation.address, action: ACTION_LABEL[operation.action], status: run.state === 'cancelled' ? 'Not applied' : status ? LOCAL_STATUS[status] ?? status : 'Not reported' };
		}),
		problems: diagnosticViews(run.diagnostics ?? []),
		...(run.operations ? {} : { note: 'CloudForge keeps the list of changes for the 10 newest runs only. This older run has its summary.' }),
	};
}

const SHARED_STATUS: Record<CoordinatorOperation['status'], string> = { planned: 'Not applied', queued: 'Not applied', active: 'Not finished', applied: 'Done', blocked: 'Blocked', failed: 'Failed', unknown: 'Unknown' };

export function sharedRunDetail({ run, operations, nextOperationCursor }: CoordinatorGetRunResult): RunDetail {
	const engine = run.engine ? `${run.engine.name === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${run.engine.version}`.trim() : '';
	const facts: [string, string][] = [
		['Engine', engine],
		['Environment', run.target.terraformWorkspace],
		['Clouds', run.target.cloudProviders.map(p => p.alias ? `${p.provider} (${p.alias})` : p.provider).join(', ')],
		['Variable files', run.target.variableFiles.join(', ')],
		['Revision', run.sourceRevision.slice(0, 12)],
		['Run', run.runId],
	];
	// An unchanged resource says nothing about the run, so changes come first and "no change" stays last.
	const order = (operation: CoordinatorOperation) => operation.action === 'noOp' || operation.action === 'read' ? 1 : 0;
	return {
		key: `shared:${run.runId}`,
		facts: facts.filter(fact => !!fact[1]),
		operations: [...operations].sort((a, b) => order(a) - order(b)).map(operation => ({ address: `${operation.type}.${operation.label}`, action: ACTION_LABEL[operation.action], ...(order(operation) ? {} : { status: SHARED_STATUS[operation.status] }) })),
		...(nextOperationCursor ? { more: true } : {}),
		problems: [],
		...(run.status === 'interrupted' ? { note: 'CloudForge does not know how this run ended, so it keeps the record. Plan again to compare with the cloud.' } : {}),
	};
}

export function batchDetail(batch: CoordinatorBatchSnapshot): RunDetail {
	return {
		key: `batch:${batch.batchId}`,
		facts: [['Architectures', String(batch.children.length)], ['Batch', batch.batchId]],
		operations: batch.children.map(child => ({ address: child.displayName ?? child.childKey, action: 'Architecture', status: OUTCOME_TITLE[child.status] ?? child.status })),
		problems: [],
	};
}
