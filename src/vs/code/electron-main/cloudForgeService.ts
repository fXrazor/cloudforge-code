/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import { open } from 'fs/promises';
import { join } from '../../base/common/path.js';
import type { ILogService } from '../../platform/log/common/log.js';

const protocolVersion = 1;
const requestId = 'startup';
const maxHeaderBytes = 4 * 1024;
// Matches the service limit: up to an 8 MiB ZIP import payload fits after JSON escaping.
const maxRequestBytes = 12 * 1024 * 1024;
const maxResponseBytes = 8 * 1024 * 1024;
// Right after Windows starts, or while an antivirus reads the new program, the first answer can take much longer than usual.
const initializeTimeoutMs = 30_000;
const requestTimeoutMs = 30000;
const shutdownTimeoutMs = 1500;
const maxPendingRequests = 64;
const maxTimedOutRequestIds = 128;
const maxQueuedResponses = maxPendingRequests + maxTimedOutRequestIds;
const headerEnd = Buffer.from('\r\n\r\n');
const commitPattern = /^[0-9a-f]{40}$/;
const hashPattern = /^[0-9a-f]{64}$/;

/**
 * The only environment variables the service receives: non-secret Windows folders and system
 * facts. The service finds its consent store, winget, and Git through them, and passes this same
 * set on to winget. Keep it in step with `ENVIRONMENT` in the service's `git.rs`.
 */
const serviceEnvironmentNames = [
	'ALLUSERSPROFILE', 'APPDATA', 'COMPUTERNAME', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA',
	'NUMBER_OF_PROCESSORS', 'OS', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'ProgramData', 'ProgramFiles',
	'ProgramFiles(x86)', 'ProgramW6432', 'PUBLIC', 'SystemDrive', 'SystemRoot', 'TEMP', 'TMP',
	'USERNAME', 'USERPROFILE', 'windir',
] as const;

/** Copies the allowed variables that are set; everything else, including PATH and tokens, is left out. */
export function cloudForgeServiceEnvironment(source: NodeJS.ProcessEnv): Record<string, string> {
	const environment: Record<string, string> = {};
	for (const name of serviceEnvironmentNames) {
		const value = source[name];
		if (value) {
			environment[name] = value;
		}
	}
	return environment;
}

