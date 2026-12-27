/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../base/common/network.js';
import { dirname } from '../../base/common/resources.js';
import { URI } from '../../base/common/uri.js';
import { Range } from '../../editor/common/core/range.js';
import { localize } from '../../nls.js';
import { MenuId, MenuRegistry } from '../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../platform/commands/common/commands.js';
import { ContextKeyExpr } from '../../platform/contextkey/common/contextkey.js';
import { IFileDialogService } from '../../platform/dialogs/common/dialogs.js';
import type { ServicesAccessor } from '../../platform/instantiation/common/instantiation.js';
import { IMainProcessService } from '../../platform/ipc/common/mainProcessService.js';
import { IWorkspaceContextService } from '../../platform/workspace/common/workspace.js';
import { IEditorService } from '../services/editor/common/editorService.js';
import { ITextFileService } from '../services/textfile/common/textfiles.js';
import { isOptionalSourcePosition } from './cloudForgeSourcePosition.js';

interface CloudForgeCallSuccess {
	readonly ok: true;
	readonly value: unknown;
}

interface CloudForgeCallFailure {
	readonly ok: false;
	readonly error: { readonly code: string; readonly message: string };
}

type CloudForgeCallResult = CloudForgeCallSuccess | CloudForgeCallFailure;
type CloudForgeServiceMethod =
	| 'chooseTerraformRoot' | 'selectArchitecture' | 'readArchitecture'
	| 'startValidationRun' | 'pollValidationRun' | 'cancelValidationRun'
	| 'previewDraftSave' | 'applyDraftSave' | 'previewFocusedSave' | 'applyFocusedSave' | 'studioInput' | 'readResourceValues' | 'projectEphemeralSnapshot'
	| 'previewFocusedSaveBatch' | 'applyFocusedSaveBatch' | 'previewBlockMoves'
	| 'summarizeState' | 'checkCredentialSafety' | 'listCloudConnections' | 'setCloudConnection' | 'storeCloudKey' | 'removeCloudConnection' | 'checkCloudSignIn' | 'listCloudAccounts' | 'listLiveCloudRegions' | 'listCloudIdentities'
	| 'listProjectSecrets' | 'saveProjectSecret' | 'deleteProjectSecret' | 'generateProjectSecret' | 'copyProjectSecret' | 'createSshKey' | 'saveSshKeyFile'
	| 'inspectDependencies' | 'readModule' | 'auditExportReadiness' | 'exportPortableBundle' | 'previewProviderUpgrade' | 'applyProviderUpgrade' | 'recoverUpgradeJournal' | 'runEngineValidate' | 'runEnginePlan' | 'runEngineFmt'
	| 'listAzureVmSizes' | 'listAzureAksVersions' | 'listAzureDiskSkus' | 'listAzureVmImages' | 'listAwsInstanceTypes' | 'listAwsEksVersions' | 'listGcpMachineTypes' | 'listGcpGkeVersions'
	| 'listAzurePostgresSkus' | 'listAwsRdsOfferings' | 'listGcpSqlTiers' | 'listAzureStorageSkus' | 'listAwsAvailabilityZones' | 'listGcpZones'
	| 'prepareCloudTerminal' | 'listAzureComputeQuotas' | 'listAwsComputeQuotas' | 'listGcpComputeQuotas' | 'listAzureResourceGroups' | 'listAzureExistingResources' | 'listCloudResources' | 'generateCloudImport' | 'checkCloudLimits' | 'listAwsVpcs' | 'listGcpNetworks'
	| 'listAzureKeyVaults' | 'listAzureKeyVaultSecrets' | 'listAwsSecrets' | 'listGcpSecrets'
	| 'prepareDeployment' | 'startDeployment' | 'pollDeployment' | 'checkCloudDrift'
	| 'checkOfflineMirrorReadiness' | 'runEngineInit' | 'runEngineInitOffline'
	| 'getLearningRecord' | 'saveLearningRecord' | 'submitProposal' | 'reviewProposal' | 'issueMcpGrant' | 'readLiveAgents' | 'answerLiveCanvas' | 'checkTemplateCompatibility'
	| 'agentArchitectureBrief' | 'agentReadResource' | 'agentReadFile' | 'agentVerifyChangeSet'
	| 'listRecoverySnapshots' | 'previewRestoreSnapshot' | 'applyRestoreSnapshot'
	| 'getArchitectureHistory' | 'getHistoryRevision' | 'readHistoryFile' | 'readHistoryCanvas' | 'compareHistoryRevisions' | 'recordHistoryRevision' | 'nameHistoryRevision' | 'planHistoryRestore' | 'applyHistoryRestore' | 'recoverHistoryRestore' | 'verifyArchitectureHistory' | 'planHistoryCleanup' | 'applyHistoryCleanup';
