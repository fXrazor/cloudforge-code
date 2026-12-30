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

import { isStateSummaryBlocked, type DeploymentActionKind, type DeploymentDiagnostic, type DeploymentEvent, type DeploymentInputSummary, type DeploymentProgress, type DeploymentState, type PreparedDeployment, type StateSummary, type TargetBlocker, type TargetDestinationOperations, type TargetVerification, type TargetVerificationStatus } from './deployment.ts';
import { MAX_COORDINATOR_BATCH_CHILDREN, type CoordinatorBatchSnapshot, type CoordinatorBatchSummary, type CoordinatorEvent, type CoordinatorOperation, type CoordinatorRunSnapshot, type CoordinatorRunSummary } from './coordinatorClient.ts';
import { redact } from './deployObservability.ts';
import type { CloudLimits } from './planChecks.ts';
import { isEnvironmentUndecided, type EnvironmentStates } from './environmentState.ts';

export type DeploymentPhase = 'idle' | 'planning' | 'planned' | 'confirming' | 'running' | 'finished';

export type CheckTone = 'ok' | 'warn' | 'block';

export interface ReadinessCheck {
	readonly id: 'architecture' | 'canvas' | 'editors' | 'accounts' | 'state';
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
	/** Authoritative target summary from Rust `studioInput` (`inventory`) or `prepareDeployment`. */
	readonly targetSummary?: TargetVerification;
	/** Authoritative local state summary from Rust `studioInput` (`inventory`) or `prepareDeployment`. */
	readonly stateSummary?: StateSummary;
	/** Input conflicts or missing required inputs from `studioInput` (`inventory`). */
	readonly inputConflicts?: readonly string[];
	readonly inputMissing?: readonly string[];
	/** True when `cloudforge.plan.useLinkedCloudAccounts` is disabled by user settings. */
	readonly linkedAccountsDisabled?: boolean;
}

export function targetStatusBadge(status: TargetVerificationStatus | undefined): 'Verified' | 'No cloud account needed' | 'Not verified' {
	switch (status) {
		case 'verified': return 'Verified';
		case 'localOnly': return 'No cloud account needed';
		default: return 'Not verified';
	}
}

export interface TargetConfigGroup {
	readonly key: string;
	readonly rowId: string;
	readonly provider: string;
	readonly providerType: string;
	readonly alias?: string;
	readonly label: string;
	readonly classification?: string;
	readonly directoryOnly?: boolean;
	readonly status: TargetVerificationStatus;
	readonly statusBadge: 'Verified' | 'No cloud account needed' | 'Not verified';
	readonly accountLabel?: string;
	readonly directoryOrRole?: string;
	readonly locations: readonly string[];
	readonly operationCount?: number;
	readonly operations?: TargetDestinationOperations;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
	readonly blockers: readonly TargetBlocker[];
	readonly cloudAccountProvider?: 'azure' | 'aws' | 'google';
}

function rowIdFor(key: string): string {
	return 'target-row-' + key.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}

function cloudProviderOf(provider: string, providerType?: string): 'azure' | 'aws' | 'google' | undefined {
	const value = (provider || providerType || '').toLowerCase();
	if (value === 'azure' || value === 'azurerm' || value === 'azapi' || value === 'azuread') { return 'azure'; }
	if (value === 'aws' || value === 'awscc') { return 'aws'; }
	if (value === 'google' || value === 'google-beta') { return 'google'; }
	return undefined;
}

/**
 * Groups verified/analyzed destinations by provider configuration (`providerType` + `alias` / default),
 * merging locations, operation counts and blockers for each configuration.
 */
