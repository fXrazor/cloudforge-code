/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Stage 13 app-scoped deployment coordinator client helpers: strict bounded parsers for
 * coordinator IPC responses and pure event/snapshot reconciliation. Zero `vscode` imports so
 * Node tests load this module directly.
 */

import { randomBytes } from 'node:crypto';

export type CoordinatorRunStatus =
	| 'queued'
	| 'capturing'
	| 'planning'
	| 'awaitingApproval'
	| 'applying'
	| 'succeeded'
	| 'failed'
	| 'cancelled'
	| 'interrupted'
	| 'blocked';

export type CoordinatorBatchStatus =
	| 'queued'
	| 'running'
	| 'succeeded'
	| 'failed'
	| 'cancelled'
	| 'interrupted'
	| 'blocked'
	| 'partiallyCompleted';

export type CoordinatorOperationAction = 'create' | 'update' | 'replace' | 'delete' | 'read' | 'noOp';

export type CoordinatorOperationStatus =
	| 'planned'
	| 'queued'
	| 'active'
	| 'applied'
	| 'blocked'
	| 'failed'
	| 'unknown';

export type CoordinatorCloudProvider = 'azure' | 'aws' | 'google';

export type CoordinatorEngineName = 'terraform' | 'openTofu';

export type CoordinatorEventKind =
	| 'stageChanged'
	| 'operationChanged'
	| 'cancelRequested'
	| 'planReady'
	| 'diagnostic'
	| 'statusChanged'
	| 'reconciliationChanged'
	| 'childStateChanged';

export interface CoordinatorCloudProviderRef {
	readonly provider: CoordinatorCloudProvider;
	readonly alias?: string;
}

export interface CoordinatorRunTarget {
	readonly terraformWorkspace: string;
	readonly variableFiles: readonly string[];
	readonly cloudProviders: readonly CoordinatorCloudProviderRef[];
}

export interface CoordinatorEngineInfo {
	readonly name: CoordinatorEngineName;
	readonly version?: string;
}

export interface CoordinatorPlanSummary {
	readonly create: number;
	readonly update: number;
	readonly replace: number;
	readonly delete: number;
	readonly read: number;
	readonly noOp: number;
	readonly total: number;
}

export interface CoordinatorPlanInfo {
	readonly planDigest: string;
	readonly capturedInputDigest?: string;
	readonly summary?: CoordinatorPlanSummary;
}

export interface CoordinatorRunSummary {
	readonly type: 'run';
	readonly runId: string;
	readonly architectureId: string;
	readonly displayName: string;
	readonly status: CoordinatorRunStatus;
	readonly sourceRevision?: string;
	readonly target?: CoordinatorRunTarget;
	readonly createdAt: string;
	readonly updatedAt: string;
}

export interface CoordinatorRunSnapshot {
	readonly runId: string;
	readonly architectureId: string;
	readonly displayName: string;
	readonly sourceRevision: string;
	readonly capturedInputDigest?: string;
	readonly status: CoordinatorRunStatus;
	readonly cancelRequested: boolean;
	readonly stage?: string;
	readonly target: CoordinatorRunTarget;
	readonly engine?: CoordinatorEngineInfo;
	readonly createdAt?: string;
	readonly updatedAt?: string;
	readonly plan?: CoordinatorPlanInfo;
}

export interface CoordinatorOperation {
	readonly resourceRef: string;
	readonly type: string;
	readonly label: string;
	readonly action: CoordinatorOperationAction;
	readonly changedAttributePaths: readonly string[];
	readonly hasSensitiveAttributes: boolean;
	readonly status: CoordinatorOperationStatus;
}

export interface CoordinatorBatchSummaryChild {
	readonly childKey: string;
	readonly runId: string;
	readonly architectureId: string;
	readonly displayName: string;
	readonly status: CoordinatorRunStatus;
}

export interface CoordinatorBatchSummary {
	readonly type: 'batch';
	readonly batchId: string;
	readonly status: CoordinatorBatchStatus;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly children: readonly CoordinatorBatchSummaryChild[];
}

export type CoordinatorHistoryEntry = CoordinatorRunSummary | CoordinatorBatchSummary;

export interface CoordinatorBatchChildSnapshot {
	readonly childKey: string;
	readonly runId: string;
	readonly architectureId?: string;
	readonly displayName?: string;
	readonly status: CoordinatorRunStatus;
	readonly dependsOn: readonly string[];
	readonly blockers: readonly string[];
}

export interface CoordinatorBatchSnapshot {
	readonly batchId: string;
	readonly status: CoordinatorBatchStatus;
	readonly cancelRequested: boolean;
	readonly createdAt?: string;
	readonly updatedAt?: string;
	readonly children: readonly CoordinatorBatchChildSnapshot[];
}

export interface CoordinatorStartBatchChildResult {
	readonly childKey: string;
	readonly runId: string;
	readonly status: CoordinatorRunStatus;
	readonly dependsOn: readonly string[];
}

export interface CoordinatorStartBatchResult {
	readonly batchId: string;
	readonly status: CoordinatorBatchStatus;
	readonly children: readonly CoordinatorStartBatchChildResult[];
}

export interface CoordinatorGetBatchResult {
	readonly batch: CoordinatorBatchSnapshot;
}

