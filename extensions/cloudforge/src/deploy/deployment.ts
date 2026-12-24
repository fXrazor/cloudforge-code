/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Stage 15 guarded first deploy: strict parsers and text for `prepareDeployment` and
 * `pollDeployment` replies. The confirmation itself happens in a native dialog owned by
 * Electron main; this extension never sees the confirmation token.
 */

import { parsePlanned, type PlannedChange } from './cloudDrift.ts';
import { parsePlanNeeds, parsePlanRules, ruleDiagnostics, type PlanNeed, type PlanRules } from './planChecks.ts';
import { parseEnvironmentStates, type EnvironmentStates } from './environmentState.ts';

export type DeploymentActionKind = 'create' | 'update' | 'replace' | 'delete' | 'read' | 'import' | 'noOp';

export type TargetVerificationStatus = 'verified' | 'localOnly' | 'unresolved';

export type StateOwnershipStatus = 'new' | 'owned' | 'unattributed' | 'conflict' | 'reconciliationRequired' | 'blocked';

export interface StateBlocker {
	readonly code: string;
	readonly message: string;
}

export interface StateSummary {
	readonly stateLabel: string;
	readonly workspace: string;
	readonly ownershipStatus: StateOwnershipStatus;
	readonly stateRevision: string;
	readonly blockers: readonly StateBlocker[];
}

export interface TargetBlocker {
	readonly code: string;
	readonly message: string;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
	readonly provider?: string;
	readonly alias?: string;
}

export interface TargetDestinationOperations {
	readonly create: number;
	readonly update: number;
	readonly replace: number;
	readonly delete: number;
	readonly read: number;
	readonly noOp: number;
}

export interface TargetDestination {
	readonly provider: string;
	readonly providerType?: string;
	readonly providerSource?: string;
	readonly alias?: string;
	readonly classification?: string;
	readonly directoryOnly?: boolean;
	readonly linked?: boolean;
	readonly targetName?: string;
	readonly signedInAs?: string;
	readonly directoryOrRole?: string;
	readonly binding?: Readonly<Record<string, string>>;
	readonly locations: readonly string[];
	readonly operationCount?: number;
	readonly operations?: TargetDestinationOperations;
	readonly resourceCount?: number;
	readonly dataCount?: number;
	readonly stateOnlyCount?: number;
	readonly moduleCount?: number;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
	readonly status: TargetVerificationStatus;
	readonly blockers: readonly TargetBlocker[];
}

export interface TargetVerification {
	readonly status: TargetVerificationStatus;
	readonly destinations: readonly TargetDestination[];
	readonly blockers: readonly TargetBlocker[];
}

export interface DeploymentInputSummary {
	readonly environment: string;
	readonly selectedFile?: string;
	readonly autoFiles: readonly string[];
}

export interface InputConflictDetail {
	readonly name: string;
	readonly sources: readonly string[];
	readonly code?: string;
}

export interface InputReviewRow {
	readonly name: string;
	readonly sources: readonly string[];
	readonly winningSource?: string;
}

export interface StudioInputFile {
	readonly file: string;
	readonly autoLoaded: boolean;
	readonly selected: boolean;
	readonly names: readonly string[];
	readonly revision?: string;
}

export interface StudioInputInventory {
	readonly environment: string;
	readonly reviewRevision: string;
	readonly files: readonly StudioInputFile[];
	readonly stored: readonly string[];
	readonly projectBindings: readonly string[];
	readonly review: {
		readonly missing: readonly string[];
		readonly conflicts: readonly string[];
		readonly conflictDetails: readonly InputConflictDetail[];
		readonly rows: readonly InputReviewRow[];
	};
	readonly targetSummary?: TargetVerification;
	readonly stateSummary?: StateSummary;
	/** What each environment has deployed. `null` when the state is not kept in the architecture folder. */
	readonly environments?: EnvironmentStates | null;
}

export interface DeploymentTarget {
	readonly provider: string;
	readonly alias?: string;
	readonly targetName?: string;
	readonly signedInAs?: string;
	readonly directoryOrRole?: string;
}

export interface DeploymentDiagnostic {
	readonly severity: string;
	readonly summary: string;
	readonly detail?: string;
	readonly address?: string;
}

