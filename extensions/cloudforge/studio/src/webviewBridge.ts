/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Typed bridge between CloudForge Studio and the VS Code Extension Host Webview protocol
 * (`extensions/cloudforge/src/canvas/protocol.ts`).
 *
 * When running inside a VS Code Webview, `acquireVsCodeApi` is available and Studio operates
 * in hosted mode against live sanitized Rust service data. When running standalone in a browser
 * preview (`pnpm dev`), `acquireVsCodeApi` is absent and Studio stays in in-memory sample mode.
 */

import type { CanvasEditCommand } from './editCommand.ts';
import type { CloudImportAnswer, CloudImportRequest, CloudInventory, CloudName } from '../../src/canvas/cloudInventory.ts';
import type { AzureExistingResourcesPayload } from '../../src/canvas/existingCloudResources.ts';
import type { CloudDriftView, PlannedChange } from '../../src/deploy/cloudDrift.ts';
import type { CloudPageKind } from '../../src/deploy/cloudLinks.ts';
import type { ResourceDraft } from './resourceDraft.ts';
import type { HostFormSchema } from './liveSchema.ts';
import { beginWork, endWork } from './working.ts';

export interface HostNodeSummary {
	readonly id: string;
	readonly kind: string;
	readonly resourceType: string | null;
	readonly name: string;
	readonly label: string;
	readonly hasSource: boolean;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
}

export interface HostEdgeSummary {
	readonly fromId: string;
	readonly toId: string;
	readonly kind: string;
}

export interface HostDiagnosticSummary {
	readonly code: string;
	readonly severity: string;
	readonly message: string;
	/** Where the service found it: a project-relative .tf file and a 1-based line. */
	readonly source?: { readonly file: string; readonly line: number; readonly column?: number };
}

export interface HostGraphSnapshot {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly architectureName: string;
	readonly sourceRevision: string;
	readonly status: 'complete' | 'partial';
	readonly nodes: readonly HostNodeSummary[];
	readonly edges: readonly HostEdgeSummary[];
	readonly diagnostics: readonly HostDiagnosticSummary[];
}

export type StudioRestoreScope = 'full' | 'code' | 'canvas' | 'files';

export interface StudioRestorePlan {
	readonly planToken: string;
	readonly targetLabel: string;
	readonly sentence: string;
	readonly blocked: boolean;
	readonly fileOperations: readonly { name: string; op: 'create' | 'replace' | 'delete'; addedLines: number; removedLines: number }[];
	readonly resourceChanges: readonly { address: string; change: string }[];
	readonly findings: readonly { severity: string; message: string; address?: string; file?: string }[];
}

export interface HostLiveBufferFileState {
	readonly relativePath: string;
	readonly kind: 'hcl' | 'tfvars' | 'lockfile';
	readonly origin: 'ephemeralBuffer' | 'diskBaseline';
	readonly documentVersion?: number;
	readonly dirty: boolean;
	readonly parseStatus: 'valid' | 'invalid' | 'metadataOnly' | 'childModuleOnly';
	readonly projectedInRootGraph: boolean;
	readonly redacted: boolean;
}

export interface HostLiveBufferDiagnostic {
	readonly code: string;
	readonly severity: string;
	readonly message: string;
	readonly origin: 'ephemeralBuffer' | 'diskBaseline';
	readonly documentVersion?: number;
	readonly file?: string;
	readonly line?: number;
}

export interface HostLiveProjectionPayload {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly diskSourceRevision: string;
	readonly ephemeralSnapshotKey?: string;
	readonly generation: number;
	readonly status: 'saved' | 'live' | 'partial' | 'invalid' | 'stale' | 'unavailable';
	readonly incomplete: boolean;
	readonly hasDirtyBuffers: boolean;
	readonly dirtyFiles: readonly string[];
	readonly omittedFiles: readonly { readonly relativePath: string; readonly reason: string }[];
	readonly fileStates: readonly HostLiveBufferFileState[];
	readonly diagnostics: readonly HostLiveBufferDiagnostic[];
	readonly graph?: HostGraphSnapshot;
	readonly resourceValues?: unknown;
	readonly reason?: string;
}

export interface HostPoint {
	readonly x: number;
	readonly y: number;
}

export interface HostViewport {
	readonly x: number;
	readonly y: number;
	readonly zoom: number;
}

export interface HostViewState {
	readonly libraryProvider?: 'azure' | 'aws' | 'gcp';
	readonly defaultRegions?: Partial<Record<'azure' | 'aws' | 'gcp', string>>;
	readonly mode: 'visual' | 'technical';
	readonly theme: 'workbench' | 'light' | 'dark';
	readonly grid: 'lines' | 'dots' | 'none';
	readonly selectedId: string | null;
	readonly focusedWorkspaceOpen: boolean;
	readonly inspectorOpen: boolean;
	readonly listOpen: boolean;
	readonly collapsedGroups: readonly string[];
	readonly viewports: Partial<Record<'visual' | 'technical', HostViewport>>;
	readonly hiddenLayers: readonly string[];
	readonly snapToGrid: boolean;
	readonly frames: readonly unknown[];
	readonly annotations: readonly unknown[];
	/** Drawings, lines, groups and layers, whole (see boardState.ts). */
	readonly board?: unknown;
	readonly nodePositions: Partial<Record<'visual' | 'technical', Readonly<Record<string, HostPoint>>>>;
	readonly checkpoints: readonly unknown[];
	readonly sampleContext: unknown;
	/** Technical Graph presentation and graph-only pins; never merged into nodePositions. */
	readonly graph?: HostGraphViewState;
	/** Per-resource appearance and visual containment. The host keeps well-formed entries only. */
	readonly appearance?: Readonly<Record<string, HostResourceAppearance>>;
	/** Resource id → Terraform address when this state was written, so renumbered ids can be followed. */
	readonly addresses?: Readonly<Record<string, string>>;
	/** Q21: how the saved arrangement came to be; only `'template'` may be auto-repaired on reopen. */
	readonly layoutOrigin?: 'template' | 'user';
}

export interface HostResourceAppearance {
	readonly icon?: string;
	readonly iconSize?: number;
	readonly iconKind?: string;
	readonly override?: { readonly provider: 'azure' | 'aws' | 'gcp'; readonly icon: string; readonly label: string };
	readonly visualParent?: string | null;
	readonly containerSize?: { readonly width: number; readonly height: number };
	readonly containerStyle?: 'icon';
	/** The colours chosen for a container box. */
	readonly containerFill?: string;
	readonly containerBorder?: string;
	/** The page of documentation written on it. */
	readonly doc?: { readonly kind: string; readonly body: string };
	/** A name typed for the canvas only, from before the canvas showed the resource name. */
	readonly label?: string;
}