/** Methods the broker may send after `initialize`. */
export type CloudForgeServiceMethod =
	| 'openWorkspace' | 'chooseTerraformRoot' | 'selectArchitecture' | 'readArchitecture'
	| 'previewProjectPackage' | 'saveProjectPackage' | 'chooseProjectPackage' | 'openProjectPackage'
	| 'listLostProjects' | 'recoverLostProject'
	| 'createProject' | 'adoptProject' | 'openProject' | 'grantProject' | 'forgetProjectAccess' | 'createWorkspaceFile'
	| 'inspectRepository' | 'importRepository' | 'importArchitectureFiles' | 'removeRepository' | 'createArchitecture' | 'renameArchitecture' | 'deleteArchitecture' | 'summarizeArchitectures' | 'readProjectGraph' | 'installGit'
	| 'previewArchitectureDelete' | 'listDeletedArchitectures' | 'restoreDeletedArchitecture' | 'discardDeletedArchitecture' | 'previewProjectDelete' | 'purgeProjectData'
	| 'inspectCatalogueSchemaFile' | 'importCatalogueSnapshot'
	| 'listCatalogueSnapshots' | 'listCatalogueTypes' | 'getResourceFormSchema' | 'getCatalogueCoverage' | 'renderResourceDraft'
	| 'startValidationRun' | 'pollValidationRun' | 'cancelValidationRun'
	| 'previewDraftSave' | 'applyDraftSave' | 'previewFocusedSave' | 'applyFocusedSave' | 'studioInput' | 'readResourceValues' | 'projectEphemeralSnapshot'
	| 'previewFocusedSaveBatch' | 'applyFocusedSaveBatch' | 'previewBlockMoves'
	| 'summarizeState' | 'checkCredentialSafety' | 'listCloudConnections' | 'setCloudConnection' | 'storeCloudKey' | 'removeCloudConnection' | 'checkCloudSignIn' | 'listCloudAccounts' | 'listLiveCloudRegions' | 'listCloudIdentities'
	| 'listProjectSecrets' | 'saveProjectSecret' | 'deleteProjectSecret' | 'generateProjectSecret' | 'copyProjectSecret' | 'createSshKey' | 'saveSshKeyFile'
	| 'inspectDependencies' | 'listCloudRegions' | 'listAzureVmSizes' | 'listAzureAksVersions' | 'listAzureDiskSkus' | 'listAzureVmImages' | 'listAwsInstanceTypes' | 'listAwsEksVersions' | 'listGcpMachineTypes' | 'listGcpGkeVersions' | 'listAzurePostgresSkus' | 'listAwsRdsOfferings' | 'listGcpSqlTiers' | 'listAzureStorageSkus' | 'listAwsAvailabilityZones' | 'listGcpZones' | 'prepareCloudTerminal' | 'listAzureComputeQuotas' | 'listAwsComputeQuotas' | 'listGcpComputeQuotas' | 'listAzureResourceGroups' | 'listAzureExistingResources' | 'listCloudResources' | 'generateCloudImport' | 'checkCloudLimits' | 'listAwsVpcs' | 'listGcpNetworks' | 'listAzureKeyVaults' | 'listAzureKeyVaultSecrets' | 'listAwsSecrets' | 'listGcpSecrets' | 'readModule'
	| 'diffCatalogueSnapshots' | 'auditExportReadiness' | 'exportPortableBundle'
	| 'previewProviderUpgrade' | 'applyProviderUpgrade' | 'recoverUpgradeJournal'
	| 'detectEngines' | 'runEngineValidate' | 'runEnginePlan' | 'runEngineFmt'
	| 'prepareDeployment' | 'startDeployment' | 'pollDeployment' | 'checkCloudDrift'
	| 'listMirrorPackages' | 'checkOfflineMirrorReadiness' | 'runEngineInit' | 'runEngineInitOffline' | 'extractProviderSchemaFromMirror'
	| 'importMirrorPackage' | 'listProviderVersions' | 'downloadProviderPackage' | 'evictMirrorPackage' | 'verifyMirrorIntegrity' | 'planMirrorCleanup'
	| 'selectTerraformSkills' | 'listBuiltinSkills' | 'getTopologyBlueprint'
	| 'getLearningRecord' | 'saveLearningRecord' | 'submitProposal' | 'reviewProposal'
	| 'agentArchitectureBrief' | 'agentReadResource' | 'agentReadFile' | 'agentDescribeSchema' | 'agentSearchTypes' | 'agentVerifyChangeSet'
	| 'issueMcpGrant' | 'listMcpGrants' | 'revokeMcpGrant' | 'setMcpGrantLive' | 'renewMcpGrant' | 'readLiveAgents' | 'answerLiveCanvas' | 'searchKnowledge' | 'recallLibrary' | 'study' | 'importStudyDocument'
	| 'listTemplates' | 'getTemplateDetails' | 'checkTemplateCompatibility' | 'listTemplateSources' | 'templateStorePath' | 'importTemplatePackageFile' | 'removeCachedTemplate' | 'saveLocalTemplate' | 'exportTemplatePackage'
	| 'refreshTemplateCatalogue' | 'listOnlineTemplatePackages' | 'downloadOnlineTemplatePackage' | 'removeOnlineTemplatePackage'
	| 'listRecoverySnapshots' | 'previewRestoreSnapshot' | 'applyRestoreSnapshot'
	| 'getArchitectureHistory' | 'getHistoryRevision' | 'readHistoryFile' | 'readHistoryCanvas' | 'compareHistoryRevisions' | 'recordHistoryRevision' | 'nameHistoryRevision' | 'planHistoryRestore' | 'applyHistoryRestore' | 'recoverHistoryRestore' | 'verifyArchitectureHistory' | 'planHistoryCleanup' | 'applyHistoryCleanup';

/** Methods the broker sends to a window's service for itself; a window cannot call them. */
export type CloudForgeBrokerMethod = 'identifyDeploymentArchitectures';

/** Stage 13 run and batch methods sent only to the app-scoped deployment coordinator process. */
export type CloudForgeCoordinatorMethod =
	| 'registerDeploymentScope' | 'revokeDeploymentScope'
	| 'startDeploymentRun' | 'startDeploymentBatch' | 'approveDeploymentPlan'
	| 'listDeploymentRuns' | 'getDeploymentRun' | 'pollDeploymentRun' | 'cancelDeploymentRun' | 'deleteDeploymentRuns';