export interface CoordinatorPollBatchResult {
	readonly events: readonly CoordinatorEvent[];
	readonly nextSeq: number;
	readonly cursorGap: boolean;
	readonly snapshot?: CoordinatorBatchSnapshot;
}

export interface CoordinatorBatchPollState {
	readonly batch: CoordinatorBatchSnapshot;
	readonly events: readonly CoordinatorEvent[];
	readonly lastSeq: number;
	readonly cursorGap?: boolean;
}

export interface CoordinatorEvent {
	readonly sequence: number;
	readonly kind: CoordinatorEventKind;
	readonly at: string;
	readonly runId?: string;
	readonly stage?: string;
	readonly status?: CoordinatorRunStatus | CoordinatorBatchStatus;
	readonly resourceRef?: string;
	readonly operationStatus?: CoordinatorOperationStatus;
	readonly diagnosticCode?: string;
}

export interface CoordinatorListRunsResult {
	readonly entries: readonly CoordinatorHistoryEntry[];
	readonly nextCursor?: string;
}

export interface CoordinatorGetRunResult {
	readonly run: CoordinatorRunSnapshot;
	readonly operations: readonly CoordinatorOperation[];
	readonly nextOperationCursor?: string;
}

export interface CoordinatorStartRunResult {
	readonly runId: string;
	readonly status: CoordinatorRunStatus;
	readonly reusedActive: boolean;
	readonly run: CoordinatorRunSnapshot;
}

export interface CoordinatorPollRunResult {
	readonly events: readonly CoordinatorEvent[];
	readonly nextSeq: number;
	readonly cursorGap: boolean;
	readonly snapshot?: CoordinatorRunSnapshot;
}

export interface CoordinatorPollState {
	readonly run: CoordinatorRunSnapshot;
	readonly operations: readonly CoordinatorOperation[];
	readonly events: readonly CoordinatorEvent[];
	readonly lastSeq: number;
	readonly cursorGap?: boolean;
}

export const MAX_COORDINATOR_RUN_ENTRIES = 200;
export const MAX_COORDINATOR_OPERATIONS = 500;
export const MAX_COORDINATOR_POLL_EVENTS = 512;
export const MAX_COORDINATOR_RETAINED_EVENTS = 256;
export const MAX_COORDINATOR_VAR_FILES = 64;
export const MAX_COORDINATOR_CLOUD_PROVIDERS = 99;
export const MAX_COORDINATOR_CHANGED_ATTR_PATHS = 256;
export const MAX_COORDINATOR_BATCH_CHILDREN = 32;
export const MAX_COORDINATOR_BATCH_DEPENDENCIES = 64;
const MAX_COORDINATOR_CHILD_BLOCKERS = 32;

const ACTIVE_BATCH_STATUSES: ReadonlySet<CoordinatorBatchStatus> = new Set([
	'queued', 'running',
]);

const TERMINAL_BATCH_STATUSES: ReadonlySet<CoordinatorBatchStatus> = new Set([
	'succeeded', 'failed', 'cancelled', 'interrupted', 'blocked', 'partiallyCompleted',
]);

const ALL_BATCH_STATUSES: ReadonlySet<string> = new Set([
	...ACTIVE_BATCH_STATUSES,
	...TERMINAL_BATCH_STATUSES,
]);

const ACTIVE_RUN_STATUSES: ReadonlySet<CoordinatorRunStatus> = new Set([
	'queued', 'capturing', 'planning', 'awaitingApproval', 'applying',
]);

const TERMINAL_RUN_STATUSES: ReadonlySet<CoordinatorRunStatus> = new Set([
	'succeeded', 'failed', 'cancelled', 'interrupted', 'blocked',
]);

const ALL_RUN_STATUSES: ReadonlySet<string> = new Set([
	...ACTIVE_RUN_STATUSES,
	...TERMINAL_RUN_STATUSES,
]);

const OPERATION_ACTIONS: ReadonlySet<string> = new Set([
	'create', 'update', 'replace', 'delete', 'read', 'noOp',
]);

const OPERATION_STATUSES: ReadonlySet<string> = new Set([
	'planned', 'queued', 'active', 'applied', 'blocked', 'failed', 'unknown',
]);

const CLOUD_PROVIDERS: ReadonlySet<string> = new Set(['azure', 'aws', 'google']);

const ENGINE_NAMES: ReadonlySet<string> = new Set(['terraform', 'openTofu']);

const EVENT_KINDS: ReadonlySet<string> = new Set([
	'stageChanged', 'operationChanged', 'cancelRequested', 'planReady', 'diagnostic', 'statusChanged', 'reconciliationChanged', 'childStateChanged',
]);

