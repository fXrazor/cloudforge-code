/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as electron from 'electron';
import { Event } from '../../base/common/event.js';
import { Schemas } from '../../base/common/network.js';
import { dirname, isAbsolute, join, win32 } from '../../base/common/path.js';
import { URI } from '../../base/common/uri.js';
import type { IServerChannel } from '../../base/parts/ipc/common/ipc.js';
import { localize } from '../../nls.js';
import type { ILogService } from '../../platform/log/common/log.js';
import type { ICodeWindow } from '../../platform/window/electron-main/window.js';
import { hasWorkspaceFileExtension, isSingleFolderWorkspaceIdentifier, isWorkspaceIdentifier, type IResolvedWorkspace } from '../../platform/workspace/common/workspace.js';
import { CloudForgeServiceError, CloudForgeServiceProcess, type CloudForgeBrokerMethod, type CloudForgeCoordinatorMethod, type CloudForgeServiceMethod } from './cloudForgeService.js';

export interface CloudForgeCallSuccess {
	readonly ok: true;
	readonly value: unknown;
}

export interface CloudForgeCallFailure {
	readonly ok: false;
	readonly error: {
		readonly code: string;
		readonly message: string;
	};
}

export type CloudForgeCallResult = CloudForgeCallSuccess | CloudForgeCallFailure;

export type CloudForgeCoordinatorCommand =
	| 'coordinatorStartRun'
	| 'coordinatorStartBatch'
	| 'coordinatorApprovePlan'
	| 'coordinatorListRuns'
	| 'coordinatorGetRun'
	| 'coordinatorPollRun'
	| 'coordinatorCancelRun'
	| 'coordinatorDeleteRuns';

const cloudForgeCoordinatorCommands: ReadonlySet<string> = new Set<CloudForgeCoordinatorCommand>([
	'coordinatorStartRun',
	'coordinatorStartBatch',
	'coordinatorApprovePlan',
	'coordinatorListRuns',
	'coordinatorGetRun',
	'coordinatorPollRun',
	'coordinatorCancelRun',
	'coordinatorDeleteRuns',
]);

const activeCoordinatorRunStatuses: ReadonlySet<string> = new Set([
	'queued', 'capturing', 'planning', 'awaitingApproval', 'applying'
]);

const activeCoordinatorBatchStatuses: ReadonlySet<string> = new Set([
	'queued', 'running'
]);

const coordinatorShutdownRpcTimeoutMs = 3000;

const cloudForgeMethods: ReadonlySet<string> = new Set<CloudForgeServiceMethod>([
	'openWorkspace', 'chooseTerraformRoot', 'selectArchitecture', 'readArchitecture',
	'previewProjectPackage', 'saveProjectPackage', 'chooseProjectPackage', 'openProjectPackage',
	'listLostProjects', 'recoverLostProject',
	'createProject', 'adoptProject', 'openProject', 'grantProject', 'forgetProjectAccess', 'createWorkspaceFile',
	'inspectRepository', 'importRepository', 'importArchitectureFiles', 'removeRepository', 'createArchitecture', 'renameArchitecture', 'deleteArchitecture', 'summarizeArchitectures', 'readProjectGraph', 'installGit',
	'previewArchitectureDelete', 'listDeletedArchitectures', 'restoreDeletedArchitecture', 'discardDeletedArchitecture', 'previewProjectDelete', 'purgeProjectData',
	'inspectCatalogueSchemaFile', 'importCatalogueSnapshot',
	'listCatalogueSnapshots', 'listCatalogueTypes', 'getResourceFormSchema', 'getCatalogueCoverage', 'renderResourceDraft',
	'startValidationRun', 'pollValidationRun', 'cancelValidationRun',
	'previewDraftSave', 'applyDraftSave', 'previewFocusedSave', 'applyFocusedSave',
	'previewFocusedSaveBatch', 'applyFocusedSaveBatch', 'previewBlockMoves',
	'inspectDependencies', 'studioInput', 'readResourceValues', 'projectEphemeralSnapshot', 'listCloudRegions', 'listAzureVmSizes', 'listAzureAksVersions', 'listAzureDiskSkus', 'listAzureVmImages', 'listAwsInstanceTypes', 'listAwsEksVersions', 'listGcpMachineTypes', 'listGcpGkeVersions', 'listAzurePostgresSkus', 'listAwsRdsOfferings', 'listGcpSqlTiers', 'listAzureStorageSkus', 'listAwsAvailabilityZones', 'listGcpZones', 'prepareCloudTerminal', 'listAzureComputeQuotas', 'listAwsComputeQuotas', 'listGcpComputeQuotas', 'listAzureResourceGroups', 'listAzureExistingResources', 'listCloudResources', 'generateCloudImport', 'checkCloudLimits', 'listAwsVpcs', 'listGcpNetworks', 'listAzureKeyVaults', 'listAzureKeyVaultSecrets', 'listAwsSecrets', 'listGcpSecrets', 'readModule',
	'summarizeState', 'checkCredentialSafety', 'listCloudConnections', 'setCloudConnection', 'storeCloudKey', 'removeCloudConnection', 'checkCloudSignIn', 'listCloudAccounts', 'listLiveCloudRegions', 'listCloudIdentities',
	'listProjectSecrets', 'saveProjectSecret', 'deleteProjectSecret', 'generateProjectSecret', 'copyProjectSecret', 'createSshKey', 'saveSshKeyFile',
	'diffCatalogueSnapshots', 'auditExportReadiness', 'exportPortableBundle',
	'previewProviderUpgrade', 'applyProviderUpgrade', 'recoverUpgradeJournal',
	'detectEngines', 'runEngineValidate', 'runEnginePlan', 'runEngineFmt',
	'prepareDeployment', 'startDeployment', 'pollDeployment', 'checkCloudDrift',
	'listMirrorPackages', 'checkOfflineMirrorReadiness', 'runEngineInit', 'runEngineInitOffline', 'extractProviderSchemaFromMirror',
	'importMirrorPackage', 'listProviderVersions', 'downloadProviderPackage', 'evictMirrorPackage', 'verifyMirrorIntegrity', 'planMirrorCleanup',
	'selectTerraformSkills', 'listBuiltinSkills', 'getTopologyBlueprint',
	'getLearningRecord', 'saveLearningRecord', 'submitProposal', 'reviewProposal',
	'agentArchitectureBrief', 'agentReadResource', 'agentReadFile', 'agentDescribeSchema', 'agentSearchTypes', 'agentVerifyChangeSet',
	'issueMcpGrant', 'listMcpGrants', 'revokeMcpGrant', 'setMcpGrantLive', 'renewMcpGrant', 'readLiveAgents', 'answerLiveCanvas', 'searchKnowledge', 'recallLibrary', 'study', 'importStudyDocument',
	'listTemplates', 'getTemplateDetails', 'checkTemplateCompatibility',
	'listTemplateSources', 'templateStorePath', 'importTemplatePackageFile', 'removeCachedTemplate', 'saveLocalTemplate', 'exportTemplatePackage',
	'refreshTemplateCatalogue', 'listOnlineTemplatePackages', 'downloadOnlineTemplatePackage', 'removeOnlineTemplatePackage',
	'listRecoverySnapshots', 'previewRestoreSnapshot', 'applyRestoreSnapshot',
	'getArchitectureHistory', 'getHistoryRevision', 'readHistoryFile', 'readHistoryCanvas', 'compareHistoryRevisions', 'recordHistoryRevision', 'nameHistoryRevision', 'planHistoryRestore', 'applyHistoryRestore', 'recoverHistoryRestore', 'verifyArchitectureHistory', 'planHistoryCleanup', 'applyHistoryCleanup'
]);

/** What Learning Studio can ask for in one `study` request. */
const studyOperations: ReadonlySet<string> = new Set([
	'certifications', 'importText', 'readImport', 'importKeys', 'importPassages', 'importFigure', 'cancelImport', 'saveImport', 'banks', 'deleteBank', 'questions', 'question', 'editQuestion', 'deleteQuestion', 'figure', 'check',
	'startSession', 'sessions', 'session', 'answer', 'flag', 'hint', 'reveal', 'finish', 'progress', 'remember',
	'searchQuestions', 'saveScenario', 'listScenarios', 'getScenario', 'deleteScenario', 'listExhibits', 'saveExhibit', 'validateScenarioHcl', 'materializeScenario'
]);
/** Below the service's own limit of 2 MiB for a request. */
const maxStudyRequestChars = 1_500_000;
/** The service keeps 160 KB of an answer to an agent, counted in bytes. */
const maxLiveCanvasAnswerChars = 480 * 1024;

/** The service allows `installGit` 10 minutes; the broker waits a little longer for its reply. */
const installGitTimeoutMs = 11 * 60 * 1000;
/** Reading and encrypting up to 1 GB, or the way back, also on a slow drive. */
const projectPackageTimeoutMs = 15 * 60 * 1000;
/** Stage 9B `runEnginePlan` allows 60 s for `plan` + 30 s for `show -json`; the broker waits 120 s. */
// A cloud plan first runs up to three 25 s sign-in checks, then plan (60 s) and show (30 s).
const enginePlanTimeoutMs = 3 * 60 * 1000;
/** Stage 15 `prepareDeployment`: up to three 25 s sign-in checks, a 10 min plan and a 60 s show. */
const prepareDeploymentTimeoutMs = 13 * 60 * 1000;
/** Stage 15 `startDeployment` checks sign-in again before the apply starts in the background. */
const startDeploymentTimeoutMs = 2 * 60 * 1000;
/** `listCloudResources` reads one inventory; a signed-in Azure user needs the CLI for a token first. */
const cloudInventoryTimeoutMs = 90 * 1000;
/** `checkCloudLimits` stops by itself after 45 s, and reports that as an answer. */
const cloudLimitsTimeoutMs = 60 * 1000;
/** `generateCloudImport` stops starting new plans after 12 min; the last one can take 8 min, and it may download a provider before that. */
const cloudImportTimeoutMs = 30 * 60 * 1000;
/** Stage 10 `runEngineInitOffline` allows 120 s; the broker waits 125 s. */
const engineInitOfflineTimeoutMs = 125 * 1000;
/** Stage 10 `extractProviderSchemaFromMirror` allows 120 s init + 120 s schema; the broker waits 245 s. */
const extractMirrorSchemaTimeoutMs = 245 * 1000;
/** Stage 10B `importMirrorPackage` streams & verifies large provider ZIP archives; wait 65 s. */
const importMirrorPackageTimeoutMs = 65 * 1000;
/** `downloadProviderPackage` lets the engine download for up to 600 s; the broker waits 610 s. */
const downloadProviderPackageTimeoutMs = 610 * 1000;
/** One catalogue package is one HTTPS GET (the service allows 30 s) plus verify and the online lock. */
const downloadOnlineTemplatePackageTimeoutMs = 90 * 1000;
/**
 * Refresh fetches the index, then up to 200 packages one at a time, skipping any already verified.
 * The broker waits 15 minutes. A page of requests that each hit the 30 s HTTP limit can still outlive this.
 */
const refreshTemplateCatalogueTimeoutMs = 15 * 60 * 1000;
const maxPathLength = 32767;
const maxNameLength = 255;
const maxRemoteBytes = 2048;
const cloudProviders: ReadonlySet<string> = new Set(['azure', 'aws', 'google']);
/** A batch save must fit in one service request (2 MiB) with room for the envelope. */
const maxBatchBytes = 1_900_000;
const maxSelections = 32;
const maxWorkspaceFolders = 1024;
const maxPollEvents = 512;
const maxDraftBytes = 512 * 1024;
const maxStarterFiles = 16;
const maxStarterBytes = 2 * 1024 * 1024;
const maxImportFiles = 256;
const maxImportFileBytes = 2 * 1024 * 1024;
const maxImportTotalBytes = 8 * 1024 * 1024;
const maxConfiguredRegions = 128;
const maxScopeFieldLength = 128;

const serviceErrorMessages: Readonly<Record<string, string>> = {
	INVALID_PARAMS: 'The CloudForge request is invalid.',
	PROTOCOL_MISMATCH: 'The CloudForge service protocol is not supported.',
	SERVICE_COMMIT_MISMATCH: 'The CloudForge service does not match this desktop build.',
	INVALID_STATE: 'The CloudForge workspace is not available in this window.',
	SCOPE_DENIED: 'The requested CloudForge workspace is not active in this window.',
	STALE_SOURCE: 'The workspace source changed. Reopen it to refresh the graph.',
	UNSUPPORTED_FORMAT: 'This workspace format is not supported.',
	WORKSPACE_UNAVAILABLE: 'The selected workspace is not available.',
	LIMIT_EXCEEDED: 'The workspace exceeds the CloudForge inspection limit.',
	CONSENT_REQUIRED: 'CloudForge needs your permission to read this project.',
	ALREADY_EXISTS: 'A CloudForge project or workspace file with that name already exists.',
	SCHEMA_UNAVAILABLE: 'The requested provider schema snapshot or resource type is not available.',
	REGISTRY_UNAVAILABLE: 'The provider registry could not be reached, or it has no release for that version and platform.',
	RECOVERY_REQUIRED: 'A restore was interrupted. Roll it back or finish it in the Restore Center first.',
	RESTORE_BLOCKED: 'This restore has conflicts that must be resolved first.',
	RESTORE_ROLLED_BACK: 'The restore could not finish, so every file it changed was put back.',
	HISTORY_BUSY: 'Another CloudForge window is updating this history. Try again in a moment.',
	WRONG_PASSWORD: 'That password does not open this package.',
	PACKAGE_DAMAGED: 'This is not a CloudForge project package, or the file is damaged.',
	SECRET_UNREADABLE: 'A saved secret of this project cannot be read on this computer.',
	FILE_IN_USE: 'A file of this project is in use by another program.',
	DISK_FULL: 'There is not enough space on that drive.',
	STILL_DEPLOYED: 'Resources are still deployed. Destroy them before deleting their files for good.',
	IDEMPOTENCY_CONFLICT: 'This deployment request key was already used with different inputs.',
	PLAN_MISMATCH: 'The deployment plan changed and must be reviewed again before approving.',
	DEPLOYMENT_UNSAFE: 'CloudForge blocked this deployment because its targets or state could not be verified safely.',
	CANCELLED: 'The CloudForge request was cancelled.',
	SERVICE_UNAVAILABLE: 'The CloudForge service is unavailable.',
	SERVICE_ERROR: 'The CloudForge service could not complete the request.'
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const templateListSorts: ReadonlySet<string> = new Set(['recommended', 'name', 'difficulty', 'resources']);
const templateListFacets = ['providers', 'categories', 'templateTypes', 'difficulties', 'certifications', 'sources'] as const;

function isTemplateId(value: unknown): value is string {
	return typeof value === 'string' && value.length <= 128 && /^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$/.test(value);
}

function isTemplateVersion(value: unknown): value is string {
	return typeof value === 'string' && value.length <= 64 && /^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$/.test(value);
}

function isFacetList(value: unknown): value is string[] {
	return Array.isArray(value) && value.length <= 32 && value.every(item => typeof item === 'string' && /^[a-z0-9-]{1,64}$/.test(item));
}

const templatePackagePath = /^(?:terraform\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}\.(?:tf|tf\.json|tfvars\.example)|docs\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}\.md|layout\.json|parameters\.schema\.json|README\.md|LICENSE)$/;
const templateKebab = /^[a-z0-9-]{1,64}$/;

function boundedText(value: unknown, max: number, required: boolean): value is string {
	return typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
}

/** My Library authoring: package paths only, bounded text, and the whole request under one batch. */
function validateSaveLocalTemplate(value: Record<string, unknown>): Record<string, unknown> | undefined {
	const keys = ['templateId', 'version', 'name', 'summary', 'description', 'templateType', 'providers', 'categories', 'tags', 'difficulty', 'license', 'changelog', 'previousChangelog', 'files', 'replace'];
	if (!hasOnlyKeys(value, keys) || !isTemplateId(value.templateId) || !isTemplateVersion(value.version)
		|| !boundedText(value.name, 120, true) || !boundedText(value.summary, 400, true)
		|| (value.description !== undefined && !boundedText(value.description, 4000, false))
		|| (value.templateType !== undefined && !(typeof value.templateType === 'string' && ['component', 'pattern', 'architecture', 'environment'].includes(value.templateType)))
		|| (value.difficulty !== undefined && !(typeof value.difficulty === 'string' && ['beginner', 'intermediate', 'advanced'].includes(value.difficulty)))
		|| (value.license !== undefined && !boundedText(value.license, 64, true))
		|| (value.changelog !== undefined && !boundedText(value.changelog, 2000, false))
		|| (value.previousChangelog !== undefined && !boundedText(value.previousChangelog, 256 * 1024, false))
		|| (value.replace !== undefined && typeof value.replace !== 'boolean')) {
		return undefined;
	}
	for (const [key, max] of [['providers', 4], ['categories', 32], ['tags', 32]] as const) {
		const list = value[key];
		if (list !== undefined && !(Array.isArray(list) && list.length <= max && list.every(item => typeof item === 'string' && templateKebab.test(item)))) {
			return undefined;
		}
	}
	if (!Array.isArray(value.categories) || value.categories.length === 0) {
		return undefined;
	}
	const files = value.files;
	if (!Array.isArray(files) || files.length === 0 || files.length > 40) {
		return undefined;
	}
	let bytes = 0;
	const seen = new Set<string>();
	for (const file of files) {
		if (!isRecord(file) || !hasOnlyKeys(file, ['path', 'contents']) || typeof file.path !== 'string' || !templatePackagePath.test(file.path) || seen.has(file.path) || typeof file.contents !== 'string' || file.contents.length > maxStarterBytes) {
			return undefined;
		}
		seen.add(file.path);
		bytes += file.contents.length;
	}
	if (bytes > maxBatchBytes) {
		return undefined;
	}
	const out: Record<string, unknown> = {};
	for (const key of keys) {
		if (value[key] !== undefined) {
			out[key] = key === 'files' ? files.map(file => ({ path: file.path, contents: file.contents })) : Array.isArray(value[key]) ? [...value[key] as string[]] : value[key];
		}
	}
	return out;
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
	return Object.keys(value).every(key => keys.includes(key));
}

/** A folder name under `.cloudforge-deleted`, as the service hands it out. */
function isDeletedId(value: unknown): value is string {
	return typeof value === 'string' && /^deleted-[0-9a-f]{16}$/.test(value);
}

function isCount(value: unknown, maximum: number): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

/** A Terraform provider alias (`west` in `azurerm.west`), as the service accepts it. */
function isProviderAlias(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);
}

function isOpaqueId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}

/** The name of a Terraform variable or of an SSH key. It becomes part of a file name, so nothing else is allowed. */
function isProjectSecretName(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(value) && !value.startsWith('TF_VAR_');
}

function isProjectSecretLabel(value: unknown): value is string {
	return typeof value === 'string' && value.length >= 1 && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isPasswordLength(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 16 && value <= 64;
}

const historyRevisionId = /^[0-9a-f]{32}$/;
const historyFileName = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,200}\.tf(\.json)?$/i;
const maxHistoryCanvasBytes = 1536 * 1024;

function optionalText(value: unknown, max: number): boolean {
	return value === undefined || value === null || (typeof value === 'string' && value.length <= max);
}

/**
 * Restore Center (Stage 17). Revision IDs are the service's 32-hex IDs; file names are plain
 * `.tf` / `.tf.json` names in the architecture folder; a canvas document is bounded JSON text.
 */