export interface HostGraphViewState {
	readonly lens: string;
	readonly layout: string;
	readonly route: string;
	readonly density: string;
	readonly overlay: string;
	readonly spacing: 'auto' | number;
	readonly height: number;
	readonly showMembership: boolean;
	readonly showInputs?: boolean;
	readonly expanded: readonly string[];
	readonly collapsed?: readonly string[];
	readonly pins: Readonly<Record<string, HostPoint>>;
	readonly network?: { readonly sizeBy: number; readonly sizeCount: string; readonly spread: number; readonly linkLength: number; readonly spacing: number; readonly clusters: string; readonly labels: string; readonly links: string };
}

export interface HostCloudRegion {
	readonly name: string;
	readonly displayName: string;
	readonly availabilityZones: readonly string[];
	readonly geography?: string;
}

export interface HostCloudRegionsPayload {
	readonly discovery?: 'loading' | 'ok' | 'failed' | 'credentials' | 'signInRequired' | 'unlinked' | 'changed' | 'timedOut';
	readonly provider: 'azure' | 'aws' | 'google';
	readonly source: 'authenticatedScopeApi' | 'bundledPublicFallback';
	readonly refreshedAt: string;
	readonly stale: boolean;
	readonly isFallback: boolean;
	readonly regions: readonly HostCloudRegion[];
}

export interface HostAzureVmSkuInfo {
	readonly name: string;
	readonly family?: string;
	readonly tier?: string;
	readonly vCpus?: number;
	readonly memoryGb?: number;
	readonly zones: readonly string[];
	readonly restricted: boolean;
	readonly restrictedZones?: readonly string[];
	readonly restrictionReason?: string;
}

export type HostAzureVmSizesStatus = 'ok' | 'cliMissing' | 'notSignedIn' | 'noAccess' | 'timedOut' | 'failed';

export interface HostAzureVmSizesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly skus: readonly HostAzureVmSkuInfo[];
	readonly truncated: boolean;
}

export interface HostAzureVmSkuPrice {
	readonly sku: string;
	/** Hourly list rate, decimal string. */
	readonly linuxHourly?: string;
	readonly windowsHourly?: string;
}

/** Azure Retail Prices (pay-as-you-go list rates) for VM sizes in one region. Not a bill. */
export interface HostAzureVmPricesPayload {
	readonly status: 'ok' | 'partial' | 'unavailable' | 'disabled';
	readonly detail?: string;
	readonly location: string;
	readonly currency: string;
	readonly retrievedAt: string;
	readonly effectiveFrom?: string;
	readonly source: string;
	readonly prices: readonly HostAzureVmSkuPrice[];
}

export interface HostAzureAksVersionInfo {
	readonly version: string;
	readonly isDefault: boolean;
	readonly isPreview: boolean;
	readonly isLts: boolean;
}

export interface HostAzureAksVersionsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly versions: readonly HostAzureAksVersionInfo[];
	readonly truncated: boolean;
}

export interface HostAzureDiskSkuInfo {
	readonly name: string;
	readonly tier?: string;
	readonly zones: readonly string[];
	readonly restricted: boolean;
	readonly restrictionReason?: string;
}

export interface HostAzureDiskSkusPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly skus: readonly HostAzureDiskSkuInfo[];
	readonly truncated: boolean;
}

export interface HostAzureVmImageInfo {
	readonly alias?: string;
	readonly publisher: string;
	readonly offer: string;
	readonly sku: string;
	readonly version: string;
}

export interface HostAzureVmImagesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly images: readonly HostAzureVmImageInfo[];
	readonly truncated: boolean;
}

export interface HostAwsInstanceTypeInfo {
	readonly name: string;
	readonly family?: string;
	readonly zones: readonly string[];
}

export interface HostAwsInstanceTypesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly instanceTypes: readonly HostAwsInstanceTypeInfo[];
	readonly truncated: boolean;
}

export interface HostAwsEksVersionInfo {
	readonly version: string;
	readonly status?: string;
	readonly isDefault: boolean;
	readonly defaultPlatformVersion?: string;
}

export interface HostAwsEksVersionsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly versions: readonly HostAwsEksVersionInfo[];
	readonly truncated: boolean;
}

export interface HostGcpMachineTypeInfo {
	readonly name: string;
	readonly guestCpus?: number;
	readonly memoryMb?: number;
	readonly isSharedCpu: boolean;
	readonly description?: string;
}

export interface HostGcpMachineTypesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly machineTypes: readonly HostGcpMachineTypeInfo[];
	readonly truncated: boolean;
}

export interface HostGcpGkeVersionInfo {
	readonly version: string;
	readonly isDefault: boolean;
	readonly channel?: string;
}

export interface HostGcpGkeVersionsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly versions: readonly HostGcpGkeVersionInfo[];
	readonly truncated: boolean;
}

export interface HostAzurePostgresSkuInfo {
	readonly skuName: string;
	readonly tier: string;
	readonly vCores?: number;
	readonly memoryGb?: number;
	readonly zones: readonly string[];
	readonly zoneRedundantHa: boolean;
}

export interface HostAzurePostgresSkusPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly skus: readonly HostAzurePostgresSkuInfo[];
	readonly versions: readonly string[];
	readonly truncated: boolean;
}

export interface HostAwsRdsInstanceClassInfo {
	readonly name: string;
	readonly multiAz: boolean;
}

export interface HostAwsRdsOfferingsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly region: string;
	readonly engine: string;
	readonly refreshedAt: string;
	readonly instanceClasses: readonly HostAwsRdsInstanceClassInfo[];
	readonly versions: readonly string[];
	readonly truncated: boolean;
}

export interface HostGcpSqlTierInfo {
	readonly name: string;
	readonly ramBytes?: number;
	readonly diskQuotaBytes?: number;
}

export interface HostGcpSqlTiersPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly tiers: readonly HostGcpSqlTierInfo[];
	readonly truncated: boolean;
}

export interface HostAzureStorageSkuInfo {
	readonly name: string;
	readonly tier: string;
	readonly kind: string;
	readonly replication: string;
	readonly zones: readonly string[];
	readonly restricted: boolean;
	readonly restrictionReason?: string;
}

export interface HostAzureStorageSkusPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly skus: readonly HostAzureStorageSkuInfo[];
	readonly truncated: boolean;
}

export interface HostAwsAvailabilityZoneInfo {
	readonly zoneName: string;
	readonly zoneId?: string;
	readonly zoneType?: string;
	readonly state?: string;
}

export interface HostAwsAvailabilityZonesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly zones: readonly HostAwsAvailabilityZoneInfo[];
	readonly truncated: boolean;
}

export interface HostGcpZoneInfo {
	readonly name: string;
	readonly status?: string;
}

export interface HostGcpZonesPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly refreshedAt: string;
	readonly zones: readonly HostGcpZoneInfo[];
	readonly truncated: boolean;
}

export interface HostAzureResourceGroupInfo {
	readonly name: string;
	readonly location: string;
	readonly state?: string;
}