const HEX_64_RE = /^[0-9a-f]{64}$/;
const PROVIDER_ALIAS_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const CHILD_KEY_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const SAFE_TOKEN_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const STAGE_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const WINDOWS_DRIVE_RE = /(?:^|[\s"'(=:])[A-Za-z]:[\\/]/;
const UNIX_ABS_PATH_RE = /^\/(?:Users|home|var|tmp|etc|opt|proc|private|Volumes|mnt)\//i;
const PATH_TRAVERSAL_RE = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

const FORBIDDEN_RESPONSE_KEYS: ReadonlySet<string> = new Set([
	'rootPath', 'projectRootPath', 'architectureRootPath', 'rawPlan', 'rawPlanJson', 'credentials', 'secret', 'secrets', 'stdout', 'stderr',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasForbiddenKey(record: Record<string, unknown>): boolean {
	return Object.keys(record).some(key => FORBIDDEN_RESPONSE_KEYS.has(key));
}

function containsLocalPath(value: string): boolean {
	return value.includes('\\') || WINDOWS_DRIVE_RE.test(value) || UNIX_ABS_PATH_RE.test(value) || PATH_TRAVERSAL_RE.test(value);
}

function isOpaqueId(value: unknown, max = 256): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= max && !CONTROL_CHARS_RE.test(value) && !containsLocalPath(value);
}

function isSafeText(value: unknown, max: number): value is string {
	return typeof value === 'string' && value.trim().length > 0 && value.length <= max && !CONTROL_CHARS_RE.test(value) && !containsLocalPath(value);
}

function isHex64(value: unknown): value is string {
	return typeof value === 'string' && HEX_64_RE.test(value);
}

function isTimestamp(value: unknown): value is string {
	return typeof value === 'string' && value.length <= 64 && RFC3339_RE.test(value);
}

function isRunStatus(value: unknown): value is CoordinatorRunStatus {
	return typeof value === 'string' && ALL_RUN_STATUSES.has(value);
}

function isBatchStatus(value: unknown): value is CoordinatorBatchStatus {
	return typeof value === 'string' && ALL_BATCH_STATUSES.has(value);
}

function isChildKey(value: unknown): value is string {
	return typeof value === 'string' && CHILD_KEY_RE.test(value) && value !== '.' && value !== '..' && !containsLocalPath(value);
}

function isSafeBlockerCode(value: unknown): value is string {
	return typeof value === 'string' && SAFE_TOKEN_RE.test(value) && !containsLocalPath(value);
}

function isNonNegativeInt(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSafeVariableFile(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
		return false;
	}
	if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes(':') || CONTROL_CHARS_RE.test(value)) {
		return false;
	}
	if (!/\.tfvars(\.json)?$/i.test(value)) {
		return false;
	}
	const segments = value.split('/');
	if (segments.length < 1 || segments.length > 16) {
		return false;
	}
	return segments.every(segment => segment.length > 0 && segment.length <= 255 && segment !== '.' && segment !== '..' && !segment.startsWith('.') && !/[<>:"/\\|?*]/.test(segment));
}

function parseTarget(value: unknown): CoordinatorRunTarget | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (!isSafeText(value.terraformWorkspace, 128)) {
		return undefined;
	}
	if (!Array.isArray(value.variableFiles) || value.variableFiles.length > MAX_COORDINATOR_VAR_FILES) {
		return undefined;
	}
	const variableFiles: string[] = [];
	const seenFiles = new Set<string>();
	for (const file of value.variableFiles) {
		if (!isSafeVariableFile(file)) {
			return undefined;
		}
		const lower = file.toLowerCase();
		if (seenFiles.has(lower)) {
			return undefined;
		}
		seenFiles.add(lower);
		variableFiles.push(file);
	}
	if (!Array.isArray(value.cloudProviders) || value.cloudProviders.length > MAX_COORDINATOR_CLOUD_PROVIDERS) {
		return undefined;
	}
	const cloudProviders: CoordinatorCloudProviderRef[] = [];
	const seenProviders = new Set<string>();
	for (const entry of value.cloudProviders) {
		if (!isRecord(entry) || hasForbiddenKey(entry) || typeof entry.provider !== 'string' || !CLOUD_PROVIDERS.has(entry.provider)) {
			return undefined;
		}
		if (entry.alias !== undefined && (typeof entry.alias !== 'string' || !PROVIDER_ALIAS_RE.test(entry.alias))) {
			return undefined;
		}
		const key = `${entry.provider}:${entry.alias ?? ''}`;
		if (seenProviders.has(key)) {
			return undefined;
		}
		seenProviders.add(key);
		cloudProviders.push(entry.alias !== undefined
			? { provider: entry.provider as CoordinatorCloudProvider, alias: entry.alias }
			: { provider: entry.provider as CoordinatorCloudProvider });
	}
	return {
		terraformWorkspace: value.terraformWorkspace,
		variableFiles,
		cloudProviders,
	};
}

function parseEngine(value: unknown): CoordinatorEngineInfo | undefined {
	if (!isRecord(value) || hasForbiddenKey(value) || typeof value.name !== 'string' || !ENGINE_NAMES.has(value.name)) {
		return undefined;
	}
	if (value.version !== undefined && !isSafeText(value.version, 64)) {
		return undefined;
	}
	return {
		name: value.name as CoordinatorEngineName,
		...(value.version !== undefined ? { version: value.version } : {}),
	};
}

function parsePlanSummary(value: unknown): CoordinatorPlanSummary | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	const create = value.create;
	const update = value.update;
	const replace = value.replace;
	const del = value.delete;
	const read = value.read;
	const noOp = value.noOp;
	const total = value.total;
	if (!isNonNegativeInt(create) || !isNonNegativeInt(update) || !isNonNegativeInt(replace) || !isNonNegativeInt(del) || !isNonNegativeInt(read) || !isNonNegativeInt(noOp)) {
		return undefined;
	}
	if (total !== undefined && !isNonNegativeInt(total)) {
		return undefined;
	}
	return {
		create,
		update,
		replace,
		delete: del,
		read,
		noOp,
		total: total ?? (create + update + replace + del + read + noOp),
	};
}

function parsePlan(value: unknown): CoordinatorPlanInfo | undefined {
	if (!isRecord(value) || hasForbiddenKey(value) || !isHex64(value.planDigest)) {
		return undefined;
	}
	if (value.capturedInputDigest !== undefined && !isHex64(value.capturedInputDigest)) {
		return undefined;
	}
	let summary: CoordinatorPlanSummary | undefined;
	if (value.summary !== undefined) {
		summary = parsePlanSummary(value.summary);
		if (!summary) {
			return undefined;
		}
	}
	return {
		planDigest: value.planDigest,
		...(value.capturedInputDigest !== undefined ? { capturedInputDigest: value.capturedInputDigest } : {}),
		...(summary ? { summary } : {}),
	};
}

export function isCoordinatorRunActive(status: CoordinatorRunStatus): boolean {
	return ACTIVE_RUN_STATUSES.has(status);
}

export function isCoordinatorRunTerminal(status: CoordinatorRunStatus): boolean {
	return TERMINAL_RUN_STATUSES.has(status);
}

export function isCoordinatorBatchActive(status: CoordinatorBatchStatus): boolean {
	return ACTIVE_BATCH_STATUSES.has(status);
}

export function isCoordinatorBatchTerminal(status: CoordinatorBatchStatus): boolean {
	return TERMINAL_BATCH_STATUSES.has(status);
}

export function parseCoordinatorRunSummary(value: unknown): CoordinatorRunSummary | undefined {
	if (!isRecord(value) || hasForbiddenKey(value) || value.type !== 'run') {
		return undefined;
	}
	if (
		!isOpaqueId(value.runId) ||
		!isOpaqueId(value.architectureId) ||
		!isSafeText(value.displayName, 128) ||
		!isRunStatus(value.status) ||
		!isTimestamp(value.createdAt) ||
		!isTimestamp(value.updatedAt)
	) {
		return undefined;
	}
	if (value.sourceRevision !== undefined && !isHex64(value.sourceRevision)) {
		return undefined;
	}
	let target: CoordinatorRunTarget | undefined;
	if (value.target !== undefined) {
		target = parseTarget(value.target);
		if (!target) {
			return undefined;
		}
	}
	return {
		type: 'run',
		runId: value.runId,
		architectureId: value.architectureId,
		displayName: value.displayName,
		status: value.status,
		...(value.sourceRevision !== undefined ? { sourceRevision: value.sourceRevision } : {}),
		...(target ? { target } : {}),
		createdAt: value.createdAt,
		updatedAt: value.updatedAt,
	};
}

export function parseCoordinatorBatchSummary(value: unknown): CoordinatorBatchSummary | undefined {
	if (!isRecord(value) || hasForbiddenKey(value) || value.type !== 'batch') {
		return undefined;
	}
	if (
		!isOpaqueId(value.batchId) ||
		!isBatchStatus(value.status) ||
		!isTimestamp(value.createdAt) ||
		!isTimestamp(value.updatedAt) ||
		!Array.isArray(value.children) ||
		value.children.length === 0 ||
		value.children.length > MAX_COORDINATOR_BATCH_CHILDREN
	) {
		return undefined;
	}
	const children: CoordinatorBatchSummaryChild[] = [];
	const seenKeys = new Set<string>();
	for (const rawChild of value.children) {
		if (!isRecord(rawChild) || hasForbiddenKey(rawChild)) {
			return undefined;
		}
		if (
			!isChildKey(rawChild.childKey) ||
			seenKeys.has(rawChild.childKey) ||
			!isOpaqueId(rawChild.runId) ||
			!isOpaqueId(rawChild.architectureId) ||
			!isSafeText(rawChild.displayName, 128) ||
			!isRunStatus(rawChild.status)
		) {
			return undefined;
		}
		seenKeys.add(rawChild.childKey);
		children.push({
			childKey: rawChild.childKey,
			runId: rawChild.runId,
			architectureId: rawChild.architectureId,
			displayName: rawChild.displayName,
			status: rawChild.status,
		});
	}
	return {
		type: 'batch',
		batchId: value.batchId,
		status: value.status,
		createdAt: value.createdAt,
		updatedAt: value.updatedAt,
		children,
	};
}

export function parseCoordinatorListRuns(value: unknown): CoordinatorListRunsResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value) || !Array.isArray(value.entries) || value.entries.length > MAX_COORDINATOR_RUN_ENTRIES) {
		return undefined;
	}
	if (value.nextCursor !== undefined && !isOpaqueId(value.nextCursor)) {
		return undefined;
	}
	const entries: CoordinatorHistoryEntry[] = [];
	for (const raw of value.entries) {
		if (isRecord(raw) && raw.type === 'batch') {
			const parsedBatch = parseCoordinatorBatchSummary(raw);
			if (!parsedBatch) {
				return undefined;
			}
			entries.push(parsedBatch);
			continue;
		}
		const parsed = parseCoordinatorRunSummary(raw);
		if (!parsed) {
			return undefined;
		}
		entries.push(parsed);
	}
	return {
		entries,
		...(value.nextCursor !== undefined ? { nextCursor: value.nextCursor } : {}),
	};
}