export function groupTargetDestinations(verification: TargetVerification | undefined): TargetConfigGroup[] {
	if (!verification || !verification.destinations.length) {
		return [];
	}
	interface MutableGroup {
		key: string;
		provider: string;
		providerType: string;
		alias?: string;
		classification?: string;
		directoryOnly?: boolean;
		status: TargetVerificationStatus;
		accountLabel?: string;
		directoryOrRole?: string;
		locations: Set<string>;
		operationCount?: number;
		operations?: { create: number; update: number; replace: number; delete: number; read: number; noOp: number };
		sourceFile?: string;
		sourceLine?: number;
		blockers: TargetBlocker[];
	}
	const byKey = new Map<string, MutableGroup>();
	for (const dest of verification.destinations) {
		const providerType = dest.providerType ?? dest.provider;
		const key = dest.alias ? `${providerType}.${dest.alias}` : providerType;
		const existing = byKey.get(key);
		if (!existing) {
			byKey.set(key, {
				key,
				provider: dest.provider,
				providerType,
				...(dest.alias ? { alias: dest.alias } : {}),
				...(dest.classification ? { classification: dest.classification } : {}),
				...(dest.directoryOnly !== undefined ? { directoryOnly: dest.directoryOnly } : {}),
				status: dest.status,
				...(dest.targetName ? { accountLabel: dest.targetName } : {}),
				...(dest.directoryOrRole ? { directoryOrRole: dest.directoryOrRole } : {}),
				locations: new Set(dest.locations),
				...(dest.operationCount !== undefined ? { operationCount: dest.operationCount } : {}),
				...(dest.operations ? { operations: { ...dest.operations } } : {}),
				...(dest.sourceFile ? { sourceFile: dest.sourceFile } : {}),
				...(dest.sourceLine !== undefined ? { sourceLine: dest.sourceLine } : {}),
				blockers: [...dest.blockers],
			});
			continue;
		}
		if (dest.status === 'unresolved' || existing.status === 'unresolved') {
			existing.status = 'unresolved';
		} else if (dest.status === 'verified') {
			existing.status = 'verified';
		}
		if (!existing.accountLabel && dest.targetName) { existing.accountLabel = dest.targetName; }
		if (!existing.directoryOrRole && dest.directoryOrRole) { existing.directoryOrRole = dest.directoryOrRole; }
		for (const loc of dest.locations) { existing.locations.add(loc); }
		if (dest.operationCount !== undefined) {
			existing.operationCount = (existing.operationCount ?? 0) + dest.operationCount;
		}
		if (dest.operations) {
			const prev = existing.operations ?? { create: 0, update: 0, replace: 0, delete: 0, read: 0, noOp: 0 };
			existing.operations = {
				create: prev.create + dest.operations.create,
				update: prev.update + dest.operations.update,
				replace: prev.replace + dest.operations.replace,
				delete: prev.delete + dest.operations.delete,
				read: prev.read + dest.operations.read,
				noOp: prev.noOp + dest.operations.noOp,
			};
		}
		if (!existing.sourceFile && dest.sourceFile) {
			existing.sourceFile = dest.sourceFile;
			existing.sourceLine = dest.sourceLine;
		}
		for (const blocker of dest.blockers) {
			if (!existing.blockers.some(b => b.code === blocker.code && b.message === blocker.message && b.sourceFile === blocker.sourceFile && b.sourceLine === blocker.sourceLine)) {
				existing.blockers.push(blocker);
			}
		}
	}

	const rank = (provider: string) => provider === 'azure' ? 0 : provider === 'aws' ? 1 : provider === 'google' ? 2 : provider === 'local' ? 3 : 4;
	return [...byKey.values()]
		.sort((a, b) => (rank(a.provider) - rank(b.provider)) || a.providerType.localeCompare(b.providerType) || (a.alias ? 1 : 0) - (b.alias ? 1 : 0) || (a.alias ?? '').localeCompare(b.alias ?? ''))
		.map(group => {
			const cloudAccountProvider = cloudProviderOf(group.provider, group.providerType);
			return {
				key: group.key,
				rowId: rowIdFor(group.key),
				provider: group.provider,
				providerType: group.providerType,
				...(group.alias ? { alias: group.alias } : {}),
				label: group.alias ? `${group.providerType}.${group.alias}` : `${group.providerType} (default)`,
				...(group.classification ? { classification: group.classification } : {}),
				...(group.directoryOnly !== undefined ? { directoryOnly: group.directoryOnly } : {}),
				status: group.status,
				statusBadge: targetStatusBadge(group.status),
				...(group.accountLabel ? { accountLabel: group.accountLabel } : {}),
				...(group.directoryOrRole ? { directoryOrRole: group.directoryOrRole } : {}),
				locations: [...group.locations],
				...(group.operationCount !== undefined ? { operationCount: group.operationCount } : {}),
				...(group.operations ? { operations: group.operations } : {}),
				...(group.sourceFile ? { sourceFile: group.sourceFile } : {}),
				...(group.sourceLine !== undefined ? { sourceLine: group.sourceLine } : {}),
				blockers: group.blockers,
				...(cloudAccountProvider ? { cloudAccountProvider } : {}),
			};
		});
}

/** Root/overall blockers not already rendered under a specific provider-configuration row. */
export function ungroupedTargetBlockers(verification: TargetVerification | undefined, groups: readonly TargetConfigGroup[]): TargetBlocker[] {
	if (!verification || !verification.blockers.length) {
		return [];
	}
	const seen = new Set(groups.flatMap(g => g.blockers.map(b => `${b.code}\0${b.message}\0${b.sourceFile ?? ''}\0${b.sourceLine ?? ''}`)));
	return verification.blockers.filter(b => !seen.has(`${b.code}\0${b.message}\0${b.sourceFile ?? ''}\0${b.sourceLine ?? ''}`));
}

export type DeploymentCenterAction =
	| 'plan'
	| 'planDestroy'
	| 'confirm'
	| 'discard'
	| 'log'
	| 'graph'
	| 'export'
	| 'startSharedRun'
	| 'refreshSharedRuns'
	| 'closeSharedRun'
	| 'history'
	| 'chooseEngine'
	| 'companyRules'
	| 'syncCloudPolicies'
	| 'managePolicies'
	| { readonly type: 'selectVarFile'; readonly varFile?: string }
	| { readonly type: 'openFile'; readonly file: string; readonly line?: number; readonly rowId?: string }
	| { readonly type: 'openCloudAccounts'; readonly provider?: 'azure' | 'aws' | 'google'; readonly rowId?: string }
	| { readonly type: 'selectSharedRun'; readonly runId: string }
	| { readonly type: 'loadMoreSharedOps'; readonly runId: string; readonly cursor: string }
	| { readonly type: 'approveSharedRun'; readonly runId: string; readonly planDigest: string }
	| { readonly type: 'cancelSharedRun'; readonly runId: string }
	| { readonly type: 'selectSharedBatch'; readonly batchId: string }
	| { readonly type: 'cancelSharedBatch'; readonly batchId: string }
	| { readonly type: 'startSharedBatch'; readonly children: readonly { readonly architectureId: string; readonly dependsOn?: string }[] }
	| { readonly type: 'forgetRun'; readonly runId: string };