export interface HostAzureResourceGroupsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly refreshedAt: string;
	readonly groups: readonly HostAzureResourceGroupInfo[];
	readonly truncated: boolean;
}

export interface HostAwsVpcInfo {
	readonly vpcId: string;
	readonly cidrBlock?: string;
	readonly isDefault: boolean;
	readonly state?: string;
	readonly name?: string;
}

export interface HostAwsVpcsPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly region: string;
	readonly refreshedAt: string;
	readonly vpcs: readonly HostAwsVpcInfo[];
	readonly truncated: boolean;
}

export interface HostGcpNetworkInfo {
	readonly name: string;
	readonly autoCreateSubnetworks: boolean;
	readonly routingMode?: string;
}

export interface HostGcpNetworksPayload {
	readonly status: HostAzureVmSizesStatus;
	readonly detail?: string;
	readonly refreshedAt: string;
	readonly networks: readonly HostGcpNetworkInfo[];
	readonly truncated: boolean;
}

export interface HostProviderDependency {
	readonly display: string;
	readonly status: 'locked' | 'unlocked' | 'lockOutsideConstraints' | 'noMatchingRelease' | 'conflict';
	readonly lockedVersion?: string;
	readonly conflictCount: number;
	readonly requirementCount: number;
}

export interface HostDependencyReport {
	readonly sourceRevision: string;
	readonly engine: 'opentofu' | 'terraform';
	readonly engineInferred: boolean;
	readonly lockState: 'absent' | 'valid' | 'invalid' | 'unreadable';
	readonly providers: readonly HostProviderDependency[];
	readonly unusedLockEntries: readonly string[];
	readonly diagnosticCount: number;
}

export interface HostExportAuditReport {
	readonly sourceRevision: string;
	readonly engine: 'openTofu' | 'terraform';
	readonly engineInferred: boolean;
	readonly reproducible: boolean;
	readonly lockState: 'absent' | 'valid' | 'invalid' | 'unreadable';
	readonly lockEntryCount: number;
	readonly moduleCount: number;
	readonly unresolvedReasonKinds: readonly string[];
}

export interface HostModuleVariable {
	readonly name: string;
	readonly typeExpr?: string;
	readonly description?: string;
	readonly required: boolean;
	readonly sensitive: boolean;
	readonly hasDefault: boolean;
}

export interface HostModuleOutput {
	readonly name: string;
	readonly description?: string;
	readonly sensitive: boolean;
}

export interface HostChildModuleRef {
	readonly name: string;
	readonly source: string;
	readonly isLocal: boolean;
}

export interface HostModuleInspection {
	readonly modulePath: readonly string[];
	readonly status: 'local' | 'external';
	readonly sourceKind: 'local' | 'registry' | 'git' | 'remote';
	readonly source: string;
	readonly moduleRevision?: string;
	readonly passedInputs: readonly string[];
	readonly variables: readonly HostModuleVariable[];
	readonly outputs: readonly HostModuleOutput[];
	readonly childModules: readonly HostChildModuleRef[];
	readonly graph: HostGraphSnapshot | null;
}

export interface HostNotice {
	readonly kind: 'stale' | 'unavailable' | 'info';
	readonly message: string;
}

export interface HostValidationFinding {
	readonly id: string;
	readonly nodeId: string | null;
	readonly code: string;
	readonly severity: 'error' | 'warning' | 'info';
	readonly message: string;
	readonly remediation: string;
}

export interface HostValidationNodeResult {
	readonly nodeId: string;
	readonly status: 'pending' | 'running' | 'success' | 'warning' | 'failed' | 'skipped';
	readonly reason?: string;
	readonly blockedBy: readonly string[];
	readonly findings: readonly HostValidationFinding[];
	readonly schemaCovered: boolean;
}

export interface HostValidationRun {
	readonly runId: string;
	readonly scope: 'architecture' | 'resource';
	readonly targetNodeId: string | null;
	readonly capturedRevision: string;
	readonly stale: boolean;
	readonly outcome: 'running' | 'completed' | 'completed_with_warnings' | 'failed' | 'cancelled' | 'interrupted';
	readonly coverage: 'complete' | 'partial';
	readonly coverageNotes: readonly string[];
	readonly nodeResults: Readonly<Record<string, HostValidationNodeResult>>;
}

export interface HostDraftSaveFinding {
	readonly code: string;
	readonly file: string;
	readonly line?: number;
}

export interface HostDraftSavePreview {
	readonly fileName: string;
	readonly created: boolean;
	readonly sourceRevision: string;
	readonly beforeSha256?: string;
	readonly afterSha256: string;
	readonly addedLines: number;
	readonly removedLines: number;
	readonly findings: readonly HostDraftSaveFinding[];
	readonly previewToken: string;
	/** Present for a focused save: only these blocks change, the rest of the file is kept as written. */
	readonly merge?: HostDraftSaveMerge;
}

export interface HostDraftSaveMerge {
	readonly updated: readonly string[];
	readonly added: readonly string[];
	readonly removed: readonly string[];
	readonly unchanged: number;
	readonly preserved: number;
	readonly skipped: readonly string[];
	readonly renamed?: readonly { readonly from: string; readonly to: string }[];
}

export interface HostDraftSaveApplied {
	readonly fileName: string;
	readonly created: boolean;
	readonly newSourceRevision: string;
	readonly bytesWritten: number;
}

export interface HostSaveAllPreviewFile {
	readonly fileName: string;
	readonly created: boolean;
	readonly changed: boolean;
	readonly addedLines: number;
	readonly removedLines: number;
	readonly findings: readonly HostDraftSaveFinding[];
	readonly merge?: HostDraftSaveMerge;
}

/** Every changed file merged by Rust under one preview token. */
export interface HostSaveAllPreview {
	readonly sourceRevision: string;
	readonly files: readonly HostSaveAllPreviewFile[];
	readonly previewToken: string;
	/** Organise files: the blocks that move (`previewBlockMoves`). */
	readonly moved?: readonly { readonly address: string; readonly from: string; readonly to: string }[];
}

export interface HostSaveAllApplied {
	readonly files: readonly { readonly fileName: string; readonly created: boolean; readonly bytesWritten: number }[];
	readonly newSourceRevision: string;
}

export interface HostDraftSaveError {
	readonly code: string;
	readonly message: string;
}

export interface HostCatalogueSnapshot {
	readonly address: string;
	readonly version: string;
	readonly formatVersion: string;
	readonly sha256: string;
	readonly resourceCount: number;
	readonly dataSourceCount: number;
}

export interface HostDetectedEngine {
	readonly engine: 'openTofu' | 'terraform';
	readonly status: 'available' | 'missing' | 'failed';
	readonly version?: string;
	readonly platform?: string;
	readonly message?: string;
}

export interface HostEngineValidateDiagnostic {
	readonly severity: 'error' | 'warning';
	readonly summary: string;
	readonly detail?: string;
	readonly address?: string;
	readonly filename?: string;
	readonly line?: number;
	readonly column?: number;
}

