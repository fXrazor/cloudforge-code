/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import type * as electron from 'electron';
import * as sinon from 'sinon';
import { Emitter, Event } from '../../../base/common/event.js';
import { join } from '../../../base/common/path.js';
import { URI } from '../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { NullLogService } from '../../../platform/log/common/log.js';
import type { ICodeWindow } from '../../../platform/window/electron-main/window.js';
import { toWorkspaceFolder, type IResolvedWorkspace } from '../../../platform/workspace/common/workspace.js';
import { CloudForgeServiceError, type CloudForgeCoordinatorMethod, type CloudForgeServiceMethod } from '../../electron-main/cloudForgeService.js';
import { buildCoordinatorApprovalConfirmation, buildDeploymentConfirmation, CloudForgeServiceBroker, resolveCloudForgeWindowScope, validateCloudForgeCoordinatorParams, validateCloudForgeServiceParams, type CloudForgeCallResult, type ICloudForgeServiceConnection } from '../../electron-main/cloudForgeServiceChannel.js';

const workspaceId = 'workspace-0123456789abcdef0123456789abcdef';
const contosoWorkspace = 'C:\\Projects\\Contoso Platform\\Contoso Platform.code-workspace';
const fabrikamWorkspace = 'D:\\Work\\Fabrikam\\Fabrikam.code-workspace';

function fsPath(path: string): string {
	return URI.file(path).fsPath;
}

function workspace(configPath: string): ICodeWindow['openedWorkspace'] {
	return { id: configPath, configPath: URI.file(configPath) };
}

function resolved(configPath: string, folders: readonly URI[], remoteAuthority?: string): IResolvedWorkspace {
	return { id: configPath, configPath: URI.file(configPath), folders: folders.map(toWorkspaceFolder), remoteAuthority };
}

type AnyCloudForgeMethod = CloudForgeServiceMethod | CloudForgeCoordinatorMethod;
type Reply = (method: AnyCloudForgeMethod, params: Record<string, unknown>) => unknown;

interface ServiceCall {
	readonly method: AnyCloudForgeMethod;
	readonly params: Record<string, unknown>;
	readonly timeoutMs?: number;
}

class FakeService implements ICloudForgeServiceConnection {
	readonly calls: ServiceCall[] = [];
	constructor(private readonly reply: Reply) { }
	async start(): Promise<void> { }
	async stop(): Promise<void> { }
	async call(method: AnyCloudForgeMethod, params: Record<string, unknown>, timeoutMs?: number): Promise<unknown> {
		this.calls.push(timeoutMs === undefined ? { method, params } : { method, params, timeoutMs });
		return this.reply(method, params);
	}
}

interface FakeWindow {
	readonly id: number;
	readonly openedWorkspace: ICodeWindow['openedWorkspace'];
	readonly resolved?: IResolvedWorkspace;
}

const contosoWindow: FakeWindow = {
	id: 1,
	openedWorkspace: workspace(contosoWorkspace),
	resolved: resolved(contosoWorkspace, [
		URI.file('C:\\Projects\\Contoso Platform'),
		URI.file('C:\\Projects\\Contoso Platform\\repos\\infra'),
		URI.file('C:\\Projects\\platform-infra')
	])
};

const fabrikamWindow: FakeWindow = {
	id: 2,
	openedWorkspace: workspace(fabrikamWorkspace),
	resolved: resolved(fabrikamWorkspace, [URI.file('D:\\Work\\Fabrikam'), URI.file('D:\\Work\\fabrikam-network')])
};

function createBroker(windows: readonly FakeWindow[], options: { readonly reply?: Reply; readonly picked?: readonly string[]; readonly defaultFolder?: string; readonly saveTo?: string; readonly confirm?: boolean | readonly { readonly response: number; readonly checkboxChecked: boolean }[] } = {}) {
	const services = new Map<number, FakeService>();
	const dialogs: electron.OpenDialogOptions[] = [];
	const saveDialogs: electron.SaveDialogOptions[] = [];
	const messageBoxes: electron.MessageBoxOptions[] = [];
	const pending = [...windows];
	const broker = new CloudForgeServiceBroker(
		'C:\\app',
		new NullLogService(),
		{
			onDidOpenWindow: Event.None,
			onDidDestroyWindow: Event.None,
			getWindows: () => windows,
			getWindowById: id => {
				const window = windows.find(candidate => candidate.id === id);
				return window ? { openedWorkspace: window.openedWorkspace, win: null } : undefined;
			}
		},
		{
			resolveLocalWorkspace: async configPath => windows.find(window => window.resolved?.configPath.toString() === configPath.toString())?.resolved
		},
		{
			showOpenDialog: async dialogOptions => {
				dialogs.push(dialogOptions);
				return options.picked ? { canceled: false, filePaths: [...options.picked] } : { canceled: true, filePaths: [] };
			},
			showSaveDialog: async dialogOptions => {
				saveDialogs.push(dialogOptions);
				return { canceled: options.saveTo === undefined, filePath: options.saveTo ?? '' };
			},
			showMessageBox: async boxOptions => {
				messageBoxes.push(boxOptions);
				if (Array.isArray(options.confirm)) {
					return options.confirm[messageBoxes.length - 1] ?? { response: 0, checkboxChecked: false };
				}
				return { response: options.confirm ? 1 : 0, checkboxChecked: options.confirm === true };
			}
		},
		() => {
			const window = pending.shift()!;
			const service = new FakeService(options.reply ?? (() => ({})));
			services.set(window.id, service);
			return service;
		},
		options.defaultFolder === undefined ? undefined : async () => options.defaultFolder || undefined
	);
	const call = (windowId: number, method: string, params: unknown) => broker.call<CloudForgeCallResult>(`window:${windowId}`, method, params);
	const callsByWindow = () => Object.fromEntries([...services].map(([id, service]) => [id, service.calls]));
	return { broker, call, callsByWindow, dialogs, saveDialogs, messageBoxes };
}