const SIMPLE_CENTER_ACTIONS: ReadonlySet<string> = new Set(['plan', 'planDestroy', 'confirm', 'discard', 'log', 'graph', 'startSharedRun', 'refreshSharedRuns', 'closeSharedRun', 'history', 'chooseEngine', 'companyRules', 'syncCloudPolicies', 'managePolicies']);
const VALID_ROW_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const HEX_64 = /^[0-9a-f]{64}$/;

function isSafeOpaqueToken(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256
		&& !/[\u0000-\u001f\u007f\\]/.test(value)
		&& !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(value)
		&& !/[A-Za-z]:[\\/]/.test(value);
}

function isSafeVarFileName(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 255
		&& !value.startsWith('.') && !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(value)
		&& /\.tfvars(\.json)?$/i.test(value);
}

function isSafeSourceFile(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 255 || /[\u0000-\u001f\u007f<>:"\\|?*]/.test(value)) {
		return false;
	}
	if (value.startsWith('/') || value.endsWith('/')) {
		return false;
	}
	const segments = value.split('/');
	return segments.length >= 1 && segments.length <= 16 && segments.every(s => s.length > 0 && s !== '.' && s !== '..');
}

/** Validates messages posted from the Deployment Center webview. */
export function parseDeploymentCenterMessage(raw: unknown): DeploymentCenterAction | undefined {
	if (!raw || typeof raw !== 'object') {
		return undefined;
	}
	const message = raw as Record<string, unknown>;
	if (typeof message.type !== 'string') {
		return undefined;
	}
	if (SIMPLE_CENTER_ACTIONS.has(message.type)) {
		return message.type as 'plan' | 'planDestroy' | 'confirm' | 'discard' | 'log' | 'graph' | 'startSharedRun' | 'refreshSharedRuns' | 'closeSharedRun' | 'history' | 'chooseEngine' | 'companyRules' | 'syncCloudPolicies' | 'managePolicies';
	}
	const rowId = typeof message.rowId === 'string' && VALID_ROW_ID.test(message.rowId) ? message.rowId : undefined;
	switch (message.type) {
		case 'selectVarFile': {
			if (message.varFile === undefined || message.varFile === null || message.varFile === '') {
				return { type: 'selectVarFile' };
			}
			return isSafeVarFileName(message.varFile) ? { type: 'selectVarFile', varFile: message.varFile } : undefined;
		}
		case 'openFile': {
			if (!isSafeSourceFile(message.file)) {
				return undefined;
			}
			const parsedLine = typeof message.line === 'number'
				? message.line
				: typeof message.line === 'string' && /^[1-9][0-9]{0,6}$/.test(message.line)
					? Number(message.line)
					: undefined;
			const line = parsedLine !== undefined && Number.isSafeInteger(parsedLine) && parsedLine >= 1 ? parsedLine : undefined;
			return { type: 'openFile', file: message.file, ...(line !== undefined ? { line } : {}), ...(rowId ? { rowId } : {}) };
		}
		case 'openCloudAccounts': {
			const provider = message.provider === 'azure' || message.provider === 'aws' || message.provider === 'google'
				? message.provider
				: undefined;
			if (message.provider !== undefined && message.provider !== '' && !provider) {
				return undefined;
			}
			return { type: 'openCloudAccounts', ...(provider ? { provider } : {}), ...(rowId ? { rowId } : {}) };
		}
		case 'selectSharedRun': {
			return isSafeOpaqueToken(message.runId) ? { type: 'selectSharedRun', runId: message.runId } : undefined;
		}
		case 'loadMoreSharedOps': {
			return isSafeOpaqueToken(message.runId) && isSafeOpaqueToken(message.cursor)
				? { type: 'loadMoreSharedOps', runId: message.runId, cursor: message.cursor }
				: undefined;
		}
		case 'approveSharedRun': {
			return isSafeOpaqueToken(message.runId) && typeof message.planDigest === 'string' && HEX_64.test(message.planDigest)
				? { type: 'approveSharedRun', runId: message.runId, planDigest: message.planDigest }
				: undefined;
		}
		case 'cancelSharedRun': {
			return isSafeOpaqueToken(message.runId) ? { type: 'cancelSharedRun', runId: message.runId } : undefined;
		}
		case 'forgetRun': {
			return typeof message.runId === 'string' && ID_RE.test(message.runId) ? { type: 'forgetRun', runId: message.runId } : undefined;
		}
		case 'selectSharedBatch': {
			return isSafeOpaqueToken(message.batchId) ? { type: 'selectSharedBatch', batchId: message.batchId } : undefined;
		}
		case 'cancelSharedBatch': {
			return isSafeOpaqueToken(message.batchId) ? { type: 'cancelSharedBatch', batchId: message.batchId } : undefined;
		}
		case 'startSharedBatch': {
			if (!Array.isArray(message.children) || message.children.length === 0 || message.children.length > MAX_COORDINATOR_BATCH_CHILDREN) {
				return undefined;
			}
			const children: { readonly architectureId: string; readonly dependsOn?: string }[] = [];
			const depById = new Map<string, string | undefined>();
			for (const rawChild of message.children) {
				if (!rawChild || typeof rawChild !== 'object' || Array.isArray(rawChild)) {
					return undefined;
				}
				const child = rawChild as Record<string, unknown>;
				if (!isSafeOpaqueToken(child.architectureId) || depById.has(child.architectureId)) {
					return undefined;
				}
				let dependsOn: string | undefined;
				if (child.dependsOn !== undefined && child.dependsOn !== null && child.dependsOn !== '') {
					if (!isSafeOpaqueToken(child.dependsOn) || child.dependsOn === child.architectureId) {
						return undefined;
					}
					dependsOn = child.dependsOn;
				}
				depById.set(child.architectureId, dependsOn);
				children.push(dependsOn !== undefined ? { architectureId: child.architectureId, dependsOn } : { architectureId: child.architectureId });
			}
			// Every prerequisite must be another selected architecture and must not form a cycle.
			for (const child of children) {
				if (child.dependsOn !== undefined && !depById.has(child.dependsOn)) {
					return undefined;
				}
				const visited = new Set<string>([child.architectureId]);
				let cur = child.dependsOn;
				while (cur !== undefined) {
					if (visited.has(cur)) {
						return undefined;
					}
					visited.add(cur);
					cur = depById.get(cur);
				}
			}
			return { type: 'startSharedBatch', children };
		}
		default:
			return undefined;
	}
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
	const summary = input.targetSummary;
	const hasInputErrors = (input.inputConflicts?.length ?? 0) > 0 || (input.inputMissing?.length ?? 0) > 0;
	if (summary) {
		if (input.linkedAccountsDisabled && summary.status !== 'localOnly') {
			checks.push({
				id: 'accounts',
				tone: 'block',
				label: 'Linked cloud accounts are turned off',
				detail: 'Turn on the setting cloudforge.plan.useLinkedCloudAccounts so CloudForge can check which account it deploys to. Architectures without a cloud provider still work.',
			});
		} else if (summary.status === 'unresolved' || hasInputErrors) {
			const firstReason = summary.blockers[0]?.message
				?? (input.inputConflicts?.length ? `Conflicting inputs: ${input.inputConflicts[0]}` : undefined)
				?? (input.inputMissing?.length ? `Missing required inputs: ${input.inputMissing.join(', ')}` : undefined)
				?? 'Fix the problems below before you plan.';
			checks.push({ id: 'accounts', tone: 'block', label: 'Cloud account not verified', detail: firstReason });
		} else if (summary.status === 'localOnly') {
			checks.push({ id: 'accounts', tone: 'ok', label: 'No cloud account needed' });
		} else {
			const label = input.linkedAccounts.length
				? `Verified · ${input.linkedAccounts.join(' · ')}`
				: `Verified · ${summary.destinations.length} target${summary.destinations.length === 1 ? '' : 's'}`;
			checks.push({ id: 'accounts', tone: 'ok', label });
		}
	} else if (input.linkedAccounts.length) {
		checks.push({ id: 'accounts', tone: input.unlinkedClouds.length ? 'warn' : 'ok', label: input.linkedAccounts.join(' · '), ...(input.unlinkedClouds.length ? { detail: `No linked account for ${input.unlinkedClouds.join(', ')}: link it in Cloud Accounts to verify the target.` } : {}) });
	} else {
		checks.push({ id: 'accounts', tone: 'warn', label: 'No linked cloud account', detail: input.unlinkedClouds.length ? `Link an account for ${input.unlinkedClouds.join(', ')} in Cloud Accounts, so CloudForge can check where it deploys.` : 'Checked when you plan.' });
	}
	const stateSummary = input.stateSummary;
	if (stateSummary) {
		if (isEnvironmentUndecided(stateSummary)) {
			checks.push({
				id: 'state',
				tone: 'warn',
				label: 'Whose resources are deployed?',
				detail: 'This architecture was deployed before each environment had its own state. CloudForge asks once, when you plan, whether those resources are this environment.',
			});
		} else if (isStateSummaryBlocked(stateSummary)) {
			const statusLabel = stateSummary.ownershipStatus === 'reconciliationRequired'
				? 'The last run did not finish cleanly'
				: stateSummary.ownershipStatus === 'conflict'
					? 'The state belongs to another architecture'
					: stateSummary.ownershipStatus === 'unattributed'
						? 'CloudForge did not create this state'
						: 'The state cannot be used yet';
			const reason = stateSummary.blockers[0]?.message ?? 'Fix this before you plan.';
			const context = stateSummary.stateLabel !== 'unavailable' ? ` (${stateSummary.stateLabel})` : '';
			checks.push({
				id: 'state',
				tone: 'block',
				label: statusLabel,
				detail: `${reason}${context}`,
			});
		} else if (stateSummary.ownershipStatus === 'owned') {
			checks.push({
				id: 'state',
				tone: 'warn',
				label: 'Updates what is already deployed',
				detail: `Environment ${stateSummary.workspace}. Other environments have their own state and are not touched.`,
			});
		} else {
			checks.push({
				id: 'state',
				tone: 'ok',
				label: 'Nothing is deployed yet',
				detail: `Environment ${stateSummary.workspace} starts with a new state. Other environments are not touched.`,
			});
		}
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
	/** The saved files the plan was made from (for the FinOps deployed baseline). */
	readonly sourceRevision?: string;
	readonly varFile?: string;
	readonly environment?: string;
	readonly targetVerification?: TargetVerification;
	readonly inputSummary?: DeploymentInputSummary;
	readonly stateSummary?: StateSummary;
	/** What the clouds said about the vCPUs left. Arrives after the plan. */
	readonly limits?: readonly CloudLimits[];
}

/** Seconds left before the service drops the saved plan, or undefined when it did not say. */
export function secondsLeft(reviewed: ReviewedPlan, now: number): number | undefined {
	if (reviewed.plan.expiresInSeconds === undefined) {
		return undefined;
	}
	return Math.max(0, Math.floor((reviewed.preparedAt + reviewed.plan.expiresInSeconds * 1000 - now) / 1000));
}

export const ACTION_ORDER: readonly DeploymentActionKind[] = ['create', 'update', 'replace', 'delete', 'import', 'read', 'noOp'];

export const ACTION_LABEL: Readonly<Record<DeploymentActionKind, string>> = {
	create: 'Create', update: 'Update', replace: 'Replace', delete: 'Destroy', read: 'Read', import: 'Import', noOp: 'No change',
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
	const order: readonly DeploymentActionKind[] = ['delete', 'replace', 'create', 'update', 'import', 'read', 'noOp'];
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
	readonly state: DeploymentState | 'lost' | 'cancelled';
	readonly startedAt: number;
	readonly durationMs: number;
	readonly engine: string;
	readonly add: number;
	readonly change: number;
	readonly remove: number;
	readonly errors: number;
	/** Account display names (`azure: EXN-Dev`), never the signed-in user. */
	readonly target: string;
	/** The reviewed plan's operations (addresses and actions only), to rebuild the run later. */
	readonly operations?: readonly { readonly address: string; readonly action: DeploymentActionKind }[];
	/** The newest reported events (sanitized by the service), for the history view. */
	readonly events?: readonly DeploymentEvent[];
	readonly diagnostics?: readonly DeploymentDiagnostic[];
}

/** Runs that keep their events and operations; older runs keep only the summary. */
export const MAX_DETAILED_RUNS = 10;
const MAX_STORED_OPERATIONS = 500;
const MAX_STORED_EVENTS = 300;

export const MAX_RUNS = 30;

const ID_RE = /^[0-9a-f]{32}$/;
const RUN_STATES: ReadonlySet<string> = new Set(['running', 'succeeded', 'failed', 'interrupted', 'lost', 'cancelled']);
const ACTIONS: ReadonlySet<string> = new Set(ACTION_ORDER);
const EVENT_KINDS: ReadonlySet<string> = new Set(['stage', 'resource', 'progress', 'provisioner', 'diagnostic', 'summary', 'outputs']);

function storedOperations(value: unknown): RunRecord['operations'] {
	if (!Array.isArray(value)) { return undefined; }
	return value.slice(0, MAX_STORED_OPERATIONS).flatMap(item => {
		const r = item && typeof item === 'object' ? item as Record<string, unknown> : {};
		const address = str(r.address, 512);
		return address && typeof r.action === 'string' && ACTIONS.has(r.action) ? [{ address, action: r.action as DeploymentActionKind }] : [];
	});
}

function storedDiagnostics(value: unknown): DeploymentDiagnostic[] | undefined {
	if (!Array.isArray(value)) { return undefined; }
	return value.slice(0, 20).flatMap(item => {
		const r = item && typeof item === 'object' ? item as Record<string, unknown> : {};
		const summary = str(r.summary, 512);
		if (!summary) { return []; }
		const detail = str(r.detail, 512);
		const address = str(r.address, 512);
		return [{ severity: r.severity === 'error' ? 'error' : 'warning', summary, ...(detail ? { detail } : {}), ...(address ? { address } : {}) }];
	});
}

/** Provider messages can quote a password, key or subscription id, so stored runs hold the masked text only. */
function maskDiagnostic(diagnostic: DeploymentDiagnostic): DeploymentDiagnostic {
	return { ...diagnostic, summary: redact(diagnostic.summary), ...(diagnostic.detail ? { detail: redact(diagnostic.detail) } : {}) };
}

function maskEvent(event: DeploymentEvent): DeploymentEvent {
	return event.diagnostic ? { ...event, diagnostic: maskDiagnostic(event.diagnostic) } : event;
}

function storedEvents(value: unknown): DeploymentEvent[] | undefined {
	if (!Array.isArray(value)) { return undefined; }
	return value.slice(-MAX_STORED_EVENTS).flatMap(item => {
		const r = item && typeof item === 'object' ? item as Record<string, unknown> : {};
		if (typeof r.kind !== 'string' || !EVENT_KINDS.has(r.kind) || !Number.isSafeInteger(r.seq)) { return []; }
		const pick = (key: string, max: number) => { const v = str(r[key], max); return v ? { [key]: v } : {}; };
		const diagnostic = r.diagnostic ? storedDiagnostics([r.diagnostic])?.[0] : undefined;
		const change = r.changeSummary && typeof r.changeSummary === 'object' ? r.changeSummary as Record<string, unknown> : undefined;
		return [{
			seq: nat(r.seq), atMs: nat(r.atMs), kind: r.kind as DeploymentEvent['kind'],
			...pick('address', 512), ...pick('action', 32), ...pick('status', 32), ...pick('stage', 32), ...pick('provisioner', 64),
			...(typeof r.elapsedSeconds === 'number' ? { elapsedSeconds: nat(r.elapsedSeconds) } : {}),
			...(diagnostic ? { diagnostic } : {}),
			...(change ? { changeSummary: { add: nat(change.add), change: nat(change.change), remove: nat(change.remove) } } : {}),
			...(typeof r.count === 'number' ? { count: nat(r.count) } : {}),
		}];
	});
}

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
			...(out.length < MAX_DETAILED_RUNS ? detailOf(r) : {}),
		});
	}
	return out;
}