export interface HostEngineValidateReport {
	readonly sourceRevision: string;
	readonly engine: 'openTofu' | 'terraform';
	readonly engineVersion: string;
	readonly engineInferred: boolean;
	readonly valid: boolean;
	readonly errorCount: number;
	readonly warningCount: number;
	readonly durationMs: number;
	readonly diagnostics: readonly HostEngineValidateDiagnostic[];
	readonly truncated: boolean;
}

export interface HostEnginePlanSummary {
	readonly create: number;
	readonly update: number;
	readonly replace: number;
	readonly delete: number;
	readonly read: number;
	readonly noOp: number;
	readonly import?: number;
	readonly total: number;
}

export interface HostEnginePlanResourceChange {
	readonly address: string;
	readonly moduleAddress?: string;
	readonly mode: 'managed' | 'data';
	readonly typeName: string;
	readonly name: string;
	readonly providerName?: string;
	readonly actions: readonly string[];
	readonly actionKind: 'create' | 'update' | 'replace' | 'delete' | 'read' | 'import' | 'noOp';
	readonly hasSensitiveAttributes: boolean;
	readonly changedAttributePaths: readonly string[];
}

export interface HostEnginePlanOutputChange {
	readonly name: string;
	readonly actions: readonly string[];
	readonly sensitive: boolean;
}

/** Mirrors `DeploymentView` in the extension's deploy/deployment.ts. */
export type HostDeploymentStage = 'planning' | 'planFailed' | 'noChanges' | 'awaitingApproval' | 'cancelled' | 'planExpired' | 'applying' | 'succeeded' | 'failed' | 'interrupted' | 'lost';
export interface HostDeploymentDiagnostic { readonly severity: string; readonly summary: string; readonly detail?: string; readonly address?: string }
export interface HostDeploymentResource { readonly address: string; readonly action: string; readonly status: 'running' | 'complete' | 'errored'; readonly startedAt?: string; readonly finishedAt?: string; readonly elapsedSeconds?: number }
export interface HostDeploymentEvent { readonly seq: number; readonly kind: 'running' | 'complete' | 'errored' | 'diagnostic' | 'summary'; readonly at?: string; readonly address?: string; readonly action?: string; readonly elapsedSeconds?: number; readonly severity?: string; readonly summary?: string }
export interface HostDeploymentProgress {
	readonly deploymentId: string;
	readonly state: 'running' | 'succeeded' | 'failed' | 'interrupted';
	readonly destroy: boolean;
	readonly durationMs: number;
	readonly resources: readonly HostDeploymentResource[];
	readonly changeSummary?: { readonly add: number; readonly change: number; readonly remove: number };
	readonly outputs: readonly { readonly name: string; readonly sensitive: boolean }[];
	readonly diagnostics: readonly HostDeploymentDiagnostic[];
	readonly events: readonly HostDeploymentEvent[];
	readonly truncated: boolean;
}
export interface HostDeploymentView {
	readonly architectureId: string;
	readonly architectureName: string;
	readonly destroy: boolean;
	readonly stage: HostDeploymentStage;
	readonly engine?: string;
	readonly engineVersion?: string;
	readonly deploymentId?: string;
	readonly targets: readonly { readonly provider: string; readonly alias?: string; readonly targetName?: string }[];
	readonly changes: readonly { readonly address: string; readonly actionKind: 'create' | 'update' | 'replace' | 'delete' | 'read' | 'import' | 'noOp' }[];
	readonly planned?: readonly PlannedChange[];
	readonly sourceRevision?: string;
	readonly planDiagnostics: readonly HostDeploymentDiagnostic[];
	readonly times: { readonly planStarted: number; readonly planFinished?: number; readonly applyStarted?: number; readonly finished?: number };
	readonly progress?: HostDeploymentProgress;
}

export interface HostEnginePlanReport {
	readonly sourceRevision: string;
	readonly engine: 'openTofu' | 'terraform';
	readonly engineVersion: string;
	readonly engineInferred: boolean;
	readonly status: 'planned' | 'failed';
	readonly formatVersion?: string;
	readonly errored: boolean;
	readonly durationMs: number;
	readonly summary: HostEnginePlanSummary;
	readonly resourceChanges: readonly HostEnginePlanResourceChange[];
	readonly planned?: readonly PlannedChange[];
	readonly outputChanges: readonly HostEnginePlanOutputChange[];
	readonly diagnostics: readonly HostEngineValidateDiagnostic[];
	readonly truncated: boolean;
}

export interface HostMirrorPackageKey {
	readonly address: string;
	readonly version: string;
	readonly platform: string;
}

export interface HostCorruptedMirrorPackage {
	readonly key: HostMirrorPackageKey;
	readonly reason: string;
}

export interface HostOfflineMirrorReadiness {
	readonly sourceRevision: string;
	readonly engine: 'openTofu' | 'terraform';
	readonly engineInferred: boolean;
	readonly lockState: 'absent' | 'valid' | 'invalid' | 'unreadable';
	readonly isReady: boolean;
	readonly ready: readonly HostMirrorPackageKey[];
	readonly missing: readonly HostMirrorPackageKey[];
	readonly corrupted: readonly HostCorruptedMirrorPackage[];
}

export interface HostEngineInitOfflineReport {
	readonly sourceRevision: string;
	readonly engine: 'openTofu' | 'terraform';
	readonly engineVersion: string;
	readonly engineInferred: boolean;
	readonly status: 'initialized' | 'failed';
	readonly exitCode: number;
	readonly durationMs: number;
	readonly summary: string;
}

/** One saved copy of a .tf file from the recovery history. */
export interface RecoveryHistoryItem {
	readonly snapshotId: string;
	readonly createdAt: number;
	readonly fileName: string;
	readonly bytes: number;
	readonly sha256: string;
}

/** One Timeline step for the inspector History tab. File names only. No file contents. */
export interface RecoveryHistoryStep {
	readonly id: string;
	readonly at: number;
	readonly label: string;
	readonly detail: string;
	readonly added?: readonly string[];
	readonly changed?: readonly string[];
	/** Short tag beside the label (Snapshot, AI, Restore, Checkpoint, Import, Layout). */
	readonly tag?: string;
}

export interface RecoveryHistoryScope {
	readonly kind: 'architecture' | 'file';
	readonly title: string;
	readonly fileName?: string;
	readonly restore: string;
	/** `revisions`: Restore Center revisions; the step action opens a restore plan. */
	readonly source?: 'revisions' | 'operations';
}

/** FinOps list-price estimate per Terraform address for the saved files (host `costBadges`). */
export interface HostCostBadges {
	readonly sourceRevision: string;
	readonly currency: string;
	readonly items: Readonly<Record<string, { readonly monthly?: number; readonly partial: boolean; readonly free: boolean }>>;
}