export interface PreparedDeployment {
	/** `denied`: a company rule stops it, so there is nothing to approve. */
	readonly status: 'ready' | 'noChanges' | 'failed' | 'denied';
	readonly destroy: boolean;
	readonly deploymentId?: string;
	readonly planDigest?: string;
	readonly engine: string;
	readonly engineVersion: string;
	readonly summary: { readonly create: number; readonly update: number; readonly replace: number; readonly delete: number; /** Resources that are already in the cloud and only join the state. */ readonly import?: number };
	readonly changes: readonly { readonly address: string; readonly actionKind: DeploymentActionKind }[];
	/** The old and new value of each setting. Only for reading, and never stored. */
	readonly planned?: readonly PlannedChange[];
	readonly targets: readonly DeploymentTarget[];
	readonly targetVerification?: TargetVerification;
	readonly inputSummary?: DeploymentInputSummary;
	readonly stateSummary?: StateSummary;
	/** The findings of the company rules included. */
	readonly diagnostics: readonly DeploymentDiagnostic[];
	readonly rules?: PlanRules;
	/** Machines that count against a limit of the cloud. */
	readonly needs?: readonly PlanNeed[];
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

const actionKinds: ReadonlySet<string> = new Set(['create', 'update', 'replace', 'delete', 'read', 'import', 'noOp']);
const states: ReadonlySet<string> = new Set(['running', 'succeeded', 'failed', 'interrupted']);
const resourceStatuses: ReadonlySet<string> = new Set(['running', 'complete', 'errored']);
const verificationStatuses: ReadonlySet<string> = new Set(['verified', 'localOnly', 'unresolved']);
const stateOwnershipStatuses: ReadonlySet<string> = new Set(['new', 'owned', 'unattributed', 'conflict', 'reconciliationRequired', 'blocked']);
const maxItems = 500;
const maxEvents = 2000;
const maxTargets = 64;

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
	return value.slice(0, maxTargets).filter(isRecord).flatMap(item => {
		const provider = text(item.provider, 16);
		if (!provider) {
			return [];
		}
		const alias = text(item.alias, 64);
		const targetName = text(item.targetName, 160);
		const signedInAs = text(item.signedInAs, 160);
		const directoryOrRole = text(item.directoryOrRole, 160);
		return [{
			provider,
			...(alias ? { alias } : {}),
			...(targetName ? { targetName } : {}),
			...(signedInAs ? { signedInAs } : {}),
			...(directoryOrRole ? { directoryOrRole } : {}),
		}];
	});
}

function parseSafeBinding(value: unknown): Record<string, string> | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const out: Record<string, string> = {};
	for (const [key, raw] of Object.entries(value).slice(0, 16)) {
		if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(key)) {
			continue;
		}
		const cleaned = text(raw, 256);
		if (cleaned) {
			out[key] = cleaned;
		}
	}
	return Object.keys(out).length ? out : undefined;
}

function parseTargetBlockers(value: unknown): TargetBlocker[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.slice(0, maxTargets).filter(isRecord).flatMap(item => {
		const code = text(item.code, 64);
		const message = text(item.message, 512);
		if (!code || !message) {
			return [];
		}
		const sourceFile = text(item.sourceFile, 255);
		const sourceLine = optionalCount(item.sourceLine);
		const provider = text(item.provider, 64);
		const alias = text(item.alias, 64);
		return [{
			code,
			message,
			...(sourceFile ? { sourceFile } : {}),
			...(sourceLine !== undefined && sourceLine >= 1 ? { sourceLine } : {}),
			...(provider ? { provider } : {}),
			...(alias ? { alias } : {}),
		}];
	});
}

function parseDestinationOperations(value: unknown): TargetDestinationOperations | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	return {
		create: count(value.create),
		update: count(value.update),
		replace: count(value.replace),
		delete: count(value.delete),
		read: count(value.read),
		noOp: count(value.noOp),
	};
}