function detailOf(r: Record<string, unknown>): Pick<RunRecord, 'operations' | 'events' | 'diagnostics'> {
	const operations = storedOperations(r.operations);
	const events = storedEvents(r.events)?.map(maskEvent);
	const diagnostics = storedDiagnostics(r.diagnostics)?.map(maskDiagnostic);
	return { ...(operations ? { operations } : {}), ...(events ? { events } : {}), ...(diagnostics ? { diagnostics } : {}) };
}

export interface ArchitectureIdentity {
	readonly architectureId?: string;
	readonly architectureName?: string;
}

/** True for this architecture's id, or for the same name after the service mints a new id on reconnect. */
export function runMatchesArchitecture(run: Pick<RunRecord, 'architectureId' | 'architectureName'>, current: ArchitectureIdentity): boolean {
	if (current.architectureId && run.architectureId === current.architectureId) {
		return true;
	}
	const name = current.architectureName?.trim();
	return !!name && run.architectureName === name;
}

/** History for the open architecture. An empty identity keeps every run (the workbench studio lists them all). */
export function runsForArchitecture(history: readonly RunRecord[], current: ArchitectureIdentity): RunRecord[] {
	if (!current.architectureId && !current.architectureName?.trim()) {
		return [...history];
	}
	return history.filter(run => runMatchesArchitecture(run, current));
}