export function parseCoordinatorRunSnapshot(value: unknown): CoordinatorRunSnapshot | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (
		!isOpaqueId(value.runId) ||
		!isOpaqueId(value.architectureId) ||
		!isSafeText(value.displayName, 128) ||
		!isHex64(value.sourceRevision) ||
		!isRunStatus(value.status) ||
		typeof value.cancelRequested !== 'boolean'
	) {
		return undefined;
	}
	if (value.capturedInputDigest !== undefined && !isHex64(value.capturedInputDigest)) {
		return undefined;
	}
	if (value.stage !== undefined && (typeof value.stage !== 'string' || !STAGE_RE.test(value.stage))) {
		return undefined;
	}
	const target = parseTarget(value.target);
	if (!target) {
		return undefined;
	}
	let engine: CoordinatorEngineInfo | undefined;
	if (value.engine !== undefined) {
		engine = parseEngine(value.engine);
		if (!engine) {
			return undefined;
		}
	}
	if (value.createdAt !== undefined && !isTimestamp(value.createdAt)) {
		return undefined;
	}
	if (value.updatedAt !== undefined && !isTimestamp(value.updatedAt)) {
		return undefined;
	}
	let plan: CoordinatorPlanInfo | undefined;
	if (value.plan !== undefined) {
		plan = parsePlan(value.plan);
		if (!plan) {
			return undefined;
		}
	}
	return {
		runId: value.runId,
		architectureId: value.architectureId,
		displayName: value.displayName,
		sourceRevision: value.sourceRevision,
		...(value.capturedInputDigest !== undefined ? { capturedInputDigest: value.capturedInputDigest } : {}),
		status: value.status,
		cancelRequested: value.cancelRequested,
		...(value.stage !== undefined ? { stage: value.stage } : {}),
		target,
		...(engine ? { engine } : {}),
		...(value.createdAt !== undefined ? { createdAt: value.createdAt } : {}),
		...(value.updatedAt !== undefined ? { updatedAt: value.updatedAt } : {}),
		...(plan ? { plan } : {}),
	};
}