export class CloudForgeServiceError extends Error {
	constructor(readonly code: string, readonly kind?: string) {
		super(code);
	}
}

function parseObject(bytes: Buffer): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
		if (isRecord(value)) {
			return value;
		}
	} catch {
		// Never log the wire payload.
	}
	throw new CloudForgeServiceError('INVALID_JSON');
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ServiceManifest {
	readonly serviceCommit: string;
	readonly sha256: string;
}

async function verifyPackage(executable: string, manifestPath: string): Promise<ServiceManifest> {
	let manifest: Record<string, unknown>;
	try {
		const file = await open(manifestPath);
		try {
			const bytes = Buffer.alloc(maxHeaderBytes + 1);
			const { bytesRead } = await file.read(bytes);
			if (bytesRead > maxHeaderBytes) {
				throw new CloudForgeServiceError('MANIFEST_TOO_LARGE');
			}
			manifest = parseObject(bytes.subarray(0, bytesRead));
		} finally {
			await file.close();
		}
	} catch (error) {
		if (error instanceof CloudForgeServiceError) {
			throw error;
		}
		throw new CloudForgeServiceError('MANIFEST_UNAVAILABLE');
	}

	const { architecture, serviceCommit, sha256 } = manifest;
	if (architecture !== 'x64' || typeof serviceCommit !== 'string' || !commitPattern.test(serviceCommit) || typeof sha256 !== 'string' || !hashPattern.test(sha256)) {
		throw new CloudForgeServiceError('INVALID_MANIFEST');
	}
	if (manifest.protocolVersion !== protocolVersion) {
		throw new CloudForgeServiceError('PROTOCOL_MISMATCH');
	}

	const hash = createHash('sha256');
	try {
		for await (const bytes of createReadStream(executable)) {
			hash.update(bytes);
		}
	} catch {
		throw new CloudForgeServiceError('SERVICE_UNAVAILABLE');
	}
	if (hash.digest('hex') !== sha256) {
		throw new CloudForgeServiceError('SERVICE_HASH_MISMATCH');
	}
	return { serviceCommit, sha256 };
}

export async function readCloudForgeInitializeReply(stream: AsyncIterable<Buffer>, expectedCommit: string): Promise<void> {
	let header = Buffer.alloc(0);
	let body: Buffer | undefined;
	let offset = 0;
	for await (const rawChunk of stream) {
		let chunk = rawChunk;
		if (!body) {
			const prefix = chunk.subarray(0, maxHeaderBytes - header.length);
			const previousHeaderLength = header.length;
			header = Buffer.concat([header, prefix]);
			const delimiter = header.indexOf(headerEnd);
			if (delimiter === -1) {
				if (header.length >= maxHeaderBytes) {
					throw new CloudForgeServiceError('INVALID_FRAME_HEADER');
				}
				continue;
			}

			const line = header.subarray(0, delimiter).toString('latin1');
			const length = /^Content-Length: ([0-9]+)$/.exec(line)?.[1];
			const bodyLength = length === undefined ? 0 : Number(length);
			if (!Number.isSafeInteger(bodyLength) || bodyLength <= 0 || bodyLength > maxResponseBytes) {
				throw new CloudForgeServiceError('INVALID_FRAME_LENGTH');
			}
			body = Buffer.alloc(bodyLength);
			chunk = chunk.subarray(delimiter + headerEnd.length - previousHeaderLength);
		}

		if (chunk.length > body.length - offset) {
			throw new CloudForgeServiceError('UNEXPECTED_SERVICE_OUTPUT');
		}
		offset += chunk.copy(body, offset);
		if (offset !== body.length) {
			continue;
		}

		const reply = parseObject(body);
		if (reply.jsonrpc !== '2.0' || reply.id !== requestId || (reply.result === undefined) === (reply.error === undefined)) {
			throw new CloudForgeServiceError('INVALID_INITIALIZE_RESPONSE');
		}
		if (isRecord(reply.error)) {
			if (reply.error.code === -32001) {
				throw new CloudForgeServiceError('PROTOCOL_MISMATCH');
			}
			if (reply.error.code === -32002) {
				throw new CloudForgeServiceError('SERVICE_COMMIT_MISMATCH');
			}
			throw new CloudForgeServiceError('INITIALIZE_REJECTED');
		}
		if (!isRecord(reply.result)) {
			throw new CloudForgeServiceError('INVALID_INITIALIZE_RESPONSE');
		}
		if (reply.result.protocolVersion !== protocolVersion) {
			throw new CloudForgeServiceError('PROTOCOL_MISMATCH');
		}
		if (reply.result.serviceCommit !== expectedCommit) {
			throw new CloudForgeServiceError('SERVICE_COMMIT_MISMATCH');
		}
		return;
	}
	throw new CloudForgeServiceError('SERVICE_EOF_BEFORE_INITIALIZE');
}