export function validateHistoryParams(method: string, value: Record<string, unknown>): Record<string, unknown> | undefined {
	if (!isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
		return undefined;
	}
	const scope = { workspaceId: value.workspaceId, architectureId: value.architectureId };
	const revision = (key: string) => typeof value[key] === 'string' && historyRevisionId.test(value[key] as string);
	const canvas = (key: string) => value[key] === undefined || (typeof value[key] === 'string' && Buffer.byteLength(value[key] as string, 'utf8') <= maxHistoryCanvasBytes);
	const retention = value.maxRevisions === undefined || (typeof value.maxRevisions === 'number' && Number.isInteger(value.maxRevisions) && value.maxRevisions >= 20 && value.maxRevisions <= 5000);
	switch (method) {
		case 'getArchitectureHistory': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'limit', 'beforeSequence'])) {
				return undefined;
			}
			if (value.limit !== undefined && (typeof value.limit !== 'number' || !Number.isInteger(value.limit) || value.limit < 1 || value.limit > 1000)) {
				return undefined;
			}
			if (value.beforeSequence !== undefined && (typeof value.beforeSequence !== 'number' || !Number.isInteger(value.beforeSequence) || value.beforeSequence < 0)) {
				return undefined;
			}
			return { ...scope, ...(value.limit !== undefined ? { limit: value.limit } : {}), ...(value.beforeSequence !== undefined ? { beforeSequence: value.beforeSequence } : {}) };
		}
		case 'verifyArchitectureHistory':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId']) ? scope : undefined;
		case 'planHistoryCleanup': {
			const { what, beforeMs, utcOffsetMinutes, revisionIds } = value;
			const whole = (number: unknown, low: number, high: number) => number === undefined || (typeof number === 'number' && Number.isInteger(number) && number >= low && number <= high);
			const list = (items: unknown, allowed: (item: string) => boolean, max: number) => items === undefined || (Array.isArray(items) && items.length > 0 && items.length <= max && items.every(item => typeof item === 'string' && allowed(item)));
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'what', 'beforeMs', 'utcOffsetMinutes', 'revisionIds']) ||
				(what === undefined) === (revisionIds === undefined) ||
				!list(what, item => ['layout', 'checkpoints', 'daily', 'all'].includes(item), 4) ||
				!list(revisionIds, item => historyRevisionId.test(item), 5000) ||
				!whole(beforeMs, 0, Number.MAX_SAFE_INTEGER) || !whole(utcOffsetMinutes, -840, 840)
			) {
				return undefined;
			}
			return {
				...scope,
				...(what === undefined ? {} : { what }),
				...(revisionIds === undefined ? {} : { revisionIds }),
				...(beforeMs === undefined ? {} : { beforeMs }),
				...(utcOffsetMinutes === undefined ? {} : { utcOffsetMinutes })
			};
		}
		case 'applyHistoryCleanup':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'cleanupToken']) && typeof value.cleanupToken === 'string' && /^clean-[0-9a-f]{32}$/.test(value.cleanupToken)
				? { ...scope, cleanupToken: value.cleanupToken } : undefined;
		case 'getHistoryRevision':
		case 'readHistoryCanvas':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'revisionId']) && revision('revisionId') ? { ...scope, revisionId: value.revisionId } : undefined;
		case 'readHistoryFile':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'revisionId', 'fileName']) && revision('revisionId') && typeof value.fileName === 'string' && historyFileName.test(value.fileName) && !value.fileName.includes('..')
				? { ...scope, revisionId: value.revisionId, fileName: value.fileName }
				: undefined;
		case 'compareHistoryRevisions': {
			const side = (key: string) => value[key] === 'working' || revision(key);
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'from', 'to']) && side('from') && side('to') ? { ...scope, from: value.from, to: value.to } : undefined;
		}
		case 'recordHistoryRevision': {
			const keys = ['workspaceId', 'architectureId', 'label', 'description', 'origin', 'operation', 'kind', 'name', 'txId', 'authoring', 'canvas', 'agent', 'subsystems', 'maxRevisions'];
			if (!hasOnlyKeys(value, keys) || !optionalText(value.label, 160) || !optionalText(value.description, 600) || !optionalText(value.name, 80) || !optionalText(value.txId, 64) || !canvas('canvas') || !retention) {
				return undefined;
			}
			for (const key of ['origin', 'operation', 'kind', 'authoring']) {
				if (value[key] !== undefined && (typeof value[key] !== 'string' || !/^[a-z-]{1,40}$/.test(value[key] as string))) {
					return undefined;
				}
			}
			if (value.subsystems !== undefined && (!Array.isArray(value.subsystems) || value.subsystems.length > 4 || value.subsystems.some(item => item !== 'canvas' && item !== 'resource' && item !== 'code' && item !== 'files'))) {
				return undefined;
			}
			let agent: Record<string, unknown> | undefined;
			if (value.agent !== undefined) {
				const raw = value.agent;
				if (!isRecord(raw) || !hasOnlyKeys(raw, ['source', 'task', 'outcome']) || typeof raw.source !== 'string' || raw.source.length === 0 || raw.source.length > 80 || !optionalText(raw.task, 160) || !optionalText(raw.outcome, 40)) {
					return undefined;
				}
				agent = { source: raw.source, ...(typeof raw.task === 'string' ? { task: raw.task } : {}), ...(typeof raw.outcome === 'string' ? { outcome: raw.outcome } : {}) };
			}
			const out: Record<string, unknown> = { ...scope };
			for (const key of keys.slice(2)) {
				if (key !== 'agent' && value[key] !== undefined && value[key] !== null) {
					out[key] = value[key];
				}
			}
			if (agent) {
				out.agent = agent;
			}
			return out;
		}
		case 'nameHistoryRevision':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'revisionId', 'name']) && revision('revisionId') && (value.name === null || (typeof value.name === 'string' && value.name.length <= 80))
				? { ...scope, revisionId: value.revisionId, name: value.name }
				: undefined;
		case 'planHistoryRestore': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'revisionId', 'scope', 'files', 'expectedHeadRevisionId']) || !revision('revisionId')) {
				return undefined;
			}
			if (value.scope !== 'full' && value.scope !== 'code' && value.scope !== 'files' && value.scope !== 'canvas') {
				return undefined;
			}
			if (value.files !== undefined && (!Array.isArray(value.files) || value.files.length > 256 || value.files.some(name => typeof name !== 'string' || !historyFileName.test(name) || name.includes('..')))) {
				return undefined;
			}
			if (value.expectedHeadRevisionId !== undefined && !revision('expectedHeadRevisionId')) {
				return undefined;
			}
			return {
				...scope,
				revisionId: value.revisionId,
				scope: value.scope,
				...(value.files !== undefined ? { files: value.files } : {}),
				...(value.expectedHeadRevisionId !== undefined ? { expectedHeadRevisionId: value.expectedHeadRevisionId } : {})
			};
		}
		case 'applyHistoryRestore':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'planToken', 'currentCanvas', 'maxRevisions']) && typeof value.planToken === 'string' && /^hist-[0-9a-f]{32}$/.test(value.planToken) && canvas('currentCanvas') && retention
				? { ...scope, planToken: value.planToken, ...(value.currentCanvas !== undefined ? { currentCanvas: value.currentCanvas } : {}), ...(value.maxRevisions !== undefined ? { maxRevisions: value.maxRevisions } : {}) }
				: undefined;
		case 'recoverHistoryRestore':
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'mode', 'maxRevisions']) && (value.mode === 'rollback' || value.mode === 'complete') && retention
				? { ...scope, mode: value.mode, ...(value.maxRevisions !== undefined ? { maxRevisions: value.maxRevisions } : {}) }
				: undefined;
		default:
			return undefined;
	}
}

/** A display or folder name. The service applies the full Windows naming rules. */
function isName(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= maxNameLength && !/[\u0000-\u001f\u007f]/.test(value);
}

/** A single path component the broker may join onto a path it chose. */
function isPathComponent(value: unknown): value is string {
	return isName(value) && value !== '.' && value !== '..' && !/[<>:"/\\|?*]/.test(value);
}

/** A single top-level `.tfvars` or `.tfvars.json` filename with no directory separators or traversal. */
function isVarFileName(value: unknown): value is string {
	return isPathComponent(value) && !value.startsWith('.') && /\.tfvars(\.json)?$/i.test(value);
}

/** A bounded POSIX-relative `.tfvars` / `.tfvars.json` path beneath an architecture root (Stage 13). */
function isCoordinatorVariableFile(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
		return false;
	}
	if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes(':') || /[\u0000-\u001f\u007f]/.test(value)) {
		return false;
	}
	if (!/\.tfvars(\.json)?$/i.test(value)) {
		return false;
	}
	const segments = value.split('/');
	if (segments.length < 1 || segments.length > 16) {
		return false;
	}
	return segments.every(segment => isPathComponent(segment) && !segment.startsWith('.'));
}

/** Validates a safe POSIX relative path (no leading/trailing slash, no `..`, no backslashes) for ZIP imports. */
function isSafeImportRelativePath(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
		return false;
	}
	if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes(':') || /[\u0000-\u001f\u007f]/.test(value)) {
		return false;
	}
	const segments = value.split('/');
	if (segments.length < 1 || segments.length > 16) {
		return false;
	}
	return segments.every(segment => isPathComponent(segment));
}

/** Validates a POSIX relative path (1-4 segments) inside an architecture root for Stage 14 overlays. */
function isEphemeralRelativePath(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
		return false;
	}
	if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes(':') || value.includes('\0')) {
		return false;
	}
	const segments = value.split('/');
	if (segments.length < 1 || segments.length > 4) {
		return false;
	}
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		if (!isPathComponent(segment)) {
			return false;
		}
		const lower = segment.toLowerCase();
		if (index < segments.length - 1 && lower.startsWith('.')) {
			return false;
		}
		if (index === segments.length - 1 && lower.startsWith('.') && lower !== '.terraform.lock.hcl') {
			return false;
		}
	}
	return true;
}

/** A local absolute Windows path with a drive letter. UNC and device paths are refused. */
const packageExtension = '.cfpackage';

/** The service checks the same limits. */
function isPackagePassword(value: unknown): value is string {
	return typeof value === 'string' && value.length <= 2048 && [...value].length >= 12 && [...value].length <= 1024;
}

function isLocalPath(value: string): boolean {
	return value.length > 0 && value.length <= maxPathLength && /^[a-zA-Z]:\\/.test(value) && !value.includes('\0');
}

function isSnapshotSegment(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && value !== '.' && value !== '..' && /^[A-Za-z0-9._+-]+$/.test(value);
}

function validateSnapshotKey(value: unknown): Record<string, string> | undefined {
	if (!isRecord(value) || !hasOnlyKeys(value, ['address', 'version', 'formatVersion', 'sha256'])) {
		return undefined;
	}
	if (typeof value.address !== 'string') {
		return undefined;
	}
	const segments = value.address.split('/');
	if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
		return undefined;
	}
	if (!isSnapshotSegment(value.version) || !isSnapshotSegment(value.formatVersion)) {
		return undefined;
	}
	if (typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sha256)) {
		return undefined;
	}
	return { address: value.address, version: value.version, formatVersion: value.formatVersion, sha256: value.sha256 };
}

function isTypeName(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && /^[A-Za-z0-9_-]+$/.test(value);
}

function isSchemaKind(value: unknown): value is 'resource' | 'dataSource' {
	return value === 'resource' || value === 'dataSource';
}

function isScopeText(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0 && value.length <= maxScopeFieldLength && !/[\u0000-\u001f\u007f]/.test(value);
}

function validateCloudScope(provider: 'azure' | 'aws' | 'google', value: unknown): Record<string, string> | undefined {
	if (!isRecord(value) || value.provider !== provider) {
		return undefined;
	}
	switch (provider) {
		case 'azure':
			if (!hasOnlyKeys(value, ['provider', 'cloud', 'tenantId', 'subscriptionId']) || !isScopeText(value.cloud) || !isScopeText(value.tenantId) || !isScopeText(value.subscriptionId)) {
				return undefined;
			}
			return { provider: 'azure', cloud: value.cloud, tenantId: value.tenantId, subscriptionId: value.subscriptionId };
		case 'aws':
			if (!hasOnlyKeys(value, ['provider', 'partition', 'accountId']) || !isScopeText(value.partition) || !isScopeText(value.accountId)) {
				return undefined;
			}
			return { provider: 'aws', partition: value.partition, accountId: value.accountId };
		case 'google':
			if (!hasOnlyKeys(value, ['provider', 'projectId']) || !isScopeText(value.projectId)) {
				return undefined;
			}
			return { provider: 'google', projectId: value.projectId };
	}
}

function validateDraftBody(value: unknown, depth: number): Record<string, unknown> | undefined {
	if (depth > 8 || !isRecord(value) || !hasOnlyKeys(value, ['attributes', 'blocks'])) {
		return undefined;
	}
	const attributes = value.attributes === undefined ? {} : value.attributes;
	const blocks = value.blocks === undefined ? [] : value.blocks;
	if (!isRecord(attributes) || !Array.isArray(blocks) || blocks.length > 256) {
		return undefined;
	}
	const cleanAttrs: Record<string, unknown> = {};
	for (const [key, entry] of Object.entries(attributes)) {
		if (!isTypeName(key) || !isRecord(entry)) {
			return undefined;
		}
		if (entry.kind === 'literal' && hasOnlyKeys(entry, ['kind', 'value']) && Object.hasOwn(entry, 'value')) {
			cleanAttrs[key] = { kind: 'literal', value: entry.value };
		} else if (entry.kind === 'expression' && hasOnlyKeys(entry, ['kind', 'text']) && typeof entry.text === 'string' && entry.text.length <= 16384) {
			cleanAttrs[key] = { kind: 'expression', text: entry.text };
		} else {
			return undefined;
		}
	}
	const cleanBlocks: Record<string, unknown>[] = [];
	for (const block of blocks) {
		if (!isRecord(block) || !hasOnlyKeys(block, ['name', 'origin', 'body']) || !isTypeName(block.name)) {
			return undefined;
		}
		if (block.origin !== undefined && (typeof block.origin !== 'number' || !Number.isSafeInteger(block.origin) || block.origin < 0)) {
			return undefined;
		}
		const body = block.body === undefined ? { attributes: {}, blocks: [] } : validateDraftBody(block.body, depth + 1);
		if (!body) {
			return undefined;
		}
		cleanBlocks.push({
			name: block.name,
			...(block.origin === undefined ? {} : { origin: block.origin }),
			body
		});
	}
	return { attributes: cleanAttrs, blocks: cleanBlocks };
}

/**
 * Validates the parameters the extension host may send. Parameters that the broker supplies,
 * such as project and repository paths, are rejected here so that a renderer or extension
 * can never choose them.
 */