/** Drops one run. The rest stay; nothing else deletes history. */
export function forgetRun(history: readonly RunRecord[], id: string): RunRecord[] {
	return history.filter(run => run.id !== id);
}

/** Drops every run for an architecture that was deleted, including runs stored under an older id. */
export function forgetArchitectureRuns(history: readonly RunRecord[], current: ArchitectureIdentity): RunRecord[] {
	return history.filter(run => !runMatchesArchitecture(run, current));
}

/** Follows a rename so the runs stay with the architecture. */
export function renameArchitectureRuns(history: readonly RunRecord[], from: string, to: string): RunRecord[] {
	if (!from || from === to) {
		return [...history];
	}
	return history.map(run => run.architectureName === from ? { ...run, architectureName: to } : run);
}

/**
 * A window closed while an apply was in progress and the saved plan could not be read back.
 * Keeps a lost run when the deployment id and architecture are still there.
 */
export function lostRunFromSavedActive(saved: unknown, now: number): RunRecord | undefined {
	if (!saved || typeof saved !== 'object') {
		return undefined;
	}
	const root = saved as Record<string, unknown>;
	const reviewed = root.reviewed && typeof root.reviewed === 'object' ? root.reviewed as Record<string, unknown> : undefined;
	const plan = reviewed?.plan && typeof reviewed.plan === 'object' ? reviewed.plan as Record<string, unknown> : undefined;
	const architectureId = typeof reviewed?.architectureId === 'string' && reviewed.architectureId.length > 0 && reviewed.architectureId.length <= 128 ? reviewed.architectureId : undefined;
	const deploymentId = typeof plan?.deploymentId === 'string' && ID_RE.test(plan.deploymentId) ? plan.deploymentId : undefined;
	if (!architectureId || !deploymentId) {
		return undefined;
	}
	const startedAt = typeof root.startedAt === 'number' && Number.isSafeInteger(root.startedAt) && root.startedAt >= 0 ? root.startedAt : now;
	const architectureName = typeof reviewed?.architectureName === 'string' && reviewed.architectureName.length > 0 && reviewed.architectureName.length <= 160
		? reviewed.architectureName
		: architectureId;
	return {
		id: deploymentId,
		architectureId,
		architectureName,
		kind: plan?.destroy === true ? 'destroy' : 'deploy',
		state: 'lost',
		startedAt,
		durationMs: Math.max(0, now - startedAt),
		engine: '',
		add: 0, change: 0, remove: 0, errors: 0,
		target: '',
	};
}

