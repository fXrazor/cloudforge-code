/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The Deployment Center plan graph tab: a React Flow page from the Studio bundle
 * (`media/studio/deploy-plan.js`). The host posts a `PlanGraphPage`; the page posts back only
 * `ready`, the show-connected toggle, a history selection, runs to look at or delete, export, and the same actions as the
 * sidebar (plan, confirm, discard, log), which run the guarded flow in the host.
 */

import { randomBytes } from 'node:crypto';
import { commands, l10n, Uri, ViewColumn, window, workspace, type Disposable, type ExtensionContext, type WebviewPanel } from 'vscode';
import type { PlannedChange } from './cloudDrift.ts';
import type { GroupBy, PlanGraphPage } from './deployPlanModel.ts';
import { isRunKey, parseRunKeys, type RunDetail, type RunRow } from './runHistory.ts';

export type PlanGraphAction = 'plan' | 'confirm' | 'discard' | 'log' | 'export';

export function buildDeployPlanHtml(params: { nonce: string; cspSource: string; baseUri: string; scriptUri: string; styleUri: string }): string {
	const csp = [
		`default-src 'none'`,
		`base-uri ${params.cspSource}`,
		`img-src ${params.cspSource} data:`,
		`font-src ${params.cspSource} data:`,
		`style-src ${params.cspSource} 'unsafe-inline'`,
		// cspSource: the page's code chunks (the globe view loads three.js on first open).
		`script-src ${params.cspSource} 'nonce-${params.nonce}'`,
	].join('; ');
	const base = params.baseUri.endsWith('/') ? params.baseUri : `${params.baseUri}/`;
	return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><base href="${base}">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Deployment Studio</title><link rel="stylesheet" href="${params.styleUri}"></head>
<body><div id="root"></div><script type="module" nonce="${params.nonce}" src="${params.scriptUri}"></script></body></html>`;
}

export interface DeployPlanPanel extends Disposable {
	/** `history` opens the tab on the list of past runs. */
	show(history?: 'history'): Promise<void>;
	update(page: PlanGraphPage): void;
	readonly visible: boolean;
}

export function createDeployPlanPanel(context: ExtensionContext, current: () => PlanGraphPage, currentValues: () => readonly PlannedChange[] | undefined, currentRuns: () => readonly RunRow[], handlers: { onAction(action: PlanGraphAction): void; onContext(value: boolean): void; onHistory(id: string | undefined): void; onRunDetail(key: string): Promise<RunDetail | undefined>; onDeleteRuns(keys: NonNullable<ReturnType<typeof parseRunKeys>>): void; onLayout(groupBy: GroupBy, collapsed: readonly string[]): void; onReveal(nodeId: string): void; onAck?(address: string, on: boolean): void }): DeployPlanPanel {
	let panel: WebviewPanel | undefined;
	let ready = false;
	const root = Uri.joinPath(context.extensionUri, 'media', 'studio');
	// The old and new values belong to a plan, not to its progress, so they travel once instead of with every update.
	let sentValues: readonly PlannedChange[] | undefined;
	/** The run list as last sent; it changes far less often than the progress of a run. */
	let sentRuns = '';
	let openHistory = false;
	const post = (page: PlanGraphPage) => {
		if (!panel || !ready) { return; }
		const values = currentValues();
		if (values !== sentValues) { sentValues = values; void panel.webview.postMessage({ type: 'values', values: values ?? [] }); }
		const runs = currentRuns();
		const runsText = JSON.stringify(runs);
		if (runsText !== sentRuns) { sentRuns = runsText; void panel.webview.postMessage({ type: 'runs', runs }); }
		void panel.webview.postMessage({ type: 'state', page });
		if (openHistory) { openHistory = false; void panel.webview.postMessage({ type: 'openHistory' }); }
	};
	const actions: ReadonlySet<string> = new Set(['plan', 'confirm', 'discard', 'log', 'export']);
	return {
		get visible() { return !!panel?.visible; },
		async show(history) {
			openHistory = !!history;
			if (panel) { panel.reveal(); post(current()); return; }
			try {
				await Promise.all([workspace.fs.stat(Uri.joinPath(root, 'deploy-plan.js')), workspace.fs.stat(Uri.joinPath(root, 'deploy-plan.css'))]);
			} catch {
				void window.showWarningMessage(l10n.t('The plan graph is not built in this checkout. Run node extensions/cloudforge/esbuild.webview.mts and reload the window.'));
				return;
			}
			panel = window.createWebviewPanel('cloudforge.deployPlan', l10n.t('Deployment Studio'), ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [root] });
			panel.iconPath = Uri.joinPath(context.extensionUri, 'resources', 'deploy', 'deploy-mark-purple.svg');
			const nonce = randomBytes(16).toString('base64');
			panel.webview.html = buildDeployPlanHtml({
				nonce, cspSource: panel.webview.cspSource, baseUri: panel.webview.asWebviewUri(root).toString(),
				scriptUri: panel.webview.asWebviewUri(Uri.joinPath(root, 'deploy-plan.js')).toString(),
				styleUri: panel.webview.asWebviewUri(Uri.joinPath(root, 'deploy-plan.css')).toString(),
			});
			panel.webview.onDidReceiveMessage((message: { type?: unknown; action?: unknown; value?: unknown; on?: unknown }) => {
				if (message?.type === 'ready') { ready = true; sentValues = undefined; sentRuns = ''; post(current()); }
				else if (message?.type === 'ownWindow') { panel?.reveal(); void commands.executeCommand('workbench.action.moveEditorToNewWindow'); }
				else if (message?.type === 'action' && typeof message.action === 'string' && actions.has(message.action)) { handlers.onAction(message.action as PlanGraphAction); }
				else if (message?.type === 'ack' && typeof message.value === 'string' && message.value.length <= 300 && typeof message.on === 'boolean') { handlers.onAck?.(message.value, message.on); }
				else if (message?.type === 'context' && typeof message.value === 'boolean') { handlers.onContext(message.value); }
				else if (message?.type === 'layout' && (message.action === 'scope' || message.action === 'none' || message.action === 'module' || message.action === 'service') && Array.isArray(message.value) && message.value.length <= 200 && message.value.every(item => typeof item === 'string' && item.length <= 300)) { handlers.onLayout(message.action, message.value as string[]); }
				else if (message?.type === 'reveal' && typeof message.value === 'string' && message.value.length > 0 && message.value.length <= 300 && !message.value.startsWith('group:')) { handlers.onReveal(message.value); }
				else if (message?.type === 'runDetail' && isRunKey(message.value)) {
					const key = message.value;
					void handlers.onRunDetail(key).then(detail => panel?.webview.postMessage({ type: 'runDetail', key, detail }));
				}
				else if (message?.type === 'deleteRuns') { const keys = parseRunKeys(message.value); if (keys) { handlers.onDeleteRuns(keys); } }
				else if (message?.type === 'history' && (message.value === null || (typeof message.value === 'string' && /^[0-9a-f]{32}$/.test(message.value)))) { handlers.onHistory(message.value ?? undefined); }
			});
			panel.onDidDispose(() => { panel = undefined; ready = false; });
		},
		update(page) { post(page); },
		dispose() { panel?.dispose(); },
	};
}