async function withTimeout<T>(operation: Promise<T>, ms: number, code: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			operation,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new CloudForgeServiceError(code)), ms);
			})
		]);
	} finally {
		clearTimeout(timer);
	}
}

function frameRequest(id: string, method: string, params: Record<string, unknown>): Buffer {
	const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }), 'utf8');
	if (body.length > maxRequestBytes) {
		throw new CloudForgeServiceError('LIMIT_EXCEEDED');
	}
	return Buffer.concat([Buffer.from('Content-Length: ' + body.length + '\r\n\r\n'), body]);
}

/** Refinements of INVALID_STATE that keep their own code. */
const refinedStateErrors: ReadonlySet<string> = new Set([
	'RECOVERY_REQUIRED', 'RESTORE_BLOCKED', 'HISTORY_BUSY', 'STILL_DEPLOYED',
	'WRONG_PASSWORD', 'PACKAGE_DAMAGED', 'SECRET_UNREADABLE', 'FILE_IN_USE', 'DISK_FULL',
]);

/** Maps a JSON-RPC error object to a fixed code. Service messages are never passed on. */
export function safeServiceError(error: unknown): CloudForgeServiceError {
	if (!isRecord(error)) {
		return new CloudForgeServiceError('SERVICE_ERROR');
	}
	const kind = isRecord(error.data) && typeof error.data.kind === 'string' ? error.data.kind : undefined;
	switch (error.code) {
		case -32001: return new CloudForgeServiceError('PROTOCOL_MISMATCH', 'PROTOCOL_MISMATCH');
		case -32002: return new CloudForgeServiceError('SERVICE_COMMIT_MISMATCH', 'SERVICE_COMMIT_MISMATCH');
		// Restore Center refinements of INVALID_STATE / WORKSPACE_UNAVAILABLE keep their own code, so the
		// desktop can say "interrupted restore" or "rolled back" instead of a generic failure.
		case -32003: return kind !== undefined && refinedStateErrors.has(kind) ? new CloudForgeServiceError(kind, kind) : new CloudForgeServiceError('INVALID_STATE', 'INVALID_STATE');
		// Deploy refusals share this code. A running apply is INVALID_STATE; a scope check stays SCOPE_DENIED.
		case -32004: return kind === 'INVALID_STATE'
			? new CloudForgeServiceError('INVALID_STATE', 'INVALID_STATE')
			: new CloudForgeServiceError('SCOPE_DENIED', 'SCOPE_DENIED');
		case -32005: return new CloudForgeServiceError('STALE_SOURCE', 'STALE_SOURCE');
		case -32006: return new CloudForgeServiceError('UNSUPPORTED_FORMAT', 'UNSUPPORTED_FORMAT');
		case -32007: return kind === 'RESTORE_ROLLED_BACK' ? new CloudForgeServiceError(kind, kind) : new CloudForgeServiceError('WORKSPACE_UNAVAILABLE', 'WORKSPACE_UNAVAILABLE');
		case -32008: return new CloudForgeServiceError('LIMIT_EXCEEDED', 'LIMIT_EXCEEDED');
		case -32009: return new CloudForgeServiceError('CONSENT_REQUIRED', 'CONSENT_REQUIRED');
		case -32010: return new CloudForgeServiceError('ALREADY_EXISTS', 'ALREADY_EXISTS');
		case -32011: return new CloudForgeServiceError('SCHEMA_UNAVAILABLE', 'SCHEMA_UNAVAILABLE');
		case -32012: return new CloudForgeServiceError('REGISTRY_UNAVAILABLE', 'REGISTRY_UNAVAILABLE');
		case -32018: return new CloudForgeServiceError('IDEMPOTENCY_CONFLICT', 'IDEMPOTENCY_CONFLICT');
		case -32019: return new CloudForgeServiceError('PLAN_MISMATCH', 'PLAN_MISMATCH');
		case -32020: return new CloudForgeServiceError('DEPLOYMENT_UNSAFE', 'DEPLOYMENT_UNSAFE');
		case -32602: return kind === 'INVALID_PARAMS' ? new CloudForgeServiceError('INVALID_PARAMS', kind) : new CloudForgeServiceError('SERVICE_ERROR', kind);
		default: return new CloudForgeServiceError('SERVICE_ERROR', kind);
	}
}