export function validateCloudForgeServiceParams(method: string, value: unknown): Record<string, unknown> | undefined {
	if (!isRecord(value) || !cloudForgeMethods.has(method)) {
		return undefined;
	}
	switch (method as CloudForgeServiceMethod) {
		case 'openWorkspace': {
			if (!hasOnlyKeys(value, ['rootPath']) || typeof value.rootPath !== 'string' || value.rootPath.length === 0 || value.rootPath.length > maxPathLength || !isAbsolute(value.rootPath) || value.rootPath.includes('\0')) {
				return undefined;
			}
			return { rootPath: value.rootPath };
		}
		case 'chooseTerraformRoot': {
			if (!hasOnlyKeys(value, ['workspaceId', 'candidateId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.candidateId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, candidateId: value.candidateId };
		}
		case 'selectArchitecture': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId };
		}
		case 'readArchitecture': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision })
			};
		}
		case 'previewProjectPackage': {
			return hasOnlyKeys(value, ['workspaceId']) && isOpaqueId(value.workspaceId) ? { workspaceId: value.workspaceId } : undefined;
		}
		case 'saveProjectPackage': {
			// The password is passed through once and never logged. The place comes from the native save dialog.
			const { workspaceId, suggestedName, password, includeSecrets, includeValues, includeState } = value;
			if (!hasOnlyKeys(value, ['workspaceId', 'suggestedName', 'password', 'includeSecrets', 'includeValues', 'includeState']) || !isOpaqueId(workspaceId) || !isPathComponent(suggestedName) || !isPackagePassword(password)
				|| typeof includeSecrets !== 'boolean' || typeof includeValues !== 'boolean' || typeof includeState !== 'boolean') {
				return undefined;
			}
			return { workspaceId, suggestedName, password, includeSecrets, includeValues, includeState };
		}
		case 'chooseProjectPackage': {
			// `near` only sets where the native dialog starts: the person still picks the file there.
			const near = value.near;
			if (!hasOnlyKeys(value, ['near']) || (near !== undefined && (typeof near !== 'string' || !isLocalPath(near) || !near.toLowerCase().endsWith(packageExtension)))) {
				return undefined;
			}
			return near === undefined ? {} : { near };
		}
		case 'openProjectPackage': {
			if (!hasOnlyKeys(value, ['password', 'location']) || !isPackagePassword(value.password) || (value.location !== 'documents' && value.location !== 'choose')) {
				return undefined;
			}
			return { password: value.password, location: value.location };
		}
		case 'listLostProjects':
			return hasOnlyKeys(value, []) ? {} : undefined;
		case 'recoverLostProject': {
			const { name, historyIds, location } = value;
			if (!hasOnlyKeys(value, ['name', 'historyIds', 'location']) || !isPathComponent(name) || (location !== 'documents' && location !== 'choose') ||
				!Array.isArray(historyIds) || !historyIds.length || historyIds.length > 128 || !historyIds.every(id => typeof id === 'string' && historyRevisionId.test(id))) {
				return undefined;
			}
			return { name, historyIds, location };
		}
		case 'createProject': {
			// `location` says where, never a path: 'documents' is Documents\CloudForge, anything else asks with the native picker.
			if (!hasOnlyKeys(value, ['name', 'location']) || !isPathComponent(value.name) || (value.location !== undefined && value.location !== 'documents' && value.location !== 'choose')) {
				return undefined;
			}
			return value.location === 'documents' ? { name: value.name, location: 'documents' } : { name: value.name };
		}
		case 'adoptProject': {
			if (!hasOnlyKeys(value, ['pickFolder', 'name'])) {
				return undefined;
			}
			if (value.pickFolder !== undefined && typeof value.pickFolder !== 'boolean') {
				return undefined;
			}
			if (value.name !== undefined && !isPathComponent(value.name)) {
				return undefined;
			}
			return {
				...(value.pickFolder === true ? { pickFolder: true } : {}),
				...(value.name === undefined ? {} : { name: value.name })
			};
		}
		case 'openProject':
		case 'grantProject':
		case 'forgetProjectAccess':
		case 'installGit': {
			return Object.keys(value).length === 0 ? {} : undefined;
		}
		case 'createWorkspaceFile': {
			if (!hasOnlyKeys(value, ['workspaceId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId };
		}
		case 'inspectRepository': {
			const index = value.workspaceFolderIndex;
			if (!hasOnlyKeys(value, ['workspaceId', 'workspaceFolderIndex']) || !isOpaqueId(value.workspaceId) || typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= maxWorkspaceFolders) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, workspaceFolderIndex: index };
		}
		case 'importRepository': {
			if (!hasOnlyKeys(value, ['workspaceId', 'inspectionId', 'selections', 'remote', 'mode', 'includeTfvars']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.inspectionId)) {
				return undefined;
			}
			// `copy` copies the roots into the project; `link` (or no mode) records a link.
			const mode = value.mode;
			if (mode !== undefined && mode !== 'copy' && mode !== 'link') {
				return undefined;
			}
			const includeTfvars = value.includeTfvars;
			if (includeTfvars !== undefined && (typeof includeTfvars !== 'boolean' || (includeTfvars && mode !== 'copy'))) {
				return undefined;
			}
			if (!Array.isArray(value.selections) || value.selections.length === 0 || value.selections.length > maxSelections) {
				return undefined;
			}
			const selections: { candidateId: string; displayName: string }[] = [];
			for (const selection of value.selections) {
				if (!isRecord(selection) || !hasOnlyKeys(selection, ['candidateId', 'displayName']) || !isOpaqueId(selection.candidateId) || !isName(selection.displayName)) {
					return undefined;
				}
				selections.push({ candidateId: selection.candidateId, displayName: selection.displayName });
			}
			const remote = value.remote;
			if (remote !== undefined && (typeof remote !== 'string' || remote.length === 0 || Buffer.byteLength(remote, 'utf8') > maxRemoteBytes || /[\u0000-\u001f\u007f]/.test(remote))) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				inspectionId: value.inspectionId,
				selections,
				...(remote === undefined ? {} : { remote }),
				...(mode === undefined ? {} : { mode }),
				...(includeTfvars ? { includeTfvars: true } : {})
			};
		}
		case 'importArchitectureFiles': {
			if (!hasOnlyKeys(value, ['workspaceId', 'displayName', 'files', 'includeTfvars']) || !isOpaqueId(value.workspaceId) || !isPathComponent(value.displayName)) {
				return undefined;
			}
			if (value.includeTfvars !== undefined && typeof value.includeTfvars !== 'boolean') {
				return undefined;
			}
			if (!Array.isArray(value.files) || value.files.length === 0 || value.files.length > maxImportFiles) {
				return undefined;
			}
			const files: { relativePath: string; contents: string }[] = [];
			const seen = new Set<string>();
			let totalBytes = 0;
			for (const file of value.files) {
				if (!isRecord(file) || !hasOnlyKeys(file, ['relativePath', 'contents']) || !isSafeImportRelativePath(file.relativePath) || typeof file.contents !== 'string') {
					return undefined;
				}
				const lower = file.relativePath.toLowerCase();
				if (seen.has(lower)) {
					return undefined;
				}
				seen.add(lower);
				const fileBytes = Buffer.byteLength(file.contents, 'utf8');
				if (fileBytes > maxImportFileBytes) {
					return undefined;
				}
				totalBytes += fileBytes;
				if (totalBytes > maxImportTotalBytes) {
					return undefined;
				}
				files.push({ relativePath: file.relativePath, contents: file.contents });
			}
			return {
				workspaceId: value.workspaceId,
				displayName: value.displayName,
				files,
				...(value.includeTfvars === undefined ? {} : { includeTfvars: value.includeTfvars })
			};
		}
		case 'removeRepository': {
			if (!hasOnlyKeys(value, ['workspaceId', 'repositoryId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.repositoryId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, repositoryId: value.repositoryId };
		}
		case 'summarizeArchitectures': {
			return hasOnlyKeys(value, ['workspaceId']) && isOpaqueId(value.workspaceId) ? { workspaceId: value.workspaceId } : undefined;
		}
		case 'readProjectGraph': {
			return hasOnlyKeys(value, ['workspaceId', 'known']) && isOpaqueId(value.workspaceId) && (value.known === undefined || typeof value.known === 'string' && /^[0-9a-f]{16}$/.test(value.known))
				? { workspaceId: value.workspaceId, ...(value.known !== undefined ? { known: value.known } : {}) } : undefined;
		}
		case 'deleteArchitecture': {
			return hasOnlyKeys(value, ['workspaceId', 'architectureId']) && isOpaqueId(value.workspaceId) && isOpaqueId(value.architectureId)
				? { workspaceId: value.workspaceId, architectureId: value.architectureId } : undefined;
		}
		case 'previewArchitectureDelete': {
			return validateCloudForgeServiceParams('deleteArchitecture', value);
		}
		case 'listDeletedArchitectures':
		case 'previewProjectDelete': {
			return validateCloudForgeServiceParams('summarizeArchitectures', value);
		}
		case 'restoreDeletedArchitecture': {
			return hasOnlyKeys(value, ['workspaceId', 'deletedId', 'name']) && isOpaqueId(value.workspaceId) && isDeletedId(value.deletedId) && (value.name === undefined || isPathComponent(value.name))
				? { workspaceId: value.workspaceId, deletedId: value.deletedId, ...(value.name !== undefined ? { name: value.name } : {}) } : undefined;
		}
		case 'discardDeletedArchitecture': {
			return hasOnlyKeys(value, ['workspaceId', 'deletedId', 'force']) && isOpaqueId(value.workspaceId) && isDeletedId(value.deletedId) && (value.force === undefined || typeof value.force === 'boolean')
				? { workspaceId: value.workspaceId, deletedId: value.deletedId, ...(value.force !== undefined ? { force: value.force } : {}) } : undefined;
		}
		case 'purgeProjectData': {
			return hasOnlyKeys(value, ['workspaceId', 'force']) && isOpaqueId(value.workspaceId) && (value.force === undefined || typeof value.force === 'boolean')
				? { workspaceId: value.workspaceId, ...(value.force !== undefined ? { force: value.force } : {}) } : undefined;
		}
		case 'renameArchitecture': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'name']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) || !isPathComponent(value.name)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId, name: value.name };
		}
		case 'createArchitecture': {
			if (!hasOnlyKeys(value, ['workspaceId', 'name', 'files', 'adoptRootFiles']) || !isOpaqueId(value.workspaceId) || !isPathComponent(value.name)) {
				return undefined;
			}
			const adopt = value.adoptRootFiles;
			if (adopt !== undefined && (!Array.isArray(adopt) || adopt.length === 0 || adopt.length > maxStarterFiles ||
				!adopt.every(name => isPathComponent(name) && /\.tf(\.json)?$/i.test(name)))) {
				return undefined;
			}
			const adoptRootFiles = adopt === undefined ? {} : { adoptRootFiles: [...adopt as string[]] };
			if (value.files === undefined) {
				return { workspaceId: value.workspaceId, name: value.name, ...adoptRootFiles };
			}
			if (!Array.isArray(value.files) || value.files.length > maxStarterFiles) {
				return undefined;
			}
			const files: { fileName: string; contents: string }[] = [];
			for (const file of value.files) {
				if (
					!isRecord(file) || !hasOnlyKeys(file, ['fileName', 'contents']) ||
					!isPathComponent(file.fileName) || !/(\.tf(\.json)?$|^terraform\.tfvars$)/i.test(file.fileName) ||
					typeof file.contents !== 'string' || Buffer.byteLength(file.contents, 'utf8') > maxStarterBytes
				) {
					return undefined;
				}
				files.push({ fileName: file.fileName, contents: file.contents });
			}
			return { workspaceId: value.workspaceId, name: value.name, files, ...adoptRootFiles };
		}
		case 'inspectCatalogueSchemaFile':
		case 'listCatalogueSnapshots': {
			return Object.keys(value).length === 0 ? {} : undefined;
		}
		case 'importCatalogueSnapshot': {
			if (
				!hasOnlyKeys(value, ['previewId', 'address', 'version', 'engineName', 'engineVersion']) ||
				typeof value.previewId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(value.previewId) ||
				typeof value.address !== 'string' ||
				!isSnapshotSegment(value.version) ||
				(value.engineName !== 'terraform' && value.engineName !== 'openTofu') ||
				!isSnapshotSegment(value.engineVersion)
			) {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			return {
				previewId: value.previewId,
				address: value.address,
				version: value.version,
				engineName: value.engineName,
				engineVersion: value.engineVersion
			};
		}
		case 'listCatalogueTypes': {
			if (!hasOnlyKeys(value, ['key'])) {
				return undefined;
			}
			const key = validateSnapshotKey(value.key);
			return key ? { key } : undefined;
		}
		case 'getResourceFormSchema': {
			if (!hasOnlyKeys(value, ['key', 'kind', 'typeName']) || !isSchemaKind(value.kind) || !isTypeName(value.typeName)) {
				return undefined;
			}
			const key = validateSnapshotKey(value.key);
			return key ? { key, kind: value.kind, typeName: value.typeName } : undefined;
		}
		case 'getCatalogueCoverage': {
			if (!hasOnlyKeys(value, ['key', 'kind', 'typeName']) || (value.kind === undefined) !== (value.typeName === undefined)) {
				return undefined;
			}
			const key = validateSnapshotKey(value.key);
			if (!key) {
				return undefined;
			}
			if (value.kind === undefined) {
				return { key };
			}
			return isSchemaKind(value.kind) && isTypeName(value.typeName) ? { key, kind: value.kind, typeName: value.typeName } : undefined;
		}
		case 'renderResourceDraft': {
			if (!hasOnlyKeys(value, ['key', 'draft']) || !isRecord(value.draft)) {
				return undefined;
			}
			const key = validateSnapshotKey(value.key);
			const draft = value.draft;
			if (!key || !hasOnlyKeys(draft, ['kind', 'typeName', 'label', 'body']) || !isSchemaKind(draft.kind) || !isTypeName(draft.typeName) || typeof draft.label !== 'string' || draft.label.length > 256 || /[\u0000-\u001f\u007f]/.test(draft.label)) {
				return undefined;
			}
			const body = draft.body === undefined ? { attributes: {}, blocks: [] } : validateDraftBody(draft.body, 0);
			if (!body) {
				return undefined;
			}
			return { key, draft: { kind: draft.kind, typeName: draft.typeName, label: draft.label, body } };
		}
		case 'startValidationRun': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision })
			};
		}
		case 'pollValidationRun': {
			if (!hasOnlyKeys(value, ['workspaceId', 'runId', 'cursor', 'maxEvents', 'includeSnapshot']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.runId)) {
				return undefined;
			}
			if (value.cursor !== undefined && (typeof value.cursor !== 'number' || !Number.isSafeInteger(value.cursor) || value.cursor < 0)) {
				return undefined;
			}
			if (value.maxEvents !== undefined && (typeof value.maxEvents !== 'number' || !Number.isSafeInteger(value.maxEvents) || value.maxEvents < 1 || value.maxEvents > maxPollEvents)) {
				return undefined;
			}
			if (value.includeSnapshot !== undefined && typeof value.includeSnapshot !== 'boolean') {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				runId: value.runId,
				...(value.cursor === undefined ? {} : { cursor: value.cursor }),
				...(value.maxEvents === undefined ? {} : { maxEvents: value.maxEvents }),
				...(value.includeSnapshot === undefined ? {} : { includeSnapshot: value.includeSnapshot })
			};
		}
		case 'cancelValidationRun': {
			if (!hasOnlyKeys(value, ['workspaceId', 'runId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.runId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, runId: value.runId };
		}
		case 'previewDraftSave': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'fileName', 'contents']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!isPathComponent(value.fileName) || value.fileName.startsWith('.') || !value.fileName.toLowerCase().endsWith('.tf') || value.fileName.length <= 3 ||
				typeof value.contents !== 'string' || Buffer.byteLength(value.contents, 'utf8') > maxDraftBytes
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				fileName: value.fileName,
				contents: value.contents
			};
		}
		case 'applyDraftSave': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'fileName', 'contents', 'previewToken']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!isPathComponent(value.fileName) || value.fileName.startsWith('.') || !value.fileName.toLowerCase().endsWith('.tf') || value.fileName.length <= 3 ||
				typeof value.contents !== 'string' || Buffer.byteLength(value.contents, 'utf8') > maxDraftBytes ||
				!isOpaqueId(value.previewToken)
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				fileName: value.fileName,
				contents: value.contents,
				previewToken: value.previewToken
			};
		}
		case 'previewFocusedSave': {
			const removeAddresses = value.removeAddresses;
			const renames = value.renames;
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'fileName', 'contents', 'removeAddresses', 'renames', 'baseContents']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!isPathComponent(value.fileName) || value.fileName.startsWith('.') || !value.fileName.toLowerCase().endsWith('.tf') || value.fileName.length <= 3 ||
				typeof value.contents !== 'string' || Buffer.byteLength(value.contents, 'utf8') > maxDraftBytes ||
				(removeAddresses !== undefined && (!Array.isArray(removeAddresses) || removeAddresses.length > 256 ||
					!removeAddresses.every(address => typeof address === 'string' && address.length > 0 && address.length <= 512))) ||
				(renames !== undefined && (!Array.isArray(renames) || renames.length > 256 ||
					!renames.every(rename => isRecord(rename) && hasOnlyKeys(rename, ['from', 'to']) &&
						typeof rename.from === 'string' && rename.from.length > 0 && rename.from.length <= 512 &&
						typeof rename.to === 'string' && rename.to.length > 0 && rename.to.length <= 512))) ||
				(value.baseContents !== undefined && (typeof value.baseContents !== 'string' || Buffer.byteLength(value.baseContents, 'utf8') > maxDraftBytes))
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				fileName: value.fileName,
				contents: value.contents,
				...(removeAddresses === undefined ? {} : { removeAddresses: [...removeAddresses as string[]] }),
				...(renames === undefined ? {} : { renames: (renames as { from: string; to: string }[]).map(({ from, to }) => ({ from, to })) }),
				...(typeof value.baseContents === 'string' ? { baseContents: value.baseContents } : {})
			};
		}
		case 'applyFocusedSave': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'fileName', 'previewToken']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!isPathComponent(value.fileName) || value.fileName.startsWith('.') || !value.fileName.toLowerCase().endsWith('.tf') || value.fileName.length <= 3 ||
				!isOpaqueId(value.previewToken)
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				fileName: value.fileName,
				previewToken: value.previewToken
			};
		}
		case 'previewFocusedSaveBatch': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'files']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!Array.isArray(value.files) || value.files.length === 0 || value.files.length > 16
			) {
				return undefined;
			}
			const files: Record<string, unknown>[] = [];
			const names = new Set<string>();
			let total = 0;
			for (const file of value.files) {
				if (!isRecord(file) || Object.hasOwn(file, 'workspaceId') || Object.hasOwn(file, 'architectureId') || Object.hasOwn(file, 'expectedSourceRevision')) {
					return undefined;
				}
				// Only the batch takes `additionsOnly`, so it is checked here and put back afterwards.
				const { additionsOnly, ...focused } = file;
				if (additionsOnly !== undefined && typeof additionsOnly !== 'boolean') {
					return undefined;
				}
				const checked = validateCloudForgeServiceParams('previewFocusedSave', {
					...focused,
					workspaceId: value.workspaceId,
					architectureId: value.architectureId,
					expectedSourceRevision: value.expectedSourceRevision
				});
				if (!checked || names.has(String(checked.fileName).toLowerCase())) {
					return undefined;
				}
				names.add(String(checked.fileName).toLowerCase());
				total += Buffer.byteLength(String(checked.contents), 'utf8') + (typeof checked.baseContents === 'string' ? Buffer.byteLength(checked.baseContents, 'utf8') : 0);
				delete checked.workspaceId;
				delete checked.architectureId;
				delete checked.expectedSourceRevision;
				files.push(additionsOnly === undefined ? checked : { ...checked, additionsOnly });
			}
			if (total > maxBatchBytes) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				files
			};
		}
		case 'previewBlockMoves': {
			// Organise files: move resource/data/module blocks to other .tf files of the architecture.
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'moves']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!Array.isArray(value.moves) || value.moves.length === 0 || value.moves.length > 256
			) {
				return undefined;
			}
			const moves: { address: string; toFile: string }[] = [];
			for (const move of value.moves) {
				if (
					!isRecord(move) || !hasOnlyKeys(move, ['address', 'toFile']) ||
					typeof move.address !== 'string' || !/^(?:data\.|module\.)?[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)?$/.test(move.address) || move.address.length > 512 ||
					!isPathComponent(move.toFile) || move.toFile.startsWith('.') || !move.toFile.toLowerCase().endsWith('.tf') || move.toFile.length <= 3
				) {
					return undefined;
				}
				moves.push({ address: move.address, toFile: move.toFile });
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				moves
			};
		}
		case 'applyFocusedSaveBatch': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'previewToken']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				!isOpaqueId(value.previewToken)
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				previewToken: value.previewToken
			};
		}
		case 'summarizeState':
		case 'checkCredentialSafety':
			return validateCloudForgeServiceParams('readResourceValues', value);
		case 'listCloudConnections':
			return hasOnlyKeys(value, ['workspaceId']) && isOpaqueId(value.workspaceId) ? { workspaceId: value.workspaceId } : undefined;
		case 'listCloudIdentities':
			return hasOnlyKeys(value, ['workspaceId', 'provider']) && isOpaqueId(value.workspaceId)
				&& typeof value.provider === 'string' && ['azuread', 'applications', 'azure', 'aws', 'google'].includes(value.provider)
				? { workspaceId: value.workspaceId, provider: value.provider } : undefined;
		case 'checkCloudSignIn':
		case 'listCloudAccounts':
		case 'listLiveCloudRegions':
			// Read-only: the service resolves the linked identity. No caller-supplied command or endpoint.
			if (!hasOnlyKeys(value, method === 'checkCloudSignIn' ? ['workspaceId', 'provider', 'alias'] : ['workspaceId', 'provider']) || !isOpaqueId(value.workspaceId) || !cloudProviders.has(value.provider as string)) {
				return undefined;
			}
			if (value.alias !== undefined && !isProviderAlias(value.alias)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, provider: value.provider, ...(value.alias !== undefined ? { alias: value.alias } : {}) };
		case 'listAzureVmSizes':
		case 'listAzureAksVersions':
		case 'listAzureDiskSkus':
		case 'listAzureVmImages':
		case 'listAzurePostgresSkus':
		case 'listAzureStorageSkus':
		case 'listAzureComputeQuotas': {
			if (!hasOnlyKeys(value, ['workspaceId', 'location', 'subscriptionId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			const location = typeof value.location === 'string' ? value.location.trim().toLowerCase() : '';
			if (!/^[a-z0-9]{2,40}$/.test(location)) {
				return undefined;
			}
			let subscriptionId: string | undefined;
			if (value.subscriptionId !== undefined) {
				if (typeof value.subscriptionId !== 'string' || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value.subscriptionId.trim())) {
					return undefined;
				}
				subscriptionId = value.subscriptionId.trim().toLowerCase();
			}
			return { workspaceId: value.workspaceId, location, ...(subscriptionId ? { subscriptionId } : {}) };
		}
		case 'listAwsInstanceTypes':
		case 'listAwsEksVersions':
		case 'listAwsAvailabilityZones':
		case 'listAwsComputeQuotas':
		case 'listAwsVpcs':
		case 'listAwsSecrets': {
			if (!hasOnlyKeys(value, ['workspaceId', 'region', 'profile']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			const region = typeof value.region === 'string' ? value.region.trim().toLowerCase() : '';
			if (region.length < 4 || region.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(region) || !region.includes('-') || region.includes('--')) {
				return undefined;
			}
			let profile: string | undefined;
			if (value.profile !== undefined) {
				if (typeof value.profile !== 'string') {
					return undefined;
				}
				const trimmed = value.profile.trim();
				if (trimmed.length < 1 || trimmed.length > 64 || trimmed.startsWith('-') || !/^[A-Za-z0-9_.-]+$/.test(trimmed)) {
					return undefined;
				}
				profile = trimmed;
			}
			return { workspaceId: value.workspaceId, region, ...(profile ? { profile } : {}) };
		}
		case 'listAwsRdsOfferings': {
			if (!hasOnlyKeys(value, ['workspaceId', 'region', 'engine', 'profile']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			const region = typeof value.region === 'string' ? value.region.trim().toLowerCase() : '';
			if (region.length < 4 || region.length > 32 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(region) || !region.includes('-') || region.includes('--')) {
				return undefined;
			}
			const engine = typeof value.engine === 'string' ? value.engine.trim().toLowerCase() : '';
			const allowedEngines = ['postgres', 'mysql', 'mariadb', 'aurora-postgresql', 'aurora-mysql', 'sqlserver-ee', 'sqlserver-se', 'sqlserver-ex', 'sqlserver-web', 'oracle-ee'];
			if (!allowedEngines.includes(engine)) {
				return undefined;
			}
			let profile: string | undefined;
			if (value.profile !== undefined) {
				if (typeof value.profile !== 'string') {
					return undefined;
				}
				const trimmed = value.profile.trim();
				if (trimmed.length < 1 || trimmed.length > 64 || trimmed.startsWith('-') || !/^[A-Za-z0-9_.-]+$/.test(trimmed)) {
					return undefined;
				}
				profile = trimmed;
			}
			return { workspaceId: value.workspaceId, region, engine, ...(profile ? { profile } : {}) };
		}
		case 'listGcpMachineTypes':
		case 'listGcpGkeVersions':
		case 'listGcpSqlTiers':
		case 'listGcpZones':
		case 'listGcpComputeQuotas': {
			if (!hasOnlyKeys(value, ['workspaceId', 'location', 'projectId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			const location = typeof value.location === 'string' ? value.location.trim().toLowerCase() : '';
			if (location.length < 4 || location.length > 40 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(location) || !location.includes('-') || location.includes('--')) {
				return undefined;
			}
			let projectId: string | undefined;
			if (value.projectId !== undefined) {
				if (typeof value.projectId !== 'string') {
					return undefined;
				}
				const trimmed = value.projectId.trim().toLowerCase();
				if (trimmed.length < 6 || trimmed.length > 30 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(trimmed) || trimmed.includes('--')) {
					return undefined;
				}
				projectId = trimmed;
			}
			return { workspaceId: value.workspaceId, location, ...(projectId ? { projectId } : {}) };
		}
		case 'prepareCloudTerminal': {
			if (!hasOnlyKeys(value, ['workspaceId', 'provider', 'intent']) || !isOpaqueId(value.workspaceId) || !cloudProviders.has(value.provider as string)) {
				return undefined;
			}
			if (value.intent !== undefined && value.intent !== 'shell' && value.intent !== 'signIn') {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				provider: value.provider,
				...(value.intent !== undefined ? { intent: value.intent } : {}),
			};
		}
		case 'listAzureExistingResources': {
			if (typeof value.resourceType !== 'string' || !/^Microsoft\.[A-Za-z]{1,48}\/[A-Za-z]{1,48}$/.test(value.resourceType)) {
				return undefined;
			}
			const { resourceType, ...scope } = value;
			const rest = validateCloudForgeServiceParams('listAzureResourceGroups', scope);
			return rest && { ...rest, resourceType };
		}
		case 'checkCloudLimits': {
			if (!hasOnlyKeys(value, ['workspaceId', 'provider', 'needs']) || !isOpaqueId(value.workspaceId)
				|| typeof value.provider !== 'string' || !cloudProviders.has(value.provider)
				|| !Array.isArray(value.needs) || !value.needs.length || value.needs.length > 100) {
				return undefined;
			}
			const needs: { region: string; size: string; count: number; spot: boolean }[] = [];
			for (const need of value.needs) {
				if (!isRecord(need) || !hasOnlyKeys(need, ['region', 'size', 'count', 'spot'])
					|| typeof need.region !== 'string' || !/^[A-Za-z0-9-]{0,64}$/.test(need.region)
					|| typeof need.size !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(need.size)
					|| typeof need.count !== 'number' || !Number.isSafeInteger(need.count) || need.count < 1 || need.count > 10_000
					|| typeof need.spot !== 'boolean') {
					return undefined;
				}
				needs.push({ region: need.region, size: need.size, count: need.count, spot: need.spot });
			}
			return { workspaceId: value.workspaceId, provider: value.provider, needs };
		}
		case 'listCloudResources':
		case 'generateCloudImport': {
			const generate = method === 'generateCloudImport';
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'provider', 'region', ...(generate ? ['expectedSourceRevision', 'engine', 'items'] : [])])
				|| !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)
				|| typeof value.provider !== 'string' || !cloudProviders.has(value.provider)
				|| (value.region !== undefined && (value.provider !== 'aws' || typeof value.region !== 'string' || !/^[a-z0-9-]{1,32}$/.test(value.region)))) {
				return undefined;
			}
			const scope = { workspaceId: value.workspaceId, architectureId: value.architectureId, provider: value.provider, ...(value.region !== undefined ? { region: value.region } : {}) };
			if (!generate) {
				return scope;
			}
			const { expectedSourceRevision, engine, items } = value;
			if (typeof expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(expectedSourceRevision)
				|| (engine !== undefined && engine !== 'openTofu' && engine !== 'terraform')
				|| !Array.isArray(items) || !items.length || items.length > 500) {
				return undefined;
			}
			const checked: { type: string; id: string; name: string }[] = [];
			for (const item of items) {
				if (!isRecord(item) || !hasOnlyKeys(item, ['type', 'id', 'name'])
					|| typeof item.type !== 'string' || !/^(?:azurerm|aws|google)_[a-z0-9_]{1,96}$/.test(item.type)
					// The ID goes into Terraform between quotes.
					|| typeof item.id !== 'string' || !item.id || item.id.length > 1024 || /[\u0000-\u001f\u007f"\\$%`<>]/.test(item.id)
					|| typeof item.name !== 'string' || item.name.length > 256) {
					return undefined;
				}
				checked.push({ type: item.type, id: item.id, name: item.name });
			}
			return { ...scope, expectedSourceRevision, ...(engine !== undefined ? { engine } : {}), items: checked };
		}
		case 'listAzureResourceGroups':
		case 'listAzureKeyVaults': {
			if (!hasOnlyKeys(value, ['workspaceId', 'subscriptionId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			let subscriptionId: string | undefined;
			if (value.subscriptionId !== undefined) {
				if (typeof value.subscriptionId !== 'string' || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value.subscriptionId.trim())) {
					return undefined;
				}
				subscriptionId = value.subscriptionId.trim().toLowerCase();
			}
			return { workspaceId: value.workspaceId, ...(subscriptionId ? { subscriptionId } : {}) };
		}
		case 'listAzureKeyVaultSecrets': {
			if (!hasOnlyKeys(value, ['workspaceId', 'vaultName', 'subscriptionId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			if (typeof value.vaultName !== 'string') {
				return undefined;
			}
			const vaultName = value.vaultName.trim();
			if (vaultName.length < 3 || vaultName.length > 24 || !/^[A-Za-z][A-Za-z0-9-]*[A-Za-z0-9]$/.test(vaultName) || vaultName.includes('--')) {
				return undefined;
			}
			let subscriptionId: string | undefined;
			if (value.subscriptionId !== undefined) {
				if (typeof value.subscriptionId !== 'string' || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value.subscriptionId.trim())) {
					return undefined;
				}
				subscriptionId = value.subscriptionId.trim().toLowerCase();
			}
			return { workspaceId: value.workspaceId, vaultName, ...(subscriptionId ? { subscriptionId } : {}) };
		}
		case 'listGcpNetworks':
		case 'listGcpSecrets': {
			if (!hasOnlyKeys(value, ['workspaceId', 'projectId']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			let projectId: string | undefined;
			if (value.projectId !== undefined) {
				if (typeof value.projectId !== 'string') { return undefined; }
				const trimmed = value.projectId.trim().toLowerCase();
				if (trimmed.length < 6 || trimmed.length > 30 || !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(trimmed) || trimmed.includes('--')) {
					return undefined;
				}
				projectId = trimmed;
			}
			return { workspaceId: value.workspaceId, ...(projectId ? { projectId } : {}) };
		}
		case 'listProjectSecrets': {
			return hasOnlyKeys(value, ['workspaceId']) && isOpaqueId(value.workspaceId)
				? { workspaceId: value.workspaceId }
				: undefined;
		}
		case 'saveProjectSecret': {
			// Secret value is passed through once to Rust DPAPI storage and never logged.
			if (!hasOnlyKeys(value, ['workspaceId', 'varName', 'label', 'secretType', 'value']) || !isOpaqueId(value.workspaceId)) {
				return undefined;
			}
			if (!isProjectSecretName(value.varName) || !isProjectSecretLabel(value.label)) {
				return undefined;
			}
			if (value.secretType !== 'password' && value.secretType !== 'apiKey' && value.secretType !== 'token' && value.secretType !== 'privateKey' && value.secretType !== 'connectionString' && value.secretType !== 'generic') {
				return undefined;
			}
			if (typeof value.value !== 'string' || value.value.length < 1 || value.value.length > 16384 || Buffer.byteLength(value.value, 'utf8') > 16384) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				varName: value.varName,
				label: value.label,
				secretType: value.secretType,
				value: value.value,
			};
		}
		case 'deleteProjectSecret':
		case 'copyProjectSecret': {
			return hasOnlyKeys(value, ['workspaceId', 'secretId']) && isOpaqueId(value.workspaceId) && isOpaqueId(value.secretId)
				? { workspaceId: value.workspaceId, secretId: value.secretId }
				: undefined;
		}
		case 'generateProjectSecret': {
			// The service makes the password and keeps it. No value passes through here in either direction.
			if (!hasOnlyKeys(value, ['workspaceId', 'varName', 'label', 'length']) || !isOpaqueId(value.workspaceId) || !isProjectSecretName(value.varName) || !isProjectSecretLabel(value.label) || !isPasswordLength(value.length)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, varName: value.varName, label: value.label, length: value.length };
		}
		case 'createSshKey': {
			return hasOnlyKeys(value, ['workspaceId', 'name', 'algorithm']) && isOpaqueId(value.workspaceId) && isProjectSecretName(value.name) && (value.algorithm === 'ed25519' || value.algorithm === 'rsa4096')
				? { workspaceId: value.workspaceId, name: value.name, algorithm: value.algorithm }
				: undefined;
		}
		case 'saveSshKeyFile': {
			// The passphrase is passed through once to encrypt the file and never logged.
			if (!hasOnlyKeys(value, ['workspaceId', 'secretId', 'passphrase']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.secretId)) {
				return undefined;
			}
			if (value.passphrase !== undefined && (typeof value.passphrase !== 'string' || value.passphrase.length < 1 || value.passphrase.length > 1024)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, secretId: value.secretId, ...(value.passphrase === undefined ? {} : { passphrase: value.passphrase }) };
		}
		case 'setCloudConnection':
		case 'storeCloudKey':
		case 'removeCloudConnection': {
			const field = method === 'setCloudConnection' ? 'binding' : method === 'storeCloudKey' ? 'key' : undefined;
			// A provider alias (azurerm.west) links its own account; it never takes a stored key.
			const keys = ['workspaceId', 'provider', ...(field ? [field] : ['keyOnly']), ...(method === 'storeCloudKey' ? [] : ['alias'])];
			if (!hasOnlyKeys(value, keys) || !isOpaqueId(value.workspaceId) || !cloudProviders.has(value.provider as string)) {
				return undefined;
			}
			if (value.alias !== undefined && !isProviderAlias(value.alias)) {
				return undefined;
			}
			const alias = value.alias !== undefined ? { alias: value.alias } : {};
			if (field) {
				// Shape only: the service checks every field. A key is passed through once and never logged.
				const body = value[field];
				const maxLen = method === 'storeCloudKey' ? 16 * 1024 : 512;
				if (!isRecord(body) || Object.keys(body).length > 8 || !Object.values(body).every(item => item === null || (typeof item === 'string' && item.length <= maxLen))) {
					return undefined;
				}
				return { workspaceId: value.workspaceId, provider: value.provider, ...alias, [field]: { ...body } };
			}
			if (value.keyOnly !== undefined && typeof value.keyOnly !== 'boolean') {
				return undefined;
			}
			return { workspaceId: value.workspaceId, provider: value.provider, ...alias, ...(value.keyOnly === true ? { keyOnly: true } : {}) };
		}
		case 'studioInput': {
			const { workspaceId, architectureId, expectedSourceRevision, action, name, file, revision } = value;
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'action', 'name', 'file', 'revision', 'value']) ||
				!isOpaqueId(workspaceId) || !isOpaqueId(architectureId) || typeof expectedSourceRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSourceRevision) ||
				typeof name !== 'string' || !/^[A-Za-z_][\w-]{0,127}$/.test(name)) { return undefined; }
			const base = { workspaceId, architectureId, expectedSourceRevision, action, name };
			// Secrets, the review and the state belong to the environment this file names. Without it the service would use the default one.
			const environment = file === undefined ? base : isVarFileName(file) ? { ...base, file } : undefined;
			if (action === 'inventory' || action === 'forget' || action === 'copy') { return environment; }
			if (action === 'store') { return environment && typeof value.value === 'string' && value.value.length <= 1800 ? { ...environment, value: value.value } : undefined; }
			if (action === 'generate') { return environment && isPasswordLength(value.value) ? { ...environment, value: value.value } : undefined; }
			if (action === 'claimState') { return file !== undefined && environment && typeof value.value === 'boolean' ? { ...environment, value: value.value } : undefined; }
			if (typeof file !== 'string' || !/^[\w-][\w.-]{0,230}\.tfvars$/.test(file)) { return undefined; }
			if (action === 'read') { return { ...base, file }; }
			if (typeof revision !== 'string' || !/^(missing|[a-f0-9]{64})$/.test(revision)) { return undefined; }
			if (action === 'clear') { return { ...base, file, revision }; }
			return action === 'set' && value.value != null && JSON.stringify(value.value).length <= 65536 ? { ...base, file, revision, value: value.value } : undefined;
		}
		case 'readResourceValues': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision })
			};
		}
		case 'projectEphemeralSnapshot': {
			const keys = ['workspaceId', 'architectureId', 'expectedDiskSourceRevision', 'generation', 'clientSnapshotKey', 'incomplete', 'omittedFiles', 'buffers'];
			if (!hasOnlyKeys(value, keys) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (typeof value.expectedDiskSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedDiskSourceRevision)) {
				return undefined;
			}
			if (typeof value.generation !== 'number' || !Number.isSafeInteger(value.generation) || value.generation < 1) {
				return undefined;
			}
			if (value.clientSnapshotKey !== undefined && (typeof value.clientSnapshotKey !== 'string' || !/^[0-9a-f]{64}$/.test(value.clientSnapshotKey))) {
				return undefined;
			}
			if (value.incomplete !== undefined && typeof value.incomplete !== 'boolean') {
				return undefined;
			}
			let validatedOmitted: { readonly relativePath: string; readonly reason: string }[] | undefined;
			if (value.omittedFiles !== undefined) {
				if (!Array.isArray(value.omittedFiles) || value.omittedFiles.length > 256) {
					return undefined;
				}
				validatedOmitted = [];
				for (const entry of value.omittedFiles) {
					if (!isRecord(entry) || !hasOnlyKeys(entry, ['relativePath', 'reason']) || !isEphemeralRelativePath(entry.relativePath)) {
						return undefined;
					}
					if (entry.reason !== 'oversized' && entry.reason !== 'fileLimit' && entry.reason !== 'totalByteLimit') {
						return undefined;
					}
					validatedOmitted.push({ relativePath: entry.relativePath, reason: entry.reason });
				}
			}
			if (!Array.isArray(value.buffers) || value.buffers.length > 256) {
				return undefined;
			}
			const seenPaths = new Set<string>();
			let totalBytes = 0;
			const validatedBuffers: Record<string, unknown>[] = [];
			for (const entry of value.buffers) {
				if (!isRecord(entry) || !hasOnlyKeys(entry, ['relativePath', 'kind', 'documentVersion', 'dirty', 'redacted', 'text']) || !isEphemeralRelativePath(entry.relativePath)) {
					return undefined;
				}
				const lowerPath = entry.relativePath.toLowerCase();
				if (seenPaths.has(lowerPath)) {
					return undefined;
				}
				seenPaths.add(lowerPath);
				if (entry.kind !== 'hcl' && entry.kind !== 'tfvars' && entry.kind !== 'lockfile') {
					return undefined;
				}
				if (typeof entry.documentVersion !== 'number' || !Number.isSafeInteger(entry.documentVersion) || entry.documentVersion < 1) {
					return undefined;
				}
				if (typeof entry.dirty !== 'boolean' || typeof entry.redacted !== 'boolean') {
					return undefined;
				}
				if (entry.kind === 'tfvars') {
					if (!entry.redacted || entry.text !== undefined) {
						return undefined;
					}
				} else if (entry.redacted) {
					if (entry.text !== undefined) {
						return undefined;
					}
				} else if (entry.kind === 'hcl') {
					if (typeof entry.text !== 'string') {
						return undefined;
					}
					totalBytes += Buffer.byteLength(entry.text, 'utf8');
				} else if (entry.text !== undefined) {
					if (typeof entry.text !== 'string') {
						return undefined;
					}
					totalBytes += Buffer.byteLength(entry.text, 'utf8');
				}
				if (totalBytes > maxBatchBytes) {
					return undefined;
				}
				validatedBuffers.push({
					relativePath: entry.relativePath,
					kind: entry.kind,
					documentVersion: entry.documentVersion,
					dirty: entry.dirty,
					redacted: entry.redacted,
					...(entry.text === undefined ? {} : { text: entry.text }),
				});
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedDiskSourceRevision: value.expectedDiskSourceRevision,
				generation: value.generation,
				...(value.clientSnapshotKey === undefined ? {} : { clientSnapshotKey: value.clientSnapshotKey }),
				...(value.incomplete === undefined ? {} : { incomplete: value.incomplete }),
				...(validatedOmitted === undefined ? {} : { omittedFiles: validatedOmitted }),
				buffers: validatedBuffers,
			};
		}
		case 'inspectDependencies': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			// The service's engine names are camelCase (`openTofu`), like every other engine-aware method.
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'readModule': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'modulePath']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (!Array.isArray(value.modulePath) || value.modulePath.length === 0 || value.modulePath.length > 8) {
				return undefined;
			}
			const modulePath: string[] = [];
			for (const seg of value.modulePath) {
				if (typeof seg !== 'string' || seg.length === 0 || seg.length > 128 || !/^[A-Za-z0-9_-]+$/.test(seg)) {
					return undefined;
				}
				modulePath.push(seg);
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				modulePath
			};
		}
		case 'diffCatalogueSnapshots': {
			if (!hasOnlyKeys(value, ['fromKey', 'toKey', 'workspaceId', 'architectureId', 'expectedSourceRevision'])) {
				return undefined;
			}
			const fromKey = validateSnapshotKey(value.fromKey);
			const toKey = validateSnapshotKey(value.toKey);
			if (!fromKey || !toKey) {
				return undefined;
			}
			const hasWs = value.workspaceId !== undefined;
			const hasArch = value.architectureId !== undefined;
			if (hasWs !== hasArch) {
				return undefined;
			}
			if (hasWs && (!isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId))) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined) {
				if (!hasWs || typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision)) {
					return undefined;
				}
			}
			return {
				fromKey,
				toKey,
				...(hasWs ? { workspaceId: value.workspaceId, architectureId: value.architectureId } : {}),
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision })
			};
		}
		case 'auditExportReadiness':
		case 'runEngineValidate':
		case 'runEnginePlan': {
			// Only a plan may name linked cloud connections; Rust checks each one's sign-in first.
			const allowed = method === 'runEnginePlan'
				? ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'cloudProviders', 'varFile']
				: ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine'];
			if (!hasOnlyKeys(value, allowed) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			const providers = value.cloudProviders;
			if (providers !== undefined && (!Array.isArray(providers) || providers.length > 3 || new Set(providers).size !== providers.length || !providers.every(provider => typeof provider === 'string' && cloudProviders.has(provider)))) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			if (method === 'runEnginePlan' && value.varFile !== undefined && !isVarFileName(value.varFile)) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(Array.isArray(providers) && providers.length > 0 ? { cloudProviders: [...providers] } : {}),
				...(method === 'runEnginePlan' && value.varFile !== undefined ? { varFile: value.varFile } : {})
			};
		}
		case 'prepareDeployment':
		case 'checkCloudDrift':
		case 'startDeployment': {
			const allowed = method !== 'startDeployment'
				? ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'cloudProviders', ...(method === 'prepareDeployment' ? ['destroy'] : []), 'varFile', 'inputRevision']
				: ['workspaceId', 'architectureId', 'expectedSourceRevision', 'deploymentId', 'cloudProviders'];
			// `confirmationToken` is never accepted from a renderer: the broker adds it after the native confirmation.
			if (!hasOnlyKeys(value, allowed) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision)) {
				return undefined;
			}
			const providers = value.cloudProviders;
			if (providers !== undefined && (!Array.isArray(providers) || providers.length > 3 || new Set(providers).size !== providers.length || !providers.every(provider => typeof provider === 'string' && cloudProviders.has(provider)))) {
				return undefined;
			}
			if (method !== 'startDeployment') {
				if (value.inputRevision !== undefined && (typeof value.inputRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.inputRevision))) { return undefined; }
				if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
					return undefined;
				}
				if (value.destroy !== undefined && typeof value.destroy !== 'boolean') {
					return undefined;
				}
				if (value.varFile !== undefined && !isVarFileName(value.varFile)) {
					return undefined;
				}
			} else if (typeof value.deploymentId !== 'string' || !/^[0-9a-f]{32}$/.test(value.deploymentId)) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				...(value.inputRevision === undefined ? {} : { inputRevision: value.inputRevision }),
				...(method === 'startDeployment' ? { deploymentId: value.deploymentId } : {}),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(value.destroy === true ? { destroy: true } : {}),
				...(Array.isArray(providers) && providers.length > 0 ? { cloudProviders: [...providers] } : {}),
				...(method !== 'startDeployment' && value.varFile !== undefined ? { varFile: value.varFile } : {})
			};
		}
		case 'pollDeployment': {
			if (!hasOnlyKeys(value, ['workspaceId', 'deploymentId', 'afterSeq', 'maxEvents']) || !isOpaqueId(value.workspaceId) || typeof value.deploymentId !== 'string' || !/^[0-9a-f]{32}$/.test(value.deploymentId)) {
				return undefined;
			}
			// Live event cursor (service `pollDeployment` events): whole numbers only.
			const cursor = (item: unknown, max: number) => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0 && item <= max;
			if ((value.afterSeq !== undefined && !cursor(value.afterSeq, Number.MAX_SAFE_INTEGER)) || (value.maxEvents !== undefined && !cursor(value.maxEvents, 512))) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				deploymentId: value.deploymentId,
				...(value.afterSeq === undefined ? {} : { afterSeq: value.afterSeq }),
				...(value.maxEvents === undefined ? {} : { maxEvents: value.maxEvents }),
			};
		}
		case 'runEngineInit': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'runEngineInitOffline': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'createLockFile']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			if (value.createLockFile !== undefined && typeof value.createLockFile !== 'boolean') {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(value.createLockFile === undefined ? {} : { createLockFile: value.createLockFile })
			};
		}
		case 'runEngineFmt': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'mode']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			if (value.mode !== undefined && value.mode !== 'check' && value.mode !== 'apply') {
				return undefined;
			}
			if (value.mode === 'apply' && value.expectedSourceRevision === undefined) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(value.mode === undefined ? {} : { mode: value.mode })
			};
		}
		case 'exportPortableBundle': {
			// `destinationPath` is strictly broker-owned (supplied via Electron-main native folder picker).
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'bundleName', 'engine', 'platforms', 'format', 'includeCloudForgeProject']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) || !isPathComponent(value.bundleName) || value.bundleName.startsWith('.')) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			if (value.format !== undefined && value.format !== 'directory' && value.format !== 'zip') {
				return undefined;
			}
			if (value.includeCloudForgeProject !== undefined && typeof value.includeCloudForgeProject !== 'boolean') {
				return undefined;
			}
			let platforms: string[] | undefined;
			if (value.platforms !== undefined) {
				if (!Array.isArray(value.platforms) || value.platforms.length === 0 || value.platforms.length > 8) {
					return undefined;
				}
				platforms = [];
				for (const item of value.platforms) {
					if (typeof item !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(item)) {
						return undefined;
					}
					platforms.push(item);
				}
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				bundleName: value.bundleName,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(platforms === undefined ? {} : { platforms }),
				...(value.format === undefined ? {} : { format: value.format }),
				...(value.includeCloudForgeProject === undefined ? {} : { includeCloudForgeProject: value.includeCloudForgeProject })
			};
		}
		case 'previewProviderUpgrade': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'providerAddress', 'targetVersion', 'targetConstraint', 'engine', 'platforms']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (typeof value.providerAddress !== 'string' || value.providerAddress.length === 0 || value.providerAddress.length > 256) {
				return undefined;
			}
			const addrSegments = value.providerAddress.split('/');
			if (addrSegments.length < 1 || addrSegments.length > 3 || !addrSegments.every(isSnapshotSegment)) {
				return undefined;
			}
			if (typeof value.targetVersion !== 'string' || value.targetVersion.length === 0 || value.targetVersion.length > 64 || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(value.targetVersion)) {
				return undefined;
			}
			if (value.targetConstraint !== undefined && (typeof value.targetConstraint !== 'string' || value.targetConstraint.trim().length === 0 || value.targetConstraint.length > 128 || /["\\\u0000-\u001f\u007f]/.test(value.targetConstraint))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			let platforms: string[] | undefined;
			if (value.platforms !== undefined) {
				if (!Array.isArray(value.platforms) || value.platforms.length === 0 || value.platforms.length > 8) {
					return undefined;
				}
				platforms = [];
				for (const item of value.platforms) {
					if (typeof item !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(item)) {
						return undefined;
					}
					platforms.push(item);
				}
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				providerAddress: value.providerAddress,
				targetVersion: value.targetVersion,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.targetConstraint === undefined ? {} : { targetConstraint: value.targetConstraint }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(platforms === undefined ? {} : { platforms })
			};
		}
		case 'applyProviderUpgrade': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'proposalId']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				typeof value.proposalId !== 'string' || !/^upgrade-[0-9a-f]{32}$/.test(value.proposalId)
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				proposalId: value.proposalId
			};
		}
		case 'previewRestoreSnapshot':
		case 'applyRestoreSnapshot': {
			// Stage 16: snapshot IDs are the service's 32-hex IDs; the restored text never crosses the wire.
			const keys = ['workspaceId', 'architectureId', 'expectedSourceRevision', 'snapshotId', ...(method === 'applyRestoreSnapshot' ? ['previewToken'] : [])];
			if (
				!hasOnlyKeys(value, keys) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision) ||
				typeof value.snapshotId !== 'string' || !/^[0-9a-f]{32}$/.test(value.snapshotId) ||
				(method === 'applyRestoreSnapshot' && !isOpaqueId(value.previewToken))
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				expectedSourceRevision: value.expectedSourceRevision,
				snapshotId: value.snapshotId,
				...(method === 'applyRestoreSnapshot' ? { previewToken: value.previewToken } : {})
			};
		}
		case 'getArchitectureHistory':
		case 'getHistoryRevision':
		case 'readHistoryFile':
		case 'readHistoryCanvas':
		case 'compareHistoryRevisions':
		case 'recordHistoryRevision':
		case 'nameHistoryRevision':
		case 'planHistoryRestore':
		case 'applyHistoryRestore':
		case 'recoverHistoryRestore':
		case 'verifyArchitectureHistory':
		case 'planHistoryCleanup':
		case 'applyHistoryCleanup':
			return validateHistoryParams(method, value);
		case 'listRecoverySnapshots':
		case 'recoverUpgradeJournal': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId
			};
		}
		case 'checkOfflineMirrorReadiness': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'platforms']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			let platforms: string[] | undefined;
			if (value.platforms !== undefined) {
				if (!Array.isArray(value.platforms) || value.platforms.length === 0 || value.platforms.length > 8) {
					return undefined;
				}
				platforms = [];
				for (const item of value.platforms) {
					if (typeof item !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(item)) {
						return undefined;
					}
					platforms.push(item);
				}
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine }),
				...(platforms === undefined ? {} : { platforms })
			};
		}
		case 'extractProviderSchemaFromMirror': {
			if (!hasOnlyKeys(value, ['address', 'version', 'engine']) || typeof value.address !== 'string' || !isSnapshotSegment(value.version)) {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			return {
				address: value.address,
				version: value.version,
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'listTemplates': {
			if (!hasOnlyKeys(value, ['query', 'sort', 'offset', 'limit', ...templateListFacets])) {
				return undefined;
			}
			if (value.query !== undefined && (typeof value.query !== 'string' || value.query.length > 200)) {
				return undefined;
			}
			if (value.sort !== undefined && (typeof value.sort !== 'string' || !templateListSorts.has(value.sort))) {
				return undefined;
			}
			if (value.offset !== undefined && (!Number.isInteger(value.offset) || (value.offset as number) < 0 || (value.offset as number) > 100_000)) {
				return undefined;
			}
			if (value.limit !== undefined && (!Number.isInteger(value.limit) || (value.limit as number) < 1 || (value.limit as number) > 200)) {
				return undefined;
			}
			const result: Record<string, unknown> = {};
			for (const key of ['query', 'sort', 'offset', 'limit'] as const) {
				if (value[key] !== undefined) {
					result[key] = value[key];
				}
			}
			for (const facet of templateListFacets) {
				if (value[facet] !== undefined) {
					if (!isFacetList(value[facet])) {
						return undefined;
					}
					result[facet] = [...value[facet] as string[]];
				}
			}
			return result;
		}
		case 'listOnlineTemplatePackages': {
			if (!hasOnlyKeys(value, ['offset', 'limit'])) {
				return undefined;
			}
			if (value.offset !== undefined && (!Number.isInteger(value.offset) || (value.offset as number) < 0 || (value.offset as number) > 100_000)) {
				return undefined;
			}
			if (value.limit !== undefined && (!Number.isInteger(value.limit) || (value.limit as number) < 1 || (value.limit as number) > 200)) {
				return undefined;
			}
			const onlinePage: Record<string, unknown> = {};
			if (value.offset !== undefined) {
				onlinePage.offset = value.offset;
			}
			if (value.limit !== undefined) {
				onlinePage.limit = value.limit;
			}
			return onlinePage;
		}
		case 'getTemplateDetails': {
			if (!hasOnlyKeys(value, ['templateId', 'version']) || !isTemplateId(value.templateId) || (value.version !== undefined && !isTemplateVersion(value.version))) {
				return undefined;
			}
			return { templateId: value.templateId, ...(value.version === undefined ? {} : { version: value.version }) };
		}
		case 'importTemplatePackageFile': {
			// `archivePath` is broker-owned: it comes from the Electron-main native picker only.
			if (!hasOnlyKeys(value, ['replace', 'acceptHighRisk'])) {
				return undefined;
			}
			if ((value.replace !== undefined && typeof value.replace !== 'boolean') || (value.acceptHighRisk !== undefined && typeof value.acceptHighRisk !== 'boolean')) {
				return undefined;
			}
			return {
				...(value.replace === undefined ? {} : { replace: value.replace }),
				...(value.acceptHighRisk === undefined ? {} : { acceptHighRisk: value.acceptHighRisk })
			};
		}
		case 'removeCachedTemplate':
		case 'exportTemplatePackage':
		case 'removeOnlineTemplatePackage':
		case 'downloadOnlineTemplatePackage': {
			if (!hasOnlyKeys(value, ['templateId', 'version']) || !isTemplateId(value.templateId) || !isTemplateVersion(value.version)) {
				return undefined;
			}
			return { templateId: value.templateId, version: value.version };
		}
		case 'saveLocalTemplate':
			return validateSaveLocalTemplate(value);
		case 'checkTemplateCompatibility': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'expectedSourceRevision', 'templateId', 'version']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) || !isTemplateId(value.templateId)) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined && (typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision))) {
				return undefined;
			}
			if (value.version !== undefined && !isTemplateVersion(value.version)) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				templateId: value.templateId,
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.version === undefined ? {} : { version: value.version })
			};
		}
		case 'listProviderVersions': {
			if (!hasOnlyKeys(value, ['address', 'refresh', 'engine']) || typeof value.address !== 'string') {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			if (value.refresh !== undefined && typeof value.refresh !== 'boolean') {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			return {
				address: value.address,
				...(value.refresh === undefined ? {} : { refresh: value.refresh }),
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'downloadProviderPackage': {
			if (!hasOnlyKeys(value, ['address', 'version', 'platforms', 'engine']) || typeof value.address !== 'string' || !isSnapshotSegment(value.version)) {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			let platforms: string[] | undefined;
			if (value.platforms !== undefined) {
				if (!Array.isArray(value.platforms) || value.platforms.length === 0 || value.platforms.length > 8) {
					return undefined;
				}
				platforms = [];
				for (const item of value.platforms) {
					if (typeof item !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(item)) {
						return undefined;
					}
					platforms.push(item);
				}
			}
			return {
				address: value.address,
				version: value.version,
				...(platforms === undefined ? {} : { platforms }),
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'importMirrorPackage': {
			// `archivePath` is strictly broker-owned (supplied via Electron-main native .zip picker).
			if (
				!hasOnlyKeys(value, ['address', 'version', 'platform', 'expectedSha256', 'publisher']) ||
				typeof value.address !== 'string' ||
				!isSnapshotSegment(value.version) ||
				typeof value.platform !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(value.platform) ||
				typeof value.expectedSha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(value.expectedSha256)
			) {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			if (value.publisher !== undefined && !isScopeText(value.publisher)) {
				return undefined;
			}
			return {
				address: value.address,
				version: value.version,
				platform: value.platform,
				expectedSha256: value.expectedSha256.toLowerCase(),
				...(value.publisher === undefined ? {} : { publisher: value.publisher.trim() })
			};
		}
		case 'evictMirrorPackage': {
			if (
				!hasOnlyKeys(value, ['address', 'version', 'platform']) ||
				typeof value.address !== 'string' ||
				!isSnapshotSegment(value.version) ||
				typeof value.platform !== 'string' || !/^[a-z0-9]{1,32}_[a-z0-9]{1,32}$/.test(value.platform)
			) {
				return undefined;
			}
			const segments = value.address.split('/');
			if (segments.length !== 3 || !segments.every(isSnapshotSegment)) {
				return undefined;
			}
			return {
				address: value.address,
				version: value.version,
				platform: value.platform
			};
		}
		case 'planMirrorCleanup': {
			if (!hasOnlyKeys(value, ['quotaBytes', 'workspaceId', 'architectureId', 'expectedSourceRevision', 'engine'])) {
				return undefined;
			}
			if (typeof value.quotaBytes !== 'number' || !Number.isSafeInteger(value.quotaBytes) || value.quotaBytes < 0) {
				return undefined;
			}
			const hasWs = value.workspaceId !== undefined;
			const hasArch = value.architectureId !== undefined;
			if (hasWs !== hasArch) {
				return undefined;
			}
			if (hasWs && (!isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId))) {
				return undefined;
			}
			if (value.expectedSourceRevision !== undefined) {
				if (!hasWs || typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision)) {
					return undefined;
				}
			}
			if (value.engine !== undefined && value.engine !== 'openTofu' && value.engine !== 'terraform') {
				return undefined;
			}
			return {
				quotaBytes: value.quotaBytes,
				...(hasWs ? { workspaceId: value.workspaceId, architectureId: value.architectureId } : {}),
				...(value.expectedSourceRevision === undefined ? {} : { expectedSourceRevision: value.expectedSourceRevision }),
				...(value.engine === undefined ? {} : { engine: value.engine })
			};
		}
		case 'detectEngines':
		case 'listMirrorPackages':
		case 'verifyMirrorIntegrity':
		case 'listTemplateSources':
		case 'templateStorePath':
		case 'refreshTemplateCatalogue':
			return hasOnlyKeys(value, []) ? {} : undefined;
		case 'listCloudRegions': {
			if (!hasOnlyKeys(value, ['provider', 'scope', 'configuredRegions'])) {
				return undefined;
			}
			if (value.provider !== 'azure' && value.provider !== 'aws' && value.provider !== 'google') {
				return undefined;
			}
			let scope: Record<string, string> | undefined;
			if (value.scope !== undefined) {
				scope = validateCloudScope(value.provider, value.scope);
				if (!scope) {
					return undefined;
				}
			}
			let configuredRegions: string[] | undefined;
			if (value.configuredRegions !== undefined) {
				if (!Array.isArray(value.configuredRegions) || value.configuredRegions.length > maxConfiguredRegions) {
					return undefined;
				}
				configuredRegions = [];
				for (const item of value.configuredRegions) {
					if (typeof item !== 'string' || item.length > maxScopeFieldLength || /[\u0000-\u001f\u007f]/.test(item)) {
						return undefined;
					}
					configuredRegions.push(item);
				}
			}
			return {
				provider: value.provider,
				...(scope === undefined ? {} : { scope }),
				...(configuredRegions === undefined ? {} : { configuredRegions })
			};
		}
		case 'selectTerraformSkills': {
			const validKinds = new Set(['generate', 'diagram', 'topology', 'refactor', 'review', 'test']);
			if (!hasOnlyKeys(value, ['taskKind', 'prompt', 'runtime']) || typeof value.taskKind !== 'string' || !validKinds.has(value.taskKind)) {
				return undefined;
			}
			if (value.prompt !== undefined && (typeof value.prompt !== 'string' || value.prompt.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.prompt))) {
				return undefined;
			}
			if (value.runtime !== undefined && value.runtime !== 'openTofu' && value.runtime !== 'terraform' && value.runtime !== 'auto') {
				return undefined;
			}
			return {
				taskKind: value.taskKind,
				...(value.prompt === undefined ? {} : { prompt: value.prompt }),
				...(value.runtime === undefined ? {} : { runtime: value.runtime })
			};
		}
		case 'listBuiltinSkills': {
			const validCategories = new Set(['cloudforge-diagram', 'cloudforge-topology', 'cloudforge-workflow', 'terraform']);
			if (!hasOnlyKeys(value, ['category'])) {
				return undefined;
			}
			if (value.category !== undefined && (typeof value.category !== 'string' || !validCategories.has(value.category))) {
				return undefined;
			}
			return value.category === undefined ? {} : { category: value.category };
		}
		case 'getTopologyBlueprint': {
			if (!hasOnlyKeys(value, ['blueprintId', 'prefix', 'region', 'cidrBaseOctet'])) {
				return undefined;
			}
			const hasCustom = value.prefix !== undefined || value.region !== undefined || value.cidrBaseOctet !== undefined;
			if (value.blueprintId === undefined) {
				return hasCustom ? undefined : {};
			}
			if (typeof value.blueprintId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(value.blueprintId)) {
				return undefined;
			}
			if (value.prefix !== undefined && (typeof value.prefix !== 'string' || !/^[a-z][a-z0-9-]{1,23}$/.test(value.prefix) || value.prefix.endsWith('-'))) {
				return undefined;
			}
			if (value.region !== undefined && (typeof value.region !== 'string' || !/^[a-z0-9-]{2,32}$/.test(value.region))) {
				return undefined;
			}
			if (value.cidrBaseOctet !== undefined && (typeof value.cidrBaseOctet !== 'number' || !Number.isSafeInteger(value.cidrBaseOctet) || value.cidrBaseOctet < 0 || value.cidrBaseOctet > 250)) {
				return undefined;
			}
			return {
				blueprintId: value.blueprintId,
				...(value.prefix === undefined ? {} : { prefix: value.prefix }),
				...(value.region === undefined ? {} : { region: value.region }),
				...(value.cidrBaseOctet === undefined ? {} : { cidrBaseOctet: value.cidrBaseOctet })
			};
		}
		// CLOUDFORGE: Stage 18A agent tools (read-only; the verifier never writes files).
		case 'agentArchitectureBrief': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId };
		}
		case 'agentReadResource': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'address']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) ||
				typeof value.address !== 'string' || !/^[A-Za-z0-9_.\-[\]"]{1,300}$/.test(value.address)
			) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId, address: value.address };
		}
		case 'agentReadFile': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'fileName']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) ||
				!isPathComponent(value.fileName) || value.fileName.length > 255
			) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId, fileName: value.fileName };
		}
		case 'agentDescribeSchema': {
			if (
				!hasOnlyKeys(value, ['typeName', 'kind']) || typeof value.typeName !== 'string' || !/^[a-z0-9_]{1,128}$/.test(value.typeName) ||
				(value.kind !== undefined && value.kind !== 'resource' && value.kind !== 'data')
			) {
				return undefined;
			}
			return { typeName: value.typeName, ...(value.kind === undefined ? {} : { kind: value.kind }) };
		}
		case 'agentSearchTypes': {
			if (
				!hasOnlyKeys(value, ['query', 'limit']) || typeof value.query !== 'string' || value.query.length === 0 || value.query.length > 200 ||
				/[\u0000-\u001f\u007f]/.test(value.query) ||
				(value.limit !== undefined && (typeof value.limit !== 'number' || !Number.isSafeInteger(value.limit) || value.limit < 1 || value.limit > 50))
			) {
				return undefined;
			}
			return { query: value.query, ...(value.limit === undefined ? {} : { limit: value.limit }) };
		}
		case 'agentVerifyChangeSet': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'baseSourceRevision', 'files']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId) ||
				(value.baseSourceRevision !== undefined && (typeof value.baseSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.baseSourceRevision))) ||
				!Array.isArray(value.files) || value.files.length === 0 || value.files.length > 16
			) {
				return undefined;
			}
			const files: { fileName: string; contents: string }[] = [];
			let totalBytes = 0;
			for (const file of value.files) {
				// File names are checked by the service so a bad name comes back as a finding the agent can fix.
				if (!isRecord(file) || !hasOnlyKeys(file, ['fileName', 'contents']) || typeof file.fileName !== 'string' || file.fileName.length === 0 || file.fileName.length > 255 || typeof file.contents !== 'string' || Buffer.byteLength(file.contents, 'utf8') > maxDraftBytes) {
					return undefined;
				}
				totalBytes += Buffer.byteLength(file.contents, 'utf8');
				files.push({ fileName: file.fileName, contents: file.contents });
			}
			if (totalBytes > maxBatchBytes) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.baseSourceRevision === undefined ? {} : { baseSourceRevision: value.baseSourceRevision }),
				files
			};
		}
		case 'getLearningRecord': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			return { workspaceId: value.workspaceId, architectureId: value.architectureId };
		}
		case 'saveLearningRecord': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'task', 'notes']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			const result: Record<string, unknown> = { workspaceId: value.workspaceId, architectureId: value.architectureId };
			if (value.task !== undefined) {
				if (value.task !== null) {
					if (!isRecord(value.task) || !hasOnlyKeys(value.task, ['title', 'mode', 'objective', 'requirements', 'assumptions', 'skillIds'])) {
						return undefined;
					}
					if (typeof value.task.title !== 'string' || value.task.title.length === 0 || value.task.title.length > 200) {
						return undefined;
					}
					if (value.task.mode !== 'hint' && value.task.mode !== 'guided' && value.task.mode !== 'workedExample') {
						return undefined;
					}
					if (typeof value.task.objective !== 'string' || value.task.objective.length > 4000) {
						return undefined;
					}
					if (value.task.requirements !== undefined && (!Array.isArray(value.task.requirements) || value.task.requirements.length > 64)) {
						return undefined;
					}
					if (value.task.assumptions !== undefined && (!Array.isArray(value.task.assumptions) || value.task.assumptions.length > 32)) {
						return undefined;
					}
					if (value.task.skillIds !== undefined && (!Array.isArray(value.task.skillIds) || value.task.skillIds.length > 16)) {
						return undefined;
					}
				}
				result.task = value.task;
			}
			if (value.notes !== undefined) {
				if (!isRecord(value.notes) || Object.keys(value.notes).length > 256) {
					return undefined;
				}
				result.notes = value.notes;
			}
			return result;
		}
		case 'submitProposal': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'origin', 'title', 'summary', 'baseSourceRevision', 'skillIds', 'requirementIds', 'files']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.title !== 'string' || value.title.trim().length === 0 || value.title.length > 200 ||
				typeof value.summary !== 'string' || value.summary.length > 2000 ||
				typeof value.baseSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.baseSourceRevision) ||
				!Array.isArray(value.files) || value.files.length === 0 || value.files.length > 16
			) {
				return undefined;
			}
			if (value.origin !== undefined && (typeof value.origin !== 'string' || value.origin.length === 0 || value.origin.length > 64 || !/^[A-Za-z0-9:_-]+$/.test(value.origin))) {
				return undefined;
			}
			if (value.skillIds !== undefined && (!Array.isArray(value.skillIds) || value.skillIds.length > 16 || !value.skillIds.every(item => typeof item === 'string' && /^[a-z0-9-]{1,64}$/.test(item)))) {
				return undefined;
			}
			if (value.requirementIds !== undefined && (!Array.isArray(value.requirementIds) || value.requirementIds.length > 64 || !value.requirementIds.every(item => isOpaqueId(item)))) {
				return undefined;
			}
			const files: { fileName: string; contents: string; rationale?: string }[] = [];
			const seen = new Set<string>();
			let totalBytes = 0;
			for (const file of value.files) {
				if (
					!isRecord(file) || !hasOnlyKeys(file, ['fileName', 'contents', 'rationale']) ||
					!isPathComponent(file.fileName) || file.fileName.startsWith('.') || !file.fileName.toLowerCase().endsWith('.tf') || file.fileName.length <= 3 ||
					typeof file.contents !== 'string' || Buffer.byteLength(file.contents, 'utf8') > maxDraftBytes ||
					(file.rationale !== undefined && (typeof file.rationale !== 'string' || file.rationale.length > 500))
				) {
					return undefined;
				}
				const lower = file.fileName.toLowerCase();
				if (seen.has(lower)) {
					return undefined;
				}
				seen.add(lower);
				totalBytes += Buffer.byteLength(file.contents, 'utf8');
				files.push({
					fileName: file.fileName,
					contents: file.contents,
					...(file.rationale === undefined ? {} : { rationale: file.rationale })
				});
			}
			if (totalBytes > maxBatchBytes) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.origin === undefined ? {} : { origin: value.origin }),
				title: value.title,
				summary: value.summary,
				baseSourceRevision: value.baseSourceRevision,
				...(value.skillIds === undefined ? {} : { skillIds: [...value.skillIds as string[]] }),
				...(value.requirementIds === undefined ? {} : { requirementIds: [...value.requirementIds as string[]] }),
				files
			};
		}
		case 'reviewProposal': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'proposalId', 'action']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				!isOpaqueId(value.proposalId) ||
				(value.action !== 'markAccepted' && value.action !== 'reject')
			) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				proposalId: value.proposalId,
				action: value.action
			};
		}
		case 'issueMcpGrant': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'clientLabel', 'ttlMinutes']) || !isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId)) {
				return undefined;
			}
			if (value.clientLabel !== undefined && (typeof value.clientLabel !== 'string' || value.clientLabel.trim().length === 0 || value.clientLabel.length > 64 || !/^[A-Za-z0-9._ -]+$/.test(value.clientLabel))) {
				return undefined;
			}
			if (value.ttlMinutes !== undefined && (typeof value.ttlMinutes !== 'number' || !Number.isSafeInteger(value.ttlMinutes) || value.ttlMinutes < 5 || value.ttlMinutes > 1440)) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				...(value.clientLabel === undefined ? {} : { clientLabel: value.clientLabel.trim() }),
				...(value.ttlMinutes === undefined ? {} : { ttlMinutes: value.ttlMinutes })
			};
		}
		case 'listMcpGrants': {
			if (!hasOnlyKeys(value, ['workspaceId', 'architectureId'])) {
				return undefined;
			}
			const hasWs = value.workspaceId !== undefined;
			const hasArch = value.architectureId !== undefined;
			if (hasWs !== hasArch) {
				return undefined;
			}
			if (hasWs && (!isOpaqueId(value.workspaceId) || !isOpaqueId(value.architectureId))) {
				return undefined;
			}
			return hasWs ? { workspaceId: value.workspaceId, architectureId: value.architectureId } : {};
		}
		case 'revokeMcpGrant': {
			if (!hasOnlyKeys(value, ['grantId']) || !isOpaqueId(value.grantId)) {
				return undefined;
			}
			return { grantId: value.grantId };
		}
		case 'setMcpGrantLive': {
			return hasOnlyKeys(value, ['grantId', 'live']) && isOpaqueId(value.grantId) && typeof value.live === 'boolean'
				? { grantId: value.grantId, live: value.live } : undefined;
		}
		case 'renewMcpGrant': {
			return hasOnlyKeys(value, ['grantId', 'ttlMinutes']) && isOpaqueId(value.grantId) && isCount(value.ttlMinutes, 1440) && value.ttlMinutes >= 5
				? { grantId: value.grantId, ttlMinutes: value.ttlMinutes } : undefined;
		}
		case 'readLiveAgents': {
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'sinceSequence']) && isOpaqueId(value.workspaceId) && isOpaqueId(value.architectureId) && isCount(value.sinceSequence, Number.MAX_SAFE_INTEGER)
				? { workspaceId: value.workspaceId, architectureId: value.architectureId, sinceSequence: value.sinceSequence } : undefined;
		}
		case 'answerLiveCanvas': {
			return hasOnlyKeys(value, ['workspaceId', 'architectureId', 'id', 'answer']) && isOpaqueId(value.workspaceId) && isOpaqueId(value.architectureId) && isCount(value.id, Number.MAX_SAFE_INTEGER)
				&& isRecord(value.answer) && JSON.stringify(value.answer).length <= maxLiveCanvasAnswerChars
				? { workspaceId: value.workspaceId, architectureId: value.architectureId, id: value.id, answer: value.answer } : undefined;
		}
		case 'study': {
			// Banks and sessions belong to the person, not to a workspace. The service checks the rest of each request.
			return typeof value.op === 'string' && studyOperations.has(value.op) && JSON.stringify(value).length <= maxStudyRequestChars ? value : undefined;
		}
		case 'importStudyDocument': {
			// `path` is broker-owned: it comes from the Electron-main native picker only.
			return hasOnlyKeys(value, []) ? {} : undefined;
		}
		case 'recallLibrary': {
			return hasOnlyKeys(value, ['query']) && typeof value.query === 'string' && value.query.length <= 6000 ? { query: value.query } : undefined;
		}
		case 'searchKnowledge': {
			return hasOnlyKeys(value, ['query', 'mode', 'cacheMegabytes', 'tokens']) && typeof value.query === 'string' && value.query.trim().length > 0 && value.query.length <= 6000
				&& (value.mode === 'online' || value.mode === 'offline' || value.mode === 'off') && isCount(value.cacheMegabytes, 200) && isCount(value.tokens, 6000)
				? { query: value.query, mode: value.mode, cacheMegabytes: value.cacheMegabytes, tokens: value.tokens } : undefined;
		}
	}
}

