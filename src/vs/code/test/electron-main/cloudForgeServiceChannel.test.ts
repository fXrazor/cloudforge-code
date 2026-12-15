/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import type * as electron from 'electron';
import { Emitter, Event } from '../../../base/common/event.js';
import { URI } from '../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { NullLogService } from '../../../platform/log/common/log.js';
import type { ICodeWindow } from '../../../platform/window/electron-main/window.js';
import { toWorkspaceFolder, type IResolvedWorkspace } from '../../../platform/workspace/common/workspace.js';
import { CloudForgeServiceError, type CloudForgeServiceMethod } from '../../electron-main/cloudForgeService.js';
import { CloudForgeServiceBroker, resolveCloudForgeWindowScope, validateCloudForgeServiceParams, type CloudForgeCallResult, type ICloudForgeServiceConnection } from '../../electron-main/cloudForgeServiceChannel.js';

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

type Reply = (method: CloudForgeServiceMethod, params: Record<string, unknown>) => unknown;

interface ServiceCall {
	readonly method: CloudForgeServiceMethod;
	readonly params: Record<string, unknown>;
	readonly timeoutMs?: number;
}

class FakeService implements ICloudForgeServiceConnection {
	readonly calls: ServiceCall[] = [];
	constructor(private readonly reply: Reply) { }
	async start(): Promise<void> { }
	async stop(): Promise<void> { }
	async call(method: CloudForgeServiceMethod, params: Record<string, unknown>, timeoutMs?: number): Promise<unknown> {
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

function createBroker(windows: readonly FakeWindow[], options: { readonly reply?: Reply; readonly picked?: readonly string[]; readonly defaultFolder?: string; readonly confirm?: boolean | readonly { readonly response: number; readonly checkboxChecked: boolean }[] } = {}) {
	const services = new Map<number, FakeService>();
	const dialogs: electron.OpenDialogOptions[] = [];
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
	return { broker, call, callsByWindow, dialogs, messageBoxes };
}

suite('CloudForgeServiceChannel', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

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
	});

	test('accepts summarizeArchitectures with only the workspace id', () => {
		assert.deepStrictEqual(validateCloudForgeServiceParams('summarizeArchitectures', { workspaceId }), { workspaceId });
		assert.strictEqual(validateCloudForgeServiceParams('summarizeArchitectures', {}), undefined);
		assert.strictEqual(validateCloudForgeServiceParams('summarizeArchitectures', { workspaceId, architectureId: `${workspaceId}-architecture-1` }), undefined);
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
		assert.ok(validateCloudForgeServiceParams('inspectDependencies', { workspaceId, architectureId: `${workspaceId}-architecture-1`, expectedSourceRevision: sha256, engine: 'opentofu' }));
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
});