class CloudForgeResponseReader {
	private buffer = Buffer.alloc(0);
	private readonly messages: Record<string, unknown>[] = [];
	private readonly waiters: { resolve: (message: Record<string, unknown>) => void; reject: (error: Error) => void }[] = [];
	private failure: Error | undefined;

	constructor(
		private readonly stream: NodeJS.ReadableStream,
		private readonly onFailure: (error: Error) => void
	) {
		stream.on('data', this.onData);
		stream.on('end', this.onEnd);
		stream.on('error', this.onError);
	}

	readMessage(): Promise<Record<string, unknown>> {
		const queued = this.messages.shift();
		if (queued !== undefined) {
			return Promise.resolve(queued);
		}
		if (this.failure) {
			return Promise.reject(this.failure);
		}
		return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
	}

	dispose(): void {
		this.stream.off('data', this.onData);
		this.stream.off('end', this.onEnd);
		this.stream.off('error', this.onError);
		this.fail(new CloudForgeServiceError('SERVICE_STOPPED'));
	}

	private readonly onData = (chunk: Buffer): void => {
		this.buffer = Buffer.concat([this.buffer, chunk]);
		this.parseFrames();
	};

	private readonly onEnd = (): void => this.fail(new CloudForgeServiceError('SERVICE_EOF'));
	private readonly onError = (): void => this.fail(new CloudForgeServiceError('SERVICE_STDOUT_FAILED'));

	private parseFrames(): void {
		try {
			while (!this.failure) {
				const delimiter = this.buffer.indexOf(headerEnd);
				if (delimiter === -1) {
					if (this.buffer.length >= maxHeaderBytes) {
						throw new CloudForgeServiceError('INVALID_FRAME_HEADER');
					}
					return;
				}
				if (delimiter > maxHeaderBytes) {
					throw new CloudForgeServiceError('INVALID_FRAME_HEADER');
				}
				const header = this.buffer.subarray(0, delimiter).toString('latin1');
				const length = /^Content-Length: ([0-9]+)$/.exec(header)?.[1];
				const bodyLength = length === undefined ? 0 : Number(length);
				if (!Number.isSafeInteger(bodyLength) || bodyLength <= 0 || bodyLength > maxResponseBytes) {
					throw new CloudForgeServiceError('INVALID_FRAME_LENGTH');
				}
				const frameLength = delimiter + headerEnd.length + bodyLength;
				if (this.buffer.length < frameLength) {
					return;
				}
				const body = this.buffer.subarray(delimiter + headerEnd.length, frameLength);
				this.buffer = this.buffer.subarray(frameLength);
				const message = parseObject(body);
				const waiter = this.waiters.shift();
				if (waiter) {
					waiter.resolve(message);
				} else if (this.messages.length < maxQueuedResponses) {
					// Concurrent responses can coalesce in a single stdout chunk before the pump re-awaits.
					this.messages.push(message);
				} else {
					throw new CloudForgeServiceError('UNEXPECTED_SERVICE_OUTPUT');
				}
			}
		} catch (error) {
			this.fail(error instanceof Error ? error : new CloudForgeServiceError('INVALID_FRAME'));
		}
	}

	private fail(error: Error): void {
		if (this.failure) {
			return;
		}
		this.failure = error;
		this.messages.length = 0;
		for (const waiter of this.waiters.splice(0)) {
			waiter.reject(error);
		}
		this.onFailure(error);
	}
}

interface PendingRpc {
	readonly resolve: (value: unknown) => void;
	readonly reject: (error: Error) => void;
	readonly timer: ReturnType<typeof setTimeout>;
}