export function parseCoordinatorRunEnvelope(value: unknown): { readonly run: CoordinatorRunSnapshot } | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	const run = parseCoordinatorRunSnapshot(value.run);
	return run ? { run } : undefined;
}

export function parseCoordinatorOperation(value: unknown): CoordinatorOperation | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (
		!isOpaqueId(value.resourceRef) ||
		!isSafeText(value.type, 128) ||
		!isSafeText(value.label, 256) ||
		typeof value.action !== 'string' || !OPERATION_ACTIONS.has(value.action) ||
		!Array.isArray(value.changedAttributePaths) || value.changedAttributePaths.length > MAX_COORDINATOR_CHANGED_ATTR_PATHS ||
		typeof value.hasSensitiveAttributes !== 'boolean' ||
		typeof value.status !== 'string' || !OPERATION_STATUSES.has(value.status)
	) {
		return undefined;
	}
	const changedAttributePaths: string[] = [];
	for (const attrPath of value.changedAttributePaths) {
		if (!isSafeText(attrPath, 256)) {
			return undefined;
		}
		changedAttributePaths.push(attrPath);
	}
	return {
		resourceRef: value.resourceRef,
		type: value.type,
		label: value.label,
		action: value.action as CoordinatorOperationAction,
		changedAttributePaths,
		hasSensitiveAttributes: value.hasSensitiveAttributes,
		status: value.status as CoordinatorOperationStatus,
	};
}

export function parseCoordinatorGetRun(value: unknown): CoordinatorGetRunResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	const run = parseCoordinatorRunSnapshot(value.run);
	if (!run || !Array.isArray(value.operations) || value.operations.length > MAX_COORDINATOR_OPERATIONS) {
		return undefined;
	}
	if (value.nextOperationCursor !== undefined && !isOpaqueId(value.nextOperationCursor)) {
		return undefined;
	}
	const operations: CoordinatorOperation[] = [];
	for (const rawOp of value.operations) {
		const op = parseCoordinatorOperation(rawOp);
		if (!op) {
			return undefined;
		}
		operations.push(op);
	}
	return {
		run,
		operations,
		...(value.nextOperationCursor !== undefined ? { nextOperationCursor: value.nextOperationCursor } : {}),
	};
}

export function parseCoordinatorStartRun(value: unknown): CoordinatorStartRunResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (!isOpaqueId(value.runId) || !isRunStatus(value.status) || typeof value.reusedActive !== 'boolean') {
		return undefined;
	}
	const run = parseCoordinatorRunSnapshot(value.run);
	if (!run || run.runId !== value.runId || run.status !== value.status) {
		return undefined;
	}
	return {
		runId: value.runId,
		status: value.status,
		reusedActive: value.reusedActive,
		run,
	};
}

function parseDependsOn(raw: unknown, childKey: string): readonly string[] | undefined {
	if (!Array.isArray(raw) || raw.length > MAX_COORDINATOR_BATCH_CHILDREN) {
		return undefined;
	}
	const dependsOn: string[] = [];
	const seen = new Set<string>();
	for (const dep of raw) {
		if (!isChildKey(dep) || dep === childKey || seen.has(dep)) {
			return undefined;
		}
		seen.add(dep);
		dependsOn.push(dep);
	}
	return dependsOn;
}