type CloudForgeCatalogueMethod = 'inspectCatalogueSchemaFile' | 'importCatalogueSnapshot' | 'listCatalogueSnapshots' | 'listCatalogueTypes' | 'getResourceFormSchema' | 'getCatalogueCoverage' | 'renderResourceDraft' | 'listCloudRegions' | 'diffCatalogueSnapshots' | 'detectEngines' | 'listMirrorPackages' | 'extractProviderSchemaFromMirror' | 'importMirrorPackage' | 'listProviderVersions' | 'downloadProviderPackage' | 'evictMirrorPackage' | 'verifyMirrorIntegrity' | 'planMirrorCleanup' | 'selectTerraformSkills' | 'listBuiltinSkills' | 'getTopologyBlueprint' | 'agentDescribeSchema' | 'agentSearchTypes' | 'listMcpGrants' | 'revokeMcpGrant' | 'setMcpGrantLive' | 'renewMcpGrant' | 'searchKnowledge' | 'recallLibrary' | 'study' | 'importStudyDocument' | 'listTemplates' | 'getTemplateDetails' | 'listTemplateSources' | 'templateStorePath' | 'importTemplatePackageFile' | 'removeCachedTemplate' | 'saveLocalTemplate' | 'exportTemplatePackage' | 'refreshTemplateCatalogue' | 'listOnlineTemplatePackages' | 'downloadOnlineTemplatePackage' | 'removeOnlineTemplatePackage';
type CloudForgeProjectMethod = 'previewProjectPackage' | 'saveProjectPackage' | 'chooseProjectPackage' | 'openProjectPackage' | 'listLostProjects' | 'recoverLostProject' | 'createProject' | 'adoptProject' | 'openProject' | 'grantProject' | 'forgetProjectAccess' | 'createWorkspaceFile' | 'inspectRepository' | 'importRepository' | 'importArchitectureFiles' | 'removeRepository' | 'createArchitecture' | 'renameArchitecture' | 'deleteArchitecture' | 'summarizeArchitectures' | 'readProjectGraph' | 'installGit' | 'previewArchitectureDelete' | 'listDeletedArchitectures' | 'restoreDeletedArchitecture' | 'discardDeletedArchitecture' | 'previewProjectDelete' | 'purgeProjectData';
type CloudForgeCoordinatorMethod = 'coordinatorStartRun' | 'coordinatorStartBatch' | 'coordinatorApprovePlan' | 'coordinatorListRuns' | 'coordinatorGetRun' | 'coordinatorPollRun' | 'coordinatorCancelRun' | 'coordinatorDeleteRuns';

const coordinatorMethods: ReadonlySet<string> = new Set<CloudForgeCoordinatorMethod>([
	'coordinatorStartRun', 'coordinatorStartBatch', 'coordinatorApprovePlan',
	'coordinatorListRuns', 'coordinatorGetRun', 'coordinatorPollRun', 'coordinatorCancelRun', 'coordinatorDeleteRuns'
]);

const catalogueMethods: ReadonlySet<string> = new Set<CloudForgeCatalogueMethod>([
	'inspectCatalogueSchemaFile', 'importCatalogueSnapshot', 'listCatalogueSnapshots', 'listCatalogueTypes', 'getResourceFormSchema', 'getCatalogueCoverage', 'renderResourceDraft', 'listCloudRegions', 'diffCatalogueSnapshots', 'detectEngines', 'listMirrorPackages', 'extractProviderSchemaFromMirror', 'importMirrorPackage', 'listProviderVersions', 'downloadProviderPackage', 'evictMirrorPackage', 'verifyMirrorIntegrity', 'planMirrorCleanup',
	'selectTerraformSkills', 'listBuiltinSkills', 'getTopologyBlueprint', 'agentDescribeSchema', 'agentSearchTypes', 'listMcpGrants', 'revokeMcpGrant', 'setMcpGrantLive', 'renewMcpGrant', 'searchKnowledge', 'recallLibrary', 'study', 'importStudyDocument',
	'listTemplates', 'getTemplateDetails', 'listTemplateSources', 'templateStorePath', 'importTemplatePackageFile', 'removeCachedTemplate', 'saveLocalTemplate', 'exportTemplatePackage',
	'refreshTemplateCatalogue', 'listOnlineTemplatePackages', 'downloadOnlineTemplatePackage', 'removeOnlineTemplatePackage'
]);

/**
 * Stage 2 project methods. Electron main validates their parameters and fills every path
 * (project folder, workspace folders, repository folder, parent of a new project); this bridge
 * only forwards them and tracks the resulting grant.
 */
const projectMethods: ReadonlySet<string> = new Set<CloudForgeProjectMethod>([
	'previewProjectPackage', 'saveProjectPackage', 'chooseProjectPackage', 'openProjectPackage',
	'listLostProjects', 'recoverLostProject', 'createProject', 'adoptProject', 'openProject', 'grantProject', 'forgetProjectAccess', 'createWorkspaceFile',
	'inspectRepository', 'importRepository', 'importArchitectureFiles', 'removeRepository', 'createArchitecture', 'renameArchitecture', 'deleteArchitecture', 'summarizeArchitectures', 'readProjectGraph', 'installGit',
	'previewArchitectureDelete', 'listDeletedArchitectures', 'restoreDeletedArchitecture', 'discardDeletedArchitecture', 'previewProjectDelete', 'purgeProjectData'
]);
const scopedProjectMethods: ReadonlySet<string> = new Set<CloudForgeProjectMethod>(['previewProjectPackage', 'saveProjectPackage', 'createWorkspaceFile', 'inspectRepository', 'importRepository', 'importArchitectureFiles', 'removeRepository', 'createArchitecture', 'renameArchitecture', 'deleteArchitecture', 'summarizeArchitectures', 'readProjectGraph', 'previewArchitectureDelete', 'listDeletedArchitectures', 'restoreDeletedArchitecture', 'discardDeletedArchitecture', 'previewProjectDelete', 'purgeProjectData']);