/** An AI Studio or user comment pinned to a Terraform address (host `canvasComments`). */
export interface HostCanvasComment {
	readonly id: string;
	readonly target: string;
	readonly text: string;
	readonly severity: 'info' | 'suggestion' | 'warning' | 'risk';
	readonly author: string;
	readonly createdAt: string;
	readonly replies: number;
	readonly lastReply?: string;
	readonly thread?: readonly { readonly author: string; readonly text: string }[];
	/** Edits a model proposes; checked by canvasEdits.ts and applied only by a person. */
	readonly edits?: readonly unknown[];
}

/** A block an agent holds or just changed. */
export interface HostCanvasAgentMark {
	readonly address: string;
	readonly agent: string;
	readonly colour: number;
	readonly state: 'working' | 'changed';
}

/** An agent on this architecture, like a player on a shared board. */
export interface HostCanvasAgentPlayer {
	readonly agent: string;
	readonly colour: number;
	readonly doing: string;
	/** The blocks it works on now. */
	readonly at: readonly string[];
}

export interface HostCanvasComments {
	readonly items: readonly HostCanvasComment[];
	/** The model that answers comments, when one is chosen. */
	readonly model?: string;
}

export interface HostDeployTargetBlocker {
	readonly code: string;
	readonly message: string;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
	readonly provider?: string;
	readonly alias?: string;
}

export interface HostDeployTargetDestination {
	readonly provider: string;
	readonly providerType?: string;
	readonly alias?: string;
	readonly targetName?: string;
	readonly directoryOrRole?: string;
	readonly locations: readonly string[];
	readonly operationCount?: number;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
	readonly status: 'verified' | 'localOnly' | 'unresolved';
	readonly blockers: readonly HostDeployTargetBlocker[];
}

export interface HostDeployTargetSummary {
	readonly status: 'verified' | 'localOnly' | 'unresolved';
	readonly destinations: readonly HostDeployTargetDestination[];
	readonly blockers: readonly HostDeployTargetBlocker[];
}

export interface HostDeployStateBlocker {
	readonly code: string;
	readonly message: string;
}

export interface HostDeployStateSummary {
	readonly stateLabel: string;
	readonly workspace: string;
	readonly ownershipStatus: 'new' | 'owned' | 'unattributed' | 'conflict' | 'reconciliationRequired' | 'blocked';
	readonly stateRevision: string;
	readonly blockers: readonly HostDeployStateBlocker[];
}