export function parseCoordinatorBatchSnapshot(value: unknown): CoordinatorBatchSnapshot | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (
		!isOpaqueId(value.batchId) ||
		!isBatchStatus(value.status) ||
		typeof value.cancelRequested !== 'boolean' ||
		!Array.isArray(value.children) ||
		value.children.length === 0 ||
		value.children.length > MAX_COORDINATOR_BATCH_CHILDREN
	) {
		return undefined;
	}
	if (value.createdAt !== undefined && !isTimestamp(value.createdAt)) {
		return undefined;
	}
	if (value.updatedAt !== undefined && !isTimestamp(value.updatedAt)) {
		return undefined;
	}
	const children: CoordinatorBatchChildSnapshot[] = [];
	const childKeys = new Set<string>();
	let edgeCount = 0;
	for (const rawChild of value.children) {
		if (!isRecord(rawChild) || hasForbiddenKey(rawChild)) {
			return undefined;
		}
		if (
			!isChildKey(rawChild.childKey) ||
			childKeys.has(rawChild.childKey) ||
			!isOpaqueId(rawChild.runId) ||
			!isRunStatus(rawChild.status)
		) {
			return undefined;
		}
		if (rawChild.architectureId !== undefined && !isOpaqueId(rawChild.architectureId)) {
			return undefined;
		}
		if (rawChild.displayName !== undefined && !isSafeText(rawChild.displayName, 128)) {
			return undefined;
		}
		const dependsOn = parseDependsOn(rawChild.dependsOn, rawChild.childKey);
		if (!dependsOn) {
			return undefined;
		}
		edgeCount += dependsOn.length;
		if (edgeCount > MAX_COORDINATOR_BATCH_DEPENDENCIES) {
			return undefined;
		}
		if (!Array.isArray(rawChild.blockers) || rawChild.blockers.length > MAX_COORDINATOR_CHILD_BLOCKERS) {
			return undefined;
		}
		const blockers: string[] = [];
		for (const rawBlocker of rawChild.blockers) {
			if (!isSafeBlockerCode(rawBlocker)) {
				return undefined;
			}
			blockers.push(rawBlocker);
		}
		childKeys.add(rawChild.childKey);
		children.push({
			childKey: rawChild.childKey,
			runId: rawChild.runId,
			...(rawChild.architectureId !== undefined ? { architectureId: rawChild.architectureId } : {}),
			...(rawChild.displayName !== undefined ? { displayName: rawChild.displayName } : {}),
			status: rawChild.status,
			dependsOn,
			blockers,
		});
	}
	for (const child of children) {
		if (child.dependsOn.some(dep => !childKeys.has(dep))) {
			return undefined;
		}
	}
	return {
		batchId: value.batchId,
		status: value.status,
		cancelRequested: value.cancelRequested,
		...(value.createdAt !== undefined ? { createdAt: value.createdAt } : {}),
		...(value.updatedAt !== undefined ? { updatedAt: value.updatedAt } : {}),
		children,
	};
}

export function parseCoordinatorBatchEnvelope(value: unknown): CoordinatorGetBatchResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	const batch = parseCoordinatorBatchSnapshot(value.batch);
	return batch ? { batch } : undefined;
}

export function parseCoordinatorStartBatch(value: unknown): CoordinatorStartBatchResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (
		!isOpaqueId(value.batchId) ||
		!isBatchStatus(value.status) ||
		!Array.isArray(value.children) ||
		value.children.length === 0 ||
		value.children.length > MAX_COORDINATOR_BATCH_CHILDREN
	) {
		return undefined;
	}
	const children: CoordinatorStartBatchChildResult[] = [];
	const childKeys = new Set<string>();
	let edgeCount = 0;
	for (const rawChild of value.children) {
		if (!isRecord(rawChild) || hasForbiddenKey(rawChild)) {
			return undefined;
		}
		if (
			!isChildKey(rawChild.childKey) ||
			childKeys.has(rawChild.childKey) ||
			!isOpaqueId(rawChild.runId) ||
			!isRunStatus(rawChild.status)
		) {
			return undefined;
		}
		const dependsOn = parseDependsOn(rawChild.dependsOn, rawChild.childKey);
		if (!dependsOn) {
			return undefined;
		}
		edgeCount += dependsOn.length;
		if (edgeCount > MAX_COORDINATOR_BATCH_DEPENDENCIES) {
			return undefined;
		}
		childKeys.add(rawChild.childKey);
		children.push({
			childKey: rawChild.childKey,
			runId: rawChild.runId,
			status: rawChild.status,
			dependsOn,
		});
	}
	for (const child of children) {
		if (child.dependsOn.some(dep => !childKeys.has(dep))) {
			return undefined;
		}
	}
	return {
		batchId: value.batchId,
		status: value.status,
		children,
	};
}