type SpawnServiceProcess = (
	command: string,
	args: readonly string[],
	options: {
		readonly cwd: string;
		readonly env: Record<string, string>;
		readonly shell: false;
		readonly windowsHide: true;
		readonly stdio: ['pipe', 'pipe', 'pipe'];
	}
) => ChildProcessWithoutNullStreams;

export class CloudForgeServiceProcess {
	private child: ChildProcessWithoutNullStreams | undefined;
	private closed: Promise<void> | undefined;
	private stopping = false;
	private startPromise: Promise<void> | undefined;
	private stopPromise: Promise<void> | undefined;
	private responseReader: CloudForgeResponseReader | undefined;
	private readonly pendingRequests = new Map<string, PendingRpc>();
	private readonly timedOutRequestIds = new Set<string>();
	private nextRequestId = 0;
	private ready = false;

	constructor(
		private readonly appRoot: string,
		private readonly logService: ILogService,
		private readonly spawnProcess: SpawnServiceProcess = spawn,
		private readonly extraArgs: readonly string[] = []
	) { }

	/** It did not start, or it stopped by itself. It never comes back: a new one has to be made. */
	get ended(): boolean {
		return this.stopping;
	}

	start(): Promise<void> {
		return this.startPromise ??= this.startCore();
	}

	private async startCore(): Promise<void> {
		const directory = join(this.appRoot, 'cloudforge-service');
		const executable = join(directory, 'cloudforge-service.exe');
		try {
			const { serviceCommit } = await verifyPackage(executable, join(directory, 'manifest.json'));
			if (this.stopping) {
				return;
			}

			const child = this.child = this.spawnProcess(executable, [...this.extraArgs], {
				cwd: directory,
				env: cloudForgeServiceEnvironment(process.env),
				shell: false,
				windowsHide: true,
				stdio: ['pipe', 'pipe', 'pipe']
			});
			this.closed = new Promise<void>(resolve => child.once('close', () => resolve()));
			child.stderr.resume();
			child.stdin.on('error', () => { /* The reply/exit path handles a closed pipe. */ });
			const started = new Promise<void>((resolve, reject) => {
				child.once('spawn', resolve);
				child.on('error', () => reject(new CloudForgeServiceError('SERVICE_SPAWN_FAILED')));
			});

			let reader: CloudForgeResponseReader | undefined;
			await withTimeout((async () => {
				await started;
				if (this.stopping) {
					return;
				}
				reader = this.responseReader = new CloudForgeResponseReader(child.stdout, error => {
					if (!this.stopping) {
						this.logService.error('[CloudForge Service] ' + (error instanceof CloudForgeServiceError ? error.code : 'SERVICE_PROTOCOL_FAILED'));
						this.failAllPending(error);
						void this.stop();
					}
				});
				const replyPromise = reader.readMessage();
				child.stdin.write(frameRequest(requestId, 'initialize', { supportedProtocolVersions: [protocolVersion], expectedServiceCommit: serviceCommit }));
				const reply = await replyPromise;
				if (reply.jsonrpc !== '2.0' || reply.id !== requestId || (reply.result === undefined) === (reply.error === undefined)) {
					throw new CloudForgeServiceError('INVALID_INITIALIZE_RESPONSE');
				}
				if (reply.error !== undefined) {
					const error = safeServiceError(reply.error);
					throw new CloudForgeServiceError(error.code);
				}
				if (!isRecord(reply.result)) {
					throw new CloudForgeServiceError('INVALID_INITIALIZE_RESPONSE');
				}
				if (reply.result.protocolVersion !== protocolVersion) {
					throw new CloudForgeServiceError('PROTOCOL_MISMATCH');
				}
				if (reply.result.serviceCommit !== serviceCommit) {
					throw new CloudForgeServiceError('SERVICE_COMMIT_MISMATCH');
				}
			})(), initializeTimeoutMs, 'INITIALIZE_TIMEOUT');
			if (this.stopping || !reader) {
				return;
			}

			this.ready = true;
			void this.pumpResponses(reader);
			void this.closed.then(() => {
				if (!this.stopping) {
					this.logService.error('[CloudForge Service] SERVICE_EXITED');
				}
			});
			this.logService.info('[CloudForge Service] Initialized protocol ' + protocolVersion + ', service ' + serviceCommit + ', PID ' + child.pid);
		} catch (error) {
			if (!this.stopping) {
				this.logService.error('[CloudForge Service] ' + (error instanceof CloudForgeServiceError ? error.message : 'SERVICE_START_FAILED'));
				await this.stop();
			}
		}
	}