interface WorkspaceChoice {
	readonly workspaceId: string;
	readonly kind: 'project' | 'terraform';
	readonly selectionRequired: boolean;
	readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[];
	readonly terraformRoots: readonly { readonly candidateId: string; readonly displayName: string }[];
}

let activeRoot: URI | undefined;
let activeWorkspaceId: string | undefined;
let activeArchitectureId: string | undefined;
let architectureIds = new Set<string>();
let terraformCandidateIds = new Set<string>();
/** For a Stage 2 project grant: each available repository's index in the window's folders. */
let repositoryFolders = new Map<string, number>();

function clearActiveGrant(): void {
	activeRoot = undefined;
	activeWorkspaceId = undefined;
	activeArchitectureId = undefined;
	architectureIds = new Set();
	terraformCandidateIds = new Set();
	repositoryFolders = new Map();
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOpaqueId(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}

function isSourceSegment(segment: unknown): segment is string {
	return typeof segment === 'string' && segment.length > 0 && segment.length <= 255 && segment.trim() === segment && !segment.endsWith('.') && !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(segment);
}

function failure(code: string, message: string): CloudForgeCallFailure {
	return { ok: false, error: { code, message } };
}

function isSuccess(value: CloudForgeCallResult): value is CloudForgeCallSuccess {
	return isRecord(value) && value.ok === true && 'value' in value;
}

function readWorkspaceChoice(value: unknown): WorkspaceChoice | undefined {
	if (!isRecord(value) || !isOpaqueId(value.workspaceId) || (value.kind !== 'project' && value.kind !== 'terraform') || typeof value.selectionRequired !== 'boolean' || !Array.isArray(value.architectures) || value.architectures.length > 256) {
		return undefined;
	}
	const architectures: { architectureId: string; displayName: string }[] = [];
	for (const item of value.architectures) {
		if (!isRecord(item) || !isOpaqueId(item.architectureId) || typeof item.displayName !== 'string' || item.displayName.length > 256) {
			return undefined;
		}
		architectures.push({ architectureId: item.architectureId, displayName: item.displayName });
	}
	const terraformRoots: { candidateId: string; displayName: string }[] = [];
	if (value.terraformRoots !== undefined) {
		if (!Array.isArray(value.terraformRoots) || value.terraformRoots.length > 64) {
			return undefined;
		}
		for (const item of value.terraformRoots) {
			if (!isRecord(item) || !isOpaqueId(item.candidateId) || typeof item.displayName !== 'string' || item.displayName.length > 256) {
				return undefined;
			}
			terraformRoots.push({ candidateId: item.candidateId, displayName: item.displayName });
		}
	}
	return {
		workspaceId: value.workspaceId,
		kind: value.kind,
		selectionRequired: value.selectionRequired,
		architectures,
		terraformRoots
	};
}

function serviceChannel(accessor: ServicesAccessor) {
	return accessor.get(IMainProcessService).getChannel('cloudforge');
}

/** The project folder: the folder of the window's workspace file, or its single folder. */
function projectFolder(workspaceContext: IWorkspaceContextService): URI | undefined {
	const workspace = workspaceContext.getWorkspace();
	if (workspace.configuration?.scheme === Schemas.file) {
		return dirname(workspace.configuration);
	}
	return workspace.folders.length === 1 && workspace.folders[0].uri.scheme === Schemas.file ? workspace.folders[0].uri : undefined;
}

/** Records a project result (open, grant, import, remove) as the window's active grant. */
function applyProjectResult(workspaceContext: IWorkspaceContextService, value: unknown): boolean {
	if (!isRecord(value) || value.kind !== 'project' || !isOpaqueId(value.workspaceId) || !Array.isArray(value.architectures) || value.architectures.length > 1024 || !Array.isArray(value.repositories) || value.repositories.length > 1024) {
		return false;
	}
	const folders = new Map<string, number>();
	for (const repository of value.repositories) {
		if (!isRecord(repository) || !isOpaqueId(repository.repositoryId)) {
			return false;
		}
		const index = repository.workspaceFolderIndex;
		if (repository.status === 'available' && typeof index === 'number' && Number.isSafeInteger(index) && index >= 0) {
			folders.set(repository.repositoryId, index);
		}
	}
	const ids = new Set<string>();
	for (const architecture of value.architectures) {
		if (!isRecord(architecture) || !isOpaqueId(architecture.architectureId)) {
			return false;
		}
		ids.add(architecture.architectureId);
	}
	const root = projectFolder(workspaceContext);
	if (!root) {
		return false;
	}
	if (activeWorkspaceId !== value.workspaceId || (activeArchitectureId !== undefined && !ids.has(activeArchitectureId))) {
		activeArchitectureId = undefined;
	}
	activeRoot = root;
	activeWorkspaceId = value.workspaceId;
	architectureIds = ids;
	terraformCandidateIds = new Set();
	repositoryFolders = folders;
	return true;
}

async function callProjectMethod(accessor: ServicesAccessor, method: CloudForgeProjectMethod, params: Record<string, unknown>): Promise<CloudForgeCallResult> {
	if (scopedProjectMethods.has(method) && (!isOpaqueId(params.workspaceId) || params.workspaceId !== activeWorkspaceId)) {
		return failure('SCOPE_DENIED', 'The requested CloudForge project is not active in this window.');
	}
	// The accessor is valid only until the first await: take the services now.
	const channel = serviceChannel(accessor);
	const workspaceContext = accessor.get(IWorkspaceContextService);
	if (method === 'openProject' || method === 'grantProject' || (method === 'adoptProject' && params.pickFolder !== true)) {
		// Opening a project revokes the previous grant, as the service does.
		clearActiveGrant();
	}
	let result: CloudForgeCallResult;
	try {
		result = await channel.call<CloudForgeCallResult>(method, params);
	} catch {
		return failure('SERVICE_UNAVAILABLE', 'The CloudForge service is unavailable.');
	}
	if (!isSuccess(result)) {
		return result;
	}
	switch (method) {
		case 'adoptProject':
			if (params.pickFolder !== true && isRecord(result.value) && result.value.kind === 'project') {
				if (!applyProjectResult(workspaceContext, result.value)) {
					clearActiveGrant();
					return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid project.');
				}
			}
			break;
		case 'openProject':
		case 'grantProject':
		case 'importRepository':
		case 'importArchitectureFiles':
		case 'removeRepository':
		case 'createArchitecture':
		case 'renameArchitecture':
		case 'deleteArchitecture':
		case 'restoreDeletedArchitecture':
			if (!applyProjectResult(workspaceContext, result.value)) {
				clearActiveGrant();
				return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid project.');
			}
			break;
		case 'forgetProjectAccess':
			clearActiveGrant();
			break;
	}
	return result;
}

CommandsRegistry.registerCommand('_cloudforge.openWorkspace', async accessor => {
	const channel = serviceChannel(accessor);
	const folders = await accessor.get(IFileDialogService).showOpenDialog({
		title: localize('cloudForge.pickWorkspace', 'Open a CloudForge Workspace'),
		openLabel: localize('cloudForge.openFolder', 'Open Folder'),
		canSelectFiles: false,
		canSelectFolders: true,
		canSelectMany: false,
		availableFileSystems: [Schemas.file]
	});
	const root = folders?.[0];
	if (!root) {
		return { cancelled: true };
	}
	if (root.scheme !== Schemas.file) {
		return { cancelled: false, result: failure('WORKSPACE_UNAVAILABLE', 'Choose a local folder.') };
	}

	clearActiveGrant();

	let result: CloudForgeCallResult;
	try {
		result = await channel.call<CloudForgeCallResult>('openWorkspace', { rootPath: root.fsPath });
	} catch {
		return { cancelled: false, result: failure('SERVICE_UNAVAILABLE', 'The CloudForge service is unavailable.') };
	}
	if (!isSuccess(result)) {
		return { cancelled: false, result };
	}
	const choice = readWorkspaceChoice(result.value);
	if (!choice) {
		return { cancelled: false, result: failure('SERVICE_ERROR', 'The CloudForge service returned an invalid workspace.') };
	}

	activeRoot = root;
	activeWorkspaceId = choice.workspaceId;
	architectureIds = new Set(choice.architectures.map(architecture => architecture.architectureId));
	terraformCandidateIds = new Set(choice.terraformRoots.map(candidate => candidate.candidateId));
	if (choice.kind === 'terraform' && !choice.selectionRequired && choice.architectures.length === 1) {
		activeArchitectureId = choice.architectures[0].architectureId;
	}
	return { cancelled: false, result };
});

CommandsRegistry.registerCommand('_cloudforge.callService', async (accessor, method: unknown, params: unknown): Promise<CloudForgeCallResult> => {
	if (typeof method === 'string' && coordinatorMethods.has(method)) {
		if (!isRecord(params)) {
			return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
		}
		if (method === 'coordinatorStartRun') {
			if (
				!isOpaqueId(params.workspaceId) || params.workspaceId !== activeWorkspaceId ||
				!isOpaqueId(params.architectureId) || params.architectureId !== activeArchitectureId ||
				typeof params.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(params.expectedSourceRevision)
			) {
				return failure('SCOPE_DENIED', 'The requested architecture is not active in this window.');
			}
		} else if (method === 'coordinatorStartBatch') {
			if (!Array.isArray(params.children) || params.children.length === 0 || params.children.length > 32) {
				return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
			}
		} else if (method === 'coordinatorApprovePlan') {
			if (!isOpaqueId(params.runId)) {
				return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
			}
		} else if (method === 'coordinatorGetRun' || method === 'coordinatorPollRun' || method === 'coordinatorCancelRun') {
			const hasRunId = params.runId !== undefined;
			const hasBatchId = params.batchId !== undefined;
			if (hasRunId === hasBatchId || (hasRunId ? !isOpaqueId(params.runId) : !isOpaqueId(params.batchId))) {
				return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
			}
		}
		try {
			return await serviceChannel(accessor).call<CloudForgeCallResult>(method, params);
		} catch {
			return failure('SERVICE_UNAVAILABLE', 'The CloudForge service is unavailable.');
		}
	}
	if (typeof method === 'string' && projectMethods.has(method)) {
		return isRecord(params)
			? callProjectMethod(accessor, method as CloudForgeProjectMethod, params)
			: failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
	}
	if (typeof method === 'string' && catalogueMethods.has(method)) {
		if (!isRecord(params)) {
			return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
		}
		if ((method === 'diffCatalogueSnapshots' || method === 'planMirrorCleanup' || method === 'listMcpGrants') && (params.workspaceId !== undefined || params.architectureId !== undefined)) {
			if (!isOpaqueId(params.workspaceId) || params.workspaceId !== activeWorkspaceId || !isOpaqueId(params.architectureId) || params.architectureId !== activeArchitectureId) {
				return failure('SCOPE_DENIED', 'The requested architecture is not active in this window.');
			}
		}
		try {
			return await serviceChannel(accessor).call<CloudForgeCallResult>(method, params);
		} catch {
			return failure('SERVICE_UNAVAILABLE', 'The CloudForge service is unavailable.');
		}
	}
	if (
		method !== 'chooseTerraformRoot' && method !== 'selectArchitecture' && method !== 'readArchitecture' &&
		method !== 'startValidationRun' && method !== 'pollValidationRun' && method !== 'cancelValidationRun' &&
		method !== 'previewDraftSave' && method !== 'applyDraftSave' && method !== 'previewFocusedSave' && method !== 'applyFocusedSave' &&
		method !== 'previewFocusedSaveBatch' && method !== 'applyFocusedSaveBatch' && method !== 'previewBlockMoves' &&
		method !== 'summarizeState' && method !== 'checkCredentialSafety' && method !== 'listCloudConnections' && method !== 'setCloudConnection' && method !== 'storeCloudKey' && method !== 'removeCloudConnection' && method !== 'checkCloudSignIn' && method !== 'listCloudAccounts' && method !== 'listLiveCloudRegions' && method !== 'listCloudIdentities' &&
		method !== 'listProjectSecrets' && method !== 'saveProjectSecret' && method !== 'deleteProjectSecret' && method !== 'generateProjectSecret' && method !== 'copyProjectSecret' && method !== 'createSshKey' && method !== 'saveSshKeyFile' &&
		method !== 'inspectDependencies' && method !== 'studioInput' && method !== 'readResourceValues' && method !== 'projectEphemeralSnapshot' &&
		method !== 'listAzureVmSizes' && method !== 'listAzureAksVersions' && method !== 'listAzureDiskSkus' && method !== 'listAzureVmImages' &&
		method !== 'listAwsInstanceTypes' && method !== 'listAwsEksVersions' && method !== 'listGcpMachineTypes' && method !== 'listGcpGkeVersions' &&
		method !== 'listAzurePostgresSkus' && method !== 'listAwsRdsOfferings' && method !== 'listGcpSqlTiers' &&
		method !== 'listAzureStorageSkus' && method !== 'listAwsAvailabilityZones' && method !== 'listGcpZones' &&
		method !== 'prepareCloudTerminal' && method !== 'listAzureComputeQuotas' && method !== 'listAwsComputeQuotas' && method !== 'listGcpComputeQuotas' &&
		method !== 'listAzureResourceGroups' && method !== 'listAzureExistingResources' && method !== 'listCloudResources' && method !== 'generateCloudImport' && method !== 'checkCloudLimits' && method !== 'listAwsVpcs' && method !== 'listGcpNetworks' &&
		method !== 'listAzureKeyVaults' && method !== 'listAzureKeyVaultSecrets' && method !== 'listAwsSecrets' && method !== 'listGcpSecrets' &&
		method !== 'readModule' && method !== 'auditExportReadiness' && method !== 'exportPortableBundle' &&
		method !== 'previewProviderUpgrade' && method !== 'applyProviderUpgrade' && method !== 'recoverUpgradeJournal' &&
		method !== 'runEngineValidate' &&
		method !== 'runEnginePlan' && method !== 'runEngineFmt' &&
		method !== 'prepareDeployment' && method !== 'startDeployment' && method !== 'pollDeployment' && method !== 'checkCloudDrift' && method !== 'checkOfflineMirrorReadiness' && method !== 'runEngineInit' && method !== 'runEngineInitOffline' &&
		method !== 'getLearningRecord' && method !== 'saveLearningRecord' && method !== 'submitProposal' &&
		method !== 'reviewProposal' && method !== 'issueMcpGrant' && method !== 'readLiveAgents' && method !== 'answerLiveCanvas' && method !== 'checkTemplateCompatibility' &&
		method !== 'agentArchitectureBrief' && method !== 'agentReadResource' && method !== 'agentReadFile' && method !== 'agentVerifyChangeSet' &&
		method !== 'listRecoverySnapshots' && method !== 'previewRestoreSnapshot' && method !== 'applyRestoreSnapshot' &&
		method !== 'getArchitectureHistory' && method !== 'getHistoryRevision' && method !== 'readHistoryFile' && method !== 'readHistoryCanvas' && method !== 'compareHistoryRevisions' && method !== 'recordHistoryRevision' && method !== 'nameHistoryRevision' && method !== 'planHistoryRestore' && method !== 'applyHistoryRestore' && method !== 'recoverHistoryRestore' && method !== 'verifyArchitectureHistory' && method !== 'planHistoryCleanup' && method !== 'applyHistoryCleanup'
	) {
		return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
	}
	if (!isRecord(params) || !isOpaqueId(params.workspaceId) || params.workspaceId !== activeWorkspaceId) {
		return failure('SCOPE_DENIED', 'The requested CloudForge workspace is not active in this window.');
	}

	switch (method as CloudForgeServiceMethod) {
		case 'chooseTerraformRoot':
			if (!isOpaqueId(params.candidateId) || !terraformCandidateIds.has(params.candidateId)) {
				return failure('INVALID_PARAMS', 'Choose a Terraform root from the current workspace.');
			}
			break;
		case 'selectArchitecture':
			if (!isOpaqueId(params.architectureId) || !architectureIds.has(params.architectureId)) {
				return failure('INVALID_PARAMS', 'Choose an architecture from the current workspace.');
			}
			break;
		case 'readArchitecture':
		case 'startValidationRun':
		case 'inspectDependencies':
		case 'studioInput':
		case 'readResourceValues':
		case 'projectEphemeralSnapshot':
		case 'summarizeState':
		case 'listCloudResources':
		case 'checkCredentialSafety':
		case 'readModule':
		case 'auditExportReadiness':
		case 'exportPortableBundle':
		case 'previewProviderUpgrade':
		case 'recoverUpgradeJournal':
		case 'listRecoverySnapshots':
		case 'runEngineValidate':
		case 'runEnginePlan':
		case 'runEngineFmt':
		case 'checkOfflineMirrorReadiness':
		case 'runEngineInit':
		case 'runEngineInitOffline':
		case 'getLearningRecord':
		case 'saveLearningRecord':
		case 'submitProposal':
		case 'reviewProposal':
		case 'issueMcpGrant':
		case 'readLiveAgents':
		case 'answerLiveCanvas':
		case 'checkTemplateCompatibility':
		case 'agentArchitectureBrief':
		case 'agentReadResource':
		case 'agentReadFile':
		case 'agentVerifyChangeSet':
			if (!isOpaqueId(params.architectureId) || params.architectureId !== activeArchitectureId || (params.expectedSourceRevision !== undefined && (typeof params.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(params.expectedSourceRevision)))) {
				return failure('SCOPE_DENIED', 'The requested architecture is not active in this window.');
			}
			break;
		case 'previewDraftSave':
		case 'applyDraftSave':
		case 'previewFocusedSave':
		case 'applyFocusedSave':
		case 'previewFocusedSaveBatch':
		case 'applyFocusedSaveBatch':
		case 'previewBlockMoves':
		case 'applyProviderUpgrade':
		case 'previewRestoreSnapshot':
		case 'applyRestoreSnapshot':
		case 'prepareDeployment':
		case 'checkCloudDrift':
		case 'generateCloudImport':
		case 'startDeployment':
			if (!isOpaqueId(params.architectureId) || params.architectureId !== activeArchitectureId || typeof params.expectedSourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(params.expectedSourceRevision)) {
				return failure('SCOPE_DENIED', 'The requested architecture is not active in this window.');
			}
			break;
		case 'listCloudConnections':
		case 'setCloudConnection':
		case 'storeCloudKey':
		case 'removeCloudConnection':
		case 'checkCloudSignIn':
		case 'listCloudAccounts':
		case 'listCloudIdentities':
		case 'listLiveCloudRegions':
		case 'listAzureVmSizes':
		case 'listAzureAksVersions':
		case 'listAzureDiskSkus':
		case 'listAzureVmImages':
		case 'listAwsInstanceTypes':
		case 'listAwsEksVersions':
		case 'listGcpMachineTypes':
		case 'listGcpGkeVersions':
		case 'listAzurePostgresSkus':
		case 'listAwsRdsOfferings':
		case 'listGcpSqlTiers':
		case 'listAzureStorageSkus':
		case 'listAwsAvailabilityZones':
		case 'listGcpZones':
		case 'prepareCloudTerminal':
		case 'listAzureComputeQuotas':
		case 'listAwsComputeQuotas':
		case 'listGcpComputeQuotas':
		case 'listAzureResourceGroups':
		case 'listAzureExistingResources':
		case 'checkCloudLimits':
		case 'listAwsVpcs':
		case 'listGcpNetworks':
		case 'listAzureKeyVaults':
		case 'listAzureKeyVaultSecrets':
		case 'listAwsSecrets':
		case 'listGcpSecrets':
		case 'listProjectSecrets':
		case 'saveProjectSecret':
		case 'deleteProjectSecret':
		case 'generateProjectSecret':
		case 'copyProjectSecret':
		case 'createSshKey':
		case 'saveSshKeyFile':
			// Workspace-scoped (checked above); Electron main validates the provider and fields.
			break;
		case 'getArchitectureHistory':
		case 'getHistoryRevision':
		case 'readHistoryFile':
		case 'readHistoryCanvas':
		case 'compareHistoryRevisions':
		case 'recordHistoryRevision':
		case 'nameHistoryRevision':
		case 'verifyArchitectureHistory':
		case 'planHistoryCleanup':
		case 'applyHistoryCleanup':
			// Restore Center: reading, recording or cleaning up history may name any architecture of this project.
			if (!isOpaqueId(params.architectureId) || (!architectureIds.has(params.architectureId) && params.architectureId !== activeArchitectureId)) {
				return failure('SCOPE_DENIED', 'The requested architecture is not part of this project.');
			}
			break;
		case 'planHistoryRestore':
		case 'applyHistoryRestore':
		case 'recoverHistoryRestore':
			// Restores write files, so only the architecture open in this window.
			if (!isOpaqueId(params.architectureId) || params.architectureId !== activeArchitectureId) {
				return failure('SCOPE_DENIED', 'Open this architecture before restoring it.');
			}
			break;
		case 'pollDeployment':
			if (!isOpaqueId(params.deploymentId)) {
				return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
			}
			break;
		case 'pollValidationRun':
		case 'cancelValidationRun':
			if (!isOpaqueId(params.runId)) {
				return failure('INVALID_PARAMS', 'The CloudForge request is invalid.');
			}
			break;
	}

	const result = await serviceChannel(accessor).call<CloudForgeCallResult>(method, params);
	if (!isSuccess(result)) {
		return result;
	}
	if (method === 'chooseTerraformRoot') {
		const selected = readWorkspaceChoice(result.value);
		if (!selected || selected.kind !== 'terraform' || selected.architectures.length !== 1) {
			return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid Terraform root.');
		}
		activeWorkspaceId = selected.workspaceId;
		activeArchitectureId = selected.architectures[0].architectureId;
		architectureIds = new Set([activeArchitectureId]);
		terraformCandidateIds.clear();
	} else if (method === 'selectArchitecture') {
		const selected = result.value;
		if (!isRecord(selected) || selected.workspaceId !== activeWorkspaceId || !isOpaqueId(selected.architectureId) || selected.architectureId !== params.architectureId) {
			return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid architecture.');
		}
		activeArchitectureId = selected.architectureId;
	}
	return result;
});

type ArchitectureSource = { readonly graph: Record<string, unknown> & { readonly nodes: unknown[]; readonly sourceRoot: string[] }; readonly root: URI };

/**
 * Re-reads the active architecture at `sourceRevision` and resolves the folder its sources live in
 * (the project, or a linked repository's workspace folder). Shared by the source navigation commands.
 */
async function resolveArchitectureSource(accessor: ServicesAccessor, workspaceId: unknown, architectureId: unknown, sourceRevision: unknown): Promise<ArchitectureSource | CloudForgeCallFailure> {
	if (!isOpaqueId(workspaceId) || workspaceId !== activeWorkspaceId || !isOpaqueId(architectureId) || architectureId !== activeArchitectureId || typeof sourceRevision !== 'string' || !/^[0-9a-f]{64}$/.test(sourceRevision)) {
		return failure('SCOPE_DENIED', 'The requested source is not active in this window.');
	}
	const projectRoot = activeRoot;
	if (!projectRoot || projectRoot.scheme !== Schemas.file) {
		return failure('WORKSPACE_UNAVAILABLE', 'The selected workspace is not available.');
	}
	const workspaceContext = accessor.get(IWorkspaceContextService);
	const result = await serviceChannel(accessor).call<CloudForgeCallResult>('readArchitecture', {
		workspaceId,
		architectureId,
		expectedSourceRevision: sourceRevision
	});
	if (!isSuccess(result)) {
		return result;
	}
	if (projectRoot !== activeRoot || workspaceId !== activeWorkspaceId || architectureId !== activeArchitectureId) {
		return failure('SCOPE_DENIED', 'The requested source is no longer active in this window.');
	}
	const graph = result.value;
	if (!isRecord(graph) || graph.workspaceId !== workspaceId || graph.architectureId !== architectureId || graph.sourceRevision !== sourceRevision || !Array.isArray(graph.nodes)) {
		return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid graph.');
	}
	// A linked architecture's source lives in its repository's workspace folder (Stage 2).
	let root = projectRoot;
	if (isRecord(graph.sourceBase) && graph.sourceBase.kind === 'repository') {
		const index = isOpaqueId(graph.sourceBase.repositoryId) ? repositoryFolders.get(graph.sourceBase.repositoryId) : undefined;
		const folder = index === undefined ? undefined : workspaceContext.getWorkspace().folders[index];
		if (!folder || folder.uri.scheme !== Schemas.file) {
			return failure('WORKSPACE_UNAVAILABLE', 'The repository for this architecture is not open in this window.');
		}
		root = folder.uri;
	} else if (graph.sourceBase !== undefined && !(isRecord(graph.sourceBase) && graph.sourceBase.kind === 'project')) {
		return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid source location.');
	}
	if (!Array.isArray(graph.sourceRoot) || graph.sourceRoot.length > 8 || !graph.sourceRoot.every(isSourceSegment)) {
		return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid source location.');
	}
	return { graph: graph as ArchitectureSource['graph'], root };
}

function isFailure(value: ArchitectureSource | CloudForgeCallFailure): value is CloudForgeCallFailure {
	return 'ok' in value && value.ok === false;
}

CommandsRegistry.registerCommand('_cloudforge.openSource', async (accessor, workspaceId: unknown, architectureId: unknown, sourceRevision: unknown, nodeId: unknown): Promise<CloudForgeCallResult> => {
	if (!isOpaqueId(nodeId)) {
		return failure('SCOPE_DENIED', 'The requested source is not active in this window.');
	}
	const editorService = accessor.get(IEditorService);
	const textFileService = accessor.get(ITextFileService);
	const resolved = await resolveArchitectureSource(accessor, workspaceId, architectureId, sourceRevision);
	if (isFailure(resolved)) {
		return resolved;
	}
	const { graph, root } = resolved;
	const node = graph.nodes.find(candidate => isRecord(candidate) && candidate.id === nodeId);
	if (!isRecord(node) || !isRecord(node.source)) {
		return failure('UNSUPPORTED_FORMAT', 'This resource has no navigable source location.');
	}
	const source = node.source;
	if (!isSourceSegment(source.file)) {
		return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid source location.');
	}
	if (typeof source.line !== 'number' || !Number.isSafeInteger(source.line) || source.line < 1 || typeof source.column !== 'number' || !Number.isSafeInteger(source.column) || source.column < 1 || typeof source.endLine !== 'number' || !Number.isSafeInteger(source.endLine) || source.endLine < source.line || typeof source.endColumn !== 'number' || !Number.isSafeInteger(source.endColumn) || source.endColumn < 1 || (source.endLine === source.line && source.endColumn < source.column)) {
		return failure('SERVICE_ERROR', 'The CloudForge service returned an invalid source location.');
	}

	const resource = URI.joinPath(root, ...graph.sourceRoot, source.file);
	if (textFileService.isDirty(resource)) {
		return failure('DIRTY_EDITOR_BUFFER', 'The source has unsaved changes. Save it before navigating.');
	}
	await editorService.openEditor({
		resource,
		options: {
			selection: new Range(source.line, source.column, source.endLine, source.endColumn),
			pinned: true
		}
	});
	return { ok: true, value: true };
});

/**
 * Where an architecture's files are on disk, as URIs, so the extension can put the credential
 * check's findings in the Problems panel. Only single file names inside the active architecture's
 * verified root, at most 200, for the current revision. Nothing is read or opened.
 */
CommandsRegistry.registerCommand('_cloudforge.sourceFileUris', async (accessor, workspaceId: unknown, architectureId: unknown, sourceRevision: unknown, fileNames: unknown): Promise<CloudForgeCallResult> => {
	if (!Array.isArray(fileNames) || fileNames.length > 200 || !fileNames.every(isSourceSegment)) {
		return failure('SCOPE_DENIED', 'The requested source is not active in this window.');
	}
	const resolved = await resolveArchitectureSource(accessor, workspaceId, architectureId, sourceRevision);
	if (isFailure(resolved)) {
		return resolved;
	}
	const uris: Record<string, string> = {};
	for (const fileName of fileNames as string[]) {
		uris[fileName] = URI.joinPath(resolved.root, ...resolved.graph.sourceRoot, fileName).toString();
	}
	return { ok: true, value: uris };
});

/**
 * Opens a diagnostic's reported file and line (for example from `runEngineValidate`) inside the active
 * architecture's verified root. The file must be a single `.tf` / `.tf.json` name; the revision must still
 * be current, so a stale diagnostic never opens a line in changed source.
 */
CommandsRegistry.registerCommand('_cloudforge.openSourceLocation', async (accessor, workspaceId: unknown, architectureId: unknown, sourceRevision: unknown, fileName: unknown, line: unknown, column: unknown): Promise<CloudForgeCallResult> => {
	if (!isSourceSegment(fileName) || !/\.(tf|tfvars)(\.json)?$/i.test(fileName) || !isOptionalSourcePosition(line) || !isOptionalSourcePosition(column)) {
		return failure('INVALID_PARAMS', 'The requested source location is not valid.');
	}
	const editorService = accessor.get(IEditorService);
	const resolved = await resolveArchitectureSource(accessor, workspaceId, architectureId, sourceRevision);
	if (isFailure(resolved)) {
		return resolved;
	}
	const resource = URI.joinPath(resolved.root, ...resolved.graph.sourceRoot, fileName);
	const startLine = typeof line === 'number' ? line : 1;
	const startColumn = typeof column === 'number' ? column : 1;
	await editorService.openEditor({
		resource,
		options: { selection: new Range(startLine, startColumn, startLine, startColumn), pinned: true }
	});
	return { ok: true, value: true };
});

// The extension owns both commands; File is where people look for saving and opening.
MenuRegistry.appendMenuItem(MenuId.MenubarFileMenu, {
	group: '4_save',
	order: 10,
	command: {
		id: 'cloudforge.saveProtectedPackage',
		title: localize({ key: 'cloudForge.menuSavePackage', comment: ['&& denotes a mnemonic'] }, "Save Project as Protected Packa&&ge...")
	},
	when: ContextKeyExpr.has('cloudforge.projectOpen')
});
MenuRegistry.appendMenuItem(MenuId.MenubarFileMenu, {
	group: '2_open',
	order: 10,
	command: {
		id: 'cloudforge.openProtectedPackage',
		title: localize('cloudForge.menuOpenPackage', "Open Protected Package...")
	}
});