function parseCoordinatorEvent(value: unknown, mode: 'run' | 'batch' = 'run'): CoordinatorEvent | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (
		typeof value.sequence !== 'number' || !Number.isSafeInteger(value.sequence) || value.sequence < 1 ||
		typeof value.kind !== 'string' || !EVENT_KINDS.has(value.kind) ||
		!isTimestamp(value.at)
	) {
		return undefined;
	}
	if (value.runId !== undefined && !isOpaqueId(value.runId)) {
		return undefined;
	}
	if (value.stage !== undefined && (typeof value.stage !== 'string' || !STAGE_RE.test(value.stage))) {
		return undefined;
	}
	if (value.status !== undefined) {
		const validStatus = value.kind === 'childStateChanged'
			? isRunStatus(value.status)
			: mode === 'batch'
				? (isBatchStatus(value.status) || isRunStatus(value.status))
				: isRunStatus(value.status);
		if (!validStatus) {
			return undefined;
		}
	}
	if (value.resourceRef !== undefined && !isOpaqueId(value.resourceRef)) {
		return undefined;
	}
	if (value.operationStatus !== undefined && (typeof value.operationStatus !== 'string' || !OPERATION_STATUSES.has(value.operationStatus))) {
		return undefined;
	}
	if (value.diagnosticCode !== undefined && (typeof value.diagnosticCode !== 'string' || !SAFE_TOKEN_RE.test(value.diagnosticCode) || containsLocalPath(value.diagnosticCode))) {
		return undefined;
	}
	if (value.kind === 'operationChanged' && (!value.resourceRef || !value.operationStatus)) {
		return undefined;
	}
	if (value.kind === 'stageChanged' && value.stage === undefined && value.status === undefined) {
		return undefined;
	}
	if (value.kind === 'childStateChanged' && (!value.runId || !value.status)) {
		return undefined;
	}
	return {
		sequence: value.sequence,
		kind: value.kind as CoordinatorEventKind,
		at: value.at,
		...(value.runId !== undefined ? { runId: value.runId } : {}),
		...(value.stage !== undefined ? { stage: value.stage } : {}),
		...(value.status !== undefined ? { status: value.status as CoordinatorRunStatus | CoordinatorBatchStatus } : {}),
		...(value.resourceRef !== undefined ? { resourceRef: value.resourceRef } : {}),
		...(value.operationStatus !== undefined ? { operationStatus: value.operationStatus as CoordinatorOperationStatus } : {}),
		...(value.diagnosticCode !== undefined ? { diagnosticCode: value.diagnosticCode } : {}),
	};
}

export function parseCoordinatorPollRun(value: unknown): CoordinatorPollRunResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (!Array.isArray(value.events) || value.events.length > MAX_COORDINATOR_POLL_EVENTS || !isNonNegativeInt(value.nextSeq) || typeof value.cursorGap !== 'boolean') {
		return undefined;
	}
	const events: CoordinatorEvent[] = [];
	for (const rawEvent of value.events) {
		const event = parseCoordinatorEvent(rawEvent, 'run');
		if (!event) {
			return undefined;
		}
		events.push(event);
	}
	let snapshot: CoordinatorRunSnapshot | undefined;
	if (value.snapshot !== undefined) {
		snapshot = parseCoordinatorRunSnapshot(value.snapshot);
		if (!snapshot) {
			return undefined;
		}
	}
	return {
		events,
		nextSeq: value.nextSeq,
		cursorGap: value.cursorGap,
		...(snapshot ? { snapshot } : {}),
	};
}

export function parseCoordinatorPollBatch(value: unknown): CoordinatorPollBatchResult | undefined {
	if (!isRecord(value) || hasForbiddenKey(value)) {
		return undefined;
	}
	if (!Array.isArray(value.events) || value.events.length > MAX_COORDINATOR_POLL_EVENTS || !isNonNegativeInt(value.nextSeq) || typeof value.cursorGap !== 'boolean') {
		return undefined;
	}
	const events: CoordinatorEvent[] = [];
	for (const rawEvent of value.events) {
		const event = parseCoordinatorEvent(rawEvent, 'batch');
		if (!event) {
			return undefined;
		}
		events.push(event);
	}
	let snapshot: CoordinatorBatchSnapshot | undefined;
	if (value.snapshot !== undefined) {
		snapshot = parseCoordinatorBatchSnapshot(value.snapshot);
		if (!snapshot) {
			return undefined;
		}
	}
	return {
		events,
		nextSeq: value.nextSeq,
		cursorGap: value.cursorGap,
		...(snapshot ? { snapshot } : {}),
	};
}

/**
 * Reconciles a coordinator poll reply into the current run state:
 * - Replaces the run snapshot authoritatively when `poll.cursorGap === true` and `poll.snapshot` is present.
 * - Applies strictly monotonic events (`sequence > state.lastSeq`).
 * - Never lets late events or late snapshots rewrite a terminal run status.
 */
export function reconcileCoordinatorPoll(state: CoordinatorPollState, poll: CoordinatorPollRunResult): CoordinatorPollState {
	let run = state.run;
	let operations = state.operations;
	let cursorGap = state.cursorGap === true || poll.cursorGap;

	if (poll.cursorGap && poll.snapshot && poll.snapshot.runId === run.runId) {
		if (!isCoordinatorRunTerminal(run.status)) {
			run = poll.snapshot;
		}
	}

	const incoming = [...poll.events]
		.filter(event => event.sequence > state.lastSeq)
		.sort((a, b) => a.sequence - b.sequence);

	let lastSeq = Math.max(state.lastSeq, poll.nextSeq);
	const mergedEvents: CoordinatorEvent[] = [...state.events];
	const seenSeq = new Set(mergedEvents.map(event => event.sequence));

	for (const event of incoming) {
		if (seenSeq.has(event.sequence)) {
			continue;
		}
		seenSeq.add(event.sequence);
		mergedEvents.push(event);
		if (event.sequence > lastSeq) {
			lastSeq = event.sequence;
		}

		// Terminal runs are immutable against late events.
		if (isCoordinatorRunTerminal(run.status)) {
			continue;
		}

		if (event.kind === 'stageChanged' || event.kind === 'statusChanged') {
			run = {
				...run,
				...(event.stage !== undefined ? { stage: event.stage } : {}),
				...(event.status !== undefined && isRunStatus(event.status) ? { status: event.status } : {}),
				updatedAt: event.at,
			};
		} else if (event.kind === 'cancelRequested') {
			run = {
				...run,
				cancelRequested: true,
				updatedAt: event.at,
			};
		} else if (event.kind === 'operationChanged' && event.resourceRef && event.operationStatus) {
			let changed = false;
			const nextOps = operations.map(op => {
				if (op.resourceRef !== event.resourceRef) {
					return op;
				}
				changed = true;
				return { ...op, status: event.operationStatus! };
			});
			if (changed) {
				operations = nextOps;
			}
			run = { ...run, updatedAt: event.at };
		}
	}

	return {
		run,
		operations,
		events: mergedEvents.slice(-MAX_COORDINATOR_RETAINED_EVENTS),
		lastSeq,
		...(cursorGap ? { cursorGap: true } : {}),
	};
}