/** Strictly parses `prepareDeployment.targetVerification` or `studioInput(inventory).targetSummary`. */
export function parseTargetVerification(value: unknown): TargetVerification | undefined {
	if (!isRecord(value) || typeof value.status !== 'string' || !verificationStatuses.has(value.status)) {
		return undefined;
	}
	const overallStatus = value.status as TargetVerificationStatus;
	const blockers = parseTargetBlockers(value.blockers);
	const rawDestinations = Array.isArray(value.destinations) ? value.destinations.slice(0, maxTargets).filter(isRecord) : [];
	const destinations: TargetDestination[] = rawDestinations.flatMap(item => {
		const provider = text(item.provider, 32) ?? text(item.family, 32);
		if (!provider) {
			return [];
		}
		const providerType = text(item.providerType, 64);
		const providerSource = text(item.providerSource, 160);
		const alias = text(item.alias, 64);
		const classification = text(item.classification, 32);
		const directoryOnly = item.directoryOnly === true ? true : item.directoryOnly === false ? false : undefined;
		const linked = typeof item.linked === 'boolean' ? item.linked : undefined;
		const binding = parseSafeBinding(item.binding);
		const targetName = text(item.targetName, 160)
			?? binding?.label
			?? binding?.subscriptionId
			?? binding?.profile
			?? binding?.projectId;
		const signedInAs = text(item.signedInAs, 160);
		// Unverified rows fall back to the stored link: say it is the tenant, or it reads like a second subscription id.
		const directoryOrRole = text(item.directoryOrRole, 160) ?? (binding?.tenantId ? `tenant ${binding.tenantId}` : undefined);
		const locations = Array.isArray(item.locations)
			? item.locations.slice(0, 32).map(loc => text(loc, 64)).filter((loc): loc is string => !!loc)
			: [];
		const operations = parseDestinationOperations(item.operations);
		const resourceCount = optionalCount(item.resourceCount);
		const dataCount = optionalCount(item.dataCount);
		const stateOnlyCount = optionalCount(item.stateOnlyCount);
		const moduleCount = optionalCount(item.moduleCount);
		const explicitOpCount = optionalCount(item.operationCount);
		const operationCount = explicitOpCount !== undefined
			? explicitOpCount
			: operations
				? operations.create + operations.update + operations.replace + operations.delete + operations.read
				: (resourceCount !== undefined || dataCount !== undefined || stateOnlyCount !== undefined)
					? (resourceCount ?? 0) + (dataCount ?? 0) + (stateOnlyCount ?? 0)
					: undefined;
		const sourceFile = text(item.sourceFile, 255);
		const sourceLine = optionalCount(item.sourceLine);
		const destBlockers = parseTargetBlockers(item.blockers);
		const isCloud = provider === 'azure' || provider === 'aws' || provider === 'google';
		const status: TargetVerificationStatus = typeof item.status === 'string' && verificationStatuses.has(item.status)
			? item.status as TargetVerificationStatus
			: (destBlockers.length > 0 || provider === 'other' || (isCloud && linked === false))
				? 'unresolved'
				: provider === 'local'
					? 'localOnly'
					: overallStatus === 'unresolved' && !linked && !targetName
						? 'unresolved'
						: 'verified';
		return [{
			provider,
			...(providerType ? { providerType } : {}),
			...(providerSource ? { providerSource } : {}),
			...(alias ? { alias } : {}),
			...(classification ? { classification } : {}),
			...(directoryOnly !== undefined ? { directoryOnly } : {}),
			...(linked !== undefined ? { linked } : {}),
			...(targetName ? { targetName } : {}),
			...(signedInAs ? { signedInAs } : {}),
			...(directoryOrRole ? { directoryOrRole } : {}),
			...(binding ? { binding } : {}),
			locations,
			...(operationCount !== undefined ? { operationCount } : {}),
			...(operations ? { operations } : {}),
			...(resourceCount !== undefined ? { resourceCount } : {}),
			...(dataCount !== undefined ? { dataCount } : {}),
			...(stateOnlyCount !== undefined ? { stateOnlyCount } : {}),
			...(moduleCount !== undefined ? { moduleCount } : {}),
			...(sourceFile ? { sourceFile } : {}),
			...(sourceLine !== undefined && sourceLine >= 1 ? { sourceLine } : {}),
			status,
			blockers: destBlockers,
		}];
	});
	return { status: overallStatus, destinations, blockers };
}

