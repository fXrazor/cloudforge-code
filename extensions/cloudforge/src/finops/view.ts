/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * FinOps center wiring: the `cloudforge.finops` sidebar view, the cost dashboard editor tab,
 * price lookups (fetch, AWS CLI, gcloud token) and a 24-hour price cache in global state.
 * Estimates never change the architecture, Terraform files, credentials or deployments.
 */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { commands, Disposable, EventEmitter, l10n, Uri, ViewColumn, window, workspace, type Event, type ExtensionContext, type WebviewPanel, type WebviewView } from 'vscode';
import { estimateCost, type EngineIo, type PriceCache } from './engine.ts';
import { buildFinOpsDashboardHtml, buildFinOpsSidebarHtml, type FinOpsPage, type Period } from './html.ts';
import { parseCostInputs } from './inputs.ts';
import { estimateCsv, type CostEstimate } from './model.ts';
import { estimateOutcome } from './records.ts';
import type { PriceLookup } from './sources.ts';

export interface FinOpsHost {
	/** The open architecture, or undefined. */
	current(): { readonly workspaceId: string; readonly architectureId: string; readonly sourceRevision: string; readonly name: string } | undefined;
	readResourceValues(workspaceId: string, architectureId: string, sourceRevision: string): Promise<unknown>;
	/** The AWS CLI profile linked to this project, if any. */
	awsProfile(workspaceId: string): Promise<string | undefined>;
	readonly onDidChangeArchitecture: Event<void>;
	/** Selects the resource on the architecture canvas. */
	revealAddress?(address: string): void;
}

/** What other views (the Deployment Studio) read from the FinOps center. */
export interface FinOpsService extends Disposable {
	/** The latest estimate, if one was built, and the currency it is shown in. */
	latest(): { readonly estimate: CostEstimate; readonly currency: string } | undefined;
	/** Builds an estimate for the open architecture if there is none for its saved files yet. */
	ensure(): Promise<void>;
	readonly onDidChange: Event<void>;
}

const CACHE_KEY = 'cloudforge.finops.priceCache';
const TTL = 24 * 3_600_000;
const MAX_CACHE = 2000;

function globalCache(context: ExtensionContext): PriceCache & { clear(): void } {
	const stored = context.globalState.get<Record<string, { at: number; value: PriceLookup }>>(CACHE_KEY) ?? {};
	const memory = new Map<string, { at: number; value: PriceLookup }>(Object.entries(typeof stored === 'object' && stored ? stored : {}));
	let timer: ReturnType<typeof setTimeout> | undefined;
	const persist = () => {
		if (timer) { return; }
		timer = setTimeout(() => {
			timer = undefined;
			const now = Date.now();
			const entries = [...memory.entries()].filter(([, v]) => now - v.at < TTL).slice(-MAX_CACHE);
			void context.globalState.update(CACHE_KEY, Object.fromEntries(entries));
		}, 1000);
	};
	return {
		get(key) {
			const hit = memory.get(key);
			if (!hit || Date.now() - hit.at >= TTL || !hit.value || typeof hit.value !== 'object') { return undefined; }
			return hit.value;
		},
		set(key, value) { memory.set(key, { at: Date.now(), value }); persist(); },
		clear() { memory.clear(); void context.globalState.update(CACHE_KEY, undefined); },
	};
}

function run(command: string, args: readonly string[], timeout: number): Promise<{ ok: true; stdout: string } | { ok: false; stderr: string; notFound: boolean }> {
	return new Promise(resolve => {
		// `.cmd` shims on Windows need a shell; the arguments are validated, fixed-shape strings.
		const shell = process.platform === 'win32' && command.endsWith('.cmd');
		execFile(command, [...args], { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell }, (error, stdout, stderr) => {
			if (error) {
				const notFound = (error as NodeJS.ErrnoException).code === 'ENOENT' || /not recognized|not found/i.test(String(stderr));
				resolve({ ok: false, stderr: String(stderr).slice(0, 2000), notFound });
			} else {
				resolve({ ok: true, stdout: String(stdout) });
			}
		});
	});
}

