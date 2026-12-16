/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Registers the Deployment Center webview view (`cloudforge.deploy`). */

import { randomBytes } from 'node:crypto';
import { window, type Disposable, type WebviewView, type WebviewViewProvider } from 'vscode';
import { parseDeploymentCenterMessage, type DeploymentCenterAction, type DeploymentCenterState } from './deploymentCenterModel.ts';
import { buildDeploymentCenterHtml } from './deploymentCenterHtml.ts';

export type { DeploymentCenterAction };

export interface DeploymentCenterView extends Disposable {
	update(state: DeploymentCenterState): void;
	reveal(): void;
}

/** Registers the `cloudforge.deploy` webview view. `onAction` runs the host's guarded deploy flow. */
export function createDeploymentCenterView(initial: () => DeploymentCenterState, onAction: (action: DeploymentCenterAction) => void, onVisible: () => void, onAck?: (address: string, on: boolean) => void): DeploymentCenterView {
	let view: WebviewView | undefined;
	let latest: DeploymentCenterState | undefined;
	function render(): void {
		if (!view) { return; }
		const nonce = randomBytes(16).toString('base64');
		view.webview.html = buildDeploymentCenterHtml(latest ?? initial(), nonce, view.webview.cspSource);
	}
	const provider: WebviewViewProvider = {
		resolveWebviewView(webviewView) {
			view = webviewView;
			webviewView.webview.options = { enableScripts: true, localResourceRoots: [] };
			webviewView.webview.onDidReceiveMessage((message: unknown) => {
				const raw = message && typeof message === 'object' ? message as { type?: unknown; value?: unknown; on?: unknown } : undefined;
				if (raw?.type === 'ack' && typeof raw.value === 'string' && raw.value.length <= 300 && typeof raw.on === 'boolean') {
					onAck?.(raw.value, raw.on);
					return;
				}
				const parsed = parseDeploymentCenterMessage(message);
				if (parsed) {
					onAction(parsed);
				}
			});
			webviewView.onDidChangeVisibility(() => { if (webviewView.visible) { onVisible(); } });
			webviewView.onDidDispose(() => { view = undefined; });
			latest = undefined;
			onVisible();
			render();
		},
	};
	const registration = window.registerWebviewViewProvider('cloudforge.deploy', provider, { webviewOptions: { retainContextWhenHidden: false } });
	return {
		update(state) { latest = state; render(); },
		reveal() { view?.show?.(true); },
		dispose() { registration.dispose(); },
	};
}