interface IValidatedCoordinatorTarget {
	readonly terraformWorkspace: string;
	readonly variableFiles: string[];
	readonly cloudProviders: { readonly provider: string; readonly alias?: string }[];
}

interface IValidatedCoordinatorBatchChild {
	readonly childKey: string;
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly expectedSourceRevision: string;
	readonly engine?: 'terraform' | 'openTofu';
	readonly target: IValidatedCoordinatorTarget;
}

function validateCoordinatorTarget(target: unknown): IValidatedCoordinatorTarget | undefined {
	if (!isRecord(target) || !hasOnlyKeys(target, ['terraformWorkspace', 'variableFiles', 'cloudProviders'])) {
		return undefined;
	}
	if (
		typeof target.terraformWorkspace !== 'string' ||
		target.terraformWorkspace.trim().length === 0 ||
		target.terraformWorkspace.length > 128 ||
		/[\u0000-\u001f\u007f]/.test(target.terraformWorkspace)
	) {
		return undefined;
	}
	if (!Array.isArray(target.variableFiles) || target.variableFiles.length > 64) {
		return undefined;
	}
	const variableFiles: string[] = [];
	const seenVarFiles = new Set<string>();
	for (const file of target.variableFiles) {
		if (!isCoordinatorVariableFile(file)) {
			return undefined;
		}
		const lower = file.toLowerCase();
		if (seenVarFiles.has(lower)) {
			return undefined;
		}
		seenVarFiles.add(lower);
		variableFiles.push(file);
	}
	if (!Array.isArray(target.cloudProviders) || target.cloudProviders.length > 99) {
		return undefined;
	}
	const validatedProviders: { readonly provider: string; readonly alias?: string }[] = [];
	const seenProviders = new Set<string>();
	for (const entry of target.cloudProviders) {
		if (
			!isRecord(entry) ||
			!hasOnlyKeys(entry, ['provider', 'alias']) ||
			typeof entry.provider !== 'string' || !cloudProviders.has(entry.provider) ||
			(entry.alias !== undefined && !isProviderAlias(entry.alias))
		) {
			return undefined;
		}
		const key = `${entry.provider}:${entry.alias ?? ''}`;
		if (seenProviders.has(key)) {
			return undefined;
		}
		seenProviders.add(key);
		validatedProviders.push(entry.alias === undefined ? { provider: entry.provider } : { provider: entry.provider, alias: entry.alias });
	}
	return {
		terraformWorkspace: target.terraformWorkspace,
		variableFiles,
		cloudProviders: validatedProviders,
	};
}