/** Strictly parses `prepareDeployment.inputSummary`. */
export function parseInputSummary(value: unknown): DeploymentInputSummary | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const environment = text(value.environment, 64);
	if (!environment) {
		return undefined;
	}
	const selectedFile = text(value.selectedFile, 255);
	const autoFiles = Array.isArray(value.autoFiles)
		? value.autoFiles.slice(0, maxTargets).map(item => text(item, 255)).filter((item): item is string => !!item)
		: [];
	return {
		environment,
		...(selectedFile ? { selectedFile } : {}),
		autoFiles,
	};
}

/** Strictly parses `prepareDeployment.stateSummary` or `studioInput(inventory).stateSummary`. */
export function parseStateSummary(value: unknown): StateSummary | undefined {
	if (!isRecord(value) || typeof value.ownershipStatus !== 'string' || !stateOwnershipStatuses.has(value.ownershipStatus)) {
		return undefined;
	}
	const stateLabel = text(value.stateLabel, 256);
	const workspace = text(value.workspace, 128);
	const stateRevision = text(value.stateRevision, 128);
	if (!stateLabel || !workspace || !stateRevision) {
		return undefined;
	}
	const blockers: StateBlocker[] = Array.isArray(value.blockers)
		? value.blockers.slice(0, maxTargets).filter(isRecord).flatMap(item => {
			const code = text(item.code, 64);
			const message = text(item.message, 512);
			return code && message ? [{ code, message }] : [];
		})
		: [];
	return {
		stateLabel,
		workspace,
		ownershipStatus: value.ownershipStatus as StateOwnershipStatus,
		stateRevision,
		blockers,
	};
}

/** True when local state cannot be safely planned or applied (blockers, conflict, unattributed, or reconciliation required). */
export function isStateSummaryBlocked(summary: StateSummary | undefined): boolean {
	if (!summary) {
		return false;
	}
	return summary.blockers.length > 0
		|| (summary.ownershipStatus !== 'new' && summary.ownershipStatus !== 'owned')
		|| summary.stateLabel === 'unavailable'
		|| summary.workspace === 'unresolved';
}

/** Strictly parses a `studioInput` (`action: 'inventory'`) reply including `targetSummary` and `conflictDetails`. */
export function parseStudioInputInventory(value: unknown): StudioInputInventory | undefined {
	if (!isRecord(value) || !isRecord(value.review)) {
		return undefined;
	}
	const environment = text(value.environment, 64) ?? 'default';
	const reviewRevision = text(value.reviewRevision, 128);
	if (!reviewRevision) {
		return undefined;
	}
	const files: StudioInputFile[] = Array.isArray(value.files)
		? value.files.slice(0, maxTargets).filter(isRecord).flatMap(item => {
			const file = text(item.file, 255);
			if (!file) {
				return [];
			}
			const names = Array.isArray(item.names)
				? item.names.slice(0, 256).map(n => text(n, 128)).filter((n): n is string => !!n)
				: [];
			const revision = text(item.revision, 128);
			return [{
				file,
				autoLoaded: item.autoLoaded === true,
				selected: item.selected === true,
				names,
				...(revision ? { revision } : {}),
			}];
		})
		: [];
	const stored = Array.isArray(value.stored)
		? value.stored.slice(0, 256).map(n => text(n, 128)).filter((n): n is string => !!n)
		: [];
	const projectBindings = Array.isArray(value.projectBindings)
		? value.projectBindings.slice(0, 256).map(n => text(n, 128)).filter((n): n is string => !!n)
		: [];
	const missing = Array.isArray(value.review.missing)
		? value.review.missing.slice(0, 256).map(n => text(n, 256)).filter((n): n is string => !!n)
		: [];
	const conflicts = Array.isArray(value.review.conflicts)
		? value.review.conflicts.slice(0, 256).map(n => text(n, 512)).filter((n): n is string => !!n)
		: [];
	const conflictDetails: InputConflictDetail[] = Array.isArray(value.review.conflictDetails)
		? value.review.conflictDetails.slice(0, 256).filter(isRecord).flatMap(item => {
			const name = text(item.name, 160);
			if (!name) {
				return [];
			}
			const sources = Array.isArray(item.sources)
				? item.sources.slice(0, 16).map(s => text(s, 160)).filter((s): s is string => !!s)
				: [];
			const code = text(item.code, 64);
			return [{ name, sources, ...(code ? { code } : {}) }];
		})
		: [];
	const rows: InputReviewRow[] = Array.isArray(value.review.rows)
		? value.review.rows.slice(0, 256).filter(isRecord).flatMap(item => {
			const name = text(item.name, 160);
			if (!name) {
				return [];
			}
			const sources = Array.isArray(item.sources)
				? item.sources.slice(0, 32).map(s => text(s, 160)).filter((s): s is string => !!s)
				: [];
			const winningSource = text(item.winningSource, 160);
			return [{ name, sources, ...(winningSource ? { winningSource } : {}) }];
		})
		: [];
	const targetSummary = parseTargetVerification(value.targetSummary);
	const stateSummary = parseStateSummary(value.stateSummary);
	const environments = parseEnvironmentStates(value.environments);
	return {
		environment,
		reviewRevision,
		files,
		stored,
		projectBindings,
		review: { missing, conflicts, conflictDetails, rows },
		...(targetSummary ? { targetSummary } : {}),
		...(stateSummary ? { stateSummary } : {}),
		...(environments !== undefined ? { environments } : {}),
	};
}