export function activateFinOps(context: ExtensionContext, host: FinOpsHost): FinOpsService {
	const cache = globalCache(context);
	let sidebar: WebviewView | undefined;
	let panel: WebviewPanel | undefined;
	let estimate: CostEstimate | undefined;
	let estimateFor: string | undefined;
	let state: FinOpsPage['state'] = 'empty';
	let message: string | undefined;
	let period: Period = context.globalState.get<Period>('cloudforge.finops.period') === 'hour' ? 'hour' : 'month';
	let generation = 0;
	const changed = new EventEmitter<void>();

	const config = () => workspace.getConfiguration('cloudforge.pricing');
	const currency = () => { const c = String(config().get('currency', 'USD')).toUpperCase(); return ['USD', 'GBP', 'EUR'].includes(c) ? c : 'USD'; };
	const awsRegion = () => { const r = String(config().get('awsRegion', 'us-east-1')).trim().toLowerCase(); return /^[a-z]{2}(-[a-z]+)+-\d$/.test(r) ? r : 'us-east-1'; };

	function page(): FinOpsPage {
		return {
			state, period, currency: currency(), awsRegion: awsRegion(), now: Date.now(),
			usesAws: !!estimate?.lines.some(line => line.cloud === 'aws'),
			...(estimate ? { estimate } : {}), ...(message ? { message } : {}),
		};
	}

	function render(): void {
		const nonce = () => randomBytes(16).toString('base64');
		if (sidebar) { sidebar.webview.html = buildFinOpsSidebarHtml(page(), nonce(), sidebar.webview.cspSource); }
		if (panel) {
			panel.webview.html = buildFinOpsDashboardHtml(page(), nonce(), panel.webview.cspSource);
			panel.title = estimate ? l10n.t('Cost · {0}', estimate.architectureName) : l10n.t('Cost estimate');
		}
	}

	const io: EngineIo = {
		fetch: (url, init) => fetch(url, init),
		runAws: args => run('aws', args, 30_000),
		gcpToken: async () => {
			const result = await run(process.platform === 'win32' ? 'gcloud.cmd' : 'gcloud', ['auth', 'print-access-token'], 20_000);
			const token = result.ok ? result.stdout.trim() : '';
			return /^[A-Za-z0-9._\-~+/=]{20,4096}$/.test(token) ? token : undefined;
		},
		cache,
	};

	async function refresh(force = false): Promise<void> {
		const current = host.current();
		if (!current) {
			estimate = undefined; estimateFor = undefined; state = 'empty'; message = undefined; render();
			return;
		}
		const key = `${current.architectureId}@${current.sourceRevision}|${currency()}|${awsRegion()}`;
		if (!force && estimateFor === key && estimate) { return; }
		if (estimate && estimate.architectureName !== current.name) { estimate = undefined; }
		const mine = ++generation;
		state = 'loading'; message = undefined; render();
		try {
			const values = await host.readResourceValues(current.workspaceId, current.architectureId, current.sourceRevision);
			const parsed = parseCostInputs(values);
			if (!parsed) { throw new Error(l10n.t('CloudForge could not read the resource values for this architecture. Save it and try again.')); }
			const enabled = config().get<boolean>('retailPrices', true);
			const result = await estimateCost(parsed.inputs, {
				architectureName: current.name, sourceRevision: parsed.sourceRevision, currency: currency(), awsRegion: awsRegion(),
				awsProfile: await host.awsProfile(current.workspaceId),
				enabled: { azure: enabled, aws: enabled && config().get<boolean>('aws', true), google: enabled && config().get<boolean>('google', true) },
				truncated: parsed.truncated,
			}, io);
			if (mine !== generation) { return; }
			estimate = result; estimateFor = key; state = 'ready';
			changed.fire();
		} catch (error) {
			if (mine !== generation) { return; }
			state = 'error'; message = error instanceof Error ? error.message : String(error);
		}
		render();
	}

	async function exportAs(kind: 'csv' | 'json'): Promise<void> {
		if (!estimate) { return; }
		const base = estimate.architectureName.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 64) || 'architecture';
		const target = await window.showSaveDialog({
			defaultUri: Uri.file(`${base}-cost-estimate.${kind}`),
			filters: kind === 'csv' ? { CSV: ['csv'] } : { JSON: ['json'] },
		});
		if (!target) { return; }
		const text = kind === 'csv' ? estimateCsv(estimate) : JSON.stringify(estimateOutcome(estimate), null, '\t') + '\n';
		await workspace.fs.writeFile(target, new TextEncoder().encode(text));
		void window.showInformationMessage(l10n.t('Saved the cost estimate to {0}.', target.fsPath));
	}

	async function onMessage(msg: { type?: unknown; value?: unknown }): Promise<void> {
		switch (msg?.type) {
			case 'openDashboard': openDashboard(); return;
			case 'reveal':
				if (typeof msg.value === 'string' && msg.value.length > 0 && msg.value.length <= 512) { host.revealAddress?.(msg.value); }
				return;
			case 'refresh': await refresh(true); return;
			case 'exportCsv': await exportAs('csv'); return;
			case 'exportJson': await exportAs('json'); return;
			case 'period':
				period = msg.value === 'hour' ? 'hour' : 'month';
				void context.globalState.update('cloudforge.finops.period', period);
				render();
				return;
			case 'currency':
				if (typeof msg.value === 'string' && ['USD', 'GBP', 'EUR'].includes(msg.value)) { await config().update('currency', msg.value, true); }
				return;
			case 'awsRegion':
				if (typeof msg.value === 'string' && /^[a-z]{2}(-[a-z]+)+-\d$/.test(msg.value)) { await config().update('awsRegion', msg.value, true); }
				else { void window.showWarningMessage(l10n.t('Enter an AWS region code such as eu-west-2.')); render(); }
				return;
		}
	}

	function openDashboard(): void {
		if (panel) { panel.reveal(ViewColumn.Active); return; }
		panel = window.createWebviewPanel('cloudforge.finopsDashboard', l10n.t('Cost estimate'), ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [] });
		panel.iconPath = Uri.joinPath(context.extensionUri, 'resources', 'finops', 'finops-mark-purple.svg');
		panel.webview.onDidReceiveMessage(onMessage);
		panel.onDidDispose(() => { panel = undefined; });
		render();
		void refresh();
	}

	const disposables: Disposable[] = [
		window.registerWebviewViewProvider('cloudforge.finops', {
			resolveWebviewView(view) {
				sidebar = view;
				view.webview.options = { enableScripts: true, localResourceRoots: [] };
				view.webview.onDidReceiveMessage(onMessage);
				view.onDidChangeVisibility(() => { if (view.visible) { void refresh(); } });
				view.onDidDispose(() => { sidebar = undefined; });
				render();
				void refresh();
			},
		}, { webviewOptions: { retainContextWhenHidden: false } }),
		commands.registerCommand('cloudforge.finops.openDashboard', openDashboard),
		commands.registerCommand('cloudforge.finops.refresh', () => refresh(true)),
		commands.registerCommand('cloudforge.finops.clearPriceCache', () => { cache.clear(); return refresh(true); }),
		host.onDidChangeArchitecture(() => { if (sidebar?.visible || panel) { void refresh(); } }),
		workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('cloudforge.pricing')) { void refresh(); } }),
	];
	const disposable = Disposable.from(changed, ...disposables);
	return {
		dispose: () => disposable.dispose(),
		latest: () => estimate ? { estimate, currency: currency() } : undefined,
		ensure: () => refresh(),
		onDidChange: changed.event,
	};
}