/** See working.ts. The bridge keeps it for itself. */
export interface HostWorkDone { readonly type: 'workDone'; readonly work: number }
export type HostInboundMessage =
	| { type: 'studioInputResult'; requestId: string; result: unknown }
	| { readonly type: 'cloudResources'; readonly data: CloudInventory }
	| { readonly type: 'cloudImportReview'; readonly requestId: string; readonly answer: CloudImportAnswer }
	/** Cloud Accounts and the command palette open the import here. */
	| { readonly type: 'openCloudImport'; readonly provider?: CloudName }
	| { readonly type: 'addTerraformResult'; readonly requestId: string; readonly ok: boolean; readonly message: string; readonly addresses?: readonly string[] }
	| { readonly type: 'jumpToStep'; readonly index: number }
	| { readonly type: 'openSessionPin'; readonly id: string }
	| { readonly type: 'recoverCanvasBackup'; readonly files: readonly { readonly fileName: string; readonly contents: string; readonly removeAddresses?: readonly string[]; readonly renames?: readonly { readonly from: string; readonly to: string }[]; readonly baseContents?: string }[]; readonly savedMs: number }
	| { readonly type: 'graph'; readonly graph: HostGraphSnapshot; readonly viewState?: Partial<HostViewState>; readonly notice?: HostNotice | null; readonly historyCheckpoint?: boolean; /** Addresses agents renamed. */ readonly renamed?: readonly (readonly [string, string])[] }
	| { readonly type: 'selectNode'; readonly nodeId: string | null; readonly fieldPath?: string }
	| { readonly type: 'notice'; readonly notice: HostNotice | null }
	| { readonly type: 'empty'; readonly message: string; readonly start?: HostStartContext; readonly clear?: boolean }
	| { readonly type: 'sketchList'; readonly sketches: readonly HostSketchSummary[]; readonly deleted: readonly HostSketchSummary[] }
	| { readonly type: 'componentList'; readonly components: readonly unknown[]; /** The project they belong to; absent when none is open. */ readonly project?: string; /** How many wait outside any project. */ readonly loose?: number; /** Set after a save, to offer its name for editing. */ readonly saved?: string; readonly message?: string }
	| { readonly type: 'sketchSaved'; readonly sketch: HostSketchSummary; readonly key?: number }
	| { readonly type: 'sketchSaveFailed'; readonly message: string; readonly key?: number }
	| { readonly type: 'sketchLoaded'; readonly sketch: HostSketchSummary; readonly architecture: unknown; readonly message?: string }
	| { readonly type: 'startIntent'; readonly intent: HostStartIntent; readonly sketchId?: string }
	| { readonly type: 'projectSetupResult'; readonly ok: boolean; readonly cancelled?: boolean; readonly message?: string }
	| { readonly type: 'validationRunUpdate'; readonly run: HostValidationRun }
	| { readonly type: 'draftSavePreview'; readonly result: { readonly ok: true; readonly preview: HostDraftSavePreview } | { readonly ok: false; readonly error: HostDraftSaveError } }
	| { readonly type: 'draftSaveApplied'; readonly result: { readonly ok: true; readonly applied: HostDraftSaveApplied } | { readonly ok: false; readonly error: HostDraftSaveError } }
	| { readonly type: 'saveAllPreview'; readonly result: { readonly ok: true; readonly preview: HostSaveAllPreview } | { readonly ok: false; readonly error: HostDraftSaveError } }
	| { readonly type: 'blockMovePreview'; readonly result: { readonly ok: true; readonly preview: HostSaveAllPreview } | { readonly ok: false; readonly error: HostDraftSaveError } }
	| { readonly type: 'saveAllApplied'; readonly result: { readonly ok: true; readonly applied: HostSaveAllApplied } | { readonly ok: false; readonly error: HostDraftSaveError } }
	| { readonly type: 'catalogueSnapshots'; readonly snapshots: readonly HostCatalogueSnapshot[] }
	| { readonly type: 'liveSchema'; readonly kind?: 'resource' | 'dataSource'; readonly typeName: string; readonly schema: HostFormSchema | null }
	| { readonly type: 'resourceValues'; readonly sourceRevision: string; readonly values: unknown }
	| { readonly type: 'liveProjection'; readonly projection: HostLiveProjectionPayload }
	| { readonly type: 'resourceDraftRendered'; readonly resourceId: string; readonly preview: unknown }
	| { readonly type: 'recoveryHistory'; readonly ok: boolean; readonly snapshots: readonly RecoveryHistoryItem[]; readonly steps?: readonly RecoveryHistoryStep[]; readonly scope?: RecoveryHistoryScope; readonly message?: string }
	| { readonly type: 'directoryLookup'; readonly architectureId: string; readonly sourceRevision: string; readonly typeName: string; readonly selector: string; readonly version: string }
	| { readonly type: 'catalogueTypes'; readonly types: readonly { readonly provider: 'azure' | 'aws' | 'gcp' | 'azuread'; readonly dataSources?: readonly string[]; readonly configurationFields?: readonly string[]; readonly version: string; readonly resources: readonly string[]; readonly versions?: readonly string[]; readonly bundled?: boolean }[] }
	| { readonly type: 'cloudRegions'; readonly data: HostCloudRegionsPayload }
	| { readonly type: 'invalidateOfferings'; readonly provider?: 'azure' | 'aws' | 'google' }
	| { readonly type: 'costBadges'; readonly data: HostCostBadges | null }
	| import('../../src/canvas/studioAi.ts').StudioState
	| { readonly type: 'buildDraft'; readonly data: import('../../src/canvas/studioAi.ts').BuildDraft | null }
	| { readonly type: 'changeAsks'; readonly data: import('../../src/canvas/studioAi.ts').ChangeAsks }
	| { readonly type: 'guidedPreview'; readonly data: import('./GuidedPreview.tsx').Preview | null }
	| { readonly type: 'canvasComments'; readonly data: HostCanvasComments | null }
	| { readonly type: 'canvasAgents'; readonly marks: readonly HostCanvasAgentMark[]; readonly players: readonly HostCanvasAgentPlayer[] }
	/** An agent looks at the drawing or changes it, while the person's live switch is on. */
	| { readonly type: 'agentCanvas'; readonly requestId: string; readonly agent: string; readonly request: Readonly<Record<string, unknown>> }
	| import('../../src/documents/pageProtocol.ts').ToCanvasPages
	| { readonly type: 'pageAnswer'; readonly answer: import('../../src/aiStudio/pageAi.ts').PageAnswer }
	| { readonly type: 'canvasAnswer'; readonly requestId: number; readonly id?: string; readonly problem?: string }
	| { readonly type: 'azureVmSizes'; readonly data: HostAzureVmSizesPayload }
	| { readonly type: 'azureVmPrices'; readonly data: HostAzureVmPricesPayload }
	| { readonly type: 'resourceCosts'; readonly badges: readonly { readonly address: string; readonly label: string }[] }
	| { readonly type: 'azureAksVersions'; readonly data: HostAzureAksVersionsPayload }
	| { readonly type: 'azureDiskSkus'; readonly data: HostAzureDiskSkusPayload }
	| { readonly type: 'azureVmImages'; readonly data: HostAzureVmImagesPayload }
	| { readonly type: 'awsInstanceTypes'; readonly data: HostAwsInstanceTypesPayload }
	| { readonly type: 'awsEksVersions'; readonly data: HostAwsEksVersionsPayload }
	| { readonly type: 'gcpMachineTypes'; readonly data: HostGcpMachineTypesPayload }
	| { readonly type: 'gcpGkeVersions'; readonly data: HostGcpGkeVersionsPayload }
	| { readonly type: 'azurePostgresSkus'; readonly data: HostAzurePostgresSkusPayload }
	| { readonly type: 'awsRdsOfferings'; readonly data: HostAwsRdsOfferingsPayload }
	| { readonly type: 'gcpSqlTiers'; readonly data: HostGcpSqlTiersPayload }
	| { readonly type: 'azureStorageSkus'; readonly data: HostAzureStorageSkusPayload }
	| { readonly type: 'awsAvailabilityZones'; readonly data: HostAwsAvailabilityZonesPayload }
	| { readonly type: 'gcpZones'; readonly data: HostGcpZonesPayload }
	| { readonly type: 'azureResourceGroups'; readonly data: HostAzureResourceGroupsPayload }
	| { readonly type: 'azureExistingResources'; readonly data: AzureExistingResourcesPayload }
	| { readonly type: 'awsVpcs'; readonly data: HostAwsVpcsPayload }
	| { readonly type: 'gcpNetworks'; readonly data: HostGcpNetworksPayload }
	| { readonly type: 'dependencyReport'; readonly report: HostDependencyReport | null }
	| { readonly type: 'exportAuditReport'; readonly report: HostExportAuditReport | null }
	| { readonly type: 'moduleInspection'; readonly modulePath: readonly string[]; readonly inspection: HostModuleInspection | null; readonly error?: string }
	| { readonly type: 'detectedEngines'; readonly engines: readonly HostDetectedEngine[] }
	| { readonly type: 'engineValidateReport'; readonly report: HostEngineValidateReport | null; readonly error?: string }
	| { readonly type: 'enginePlanReport'; readonly report: HostEnginePlanReport | null; readonly error?: string }
	| { readonly type: 'deployment'; readonly deployment: HostDeploymentView }
	| { readonly type: 'cloudDrift'; readonly drift: CloudDriftView }
	| { readonly type: 'offlineMirrorReadiness'; readonly report: HostOfflineMirrorReadiness | null }
	| { readonly type: 'engineInitOfflineReport'; readonly report: HostEngineInitOfflineReport | null; readonly error?: string }
	| {
		readonly type: 'deployContext';
		readonly varFiles: readonly string[];
		readonly autoVarFiles?: readonly string[];
		readonly selectedVarFile?: string;
		readonly isLinkedRepository: boolean;
		readonly environment?: string;
		readonly targetSummary?: HostDeployTargetSummary;
		readonly stateSummary?: HostDeployStateSummary;
		readonly engineChoice?: 'auto' | 'openTofu' | 'terraform';
	}
	| { readonly type: 'runValidation'; readonly scope: 'architecture' | 'resource'; readonly nodeId?: string; readonly localOnly?: boolean }
	| { readonly type: 'cancelValidation' }
	| { readonly type: 'openExport' }
	| { readonly type: 'openTemplates' }
	| { readonly type: 'organiseImportedFile'; readonly fileName: string }
	| { readonly type: 'studioRestorePlan'; readonly requestId: number; readonly result: { readonly plan?: StudioRestorePlan; readonly choices?: readonly string[]; readonly error?: string } }
	| { readonly type: 'studioRestoreApplied'; readonly requestId: number; readonly ok: boolean }
	| { readonly type: 'exportResult'; readonly ok: boolean; readonly message: string }
	| { readonly type: 'applyBundleLayout'; readonly architecture: unknown }
	| { readonly type: 'requestTemplateLayout'; readonly requestId: string; readonly addresses?: readonly string[] }
	| { readonly type: 'applyTemplateLayout'; readonly architectureId: string; readonly templateName: string; readonly layout: unknown; readonly remaps: Readonly<Record<string, string>>; readonly placement: 'beside' | 'asIs' }
	| { readonly type: 'focusModeChanged'; readonly active: boolean }
	| { readonly type: 'requestSave' }
	/** Chosen in the Edit menu of the workbench. */
	| { readonly type: 'editCommand'; readonly command: CanvasEditCommand }
	| { readonly type: 'architectureRenamed'; readonly ok: boolean; readonly name: string; readonly message?: string }
	/** A JSON document opened with openJsonGraph was saved in its editor. */
	| { readonly type: 'jsonDocumentSaved'; readonly nodeId: string; readonly attribute: string; readonly content: string };