/** A plan that failed before apply. The summary is the engine's own text, already sanitized. */
export function failedPlanRun(input: { readonly id: string; readonly architectureId: string; readonly architectureName: string; readonly destroy: boolean; readonly startedAt: number; readonly now: number; readonly summary?: string }): RunRecord {
	const summary = input.summary?.trim().slice(0, 512);
	return {
		id: input.id,
		architectureId: input.architectureId,
		architectureName: input.architectureName,
		kind: input.destroy ? 'destroy' : 'deploy',
		state: 'failed',
		startedAt: input.startedAt,
		durationMs: Math.max(0, input.now - input.startedAt),
		engine: '',
		add: 0, change: 0, remove: 0, errors: summary ? 1 : 0,
		target: '',
		...(summary ? { diagnostics: [{ severity: 'error' as const, summary }] } : {}),
	};
}

/** A new plan must wait while this window is already planning, confirming or applying. */
export function planMayStart(phase: DeploymentPhase): boolean {
	return phase !== 'planning' && phase !== 'confirming' && phase !== 'running';
}

/** What to say when an apply still holds the lock, or when it stopped short and a new plan is allowed. */
export function applyLockNotice(phase: DeploymentPhase, job?: string): string | undefined {
	if (!planMayStart(phase)) {
		return 'This apply holds the state lock. Plan again when it finishes. Resources already created stay; change the virtual machine size, then plan again.';
	}
	if (phase === 'finished' && (job === 'failed' || job === 'interrupted')) {
		return 'This apply stopped before everything was created. Plan again to deploy the saved files. You do not have to destroy what already exists.';
	}
	return undefined;
}