/** Strips signed-in usernames from target verification before posting to Studio or storing in history. */
export function stripSignedInFromVerification(verification: TargetVerification | undefined): TargetVerification | undefined {
	if (!verification) {
		return undefined;
	}
	return {
		...verification,
		destinations: verification.destinations.map(({ signedInAs: _omit, ...rest }) => rest),
	};
}

/** Strictly parses a `prepareDeployment` reply. A token, if one slipped through, is dropped. */
export function parsePreparedDeployment(value: unknown): PreparedDeployment | undefined {
	if (!isRecord(value) || (value.status !== 'ready' && value.status !== 'noChanges' && value.status !== 'failed' && value.status !== 'denied')) {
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
	const planned = parsePlanned(value.planned);
	const targetVerification = parseTargetVerification(value.targetVerification);
	const inputSummary = parseInputSummary(value.inputSummary);
	const stateSummary = parseStateSummary(value.stateSummary);
	const rules = parsePlanRules(value.rules);
	const needs = parsePlanNeeds(value.needs);
	return {
		status: value.status,
		destroy: value.destroy === true,
		...(ready ? { deploymentId: value.deploymentId as string } : {}),
		...(typeof value.planDigest === 'string' && /^[0-9a-f]{64}$/.test(value.planDigest) ? { planDigest: value.planDigest } : {}),
		engine: value.engine === 'openTofu' ? 'OpenTofu' : 'Terraform',
		engineVersion: text(value.engineVersion, 32) ?? '',
		summary: { create: count(summary.create), update: count(summary.update), replace: count(summary.replace), delete: count(summary.delete), ...(count(summary.import) ? { import: count(summary.import) } : {}) },
		changes,
		...(planned ? { planned } : {}),
		targets: parseTargets(value.cloudTargets),
		...(targetVerification ? { targetVerification } : {}),
		...(inputSummary ? { inputSummary } : {}),
		...(stateSummary ? { stateSummary } : {}),
		diagnostics: [...ruleDiagnostics(rules), ...parseDiagnostics(value.diagnostics)],
		...(rules ? { rules } : {}),
		...(needs.length ? { needs } : {}),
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
	readonly targetVerification?: TargetVerification;
	readonly inputSummary?: DeploymentInputSummary;
	readonly stateSummary?: StateSummary;
	readonly changes: PreparedDeployment['changes'];
	readonly planned?: PreparedDeployment['planned'];
	/** The saved files that were planned. */
	readonly sourceRevision?: string;
	readonly planDiagnostics: readonly DeploymentDiagnostic[];
	readonly times: { readonly planStarted: number; readonly planFinished?: number; readonly applyStarted?: number; readonly finished?: number };
	readonly progress?: Omit<DeploymentProgress, 'events' | 'truncated'> & { readonly events: readonly CanvasDeploymentEvent[]; readonly truncated: boolean };
}

/** The view after a plan reply: failed, nothing to do, or waiting for the native confirmation. */
export function viewForPlan(base: DeploymentView, plan: PreparedDeployment, now: number): DeploymentView {
	const safeVerification = stripSignedInFromVerification(plan.targetVerification);
	return {
		...base,
		stage: plan.status === 'failed' || plan.status === 'denied' ? 'planFailed' : plan.status === 'noChanges' || !plan.deploymentId ? 'noChanges' : 'awaitingApproval',
		engine: plan.engine,
		engineVersion: plan.engineVersion,
		...(plan.deploymentId ? { deploymentId: plan.deploymentId } : {}),
		targets: plan.targets.map(({ signedInAs: _signedInAs, ...target }) => target),
		...(safeVerification ? { targetVerification: safeVerification } : {}),
		...(plan.inputSummary ? { inputSummary: plan.inputSummary } : {}),
		...(plan.stateSummary ? { stateSummary: plan.stateSummary } : {}),
		changes: plan.changes,
		...(plan.planned ? { planned: plan.planned } : {}),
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

export function describeTargets(targets: readonly DeploymentTarget[], verification?: TargetVerification): string {
	if (verification?.status === 'localOnly') {
		return 'Local-only (no cloud providers)';
	}
	if (verification?.status === 'unresolved') {
		return verification.blockers.length
			? `Unverified destination (${verification.blockers.length} blocker${verification.blockers.length === 1 ? '' : 's'})`
			: 'Unverified destination';
	}
	if (verification?.status === 'verified' && verification.destinations.length) {
		const cloudDests = verification.destinations.filter(dest => dest.provider !== 'local');
		const list = cloudDests.length ? cloudDests : verification.destinations;
		return list.map(dest => {
			const alias = dest.alias ? ` (${dest.alias})` : '';
			const name = dest.targetName ?? 'unknown target';
			const dir = dest.directoryOrRole ? ` · ${dest.directoryOrRole}` : '';
			const signedIn = dest.signedInAs ? `, signed in as ${dest.signedInAs}` : '';
			const locs = dest.locations.length ? ` [${dest.locations.join(', ')}]` : '';
			return `${dest.provider}${alias}: ${name}${dir}${signedIn}${locs}`;
		}).join('; ');
	}
	if (!targets.length) {
		return 'Unverified destination';
	}
	return targets.map(target => `${target.provider}${target.alias ? ` (${target.alias})` : ''}: ${target.targetName ?? 'unknown target'}${target.directoryOrRole ? ` · ${target.directoryOrRole}` : ''}${target.signedInAs ? `, signed in as ${target.signedInAs}` : ''}`).join('; ');
}

export function formatPreparedDeployment(prepared: PreparedDeployment, architectureName: string): string {
	const lines = [
		`${prepared.destroy ? 'Destroy' : 'Deploy'} plan for ${architectureName}`,
		`Engine: ${prepared.engine} ${prepared.engineVersion}`.trimEnd(),
		`Account: ${describeTargets(prepared.targets, prepared.targetVerification)}`,
	];
	const workspaceName = prepared.stateSummary?.workspace && prepared.stateSummary.workspace !== 'unresolved'
		? prepared.stateSummary.workspace
		: prepared.inputSummary?.environment;
	if (workspaceName) {
		lines.push(`Workspace: ${workspaceName}`);
	}
	if (prepared.stateSummary) {
		const ownershipNote = prepared.stateSummary.ownershipStatus === 'owned'
			? ' (reuses existing state)'
			: prepared.stateSummary.ownershipStatus === 'new'
				? ' (new local state)'
				: '';
		lines.push(`State: ${prepared.stateSummary.stateLabel}${ownershipNote}`);
	}
	if (prepared.inputSummary) {
		const inputParts: string[] = [];
		if (prepared.inputSummary.selectedFile) { inputParts.push(`selected: ${prepared.inputSummary.selectedFile}`); }
		if (prepared.inputSummary.autoFiles.length) { inputParts.push(`auto-loaded: ${prepared.inputSummary.autoFiles.join(', ')}`); }
		if (inputParts.length) { lines.push(`Inputs: ${inputParts.join(' · ')}`); }
	}
	lines.push(`Changes: ${prepared.summary.create} to create, ${prepared.summary.update} to update, ${prepared.summary.replace} to replace, ${prepared.summary.delete} to destroy${prepared.summary.import ? `, ${prepared.summary.import} to import` : ''}`);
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