/** Start-screen buttons; the host maps each one to a fixed CloudForge or workbench command. */
export type HostStartAction = 'openSketch' | 'createProject' | 'openProject' | 'createArchitecture' | 'switchArchitecture' | 'openArchitecture';

/** What the canvas start screen offers when no architecture is open. */
export interface HostStartContext {
	readonly projectOpen: boolean;
	readonly projectName?: string;
	readonly architectures: readonly { readonly architectureId: string; readonly name: string }[];
	readonly moreArchitectures: number;
}

export type HostStartIntent = 'newProject' | 'newSketch' | 'openSketch';

/** A quick sketch kept on this computer by the host. */
export interface HostSketchSummary {
	readonly id: string;
	readonly name: string;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly resources: number;
	readonly drawings: number;
	readonly movedTo?: string;
	readonly deletedAt?: number;
	/** Not saved by the person: removed when it is closed. */
	readonly draft?: true;
	/** Where its `.cfsketch` file is. */
	readonly file?: string;
}

/** The New project setup page. Never a path: Documents\CloudForge or a folder picked natively at Create. */
export interface HostProjectSetup {
	readonly name: string;
	readonly location: 'documents' | 'choose';
	readonly startFrom: 'blank' | 'template' | 'sketch' | 'existing';
	readonly sketchId?: string;
	readonly files?: readonly { readonly fileName: string; readonly contents: string }[];
	readonly layout?: unknown;
}

export type HostCanvasAction = 'formatArchitecture' | 'exportPortableBundle' | 'upgradeProvider' | 'openProviderLibrary' | 'chooseAzureSubscription' | 'discoverIdentities' | 'browseIdentities' | 'openTemplateLibrary' | 'saveAsTemplate' | 'deployArchitecture' | 'destroyDeployment' | 'checkCloudDrift';