/**
 * Reconciles a coordinator batch poll reply into the current batch state:
 * - Replaces the batch snapshot authoritatively when `poll.cursorGap === true` and `poll.snapshot` is present
 *   while preserving known child metadata and already-terminal child outcomes.
 * - Applies strictly monotonic events (`sequence > state.lastSeq`).
 * - Never lets late events or late snapshots rewrite a terminal batch or already-terminal child status.
 */
export function reconcileCoordinatorBatchPoll(state: CoordinatorBatchPollState, poll: CoordinatorPollBatchResult): CoordinatorBatchPollState {
	let batch = state.batch;
	const cursorGap = state.cursorGap === true || poll.cursorGap;

	if (poll.cursorGap && poll.snapshot && poll.snapshot.batchId === batch.batchId) {
		if (!isCoordinatorBatchTerminal(batch.status)) {
			const prevByRunId = new Map(batch.children.map(child => [child.runId, child]));
			const mergedChildren: CoordinatorBatchChildSnapshot[] = poll.snapshot.children.map(nextChild => {
				const prev = prevByRunId.get(nextChild.runId);
				const status = prev && isCoordinatorRunTerminal(prev.status) ? prev.status : nextChild.status;
				return {
					...nextChild,
					...(nextChild.architectureId !== undefined ? {} : prev?.architectureId !== undefined ? { architectureId: prev.architectureId } : {}),
					...(nextChild.displayName !== undefined ? {} : prev?.displayName !== undefined ? { displayName: prev.displayName } : {}),
					status,
				};
			});
			batch = {
				...poll.snapshot,
				...(poll.snapshot.createdAt !== undefined ? {} : batch.createdAt !== undefined ? { createdAt: batch.createdAt } : {}),
				...(poll.snapshot.updatedAt !== undefined ? {} : batch.updatedAt !== undefined ? { updatedAt: batch.updatedAt } : {}),
				children: mergedChildren,
			};
		}
	}

	const incoming = [...poll.events]
		.filter(event => event.sequence > state.lastSeq)
		.sort((a, b) => a.sequence - b.sequence);

	let lastSeq = Math.max(state.lastSeq, poll.nextSeq);
	const mergedEvents: CoordinatorEvent[] = [...state.events];
	const seenSeq = new Set(mergedEvents.map(event => event.sequence));

	for (const event of incoming) {
		if (seenSeq.has(event.sequence)) {
			continue;
		}
		seenSeq.add(event.sequence);
		mergedEvents.push(event);
		if (event.sequence > lastSeq) {
			lastSeq = event.sequence;
		}

		// Terminal batches are immutable against late events.
		if (isCoordinatorBatchTerminal(batch.status)) {
			continue;
		}

		if (event.kind === 'childStateChanged' && event.runId && event.status && isRunStatus(event.status)) {
			let changed = false;
			const nextChildren = batch.children.map(child => {
				if (child.runId !== event.runId || isCoordinatorRunTerminal(child.status)) {
					return child;
				}
				changed = true;
				return { ...child, status: event.status as CoordinatorRunStatus };
			});
			batch = {
				...batch,
				...(changed ? { children: nextChildren } : {}),
				updatedAt: event.at,
			};
		} else if (event.kind === 'statusChanged' && event.status && isBatchStatus(event.status)) {
			batch = {
				...batch,
				status: event.status,
				updatedAt: event.at,
			};
		} else if (event.kind === 'cancelRequested') {
			batch = {
				...batch,
				cancelRequested: true,
				updatedAt: event.at,
			};
		}
	}

	return {
		batch,
		events: mergedEvents.slice(-MAX_COORDINATOR_RETAINED_EVENTS),
		lastSeq,
		...(cursorGap ? { cursorGap: true } : {}),
	};
}

/** Generates a safe ASCII idempotency token matching `^[A-Za-z0-9._:-]{1,128}$`. */
export function createCoordinatorRequestKey(): string {
	return `cf-${Date.now().toString(36)}-${randomBytes(8).toString('hex')}`;
}

/** Returns true when the live workspace source revision differs from the run's captured revision. */
export function hasNewerWorkspaceEdits(run: Pick<CoordinatorRunSnapshot, 'sourceRevision'>, currentSourceRevision: string | undefined): boolean {
	return typeof currentSourceRevision === 'string' && currentSourceRevision.length > 0 && currentSourceRevision !== run.sourceRevision;
}