/** Newest first; only the newest runs keep their events and operations, so the store stays small. */
export function recordRun(history: readonly RunRecord[], record: RunRecord): RunRecord[] {
	return [record, ...history.filter(item => item.id !== record.id)].slice(0, MAX_RUNS).map((run, index) => {
		if (index < MAX_DETAILED_RUNS) { return run; }
		const { operations: _o, events: _e, diagnostics: _d, ...summary } = run;
		return summary;
	});
}

export function runFromProgress(reviewed: ReviewedPlan, startedAt: number, target: string, progress: DeploymentProgress | undefined, now: number, events: readonly DeploymentEvent[] = []): RunRecord {
	const plan = reviewed.plan;
	const operations = plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read').slice(0, MAX_STORED_OPERATIONS).map(c => ({ address: c.address, action: c.actionKind }));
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
		operations,
		events: events.slice(-MAX_STORED_EVENTS).map(maskEvent),
		diagnostics: (progress?.diagnostics ?? []).slice(0, 20).map(maskDiagnostic),
	};
}

/** A reviewed plan that was discarded before apply: nothing changed. */
export function cancelledRun(reviewed: ReviewedPlan, target: string, now: number): RunRecord {
	const plan = reviewed.plan;
	return {
		id: plan.deploymentId ?? '0'.repeat(32),
		architectureId: reviewed.architectureId,
		architectureName: reviewed.architectureName,
		kind: plan.destroy ? 'destroy' : 'deploy',
		state: 'cancelled',
		startedAt: reviewed.preparedAt,
		durationMs: Math.max(0, now - reviewed.preparedAt),
		engine: `${plan.engine} ${plan.engineVersion}`.trim(),
		add: 0, change: 0, remove: 0, errors: 0,
		target,
		operations: plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read').slice(0, MAX_STORED_OPERATIONS).map(c => ({ address: c.address, action: c.actionKind })),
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
		case 'cancelled': return `${verb} cancelled before apply`;
		default: return `${verb} outcome unknown`;
	}
}

// ---- View state ----------------------------------------------------------------------------

export interface CoordinatorBatchArchitectureOption {
	readonly architectureId: string;
	readonly displayName: string;
	readonly activeRunId?: string;
}

export interface CoordinatorCenterState {
	readonly runs: readonly CoordinatorRunSummary[];
	readonly batches?: readonly CoordinatorBatchSummary[];
	readonly selectedRun?: CoordinatorRunSnapshot;
	readonly selectedBatch?: CoordinatorBatchSnapshot;
	readonly selectedBatchEvents?: readonly CoordinatorEvent[];
	readonly selectedBatchCursorGap?: boolean;
	readonly batchArchitectures?: readonly CoordinatorBatchArchitectureOption[];
	readonly operations: readonly CoordinatorOperation[];
	readonly nextOperationCursor?: string;
	readonly events: readonly CoordinatorEvent[];
	readonly operationFilter?: string;
	readonly operationQuery?: string;
	readonly currentSourceRevision?: string;
	readonly currentCoordinatorArchitectureId?: string;
	readonly unavailableMessage?: string;
	readonly cursorGap?: boolean;
	readonly loadingMoreOps?: boolean;
}