export type HostOutboundMessage =
	| { readonly type: 'addTerraform'; readonly requestId: string; readonly sourceRevision: string; readonly text: string }
	| { readonly type: 'requestCloudResources'; readonly provider: CloudName; readonly region?: string; readonly refresh?: boolean }
	| { readonly type: 'importFromCloud'; readonly requestId: string; readonly sourceRevision: string; readonly request: CloudImportRequest }
	/** Writes a reviewed import. Answered with `addTerraformResult`. */
	| { readonly type: 'addCloudImport'; readonly requestId: string; readonly sourceRevision: string; readonly reviewId: string }
	| { type: 'studioInput'; requestId: string; sourceRevision: string; action: 'read' | 'set' | 'setMany' | 'clear' | 'store' | 'forget' | 'inventory' | 'claimState'; name: string; file?: string; revision?: string; value?: unknown; values?: Readonly<Record<string, unknown>> }
	| { readonly type: 'ready' }
	| { readonly type: 'templateLayout'; readonly requestId: string; readonly layout: unknown }
	| { readonly type: 'requestRecoveryHistory' }
	| { readonly type: 'openRestoreCenter'; readonly revisionId?: string }
	| { readonly type: 'restoreRecoverySnapshot'; readonly snapshotId: string }
	| { readonly type: 'revertHistoryStep'; readonly stepId: string }
	| { readonly type: 'requestStudioRestore'; readonly requestId: number; readonly revisionId: string; readonly scope: StudioRestoreScope; readonly files: readonly string[] }
	| { readonly type: 'applyStudioRestore'; readonly requestId: number; readonly planToken: string }
	| { readonly type: 'compareHistoryFile'; readonly fileName: string; readonly stepId?: string }
	| { readonly type: 'saveSelectionAsTemplate'; readonly addresses: readonly string[] }
	| { readonly type: 'startAction'; readonly action: HostStartAction; readonly architectureId?: string }
	| { readonly type: 'sketchSave'; readonly sketchId?: string; readonly name?: string; readonly key?: number; readonly keep?: true; readonly close?: true; readonly file?: 'save' | 'as'; readonly architecture: unknown }
	| { readonly type: 'requestComponents' }
	| { readonly type: 'componentSave'; readonly name: string; readonly architecture: unknown }
	| { readonly type: 'componentRename'; readonly componentId: string; readonly name: string }
	| { readonly type: 'componentDelete'; readonly componentId: string }
	| { readonly type: 'componentsMoveIn' }
	| { readonly type: 'sketchOpen'; readonly sketchId: string }
	| { readonly type: 'sketchRename'; readonly sketchId: string; readonly name: string }
	| { readonly type: 'sketchDelete'; readonly sketchId: string }
	| { readonly type: 'sketchRestore'; readonly sketchId: string }
	| { readonly type: 'sketchClose' }
	| { readonly type: 'createProjectFromSetup'; readonly setup: HostProjectSetup }
	| { readonly type: 'selectNode'; readonly nodeId: string | null }
	| { readonly type: 'openSource'; readonly nodeId: string }
	| { readonly type: 'dirtyState'; readonly dirty: boolean }
	| { readonly type: 'saveActivity'; readonly active: boolean }
	| { readonly type: 'sessionSteps'; readonly steps: readonly { readonly index: number; readonly label: string; readonly at: number; readonly state: 'done' | 'current' | 'undone' }[]; readonly pins: readonly { readonly id: string; readonly label: string; readonly at: number }[] }
	| { readonly type: 'canvasBackup'; readonly files: readonly { readonly fileName: string; readonly contents: string; readonly removeAddresses?: readonly string[]; readonly renames?: readonly { readonly from: string; readonly to: string }[]; readonly baseContents?: string }[]; readonly recovered?: true }
	| { readonly type: 'canvasPicture'; readonly architectureId: string; readonly content: string }
	| { readonly type: 'canvasChecks'; readonly findings: readonly { readonly resourceId: string; readonly severity: 'error' | 'warning'; readonly message: string; readonly path?: string; readonly draft?: { readonly type: string; readonly name: string; readonly file?: string } }[] }
	| { readonly type: 'renderResourceDraft'; readonly resourceId: string; readonly draft: ResourceDraft }
	| { readonly type: 'openSourceLocation'; readonly sourceRevision: string; readonly fileName: string; readonly line?: number; readonly column?: number }
	| { readonly type: 'refresh' }
	| { readonly type: 'toggleFocusMode'; readonly active?: boolean }
	| { readonly type: 'viewState'; readonly state: HostViewState }
	| { readonly type: 'requestValidation'; readonly scope: 'architecture' | 'resource'; readonly nodeId?: string }
	| { readonly type: 'cancelValidation' }
	| { readonly type: 'requestDraftSavePreview'; readonly fileName: string; readonly contents: string; readonly removeAddresses?: readonly string[]; readonly renames?: readonly { readonly from: string; readonly to: string }[]; readonly baseContents?: string; readonly focusedOnly?: true }
	| { readonly type: 'applyDraftSave'; readonly fileName: string; readonly contents: string; readonly previewToken: string; readonly auto?: true }
	| { readonly type: 'requestBlockMovePreview'; readonly moves: readonly { readonly address: string; readonly toFile: string }[] }
	| { readonly type: 'saveAsNewArchitecture'; readonly files: readonly { readonly fileName: string; readonly contents: string }[]; readonly layout: unknown }
	| { readonly type: 'requestSaveAllPreview'; readonly files: readonly { readonly fileName: string; readonly contents: string; readonly removeAddresses?: readonly string[]; readonly renames?: readonly { readonly from: string; readonly to: string }[]; readonly baseContents?: string }[] }
	| { readonly type: 'applySaveAll'; readonly previewToken: string }
	| { readonly type: 'requestSchema'; readonly kind: 'resource' | 'dataSource'; readonly typeName: string }
	| { readonly type: 'requestModule'; readonly modulePath: readonly string[] }
	| { readonly type: 'requestLiveRegions'; readonly provider: 'azure' | 'aws' | 'google' }
	| { readonly type: 'requestAzureVmSizes'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureVmPrices'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureAksVersions'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureDiskSkus'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureVmImages'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAwsInstanceTypes'; readonly region: string; readonly refresh?: boolean }
	| { readonly type: 'requestAwsEksVersions'; readonly region: string; readonly refresh?: boolean }
	| { readonly type: 'requestGcpMachineTypes'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestGcpGkeVersions'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzurePostgresSkus'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAwsRdsOfferings'; readonly region: string; readonly engine: string; readonly refresh?: boolean }
	| { readonly type: 'requestGcpSqlTiers'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureStorageSkus'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAwsAvailabilityZones'; readonly region: string; readonly refresh?: boolean }
	| { readonly type: 'requestGcpZones'; readonly location: string; readonly refresh?: boolean }
	| { readonly type: 'requestAzureResourceGroups'; readonly refresh?: boolean }
	| { readonly type: 'requestAzureExistingResources'; readonly resourceType: string; readonly refresh?: boolean }
	| { readonly type: 'requestAwsVpcs'; readonly region: string; readonly refresh?: boolean }
	| { readonly type: 'requestGcpNetworks'; readonly refresh?: boolean }
	| { readonly type: 'requestEngineValidate'; readonly engine?: 'openTofu' | 'terraform' }
	| { readonly type: 'requestEnginePlan'; readonly engine?: 'openTofu' | 'terraform'; readonly varFile?: string }
	| { readonly type: 'requestEngineInit'; readonly engine?: 'openTofu' | 'terraform' }
	| { readonly type: 'requestEngineInitOffline'; readonly engine?: 'openTofu' | 'terraform' }
	| import('../../src/documents/pageProtocol.ts').FromCanvasPages
	| { readonly type: 'exportArtifact'; readonly format: 'svg' | 'png' | 'pptx' | 'markdown' | 'html' | 'bundle' | 'schema'; readonly suggestedFileName: string; readonly content: string; readonly encoding: 'utf8' | 'base64' }
	| { readonly type: 'runHostAction'; readonly action: HostCanvasAction; readonly varFile?: string }
	| { readonly type: 'selectVarFile'; readonly varFile?: string }
	| { readonly type: 'selectPaletteVersion'; readonly provider: 'azure' | 'aws' | 'gcp'; readonly version: string | null }
	| { readonly type: 'setEngineChoice'; readonly choice: 'auto' | 'openTofu' | 'terraform' }
	| { readonly type: 'openCloudAccounts'; readonly provider?: 'azure' | 'aws' | 'google' }
	| { readonly type: 'openCloudResource'; readonly address: string; readonly page: CloudPageKind }
	| { readonly type: 'renameArchitecture'; readonly name: string }
	/** A comment pin was used: AI Studio opens, resolves or asks the agent about the comment. */
	| import('../../src/canvas/studioAi.ts').StudioRequest
	| { readonly type: 'canvasComment'; readonly action: 'open' | 'resolve' | 'ask' | 'applied' | 'dismiss' | 'stop'; readonly id: string }
	| { readonly type: 'agentCanvasAnswer'; readonly requestId: string; readonly answer: Readonly<Record<string, unknown>> }
	| { readonly type: 'canvasAsk'; readonly requestId: number; readonly target: string; readonly text: string; readonly prompt?: string; readonly id?: string }
	| { readonly type: 'pageAsk'; readonly ask: import('../../src/aiStudio/pageAi.ts').PageAsk } | { readonly type: 'pageStop'; readonly id: string }
	| { readonly type: 'canvasModel' }
	/** Opens JSON in an editor with the JSON Crack graph; saving it sends jsonDocumentSaved. */
	| { readonly type: 'openJsonGraph'; readonly title: string; readonly content: string; readonly nodeId?: string; readonly attribute?: string };

interface VsCodeWebviewApi {
	postMessage(message: unknown): void;
	getState?(): unknown;
	setState?(state: unknown): void;
}

declare global {
	interface Window {
		acquireVsCodeApi?: () => VsCodeWebviewApi;
	}
}

export interface StudioHostBridge {
	readonly isHosted: boolean;
	post(message: HostOutboundMessage): void;
	subscribe(listener: (message: HostInboundMessage) => void): () => void;
}

let cachedVsCodeApi: VsCodeWebviewApi | null | undefined;

function getVsCodeApi(): VsCodeWebviewApi | null {
	if (cachedVsCodeApi !== undefined) {
		return cachedVsCodeApi;
	}
	if (typeof window !== 'undefined' && typeof window.acquireVsCodeApi === 'function') {
		try {
			cachedVsCodeApi = window.acquireVsCodeApi();
			return cachedVsCodeApi;
		} catch {
			cachedVsCodeApi = null;
			return null;
		}
	}
	cachedVsCodeApi = null;
	return null;
}

export function createHostBridge(): StudioHostBridge {
	const api = getVsCodeApi();
	return {
		isHosted: api !== null,
		post(message) {
			// With a number when somebody clicked for it. The host sends the number back when it is done, see working.ts.
			const work = api ? beginWork() : undefined; api?.postMessage(work === undefined ? message : { ...message, work });
		},
		subscribe(listener) {
			if (!api || typeof window === 'undefined') {
				return () => {};
			}
			const handle = (event: MessageEvent) => {
				const data = event.data;
				if (data?.type === 'workDone') { endWork(data.work); return; }
				if (data && typeof data === 'object' && typeof (data as { type?: unknown }).type === 'string') {
					listener(data as HostInboundMessage);
				}
			};
			window.addEventListener('message', handle);
			return () => window.removeEventListener('message', handle);
		},
	};
}