	async call(method: CloudForgeServiceMethod | CloudForgeBrokerMethod | CloudForgeCoordinatorMethod, params: Record<string, unknown>, timeoutMs = requestTimeoutMs): Promise<unknown> {
		await this.startPromise;
		const child = this.child;
		if (!this.ready || this.stopping || !child || !this.responseReader) {
			throw new CloudForgeServiceError('SERVICE_UNAVAILABLE');
		}
		if (this.pendingRequests.size >= maxPendingRequests) {
			throw new CloudForgeServiceError('LIMIT_EXCEEDED');
		}
		const id = 'request-' + (++this.nextRequestId);
		const frame = frameRequest(id, method, params);
		return new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => {
				if (!this.pendingRequests.delete(id)) {
					return;
				}
				this.recordTimedOutRequestId(id);
				reject(new CloudForgeServiceError('REQUEST_TIMEOUT'));
			}, timeoutMs);
			this.pendingRequests.set(id, { resolve, reject, timer });
			const onStdinFailure = (): void => {
				if (!this.pendingRequests.delete(id)) {
					return;
				}
				clearTimeout(timer);
				void this.stop();
				reject(new CloudForgeServiceError('SERVICE_STDIN_FAILED'));
			};
			try {
				child.stdin.write(frame, error => {
					if (error) {
						onStdinFailure();
					}
				});
			} catch {
				onStdinFailure();
			}
		});
	}

	stop(): Promise<void> {
		this.stopping = true;
		return this.stopPromise ??= this.shutdown();
	}

	private async pumpResponses(reader: CloudForgeResponseReader): Promise<void> {
		try {
			while (!this.stopping) {
				const response = await reader.readMessage();
				if (
					response.jsonrpc !== '2.0'
					|| typeof response.id !== 'string'
					|| (response.result === undefined) === (response.error === undefined)
				) {
					this.failProtocolError();
					return;
				}
				const pending = this.pendingRequests.get(response.id);
				if (pending) {
					this.pendingRequests.delete(response.id);
					clearTimeout(pending.timer);
					if (response.error !== undefined) {
						pending.reject(safeServiceError(response.error));
					} else {
						pending.resolve(response.result);
					}
					continue;
				}
				if (this.timedOutRequestIds.delete(response.id)) {
					continue;
				}
				this.failProtocolError();
				return;
			}
		} catch (error) {
			const failure = error instanceof Error ? error : new CloudForgeServiceError('SERVICE_PROTOCOL_FAILED');
			this.failAllPending(failure);
			if (!this.stopping) {
				void this.stop();
			}
		}
	}

	private failProtocolError(): void {
		if (!this.stopping) {
			this.logService.error('[CloudForge Service] INVALID_RPC_RESPONSE');
		}
		this.failAllPending(new CloudForgeServiceError('INVALID_RPC_RESPONSE'));
		void this.stop();
	}

	private failAllPending(error: Error): void {
		if (this.pendingRequests.size === 0) {
			return;
		}
		const entries = [...this.pendingRequests.values()];
		this.pendingRequests.clear();
		for (const pending of entries) {
			clearTimeout(pending.timer);
			pending.reject(error);
		}
	}

	private recordTimedOutRequestId(id: string): void {
		this.timedOutRequestIds.add(id);
		if (this.timedOutRequestIds.size > maxTimedOutRequestIds) {
			const oldest = this.timedOutRequestIds.values().next().value;
			if (oldest !== undefined) {
				this.timedOutRequestIds.delete(oldest);
			}
		}
	}

	private async shutdown(): Promise<void> {
		this.ready = false;
		this.failAllPending(new CloudForgeServiceError('SERVICE_STOPPED'));
		this.timedOutRequestIds.clear();
		this.responseReader?.dispose();
		const { child, closed } = this;
		if (!child || !closed) {
			return;
		}

		child.stdin.end();
		try {
			await withTimeout(closed, shutdownTimeoutMs, 'SHUTDOWN_TIMEOUT');
		} catch {
			child.kill();
			try {
				await withTimeout(closed, shutdownTimeoutMs, 'TERMINATION_TIMEOUT');
			} catch {
				this.logService.error('[CloudForge Service] TERMINATION_TIMEOUT');
			}
		}
	}
}