/**
 * Validates the renderer-safe Stage 13 coordinator IPC commands. Paths and raw coordinator
 * `scopeId` handles are never accepted from renderers; Electron main resolves and registers them.
 */
export function validateCloudForgeCoordinatorParams(command: string, value: unknown): Record<string, unknown> | undefined {
	if (!isRecord(value) || !cloudForgeCoordinatorCommands.has(command)) {
		return undefined;
	}
	switch (command as CloudForgeCoordinatorCommand) {
		case 'coordinatorStartRun': {
			if (
				!hasOnlyKeys(value, ['workspaceId', 'architectureId', 'requestKey', 'expectedSourceRevision', 'engine', 'target']) ||
				!isOpaqueId(value.workspaceId) ||
				!isOpaqueId(value.architectureId) ||
				typeof value.requestKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestKey) ||
				typeof value.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(value.expectedSourceRevision)
			) {
				return undefined;
			}
			if (value.engine !== undefined && value.engine !== 'terraform' && value.engine !== 'openTofu') {
				return undefined;
			}
			const target = validateCoordinatorTarget(value.target);
			if (!target) {
				return undefined;
			}
			return {
				workspaceId: value.workspaceId,
				architectureId: value.architectureId,
				requestKey: value.requestKey,
				expectedSourceRevision: value.expectedSourceRevision,
				...(value.engine === undefined ? {} : { engine: value.engine }),
				target,
			};
		}
		case 'coordinatorStartBatch': {
			if (
				!hasOnlyKeys(value, ['requestKey', 'children', 'dependencies']) ||
				typeof value.requestKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.requestKey) ||
				!Array.isArray(value.children) || value.children.length < 1 || value.children.length > 32 ||
				!Array.isArray(value.dependencies) || value.dependencies.length > 64
			) {
				return undefined;
			}
			const children: IValidatedCoordinatorBatchChild[] = [];
			const seenChildKeys = new Set<string>();
			for (const entry of value.children) {
				if (
					!isRecord(entry) ||
					!hasOnlyKeys(entry, ['childKey', 'workspaceId', 'architectureId', 'expectedSourceRevision', 'engine', 'target']) ||
					typeof entry.childKey !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(entry.childKey) ||
					seenChildKeys.has(entry.childKey) ||
					!isOpaqueId(entry.workspaceId) ||
					!isOpaqueId(entry.architectureId) ||
					typeof entry.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(entry.expectedSourceRevision)
				) {
					return undefined;
				}
				if (entry.engine !== undefined && entry.engine !== 'terraform' && entry.engine !== 'openTofu') {
					return undefined;
				}
				const target = validateCoordinatorTarget(entry.target);
				if (!target) {
					return undefined;
				}
				seenChildKeys.add(entry.childKey);
				children.push({
					childKey: entry.childKey,
					workspaceId: entry.workspaceId,
					architectureId: entry.architectureId,
					expectedSourceRevision: entry.expectedSourceRevision,
					...(entry.engine === undefined ? {} : { engine: entry.engine }),
					target,
				});
			}
			const dependencies: { readonly childKey: string; readonly dependsOn: string }[] = [];
			const seenEdges = new Set<string>();
			for (const dep of value.dependencies) {
				if (
					!isRecord(dep) ||
					!hasOnlyKeys(dep, ['childKey', 'dependsOn']) ||
					typeof dep.childKey !== 'string' ||
					typeof dep.dependsOn !== 'string' ||
					!seenChildKeys.has(dep.childKey) ||
					!seenChildKeys.has(dep.dependsOn) ||
					dep.childKey === dep.dependsOn
				) {
					return undefined;
				}
				const edgeKey = `${dep.childKey}\0${dep.dependsOn}`;
				if (seenEdges.has(edgeKey)) {
					return undefined;
				}
				seenEdges.add(edgeKey);
				dependencies.push({ childKey: dep.childKey, dependsOn: dep.dependsOn });
			}
			return {
				requestKey: value.requestKey,
				children,
				dependencies,
			};
		}
		case 'coordinatorApprovePlan': {
			if (
				!hasOnlyKeys(value, ['runId', 'planDigest']) ||
				!isOpaqueId(value.runId) ||
				typeof value.planDigest !== 'string' || !/^[0-9a-f]{64}$/.test(value.planDigest)
			) {
				return undefined;
			}
			return { runId: value.runId, planDigest: value.planDigest };
		}
		case 'coordinatorListRuns': {
			if (!hasOnlyKeys(value, ['cursor', 'limit'])) {
				return undefined;
			}
			if (value.cursor !== undefined && !isOpaqueId(value.cursor)) {
				return undefined;
			}
			if (value.limit !== undefined && (typeof value.limit !== 'number' || !Number.isSafeInteger(value.limit) || value.limit < 1 || value.limit > 200)) {
				return undefined;
			}
			return {
				...(value.cursor === undefined ? {} : { cursor: value.cursor }),
				...(value.limit === undefined ? {} : { limit: value.limit }),
			};
		}
		case 'coordinatorGetRun': {
			const hasRunId = value.runId !== undefined;
			const hasBatchId = value.batchId !== undefined;
			if (hasRunId === hasBatchId) {
				return undefined;
			}
			if (hasBatchId) {
				if (!hasOnlyKeys(value, ['batchId']) || !isOpaqueId(value.batchId)) {
					return undefined;
				}
				return { batchId: value.batchId };
			}
			if (!hasOnlyKeys(value, ['runId', 'operationCursor', 'operationLimit']) || !isOpaqueId(value.runId)) {
				return undefined;
			}
			if (value.operationCursor !== undefined && !isOpaqueId(value.operationCursor)) {
				return undefined;
			}
			if (value.operationLimit !== undefined && (typeof value.operationLimit !== 'number' || !Number.isSafeInteger(value.operationLimit) || value.operationLimit < 1 || value.operationLimit > 500)) {
				return undefined;
			}
			return {
				runId: value.runId,
				...(value.operationCursor === undefined ? {} : { operationCursor: value.operationCursor }),
				...(value.operationLimit === undefined ? {} : { operationLimit: value.operationLimit }),
			};
		}
		case 'coordinatorPollRun': {
			const hasRunId = value.runId !== undefined;
			const hasBatchId = value.batchId !== undefined;
			if (hasRunId === hasBatchId) {
				return undefined;
			}
			const allowedKeys = hasBatchId ? ['batchId', 'afterSeq', 'maxEvents'] : ['runId', 'afterSeq', 'maxEvents'];
			if (
				!hasOnlyKeys(value, allowedKeys) ||
				(hasBatchId ? !isOpaqueId(value.batchId) : !isOpaqueId(value.runId)) ||
				typeof value.afterSeq !== 'number' || !Number.isSafeInteger(value.afterSeq) || value.afterSeq < 0
			) {
				return undefined;
			}
			if (value.maxEvents !== undefined && (typeof value.maxEvents !== 'number' || !Number.isSafeInteger(value.maxEvents) || value.maxEvents < 1 || value.maxEvents > maxPollEvents)) {
				return undefined;
			}
			return {
				...(hasBatchId ? { batchId: value.batchId } : { runId: value.runId }),
				afterSeq: value.afterSeq,
				...(value.maxEvents === undefined ? {} : { maxEvents: value.maxEvents }),
			};
		}
		case 'coordinatorDeleteRuns': {
			const { runIds = [], batchIds = [] } = value;
			if (
				!hasOnlyKeys(value, ['runIds', 'batchIds']) || !Array.isArray(runIds) || !Array.isArray(batchIds) ||
				runIds.length + batchIds.length < 1 || runIds.length + batchIds.length > 200 ||
				!runIds.every(isOpaqueId) || !batchIds.every(isOpaqueId)
			) {
				return undefined;
			}
			return { runIds, batchIds };
		}
		case 'coordinatorCancelRun': {
			const hasRunId = value.runId !== undefined;
			const hasBatchId = value.batchId !== undefined;
			if (hasRunId === hasBatchId) {
				return undefined;
			}
			if (hasBatchId) {
				return hasOnlyKeys(value, ['batchId']) && isOpaqueId(value.batchId) ? { batchId: value.batchId } : undefined;
			}
			return hasOnlyKeys(value, ['runId']) && isOpaqueId(value.runId) ? { runId: value.runId } : undefined;
		}
	}
}