suite('CloudForgeServiceChannel', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('keeps the environment a secret belongs to, and never takes a made secret from the window', () => {
		const base = { workspaceId, architectureId: 'architecture-1', expectedSourceRevision: 'a'.repeat(64), name: 'db_password' };
		const input = (params: Record<string, unknown>) => validateCloudForgeServiceParams('studioInput', { ...base, ...params });
		const file = 'prod.tfvars';
		for (const kept of [
			{ action: 'store', value: 'typed', file }, { action: 'store', value: 'typed' },
			{ action: 'forget', file }, { action: 'forget' },
			{ action: 'generate', value: 24, file }, { action: 'generate', value: 32 },
			{ action: 'copy', file }, { action: 'copy' },
			{ action: 'claimState', value: true, file }, { action: 'claimState', value: false, file },
		]) {
			assert.deepStrictEqual(input(kept), { ...base, ...kept });
		}
		for (const refused of [
			{ action: 'store', value: 'typed', file: '../prod.tfvars' }, { action: 'forget', file: 'main.tf' }, { action: 'copy', file: 'a/b.tfvars' },
			{ action: 'generate', value: 8 }, { action: 'generate', value: 65 }, { action: 'generate', value: 24.5 }, { action: 'generate', value: 'chosen by the window' }, { action: 'generate' },
			{ action: 'claimState', value: true }, { action: 'claimState', value: 'yes', file },
		]) {
			assert.strictEqual(input(refused), undefined, JSON.stringify(refused));
		}

		const accepted: readonly [string, Record<string, unknown>][] = [
			['createSshKey', { workspaceId, name: 'web_vm', algorithm: 'ed25519' }],
			['createSshKey', { workspaceId, name: 'web_vm', algorithm: 'rsa4096' }],
			['saveSshKeyFile', { workspaceId, secretId: 'sec_1' }],
			['saveSshKeyFile', { workspaceId, secretId: 'sec_1', passphrase: 'a phrase' }],
			['generateProjectSecret', { workspaceId, varName: 'db_password', label: 'Database', length: 32 }],
			['copyProjectSecret', { workspaceId, secretId: 'sec_1' }],
		];
		for (const [method, params] of accepted) {
			assert.deepStrictEqual(validateCloudForgeServiceParams(method as CloudForgeServiceMethod, params), params);
		}
		const rejected: readonly [string, Record<string, unknown>][] = [
			['createSshKey', { workspaceId, name: '../id_rsa', algorithm: 'ed25519' }],
			['createSshKey', { workspaceId, name: 'web_vm', algorithm: 'dsa' }],
			['createSshKey', { workspaceId, name: 'web_vm', algorithm: 'ed25519', path: 'C:\\' }],
			['saveSshKeyFile', { workspaceId, secretId: 'sec_1', passphrase: '' }],
			['saveSshKeyFile', { workspaceId, secretId: 'sec_1', path: 'C:\\Windows' }],
			['generateProjectSecret', { workspaceId, varName: 'db_password', label: 'Database', length: 32, value: 'mine' }],
			['generateProjectSecret', { workspaceId, varName: 'db password', label: 'Database', length: 32 }],
			['copyProjectSecret', { workspaceId }],
		];
		for (const [method, params] of rejected) {
			assert.strictEqual(validateCloudForgeServiceParams(method as CloudForgeServiceMethod, params), undefined, method + JSON.stringify(params));
		}
	});

	test('accepts the delete, restore and permanent delete requests only in their exact form', () => {
		const architectureId = 'architecture-1';
		const deletedId = 'deleted-0123456789abcdef';
		const accepted: readonly [string, Record<string, unknown>][] = [
			['deleteArchitecture', { workspaceId, architectureId }],
			['previewArchitectureDelete', { workspaceId, architectureId }],
			['listDeletedArchitectures', { workspaceId }],
			['restoreDeletedArchitecture', { workspaceId, deletedId }],
			['restoreDeletedArchitecture', { workspaceId, deletedId, name: 'linux-vm restored' }],
			['discardDeletedArchitecture', { workspaceId, deletedId, force: true }],
			['previewProjectDelete', { workspaceId }],
			['purgeProjectData', { workspaceId, force: false }],
		];
		assert.deepStrictEqual(accepted.map(([method, params]) => validateCloudForgeServiceParams(method, params)), accepted.map(([, params]) => params));
		const rejected: readonly [string, Record<string, unknown>][] = [
			['deleteArchitecture', { workspaceId, architectureId, force: true }],
			['restoreDeletedArchitecture', { workspaceId, deletedId: '..' }],
			['restoreDeletedArchitecture', { workspaceId, deletedId, name: '../outside' }],
			['discardDeletedArchitecture', { workspaceId, deletedId, force: 'yes' }],
			['purgeProjectData', { workspaceId, path: 'C:\\' }],
		];
		assert.deepStrictEqual(rejected.map(([method, params]) => validateCloudForgeServiceParams(method, params)), rejected.map(() => undefined));
	});

	test('accepts only absolute, bounded open-workspace paths', () => {
		assert.ok(validateCloudForgeServiceParams('openWorkspace', { rootPath: process.cwd() }));
		assert.strictEqual(validateCloudForgeServiceParams('openWorkspace', { rootPath: 'relative\\folder' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('openWorkspace', { rootPath: process.cwd(), extra: true }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('openWorkspace', { rootPath: 'C:\\folder\0bad' }), undefined);
	});

	test('restricts workspace calls to the selected opaque IDs and supported methods', () => {
		assert.deepStrictEqual(
			validateCloudForgeServiceParams('chooseTerraformRoot', { workspaceId: 'workspace-1', candidateId: 'root-1' }),
			{ workspaceId: 'workspace-1', candidateId: 'root-1' }
		);
		assert.strictEqual(validateCloudForgeServiceParams('chooseTerraformRoot', { workspaceId: 'workspace-1', candidateId: 'root-1', rootPath: process.cwd() }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('readArchitecture', { workspaceId: 'workspace-1', architectureId: 'architecture-1', expectedSourceRevision: 'stale' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('initialize', { supportedProtocolVersions: [1] }), undefined);
	});

	test('accepts the Stage 2 parameters the extension may send', () => {
		const selections = [{ candidateId: 'root-1', displayName: 'Hub network' }];
		assert.deepStrictEqual([
			validateCloudForgeServiceParams('createProject', { name: 'Contoso Platform' }),
			validateCloudForgeServiceParams('openProject', {}),
			validateCloudForgeServiceParams('grantProject', {}),
			validateCloudForgeServiceParams('forgetProjectAccess', {}),
			validateCloudForgeServiceParams('installGit', {}),
			validateCloudForgeServiceParams('createWorkspaceFile', { workspaceId }),
			validateCloudForgeServiceParams('inspectRepository', { workspaceId, workspaceFolderIndex: 2 }),
			validateCloudForgeServiceParams('importRepository', { workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections }),
			validateCloudForgeServiceParams('importRepository', { workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, remote: 'https://github.com/contoso/infra.git' }),
			validateCloudForgeServiceParams('importRepository', { workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, mode: 'copy', includeTfvars: true }),
			validateCloudForgeServiceParams('importRepository', { workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, mode: 'link', includeTfvars: false }),
			validateCloudForgeServiceParams('removeRepository', { workspaceId, repositoryId: `${workspaceId}-repository-1` }),
		], [
			{ name: 'Contoso Platform' },
			{},
			{},
			{},
			{},
			{ workspaceId },
			{ workspaceId, workspaceFolderIndex: 2 },
			{ workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections },
			{ workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, remote: 'https://github.com/contoso/infra.git' },
			{ workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, mode: 'copy', includeTfvars: true },
			{ workspaceId, inspectionId: `${workspaceId}-inspection-1`, selections, mode: 'link' },
			{ workspaceId, repositoryId: `${workspaceId}-repository-1` },
		]);
	});

	test('rejects broker-owned paths and malformed Stage 2 parameters from the extension', () => {
		const inspectionId = `${workspaceId}-inspection-1`;
		const selection = { candidateId: 'root-1', displayName: 'Hub network' };
		const rejected: [string, unknown][] = [
			['createProject', { name: 'Contoso', parentPath: 'C:\\Projects' }],
			['createProject', { name: '..' }],
			['createProject', { name: 'nested\\name' }],
			['createProject', { name: '' }],
			['createProject', { name: 'x'.repeat(256) }],
			['openProject', { projectPath: 'C:\\Projects\\Contoso' }],
			['grantProject', { workspaceFolders: ['C:\\Projects\\Contoso'] }],
			['forgetProjectAccess', { projectPath: 'C:\\Projects\\Contoso' }],
			['installGit', { arguments: ['--force'] }],
			['inspectRepository', { workspaceId, folderPath: 'C:\\Windows' }],
			['inspectRepository', { workspaceId, workspaceFolderIndex: -1 }],
			['inspectRepository', { workspaceId, workspaceFolderIndex: 1.5 }],
			['inspectRepository', { workspaceId, workspaceFolderIndex: '1' }],
			['importRepository', { workspaceId, inspectionId, selections: [] }],
			['importRepository', { workspaceId, inspectionId, selections: Array.from({ length: 33 }, () => selection) }],
			['importRepository', { workspaceId, inspectionId, selections: [{ ...selection, rootPath: ['envs'] }] }],
			['importRepository', { workspaceId, inspectionId, selections: [{ candidateId: 'root-1', displayName: '' }] }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], remote: 'https://example.com/\nrepo' }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], remote: 'x'.repeat(2049) }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], folderPath: 'C:\\repo' }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], mode: 'move' }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], includeTfvars: true }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], mode: 'link', includeTfvars: true }],
			['importRepository', { workspaceId, inspectionId, selections: [selection], mode: 'copy', includeTfvars: 'yes' }],
			['removeRepository', { workspaceId }],
			['createWorkspaceFile', { workspaceId, projectPath: 'C:\\Projects\\Contoso' }],
		];
		assert.deepStrictEqual(rejected.map(([method, params]) => validateCloudForgeServiceParams(method, params)), rejected.map(() => undefined));
	});

	test('accepts the agent, documentation and existing-resource requests only in their exact form', () => {
		const architectureId = 'architecture-1';
		assert.deepStrictEqual(validateCloudForgeServiceParams('setMcpGrantLive', { grantId: 'cfmcp-1234', live: true }), { grantId: 'cfmcp-1234', live: true });
		assert.strictEqual(validateCloudForgeServiceParams('setMcpGrantLive', { grantId: 'cfmcp-1234', live: 'yes' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('renewMcpGrant', { grantId: 'cfmcp-1234', ttlMinutes: 1440 }), { grantId: 'cfmcp-1234', ttlMinutes: 1440 });
		assert.strictEqual(validateCloudForgeServiceParams('renewMcpGrant', { grantId: 'cfmcp-1234', ttlMinutes: 1441 }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('readLiveAgents', { workspaceId, architectureId, sinceSequence: 0 }), { workspaceId, architectureId, sinceSequence: 0 });
		assert.strictEqual(validateCloudForgeServiceParams('readLiveAgents', { workspaceId, architectureId, sinceSequence: -1 }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('answerLiveCanvas', { workspaceId, architectureId, id: 3, answer: { applied: true } }), { workspaceId, architectureId, id: 3, answer: { applied: true } });
		assert.strictEqual(validateCloudForgeServiceParams('answerLiveCanvas', { workspaceId, architectureId, id: 3, answer: 'yes' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('answerLiveCanvas', { workspaceId, architectureId, id: 3, answer: { text: 'x'.repeat(500_000) } }), undefined);
		const search = { query: 'Which subnets can this NSG use?', mode: 'online', cacheMegabytes: 20, tokens: 1000 };
		assert.deepStrictEqual(validateCloudForgeServiceParams('searchKnowledge', search), search);
		assert.deepStrictEqual(validateCloudForgeServiceParams('recallLibrary', { query: 'linux vm' }), { query: 'linux vm' });
		assert.strictEqual(validateCloudForgeServiceParams('recallLibrary', { query: 'x'.repeat(6001) }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('searchKnowledge', { ...search, mode: 'https://example.com' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('searchKnowledge', { ...search, query: 'x'.repeat(6001) }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listAzureExistingResources', { workspaceId, resourceType: 'Microsoft.Compute/disks' }), { workspaceId, resourceType: 'Microsoft.Compute/disks' });
		assert.strictEqual(validateCloudForgeServiceParams('listAzureExistingResources', { workspaceId, resourceType: '--query' }), undefined);
		const item = { type: 'aws_vpc', id: 'vpc-1', name: 'Shop' };
		const listing = { workspaceId, architectureId: workspaceId, provider: 'aws', region: 'eu-west-1' };
		const importing = { ...listing, expectedSourceRevision: 'a'.repeat(64), items: [item] };
		assert.deepStrictEqual(validateCloudForgeServiceParams('listCloudResources', listing), listing);
		assert.strictEqual(validateCloudForgeServiceParams('listCloudResources', { ...listing, provider: 'azure' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('generateCloudImport', importing), importing);
		const need = { region: 'uksouth', size: 'Standard_D2s_v5', count: 2, spot: false };
		const limits = { workspaceId, provider: 'azure', needs: [need] };
		assert.deepStrictEqual(validateCloudForgeServiceParams('checkCloudLimits', limits), limits);
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudLimits', { ...limits, needs: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudLimits', { ...limits, needs: [{ ...need, size: 'a&b' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('generateCloudImport', { ...importing, items: [] }), undefined);
		assert.ok(validateCloudForgeServiceParams('generateCloudImport', { ...importing, items: Array(500).fill(item) }));
		assert.strictEqual(validateCloudForgeServiceParams('generateCloudImport', { ...importing, items: Array(501).fill(item) }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('generateCloudImport', { ...importing, items: [{ ...item, id: 'a"\n}' }] }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('deleteArchitecture', { workspaceId, architectureId }), { workspaceId, architectureId });
		assert.strictEqual(validateCloudForgeServiceParams('deleteArchitecture', { workspaceId, architectureId, path: 'x' }), undefined);
	});

	test('accepts Quiz Studio requests by name, without a path, and picks the document itself', async () => {
		const answer = { op: 'answer', sessionId: 's-1', index: 0, answer: { type: 'options', ids: ['D'] } };
		assert.deepStrictEqual(validateCloudForgeServiceParams('study', answer), answer);
		for (const op of ['searchQuestions', 'saveScenario', 'listScenarios', 'getScenario', 'deleteScenario', 'listExhibits', 'saveExhibit', 'importFigure', 'validateScenarioHcl', 'materializeScenario']) {
			assert.deepStrictEqual(validateCloudForgeServiceParams('study', { op }), { op }, `study op ${op} should be allowed`);
		}
		assert.strictEqual(validateCloudForgeServiceParams('study', { op: 'readFile', path: 'C:/x' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('study', { sessionId: 's-1' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('study', { op: 'importText', name: 'x', text: 'x'.repeat(1_500_001) }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('importStudyDocument', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('importStudyDocument', { path: 'C:\\x.pdf' }), undefined);

		const cancelled = createBroker([contosoWindow]);
		assert.strictEqual((await cancelled.call(1, 'importStudyDocument', {})).ok, false);
		assert.deepStrictEqual(cancelled.dialogs.map(dialog => dialog.properties), [['openFile']]);
		assert.deepStrictEqual(cancelled.callsByWindow(), { 1: [] });
		const unc = createBroker([contosoWindow], { picked: ['\\\\server\\share\\bank.pdf'] });
		assert.strictEqual((await unc.call(1, 'importStudyDocument', {})).ok, false);
		assert.deepStrictEqual(unc.callsByWindow(), { 1: [] });
		const local = createBroker([contosoWindow], { picked: ['D:\\Study\\az-104.pdf'], reply: () => ({ importId: 'i-1' }) });
		assert.deepStrictEqual(await local.call(1, 'importStudyDocument', {}), { ok: true, value: { importId: 'i-1' } });
		assert.deepStrictEqual(local.callsByWindow(), { 1: [{ method: 'importStudyDocument', params: { path: 'D:\\Study\\az-104.pdf' } }] });
		await Promise.all([cancelled, unc, local].map(item => item.broker.stop()));
	});

	test('accepts renameArchitecture with a valid name and rejects anything else', () => {
		const architectureId = workspaceId + '-architecture-2';
		assert.deepStrictEqual(validateCloudForgeServiceParams('renameArchitecture', { workspaceId, architectureId, name: 'Hub network' }), { workspaceId, architectureId, name: 'Hub network' });
		assert.strictEqual(validateCloudForgeServiceParams('renameArchitecture', { workspaceId, architectureId, name: '..\\x' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('renameArchitecture', { workspaceId, name: 'Hub' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('renameArchitecture', { workspaceId, architectureId, name: 'Hub', folder: 'x' }), undefined);
	});

	test('accepts createArchitecture names, starter files, and the draft input file', () => {
		const starter = { fileName: 'main.tf', contents: '# Hub\n' };
		const variables = { fileName: 'terraform.tfvars', contents: '# Set your endpoint name before planning.\n' };
		assert.deepStrictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Network' }), { workspaceId, name: 'Network' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Legacy', adoptRootFiles: ['main.tf', 'outputs.tf'] }), { workspaceId, name: 'Legacy', adoptRootFiles: ['main.tf', 'outputs.tf'] });
		assert.strictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Legacy', adoptRootFiles: ['..\\x.tf'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Legacy', adoptRootFiles: ['notes.txt'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Legacy', adoptRootFiles: ['terraform.tfvars'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Legacy', adoptRootFiles: [] }), undefined);
		assert.deepStrictEqual(
			validateCloudForgeServiceParams('createArchitecture', { workspaceId, name: 'Network', files: [starter, { fileName: 'variables.tf.json', contents: '{}' }, variables] }),
			{ workspaceId, name: 'Network', files: [starter, { fileName: 'variables.tf.json', contents: '{}' }, variables] }
		);
		const rejected: unknown[] = [
			{ workspaceId, name: 'Network', files: [{ ...variables, fileName: '..\\terraform.tfvars' }] },
			{ workspaceId, name: 'Network', files: [{ ...variables, fileName: 'unexpected.auto.tfvars' }] },
			{ workspaceId, name: '..' },
			{ workspaceId, name: 'nested\\name' },
			{ workspaceId, name: 'Network', path: 'C:\\Elsewhere' },
			{ workspaceId, name: 'Network', files: [{ fileName: 'notes.txt', contents: '' }] },
			{ workspaceId, name: 'Network', files: [{ fileName: '..\\main.tf', contents: '' }] },
			{ workspaceId, name: 'Network', files: [{ fileName: 'main.tf', contents: 'x'.repeat(2 * 1024 * 1024 + 1) }] },
			{ workspaceId, name: 'Network', files: [{ fileName: 'main.tf', contents: '', mode: 'overwrite' }] },
			{ workspaceId, name: 'Network', files: Array.from({ length: 17 }, (_, index) => ({ fileName: `f${index}.tf`, contents: '' })) },
		];
		assert.deepStrictEqual(rejected.map(params => validateCloudForgeServiceParams('createArchitecture', params)), rejected.map(() => undefined));
	});

	test('validates Restore Center history calls and drops anything the service would refuse', () => {
		const scope = { workspaceId: 'workspace-1', architectureId: 'architecture-1' };
		const revision = '0123456789abcdef0123456789abcdef';
		assert.deepStrictEqual(validateCloudForgeServiceParams('getArchitectureHistory', { ...scope, limit: 400 }), { ...scope, limit: 400 });
		assert.strictEqual(validateCloudForgeServiceParams('getArchitectureHistory', { ...scope, limit: 5000 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getArchitectureHistory', { ...scope, rootPath: process.cwd() }), undefined);
		assert.ok(validateCloudForgeServiceParams('readHistoryFile', { ...scope, revisionId: revision, fileName: 'network.tf' }));
		assert.ok(validateCloudForgeServiceParams('readHistoryFile', { ...scope, revisionId: revision, fileName: 'main.tf.json' }));
		for (const fileName of ['terraform.tfstate', '..\\escape.tf', 'secrets.tfvars', 'C:\\x.tf']) {
			assert.strictEqual(validateCloudForgeServiceParams('readHistoryFile', { ...scope, revisionId: revision, fileName }), undefined, fileName);
		}
		assert.strictEqual(validateCloudForgeServiceParams('getHistoryRevision', { ...scope, revisionId: '../../etc' }), undefined);
		assert.ok(validateCloudForgeServiceParams('compareHistoryRevisions', { ...scope, from: revision, to: 'working' }));
		assert.deepStrictEqual(
			validateCloudForgeServiceParams('recordHistoryRevision', { ...scope, origin: 'ai', operation: 'ai-change', label: 'Added a firewall', agent: { source: 'Learn', task: 'firewall' }, subsystems: ['code'], maxRevisions: 500 }),
			{ ...scope, origin: 'ai', operation: 'ai-change', label: 'Added a firewall', agent: { source: 'Learn', task: 'firewall' }, subsystems: ['code'], maxRevisions: 500 }
		);
		assert.strictEqual(validateCloudForgeServiceParams('recordHistoryRevision', { ...scope, origin: 'ai', agent: { source: 'Learn', apiKey: 'sk-123' } }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('recordHistoryRevision', { ...scope, origin: 'user', subsystems: ['cloud'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('recordHistoryRevision', { ...scope, origin: 'user', maxRevisions: 5 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('recordHistoryRevision', { ...scope, origin: 'user', canvas: 'x'.repeat(1536 * 1024 + 1) }), undefined);
		assert.ok(validateCloudForgeServiceParams('planHistoryRestore', { ...scope, revisionId: revision, scope: 'files', files: ['a.tf'], expectedHeadRevisionId: revision }));
		assert.strictEqual(validateCloudForgeServiceParams('planHistoryRestore', { ...scope, revisionId: revision, scope: 'state' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('planHistoryRestore', { ...scope, revisionId: revision, scope: 'files', files: ['terraform.tfstate'] }), undefined);
		assert.ok(validateCloudForgeServiceParams('applyHistoryRestore', { ...scope, planToken: `hist-${revision}` }));
		assert.strictEqual(validateCloudForgeServiceParams('applyHistoryRestore', { ...scope, planToken: 'hist-guess' }), undefined);
		assert.ok(validateCloudForgeServiceParams('recoverHistoryRestore', { ...scope, mode: 'rollback' }));
		assert.strictEqual(validateCloudForgeServiceParams('recoverHistoryRestore', { ...scope, mode: 'apply' }), undefined);
		assert.ok(validateCloudForgeServiceParams('nameHistoryRevision', { ...scope, revisionId: revision, name: null }));
		assert.deepStrictEqual(validateCloudForgeServiceParams('verifyArchitectureHistory', scope), scope);
		assert.strictEqual(validateCloudForgeServiceParams('verifyArchitectureHistory', { ...scope, repair: true }), undefined);
		const cleanup = { ...scope, what: ['layout', 'daily'], beforeMs: 1_700_000_000_000, utcOffsetMinutes: -120 };
		assert.deepStrictEqual(validateCloudForgeServiceParams('planHistoryCleanup', cleanup), cleanup);
		assert.ok(validateCloudForgeServiceParams('planHistoryCleanup', { ...scope, revisionIds: [revision] }));
		for (const bad of [{}, { what: [] }, { what: ['cloud'] }, { what: ['all'], revisionIds: [revision] }, { revisionIds: ['../x'] }, { what: ['all'], beforeMs: -1 }]) {
			assert.strictEqual(validateCloudForgeServiceParams('planHistoryCleanup', { ...scope, ...bad }), undefined, JSON.stringify(bad));
		}
		assert.ok(validateCloudForgeServiceParams('applyHistoryCleanup', { ...scope, cleanupToken: `clean-${revision}` }));
		assert.strictEqual(validateCloudForgeServiceParams('applyHistoryCleanup', { ...scope, cleanupToken: `hist-${revision}` }), undefined);
	});

	test('recovering a deleted project takes a name and histories, never a path', () => {
		const historyId = '0123456789abcdef0123456789abcdef';
		const params = { name: 'Shop', historyIds: [historyId], location: 'documents' };
		assert.deepStrictEqual(validateCloudForgeServiceParams('listLostProjects', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('listLostProjects', { path: 'C:\\' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('recoverLostProject', params), params);
		for (const bad of [{ name: '..' }, { historyIds: [] }, { historyIds: ['../x'] }, { location: 'C:\\' }, { parentPath: 'C:\\' }]) {
			assert.strictEqual(validateCloudForgeServiceParams('recoverLostProject', { ...params, ...bad }), undefined, JSON.stringify(bad));
		}
	});

	test('accepts summarizeArchitectures with only the workspace id', () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('summarizeArchitectures', { workspaceId }), { workspaceId });
		assert.strictEqual(validateCloudForgeServiceParams('summarizeArchitectures', {}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('summarizeArchitectures', { workspaceId, architectureId: `${workspaceId}-architecture-1` }), undefined);
	});

	test('accepts readProjectGraph with the workspace id and the stamp of the graph that is shown', () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('readProjectGraph', { workspaceId }), { workspaceId });
		assert.deepStrictEqual(validateCloudForgeServiceParams('readProjectGraph', { workspaceId, known: '0123456789abcdef' }), { workspaceId, known: '0123456789abcdef' });
		assert.strictEqual(validateCloudForgeServiceParams('readProjectGraph', { workspaceId, known: '../up' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('readProjectGraph', { workspaceId, path: 'C:\\' }), undefined);
	});

	test('resolves the project scope from the window, never from the request', async () => {
		const contosoFolders = contosoWindow.resolved!.folders.map(folder => folder.uri.fsPath);
		const single = URI.file('C:\\Projects\\Single');
		const lookup = async (configPath: URI) => [contosoWindow.resolved, resolved('C:\\Remote\\R.code-workspace', [URI.file('C:\\Remote')], 'ssh-remote+host'), resolved('C:\\Mixed\\M.code-workspace', [URI.file('C:\\Mixed'), URI.from({ scheme: 'vscode-remote', path: '/repo' })])]
			.find(candidate => candidate?.configPath.toString() === configPath.toString());
		assert.deepStrictEqual(await Promise.all([
			resolveCloudForgeWindowScope(contosoWindow.openedWorkspace, lookup),
			resolveCloudForgeWindowScope({ id: 'single', uri: single }, lookup),
			resolveCloudForgeWindowScope(undefined, lookup),
			resolveCloudForgeWindowScope({ id: 'untitled', configPath: URI.file('C:\\Users\\me\\AppData\\Roaming\\CloudForge\\Workspaces\\1\\workspace.json') }, lookup),
			resolveCloudForgeWindowScope(workspace('C:\\Remote\\R.code-workspace'), lookup),
			resolveCloudForgeWindowScope(workspace('C:\\Mixed\\M.code-workspace'), lookup),
			resolveCloudForgeWindowScope(workspace('C:\\Missing\\Missing.code-workspace'), lookup),
			resolveCloudForgeWindowScope({ id: 'unc', uri: URI.file('\\\\server\\share\\project') }, lookup),
			resolveCloudForgeWindowScope({ id: 'remote', uri: URI.from({ scheme: 'vscode-remote', authority: 'ssh-remote+host', path: '/project' }) }, lookup),
		]), [
			{ projectPath: fsPath('C:\\Projects\\Contoso Platform'), workspaceFolders: contosoFolders },
			{ projectPath: single.fsPath, workspaceFolders: [single.fsPath] },
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
		]);
	});

	test('supplies project paths from the calling window only', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow, fabrikamWindow]);
		const results = [
			await call(1, 'openProject', {}),
			await call(2, 'grantProject', {}),
			await call(1, 'forgetProjectAccess', {}),
		];
		assert.deepStrictEqual(results.map(result => result.ok), [true, true, true]);
		assert.deepStrictEqual(callsByWindow(), {
			1: [
				{ method: 'openProject', params: { projectPath: fsPath('C:\\Projects\\Contoso Platform'), workspaceFolders: contosoWindow.resolved!.folders.map(folder => folder.uri.fsPath) } },
				{ method: 'forgetProjectAccess', params: { projectPath: fsPath('C:\\Projects\\Contoso Platform') } },
			],
			2: [
				{ method: 'grantProject', params: { projectPath: fsPath('D:\\Work\\Fabrikam'), workspaceFolders: fabrikamWindow.resolved!.folders.map(folder => folder.uri.fsPath) } },
			],
		});
		await broker.stop();
	});

	test('chooses a repository only by index into the calling window\'s folders', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow, fabrikamWindow]);
		const results = [
			await call(1, 'inspectRepository', { workspaceId, workspaceFolderIndex: 2 }),
			await call(2, 'inspectRepository', { workspaceId, workspaceFolderIndex: 2 }),
			await call(1, 'inspectRepository', { workspaceId, folderPath: 'D:\\Work\\fabrikam-network' }),
		];
		assert.deepStrictEqual(results, [
			{ ok: true, value: {} },
			{ ok: false, error: { code: 'SCOPE_DENIED', message: 'The requested CloudForge workspace is not active in this window.' } },
			{ ok: false, error: { code: 'INVALID_PARAMS', message: 'The CloudForge request is invalid.' } },
		]);
		assert.deepStrictEqual(callsByWindow(), {
			1: [{ method: 'inspectRepository', params: { workspaceId, folderPath: fsPath('C:\\Projects\\platform-infra') } }],
			2: [],
		});
		await broker.stop();
	});

	test('sends no project request from a window without a saved local workspace', async () => {
		const emptyWindow: FakeWindow = { id: 3, openedWorkspace: undefined };
		const { broker, call, callsByWindow } = createBroker([emptyWindow]);
		const results = await Promise.all(['openProject', 'grantProject', 'forgetProjectAccess'].map(method => call(3, method, {})));
		results.push(await call(3, 'inspectRepository', { workspaceId, workspaceFolderIndex: 0 }));
		assert.deepStrictEqual(results.map(result => result.ok ? 'ok' : result.error.code), ['INVALID_STATE', 'INVALID_STATE', 'INVALID_STATE', 'INVALID_STATE']);
		assert.deepStrictEqual(callsByWindow(), { 3: [] });
		await broker.stop();
	});

	test('starts the service of a window again after it ended', async () => {
		const now = sinon.useFakeTimers({ now: 10_000, toFake: ['Date'] });
		try {
			let made = 0;
			const broker = new CloudForgeServiceBroker('C:\\app', new NullLogService(),
				{ onDidOpenWindow: Event.None, onDidDestroyWindow: Event.None, getWindows: () => [contosoWindow], getWindowById: () => ({ openedWorkspace: contosoWindow.openedWorkspace, win: null }) },
				{ resolveLocalWorkspace: async () => contosoWindow.resolved },
				{ showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true, filePath: '' }), showMessageBox: async () => ({ response: 0, checkboxChecked: false }) },
				() => {
					const first = ++made === 1;
					return Object.assign(new FakeService(() => { if (first) { throw new CloudForgeServiceError('SERVICE_UNAVAILABLE'); } return {}; }), { ended: first });
				});
			const ask = async () => { const result = await broker.call<CloudForgeCallResult>('window:1', 'listDeletedArchitectures', { workspaceId }); return result.ok ? 'ok' : result.error.code; };
			const early = await ask();
			now.tick(3_000);
			assert.deepStrictEqual([early, await ask(), await ask(), made], ['SERVICE_UNAVAILABLE', 'ok', 'ok', 2]);
			await broker.stop();
		} finally {
			now.restore();
		}
	});

	test('refuses calls from unknown windows', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow]);
		const result = await call(9, 'openProject', {});
		const malformed = await broker.call<CloudForgeCallResult>('window:01', 'openProject', {});
		assert.deepStrictEqual([result, malformed].map(item => item.ok ? 'ok' : item.error.code), ['SERVICE_UNAVAILABLE', 'SERVICE_UNAVAILABLE']);
		assert.deepStrictEqual(callsByWindow(), { 1: [] });
		await broker.stop();
	});

	test('sends nothing when the project location picker is cancelled', async () => {
		const { broker, call, callsByWindow, dialogs } = createBroker([contosoWindow]);
		const result = await call(1, 'createProject', { name: 'Contoso Platform' });
		assert.deepStrictEqual(result, { ok: false, error: { code: 'CANCELLED', message: 'The CloudForge request was cancelled.' } });
		assert.deepStrictEqual(dialogs.map(dialog => dialog.properties), [['openDirectory', 'createDirectory']]);
		assert.deepStrictEqual(callsByWindow(), { 1: [] });
		await broker.stop();
	});

	test('creates a project in the picked folder and returns the new workspace file', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow], {
			picked: ['D:\\Projects'],
			reply: () => ({ folderName: 'Contoso Platform', workspaceFileName: 'Contoso Platform.code-workspace' })
		});
		const result = await call(1, 'createProject', { name: 'Contoso Platform' });
		assert.deepStrictEqual(result, {
			ok: true,
			value: {
				folderName: 'Contoso Platform',
				workspaceFileName: 'Contoso Platform.code-workspace',
				workspaceFile: URI.file('D:\\Projects\\Contoso Platform\\Contoso Platform.code-workspace').toString()
			}
		});
		assert.deepStrictEqual(callsByWindow(), { 1: [{ method: 'createProject', params: { parentPath: 'D:\\Projects', name: 'Contoso Platform' } }] });
		await broker.stop();
	});

	test('creates a project in Documents\\CloudForge without a picker when asked for the default location', async () => {
		const { broker, call, callsByWindow, dialogs } = createBroker([contosoWindow], {
			defaultFolder: 'C:\\Users\\dale\\Documents\\CloudForge',
			reply: () => ({ folderName: 'Shop', workspaceFileName: 'Shop.code-workspace' })
		});
		const result = await call(1, 'createProject', { name: 'Shop', location: 'documents' });
		assert.strictEqual(result.ok, true);
		assert.deepStrictEqual(dialogs, []);
		assert.deepStrictEqual(callsByWindow(), { 1: [{ method: 'createProject', params: { parentPath: 'C:\\Users\\dale\\Documents\\CloudForge', name: 'Shop' } }] });
		await broker.stop();
	});

	test('falls back to the picker when the default project folder cannot be prepared, and refuses unknown locations', async () => {
		const { broker, call, dialogs } = createBroker([contosoWindow], { defaultFolder: '' });
		const fallback = await call(1, 'createProject', { name: 'Shop', location: 'documents' });
		assert.deepStrictEqual(fallback.ok ? 'ok' : fallback.error.code, 'CANCELLED');
		assert.strictEqual(dialogs.length, 1);
		const unknown = await call(1, 'createProject', { name: 'Shop', location: 'C:\\Windows' });
		assert.deepStrictEqual(unknown.ok ? 'ok' : unknown.error.code, 'INVALID_PARAMS');
		await broker.stop();
	});

	test('saves a protected package only where the native dialog says', async () => {
		const request = { workspaceId, suggestedName: 'Shop', password: 'correct horse battery', includeSecrets: true, includeValues: false, includeState: true };
		const { broker, call, callsByWindow, saveDialogs } = createBroker([contosoWindow], { saveTo: 'D:\\Out\\Shop', reply: () => ({ fileName: 'Shop.cfpackage' }) });
		const refused = await Promise.all([
			{ ...request, destinationPath: 'C:\\x.cfpackage' }, { ...request, password: 'short' }, { ...request, suggestedName: '..\\x' }, { ...request, includeState: 1 },
		].map(params => call(1, 'saveProjectPackage', params)));
		assert.deepStrictEqual(refused.map(result => result.ok ? 'ok' : result.error.code), refused.map(() => 'INVALID_PARAMS'));
		const saved = await call(1, 'saveProjectPackage', request);
		// The dialog can return a name without its extension.
		assert.deepStrictEqual(saved, { ok: true, value: { fileName: 'Shop.cfpackage', file: URI.file('D:\\Out\\Shop.cfpackage').toString() } });
		assert.strictEqual(saveDialogs[0].defaultPath, 'Shop.cfpackage');
		const { suggestedName, ...rest } = request;
		assert.deepStrictEqual(callsByWindow()[1].map(({ method, params }) => ({ method, params })), [{ method: 'saveProjectPackage', params: { ...rest, destinationPath: 'D:\\Out\\Shop.cfpackage' } }]);
		await broker.stop();
	});

	test('opens the protected package that was chosen in the same window, also after a wrong password', async () => {
		let tries = 0;
		const { broker, call, callsByWindow, dialogs } = createBroker([contosoWindow, fabrikamWindow], {
			picked: ['D:\\In\\Shop.cfpackage'],
			defaultFolder: 'C:\\Users\\dale\\Documents\\CloudForge',
			reply: () => {
				if (tries++ === 0) { throw new CloudForgeServiceError('WRONG_PASSWORD'); }
				return { folderName: 'Shop', workspaceFileName: 'Shop.code-workspace', displayName: 'Shop', secretsNotSaved: [] };
			}
		});
		const open = (window: number, password: string) => call(window, 'openProjectPackage', { password, location: 'documents' });
		const early = await open(1, 'correct horse battery');
		assert.strictEqual(early.ok ? 'ok' : early.error.code, 'INVALID_STATE');
		const badHint = await call(1, 'chooseProjectPackage', { near: 'C:\\Windows\\notes.txt' });
		assert.strictEqual(badHint.ok ? 'ok' : badHint.error.code, 'INVALID_PARAMS');
		assert.deepStrictEqual(await call(1, 'chooseProjectPackage', { near: 'D:\\In\\Shop.cfpackage' }), { ok: true, value: { fileName: 'Shop.cfpackage' } });
		assert.strictEqual(dialogs[0].defaultPath, 'D:\\In\\Shop.cfpackage');
		const wrong = await open(1, 'correct horse batterx');
		assert.strictEqual(wrong.ok ? 'ok' : wrong.error.code, 'WRONG_PASSWORD');
		const right = await open(1, 'correct horse battery');
		assert.ok(right.ok);
		assert.strictEqual((right.value as { workspaceFile: string }).workspaceFile, URI.file(join('C:\\Users\\dale\\Documents\\CloudForge', 'Shop', 'Shop.code-workspace')).toString());
		assert.strictEqual(dialogs.length, 1);
		assert.deepStrictEqual(callsByWindow()[1][1].params, { packagePath: 'D:\\In\\Shop.cfpackage', parentPath: 'C:\\Users\\dale\\Documents\\CloudForge', password: 'correct horse battery' });
		// Another window has chosen nothing.
		const other = await open(2, 'correct horse battery');
		assert.strictEqual(other.ok ? 'ok' : other.error.code, 'INVALID_STATE');
		await broker.stop();
	});

	test('refuses a picked folder that is not a local drive path, and unsafe service names', async () => {
		const unc = createBroker([contosoWindow], { picked: ['\\\\server\\share'] });
		const multiple = createBroker([contosoWindow], { picked: ['C:\\One', 'C:\\Two'] });
		const traversal = createBroker([contosoWindow], { picked: ['D:\\Projects'], reply: () => ({ folderName: '..', workspaceFileName: 'x.code-workspace' }) });
		const wrongExtension = createBroker([contosoWindow], { picked: ['D:\\Projects'], reply: () => ({ folderName: 'Contoso', workspaceFileName: 'payload.exe' }) });
		const results = [
			await unc.call(1, 'createProject', { name: 'Contoso' }),
			await multiple.call(1, 'createProject', { name: 'Contoso' }),
			await traversal.call(1, 'createProject', { name: 'Contoso' }),
			await wrongExtension.call(1, 'createProject', { name: 'Contoso' }),
		];
		assert.deepStrictEqual(results.map(result => result.ok ? 'ok' : result.error.code), ['SCOPE_DENIED', 'CANCELLED', 'SERVICE_ERROR', 'SERVICE_ERROR']);
		assert.deepStrictEqual([unc, multiple, traversal, wrongExtension].map(item => item.callsByWindow()[1].length), [0, 0, 1, 1]);
		await Promise.all([unc, multiple, traversal, wrongExtension].map(item => item.broker.stop()));
	});

	test('passes ID-only requests through and allows installGit its longer limit', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow]);
		await call(1, 'createWorkspaceFile', { workspaceId });
		await call(1, 'removeRepository', { workspaceId, repositoryId: `${workspaceId}-repository-1` });
		await call(1, 'installGit', {});
		await call(1, 'runEnginePlan', { workspaceId, architectureId: `${workspaceId}-architecture-1`, engine: 'openTofu' });
		assert.deepStrictEqual(callsByWindow(), {
			1: [
				{ method: 'createWorkspaceFile', params: { workspaceId } },
				{ method: 'removeRepository', params: { workspaceId, repositoryId: `${workspaceId}-repository-1` } },
				{ method: 'installGit', params: {}, timeoutMs: 11 * 60 * 1000 },
				{ method: 'runEnginePlan', params: { workspaceId, architectureId: `${workspaceId}-architecture-1`, engine: 'openTofu' }, timeoutMs: 3 * 60 * 1000 },
			]
		});
		await broker.stop();
	});

	test('forwards catalogue calls and gives refresh and one download a longer limit', async () => {
		const { broker, call, callsByWindow } = createBroker([contosoWindow]);
		const coordinate = { templateId: 'example.team.net', version: '1.0.0' };
		const refreshed = await call(1, 'refreshTemplateCatalogue', {});
		const listed = await call(1, 'listOnlineTemplatePackages', { limit: 200 });
		const downloaded = await call(1, 'downloadOnlineTemplatePackage', coordinate);
		const removed = await call(1, 'removeOnlineTemplatePackage', coordinate);
		const rejected = await call(1, 'downloadOnlineTemplatePackage', { ...coordinate, url: 'https://evil' });
		assert.deepStrictEqual([refreshed, listed, downloaded, removed].map(result => result.ok), [true, true, true, true]);
		assert.deepStrictEqual(rejected.ok ? 'ok' : rejected.error.code, 'INVALID_PARAMS');
		assert.deepStrictEqual(callsByWindow(), {
			1: [
				{ method: 'refreshTemplateCatalogue', params: {}, timeoutMs: 15 * 60 * 1000 },
				{ method: 'listOnlineTemplatePackages', params: { limit: 200 } },
				{ method: 'downloadOnlineTemplatePackage', params: coordinate, timeoutMs: 90 * 1000 },
				{ method: 'removeOnlineTemplatePackage', params: coordinate },
			]
		});
		await broker.stop();
	});

	test('keeps the deployment confirmation token in Electron main and asks natively before deploying', async () => {
		const architectureId = `${workspaceId}-architecture-1`;
		const deploymentId = 'a'.repeat(32);
		const revision = 'b'.repeat(64);
		const token = 'c'.repeat(32);
		const reply: Reply = method => method === 'prepareDeployment'
			? { status: 'ready', deploymentId, confirmationToken: token, destroy: false, summary: { create: 1, update: 0, replace: 0, delete: 0 }, resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }], cloudTargets: [{ provider: 'azure', targetName: 'Dev subscription', signedInAs: 'dev@example.com' }] }
			: { deploymentId, state: 'running', destroy: false };
		const declined = createBroker([contosoWindow], { reply });
		const prepared = await declined.call(1, 'prepareDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, cloudProviders: ['azure'] });
		assert.ok(prepared.ok && !JSON.stringify(prepared.value).includes(token));
		assert.strictEqual(validateCloudForgeServiceParams('startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId, confirmationToken: token }), undefined);
		const cancelled = await declined.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId, cloudProviders: ['azure'] });
		assert.deepStrictEqual(cancelled.ok ? 'ok' : cancelled.error.code, 'CANCELLED');
		assert.deepStrictEqual(declined.callsByWindow()[1].map(call => call.method), ['prepareDeployment']);
		assert.match(String(declined.messageBoxes[0].detail), /azure: Dev subscription, signed in as dev@example.com/);
		const replay = await declined.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId });
		assert.deepStrictEqual(replay.ok ? 'ok' : replay.error.code, 'INVALID_STATE');
		await declined.broker.stop();

		const confirmed = createBroker([contosoWindow], { reply, confirm: true });
		await confirmed.call(1, 'prepareDeployment', { workspaceId, architectureId, expectedSourceRevision: revision });
		const started = await confirmed.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId });
		assert.ok(started.ok);
		assert.deepStrictEqual(confirmed.callsByWindow()[1][1], {
			method: 'startDeployment',
			params: { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId, confirmationToken: token },
			timeoutMs: 2 * 60 * 1000
		});
		await confirmed.broker.stop();

		// Deploy pressed without the box ticked asks again with a reminder, then proceeds once ticked.
		const unticked = createBroker([contosoWindow], { reply, confirm: [{ response: 1, checkboxChecked: false }, { response: 1, checkboxChecked: true }] });
		await unticked.call(1, 'prepareDeployment', { workspaceId, architectureId, expectedSourceRevision: revision });
		const retried = await unticked.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId });
		assert.ok(retried.ok);
		assert.strictEqual(unticked.messageBoxes.length, 2);
		assert.match(String(unticked.messageBoxes[1].detail), /^Tick the box below to confirm/);
		await unticked.broker.stop();
	});

	test('returns fixed messages for Stage 2 service errors', async () => {
		const codes = ['CONSENT_REQUIRED', 'ALREADY_EXISTS', 'INVALID_PARAMS', 'STALE_SOURCE', 'NOT_A_KNOWN_CODE'];
		const results: CloudForgeCallResult[] = [];
		for (const code of codes) {
			const { broker, call } = createBroker([contosoWindow], { reply: () => { throw new CloudForgeServiceError(code); } });
			results.push(await call(1, 'openProject', {}));
			await broker.stop();
		}
		assert.deepStrictEqual(results, [
			{ ok: false, error: { code: 'CONSENT_REQUIRED', message: 'CloudForge needs your permission to read this project.' } },
			{ ok: false, error: { code: 'ALREADY_EXISTS', message: 'A CloudForge project or workspace file with that name already exists.' } },
			{ ok: false, error: { code: 'INVALID_PARAMS', message: 'The CloudForge request is invalid.' } },
			{ ok: false, error: { code: 'STALE_SOURCE', message: 'The workspace source changed. Reopen it to refresh the graph.' } },
			{ ok: false, error: { code: 'SERVICE_ERROR', message: 'The CloudForge service could not complete the request.' } },
		]);
	});

	test('validates Stage 3 catalogue and Stage 4 validation runner parameters and rejects extra fields', async () => {
		const sha256 = 'a'.repeat(64);
		const key = { address: 'registry.terraform.io/hashicorp/azurerm', version: '5.14.0', formatVersion: '1.0', sha256 };
		assert.deepStrictEqual(validateCloudForgeServiceParams('listCatalogueSnapshots', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('listCatalogueSnapshots', { path: 'C:\\Windows' }), undefined);
		assert.ok(validateCloudForgeServiceParams('listCatalogueTypes', { key }));
		assert.strictEqual(validateCloudForgeServiceParams('listCatalogueTypes', { key: { ...key, address: '../escape/azurerm' } }), undefined);
		assert.ok(validateCloudForgeServiceParams('getResourceFormSchema', { key, kind: 'resource', typeName: 'azurerm_resource_group' }));
		assert.strictEqual(validateCloudForgeServiceParams('getResourceFormSchema', { key, kind: 'provider', typeName: 'azurerm_resource_group' }), undefined);
		assert.ok(validateCloudForgeServiceParams('getCatalogueCoverage', { key }));
		assert.ok(validateCloudForgeServiceParams('getCatalogueCoverage', { key, kind: 'resource', typeName: 'azurerm_resource_group' }));
		assert.strictEqual(validateCloudForgeServiceParams('getCatalogueCoverage', { key, kind: 'resource' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getCatalogueCoverage', { key, typeName: 'azurerm_resource_group' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getCatalogueCoverage', { key, path: 'C:\\x' }), undefined);
		assert.ok(validateCloudForgeServiceParams('renderResourceDraft', {
			key,
			draft: { kind: 'dataSource', typeName: 'azurerm_resource_group', label: 'hub', body: { attributes: { name: { kind: 'literal', value: 'rg-hub' } }, blocks: [] } }
		}));

		assert.ok(validateCloudForgeServiceParams('startValidationRun', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256 }));
		assert.strictEqual(validateCloudForgeServiceParams('startValidationRun', { workspaceId, architectureId: `${workspaceId}-architecture-1`, rootPath: 'C:\\Windows' }), undefined);
		assert.ok(validateCloudForgeServiceParams('pollValidationRun', { workspaceId, runId: `${workspaceId}-run-1`, cursor: 0, maxEvents: 128, includeSnapshot: true }));
		assert.strictEqual(validateCloudForgeServiceParams('pollValidationRun', { workspaceId, runId: `${workspaceId}-run-1`, maxEvents: 0 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('pollValidationRun', { workspaceId, runId: `${workspaceId}-run-1`, maxEvents: 513 }), undefined);
		assert.ok(validateCloudForgeServiceParams('cancelValidationRun', { workspaceId, runId: `${workspaceId}-run-1` }));

		const draftBase = { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256, fileName: 'main.tf', contents: 'resource "x" "y" {}\n' };
		assert.ok(validateCloudForgeServiceParams('previewDraftSave', draftBase));
		assert.strictEqual(validateCloudForgeServiceParams('previewDraftSave', { ...draftBase, fileName: '../escape.tf' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewDraftSave', { ...draftBase, fileName: 'secrets.tfvars' }), undefined);
		assert.ok(validateCloudForgeServiceParams('applyDraftSave', { ...draftBase, previewToken: 'save-0123456789abcdef0123456789abcdef' }));
		assert.strictEqual(validateCloudForgeServiceParams('applyDraftSave', { ...draftBase, previewToken: 'save-0123', extra: true }), undefined);
		assert.ok(validateCloudForgeServiceParams('previewFocusedSave', draftBase));
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, removeAddresses: ['aws_vpc.main'] }), { ...draftBase, removeAddresses: ['aws_vpc.main'] });
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, removeAddresses: [''] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, removeAddresses: 'aws_vpc.main' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, renames: [{ from: 'a.b', to: 'a.c' }] }), { ...draftBase, renames: [{ from: 'a.b', to: 'a.c' }] });
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, renames: [{ from: 'a.b' }] }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, baseContents: 'resource "x" "y" {}\n' }), { ...draftBase, baseContents: 'resource "x" "y" {}\n' });
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSave', { ...draftBase, baseContents: 3 }), undefined);
		const { contents: _contents, ...focusedApply } = { ...draftBase, previewToken: 'save-0123456789abcdef0123456789abcdef' };
		assert.ok(validateCloudForgeServiceParams('applyFocusedSave', focusedApply));
		assert.strictEqual(validateCloudForgeServiceParams('applyFocusedSave', { ...focusedApply, contents: 'x' }), undefined);
		const batchBase = { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256 };
		assert.deepStrictEqual(
			validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [{ fileName: 'main.tf', contents: 'a', baseContents: 'b' }, { fileName: 'net.tf', contents: 'c', renames: [{ from: 'a.b', to: 'a.c' }] }] }),
			{ ...batchBase, files: [{ fileName: 'main.tf', contents: 'a', baseContents: 'b' }, { fileName: 'net.tf', contents: 'c', renames: [{ from: 'a.b', to: 'a.c' }] }] }
		);
		const additions = { ...batchBase, files: [{ fileName: 'main.tf', contents: 'a', additionsOnly: true }] };
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', additions), additions);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [{ fileName: 'main.tf', contents: 'a', additionsOnly: 'yes' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [{ fileName: 'main.tf', contents: 'a' }, { fileName: 'MAIN.tf', contents: 'b' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [{ fileName: '../x.tf', contents: 'a' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: [{ fileName: 'main.tf', contents: 'a', workspaceId }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewFocusedSaveBatch', { ...batchBase, files: Array.from({ length: 17 }, (_, index) => ({ fileName: `f${index}.tf`, contents: '' })) }), undefined);
		assert.ok(validateCloudForgeServiceParams('applyFocusedSaveBatch', { ...batchBase, previewToken: 'save-0123456789abcdef0123456789abcdef' }));
		assert.strictEqual(validateCloudForgeServiceParams('applyFocusedSaveBatch', { ...batchBase, previewToken: 'save-0123456789abcdef0123456789abcdef', fileName: 'main.tf' }), undefined);
		const moves = [{ address: 'azurerm_virtual_network.hub', toFile: 'network.tf' }, { address: 'data.azurerm_client_config.current', toFile: 'main.tf' }, { address: 'module.net', toFile: 'network.tf' }];
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves }), { ...batchBase, moves });
		assert.strictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves: [{ address: 'a.b', toFile: '../x.tf' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves: [{ address: 'a.b', toFile: 'x.tf.json' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves: [{ address: 'a b', toFile: 'x.tf' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewBlockMoves', { ...batchBase, moves: [{ address: 'a.b', toFile: 'x.tf', extra: 1 }] }), undefined);

		assert.ok(validateCloudForgeServiceParams('readResourceValues', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256 }));
		assert.ok(validateCloudForgeServiceParams('summarizeState', { workspaceId, architectureId: `${workspaceId}-architecture-1` }));
		assert.strictEqual(validateCloudForgeServiceParams('summarizeState', { workspaceId, architectureId: `${workspaceId}-architecture-1`, path: 'C:\\x' }), undefined);
		assert.ok(validateCloudForgeServiceParams('checkCredentialSafety', { workspaceId, architectureId: `${workspaceId}-architecture-1` }));
		assert.strictEqual(validateCloudForgeServiceParams('checkCredentialSafety', { workspaceId, architectureId: `${workspaceId}-architecture-1`, path: 'C:\\x' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listCloudConnections', { workspaceId }), { workspaceId });
		assert.deepStrictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'aws', binding: { profile: 'dev' } }), { workspaceId, provider: 'aws', binding: { profile: 'dev' } });
		assert.strictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'oracle', binding: {} }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'aws', binding: { profile: { nested: true } } }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'aws', key: { a: 'b' } }), undefined);
		assert.ok(validateCloudForgeServiceParams('storeCloudKey', { workspaceId, provider: 'azure', key: { clientSecret: 'abcdefgh' } }));
		assert.ok(validateCloudForgeServiceParams('storeCloudKey', { workspaceId, provider: 'google', key: { serviceAccountJson: 'x'.repeat(16 * 1024) } }));
		assert.strictEqual(validateCloudForgeServiceParams('storeCloudKey', { workspaceId, provider: 'google', key: { serviceAccountJson: 'x'.repeat(16 * 1024 + 1) } }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'aws', binding: { profile: 'x'.repeat(513) } }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('removeCloudConnection', { workspaceId, provider: 'google', keyOnly: true }), { workspaceId, provider: 'google', keyOnly: true });
		assert.strictEqual(validateCloudForgeServiceParams('removeCloudConnection', { workspaceId, provider: 'google', binding: {} }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('checkCloudSignIn', { workspaceId, provider: 'azure' }), { workspaceId, provider: 'azure' });
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudSignIn', { workspaceId, provider: 'azure', command: 'az login' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudSignIn', { workspaceId, provider: 'oracle' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listCloudAccounts', { workspaceId, provider: 'google' }), { workspaceId, provider: 'google' });
		assert.strictEqual(validateCloudForgeServiceParams('listCloudAccounts', { workspaceId, provider: 'aws', args: ['sts'] }), undefined);
		// Provider aliases (azurerm.west) link their own account, are checked on their own, and never take a key.
		assert.deepStrictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'azure', alias: 'west', binding: { subscriptionId: 'x' } }), { workspaceId, provider: 'azure', alias: 'west', binding: { subscriptionId: 'x' } });
		assert.strictEqual(validateCloudForgeServiceParams('setCloudConnection', { workspaceId, provider: 'azure', alias: 'west.east', binding: {} }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('storeCloudKey', { workspaceId, provider: 'azure', alias: 'west', key: { clientSecret: 'abcdefgh' } }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('removeCloudConnection', { workspaceId, provider: 'aws', alias: 'dr' }), { workspaceId, provider: 'aws', alias: 'dr' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('checkCloudSignIn', { workspaceId, provider: 'google', alias: 'beta' }), { workspaceId, provider: 'google', alias: 'beta' });
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudSignIn', { workspaceId, provider: 'google', alias: '1beta' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listCloudAccounts', { workspaceId, provider: 'google', alias: 'beta' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('readResourceValues', { workspaceId, architectureId: `${workspaceId}-architecture-1`, rootPath: 'C:\\Windows' }), undefined);
		assert.ok(validateCloudForgeServiceParams('inspectDependencies', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256, engine: 'openTofu' }));
		// The service only reads camelCase engine names; lowercase would be refused there.
		assert.strictEqual(validateCloudForgeServiceParams('inspectDependencies', { workspaceId, architectureId: `${workspaceId}-architecture-1`, engine: 'opentofu' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('inspectDependencies', { workspaceId, architectureId: `${workspaceId}-architecture-1`, engine: 'pulumi' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('inspectDependencies', { workspaceId, architectureId: `${workspaceId}-architecture-1`, rootPath: 'C:\\Windows' }), undefined);
		assert.ok(validateCloudForgeServiceParams('readModule', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256, modulePath: ['net', 'sub'] }));
		assert.strictEqual(validateCloudForgeServiceParams('readModule', { workspaceId, architectureId: `${workspaceId}-architecture-1`, modulePath: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('readModule', { workspaceId, architectureId: `${workspaceId}-architecture-1`, modulePath: ['../outside'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('readModule', { workspaceId, architectureId: `${workspaceId}-architecture-1`, modulePath: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }), undefined);
		const keyV2 = { ...key, version: '6.0.0', sha256: 'b'.repeat(64) };
		assert.ok(validateCloudForgeServiceParams('diffCatalogueSnapshots', { fromKey: key, toKey: keyV2 }));
		assert.ok(validateCloudForgeServiceParams('diffCatalogueSnapshots', { fromKey: key, toKey: keyV2, workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256 }));
		assert.strictEqual(validateCloudForgeServiceParams('diffCatalogueSnapshots', { fromKey: key, toKey: keyV2, workspaceId }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('diffCatalogueSnapshots', { fromKey: key, toKey: keyV2, expectedSourceRevision: sha256 }), undefined);
		assert.ok(validateCloudForgeServiceParams('auditExportReadiness', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256, engine: 'openTofu' }));
		assert.strictEqual(validateCloudForgeServiceParams('auditExportReadiness', { workspaceId, architectureId: `${workspaceId}-architecture-1`, engine: 'pulumi' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('auditExportReadiness', { workspaceId, architectureId: `${workspaceId}-architecture-1`, rootPath: 'C:\\Windows' }), undefined);
		for (const provider of ['azure', 'aws', 'google']) {
			assert.deepStrictEqual(validateCloudForgeServiceParams('listLiveCloudRegions', { workspaceId, provider }), { workspaceId, provider });
			for (const override of ['subscriptionId', 'profile', 'projectId', 'endpoint', 'alias', 'scope']) {
				assert.strictEqual(validateCloudForgeServiceParams('listLiveCloudRegions', { workspaceId, provider, [override]: 'override' }), undefined);
			}
		}
		assert.strictEqual(validateCloudForgeServiceParams('listLiveCloudRegions', { provider: 'azure' }), undefined);
		for (const provider of ['azure', 'azuread', 'applications', 'aws', 'google']) {
			assert.deepStrictEqual(validateCloudForgeServiceParams('listCloudIdentities', { workspaceId, provider }), { workspaceId, provider });
			for (const key of ['endpoint', 'command', 'token', 'nextLink', 'alias']) {
				assert.strictEqual(validateCloudForgeServiceParams('listCloudIdentities', { workspaceId, provider, [key]: 'override' }), undefined);
			}
		}
		assert.strictEqual(validateCloudForgeServiceParams('listCloudIdentities', { workspaceId, provider: 'unknown' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listLiveCloudRegions', { workspaceId, provider: 'gcp' }), undefined);
		assert.ok(validateCloudForgeServiceParams('listCloudRegions', {
			provider: 'azure',
			scope: { provider: 'azure', cloud: 'AzureCloud', tenantId: 'tenant-1', subscriptionId: 'sub-1' },
			configuredRegions: ['uksouth', 'eastus']
		}));
		assert.strictEqual(validateCloudForgeServiceParams('listCloudRegions', { provider: 'azure', scope: { provider: 'aws', partition: 'aws', accountId: '123' } }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listCloudRegions', { provider: 'digitalocean' }), undefined);

		const { broker, call } = createBroker([contosoWindow], { reply: () => { throw new CloudForgeServiceError('SCHEMA_UNAVAILABLE'); } });
		const schemaErr = await call(1, 'listCatalogueTypes', { key });
		assert.deepStrictEqual(schemaErr, { ok: false, error: { code: 'SCHEMA_UNAVAILABLE', message: 'The requested provider schema snapshot or resource type is not available.' } });
		await broker.stop();
	});

	test('picks a local schema JSON file in Electron main for inspectCatalogueSchemaFile and validates importCatalogueSnapshot', async () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('inspectCatalogueSchemaFile', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('inspectCatalogueSchemaFile', { schemaPath: 'C:\\schema.json' }), undefined);
		assert.ok(validateCloudForgeServiceParams('importCatalogueSnapshot', {
			previewId: 'schema-1',
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			engineName: 'openTofu',
			engineVersion: '1.11.0'
		}));
		assert.strictEqual(validateCloudForgeServiceParams('importCatalogueSnapshot', {
			previewId: 'schema-1',
			address: 'hashicorp/azurerm',
			version: '5.14.0',
			engineName: 'openTofu',
			engineVersion: '1.11.0'
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('importCatalogueSnapshot', {
			previewId: 'schema-1',
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			engineName: 'pulumi',
			engineVersion: '1.11.0'
		}), undefined);

		const cancelled = createBroker([contosoWindow]);
		assert.deepStrictEqual(await cancelled.call(1, 'inspectCatalogueSchemaFile', {}), {
			ok: false,
			error: { code: 'CANCELLED', message: 'The CloudForge request was cancelled.' }
		});
		assert.deepStrictEqual(cancelled.dialogs.map(dialog => dialog.properties), [['openFile']]);
		assert.deepStrictEqual(cancelled.callsByWindow(), { 1: [] });

		const unc = createBroker([contosoWindow], { picked: ['\\\\server\\share\\schema.json'] });
		assert.deepStrictEqual(await unc.call(1, 'inspectCatalogueSchemaFile', {}), {
			ok: false,
			error: { code: 'SCOPE_DENIED', message: 'The requested CloudForge workspace is not active in this window.' }
		});
		assert.deepStrictEqual(unc.callsByWindow(), { 1: [] });

		const local = createBroker([contosoWindow], {
			picked: ['D:\\Schemas\\azurerm.json'],
			reply: () => ({ previewId: 'schema-1', fileName: 'azurerm.json', formatVersion: '1.0', providers: [] })
		});
		const inspected = await local.call(1, 'inspectCatalogueSchemaFile', {});
		assert.strictEqual(inspected.ok, true);
		assert.deepStrictEqual(local.callsByWindow(), {
			1: [{ method: 'inspectCatalogueSchemaFile', params: { schemaPath: 'D:\\Schemas\\azurerm.json' } }]
		});

		await Promise.all([cancelled, unc, local].map(item => item.broker.stop()));
	});

	test('validates Stage 9 detectEngines and runEngineValidate parameters and rejects extra fields', () => {
		const rev = 'a'.repeat(64);
		assert.deepStrictEqual(validateCloudForgeServiceParams('detectEngines', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('detectEngines', { path: 'C:\\Tools' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineValidate', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu'
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu'
		});
		assert.strictEqual(validateCloudForgeServiceParams('runEngineValidate', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			engine: 'bash'
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('runEnginePlan', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'terraform'
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'terraform'
		});
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEnginePlan', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1'
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1'
		});
		assert.strictEqual(validateCloudForgeServiceParams('runEnginePlan', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			engine: 'cmd'
		}), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEnginePlan', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			cloudProviders: ['azure']
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			cloudProviders: ['azure']
		});
		for (const cloudProviders of [['oracle'], ['azure', 'azure'], 'azure', ['azure', 'aws', 'google', 'azure']]) {
			assert.strictEqual(validateCloudForgeServiceParams('runEnginePlan', { workspaceId: 'workspace-1', architectureId: 'workspace-1-architecture-1', cloudProviders }), undefined);
		}
		assert.strictEqual(validateCloudForgeServiceParams('runEngineValidate', { workspaceId: 'workspace-1', architectureId: 'workspace-1-architecture-1', cloudProviders: ['azure'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('runEnginePlan', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			workingDir: 'C:\\evil'
		}), undefined);
	});

	test('validates Stage 10 mirror, offline init, and schema extraction parameters and rejects paths', () => {
		const rev = 'b'.repeat(64);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listMirrorPackages', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('listMirrorPackages', { mirrorPath: 'C:\\mirror' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('checkOfflineMirrorReadiness', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu',
			platforms: ['windows_amd64', 'linux_amd64']
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu',
			platforms: ['windows_amd64', 'linux_amd64']
		});
		assert.strictEqual(validateCloudForgeServiceParams('checkOfflineMirrorReadiness', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			platforms: []
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkOfflineMirrorReadiness', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			platforms: ['../escape']
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'terraform'
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'terraform'
		});
		assert.strictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			cliConfigPath: 'C:\\evil.tofurc'
		}), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			createLockFile: true
		}), {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			createLockFile: true
		});
		assert.strictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			createLockFile: 'yes'
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('extractProviderSchemaFromMirror', {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			engine: 'openTofu'
		}), {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			engine: 'openTofu'
		});
		assert.strictEqual(validateCloudForgeServiceParams('extractProviderSchemaFromMirror', {
			address: 'hashicorp/azurerm',
			version: '5.14.0'
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('extractProviderSchemaFromMirror', {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '../5.14.0'
		}), undefined);

		const sha = 'a'.repeat(64);
		assert.deepStrictEqual(validateCloudForgeServiceParams('importMirrorPackage', {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64',
			expectedSha256: sha.toUpperCase(),
			publisher: ' HashiCorp '
		}), {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64',
			expectedSha256: sha,
			publisher: 'HashiCorp'
		});
		// Extension host may never supply `archivePath`.
		assert.strictEqual(validateCloudForgeServiceParams('importMirrorPackage', {
			archivePath: 'C:\\evil.zip',
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64',
			expectedSha256: sha
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('evictMirrorPackage', {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64'
		}), {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64'
		});
		assert.strictEqual(validateCloudForgeServiceParams('evictMirrorPackage', {
			address: 'hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64'
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('verifyMirrorIntegrity', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('verifyMirrorIntegrity', { mirrorPath: 'C:\\mirror' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('planMirrorCleanup', {
			quotaBytes: 536870912,
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu'
		}), {
			quotaBytes: 536870912,
			workspaceId: 'workspace-1',
			architectureId: 'workspace-1-architecture-1',
			expectedSourceRevision: rev,
			engine: 'openTofu'
		});
		assert.deepStrictEqual(validateCloudForgeServiceParams('planMirrorCleanup', { quotaBytes: 0 }), { quotaBytes: 0 });
		assert.strictEqual(validateCloudForgeServiceParams('planMirrorCleanup', { quotaBytes: -1 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('planMirrorCleanup', { quotaBytes: 1024, workspaceId: 'workspace-1' }), undefined);
	});

	test('validates listProviderVersions params', () => {
		const address = 'registry.opentofu.org/hashicorp/aws';
		assert.deepStrictEqual(validateCloudForgeServiceParams('listProviderVersions', { address }), { address });
		assert.deepStrictEqual(validateCloudForgeServiceParams('listProviderVersions', { address, refresh: true }), { address, refresh: true });
		assert.strictEqual(validateCloudForgeServiceParams('listProviderVersions', { address, refresh: 'yes' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listProviderVersions', { address: 'https://evil/x/y' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listProviderVersions', { address, url: 'x' }), undefined);
	});

	test('validates Template Library params', () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('listTemplates', {}), {});
		assert.deepStrictEqual(
			validateCloudForgeServiceParams('listTemplates', { query: 'hub spoke', providers: ['azure'], difficulties: ['advanced'], sort: 'name', offset: 0, limit: 20 }),
			{ query: 'hub spoke', sort: 'name', offset: 0, limit: 20, providers: ['azure'], difficulties: ['advanced'] }
		);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { sort: 'popularity' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { limit: 0 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { limit: 201 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { providers: ['Azure'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { providers: 'azure' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { query: 'x'.repeat(201) }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listTemplates', { url: 'https://evil' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('getTemplateDetails', { templateId: 'cloudforge.azure.hub-spoke' }), { templateId: 'cloudforge.azure.hub-spoke' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('getTemplateDetails', { templateId: 'cloudforge.azure.hub-spoke', version: '1.0.0' }), { templateId: 'cloudforge.azure.hub-spoke', version: '1.0.0' });
		assert.strictEqual(validateCloudForgeServiceParams('getTemplateDetails', { templateId: '../etc' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getTemplateDetails', { templateId: 'single' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getTemplateDetails', { templateId: 'cloudforge.azure.hub-spoke', version: 'latest' }), undefined);

		const scoped = { workspaceId: 'workspace-1', architectureId: 'architecture-1', templateId: 'cloudforge.azure.basic-vnet' };
		assert.deepStrictEqual(validateCloudForgeServiceParams('checkTemplateCompatibility', scoped), scoped);
		assert.strictEqual(validateCloudForgeServiceParams('checkTemplateCompatibility', { ...scoped, expectedSourceRevision: 'abc' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkTemplateCompatibility', { workspaceId: 'workspace-1', templateId: 'cloudforge.azure.basic-vnet' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkTemplateCompatibility', { ...scoped, rootPath: 'C:/x' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('listTemplateSources', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('listTemplateSources', { url: 'https://evil' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('templateStorePath', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('templateStorePath', { path: 'C:/x' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('refreshTemplateCatalogue', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('refreshTemplateCatalogue', { url: 'https://evil' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', {}), {});
		assert.deepStrictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', { offset: 0, limit: 200 }), { offset: 0, limit: 200 });
		assert.strictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', { limit: 0 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', { limit: 201 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', { query: 'hub' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listOnlineTemplatePackages', { url: 'https://evil' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('downloadOnlineTemplatePackage', { templateId: 'example.team.net', version: '1.0.0' }), { templateId: 'example.team.net', version: '1.0.0' });
		assert.strictEqual(validateCloudForgeServiceParams('downloadOnlineTemplatePackage', { templateId: 'example.team.net' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadOnlineTemplatePackage', { templateId: '..', version: '1.0.0' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadOnlineTemplatePackage', { templateId: 'example.team.net', version: '1.0.0', url: 'https://evil' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('removeOnlineTemplatePackage', { templateId: 'example.team.net', version: '1.0.0' }), { templateId: 'example.team.net', version: '1.0.0' });
		assert.strictEqual(validateCloudForgeServiceParams('removeOnlineTemplatePackage', { templateId: 'example.team.net', version: '1.0.0', path: 'C:/x' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('importTemplatePackageFile', {}), {});
		assert.deepStrictEqual(validateCloudForgeServiceParams('importTemplatePackageFile', { replace: true, acceptHighRisk: false }), { replace: true, acceptHighRisk: false });
		assert.strictEqual(validateCloudForgeServiceParams('importTemplatePackageFile', { archivePath: 'C:\\x.zip' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('importTemplatePackageFile', { replace: 'yes' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('removeCachedTemplate', { templateId: 'example.team.net', version: '1.0.0' }), { templateId: 'example.team.net', version: '1.0.0' });
		assert.strictEqual(validateCloudForgeServiceParams('removeCachedTemplate', { templateId: 'example.team.net' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('removeCachedTemplate', { templateId: '..', version: '1.0.0' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('exportTemplatePackage', { templateId: 'mine.azure.hub', version: '1.0.0' }), { templateId: 'mine.azure.hub', version: '1.0.0' });
		assert.strictEqual(validateCloudForgeServiceParams('exportTemplatePackage', { templateId: 'mine.azure.hub', version: '1.0.0', path: 'C:/x' }), undefined);
		const save = { templateId: 'mine.azure.hub', version: '1.0.0', name: 'My hub', summary: 'A hub.', categories: ['networking'], tags: ['lab'], files: [{ path: 'terraform/main.tf', contents: 'resource "x" "y" {}' }, { path: 'layout.json', contents: '{}' }] };
		assert.deepStrictEqual(validateCloudForgeServiceParams('saveLocalTemplate', save), save);
		assert.strictEqual(validateCloudForgeServiceParams('saveLocalTemplate', { ...save, files: [{ path: '../main.tf', contents: '' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('saveLocalTemplate', { ...save, files: [{ path: 'terraform/terraform.tfvars', contents: '' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('saveLocalTemplate', { ...save, categories: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('saveLocalTemplate', { ...save, tags: ['Not Kebab'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('saveLocalTemplate', { ...save, archivePath: 'C:/x' }), undefined);
	});

	test('picks a template package in Electron main for importTemplatePackageFile and blocks UNC paths', async () => {
		const cancelled = createBroker([contosoWindow]);
		assert.deepStrictEqual(await cancelled.call(1, 'importTemplatePackageFile', {}), {
			ok: false,
			error: { code: 'CANCELLED', message: 'The CloudForge request was cancelled.' }
		});
		assert.deepStrictEqual(cancelled.dialogs.map(dialog => dialog.properties), [['openFile']]);
		assert.deepStrictEqual(cancelled.callsByWindow(), { 1: [] });

		const unc = createBroker([contosoWindow], { picked: ['\\\\server\\share\\template.zip'] });
		assert.strictEqual((await unc.call(1, 'importTemplatePackageFile', {})).ok, false);
		assert.deepStrictEqual(unc.callsByWindow(), { 1: [] });

		const local = createBroker([contosoWindow], {
			picked: ['D:\\Templates\\my-network.zip'],
			reply: () => ({ imported: true, outcome: 'added', templateId: 'example.team.my-network', version: '1.0.0' })
		});
		const imported = await local.call(1, 'importTemplatePackageFile', { replace: true });
		assert.strictEqual(imported.ok, true);
		assert.deepStrictEqual(local.callsByWindow(), {
			1: [{ method: 'importTemplatePackageFile', params: { replace: true, archivePath: 'D:\\Templates\\my-network.zip' } }]
		});

		await Promise.all([cancelled, unc, local].map(item => item.broker.stop()));
	});

	test('validates downloadProviderPackage params', () => {
		const address = 'registry.terraform.io/hashicorp/azurerm';
		assert.deepStrictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '3.116.0' }), { address, version: '3.116.0' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '3.116.0', platforms: ['windows_amd64', 'linux_amd64'], engine: 'terraform' }), { address, version: '3.116.0', platforms: ['windows_amd64', 'linux_amd64'], engine: 'terraform' });
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address: 'hashicorp/azurerm', version: '3.116.0' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '../3' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '3.116.0', platforms: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '3.116.0', platforms: ['../x'] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', { address, version: '3.116.0', archivePath: 'C:\\x.zip' }), undefined);
	});

	test('picks a local .zip archive in Electron main for importMirrorPackage and blocks UNC paths', async () => {
		const sha = 'a'.repeat(64);
		const params = {
			address: 'registry.terraform.io/hashicorp/azurerm',
			version: '5.14.0',
			platform: 'windows_amd64',
			expectedSha256: sha,
			publisher: 'HashiCorp'
		};

		const cancelled = createBroker([contosoWindow]);
		assert.deepStrictEqual(await cancelled.call(1, 'importMirrorPackage', params), {
			ok: false,
			error: { code: 'CANCELLED', message: 'The CloudForge request was cancelled.' }
		});
		assert.deepStrictEqual(cancelled.dialogs.map(dialog => dialog.properties), [['openFile']]);
		assert.deepStrictEqual(cancelled.callsByWindow(), { 1: [] });

		const unc = createBroker([contosoWindow], { picked: ['\\\\server\\share\\provider.zip'] });
		assert.deepStrictEqual(await unc.call(1, 'importMirrorPackage', params), {
			ok: false,
			error: { code: 'SCOPE_DENIED', message: 'The requested CloudForge workspace is not active in this window.' }
		});
		assert.deepStrictEqual(unc.callsByWindow(), { 1: [] });

		const local = createBroker([contosoWindow], {
			picked: ['D:\\Mirrors\\terraform-provider-azurerm_5.14.0_windows_amd64.zip'],
			reply: () => ({ created: true, package: { key: { address: params.address, version: params.version, platform: params.platform }, sizeBytes: 1024, sha256: sha, recordedAt: '2026-11-25T00:00:00Z' } })
		});
		const imported = await local.call(1, 'importMirrorPackage', params);
		assert.strictEqual(imported.ok, true);
		assert.deepStrictEqual(local.callsByWindow(), {
			1: [{ method: 'importMirrorPackage', params: { ...params, archivePath: 'D:\\Mirrors\\terraform-provider-azurerm_5.14.0_windows_amd64.zip' }, timeoutMs: 65000 }]
		});

		await Promise.all([cancelled, unc, local].map(item => item.broker.stop()));
	});

	test('validates Stage 18A agent tool parameters', () => {
		const rev = 'd'.repeat(64);
		const scope = { workspaceId: 'ws-1', architectureId: 'arch-1' };
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentArchitectureBrief', scope), scope);
		assert.strictEqual(validateCloudForgeServiceParams('agentArchitectureBrief', { ...scope, extra: true }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentReadResource', { ...scope, address: 'azurerm_subnet.app' }), { ...scope, address: 'azurerm_subnet.app' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentReadResource', { ...scope, address: 'module.net["a"]' }), { ...scope, address: 'module.net["a"]' });
		assert.strictEqual(validateCloudForgeServiceParams('agentReadResource', { ...scope, address: 'a b' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentReadFile', { ...scope, fileName: 'main.tf' }), { ...scope, fileName: 'main.tf' });
		assert.strictEqual(validateCloudForgeServiceParams('agentReadFile', { ...scope, fileName: '../main.tf' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentDescribeSchema', { typeName: 'azurerm_subnet' }), { typeName: 'azurerm_subnet' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentDescribeSchema', { typeName: 'aws_ami', kind: 'data' }), { typeName: 'aws_ami', kind: 'data' });
		assert.strictEqual(validateCloudForgeServiceParams('agentDescribeSchema', { typeName: 'Azurerm Subnet' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentSearchTypes', { query: 'virtual network', limit: 5 }), { query: 'virtual network', limit: 5 });
		assert.strictEqual(validateCloudForgeServiceParams('agentSearchTypes', { query: '' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('agentSearchTypes', { query: 'x', limit: 51 }), undefined);
		const files = [{ fileName: 'network.tf', contents: 'resource "x_y" "z" {}' }];
		assert.deepStrictEqual(validateCloudForgeServiceParams('agentVerifyChangeSet', { ...scope, baseSourceRevision: rev, files }), { ...scope, baseSourceRevision: rev, files });
		assert.strictEqual(validateCloudForgeServiceParams('agentVerifyChangeSet', { ...scope, files: [] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('agentVerifyChangeSet', { ...scope, baseSourceRevision: 'nope', files }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('agentVerifyChangeSet', { ...scope, files: [{ fileName: 'a.tf', contents: 'x', rationale: 'r' }] }), undefined);
	});

	test('validates Stage 12A skills, blueprints, learning, proposals, and scoped MCP grant parameters and attaches broker mcpCommand', async () => {
		const rev = 'c'.repeat(64);
		assert.deepStrictEqual(validateCloudForgeServiceParams('selectTerraformSkills', { taskKind: 'topology', prompt: 'Azure hub spoke', runtime: 'openTofu' }), { taskKind: 'topology', prompt: 'Azure hub spoke', runtime: 'openTofu' });
		assert.strictEqual(validateCloudForgeServiceParams('selectTerraformSkills', { taskKind: 'deploy' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listBuiltinSkills', {}), {});
		assert.deepStrictEqual(validateCloudForgeServiceParams('listBuiltinSkills', { category: 'cloudforge-diagram' }), { category: 'cloudforge-diagram' });
		assert.strictEqual(validateCloudForgeServiceParams('listBuiltinSkills', { category: 'arbitrary' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', {}), {});
		assert.deepStrictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', { blueprintId: 'azure-hub-spoke' }), { blueprintId: 'azure-hub-spoke' });
		assert.deepStrictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', { blueprintId: 'aws-landing-zone', prefix: 'prod-uk', region: 'eu-west-2', cidrBaseOctet: 20 }), { blueprintId: 'aws-landing-zone', prefix: 'prod-uk', region: 'eu-west-2', cidrBaseOctet: 20 });
		assert.strictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', { prefix: 'prod-uk' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', { blueprintId: 'azure-hub-spoke', cidrBaseOctet: 255 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('getTopologyBlueprint', { blueprintId: '../escape' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('getLearningRecord', { workspaceId, architectureId: `${workspaceId}-architecture-1` }), { workspaceId, architectureId: `${workspaceId}-architecture-1` });
		assert.strictEqual(validateCloudForgeServiceParams('getLearningRecord', { workspaceId, architectureId: `${workspaceId}-architecture-1`, path: 'C:\\x' }), undefined);
		assert.ok(validateCloudForgeServiceParams('saveLearningRecord', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			task: { title: 'Hub lab', mode: 'guided', objective: 'Build a VNet', requirements: [], assumptions: [], skillIds: ['terraform-style-guide'] },
			notes: {}
		}));
		assert.strictEqual(validateCloudForgeServiceParams('saveLearningRecord', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			task: { title: 'Bad mode', mode: 'auto', objective: 'x' }
		}), undefined);

		const validProposal = {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			origin: 'mcp:codex',
			title: 'Add subnet',
			summary: 'Adds snet-app',
			baseSourceRevision: rev,
			skillIds: ['cloudforge-diagram-authoring'],
			requirementIds: ['req-1'],
			files: [{ fileName: 'network.tf', contents: 'resource "azurerm_subnet" "app" {}\n', rationale: 'App tier' }]
		};
		assert.deepStrictEqual(validateCloudForgeServiceParams('submitProposal', validProposal), validProposal);
		assert.strictEqual(validateCloudForgeServiceParams('submitProposal', { ...validProposal, files: [{ fileName: '../escape.tf', contents: 'a' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('submitProposal', { ...validProposal, files: [{ fileName: 'secrets.tfvars', contents: 'a' }] }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('submitProposal', { ...validProposal, files: [{ fileName: 'main.tf', contents: 'a' }, { fileName: 'MAIN.tf', contents: 'b' }] }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('reviewProposal', { workspaceId, architectureId: `${workspaceId}-architecture-1`, proposalId: 'prop-1', action: 'markAccepted' }), { workspaceId, architectureId: `${workspaceId}-architecture-1`, proposalId: 'prop-1', action: 'markAccepted' });
		assert.strictEqual(validateCloudForgeServiceParams('reviewProposal', { workspaceId, architectureId: `${workspaceId}-architecture-1`, proposalId: 'prop-1', action: 'apply' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('issueMcpGrant', { workspaceId, architectureId: `${workspaceId}-architecture-1`, clientLabel: 'vscode-agent', ttlMinutes: 60 }), { workspaceId, architectureId: `${workspaceId}-architecture-1`, clientLabel: 'vscode-agent', ttlMinutes: 60 });
		assert.strictEqual(validateCloudForgeServiceParams('issueMcpGrant', { workspaceId, architectureId: `${workspaceId}-architecture-1`, ttlMinutes: 2 }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('issueMcpGrant', { workspaceId, architectureId: `${workspaceId}-architecture-1`, ttlMinutes: 9999 }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('listMcpGrants', {}), {});
		assert.strictEqual(validateCloudForgeServiceParams('listMcpGrants', { workspaceId }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('revokeMcpGrant', { grantId: 'cfmcp-1234' }), { grantId: 'cfmcp-1234' });

		const { broker, call } = createBroker([contosoWindow], {
			reply: () => ({
				grantId: 'cfmcp-deadbeef',
				grantIdPreview: 'cfmcp-de…ef',
				displayName: 'Contoso Hub',
				clientLabel: 'vscode-agent',
				readOnly: false,
				createdAt: '2026-11-26T00:00:00Z',
				expiresAtEpoch: 1999999999,
				active: true,
				revoked: false,
				mcpArgs: ['--mcp', '--grant', 'cfmcp-deadbeef']
			})
		});
		const issued = await call(1, 'issueMcpGrant', { workspaceId, architectureId: `${workspaceId}-architecture-1`, clientLabel: 'vscode-agent' });
		assert.strictEqual(issued.ok, true);
		if (issued.ok) {
			const payload = issued.value as Record<string, unknown>;
			assert.strictEqual(payload.grantId, 'cfmcp-deadbeef');
			assert.strictEqual(typeof payload.mcpCommand, 'string');
			assert.ok(String(payload.mcpCommand).endsWith('cloudforge-service.exe'));
		}
		await broker.stop();
	});

	test('validates exportPortableBundle (with native folder picker) and runEngineFmt parameters', async () => {
		const rev = 'e'.repeat(64);
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineFmt', { workspaceId, architectureId: `${workspaceId}-architecture-1`, mode: 'check', engine: 'openTofu' }), { workspaceId, architectureId: `${workspaceId}-architecture-1`, mode: 'check', engine: 'openTofu' });
		assert.strictEqual(validateCloudForgeServiceParams('runEngineFmt', { workspaceId, architectureId: `${workspaceId}-architecture-1`, mode: 'apply' }), undefined);
		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineFmt', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: rev, mode: 'apply' }), { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: rev, mode: 'apply' });

		assert.deepStrictEqual(validateCloudForgeServiceParams('exportPortableBundle', { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: 'contoso-export', platforms: ['windows_amd64', 'linux_amd64'] }), { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: 'contoso-export', platforms: ['windows_amd64', 'linux_amd64'] });
		assert.strictEqual(validateCloudForgeServiceParams('exportPortableBundle', { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: 'contoso-export', destinationPath: 'C:\\Windows' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('exportPortableBundle', { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: '../escape' }), undefined);

		const local = createBroker([contosoWindow], {
			picked: ['D:\\Exports'],
			reply: () => ({ bundleName: 'contoso-export', verificationStatus: 'verified', bundleSha256: rev })
		});
		const exported = await local.call(1, 'exportPortableBundle', { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: 'contoso-export' });
		assert.strictEqual(exported.ok, true);
		assert.deepStrictEqual(local.callsByWindow(), {
			1: [{ method: 'exportPortableBundle', params: { workspaceId, architectureId: `${workspaceId}-architecture-1`, bundleName: 'contoso-export', destinationPath: 'D:\\Exports' } }]
		});
		await local.broker.stop();
	});

	test('validates Stage 8C transactional provider upgrade and journal recovery parameters', async () => {
		const rev = 'f'.repeat(64);
		const proposalId = 'upgrade-' + 'a'.repeat(32);
		assert.deepStrictEqual(validateCloudForgeServiceParams('previewProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			providerAddress: 'hashicorp/azurerm',
			targetVersion: '6.0.0',
			targetConstraint: '~> 6.0',
			engine: 'openTofu',
			platforms: ['windows_amd64', 'linux_amd64']
		}), {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			providerAddress: 'hashicorp/azurerm',
			targetVersion: '6.0.0',
			targetConstraint: '~> 6.0',
			engine: 'openTofu',
			platforms: ['windows_amd64', 'linux_amd64']
		});
		assert.strictEqual(validateCloudForgeServiceParams('previewProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			providerAddress: '../escape',
			targetVersion: '6.0.0'
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('previewProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			providerAddress: 'hashicorp/azurerm',
			targetVersion: '6.0.0-beta1'
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('applyProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			expectedSourceRevision: rev,
			proposalId
		}), {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			expectedSourceRevision: rev,
			proposalId
		});
		assert.strictEqual(validateCloudForgeServiceParams('applyProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			expectedSourceRevision: rev,
			proposalId: 'not-an-upgrade-id'
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('applyProviderUpgrade', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			proposalId
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('recoverUpgradeJournal', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`
		}), {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`
		});
		assert.strictEqual(validateCloudForgeServiceParams('recoverUpgradeJournal', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			extra: true
		}), undefined);
	});

	test('validates Stage 16 recovery snapshot list, preview and apply', () => {
		const scope = { workspaceId: 'ws-1', architectureId: 'arch-1' };
		const preview = { ...scope, expectedSourceRevision: 'a'.repeat(64), snapshotId: '0123456789abcdef0123456789abcdef' };
		const apply = { ...preview, previewToken: 'restore-0123' };
		assert.deepStrictEqual([
			validateCloudForgeServiceParams('listRecoverySnapshots', scope),
			validateCloudForgeServiceParams('listRecoverySnapshots', { ...scope, limit: 5 }),
			validateCloudForgeServiceParams('previewRestoreSnapshot', preview),
			validateCloudForgeServiceParams('previewRestoreSnapshot', { ...preview, snapshotId: '../main.tf' }),
			validateCloudForgeServiceParams('previewRestoreSnapshot', { ...preview, previewToken: 'restore-0123' }),
			validateCloudForgeServiceParams('previewRestoreSnapshot', { ...scope, snapshotId: preview.snapshotId }),
			validateCloudForgeServiceParams('applyRestoreSnapshot', apply),
			validateCloudForgeServiceParams('applyRestoreSnapshot', preview),
			validateCloudForgeServiceParams('applyRestoreSnapshot', { ...apply, contents: 'resource "a" "b" {}' })
		], [scope, undefined, preview, undefined, undefined, undefined, apply, undefined, undefined]);
	});

	test('validates listProviderVersions, downloadProviderPackage, and runEngineInitOffline createLockFile parity', () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('listProviderVersions', {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			refresh: true,
			engine: 'openTofu'
		}), {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			refresh: true,
			engine: 'openTofu'
		});
		assert.strictEqual(validateCloudForgeServiceParams('listProviderVersions', { address: 'hashicorp/azurerm' }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('listProviderVersions', { address: 'registry.opentofu.org/hashicorp/azurerm', refresh: 'yes' }), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('downloadProviderPackage', {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			version: '5.14.0',
			platforms: ['windows_amd64', 'linux_amd64'],
			engine: 'openTofu'
		}), {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			version: '5.14.0',
			platforms: ['windows_amd64', 'linux_amd64'],
			engine: 'openTofu'
		});
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			version: '../escape'
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('downloadProviderPackage', {
			address: 'registry.opentofu.org/hashicorp/azurerm',
			version: '5.14.0',
			platforms: []
		}), undefined);

		assert.deepStrictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			createLockFile: true
		}), {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			createLockFile: true
		});
		assert.strictEqual(validateCloudForgeServiceParams('runEngineInitOffline', {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			createLockFile: 'true'
		}), undefined);
	});

	test('isolates separate CloudForge sidecar instances across multiple open windows and stops only closed windows', async () => {
		const onOpen = new Emitter<{ readonly id: number }>();
		const onDestroy = new Emitter<{ readonly id: number }>();
		const activeWindows = new Map<number, FakeWindow>([[1, contosoWindow]]);
		const created: Array<{ readonly service: FakeService; started: boolean; stopped: boolean }> = [];

		const broker = new CloudForgeServiceBroker(
			'C:\\app',
			new NullLogService(),
			{
				onDidOpenWindow: onOpen.event,
				onDidDestroyWindow: onDestroy.event,
				getWindows: () => [...activeWindows.values()],
				getWindowById: id => {
					const win = activeWindows.get(id);
					return win ? { openedWorkspace: win.openedWorkspace, win: null } : undefined;
				}
			},
			{
				resolveLocalWorkspace: async configPath => [...activeWindows.values()].find(win => win.resolved?.configPath.toString() === configPath.toString())?.resolved
			},
			{
				showOpenDialog: async () => ({ canceled: true, filePaths: [] })
			},
			() => {
				const entry = {
					started: false,
					stopped: false,
					service: new FakeService((_method, params) => ({ echoProject: params.projectPath }))
				};
				const origStart = entry.service.start.bind(entry.service);
				const origStop = entry.service.stop.bind(entry.service);
				entry.service.start = async () => { entry.started = true; return origStart(); };
				entry.service.stop = async () => { entry.stopped = true; return origStop(); };
				created.push(entry);
				return entry.service;
			}
		);

		try {
			assert.strictEqual(created.length, 1);
			assert.strictEqual(created[0].started, true);

			// Open a second independent project window
			activeWindows.set(2, fabrikamWindow);
			onOpen.fire({ id: 2 });
			assert.strictEqual(created.length, 2);
			assert.strictEqual(created[1].started, true);

			const res1 = await broker.call<CloudForgeCallResult>('window:1', 'openProject', {});
			const res2 = await broker.call<CloudForgeCallResult>('window:2', 'openProject', {});
			assert.deepStrictEqual(res1, { ok: true, value: { echoProject: fsPath('C:\\Projects\\Contoso Platform') } });
			assert.deepStrictEqual(res2, { ok: true, value: { echoProject: fsPath('D:\\Work\\Fabrikam') } });
			assert.strictEqual(created[0].service.calls.length, 1);
			assert.strictEqual(created[1].service.calls.length, 1);

			// Closing window 1 stops only window 1's sidecar; window 2 continues serving requests
			activeWindows.delete(1);
			onDestroy.fire({ id: 1 });
			assert.strictEqual(created[0].stopped, true);
			assert.strictEqual(created[1].stopped, false);

			const afterClose1 = await broker.call<CloudForgeCallResult>('window:1', 'openProject', {});
			assert.strictEqual(afterClose1.ok, false);
			const afterClose2 = await broker.call<CloudForgeCallResult>('window:2', 'openProject', {});
			assert.deepStrictEqual(afterClose2, { ok: true, value: { echoProject: fsPath('D:\\Work\\Fabrikam') } });
		} finally {
			await broker.stop();
			onOpen.dispose();
			onDestroy.dispose();
		}
		assert.strictEqual(created[1].stopped, true);
	});

	test('validates Stage 14 projectEphemeralSnapshot overlays and enforces redaction, relative paths, and batch caps', () => {
		const validDiskRev = 'a'.repeat(64);
		const validClientKey = 'b'.repeat(64);
		const validPayload = {
			workspaceId,
			architectureId: `${workspaceId}-architecture-1`,
			expectedDiskSourceRevision: validDiskRev,
			generation: 3,
			clientSnapshotKey: validClientKey,
			incomplete: true,
			omittedFiles: [{ relativePath: 'big.tf', reason: 'oversized' }],
			buffers: [
				{
					relativePath: 'main.tf',
					kind: 'hcl',
					documentVersion: 4,
					dirty: true,
					redacted: false,
					text: 'resource "azurerm_resource_group" "rg" {}',
				},
				{
					relativePath: 'prod.tfvars',
					kind: 'tfvars',
					documentVersion: 2,
					dirty: true,
					redacted: true,
				},
				{
					relativePath: '.terraform.lock.hcl',
					kind: 'lockfile',
					documentVersion: 1,
					dirty: false,
					redacted: false,
				},
			],
		};
		assert.deepStrictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', validPayload), validPayload);

		// Reject unredacted .tfvars or text on .tfvars
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			buffers: [{ relativePath: 'prod.tfvars', kind: 'tfvars', documentVersion: 1, dirty: true, redacted: false, text: 'secret = "x"' }],
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			buffers: [{ relativePath: 'prod.tfvars', kind: 'tfvars', documentVersion: 1, dirty: true, redacted: true, text: 'secret = "x"' }],
		}), undefined);

		// Reject path traversal and backslash paths
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			buffers: [{ relativePath: '../outside.tf', kind: 'hcl', documentVersion: 1, dirty: true, redacted: false, text: '' }],
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			buffers: [{ relativePath: 'modules\\net\\main.tf', kind: 'hcl', documentVersion: 1, dirty: true, redacted: false, text: '' }],
		}), undefined);

		// Reject generation < 1, unknown fields, and oversized batch payload (> 1,900,000 bytes)
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			generation: 0,
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			extraField: true,
		}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('projectEphemeralSnapshot', {
			...validPayload,
			buffers: [{ relativePath: 'huge.tf', kind: 'hcl', documentVersion: 1, dirty: true, redacted: false, text: 'x'.repeat(1_900_001) }],
		}), undefined);
	});

	test('a check of the cloud takes the inputs of a plan, never a destroy, and leaves a waiting plan alone', async () => {
		const check = { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: 'b'.repeat(64) };
		const inputs = { ...check, engine: 'openTofu', cloudProviders: ['aws'], varFile: 'dev.tfvars', inputRevision: 'c'.repeat(64) };
		assert.deepStrictEqual(validateCloudForgeServiceParams('checkCloudDrift', inputs), inputs);
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudDrift', { ...check, destroy: true }), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('checkCloudDrift', { ...check, varFile: '../dev.tfvars' }), undefined);
		const deploymentId = 'a'.repeat(32);
		const { broker, call, callsByWindow, messageBoxes } = createBroker([contosoWindow], {
			reply: method => method === 'prepareDeployment' ? { status: 'ready', deploymentId, confirmationToken: 'd'.repeat(32), destroy: false, summary: { create: 1, update: 0, replace: 0, delete: 0 }, resourceChanges: [], cloudTargets: [] }
				: { status: 'checked', resources: [] },
		});
		await call(1, 'prepareDeployment', check);
		assert.deepStrictEqual(await call(1, 'checkCloudDrift', check), { ok: true, value: { status: 'checked', resources: [] } });
		await call(1, 'startDeployment', { ...check, deploymentId });
		assert.strictEqual(messageBoxes.length, 1);
		assert.deepStrictEqual(callsByWindow()[1].map(item => item.method).slice(0, 2), ['prepareDeployment', 'checkCloudDrift']);
		await broker.stop();
	});

	test('maps DEPLOYMENT_UNSAFE error and builds multi-target, local-only and unverified native confirmations safely', async () => {
		const { broker, call } = createBroker([contosoWindow], { reply: () => { throw new CloudForgeServiceError('DEPLOYMENT_UNSAFE'); } });
		const errRes = await call(1, 'prepareDeployment', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: 'a'.repeat(64) });
		assert.deepStrictEqual(errRes, {
			ok: false,
			error: {
				code: 'DEPLOYMENT_UNSAFE',
				message: 'CloudForge blocked this deployment because its targets or state could not be verified safely.',
			}
		});
		await broker.stop();

		// Multi-target verified confirmation shows all destinations, directory/role, locations, workspace, input files and multi-target checkbox wording.
		const multi = buildDeploymentConfirmation({
			status: 'ready',
			destroy: false,
			summary: { create: 3, update: 0, replace: 0, delete: 0 },
			resourceChanges: [{ address: 'azurerm_resource_group.west', actionKind: 'create' }],
			inputSummary: { environment: 'prod', selectedFile: 'west.tfvars', autoFiles: ['terraform.tfvars'] },
			targetVerification: {
				status: 'verified',
				destinations: [
					{ family: 'azure', providerType: 'azurerm', alias: 'west', targetName: 'West DR', directoryOrRole: 'tenant …5555', signedInAs: 'op@contoso.com', locations: ['westus2'] },
					{ family: 'aws', providerType: 'aws', alias: 'dr', targetName: 'aws-dr', directoryOrRole: 'arn:aws:iam::…1234:role/deploy', signedInAs: 'op', locations: ['us-west-2'] },
				],
				blockers: [],
			},
		});
		assert.ok(multi);
		assert.match(multi.detail, /Accounts \(2\):/);
		assert.match(multi.detail, /azure \(west\): West DR · tenant …5555, signed in as op@contoso\.com \[westus2\]/);
		assert.match(multi.detail, /aws \(dr\): aws-dr · arn:aws:iam::…1234:role\/deploy, signed in as op \[us-west-2\]/);
		assert.match(multi.detail, /Workspace: prod/);
		assert.match(multi.detail, /Inputs: selected: west\.tfvars · auto-loaded: terraform\.tfvars/);
		assert.strictEqual(multi.checkboxLabel, 'I understand this creates or changes real resources across 2 targets (West DR (west), aws-dr (dr))');

		// Empty targets WITHOUT localOnly MUST say Unverified destination, NEVER local providers only.
		const unverified = buildDeploymentConfirmation({
			status: 'ready',
			destroy: false,
			summary: { create: 1, update: 0, replace: 0, delete: 0 },
			resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }],
			cloudTargets: [],
		});
		assert.ok(unverified);
		assert.match(unverified.detail, /Account: Unverified destination/);
		assert.doesNotMatch(unverified.detail, /local providers only/i);
		assert.match(unverified.checkboxLabel, /unverified destination/);

		// Proven localOnly explicitly shows Local-only (no cloud providers).
		const local = buildDeploymentConfirmation({
			status: 'ready',
			destroy: false,
			summary: { create: 1, update: 0, replace: 0, delete: 0 },
			resourceChanges: [{ address: 'random_id.main', actionKind: 'create' }],
			cloudTargets: [],
			targetVerification: { status: 'localOnly', destinations: [{ family: 'local', providerType: 'random', locations: [] }], blockers: [] },
		});
		assert.ok(local);
		assert.match(local.detail, /Account: Local-only \(no cloud providers\)/);
		assert.match(local.checkboxLabel, /this machine \(local providers only\)/);
	});

	test('includes stateLabel, workspace, engine and freshness in native confirmation and refuses blocked stateSummary tokens', async () => {
		const architectureId = `${workspaceId}-architecture-1`;
		const deploymentId = 'd'.repeat(32);
		const revision = 'e'.repeat(64);
		const token = 'f'.repeat(32);

		// Confirmation detail names State, Workspace, Engine and Freshness for owned/reused state.
		const ownedConfirm = buildDeploymentConfirmation({
			status: 'ready',
			destroy: false,
			engine: 'openTofu',
			engineVersion: '1.13.9',
			expiresInSeconds: 900,
			summary: { create: 1, update: 1, replace: 0, delete: 0 },
			resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }],
			inputSummary: { environment: 'default', selectedFile: 'prod.tfvars', autoFiles: ['terraform.tfvars'] },
			stateSummary: {
				stateLabel: 'local · workspace prod · terraform.tfstate · #a1b2c3d4',
				workspace: 'prod',
				ownershipStatus: 'owned',
				stateRevision: '1'.repeat(64),
				blockers: [],
			},
			targetVerification: {
				status: 'verified',
				destinations: [
					{ family: 'azure', providerType: 'azurerm', targetName: 'Prod Sub', directoryOrRole: 'tenant …9999', signedInAs: 'ops@contoso.com', locations: ['eastus'] },
				],
				blockers: [],
			},
		});
		assert.ok(ownedConfirm);
		assert.match(ownedConfirm.detail, /Engine: OpenTofu 1\.13\.9/);
		assert.match(ownedConfirm.detail, /Workspace: prod/);
		assert.match(ownedConfirm.detail, /State: local · workspace prod · terraform\.tfstate · #a1b2c3d4 \(reuses existing state\)/);
		assert.match(ownedConfirm.detail, /Freshness: valid for 15 min/);
		assert.match(ownedConfirm.detail, /Inputs: selected: prod\.tfvars · auto-loaded: terraform\.tfvars/);

		// Defense-in-depth: holdDeploymentToken MUST refuse to hold a token when stateSummary is blocked or has blockers.
		const blockedCases = [
			{ stateLabel: 'local · workspace prod · terraform.tfstate · #11112222', workspace: 'prod', ownershipStatus: 'conflict', stateRevision: '2'.repeat(64), blockers: [{ code: 'ownershipConflict', message: 'Different root.' }] },
			{ stateLabel: 'local · workspace prod · terraform.tfstate · #11112222', workspace: 'prod', ownershipStatus: 'unattributed', stateRevision: '2'.repeat(64), blockers: [{ code: 'unattributedState', message: 'Unattributed.' }] },
			{ stateLabel: 'local · workspace prod · terraform.tfstate · #11112222', workspace: 'prod', ownershipStatus: 'reconciliationRequired', stateRevision: '2'.repeat(64), blockers: [{ code: 'reconciliationRequired', message: 'Reconcile first.' }] },
			{ stateLabel: 'unavailable', workspace: 'unresolved', ownershipStatus: 'blocked', stateRevision: 'unavailable', blockers: [{ code: 'remoteBackend', message: 'Remote backend.' }] },
			{ stateLabel: 'local · workspace prod · terraform.tfstate · #11112222', workspace: 'prod', ownershipStatus: 'owned', stateRevision: '2'.repeat(64), blockers: [{ code: 'lockContention', message: 'Locked.' }] },
		];
		for (const badState of blockedCases) {
			const blockedBroker = createBroker([contosoWindow], {
				confirm: true,
				reply: method => method === 'prepareDeployment'
					? {
						status: 'ready',
						deploymentId,
						confirmationToken: token,
						destroy: false,
						engine: 'openTofu',
						engineVersion: '1.13.9',
						summary: { create: 1, update: 0, replace: 0, delete: 0 },
						resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }],
						cloudTargets: [{ provider: 'azure', targetName: 'Prod' }],
						stateSummary: badState,
					}
					: { deploymentId, state: 'running', destroy: false },
			});
			const prep = await blockedBroker.call(1, 'prepareDeployment', { workspaceId, architectureId, expectedSourceRevision: revision });
			assert.ok(prep.ok && !JSON.stringify(prep.value).includes(token), 'token must still be stripped from reply');
			const started = await blockedBroker.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId });
			assert.deepStrictEqual(started.ok ? 'ok' : started.error.code, 'INVALID_STATE', `blocked state (${badState.ownershipStatus}) must not hold a confirmation token`);
			assert.strictEqual(blockedBroker.messageBoxes.length, 0, 'native confirmation must not open for blocked state');
			assert.deepStrictEqual(blockedBroker.callsByWindow()[1].map(c => c.method), ['prepareDeployment']);
			await blockedBroker.broker.stop();
		}

		// Valid new state holds the token and displays State/Workspace/Engine in the native confirmation dialog.
		const okBroker = createBroker([contosoWindow], {
			confirm: true,
			reply: method => method === 'prepareDeployment'
				? {
					status: 'ready',
					deploymentId,
					confirmationToken: token,
					destroy: false,
					engine: 'terraform',
					engineVersion: '1.15.8',
					expiresInSeconds: 900,
					summary: { create: 1, update: 0, replace: 0, delete: 0 },
					resourceChanges: [{ address: 'azurerm_resource_group.rg', actionKind: 'create' }],
					cloudTargets: [{ provider: 'azure', targetName: 'Dev' }],
					stateSummary: {
						stateLabel: 'local · workspace default · terraform.tfstate · #9988aabb',
						workspace: 'default',
						ownershipStatus: 'new',
						stateRevision: 'absent',
						blockers: [],
					},
				}
				: { deploymentId, state: 'running', destroy: false },
		});
		const prepOk = await okBroker.call(1, 'prepareDeployment', { workspaceId, architectureId, expectedSourceRevision: revision });
		assert.ok(prepOk.ok);
		const startOk = await okBroker.call(1, 'startDeployment', { workspaceId, architectureId, expectedSourceRevision: revision, deploymentId });
		assert.strictEqual(startOk.ok, true);
		assert.strictEqual(okBroker.messageBoxes.length, 1);
		assert.match(String(okBroker.messageBoxes[0].detail), /Engine: Terraform 1\.15\.8/);
		assert.match(String(okBroker.messageBoxes[0].detail), /Workspace: default/);
		assert.match(String(okBroker.messageBoxes[0].detail), /State: local · workspace default · terraform\.tfstate · #9988aabb \(new local state\)/);
		await okBroker.broker.stop();
	});

	test('validates Stage 13 coordinator parameters and refuses renderer-supplied paths, scopeId, and internal scope RPCs', async () => {
		const revision = 'a'.repeat(64);
		const planDigest = 'b'.repeat(64);
		const architectureId = `${workspaceId}-architecture-1`;
		const validStart = {
			workspaceId,
			architectureId,
			requestKey: 'req-0001:run_a.1',
			expectedSourceRevision: revision,
			engine: 'terraform',
			target: {
				terraformWorkspace: 'prod',
				variableFiles: ['environments/prod.tfvars', 'common.tfvars.json'],
				cloudProviders: [{ provider: 'azure' }, { provider: 'aws', alias: 'dr' }],
			},
		};
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorStartRun', validStart), validStart);
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorApprovePlan', { runId: 'run-1', planDigest }), { runId: 'run-1', planDigest });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorListRuns', { limit: 50 }), { limit: 50 });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorListRuns', {}), {});
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorGetRun', { runId: 'run-1', operationCursor: 'cur-1', operationLimit: 100 }), { runId: 'run-1', operationCursor: 'cur-1', operationLimit: 100 });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorPollRun', { runId: 'run-1', afterSeq: 0, maxEvents: 256 }), { runId: 'run-1', afterSeq: 0, maxEvents: 256 });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorCancelRun', { runId: 'run-1' }), { runId: 'run-1' });

		// Reject renderer-supplied paths, scopeId, unknown keys, traversal, duplicates, and invalid bounds.
		const rejected: [string, unknown][] = [
			['coordinatorStartRun', { ...validStart, projectRootPath: 'C:\\Projects\\Evil' }],
			['coordinatorStartRun', { ...validStart, architectureRootPath: 'C:\\Projects\\Evil\\arch' }],
			['coordinatorStartRun', { ...validStart, scopeId: 'deployment-scope-1' }],
			['coordinatorStartRun', { ...validStart, requestKey: 'bad key with space' }],
			['coordinatorStartRun', { ...validStart, expectedSourceRevision: 'short' }],
			['coordinatorStartRun', { ...validStart, engine: 'bash' }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, variableFiles: ['../secret.tfvars'] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, variableFiles: ['C:\\secret.tfvars'] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, variableFiles: ['env\\dev.tfvars'] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, variableFiles: ['dev.tfvars', 'DEV.tfvars'] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, variableFiles: ['main.tf'] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, cloudProviders: [{ provider: 'azure' }, { provider: 'azure' }] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, cloudProviders: [{ provider: 'oracle' }] } }],
			['coordinatorStartRun', { ...validStart, target: { ...validStart.target, cloudProviders: [{ provider: 'azure', token: 'secret' }] } }],
			['coordinatorApprovePlan', { runId: 'run-1', planDigest: 'not-hex' }],
			['coordinatorListRuns', { limit: 201 }],
			['coordinatorGetRun', { runId: 'run-1', operationLimit: 501 }],
			['coordinatorPollRun', { runId: 'run-1', afterSeq: -1 }],
			['coordinatorPollRun', { runId: 'run-1', afterSeq: 0, maxEvents: 513 }],
			['coordinatorCancelRun', { runId: 'run-1', force: true }],
			['coordinatorListRuns', { architectureIds: ['injected'] }],
			['coordinatorDeleteRuns', {}],
			['coordinatorDeleteRuns', { runIds: ['run-1'], architectureIds: ['injected'] }],
			['coordinatorDeleteRuns', { runIds: ['bad\ncontrol'] }],
			['registerDeploymentScope', { projectRootPath: 'C:\\x', architectureRootPath: 'C:\\x', expectedSourceRevision: revision }],
			['revokeDeploymentScope', { scopeId: 'deployment-scope-1' }],
		];
		assert.deepStrictEqual(rejected.map(([cmd, params]) => validateCloudForgeCoordinatorParams(cmd, params)), rejected.map(() => undefined));

		// Broker refuses direct calls to internal coordinator scope methods and maps Stage 13 error codes.
		const { broker, call } = createBroker([contosoWindow]);
		assert.deepStrictEqual((await call(1, 'registerDeploymentScope', { projectRootPath: 'C:\\x', architectureRootPath: 'C:\\x', expectedSourceRevision: revision })), {
			ok: false,
			error: { code: 'SERVICE_UNAVAILABLE', message: 'The CloudForge service is unavailable.' }
		});
		assert.deepStrictEqual((await call(1, 'revokeDeploymentScope', { scopeId: 'deployment-scope-1' })), {
			ok: false,
			error: { code: 'SERVICE_UNAVAILABLE', message: 'The CloudForge service is unavailable.' }
		});
		assert.deepStrictEqual((await call(1, 'coordinatorStartRun', { ...validStart, scopeId: 'injected' })), {
			ok: false,
			error: { code: 'INVALID_PARAMS', message: 'The CloudForge request is invalid.' }
		});
		await broker.stop();
	});

	test('routes Stage 13 coordinator runs across windows, resolves trusted paths, revokes scope on window close without stopping coordinator, and cancels active runs on app shutdown', async () => {
		const onOpen = new Emitter<{ readonly id: number }>();
		const onDestroy = new Emitter<{ readonly id: number }>();
		const activeWindows = new Map<number, FakeWindow>([[1, contosoWindow], [2, fabrikamWindow]]);
		const revision = 'a'.repeat(64);
		const architectureId = `${workspaceId}-architecture-1`;
		const sidecars = new Map<number, { stopped: boolean; service: FakeService }>();
		const pendingIds = [1, 2];
		let coordinatorCreated = 0;
		let coordinatorStopped = false;
		let coordinatorService: FakeService | undefined;

		const broker = new CloudForgeServiceBroker(
			'C:\\app',
			new NullLogService(),
			{
				onDidOpenWindow: onOpen.event,
				onDidDestroyWindow: onDestroy.event,
				getWindows: () => [...activeWindows.values()],
				getWindowById: id => {
					const w = activeWindows.get(id);
					return w ? { openedWorkspace: w.openedWorkspace, win: null } : undefined;
				}
			},
			{
				resolveLocalWorkspace: async configPath => [...activeWindows.values()].find(w => w.resolved?.configPath.toString() === configPath.toString())?.resolved
			},
			{
				showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
				showMessageBox: async () => ({ response: 0, checkboxChecked: false }),
			},
			() => {
				const id = pendingIds.shift()!;
				const entry = {
					stopped: false,
					service: new FakeService((method, params) => {
						if (method === 'openProject') {
							return { kind: 'project', workspaceId, architectures: [] };
						}
						if (method === 'identifyDeploymentArchitectures') {
							return { workspaceId: params.workspaceId, architectures: [{ architectureId, deploymentArchitectureId: 'coord-arch-1' }] };
						}
						if (method === 'readArchitecture') {
							return {
								workspaceId: params.workspaceId,
								architectureId: params.architectureId,
								sourceRevision: revision,
								sourceRoot: ['architectures', 'sandbox'],
								displayName: 'sandbox',
							};
						}
						return {};
					})
				};
				const origStop = entry.service.stop.bind(entry.service);
				entry.service.stop = async () => { entry.stopped = true; return origStop(); };
				sidecars.set(id, entry);
				return entry.service;
			},
			undefined,
			() => {
				coordinatorCreated++;
				const service = new FakeService((method, params) => {
					switch (method) {
						case 'registerDeploymentScope':
							return { scopeId: 'deployment-scope-1', architectureId: 'coord-arch-1', displayName: 'sandbox', sourceRevision: revision };
						case 'startDeploymentRun':
							return { runId: 'deployment-run-1', status: 'planning', reusedActive: false, run: { runId: 'deployment-run-1', status: 'planning' } };
						case 'listDeploymentRuns':
							return {
								entries: [
									{ type: 'run', runId: 'deployment-run-1', status: 'applying' },
									{ type: 'run', runId: 'deployment-run-2', status: 'awaitingApproval' },
									{ type: 'run', runId: 'deployment-run-3', status: 'succeeded' },
								]
							};
						case 'getDeploymentRun':
							return { run: { runId: params.runId, status: 'planning' }, operations: [] };
						case 'pollDeploymentRun':
							return { events: [], nextSeq: params.afterSeq, cursorGap: false };
						case 'cancelDeploymentRun':
							return { run: { runId: params.runId, status: 'cancelled' } };
						case 'revokeDeploymentScope':
							return { scopeId: params.scopeId, revoked: true };
						default:
							return {};
					}
				});
				const origStop = service.stop.bind(service);
				service.stop = async () => { coordinatorStopped = true; return origStop(); };
				coordinatorService = service;
				return service;
			}
		);

		try {
			// Lazy coordinator is not spawned until the first coordinator IPC command.
			assert.strictEqual(coordinatorCreated, 0);

			// Window 1 starts a run; Electron main resolves trusted paths from Window 1's workspace + sidecar readArchitecture.
			const started = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorStartRun', {
				workspaceId,
				architectureId,
				requestKey: 'req-1',
				expectedSourceRevision: revision,
				engine: 'terraform',
				target: {
					terraformWorkspace: 'default',
					variableFiles: ['environments/dev.tfvars'],
					cloudProviders: [{ provider: 'azure' }],
				},
			});
			assert.strictEqual(started.ok, true);
			assert.strictEqual(coordinatorCreated, 1);
			assert.ok(coordinatorService);
			assert.deepStrictEqual(sidecars.get(1)!.service.calls, [{
				method: 'readArchitecture',
				params: { workspaceId, architectureId, expectedSourceRevision: revision },
			}]);
			assert.deepStrictEqual(coordinatorService.calls.slice(0, 2), [
				{
					method: 'registerDeploymentScope',
					params: {
						projectRootPath: fsPath('C:\\Projects\\Contoso Platform'),
						architectureRootPath: fsPath('C:\\Projects\\Contoso Platform\\architectures\\sandbox'),
						expectedSourceRevision: revision,
						architectureName: 'sandbox',
					},
				},
				{
					method: 'startDeploymentRun',
					params: {
						scopeId: 'deployment-scope-1',
						requestKey: 'req-1',
						expectedSourceRevision: revision,
						engine: 'terraform',
						target: {
							terraformWorkspace: 'default',
							variableFiles: ['environments/dev.tfvars'],
							cloudProviders: [{ provider: 'azure' }],
						},
					},
				},
			]);

			// A window without an open project has no runs to list; with one it asks for that project's runs only.
			assert.deepStrictEqual(await broker.call<CloudForgeCallResult>('window:2', 'coordinatorListRuns', { limit: 50 }), { ok: true, value: { entries: [] } });
			assert.strictEqual(coordinatorService.calls.some(c => c.method === 'listDeploymentRuns'), false);
			assert.strictEqual((await broker.call<CloudForgeCallResult>('window:2', 'openProject', {})).ok, true);

			// Window 2 shares the exact same coordinator instance and sees the same runs.
			const listed = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorListRuns', { limit: 50 });
			const got = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorGetRun', { runId: 'deployment-run-1', operationLimit: 25 });
			const polled = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorPollRun', { runId: 'deployment-run-1', afterSeq: 0, maxEvents: 100 });
			assert.deepStrictEqual(coordinatorService.calls.find(c => c.method === 'listDeploymentRuns')?.params, { limit: 50, architectureIds: ['coord-arch-1'] });
			assert.strictEqual((await broker.call<CloudForgeCallResult>('window:2', 'coordinatorDeleteRuns', { runIds: ['deployment-run-3'] })).ok, true);
			assert.deepStrictEqual(coordinatorService.calls.find(c => c.method === 'deleteDeploymentRuns')?.params, { runIds: ['deployment-run-3'], batchIds: [], architectureIds: ['coord-arch-1'] });
			assert.deepStrictEqual([listed.ok, got.ok, polled.ok], [true, true, true]);
			assert.strictEqual(coordinatorCreated, 1, 'Windows must share one app-scoped coordinator.');

			// Closing Window 1 stops ONLY Window 1's sidecar and revokes its scope without stopping the coordinator or cancelling runs.
			activeWindows.delete(1);
			onDestroy.fire({ id: 1 });
			await Promise.resolve();
			assert.strictEqual(sidecars.get(1)!.stopped, true);
			assert.strictEqual(sidecars.get(2)!.stopped, false);
			assert.strictEqual(coordinatorStopped, false);
			assert.ok(coordinatorService.calls.some(c => c.method === 'revokeDeploymentScope' && c.params.scopeId === 'deployment-scope-1'));
			assert.strictEqual(coordinatorService.calls.some(c => c.method === 'cancelDeploymentRun'), false);

			// Window 2 continues querying the shared coordinator after Window 1 closed.
			const stillListed = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorListRuns', {});
			assert.strictEqual(stillListed.ok, true);
		} finally {
			await broker.stop();
			onOpen.dispose();
			onDestroy.dispose();
		}

		// App shutdown lists active runs, cancels only non-terminal runs, and stops the coordinator.
		assert.strictEqual(coordinatorStopped, true);
		assert.strictEqual(sidecars.get(2)!.stopped, true);
		const cancelCalls = coordinatorService!.calls.filter(c => c.method === 'cancelDeploymentRun').map(c => c.params.runId);
		assert.deepStrictEqual(cancelCalls, ['deployment-run-1', 'deployment-run-2']);
	});

	test('requires native OS confirmation with exact planDigest before coordinatorApprovePlan calls approveDeploymentPlan', async () => {
		const planDigest = 'c'.repeat(64);
		const wrongDigest = 'd'.repeat(64);
		const runId = 'deployment-run-1';
		const fetchedRun = {
			run: {
				runId,
				architectureId: 'architecture-1',
				displayName: 'sandbox',
				sourceRevision: 'a'.repeat(64),
				status: 'awaitingApproval',
				cancelRequested: false,
				target: {
					terraformWorkspace: 'prod',
					variableFiles: ['environments/prod.tfvars'],
					cloudProviders: [{ provider: 'azure' }, { provider: 'aws', alias: 'dr' }],
				},
				engine: { name: 'terraform', version: '1.10.0' },
				plan: {
					planDigest,
					summary: { create: 2, update: 1, replace: 0, delete: 0, read: 0, noOp: 0, total: 3 },
				},
			},
			operations: [
				{ resourceRef: 'ref-1', type: 'azurerm_resource_group', label: 'sandbox', action: 'create', changedAttributePaths: ['name'], hasSensitiveAttributes: false, status: 'planned' },
			],
		};

		const previewConfirmation = buildCoordinatorApprovalConfirmation(fetchedRun);
		assert.ok(previewConfirmation);
		assert.match(previewConfirmation.detail, /Architecture: sandbox/);
		assert.match(previewConfirmation.detail, /Workspace: prod/);
		assert.match(previewConfirmation.detail, /Target: azure, aws \(dr\)/);
		assert.match(previewConfirmation.detail, /Inputs: environments\/prod\.tfvars/);
		assert.match(previewConfirmation.detail, new RegExp(`Plan digest: ${planDigest}`));
		assert.match(previewConfirmation.detail, /Changes: 2 to create, 1 to update, 0 to replace, 0 to destroy\./);
		assert.match(previewConfirmation.detail, /create\s+azurerm_resource_group\.sandbox/);

		const makeCoordinatorBroker = (confirm: boolean) => {
			const messageBoxes: electron.MessageBoxOptions[] = [];
			let coordinator: FakeService | undefined;
			const broker = new CloudForgeServiceBroker(
				'C:\\app',
				new NullLogService(),
				{
					onDidOpenWindow: Event.None,
					onDidDestroyWindow: Event.None,
					getWindows: () => [contosoWindow],
					getWindowById: id => id === 1 ? { openedWorkspace: contosoWindow.openedWorkspace, win: null } : undefined,
				},
				{
					resolveLocalWorkspace: async () => contosoWindow.resolved,
				},
				{
					showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
					showMessageBox: async boxOptions => {
						messageBoxes.push(boxOptions);
						return { response: confirm ? 1 : 0, checkboxChecked: confirm };
					},
				},
				() => new FakeService(() => ({})),
				undefined,
				() => {
					coordinator = new FakeService(method => {
						if (method === 'getDeploymentRun') {
							return fetchedRun;
						}
						if (method === 'approveDeploymentPlan') {
							return { run: { ...fetchedRun.run, status: 'applying' } };
						}
						if (method === 'listDeploymentRuns') {
							return { entries: [] };
						}
						return {};
					});
					return coordinator;
				}
			);
			return { broker, messageBoxes, getCoordinator: () => coordinator! };
		};

		// 1. Declining native dialog returns CANCELLED and never calls approveDeploymentPlan.
		const declined = makeCoordinatorBroker(false);
		const cancelRes = await declined.broker.call<CloudForgeCallResult>('window:1', 'coordinatorApprovePlan', { runId, planDigest });
		assert.deepStrictEqual(cancelRes, { ok: false, error: { code: 'CANCELLED', message: 'The CloudForge request was cancelled.' } });
		assert.strictEqual(declined.messageBoxes.length, 1);
		assert.match(String(declined.messageBoxes[0].detail), new RegExp(planDigest));
		assert.deepStrictEqual(declined.getCoordinator().calls, [{ method: 'getDeploymentRun', params: { runId, operationLimit: 50 } }]);
		await declined.broker.stop();

		// 2. Digest mismatch returns PLAN_MISMATCH without opening native dialog or calling approveDeploymentPlan.
		const mismatch = makeCoordinatorBroker(true);
		const mismatchRes = await mismatch.broker.call<CloudForgeCallResult>('window:1', 'coordinatorApprovePlan', { runId, planDigest: wrongDigest });
		assert.deepStrictEqual(mismatchRes, {
			ok: false,
			error: { code: 'PLAN_MISMATCH', message: 'The deployment plan changed and must be reviewed again before approving.' }
		});
		assert.strictEqual(mismatch.messageBoxes.length, 0);
		assert.deepStrictEqual(mismatch.getCoordinator().calls, [{ method: 'getDeploymentRun', params: { runId, operationLimit: 50 } }]);
		await mismatch.broker.stop();

		// 3. Confirming native dialog forwards approveDeploymentPlan({ runId, planDigest }).
		const confirmed = makeCoordinatorBroker(true);
		const approvedRes = await confirmed.broker.call<CloudForgeCallResult>('window:1', 'coordinatorApprovePlan', { runId, planDigest });
		assert.strictEqual(approvedRes.ok, true);
		assert.strictEqual(confirmed.messageBoxes.length, 1);
		assert.deepStrictEqual(confirmed.getCoordinator().calls, [
			{ method: 'getDeploymentRun', params: { runId, operationLimit: 50 } },
			{ method: 'approveDeploymentPlan', params: { runId, planDigest } },
		]);
		await confirmed.broker.stop();
	});

	test('maps IDEMPOTENCY_CONFLICT and PLAN_MISMATCH coordinator service errors to fixed messages', async () => {
		for (const [code, expectedMessage] of [
			['IDEMPOTENCY_CONFLICT', 'This deployment request key was already used with different inputs.'],
			['PLAN_MISMATCH', 'The deployment plan changed and must be reviewed again before approving.'],
		] as const) {
			const broker = new CloudForgeServiceBroker(
				'C:\\app',
				new NullLogService(),
				{
					onDidOpenWindow: Event.None,
					onDidDestroyWindow: Event.None,
					getWindows: () => [contosoWindow],
					getWindowById: id => id === 1 ? { openedWorkspace: contosoWindow.openedWorkspace, win: null } : undefined,
				},
				{ resolveLocalWorkspace: async () => contosoWindow.resolved },
				{ showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
				() => new FakeService(() => ({})),
				undefined,
				() => new FakeService(method => {
					if (method === 'listDeploymentRuns') {
						return { entries: [] };
					}
					throw new CloudForgeServiceError(code);
				})
			);
			const res = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorCancelRun', { runId: 'run-1' });
			assert.deepStrictEqual(res, { ok: false, error: { code, message: expectedMessage } });
			await broker.stop();
		}
	});

	test('validates Stage 13 coordinatorStartBatch and { batchId } run/batch commands', () => {
		const revA = 'b'.repeat(64);
		const revB = 'd'.repeat(64);
		const target = {
			terraformWorkspace: 'production',
			variableFiles: ['environments/prod.tfvars'],
			cloudProviders: [{ provider: 'azure' }],
		};
		const childNetwork = {
			childKey: 'network',
			workspaceId,
			architectureId: `${workspaceId}-arch-net`,
			expectedSourceRevision: revA,
			engine: 'terraform',
			target,
		};
		const childApp = {
			childKey: 'application',
			workspaceId: 'workspace-fabrikam',
			architectureId: 'workspace-fabrikam-arch-app',
			expectedSourceRevision: revB,
			target,
		};
		const validBatch = {
			requestKey: 'batch-request-01',
			children: [childNetwork, childApp],
			dependencies: [{ childKey: 'application', dependsOn: 'network' }],
		};

		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorStartBatch', validBatch), validBatch);
		assert.deepStrictEqual(
			validateCloudForgeCoordinatorParams('coordinatorStartBatch', { requestKey: 'batch-02', children: [childNetwork], dependencies: [] }),
			{ requestKey: 'batch-02', children: [childNetwork], dependencies: [] }
		);
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorGetRun', { batchId: 'deployment-batch-1' }), { batchId: 'deployment-batch-1' });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorPollRun', { batchId: 'deployment-batch-1', afterSeq: 0, maxEvents: 100 }), { batchId: 'deployment-batch-1', afterSeq: 0, maxEvents: 100 });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorPollRun', { batchId: 'deployment-batch-1', afterSeq: 41 }), { batchId: 'deployment-batch-1', afterSeq: 41 });
		assert.deepStrictEqual(validateCloudForgeCoordinatorParams('coordinatorCancelRun', { batchId: 'deployment-batch-1' }), { batchId: 'deployment-batch-1' });

		const tooManyChildren = Array.from({ length: 33 }, (_, i) => ({ ...childNetwork, childKey: `child-${i}` }));
		const manyChildren = Array.from({ length: 12 }, (_, i) => ({ ...childNetwork, childKey: `c${i}` }));
		const tooManyEdges: { childKey: string; dependsOn: string }[] = [];
		for (let i = 0; i < manyChildren.length && tooManyEdges.length < 65; i++) {
			for (let j = i + 1; j < manyChildren.length && tooManyEdges.length < 65; j++) {
				tooManyEdges.push({ childKey: manyChildren[j].childKey, dependsOn: manyChildren[i].childKey });
			}
		}

		const rejected: [string, unknown][] = [
			['coordinatorStartBatch', { ...validBatch, projectRootPath: 'C:\\Projects\\Evil' }],
			['coordinatorStartBatch', { ...validBatch, scopeId: 'deployment-scope-1' }],
			['coordinatorStartBatch', { ...validBatch, extra: true }],
			['coordinatorStartBatch', { ...validBatch, requestKey: 'invalid key' }],
			['coordinatorStartBatch', { ...validBatch, children: [] }],
			['coordinatorStartBatch', { ...validBatch, children: tooManyChildren, dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [childNetwork, { ...childApp, childKey: 'network' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, scopeId: 'deployment-scope-1' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, architectureRootPath: 'C:\\Evil' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, childKey: 'bad key' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, childKey: 'x'.repeat(65) }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, expectedSourceRevision: 'bad' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, engine: 'pulumi' }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, children: [{ ...childNetwork, target: { ...target, variableFiles: ['../escape.tfvars'] } }], dependencies: [] }],
			['coordinatorStartBatch', { ...validBatch, dependencies: [{ childKey: 'application', dependsOn: 'missing' }] }],
			['coordinatorStartBatch', { ...validBatch, dependencies: [{ childKey: 'missing', dependsOn: 'network' }] }],
			['coordinatorStartBatch', { ...validBatch, dependencies: [{ childKey: 'network', dependsOn: 'network' }] }],
			['coordinatorStartBatch', { ...validBatch, dependencies: [{ childKey: 'application', dependsOn: 'network' }, { childKey: 'application', dependsOn: 'network' }] }],
			['coordinatorStartBatch', { ...validBatch, dependencies: [{ childKey: 'application', dependsOn: 'network', extra: true }] }],
			['coordinatorStartBatch', { requestKey: 'batch-many-edges', children: manyChildren, dependencies: tooManyEdges }],
			['coordinatorGetRun', {}],
			['coordinatorGetRun', { runId: 'run-1', batchId: 'batch-1' }],
			['coordinatorGetRun', { batchId: 'batch-1', operationCursor: 'cur-1' }],
			['coordinatorGetRun', { batchId: 'batch-1', operationLimit: 50 }],
			['coordinatorGetRun', { batchId: '' }],
			['coordinatorPollRun', { afterSeq: 0 }],
			['coordinatorPollRun', { runId: 'run-1', batchId: 'batch-1', afterSeq: 0 }],
			['coordinatorPollRun', { batchId: 'batch-1', afterSeq: -1 }],
			['coordinatorPollRun', { batchId: 'batch-1', afterSeq: 0, maxEvents: 513 }],
			['coordinatorCancelRun', {}],
			['coordinatorCancelRun', { runId: 'run-1', batchId: 'batch-1' }],
			['coordinatorCancelRun', { batchId: 'bad\ncontrol' }],
		];
		assert.deepStrictEqual(
			rejected.map(([cmd, params]) => validateCloudForgeCoordinatorParams(cmd, params)),
			rejected.map(() => undefined)
		);
	});

	test('routes coordinatorStartBatch across single-window multi-arch and multi-window workspaces, rolls back partial scope registration, revokes scopes on window close, and cancels active batches on shutdown', async () => {
		const onOpen = new Emitter<{ readonly id: number }>();
		const onDestroy = new Emitter<{ readonly id: number }>();
		const activeWindows = new Map<number, FakeWindow>([[1, contosoWindow], [2, fabrikamWindow]]);
		const wsContoso = 'workspace-contoso';
		const wsFabrikam = 'workspace-fabrikam';
		const revNet = 'b'.repeat(64);
		const revApp = 'd'.repeat(64);
		const revFab = 'e'.repeat(64);
		const sidecars = new Map<number, { stopped: boolean; service: FakeService }>();
		const pendingIds = [1, 2];
		let scopeCounter = 0;
		let failSecondScope = false;
		let coordinatorStopped = false;
		let coordinatorService: FakeService | undefined;

		const broker = new CloudForgeServiceBroker(
			'C:\\app',
			new NullLogService(),
			{
				onDidOpenWindow: onOpen.event,
				onDidDestroyWindow: onDestroy.event,
				getWindows: () => [...activeWindows.values()],
				getWindowById: id => {
					const w = activeWindows.get(id);
					return w ? { openedWorkspace: w.openedWorkspace, win: null } : undefined;
				}
			},
			{
				resolveLocalWorkspace: async configPath => [...activeWindows.values()].find(w => w.resolved?.configPath.toString() === configPath.toString())?.resolved
			},
			{
				showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
				showMessageBox: async () => ({ response: 0, checkboxChecked: false }),
			},
			() => {
				const id = pendingIds.shift()!;
				const entry = {
					stopped: false,
					service: new FakeService((method, params) => {
						if (method === 'openProject') {
							return id === 1
								? {
									kind: 'project',
									workspaceId: wsContoso,
									displayName: 'Contoso Platform',
									repositories: [],
									architectures: [
										{ architectureId: 'arch-net', displayName: 'network' },
										{ architectureId: 'arch-app', displayName: 'application' },
									],
								}
								: {
									kind: 'project',
									workspaceId: wsFabrikam,
									displayName: 'Fabrikam',
									repositories: [],
									architectures: [
										{ architectureId: 'arch-fab', displayName: 'fabrikam-edge' },
									],
								};
						}
						if (method === 'readArchitecture') {
							if (id === 1 && params.workspaceId === wsContoso) {
								if (params.architectureId === 'arch-net') {
									return { workspaceId: wsContoso, architectureId: 'arch-net', sourceRevision: revNet, sourceRoot: ['architectures', 'network'], displayName: 'network' };
								}
								if (params.architectureId === 'arch-app') {
									return { workspaceId: wsContoso, architectureId: 'arch-app', sourceRevision: revApp, sourceRoot: ['architectures', 'application'], displayName: 'application' };
								}
							}
							if (id === 2 && params.workspaceId === wsFabrikam && params.architectureId === 'arch-fab') {
								return { workspaceId: wsFabrikam, architectureId: 'arch-fab', sourceRevision: revFab, sourceRoot: ['edge'], displayName: 'fabrikam-edge' };
							}
							throw new CloudForgeServiceError('SCOPE_DENIED');
						}
						return {};
					})
				};
				const origStop = entry.service.stop.bind(entry.service);
				entry.service.stop = async () => { entry.stopped = true; return origStop(); };
				sidecars.set(id, entry);
				return entry.service;
			},
			undefined,
			() => {
				const service = new FakeService((method, params) => {
					switch (method) {
						case 'registerDeploymentScope': {
							scopeCounter++;
							if (failSecondScope && scopeCounter === 6) {
								throw new CloudForgeServiceError('STALE_SOURCE');
							}
							return {
								scopeId: `deployment-scope-${scopeCounter}`,
								architectureId: `coord-arch-${scopeCounter}`,
								displayName: params.architectureName ?? 'arch',
								sourceRevision: params.expectedSourceRevision,
							};
						}
						case 'startDeploymentBatch':
							return {
								batchId: 'deployment-batch-1',
								status: 'running',
								children: [
									{ childKey: 'network', runId: 'deployment-run-network', status: 'awaitingApproval', dependsOn: [] },
									{ childKey: 'application', runId: 'deployment-run-application', status: 'queued', dependsOn: ['network'] },
								],
							};
						case 'listDeploymentRuns':
							return {
								entries: [
									{ type: 'batch', batchId: 'deployment-batch-active', status: 'running' },
									{ type: 'batch', batchId: 'deployment-batch-queued', status: 'queued' },
									{ type: 'batch', batchId: 'deployment-batch-done', status: 'partiallyCompleted' },
									{ type: 'run', runId: 'deployment-run-active', status: 'planning' },
									{ type: 'run', runId: 'deployment-run-done', status: 'succeeded' },
								]
							};
						case 'getDeploymentRun':
							return { batch: { batchId: params.batchId, status: 'running', children: [] } };
						case 'pollDeploymentRun':
							return { events: [], nextSeq: params.afterSeq, cursorGap: false };
						case 'cancelDeploymentRun':
							return params.batchId ? { batch: { batchId: params.batchId, status: 'cancelled' } } : { run: { runId: params.runId, status: 'cancelled' } };
						case 'revokeDeploymentScope':
							return { scopeId: params.scopeId, revoked: true };
						default:
							return {};
					}
				});
				const origStop = service.stop.bind(service);
				service.stop = async () => { coordinatorStopped = true; return origStop(); };
				coordinatorService = service;
				return service;
			}
		);

		const target = {
			terraformWorkspace: 'production',
			variableFiles: ['environments/prod.tfvars'],
			cloudProviders: [{ provider: 'azure' }],
		};

		try {
			// Sync both windows' project grants so Electron main knows workspaceId ownership.
			assert.strictEqual((await broker.call<CloudForgeCallResult>('window:1', 'openProject', {})).ok, true);
			assert.strictEqual((await broker.call<CloudForgeCallResult>('window:2', 'openProject', {})).ok, true);

			// 1. Single-window multi-architecture batch (network -> application in Window 1).
			const singleWindowBatch = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorStartBatch', {
				requestKey: 'batch-request-01',
				children: [
					{ childKey: 'network', workspaceId: wsContoso, architectureId: 'arch-net', expectedSourceRevision: revNet, target },
					{ childKey: 'application', workspaceId: wsContoso, architectureId: 'arch-app', expectedSourceRevision: revApp, engine: 'openTofu', target },
				],
				dependencies: [{ childKey: 'application', dependsOn: 'network' }],
			});
			assert.strictEqual(singleWindowBatch.ok, true);
			assert.ok(coordinatorService);
			assert.deepStrictEqual(coordinatorService.calls.slice(0, 3), [
				{
					method: 'registerDeploymentScope',
					params: {
						projectRootPath: fsPath('C:\\Projects\\Contoso Platform'),
						architectureRootPath: fsPath('C:\\Projects\\Contoso Platform\\architectures\\network'),
						expectedSourceRevision: revNet,
						projectName: 'Contoso Platform',
						architectureName: 'network',
					},
				},
				{
					method: 'registerDeploymentScope',
					params: {
						projectRootPath: fsPath('C:\\Projects\\Contoso Platform'),
						architectureRootPath: fsPath('C:\\Projects\\Contoso Platform\\architectures\\application'),
						expectedSourceRevision: revApp,
						projectName: 'Contoso Platform',
						architectureName: 'application',
					},
				},
				{
					method: 'startDeploymentBatch',
					params: {
						requestKey: 'batch-request-01',
						children: [
							{ childKey: 'network', scopeId: 'deployment-scope-1', expectedSourceRevision: revNet, target },
							{ childKey: 'application', scopeId: 'deployment-scope-2', expectedSourceRevision: revApp, engine: 'openTofu', target },
						],
						dependencies: [{ childKey: 'application', dependsOn: 'network' }],
					},
				},
			]);

			// 2. Multi-window batch combining Window 1 (Contoso) and Window 2 (Fabrikam).
			const multiWindowBatch = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorStartBatch', {
				requestKey: 'batch-request-02',
				children: [
					{ childKey: 'network', workspaceId: wsContoso, architectureId: 'arch-net', expectedSourceRevision: revNet, target },
					{ childKey: 'edge', workspaceId: wsFabrikam, architectureId: 'arch-fab', expectedSourceRevision: revFab, target },
				],
				dependencies: [{ childKey: 'edge', dependsOn: 'network' }],
			});
			assert.strictEqual(multiWindowBatch.ok, true);
			assert.deepStrictEqual(coordinatorService.calls.slice(3, 6), [
				{
					method: 'registerDeploymentScope',
					params: {
						projectRootPath: fsPath('C:\\Projects\\Contoso Platform'),
						architectureRootPath: fsPath('C:\\Projects\\Contoso Platform\\architectures\\network'),
						expectedSourceRevision: revNet,
						projectName: 'Contoso Platform',
						architectureName: 'network',
					},
				},
				{
					method: 'registerDeploymentScope',
					params: {
						projectRootPath: fsPath('D:\\Work\\Fabrikam'),
						architectureRootPath: fsPath('D:\\Work\\Fabrikam\\edge'),
						expectedSourceRevision: revFab,
						projectName: 'Fabrikam',
						architectureName: 'fabrikam-edge',
					},
				},
				{
					method: 'startDeploymentBatch',
					params: {
						requestKey: 'batch-request-02',
						children: [
							{ childKey: 'network', scopeId: 'deployment-scope-3', expectedSourceRevision: revNet, target },
							{ childKey: 'edge', scopeId: 'deployment-scope-4', expectedSourceRevision: revFab, target },
						],
						dependencies: [{ childKey: 'edge', dependsOn: 'network' }],
					},
				},
			]);

			// 3. Unknown workspaceId fails closed with SCOPE_DENIED without probing Window 2.
			const win2CallsBeforeUnknown = sidecars.get(2)!.service.calls.length;
			const unknownWsRes = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorStartBatch', {
				requestKey: 'batch-request-unknown',
				children: [
					{ childKey: 'rogue', workspaceId: 'workspace-unknown', architectureId: 'arch-rogue', expectedSourceRevision: revNet, target },
				],
				dependencies: [],
			});
			assert.deepStrictEqual(unknownWsRes.ok ? 'ok' : unknownWsRes.error.code, 'SCOPE_DENIED');
			assert.strictEqual(sidecars.get(2)!.service.calls.length, win2CallsBeforeUnknown);

			// 4. Batch get/poll/cancel route { batchId } through to coordinator.
			const gotBatch = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorGetRun', { batchId: 'deployment-batch-1' });
			const polledBatch = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorPollRun', { batchId: 'deployment-batch-1', afterSeq: 0, maxEvents: 100 });
			const cancelledBatch = await broker.call<CloudForgeCallResult>('window:2', 'coordinatorCancelRun', { batchId: 'deployment-batch-1' });
			assert.deepStrictEqual([gotBatch.ok, polledBatch.ok, cancelledBatch.ok], [true, true, true]);
			assert.deepStrictEqual(coordinatorService.calls.slice(6, 9), [
				{ method: 'getDeploymentRun', params: { batchId: 'deployment-batch-1' } },
				{ method: 'pollDeploymentRun', params: { batchId: 'deployment-batch-1', afterSeq: 0, maxEvents: 100 } },
				{ method: 'cancelDeploymentRun', params: { batchId: 'deployment-batch-1' } },
			]);

			// 5. Partial failure during registerDeploymentScope revokes earlier registered scopes and never calls startDeploymentBatch.
			failSecondScope = true;
			const startBatchCountBefore = coordinatorService.calls.filter(c => c.method === 'startDeploymentBatch').length;
			const partialFail = await broker.call<CloudForgeCallResult>('window:1', 'coordinatorStartBatch', {
				requestKey: 'batch-request-03',
				children: [
					{ childKey: 'network', workspaceId: wsContoso, architectureId: 'arch-net', expectedSourceRevision: revNet, target },
					{ childKey: 'application', workspaceId: wsContoso, architectureId: 'arch-app', expectedSourceRevision: revApp, target },
				],
				dependencies: [],
			});
			failSecondScope = false;
			await Promise.resolve();
			assert.deepStrictEqual(partialFail.ok ? 'ok' : partialFail.error.code, 'STALE_SOURCE');
			assert.strictEqual(coordinatorService.calls.filter(c => c.method === 'startDeploymentBatch').length, startBatchCountBefore);
			assert.ok(coordinatorService.calls.some(c => c.method === 'revokeDeploymentScope' && c.params.scopeId === 'deployment-scope-5'));

			// 6. Closing Window 1 revokes Window 1's scopes (1, 2, 3) without revoking Window 2's scope (4), stopping coordinator, or cancelling batches.
			const cancelsBeforeClose = coordinatorService.calls.filter(c => c.method === 'cancelDeploymentRun').length;
			activeWindows.delete(1);
			onDestroy.fire({ id: 1 });
			await Promise.resolve();
			assert.strictEqual(sidecars.get(1)!.stopped, true);
			assert.strictEqual(sidecars.get(2)!.stopped, false);
			assert.strictEqual(coordinatorStopped, false);
			assert.strictEqual(coordinatorService.calls.filter(c => c.method === 'cancelDeploymentRun').length, cancelsBeforeClose);
			const revokedAfterWin1Close = coordinatorService.calls.filter(c => c.method === 'revokeDeploymentScope').map(c => c.params.scopeId);
			assert.ok(revokedAfterWin1Close.includes('deployment-scope-1'));
			assert.ok(revokedAfterWin1Close.includes('deployment-scope-2'));
			assert.ok(revokedAfterWin1Close.includes('deployment-scope-3'));
			assert.ok(!revokedAfterWin1Close.includes('deployment-scope-4'));
		} finally {
			await broker.stop();
			onOpen.dispose();
			onDestroy.dispose();
		}

		// 7. App shutdown cancels active batches ({ batchId }) AND active standalone runs ({ runId }), skipping terminal entries.
		assert.strictEqual(coordinatorStopped, true);
		assert.strictEqual(sidecars.get(2)!.stopped, true);
		const shutdownCancels = coordinatorService!.calls
			.filter(c => c.method === 'cancelDeploymentRun' && c.timeoutMs === 3000)
			.map(c => c.params);
		assert.deepStrictEqual(shutdownCancels, [
			{ batchId: 'deployment-batch-active' },
			{ batchId: 'deployment-batch-queued' },
			{ runId: 'deployment-run-active' },
		]);
	});
});
