/*---------------------------------------------------------------------------------------------
 *  Activity-bar Restore view. Every architecture in the project is its own graph.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { commands, Uri, window, type ExtensionContext, type WebviewView, type WebviewViewProvider } from 'vscode';
import { historyViewScope } from './timeline';
import { orderRestoreArchitectures, restoreSaveStatus, type RestoreArchitectureView } from './restoreModel.ts';
import { buildRestoreHtml, type RestorePage } from './restoreHtml.ts';

export interface RestoreCenterHost {
	getProject(): { readonly workspaceId: string; readonly displayName: string; readonly architectures: readonly { readonly architectureId: string; readonly displayName: string }[] } | undefined;
	getOpenArchitectureId(): string | undefined;
	getActiveFilePath(): string | undefined;
	getWorkingCopy(architectureName: string): { readonly files: readonly string[]; readonly detail: string; readonly tone?: 'work' | 'warning' } | undefined;
	/** The open architecture's canvas: unsaved edits, a save in flight, and why history is not being kept, if it is not. */
	getSaveState(): { readonly canvasUnsaved: boolean; readonly saving: boolean; readonly historyError?: string };
	openHistoryFile(architectureId: string, fileName: string, stepId?: string): Promise<void>;
	/** Every file of one step, before and after, in the changes editor. */
	openStepChanges(architectureId: string, stepId: string): Promise<void>;
	load(workspaceId: string, architectureId: string, architectureName: string): Promise<{ readonly steps: readonly { readonly id: string; readonly at: number; readonly label: string; readonly detail: string; readonly added: readonly string[]; readonly changed: readonly string[] }[]; readonly error?: string }>;
}

function parseMessage(value: unknown): { readonly type: 'open' | 'undo' | 'reveal' | 'changes'; readonly architectureId: string; readonly architectureName?: string; readonly stepId?: string; readonly fileName?: string } | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as { type?: unknown; architectureId?: unknown; architectureName?: unknown; stepId?: unknown; fileName?: unknown };
	if ((message.type !== 'open' && message.type !== 'undo' && message.type !== 'reveal' && message.type !== 'changes') || typeof message.architectureId !== 'string') {
		return undefined;
	}
	if (message.type === 'reveal' && typeof message.fileName !== 'string') {
		return undefined;
	}
	return {
		type: message.type,
		architectureId: message.architectureId,
		architectureName: typeof message.architectureName === 'string' ? message.architectureName : undefined,
		stepId: typeof message.stepId === 'string' ? message.stepId : undefined,
		fileName: typeof message.fileName === 'string' ? message.fileName : undefined,
	};
}

export function activateRestoreCenter(context: ExtensionContext, host: RestoreCenterHost): { refresh(): void } {
	let view: WebviewView | undefined;
	let request = 0;

	const provider: WebviewViewProvider = {
		resolveWebviewView(webviewView) {
			view = webviewView;
			webviewView.webview.options = { enableScripts: true, localResourceRoots: [Uri.joinPath(context.extensionUri, 'resources')] };
			const disposable = webviewView.webview.onDidReceiveMessage(value => handle(parseMessage(value)));
			webviewView.onDidDispose(() => {
				disposable.dispose();
				if (view === webviewView) {
					view = undefined;
				}
			});
			webviewView.onDidChangeVisibility(() => {
				if (webviewView.visible) {
					void render();
				}
			});
			const nonce = randomBytes(16).toString('base64');
			webviewView.webview.html = buildRestoreHtml({ architectures: [], message: 'Loading restore points…' }, nonce, webviewView.webview.cspSource);
			void render();
		},
	};

	async function page(): Promise<RestorePage> {
		const project = host.getProject();
		if (!project) {
			return { architectures: [], message: 'Open a CloudForge project to see each architecture’s restore points.' };
		}
		const openId = host.getOpenArchitectureId();
		const activeFile = host.getActiveFilePath();
		const loaded = await Promise.all(project.architectures.map(async (architecture): Promise<RestoreArchitectureView> => {
			const scope = historyViewScope(architecture.displayName, activeFile);
			const result = await host.load(project.workspaceId, architecture.architectureId, architecture.displayName);
			const open = architecture.architectureId === openId;
			const workingCopy = open ? host.getWorkingCopy(architecture.displayName) : undefined;
			const state = open ? host.getSaveState() : undefined;
			return {
				architectureId: architecture.architectureId,
				name: architecture.displayName,
				open,
				activeFile: scope.kind === 'file' ? scope.fileName : undefined,
				workingCopy,
				status: state ? restoreSaveStatus({ unsavedFiles: workingCopy?.files.length ?? 0, ...state }) : undefined,
				steps: result.steps,
				error: result.error,
			};
		}));
		return { projectName: project.displayName, architectures: orderRestoreArchitectures(loaded) };
	}

	async function render(): Promise<void> {
		const webview = view?.webview;
		if (!webview || view?.visible === false) {
			return;
		}
		const token = ++request;
		const next = await page();
		if (!view || token !== request) {
			return;
		}
		const nonce = randomBytes(16).toString('base64');
		view.webview.html = buildRestoreHtml(next, nonce, view.webview.cspSource);
	}

	async function handle(message: ReturnType<typeof parseMessage>): Promise<void> {
		if (!message) {
			return;
		}
		const project = host.getProject();
		if (!project?.architectures.some(item => item.architectureId === message.architectureId)) {
			return;
		}
		if (message.type === 'open') {
			await commands.executeCommand('cloudforge.openArchitectureCanvas', message.architectureId);
			return;
		}
		if (message.type === 'reveal' && message.fileName) {
			await host.openHistoryFile(message.architectureId, message.fileName, message.stepId);
			return;
		}
		if (message.type === 'changes') {
			if (message.stepId) {
				await host.openStepChanges(message.architectureId, message.stepId);
			}
			return;
		}
		if (message.stepId) {
			await commands.executeCommand('cloudforge.history.jumpToStep', message.stepId, message.architectureId, message.architectureName);
			await render();
		}
	}

	context.subscriptions.push(
		window.registerWebviewViewProvider('cloudforge.restore', provider, { webviewOptions: { retainContextWhenHidden: true } }),
		commands.registerCommand('cloudforge.refreshRestore', () => render()),
	);
	return { refresh: () => { void render(); } };
}