/**
 * The calling window's project scope, resolved in Electron main. The project folder is the
 * folder containing the window's saved `.code-workspace` file, or its single opened folder.
 * `workspaceFolders` lists the window's folders in window order.
 */
export interface ICloudForgeWindowScope {
	readonly projectPath: string;
	readonly workspaceFolders: readonly string[];
}

/**
 * Resolves the scope of a window's opened workspace. Returns `undefined` for an empty window,
 * an untitled or remote workspace, or any folder that is not a local drive path, so that the
 * indexes the extension sees always match the list sent to the service.
 */
export async function resolveCloudForgeWindowScope(
	openedWorkspace: ICodeWindow['openedWorkspace'],
	resolveLocalWorkspace: (configPath: URI) => Promise<IResolvedWorkspace | undefined>
): Promise<ICloudForgeWindowScope | undefined> {
	if (isSingleFolderWorkspaceIdentifier(openedWorkspace)) {
		if (openedWorkspace.uri.scheme !== Schemas.file || !isLocalPath(openedWorkspace.uri.fsPath)) {
			return undefined;
		}
		return { projectPath: openedWorkspace.uri.fsPath, workspaceFolders: [openedWorkspace.uri.fsPath] };
	}
	if (!isWorkspaceIdentifier(openedWorkspace)) {
		return undefined;
	}
	const configPath = openedWorkspace.configPath;
	if (configPath.scheme !== Schemas.file || !hasWorkspaceFileExtension(configPath) || !isLocalPath(configPath.fsPath)) {
		return undefined;
	}
	const resolved = await resolveLocalWorkspace(configPath);
	if (!resolved || resolved.remoteAuthority || resolved.folders.length > maxWorkspaceFolders) {
		return undefined;
	}
	const workspaceFolders: string[] = [];
	for (const folder of resolved.folders) {
		if (folder.uri.scheme !== Schemas.file || !isLocalPath(folder.uri.fsPath)) {
			return undefined;
		}
		workspaceFolders.push(folder.uri.fsPath);
	}
	return { projectPath: dirname(configPath.fsPath), workspaceFolders };
}

/** What the broker needs from the calling window to fill broker-owned parameters. */
export interface ICloudForgeRequestContext {
	resolveScope(): Promise<ICloudForgeWindowScope | undefined>;
	/** Opens a native folder picker owned by the calling window. `undefined` when cancelled. */
	pickParentFolder(): Promise<string | undefined>;
	/** The default parent for new projects (Documents\CloudForge), created when missing. `undefined` when unavailable. */
	defaultProjectsFolder?(): Promise<string | undefined>;
	/** Opens a native folder picker for adopting an existing Terraform folder as a CloudForge project. */
	pickAdoptFolder?(): Promise<string | undefined>;
	/** Opens a native schema JSON file picker owned by the calling window. `undefined` when cancelled. */
	pickSchemaFile?(): Promise<string | undefined>;
	/** Opens a native provider `.zip` archive picker owned by the calling window. `undefined` when cancelled. */
	pickMirrorArchive?(): Promise<string | undefined>;
	/** Opens a native export destination folder picker owned by the calling window. `undefined` when cancelled. */
	pickExportDestination?(): Promise<string | undefined>;
	/** Opens a native template package `.zip` picker owned by the calling window. `undefined` when cancelled. */
	pickTemplatePackage?(): Promise<string | undefined>;
	/** Opens a native save dialog for a project package. `undefined` when cancelled. */
	pickPackageDestination?(suggestedName: string): Promise<string | undefined>;
	/** The package the person last chose in this window with `chooseProjectPackage`. */
	chosenPackage?(): string | undefined;
	/** A document with questions, for Quiz Studio. */
	pickStudyDocument?(): Promise<string | undefined>;
}

export type CloudForgeResolvedRequest =
	| { readonly kind: 'call'; readonly params: Record<string, unknown> }
	| { readonly kind: 'failure'; readonly code: string };

/**
 * Adds the parameters the broker owns to validated extension parameters. Nothing here reads
 * a path from the extension: project paths and workspace folders come from the calling
 * window, a repository folder is chosen only by index into that window's folders, and the
 * parent of a new project comes from a native picker.
 */