export interface DeploymentCenterState {
	readonly phase: DeploymentPhase;
	readonly architectureId?: string;
	/** Display name of the open architecture. Runs match this after the service mints a new id. */
	readonly architectureName?: string;
	readonly checks: readonly ReadinessCheck[];
	readonly reviewed?: ReviewedPlan;
	readonly progress?: DeploymentProgress;
	/** The last finished run in this window, kept on screen until the next plan. */
	readonly finished?: RunRecord;
	readonly history: readonly RunRecord[];
	/** One-line note under the actions (an error, a cancel, "nothing to deploy"). */
	readonly notice?: { readonly tone: 'info' | 'warn' | 'error'; readonly text: string };
	/** Target verification summary (from `studioInput` inventory or the prepared plan). */
	readonly targetVerification?: TargetVerification;
	/** Authoritative local state summary (from `studioInput` inventory or the prepared plan). */
	readonly stateSummary?: StateSummary;
	/** Detected or active engine and version (e.g. `OpenTofu 1.13.9`). */
	readonly engineLabel?: string;
	/** Workspace and variable file summary (auto-loaded vs chosen `-var-file`). */
	readonly inputSummary?: DeploymentInputSummary;
	/** What each environment has deployed, shown beside its name. */
	readonly environments?: EnvironmentStates | null;
	/** Known variable files in the architecture root, distinguishing auto-loaded vs selectable. */
	readonly varFiles?: readonly { readonly file: string; readonly autoLoaded: boolean }[];
	/** Currently selected `-var-file` for this architecture (unified with Studio & Command Palette). */
	readonly selectedVarFile?: string;
	/** Triggering target row id to restore keyboard focus to after a correction refresh. */
	readonly focusRowId?: string;
	/** App-wide Stage 13 shared coordinator runs state across all open windows. */
	readonly coordinator?: CoordinatorCenterState;
	readonly now: number;
	/** Replaced or destroyed addresses marked reviewed for the current plan. */
	readonly acknowledged?: readonly string[];
	/** Design dependents of each replaced or destroyed resource. */
	readonly impact?: readonly import('./deployPlanModel.ts').RiskImpact[];
	/** List-price cost of the plan from the FinOps estimate of the same saved files. */
	readonly cost?: import('./deployPlanModel.ts').PlanCost;
}

// ---- Review aids (14 Dec): plan check, risky-change review, run stats ----------------------

type Counts = { create: number; update: number; replace: number; delete: number };

export interface PlanCheck {
	/** The summary the engine reported. */
	readonly summary: Counts;
	/** The same counts taken from the listed resource operations. */
	readonly listed: Counts;
	readonly matches: boolean;
	/** What the person has to know when the list is not all of it. */
	readonly note?: string;
}

/** Re-counts the listed operations and compares them with the engine's summary, so a list that misses changes is visible. */
export function planCheck(plan: PreparedDeployment): PlanCheck {
	const listed = { create: 0, update: 0, replace: 0, delete: 0 };
	for (const change of plan.changes) {
		if (change.actionKind in listed) { listed[change.actionKind as keyof Counts]++; }
	}
	const summary = { ...plan.summary };
	const matches = (Object.keys(listed) as (keyof Counts)[]).every(k => listed[k] === summary[k]);
	if (matches) { return { summary, listed, matches }; }
	const total = (counts: Counts) => counts.create + counts.update + counts.replace + counts.delete;
	const risky = listed.delete === summary.delete && listed.replace === summary.replace;
	return {
		summary, listed, matches,
		note: `This plan makes ${total(summary)} changes and ${total(listed)} of them are listed. ` + (!risky ? 'Some of what it destroys or replaces is not listed. Read the whole plan in a terminal before you deploy.'
			: summary.delete + summary.replace ? 'Everything it destroys or replaces is listed.' : 'It destroys and replaces nothing.'),
	};
}

/** Addresses a plan replaces or destroys. A destroy plan is reviewed as a whole in its own flow, so it has none here. */
export function riskyChanges(plan: PreparedDeployment): string[] {
	if (plan.destroy) { return []; }
	return [...new Set(plan.changes.filter(c => c.actionKind === 'replace' || c.actionKind === 'delete').map(c => c.address))].sort();
}

export interface ReviewGate {
	readonly total: number;
	readonly reviewed: number;
	readonly pending: readonly string[];
}

/** Each replaced or destroyed resource must be marked reviewed before Deploy. The native confirmation still follows. */
export function reviewGate(plan: PreparedDeployment, acknowledged: ReadonlySet<string>): ReviewGate {
	const risky = riskyChanges(plan);
	const pending = risky.filter(address => !acknowledged.has(address));
	return { total: risky.length, reviewed: risky.length - pending.length, pending };
}

export interface RunStats {
	readonly runs: number;
	readonly succeeded: number;
	readonly failed: number;
	readonly cancelled: number;
	/** Median duration of succeeded runs (only runs that applied). */
	readonly medianMs?: number;
	readonly lastSuccessAt?: number;
}

/** Counts from recorded runs only (newest `limit`), nothing inferred. */
export function runStats(history: readonly RunRecord[], limit = 20): RunStats {
	const recent = [...history].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
	const ok = recent.filter(r => r.state === 'succeeded');
	const durations = ok.map(r => r.durationMs).filter(ms => ms > 0).sort((a, b) => a - b);
	const median = durations.length ? (durations.length % 2 ? durations[(durations.length - 1) / 2] : Math.round((durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2)) : undefined;
	return {
		runs: recent.length,
		succeeded: ok.length,
		failed: recent.filter(r => r.state === 'failed' || r.state === 'lost' || r.state === 'interrupted').length,
		cancelled: recent.filter(r => r.state === 'cancelled').length,
		...(median !== undefined ? { medianMs: median } : {}),
		...(ok.length ? { lastSuccessAt: ok[0].startedAt } : {}),
	};
}