export async function resolveCloudForgeRequest(method: CloudForgeServiceMethod, params: Record<string, unknown>, context: ICloudForgeRequestContext): Promise<CloudForgeResolvedRequest> {
	switch (method) {
		case 'createProject':
		case 'recoverLostProject': {
			const parentPath = params.location === 'documents' && context.defaultProjectsFolder
				? await context.defaultProjectsFolder() ?? await context.pickParentFolder()
				: await context.pickParentFolder();
			if (parentPath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			if (!isLocalPath(parentPath)) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { parentPath, name: params.name, ...(method === 'recoverLostProject' ? { historyIds: params.historyIds } : {}) } };
		}
		case 'saveProjectPackage': {
			const { suggestedName, ...rest } = params;
			const destinationPath = await context.pickPackageDestination?.(suggestedName as string);
			if (destinationPath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			return isLocalPath(destinationPath) ? { kind: 'call', params: { ...rest, destinationPath } } : { kind: 'failure', code: 'SCOPE_DENIED' };
		}
		case 'openProjectPackage': {
			const packagePath = context.chosenPackage?.();
			if (packagePath === undefined) {
				return { kind: 'failure', code: 'INVALID_STATE' };
			}
			const parentPath = params.location === 'documents' && context.defaultProjectsFolder
				? await context.defaultProjectsFolder() ?? await context.pickParentFolder()
				: await context.pickParentFolder();
			if (parentPath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			return isLocalPath(parentPath) ? { kind: 'call', params: { packagePath, parentPath, password: params.password } } : { kind: 'failure', code: 'SCOPE_DENIED' };
		}
		case 'adoptProject': {
			const nameParam = typeof params.name === 'string' ? { name: params.name } : {};
			if (params.pickFolder === true) {
				const pickedPath = await (context.pickAdoptFolder ? context.pickAdoptFolder() : context.pickParentFolder());
				if (pickedPath === undefined) {
					return { kind: 'failure', code: 'CANCELLED' };
				}
				if (!isLocalPath(pickedPath)) {
					return { kind: 'failure', code: 'SCOPE_DENIED' };
				}
				return { kind: 'call', params: { projectPath: pickedPath, workspaceFolders: [pickedPath], ...nameParam } };
			}
			const scope = await context.resolveScope();
			return scope
				? { kind: 'call', params: { projectPath: scope.projectPath, workspaceFolders: [...scope.workspaceFolders], ...nameParam } }
				: { kind: 'failure', code: 'INVALID_STATE' };
		}
		case 'openProject':
		case 'grantProject': {
			const scope = await context.resolveScope();
			return scope ? { kind: 'call', params: { projectPath: scope.projectPath, workspaceFolders: [...scope.workspaceFolders] } } : { kind: 'failure', code: 'INVALID_STATE' };
		}
		case 'forgetProjectAccess': {
			const scope = await context.resolveScope();
			return scope ? { kind: 'call', params: { projectPath: scope.projectPath } } : { kind: 'failure', code: 'INVALID_STATE' };
		}
		case 'inspectRepository': {
			const scope = await context.resolveScope();
			if (!scope) {
				return { kind: 'failure', code: 'INVALID_STATE' };
			}
			const folderPath = scope.workspaceFolders[params.workspaceFolderIndex as number];
			if (folderPath === undefined) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { workspaceId: params.workspaceId, folderPath } };
		}
		case 'inspectCatalogueSchemaFile': {
			const schemaPath = await context.pickSchemaFile?.();
			if (schemaPath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			if (!isLocalPath(schemaPath)) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { schemaPath } };
		}
		case 'importMirrorPackage': {
			const archivePath = await context.pickMirrorArchive?.();
			if (archivePath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			if (!isLocalPath(archivePath)) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { ...params, archivePath } };
		}
		case 'exportPortableBundle': {
			const destinationPath = await context.pickExportDestination?.();
			if (destinationPath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			if (!isLocalPath(destinationPath)) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { ...params, destinationPath } };
		}
		case 'importStudyDocument': {
			const path = await context.pickStudyDocument?.();
			if (path === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			return isLocalPath(path) ? { kind: 'call', params: { path } } : { kind: 'failure', code: 'SCOPE_DENIED' };
		}
		case 'importTemplatePackageFile': {
			const archivePath = await context.pickTemplatePackage?.();
			if (archivePath === undefined) {
				return { kind: 'failure', code: 'CANCELLED' };
			}
			if (!isLocalPath(archivePath)) {
				return { kind: 'failure', code: 'SCOPE_DENIED' };
			}
			return { kind: 'call', params: { ...params, archivePath } };
		}
		default:
			return { kind: 'call', params };
	}
}

/**
 * Adds the new workspace file's location to a `createProject` result, so the desktop can open
 * it. The broker joins only names it validated onto the folder the user picked.
 */
function completeCreateProject(value: unknown, parentPath: unknown): { readonly folderName: string; readonly workspaceFileName: string; readonly workspaceFile: string } {
	if (!isRecord(value) || typeof parentPath !== 'string' || !isPathComponent(value.folderName) || !isPathComponent(value.workspaceFileName) || !hasWorkspaceFileExtension(value.workspaceFileName)) {
		throw new CloudForgeServiceError('SERVICE_ERROR');
	}
	const workspaceFile = URI.file(join(parentPath, value.folderName, value.workspaceFileName));
	return { folderName: value.folderName, workspaceFileName: value.workspaceFileName, workspaceFile: workspaceFile.toString() };
}

/**
 * Adds the packaged `cloudforge-service.exe` command path to an `issueMcpGrant` response so
 * VS Code's open-source Agent View (`McpStdioServerDefinition`) and external CLI configs can
 * launch the verified sidecar without ever letting extensions or webviews supply executable paths.
 */
function completeIssueMcpGrant(value: unknown, appRoot: string): unknown {
	if (!isRecord(value) || typeof value.grantId !== 'string' || !Array.isArray(value.mcpArgs) || !value.mcpArgs.every(arg => typeof arg === 'string')) {
		throw new CloudForgeServiceError('SERVICE_ERROR');
	}
	return {
		...value,
		mcpCommand: join(appRoot, 'cloudforge-service', 'cloudforge-service.exe')
	};
}

function safeFailure(error: unknown): CloudForgeCallFailure {
	const code = error instanceof CloudForgeServiceError && Object.hasOwn(serviceErrorMessages, error.code) ? error.code : 'SERVICE_ERROR';
	return { ok: false, error: { code, message: serviceErrorMessages[code] } };
}

/** The part of a sidecar process the broker uses. */
export interface ICloudForgeServiceConnection {
	/** It did not start, or it stopped by itself, and will not answer again. */
	readonly ended?: boolean;
	start(): Promise<void>;
	stop(): Promise<void>;
	call(method: CloudForgeServiceMethod | CloudForgeBrokerMethod | CloudForgeCoordinatorMethod, params: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
}

/** The part of the windows main service the broker uses. */
export interface ICloudForgeWindows {
	readonly onDidOpenWindow: Event<{ readonly id: number }>;
	readonly onDidDestroyWindow: Event<{ readonly id: number }>;
	getWindows(): readonly { readonly id: number }[];
	getWindowById(windowId: number): Pick<ICodeWindow, 'openedWorkspace' | 'win'> | undefined;
}

export interface ICloudForgeWorkspaces {
	resolveLocalWorkspace(configPath: URI): Promise<IResolvedWorkspace | undefined>;
}

export interface ICloudForgeDialogs {
	showOpenDialog(options: electron.OpenDialogOptions, window?: electron.BrowserWindow): Promise<electron.OpenDialogReturnValue>;
	showSaveDialog?(options: electron.SaveDialogOptions, window?: electron.BrowserWindow): Promise<electron.SaveDialogReturnValue>;
	showMessageBox?(options: electron.MessageBoxOptions, window?: electron.BrowserWindow): Promise<electron.MessageBoxReturnValue>;
}

/** A prepared deployment whose one-time confirmation token only Electron main holds. */
interface IPendingDeployment {
	readonly deploymentId: string;
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly token: string;
	readonly confirmation: ICloudForgeDeploymentConfirmation;
}

export interface ICloudForgeDeploymentConfirmation {
	readonly message: string;
	readonly detail: string;
	readonly checkboxLabel: string;
	readonly confirmLabel: string;
}

const maxConfirmationLines = 15;
const allowedStateOwnershipStatuses: ReadonlySet<string> = new Set(['new', 'owned']);

function isBlockedStateSummary(value: unknown): boolean {
	if (!isRecord(value)) {
		return true;
	}
	if (typeof value.ownershipStatus !== 'string' || !allowedStateOwnershipStatuses.has(value.ownershipStatus)) {
		return true;
	}
	if (value.stateLabel === 'unavailable' || value.workspace === 'unresolved') {
		return true;
	}
	if (value.blockers !== undefined && (!Array.isArray(value.blockers) || value.blockers.length > 0)) {
		return true;
	}
	return false;
}

function safeLabel(value: unknown, max = 160): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
	return text ? text.slice(0, max) : undefined;
}

function formatConfirmationDestination(dest: Record<string, unknown>): { readonly line: string; readonly shortName: string; readonly isLocal: boolean } {
	const family = safeLabel(dest.family, 16) ?? safeLabel(dest.provider, 16) ?? 'cloud';
	const providerType = safeLabel(dest.providerType, 32);
	const isLocal = family === 'local';
	const alias = safeLabel(dest.alias, 64);
	const binding = isRecord(dest.binding) ? dest.binding : undefined;
	const fallbackBinding = binding
		? safeLabel(binding.label) ?? safeLabel(binding.subscriptionId) ?? safeLabel(binding.profile) ?? safeLabel(binding.projectId)
		: undefined;
	const name = safeLabel(dest.targetName) ?? fallbackBinding ?? (isLocal ? 'local provider' : 'unknown target');
	const directoryOrRole = safeLabel(dest.directoryOrRole) ?? (binding ? safeLabel(binding.tenantId) : undefined);
	const signedIn = safeLabel(dest.signedInAs);
	const locations = Array.isArray(dest.locations)
		? dest.locations.slice(0, 16).map(loc => safeLabel(loc, 64)).filter((loc): loc is string => !!loc)
		: [];
	const providerHeading = providerType && providerType !== family && isLocal ? `${family} (${providerType})` : family;
	const aliasSuffix = alias ? ` (${alias})` : '';
	const dirSuffix = directoryOrRole ? ` · ${directoryOrRole}` : '';
	const signedInSuffix = signedIn ? `, signed in as ${signedIn}` : '';
	const locationSuffix = locations.length ? ` [${locations.join(', ')}]` : '';
	const shortName = alias ? `${name} (${alias})` : name;
	return {
		line: `${providerHeading}${aliasSuffix}: ${name}${dirSuffix}${signedInSuffix}${locationSuffix}`,
		shortName,
		isLocal,
	};
}

/**
 * Builds the native confirmation for a `ready` Stage 15 plan, naming every verified destination,
 * workspace, input files and the intended action. `undefined` when the reply is not a ready plan.
 */
export function buildDeploymentConfirmation(value: unknown): ICloudForgeDeploymentConfirmation | undefined {
	if (!isRecord(value) || value.status !== 'ready' || !isRecord(value.summary)) {
		return undefined;
	}
	const destroy = value.destroy === true;
	const count = (key: string) => typeof (value.summary as Record<string, unknown>)[key] === 'number' ? (value.summary as Record<string, unknown>)[key] as number : 0;
	const verification = isRecord(value.targetVerification) ? value.targetVerification : undefined;
	const verificationStatus = verification && (verification.status === 'verified' || verification.status === 'localOnly' || verification.status === 'unresolved')
		? verification.status
		: undefined;
	const rawDestinations = verification && Array.isArray(verification.destinations)
		? verification.destinations.slice(0, 64).filter(isRecord)
		: [];
	const legacyTargets = Array.isArray(value.cloudTargets) ? value.cloudTargets.slice(0, 64).filter(isRecord) : [];
	const formattedDestinations = (rawDestinations.length ? rawDestinations : legacyTargets).map(formatConfirmationDestination);
	const cloudDestinations = formattedDestinations.filter(item => !item.isLocal);
	const isLocalOnly = verificationStatus === 'localOnly';
	const isUnresolved = verificationStatus === 'unresolved' || (!isLocalOnly && formattedDestinations.length === 0);

	const where = isLocalOnly
		? 'Local-only (no cloud providers)'
		: isUnresolved
			? 'Unverified destination'
			: formattedDestinations.map(item => item.line).join('; ');

	const inputSummary = isRecord(value.inputSummary) ? value.inputSummary : undefined;
	const stateSummary = isRecord(value.stateSummary) ? value.stateSummary : undefined;
	const stateLabel = stateSummary ? safeLabel(stateSummary.stateLabel, 256) : undefined;
	const stateWorkspace = stateSummary ? safeLabel(stateSummary.workspace, 128) : undefined;
	const workspaceName = (stateWorkspace && stateWorkspace !== 'unresolved' ? stateWorkspace : undefined)
		?? (inputSummary ? safeLabel(inputSummary.environment, 64) : undefined);
	const engineName = value.engine === 'openTofu' ? 'OpenTofu' : value.engine === 'terraform' ? 'Terraform' : safeLabel(value.engine, 32);
	const engineVersion = safeLabel(value.engineVersion, 32);
	const engineLine = engineName ? `${engineName}${engineVersion ? ` ${engineVersion}` : ''}` : undefined;
	const stateOwnershipNote = stateSummary?.ownershipStatus === 'owned'
		? ' (reuses existing state)'
		: stateSummary?.ownershipStatus === 'new'
			? ' (new local state)'
			: '';
	const selectedFile = inputSummary ? safeLabel(inputSummary.selectedFile, 128) : undefined;
	const autoFiles = inputSummary && Array.isArray(inputSummary.autoFiles)
		? inputSummary.autoFiles.slice(0, 32).map(file => safeLabel(file, 128)).filter((file): file is string => !!file)
		: [];
	const inputParts: string[] = [];
	if (selectedFile) {
		inputParts.push(`selected: ${selectedFile}`);
	}
	if (autoFiles.length) {
		inputParts.push(`auto-loaded: ${autoFiles.join(', ')}`);
	}

	const changes = Array.isArray(value.resourceChanges) ? value.resourceChanges.filter(isRecord) : [];
	const lines = changes
		.filter(change => change.actionKind !== 'noOp' && change.actionKind !== 'read')
		.slice(0, maxConfirmationLines)
		.map(change => `  ${safeLabel(change.actionKind, 16) ?? 'change'}  ${safeLabel(change.address, 200) ?? ''}`);
	const changed = count('create') + count('update') + count('replace') + count('delete');
	const more = changed > lines.length ? [`  …and ${changed - lines.length} more`] : [];
	const expiresInSeconds = typeof value.expiresInSeconds === 'number' && Number.isSafeInteger(value.expiresInSeconds) && value.expiresInSeconds > 0
		? value.expiresInSeconds
		: undefined;
	const freshnessLine = expiresInSeconds
		? `Freshness: valid for ${Math.floor(expiresInSeconds / 60)} min${expiresInSeconds % 60 ? ` ${String(expiresInSeconds % 60).padStart(2, '0')} s` : ''}`
		: undefined;
	const headerLines: string[] = [
		formattedDestinations.length > 1 && !isLocalOnly && !isUnresolved
			? `Accounts (${formattedDestinations.length}):\n${formattedDestinations.map(item => `  ${item.line}`).join('\n')}`
			: `Account: ${where}`,
		...(engineLine ? [`Engine: ${engineLine}`] : []),
		...(workspaceName ? [`Workspace: ${workspaceName}`] : []),
		...(stateLabel ? [`State: ${stateLabel}${stateOwnershipNote}`] : []),
		...(inputParts.length ? [`Inputs: ${inputParts.join(' · ')}`] : []),
		...(freshnessLine ? [freshnessLine] : []),
		`Changes: ${count('create')} to create, ${count('update')} to update, ${count('replace')} to replace, ${count('delete')} to destroy.`,
	];
	const detail = [
		...headerLines,
		'',
		...lines,
		...more,
		'',
		'Only this reviewed plan is applied. Keep this window open until it finishes; cloud charges may apply.',
	].join('\n');

	let targetScopeLabel: string;
	if (isLocalOnly) {
		targetScopeLabel = 'this machine (local providers only)';
	} else if (isUnresolved) {
		targetScopeLabel = 'an unverified destination';
	} else if (cloudDestinations.length > 1) {
		const listed = cloudDestinations.slice(0, 4).map(item => item.shortName).join(', ');
		const extra = cloudDestinations.length > 4 ? ` +${cloudDestinations.length - 4} more` : '';
		targetScopeLabel = `${cloudDestinations.length} targets (${listed}${extra})`;
	} else if (cloudDestinations.length === 1) {
		targetScopeLabel = cloudDestinations[0].shortName;
	} else {
		targetScopeLabel = formattedDestinations[0]?.shortName ?? 'the signed-in account';
	}

	const verb = destroy ? 'deletes' : 'creates or changes';
	const preposition = cloudDestinations.length > 1 && !isLocalOnly && !isUnresolved ? 'across' : 'in';
	return {
		message: destroy
			? 'Destroy the deployed resources?'
			: isLocalOnly
				? 'Apply this local-only architecture?'
				: 'Deploy this architecture to the cloud?',
		detail,
		checkboxLabel: `I understand this ${verb} real resources ${preposition} ${targetScopeLabel}`,
		confirmLabel: destroy ? 'Destroy' : 'Deploy',
	};
}

/**
 * Builds the native OS confirmation dialog for approving a Stage 13 coordinator deployment plan,
 * naming the architecture, Terraform workspace, target providers/inputs, plan summary, and exact
 * 64-hex `planDigest`.
 */
export function buildCoordinatorApprovalConfirmation(fetched: unknown): ICloudForgeDeploymentConfirmation | undefined {
	if (!isRecord(fetched) || !isRecord(fetched.run)) {
		return undefined;
	}
	const run = fetched.run;
	const plan = isRecord(run.plan) ? run.plan : undefined;
	const planDigest = plan && typeof plan.planDigest === 'string' && /^[0-9a-f]{64}$/.test(plan.planDigest) ? plan.planDigest : undefined;
	if (!plan || !planDigest) {
		return undefined;
	}
	const displayName = safeLabel(run.displayName, 128) ?? 'architecture';
	const target = isRecord(run.target) ? run.target : undefined;
	const workspaceName = (target ? safeLabel(target.terraformWorkspace, 128) : undefined) ?? 'default';
	const variableFiles = target && Array.isArray(target.variableFiles)
		? target.variableFiles.slice(0, 64).map(file => safeLabel(file, 160)).filter((file): file is string => !!file)
		: [];
	const rawProviders = target && Array.isArray(target.cloudProviders)
		? target.cloudProviders.slice(0, 99).filter(isRecord)
		: [];
	const providerLabels = rawProviders
		.map(entry => {
			const provider = safeLabel(entry.provider, 32);
			if (!provider) {
				return undefined;
			}
			const alias = safeLabel(entry.alias, 64);
			return alias ? `${provider} (${alias})` : provider;
		})
		.filter((label): label is string => !!label);
	const targetSummary = providerLabels.length > 0 ? providerLabels.join(', ') : 'Local-only (no cloud providers)';

	const engineObj = isRecord(run.engine) ? run.engine : undefined;
	const engineName = engineObj?.name === 'openTofu' ? 'OpenTofu' : engineObj?.name === 'terraform' ? 'Terraform' : safeLabel(engineObj?.name, 32);
	const engineVersion = engineObj ? safeLabel(engineObj.version, 32) : undefined;
	const engineLine = engineName ? `${engineName}${engineVersion ? ` ${engineVersion}` : ''}` : undefined;

	const summary = isRecord(plan.summary) ? plan.summary : {};
	const count = (key: string) => typeof summary[key] === 'number' && Number.isSafeInteger(summary[key]) && (summary[key] as number) >= 0 ? summary[key] as number : 0;
	const createCount = count('create');
	const updateCount = count('update');
	const replaceCount = count('replace');
	const deleteCount = count('delete');
	const changedTotal = createCount + updateCount + replaceCount + deleteCount;

	const operations = Array.isArray(fetched.operations) ? fetched.operations.filter(isRecord) : [];
	const lines = operations
		.filter(op => op.action !== 'noOp' && op.action !== 'read')
		.slice(0, maxConfirmationLines)
		.map(op => {
			const action = safeLabel(op.action, 16) ?? 'change';
			const type = safeLabel(op.type, 128) ?? 'resource';
			const label = safeLabel(op.label, 128);
			return `  ${action}  ${label ? `${type}.${label}` : type}`;
		});
	const more = changedTotal > lines.length ? [`  …and ${changedTotal - lines.length} more`] : [];

	const detail = [
		`Architecture: ${displayName}`,
		`Workspace: ${workspaceName}`,
		`Target: ${targetSummary}`,
		...(variableFiles.length > 0 ? [`Inputs: ${variableFiles.join(', ')}`] : []),
		...(engineLine ? [`Engine: ${engineLine}`] : []),
		`Plan digest: ${planDigest}`,
		`Changes: ${createCount} to create, ${updateCount} to update, ${replaceCount} to replace, ${deleteCount} to destroy.`,
		...(lines.length > 0 ? ['', ...lines, ...more] : []),
		'',
		'Only this exact reviewed plan will be applied. Cloud charges may apply.',
	].join('\n');

	return {
		message: 'Approve and apply this deployment plan?',
		detail,
		checkboxLabel: `I understand this applies real changes for ${displayName} (${workspaceName}) matching plan ${planDigest.slice(0, 12)}…`,
		confirmLabel: 'Approve & Apply',
	};
}

interface IWindowCoordinatorScope {
	readonly scopeId: string;
	readonly projectRootPath: string;
	readonly architectureRootPath: string;
	readonly expectedSourceRevision: string;
}

interface IResolvedCoordinatorArchitectureScope {
	readonly ownerWindowId: number;
	readonly projectRootPath: string;
	readonly architectureRootPath: string;
	readonly projectName?: string;
	readonly architectureName?: string;
}

interface IWindowProjectMetadata {
	readonly projectName?: string;
	readonly architectureNames: ReadonlyMap<string, string>;
}

/** A service that ends at once, such as one with a damaged program file, is not started again more often than this. */
const serviceRestartPauseMs = 2_000;

export class CloudForgeServiceBroker implements IServerChannel<string> {
	private readonly services = new Map<number, ICloudForgeServiceConnection>();
	private readonly serviceStarts = new Map<number, number>();
	private readonly pendingDeployments = new Map<number, IPendingDeployment>();
	private readonly windowScopes = new Map<number, IWindowCoordinatorScope>();
	private readonly windowBatchScopes = new Map<number, Set<string>>();
	private readonly windowWorkspaceIds = new Map<number, string>();
	private readonly windowRepositories = new Map<number, Map<string, number>>();
	/** The package each window chose, so a mistyped password does not mean choosing the file again. */
	private readonly windowPackages = new Map<number, string>();
	private readonly windowMetadata = new Map<number, IWindowProjectMetadata>();
	private coordinator: ICloudForgeServiceConnection | undefined;
	private coordinatorStartPromise: Promise<void> | undefined;
	private readonly openListener: { dispose(): void };
	private readonly destroyListener: { dispose(): void };
	private stopped = false;

	constructor(
		private readonly appRoot: string,
		private readonly logService: ILogService,
		private readonly windowsMainService: ICloudForgeWindows,
		private readonly workspacesManagementMainService: ICloudForgeWorkspaces,
		private readonly dialogMainService: ICloudForgeDialogs,
		private readonly createService: (appRoot: string, logService: ILogService) => ICloudForgeServiceConnection = (appRoot, logService) => new CloudForgeServiceProcess(appRoot, logService),
		private readonly defaultProjectsFolder?: () => Promise<string | undefined>,
		private readonly createCoordinator: (appRoot: string, logService: ILogService) => ICloudForgeServiceConnection = (appRoot, logService) => new CloudForgeServiceProcess(appRoot, logService, undefined, ['--deployment-coordinator'])
	) {
		this.openListener = windowsMainService.onDidOpenWindow(window => this.startWindow(window.id));
		this.destroyListener = windowsMainService.onDidDestroyWindow(window => this.stopWindow(window.id));
		for (const window of windowsMainService.getWindows()) {
			this.startWindow(window.id);
		}
	}

	async call<T>(ctx: string, command: string, arg?: unknown): Promise<T> {
		const windowId = /^window:(?<id>[1-9][0-9]*)$/.exec(ctx)?.groups?.id;
		const id = windowId ? Number(windowId) : undefined;
		const window = id !== undefined ? this.windowsMainService.getWindowById(id) : undefined;
		const service = id !== undefined && window ? this.liveService(id) : undefined;
		if (!window || !service) {
			return safeFailure(new CloudForgeServiceError('SERVICE_UNAVAILABLE')) as T;
		}
		if (cloudForgeCoordinatorCommands.has(command)) {
			return this.callCoordinator(id!, window, service, command as CloudForgeCoordinatorCommand, arg) as Promise<T>;
		}
		if (!cloudForgeMethods.has(command)) {
			return safeFailure(new CloudForgeServiceError('SERVICE_UNAVAILABLE')) as T;
		}
		const method = command as CloudForgeServiceMethod;
		let params = validateCloudForgeServiceParams(method, arg);
		if (!params) {
			return safeFailure(new CloudForgeServiceError('INVALID_PARAMS')) as T;
		}
		if (method === 'startDeployment') {
			// Deploying needs a person to confirm in a native dialog owned by this window; the
			// renderer never holds the token that the service requires.
			const pending = this.pendingDeployments.get(id!);
			this.pendingDeployments.delete(id!);
			if (!pending || pending.deploymentId !== params.deploymentId || pending.workspaceId !== params.workspaceId || pending.architectureId !== params.architectureId) {
				return safeFailure(new CloudForgeServiceError('INVALID_STATE')) as T;
			}
			if (!(await this.confirmDeployment(pending.confirmation, window.win ?? undefined))) {
				return safeFailure(new CloudForgeServiceError('CANCELLED')) as T;
			}
			params = { ...params, confirmationToken: pending.token };
		}
		if (method === 'chooseProjectPackage') {
			const path = await this.pickPackage(params.near as string | undefined, window.win ?? undefined);
			if (path === undefined || !isLocalPath(path)) {
				return safeFailure(new CloudForgeServiceError(path === undefined ? 'CANCELLED' : 'SCOPE_DENIED')) as T;
			}
			this.windowPackages.set(id!, path);
			return { ok: true, value: { fileName: win32.basename(path) } } as T;
		}
		try {
			const request = await resolveCloudForgeRequest(method, params, {
				resolveScope: () => resolveCloudForgeWindowScope(window.openedWorkspace, configPath => this.workspacesManagementMainService.resolveLocalWorkspace(configPath)),
				pickParentFolder: () => this.pickParentFolder(window.win ?? undefined),
				...(this.defaultProjectsFolder ? { defaultProjectsFolder: this.defaultProjectsFolder } : {}),
				pickAdoptFolder: () => this.pickAdoptFolder(window.win ?? undefined),
				pickSchemaFile: () => this.pickSchemaFile(window.win ?? undefined),
				pickMirrorArchive: () => this.pickMirrorArchive(window.win ?? undefined),
				pickExportDestination: () => this.pickExportDestination(window.win ?? undefined),
				pickTemplatePackage: () => this.pickTemplatePackage(window.win ?? undefined),
				pickPackageDestination: name => this.pickPackageDestination(name, window.win ?? undefined),
				chosenPackage: () => this.windowPackages.get(id!),
				pickStudyDocument: () => this.pickStudyDocument(window.win ?? undefined)
			});
			if (request.kind === 'failure') {
				return safeFailure(new CloudForgeServiceError(request.code)) as T;
			}
			const timeoutMs = method === 'installGit'
				? installGitTimeoutMs
				: method === 'saveProjectPackage' || method === 'openProjectPackage'
					? projectPackageTimeoutMs
				: method === 'runEnginePlan'
					? enginePlanTimeoutMs
					: method === 'prepareDeployment' || method === 'checkCloudDrift'
						? prepareDeploymentTimeoutMs
						: method === 'startDeployment'
							? startDeploymentTimeoutMs
							: method === 'generateCloudImport'
								? cloudImportTimeoutMs
								: method === 'listCloudResources'
									? cloudInventoryTimeoutMs
							: method === 'checkCloudLimits'
								? cloudLimitsTimeoutMs
					: method === 'runEngineInitOffline' || method === 'runEngineInit'
						? engineInitOfflineTimeoutMs
						: method === 'extractProviderSchemaFromMirror'
							? extractMirrorSchemaTimeoutMs
							: method === 'importMirrorPackage' || method === 'verifyMirrorIntegrity'
								? importMirrorPackageTimeoutMs
								: method === 'downloadProviderPackage'
									? downloadProviderPackageTimeoutMs
									: method === 'refreshTemplateCatalogue'
										? refreshTemplateCatalogueTimeoutMs
										: method === 'downloadOnlineTemplatePackage'
											? downloadOnlineTemplatePackageTimeoutMs
											: undefined;
			let value = await service.call(method, request.params, timeoutMs);
			if (method === 'createProject' || method === 'recoverLostProject') {
				value = completeCreateProject(value, request.params.parentPath);
			} else if (method === 'openProjectPackage' && isRecord(value)) {
				value = { ...value, ...completeCreateProject(value, request.params.parentPath) };
			} else if (method === 'saveProjectPackage' && isRecord(value)) {
				value = { ...value, file: URI.file(request.params.destinationPath as string).toString() };
			} else if (method === 'adoptProject' && typeof request.params.projectPath === 'string' && isRecord(value)) {
				const workspaceFile = isPathComponent(value.workspaceFileName) && hasWorkspaceFileExtension(value.workspaceFileName)
					? URI.file(join(request.params.projectPath, value.workspaceFileName)).toString()
					: undefined;
				value = {
					...value,
					projectFolderUri: URI.file(request.params.projectPath).toString(),
					...(workspaceFile ? { workspaceFile } : {})
				};
			} else if (method === 'issueMcpGrant') {
				value = completeIssueMcpGrant(value, this.appRoot);
			} else if (method === 'prepareDeployment') {
				value = this.holdDeploymentToken(id!, request.params, value);
			}
			this.syncWindowProjectContext(id!, method, value, params);
			const result: CloudForgeCallSuccess = { ok: true, value };
			return result as T;
		} catch (error) {
			return safeFailure(error) as T;
		}
	}

	listen<T>(_ctx: string, _event: string): Event<T> {
		return Event.None;
	}

	dispose(): void {
		void this.stop();
	}

	async stop(): Promise<void> {
		if (this.stopped) {
			return;
		}
		this.stopped = true;
		this.openListener.dispose();
		this.destroyListener.dispose();
		this.pendingDeployments.clear();
		this.windowScopes.clear();
		this.windowBatchScopes.clear();
		this.windowWorkspaceIds.clear();
		this.windowRepositories.clear();
		this.windowPackages.clear();
		this.windowMetadata.clear();
		const services = [...this.services.values()];
		this.services.clear();
		const coordinator = this.coordinator;
		this.coordinator = undefined;
		const coordinatorStart = this.coordinatorStartPromise;
		this.coordinatorStartPromise = undefined;
		await Promise.all([
			...services.map(service => service.stop()),
			coordinator ? this.stopCoordinator(coordinator, coordinatorStart) : Promise.resolve(),
		]);
	}

	private async ensureCoordinator(): Promise<ICloudForgeServiceConnection> {
		if (this.stopped) {
			throw new CloudForgeServiceError('SERVICE_UNAVAILABLE');
		}
		if (!this.coordinator) {
			const coordinator = this.createCoordinator(this.appRoot, this.logService);
			this.coordinator = coordinator;
			this.coordinatorStartPromise = coordinator.start();
		}
		await this.coordinatorStartPromise;
		if (this.stopped || !this.coordinator) {
			throw new CloudForgeServiceError('SERVICE_UNAVAILABLE');
		}
		return this.coordinator;
	}

	private resolveCoordinatorChildOwner(
		callingWindowId: number,
		callingWindow: Pick<ICodeWindow, 'openedWorkspace' | 'win'>,
		callingService: ICloudForgeServiceConnection,
		workspaceId: string
	): { readonly windowId: number; readonly window: Pick<ICodeWindow, 'openedWorkspace' | 'win'>; readonly service: ICloudForgeServiceConnection } | undefined {
		const callingWorkspaceId = this.windowWorkspaceIds.get(callingWindowId);
		if (callingWorkspaceId === workspaceId) {
			return { windowId: callingWindowId, window: callingWindow, service: callingService };
		}
		for (const [otherWindowId, otherWorkspaceId] of this.windowWorkspaceIds) {
			if (otherWorkspaceId !== workspaceId) {
				continue;
			}
			const otherWindow = this.windowsMainService.getWindowById(otherWindowId);
			const otherService = this.services.get(otherWindowId);
			if (otherWindow && otherService) {
				return { windowId: otherWindowId, window: otherWindow, service: otherService };
			}
		}
		if (callingWorkspaceId === undefined) {
			return { windowId: callingWindowId, window: callingWindow, service: callingService };
		}
		return undefined;
	}

	private async resolveCoordinatorArchitectureScope(
		ownerWindowId: number,
		ownerWindow: Pick<ICodeWindow, 'openedWorkspace' | 'win'>,
		ownerService: ICloudForgeServiceConnection,
		workspaceId: string,
		architectureId: string,
		expectedSourceRevision: string
	): Promise<IResolvedCoordinatorArchitectureScope> {
		const windowScope = await resolveCloudForgeWindowScope(
			ownerWindow.openedWorkspace,
			configPath => this.workspacesManagementMainService.resolveLocalWorkspace(configPath)
		);
		if (!windowScope) {
			throw new CloudForgeServiceError('INVALID_STATE');
		}
		const projectRootPath = windowScope.projectPath;
		const arch = await ownerService.call('readArchitecture', {
			workspaceId,
			architectureId,
			expectedSourceRevision,
		});
		if (!isRecord(arch)) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		if (arch.workspaceId !== undefined && arch.workspaceId !== workspaceId) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		if (arch.architectureId !== undefined && arch.architectureId !== architectureId) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		if (arch.sourceRevision !== undefined && arch.sourceRevision !== expectedSourceRevision) {
			throw new CloudForgeServiceError('STALE_SOURCE');
		}
		if (!Array.isArray(arch.sourceRoot) || arch.sourceRoot.length > 8 || !arch.sourceRoot.every(isPathComponent)) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		let baseRootPath = projectRootPath;
		if (isRecord(arch.sourceBase) && arch.sourceBase.kind === 'repository') {
			const folderIndex = isOpaqueId(arch.sourceBase.repositoryId)
				? this.windowRepositories.get(ownerWindowId)?.get(arch.sourceBase.repositoryId)
				: undefined;
			const repoFolder = folderIndex === undefined ? undefined : windowScope.workspaceFolders[folderIndex];
			if (!repoFolder || !isLocalPath(repoFolder)) {
				throw new CloudForgeServiceError('WORKSPACE_UNAVAILABLE');
			}
			baseRootPath = repoFolder;
		} else if (arch.sourceBase !== undefined && !(isRecord(arch.sourceBase) && arch.sourceBase.kind === 'project')) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		const sourceRoot = arch.sourceRoot as string[];
		const architectureRootPath = sourceRoot.length > 0 ? join(baseRootPath, ...sourceRoot) : baseRootPath;
		if (!isLocalPath(projectRootPath) || !isLocalPath(architectureRootPath)) {
			throw new CloudForgeServiceError('SCOPE_DENIED');
		}
		const metadata = this.windowMetadata.get(ownerWindowId);
		const projectName = metadata?.projectName;
		const architectureName = metadata?.architectureNames.get(architectureId) ?? safeLabel(arch.displayName, 128);
		return {
			ownerWindowId,
			projectRootPath,
			architectureRootPath,
			...(projectName ? { projectName } : {}),
			...(architectureName ? { architectureName } : {}),
		};
	}

	/** The coordinator's ids for the architectures that the window's open project has now. */
	private async deploymentArchitectureIds(windowId: number, service: ICloudForgeServiceConnection): Promise<string[]> {
		const workspaceId = this.windowWorkspaceIds.get(windowId);
		if (workspaceId === undefined) {
			return [];
		}
		const value = await service.call('identifyDeploymentArchitectures', { workspaceId });
		if (!isRecord(value) || !Array.isArray(value.architectures)) {
			throw new CloudForgeServiceError('SERVICE_ERROR');
		}
		const ids = new Set<string>();
		for (const architecture of value.architectures) {
			if (!isRecord(architecture) || !isOpaqueId(architecture.deploymentArchitectureId)) {
				throw new CloudForgeServiceError('SERVICE_ERROR');
			}
			ids.add(architecture.deploymentArchitectureId);
		}
		return [...ids];
	}

	private trackWindowBatchScope(windowId: number, scopeId: string): void {
		let scopes = this.windowBatchScopes.get(windowId);
		if (!scopes) {
			scopes = new Set<string>();
			this.windowBatchScopes.set(windowId, scopes);
		}
		scopes.add(scopeId);
	}

	private revokeWindowScopes(windowId: number): void {
		const revoked = new Set<string>();
		const scope = this.windowScopes.get(windowId);
		if (scope) {
			this.windowScopes.delete(windowId);
			revoked.add(scope.scopeId);
			void this.revokeCoordinatorScope(scope.scopeId);
		}
		const batchScopes = this.windowBatchScopes.get(windowId);
		if (batchScopes) {
			this.windowBatchScopes.delete(windowId);
			for (const scopeId of batchScopes) {
				if (!revoked.has(scopeId)) {
					revoked.add(scopeId);
					void this.revokeCoordinatorScope(scopeId);
				}
			}
		}
	}

	private async callCoordinator(
		windowId: number,
		window: Pick<ICodeWindow, 'openedWorkspace' | 'win'>,
		service: ICloudForgeServiceConnection,
		command: CloudForgeCoordinatorCommand,
		arg: unknown
	): Promise<CloudForgeCallResult> {
		const params = validateCloudForgeCoordinatorParams(command, arg);
		if (!params) {
			return safeFailure(new CloudForgeServiceError('INVALID_PARAMS'));
		}
		try {
			switch (command) {
				case 'coordinatorStartRun': {
					const resolved = await this.resolveCoordinatorArchitectureScope(
						windowId,
						window,
						service,
						params.workspaceId as string,
						params.architectureId as string,
						params.expectedSourceRevision as string
					);
					const coordinator = await this.ensureCoordinator();
					const registered = await coordinator.call('registerDeploymentScope', {
						projectRootPath: resolved.projectRootPath,
						architectureRootPath: resolved.architectureRootPath,
						expectedSourceRevision: params.expectedSourceRevision,
						...(resolved.projectName ? { projectName: resolved.projectName } : {}),
						...(resolved.architectureName ? { architectureName: resolved.architectureName } : {}),
					});
					if (!isRecord(registered) || !isOpaqueId(registered.scopeId)) {
						return safeFailure(new CloudForgeServiceError('SERVICE_ERROR'));
					}
					if (this.stopped || !this.services.has(windowId)) {
						void this.revokeCoordinatorScope(registered.scopeId);
						return safeFailure(new CloudForgeServiceError('SERVICE_UNAVAILABLE'));
					}
					const previousScope = this.windowScopes.get(windowId);
					this.windowScopes.set(windowId, {
						scopeId: registered.scopeId,
						projectRootPath: resolved.projectRootPath,
						architectureRootPath: resolved.architectureRootPath,
						expectedSourceRevision: params.expectedSourceRevision as string,
					});
					if (previousScope && previousScope.scopeId !== registered.scopeId) {
						void this.revokeCoordinatorScope(previousScope.scopeId);
					}
					const value = await coordinator.call('startDeploymentRun', {
						scopeId: registered.scopeId,
						requestKey: params.requestKey,
						expectedSourceRevision: params.expectedSourceRevision,
						...(params.engine === undefined ? {} : { engine: params.engine }),
						target: params.target,
					});
					return { ok: true, value };
				}
				case 'coordinatorStartBatch': {
					const children = params.children as IValidatedCoordinatorBatchChild[];
					const dependencies = params.dependencies as readonly { readonly childKey: string; readonly dependsOn: string }[];
					const resolvedChildren: { readonly child: IValidatedCoordinatorBatchChild; readonly scope: IResolvedCoordinatorArchitectureScope }[] = [];
					for (const child of children) {
						const owner = this.resolveCoordinatorChildOwner(windowId, window, service, child.workspaceId);
						if (!owner) {
							return safeFailure(new CloudForgeServiceError('SCOPE_DENIED'));
						}
						const scope = await this.resolveCoordinatorArchitectureScope(
							owner.windowId,
							owner.window,
							owner.service,
							child.workspaceId,
							child.architectureId,
							child.expectedSourceRevision
						);
						resolvedChildren.push({ child, scope });
					}
					const coordinator = await this.ensureCoordinator();
					const registeredScopes: { readonly ownerWindowId: number; readonly scopeId: string }[] = [];
					const wireChildren: Record<string, unknown>[] = [];
					let scopesTracked = false;
					try {
						for (const { child, scope } of resolvedChildren) {
							const registered = await coordinator.call('registerDeploymentScope', {
								projectRootPath: scope.projectRootPath,
								architectureRootPath: scope.architectureRootPath,
								expectedSourceRevision: child.expectedSourceRevision,
								...(scope.projectName ? { projectName: scope.projectName } : {}),
								...(scope.architectureName ? { architectureName: scope.architectureName } : {}),
							});
							if (!isRecord(registered) || !isOpaqueId(registered.scopeId)) {
								throw new CloudForgeServiceError('SERVICE_ERROR');
							}
							registeredScopes.push({ ownerWindowId: scope.ownerWindowId, scopeId: registered.scopeId });
							wireChildren.push({
								childKey: child.childKey,
								scopeId: registered.scopeId,
								expectedSourceRevision: child.expectedSourceRevision,
								...(child.engine === undefined ? {} : { engine: child.engine }),
								target: child.target,
							});
						}
						if (
							this.stopped ||
							!this.services.has(windowId) ||
							registeredScopes.some(entry => !this.services.has(entry.ownerWindowId))
						) {
							throw new CloudForgeServiceError('SERVICE_UNAVAILABLE');
						}
						for (const entry of registeredScopes) {
							this.trackWindowBatchScope(entry.ownerWindowId, entry.scopeId);
						}
						scopesTracked = true;
						const value = await coordinator.call('startDeploymentBatch', {
							requestKey: params.requestKey,
							children: wireChildren,
							dependencies,
						});
						return { ok: true, value };
					} catch (error) {
						const revoked = new Set<string>();
						for (const entry of registeredScopes) {
							let shouldRevoke = !scopesTracked;
							if (scopesTracked) {
								const tracked = this.windowBatchScopes.get(entry.ownerWindowId);
								if (tracked?.delete(entry.scopeId)) {
									shouldRevoke = true;
									if (tracked.size === 0) {
										this.windowBatchScopes.delete(entry.ownerWindowId);
									}
								}
							}
							if (shouldRevoke && !revoked.has(entry.scopeId)) {
								revoked.add(entry.scopeId);
								void this.revokeCoordinatorScope(entry.scopeId);
							}
						}
						return safeFailure(error);
					}
				}
				case 'coordinatorApprovePlan': {
					const coordinator = await this.ensureCoordinator();
					const fetched = await coordinator.call('getDeploymentRun', {
						runId: params.runId,
						operationLimit: 50,
					});
					if (!isRecord(fetched) || !isRecord(fetched.run)) {
						return safeFailure(new CloudForgeServiceError('SERVICE_ERROR'));
					}
					const run = fetched.run;
					if (run.status !== 'awaitingApproval' || !isRecord(run.plan) || typeof run.plan.planDigest !== 'string') {
						return safeFailure(new CloudForgeServiceError('INVALID_STATE'));
					}
					if (run.plan.planDigest !== params.planDigest) {
						return safeFailure(new CloudForgeServiceError('PLAN_MISMATCH'));
					}
					const confirmation = buildCoordinatorApprovalConfirmation(fetched);
					if (!confirmation) {
						return safeFailure(new CloudForgeServiceError('INVALID_STATE'));
					}
					if (!(await this.confirmDeployment(confirmation, window.win ?? undefined))) {
						return safeFailure(new CloudForgeServiceError('CANCELLED'));
					}
					const value = await coordinator.call('approveDeploymentPlan', {
						runId: params.runId,
						planDigest: params.planDigest,
					});
					return { ok: true, value };
				}
				case 'coordinatorListRuns': {
					// The coordinator keeps the runs of every project on this computer; a window lists only its own.
					const architectureIds = await this.deploymentArchitectureIds(windowId, service);
					if (architectureIds.length === 0) {
						return { ok: true, value: { entries: [] } };
					}
					const coordinator = await this.ensureCoordinator();
					return { ok: true, value: await coordinator.call('listDeploymentRuns', { ...params, architectureIds }) };
				}
				case 'coordinatorDeleteRuns': {
					const architectureIds = await this.deploymentArchitectureIds(windowId, service);
					const coordinator = await this.ensureCoordinator();
					return { ok: true, value: await coordinator.call('deleteDeploymentRuns', { ...params, architectureIds }) };
				}
				case 'coordinatorGetRun': {
					const coordinator = await this.ensureCoordinator();
					return { ok: true, value: await coordinator.call('getDeploymentRun', params) };
				}
				case 'coordinatorPollRun': {
					const coordinator = await this.ensureCoordinator();
					return { ok: true, value: await coordinator.call('pollDeploymentRun', params) };
				}
				case 'coordinatorCancelRun': {
					const coordinator = await this.ensureCoordinator();
					return { ok: true, value: await coordinator.call('cancelDeploymentRun', params) };
				}
			}
		} catch (error) {
			return safeFailure(error);
		}
	}

	private syncWindowProjectContext(windowId: number, method: CloudForgeServiceMethod, value: unknown, params?: Record<string, unknown>): void {
		if (
			method === 'openProject' || method === 'grantProject' || (method === 'adoptProject' && params?.pickFolder !== true) ||
			method === 'importRepository' || method === 'importArchitectureFiles' ||
			method === 'removeRepository' || method === 'createArchitecture' || method === 'renameArchitecture' || method === 'deleteArchitecture' ||
			method === 'restoreDeletedArchitecture'
		) {
			if (isRecord(value) && value.kind === 'project') {
				if (isOpaqueId(value.workspaceId)) {
					this.windowWorkspaceIds.set(windowId, value.workspaceId);
				}
				if (Array.isArray(value.repositories)) {
					const repositories = new Map<string, number>();
					for (const repository of value.repositories) {
						if (
							isRecord(repository) &&
							isOpaqueId(repository.repositoryId) &&
							repository.status === 'available' &&
							typeof repository.workspaceFolderIndex === 'number' &&
							Number.isSafeInteger(repository.workspaceFolderIndex) &&
							repository.workspaceFolderIndex >= 0
						) {
							repositories.set(repository.repositoryId, repository.workspaceFolderIndex);
						}
					}
					this.windowRepositories.set(windowId, repositories);
				}
				const projectName = safeLabel(value.displayName, 128) ?? safeLabel(value.name, 128);
				const architectureNames = new Map<string, string>();
				if (Array.isArray(value.architectures)) {
					for (const architecture of value.architectures) {
						if (isRecord(architecture) && isOpaqueId(architecture.architectureId)) {
							const label = safeLabel(architecture.displayName, 128) ?? safeLabel(architecture.name, 128);
							if (label) {
								architectureNames.set(architecture.architectureId, label);
							}
						}
					}
				}
				this.windowMetadata.set(windowId, { projectName, architectureNames });
			}
		}
		if (
			method === 'openWorkspace' || method === 'chooseTerraformRoot' ||
			method === 'selectArchitecture' || method === 'readArchitecture'
		) {
			if (isRecord(value) && isOpaqueId(value.workspaceId)) {
				this.windowWorkspaceIds.set(windowId, value.workspaceId);
			}
		}
		if (
			method === 'openProject' || method === 'grantProject' || method === 'forgetProjectAccess' ||
			method === 'openWorkspace' || method === 'chooseTerraformRoot' || method === 'selectArchitecture'
		) {
			if (method === 'forgetProjectAccess') {
				this.windowWorkspaceIds.delete(windowId);
			}
			if (method === 'forgetProjectAccess' || method === 'openWorkspace') {
				this.windowRepositories.delete(windowId);
				this.windowMetadata.delete(windowId);
			}
			this.revokeWindowScopes(windowId);
		}
	}

	private async revokeCoordinatorScope(scopeId: string): Promise<void> {
		const coordinator = this.coordinator;
		if (!coordinator || this.stopped) {
			return;
		}
		try {
			await coordinator.call('revokeDeploymentScope', { scopeId });
		} catch {
			// Best-effort revocation when a window closes or switches scope; never stops the coordinator.
		}
	}

	private async stopCoordinator(coordinator: ICloudForgeServiceConnection, startPromise: Promise<void> | undefined): Promise<void> {
		try {
			await startPromise;
			const listed = await coordinator.call('listDeploymentRuns', { limit: 50 }, coordinatorShutdownRpcTimeoutMs);
			if (isRecord(listed) && Array.isArray(listed.entries)) {
				const cancelParams: Record<string, unknown>[] = [];
				for (const entry of listed.entries) {
					if (!isRecord(entry) || typeof entry.status !== 'string') {
						continue;
					}
					if (
						(entry.type === undefined || entry.type === 'run') &&
						isOpaqueId(entry.runId) &&
						activeCoordinatorRunStatuses.has(entry.status)
					) {
						cancelParams.push({ runId: entry.runId });
					} else if (
						entry.type === 'batch' &&
						isOpaqueId(entry.batchId) &&
						activeCoordinatorBatchStatuses.has(entry.status)
					) {
						cancelParams.push({ batchId: entry.batchId });
					}
				}
				if (cancelParams.length > 0) {
					await Promise.allSettled(
						cancelParams.map(params => coordinator.call('cancelDeploymentRun', params, coordinatorShutdownRpcTimeoutMs))
					);
				}
			}
		} catch {
			// Best-effort cancellation during app shutdown; always stop the coordinator process.
		} finally {
			await coordinator.stop();
		}
	}

	/**
	 * Keeps a ready plan's one-time confirmation token in Electron main and removes it from the
	 * reply. A newer prepare in the same window replaces the older pending plan.
	 */
	private holdDeploymentToken(windowId: number, params: Record<string, unknown>, value: unknown): unknown {
		this.pendingDeployments.delete(windowId);
		if (!isRecord(value)) {
			return value;
		}
		const { confirmationToken, ...rest } = value;
		if (isRecord(rest.targetVerification) && rest.targetVerification.status === 'unresolved') {
			return rest;
		}
		if (rest.stateSummary !== undefined && isBlockedStateSummary(rest.stateSummary)) {
			return rest;
		}
		const confirmation = buildDeploymentConfirmation(rest);
		if (typeof confirmationToken === 'string' && typeof rest.deploymentId === 'string' && confirmation && typeof params.workspaceId === 'string' && typeof params.architectureId === 'string') {
			this.pendingDeployments.set(windowId, {
				deploymentId: rest.deploymentId,
				workspaceId: params.workspaceId,
				architectureId: params.architectureId,
				token: confirmationToken,
				confirmation,
			});
		}
		return rest;
	}

	private async confirmDeployment(confirmation: ICloudForgeDeploymentConfirmation, window: electron.BrowserWindow | undefined): Promise<boolean> {
		if (!this.dialogMainService.showMessageBox) {
			return false;
		}
		// Pressing the confirm button without ticking the box asks again rather than cancelling silently.
		let reminder = '';
		for (let attempt = 0; attempt < 3; attempt++) {
			const result = await this.dialogMainService.showMessageBox({
				type: 'warning',
				title: 'CloudForge',
				message: confirmation.message,
				detail: reminder + confirmation.detail,
				checkboxLabel: confirmation.checkboxLabel,
				checkboxChecked: false,
				buttons: ['Cancel', confirmation.confirmLabel],
				defaultId: 0,
				cancelId: 0,
				noLink: true,
			}, window);
			if (result.response !== 1) {
				return false;
			}
			if (result.checkboxChecked === true) {
				return true;
			}
			reminder = `Tick the box below to confirm, then press ${confirmation.confirmLabel}.\n\n`;
		}
		return false;
	}

	private async pickParentFolder(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.createProjectLocation', "Choose Where to Create the CloudForge Project"),
			buttonLabel: localize('cloudForge.createProjectHere', "Create Project Here"),
			properties: ['openDirectory', 'createDirectory']
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickAdoptFolder(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.adoptProjectLocation', "Choose Existing Terraform Folder to Set Up as CloudForge Project"),
			buttonLabel: localize('cloudForge.adoptProjectHere', "Set Up Project Here"),
			properties: ['openDirectory']
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickSchemaFile(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.pickSchemaFile', "Choose Provider Schema JSON File"),
			buttonLabel: localize('cloudForge.inspectSchema', "Inspect Schema"),
			properties: ['openFile'],
			filters: [{ name: localize('cloudForge.schemaJsonFilter', "Provider Schema JSON"), extensions: ['json'] }]
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickMirrorArchive(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.pickMirrorArchive', "Choose Provider Archive (.zip) to Import into Local Mirror"),
			buttonLabel: localize('cloudForge.importMirrorArchive', "Import Archive"),
			properties: ['openFile'],
			filters: [{ name: localize('cloudForge.providerZipFilter', "Provider Archive (.zip)"), extensions: ['zip'] }]
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickExportDestination(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.pickExportDestination', "Choose Where to Save the Portable Terraform Bundle"),
			buttonLabel: localize('cloudForge.exportHere', "Export Bundle Here"),
			properties: ['openDirectory', 'createDirectory']
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickTemplatePackage(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.pickTemplatePackage', "Choose a CloudForge Template Package (.zip)"),
			buttonLabel: localize('cloudForge.importTemplatePackage', "Import Template"),
			properties: ['openFile'],
			filters: [{ name: localize('cloudForge.templateZipFilter', "CloudForge Template Package (.zip)"), extensions: ['zip'] }]
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private async pickPackageDestination(name: string, window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showSaveDialog?.({
			title: localize('cloudForge.savePackage', "Save as Protected Package"),
			buttonLabel: localize('cloudForge.savePackageHere', "Save Package"),
			defaultPath: name + packageExtension,
			filters: [{ name: localize('cloudForge.packageFilter', "CloudForge Protected Package"), extensions: [packageExtension.slice(1)] }],
			properties: ['createDirectory', 'showOverwriteConfirmation']
		}, window);
		if (!result || result.canceled || !result.filePath) {
			return undefined;
		}
		return result.filePath.toLowerCase().endsWith(packageExtension) ? result.filePath : result.filePath + packageExtension;
	}

	private async pickPackage(near: string | undefined, window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.openPackage', "Open Protected Package"),
			buttonLabel: localize('cloudForge.openPackageButton', "Open Package"),
			...(near === undefined ? {} : { defaultPath: near }),
			filters: [{ name: localize('cloudForge.packageFilter', "CloudForge Protected Package"), extensions: [packageExtension.slice(1)] }],
			properties: ['openFile']
		}, window);
		return result.canceled || result.filePaths.length !== 1 ? undefined : result.filePaths[0];
	}

	private async pickStudyDocument(window: electron.BrowserWindow | undefined): Promise<string | undefined> {
		const result = await this.dialogMainService.showOpenDialog({
			title: localize('cloudForge.pickStudyDocument', "Choose a Document with Questions"),
			buttonLabel: localize('cloudForge.readStudyDocument', "Read Questions"),
			properties: ['openFile'],
			filters: [{ name: localize('cloudForge.studyDocumentFilter', "Questions (PDF, text, Markdown, CSV, JSON)"), extensions: ['pdf', 'txt', 'md', 'markdown', 'csv', 'json'] }]
		}, window);
		if (result.canceled || result.filePaths.length !== 1) {
			return undefined;
		}
		return result.filePaths[0];
	}

	private startWindow(windowId: number): void {
		if (this.stopped || this.services.has(windowId)) {
			return;
		}
		const service = this.createService(this.appRoot, this.logService);
		this.services.set(windowId, service);
		this.serviceStarts.set(windowId, Date.now());
		void service.start();
	}

	/**
	 * The service of a window. One that ended is replaced, so that a slow or failed start does not leave the window without
	 * a service until CloudForge is closed. The new one knows no project yet: the window opens it again.
	 */
	private liveService(windowId: number): ICloudForgeServiceConnection | undefined {
		const service = this.services.get(windowId);
		if (!service?.ended || this.stopped || Date.now() - (this.serviceStarts.get(windowId) ?? 0) < serviceRestartPauseMs) {
			return service;
		}
		this.logService.warn('[CloudForge Service] Starting again after it ended');
		this.stopWindow(windowId);
		this.startWindow(windowId);
		return this.services.get(windowId);
	}

	private stopWindow(windowId: number): void {
		this.pendingDeployments.delete(windowId);
		this.windowWorkspaceIds.delete(windowId);
		this.windowRepositories.delete(windowId);
		this.windowPackages.delete(windowId);
		this.windowMetadata.delete(windowId);
		this.revokeWindowScopes(windowId);
		const service = this.services.get(windowId);
		if (!service) {
			return;
		}
		this.services.delete(windowId);
		void service.stop();
	}
}
