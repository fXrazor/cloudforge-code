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
import { isUsageAmount, parseUsage, usageFingerprint, withUsage, type UsageByAddress } from './usage.ts';
import { estimateCsv, type CostEstimate } from './model.ts';
import { estimateOutcome } from './records.ts';
import { ECB_RATES_URL, parseEcbRates, parseStoredRates, type FxRates } from './fx.ts';
import type { PriceLookup } from './sources.ts';
import type { ArchitectureCost } from './model.ts';
import { normalizePriceCurrency, SUPPORTED_PRICE_CURRENCIES } from '../pricing/azureRetailPrices.ts';

export interface FinOpsHost {
	/** The open architecture, or undefined. */
	current(): { readonly workspaceId: string; readonly architectureId: string; readonly sourceRevision: string; readonly name: string } | undefined;
	readResourceValues(workspaceId: string, architectureId: string, sourceRevision: string): Promise<unknown>;
	/** The AWS CLI profile linked to this project, if any. */
	awsProfile(workspaceId: string): Promise<string | undefined>;
	readonly onDidChangeArchitecture: Event<void>;
	/** Selects the resource on the canvas of that architecture, opening it first if another one is open. */
	revealAddress?(address: string, architectureId?: string): void;
	/** Every architecture in the open project, for the switcher. */
	architectures?(): readonly { readonly workspaceId: string; readonly architectureId: string; readonly name: string }[];
	/** The saved revision of an architecture that is not open on the canvas. */
	revisionOf?(workspaceId: string, architectureId: string): Promise<string | undefined>;
	readonly onDidChangeProject?: Event<void>;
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
	let period: Period = context.globalState.get<Period>('cloudforge.finops.period') === 'hour' ? 'hour' : 'month';
	/** What the dashboard shows: `*` (all architectures), an architecture id, or undefined to follow the open one. */
	let selected: string | undefined;
	const changed = new EventEmitter<void>();
	/** Estimates by architecture id, each with the key (revision, currency, region) it was built for. */
	const estimates = new Map<string, { key: string; estimate: CostEstimate }>();
	const status = new Map<string, { state: 'loading' | 'error'; message?: string; generation: number }>();
	let generation = 0;

	const config = () => workspace.getConfiguration('cloudforge.pricing');
	const currency = (): string => normalizePriceCurrency(config().get('currency', 'USD'));
	const awsRegion = () => { const r = String(config().get('awsRegion', 'us-east-1')).trim().toLowerCase(); return /^[a-z]{2}(-[a-z]+)+-\d$/.test(r) ? r : 'us-east-1'; };
	/** Usage amounts entered in the dashboard, per architecture, kept in this workspace only. */
	const usageKey = (architectureId: string) => `cloudforge.finops.usage.${architectureId}`;
	const usageOf = (architectureId: string): UsageByAddress => parseUsage(context.workspaceState.get(usageKey(architectureId)));
	const keyOf = (architectureId: string, revision: string) => `${architectureId}@${revision}|${usageFingerprint(usageOf(architectureId))}|${currency()}|${awsRegion()}`;
	const settings = () => `|${currency()}|${awsRegion()}`;

	// ---- Labelled currency conversion (off until the person turns it on) ----
	const FX_KEY = 'cloudforge.finops.fxRates';
	const DAY = 24 * 60 * 60 * 1000;
	const convertOn = () => workspace.getConfiguration('cloudforge.finops').get<boolean>('convertCurrencies', false) === true;
	let fxRates: FxRates | undefined = parseStoredRates(context.globalState.get(FX_KEY));
	let fxIssue: string | undefined;
	let fxFetching: Promise<void> | undefined;
	const fxAge = () => fxRates ? Date.now() - Date.parse(fxRates.retrievedAt) : Infinity;
	/** Fetches the ECB reference rates once a day while conversion is on. Only that public file is requested. */
	function ensureRates(): void {
		if (!convertOn() || fxFetching || fxAge() < DAY) { return; }
		fxFetching = (async () => {
			try {
				const response = await fetch(ECB_RATES_URL, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/xml, text/xml' } });
				if (!response.ok) { throw new Error(l10n.t('the ECB rates service answered {0}.', response.status)); }
				const parsed = parseEcbRates((await response.text()).slice(0, 200_000), new Date().toISOString());
				if (!parsed) { throw new Error(l10n.t('the ECB rates file could not be read.')); }
				fxRates = parsed;
				fxIssue = undefined;
				void context.globalState.update(FX_KEY, parsed);
			} catch (error) {
				// Older rates (up to a week) still serve, labelled with their date; past that, no combined total.
				fxIssue = error instanceof Error && /ECB/.test(error.message) ? error.message : l10n.t('the ECB reference rates could not be fetched (offline or blocked).');
			} finally {
				fxFetching = undefined;
				render();
			}
		})();
	}
	const fxState = (): FinOpsPage['fx'] => {
		const enabled = convertOn();
		const usable = enabled && fxRates && fxAge() < 7 * DAY ? fxRates : undefined;
		return { enabled, ...(usable ? { rates: usable } : {}), ...(enabled && !usable && fxIssue && !fxFetching ? { issue: fxIssue } : {}) };
	};

	type Target = { readonly workspaceId: string; readonly architectureId: string; readonly name: string; readonly open: boolean };
	function targets(): Target[] {
		const open = host.current();
		const listed = host.architectures?.() ?? [];
		const list: Target[] = listed.map(item => ({ ...item, open: item.architectureId === open?.architectureId }));
		if (open && !list.some(item => item.open)) { list.unshift({ workspaceId: open.workspaceId, architectureId: open.architectureId, name: open.name, open: true }); }
		return list;
	}
	/** The architecture the dashboard and sidebar show. */
	function shownId(): string | undefined {
		if (selected && selected !== '*' && targets().some(item => item.architectureId === selected)) { return selected; }
		return host.current()?.architectureId;
	}
	/** A cached estimate only counts while the currency and region it was built for still apply. */
	function current(architectureId: string | undefined): CostEstimate | undefined {
		const hit = architectureId ? estimates.get(architectureId) : undefined;
		return hit && hit.key.endsWith(settings()) ? hit.estimate : undefined;
	}

	function page(forSidebar: boolean): FinOpsPage {
		const id = forSidebar ? host.current()?.architectureId : shownId();
		const estimate = current(id);
		const st = id ? status.get(id) : undefined;
		const state: FinOpsPage['state'] = !id ? 'empty' : st?.state === 'loading' ? 'loading' : st?.state === 'error' ? 'error' : estimate ? 'ready' : 'loading';
		const architectures: ArchitectureCost[] = targets().map(item => {
			const est = current(item.architectureId);
			const s = status.get(item.architectureId);
			return { architectureId: item.architectureId, name: item.name, open: item.open, ...(est ? { estimate: est } : {}), status: s?.state ?? (est ? 'ready' : 'pending'), ...(s?.message ? { message: s.message } : {}) };
		});
		return {
			state, period, currency: currency(), awsRegion: awsRegion(), now: Date.now(), fx: fxState(),
			usesAws: forSidebar ? !!estimate?.lines.some(line => line.cloud === 'aws') : architectures.some(a => a.estimate?.lines.some(line => line.cloud === 'aws')),
			...(estimate ? { estimate } : {}), ...(st?.message ? { message: st.message } : {}),
			...(forSidebar ? {} : { architectures, selected: selected === '*' ? '*' : id }),
		};
	}

	function render(): void {
		const nonce = () => randomBytes(16).toString('base64');
		if (sidebar) { sidebar.webview.html = buildFinOpsSidebarHtml(page(true), nonce(), sidebar.webview.cspSource); }
		if (panel) {
			const shown = page(false);
			panel.webview.html = buildFinOpsDashboardHtml(shown, nonce(), panel.webview.cspSource);
			panel.title = selected === '*' ? l10n.t('Cost · All architectures') : shown.estimate ? l10n.t('Cost · {0}', shown.estimate.architectureName) : l10n.t('Cost estimate');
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

	/** Estimates one architecture from its saved files (cached by revision, currency and region). */
	async function estimateOne(target: Target, force: boolean): Promise<void> {
		const open = host.current();
		const revision = target.open && open ? open.sourceRevision : await host.revisionOf?.(target.workspaceId, target.architectureId);
		if (!revision) {
			status.set(target.architectureId, { state: 'error', message: l10n.t('CloudForge could not read this architecture. Open it once and try again.'), generation });
			return;
		}
		const key = keyOf(target.architectureId, revision);
		if (!force && estimates.get(target.architectureId)?.key === key) { status.delete(target.architectureId); return; }
		const mine = ++generation;
		status.set(target.architectureId, { state: 'loading', generation: mine });
		render();
		try {
			const values = await host.readResourceValues(target.workspaceId, target.architectureId, revision);
			const parsed = parseCostInputs(values);
			if (!parsed) { throw new Error(l10n.t('CloudForge could not read the resource values for this architecture. Save it and try again.')); }
			const usage = usageOf(target.architectureId);
			const inputs = parsed.inputs.map(input => usage[input.address] ? { ...input, usage: usage[input.address] } : input);
			const enabled = config().get<boolean>('retailPrices', true);
			const result = await estimateCost(inputs, {
				architectureName: target.name, sourceRevision: parsed.sourceRevision, currency: currency(), awsRegion: awsRegion(),
				awsProfile: await host.awsProfile(target.workspaceId),
				enabled: { azure: enabled, aws: enabled && config().get<boolean>('aws', true), google: enabled && config().get<boolean>('google', true) },
				truncated: parsed.truncated,
			}, io);
			if (status.get(target.architectureId)?.generation !== mine) { return; }
			estimates.set(target.architectureId, { key, estimate: result });
			status.delete(target.architectureId);
			if (target.open) { changed.fire(); }
		} catch (error) {
			if (status.get(target.architectureId)?.generation !== mine) { return; }
			status.set(target.architectureId, { state: 'error', message: error instanceof Error ? error.message : String(error), generation: mine });
		}
	}

	let running: Promise<void> | undefined;
	async function refresh(force = false, all = false): Promise<void> {
		const list = targets();
		if (!list.length) { render(); return; }
		const shown = shownId();
		const open = list.find(item => item.open);
		// The shown architecture first, then the open one (the Deployment Studio reads it), then the rest when asked.
		const order = [...new Set([shown, open?.architectureId, ...(all || selected === '*' ? list.map(item => item.architectureId) : [])].filter((id): id is string => !!id))];
		const work = (async () => {
			if (running) { await running.catch(() => undefined); }
			for (const id of order.slice(0, 25)) {
				const target = list.find(item => item.architectureId === id);
				if (target) { await estimateOne(target, force && (id === shown || all)); render(); }
			}
		})();
		running = work;
		ensureRates();
		try { await work; } finally { if (running === work) { running = undefined; } render(); }
	}
	async function exportAs(kind: 'csv' | 'json'): Promise<void> {
		const estimate = current(shownId());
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

	/** Asks for a usage amount for one resource line and re-estimates with it. Empty clears it. */
	async function editUsage(value: unknown): Promise<void> {
		const id = shownId();
		const request = value && typeof value === 'object' ? value as { address?: unknown; key?: unknown } : {};
		const estimate = current(id);
		const line = estimate?.lines.find(item => item.address === request.address && item.usage?.key === request.key);
		if (!id || !line?.usage) { return; }
		const metric = line.usage;
		const answer = await window.showInputBox({
			title: l10n.t('Usage for {0}', line.address),
			prompt: l10n.t('{0} a month. Leave empty to remove it. Kept in this workspace only; nothing is sent anywhere.', metric.label),
			value: metric.value !== undefined ? String(metric.value) : '',
			validateInput: text => text.trim() === '' || isUsageAmount(Number(text.trim())) ? undefined : l10n.t('Enter a number of 0 or more.'),
		});
		if (answer === undefined) { return; }
		const stored = usageOf(id);
		const next = withUsage(stored, line.address, metric.key, answer.trim() === '' ? undefined : Number(answer.trim()));
		await context.workspaceState.update(usageKey(id), Object.keys(next).length ? next : undefined);
		await refresh();
	}

	async function onMessage(msg: { type?: unknown; value?: unknown }): Promise<void> {
		switch (msg?.type) {
			case 'openDashboard': openDashboard(); return;
			case 'reveal':
				if (typeof msg.value === 'string' && msg.value.length > 0 && msg.value.length <= 512) { host.revealAddress?.(msg.value, shownId()); }
				return;
			case 'selectArchitecture':
				if (msg.value === '*' || (typeof msg.value === 'string' && targets().some(item => item.architectureId === msg.value))) {
					selected = msg.value as string;
					render();
					await refresh();
				}
				return;
			case 'setUsage': await editUsage(msg.value); return;
			case 'convertOn':
			case 'convertOff':
				await workspace.getConfiguration('cloudforge.finops').update('convertCurrencies', msg.type === 'convertOn', true);
				return;
			case 'estimateAll': await refresh(false, true); return;
			case 'refresh': await refresh(true); return;
			case 'exportCsv': await exportAs('csv'); return;
			case 'exportJson': await exportAs('json'); return;
			case 'period':
				period = msg.value === 'hour' ? 'hour' : 'month';
				void context.globalState.update('cloudforge.finops.period', period);
				render();
				return;
			case 'currency':
				if (typeof msg.value === 'string' && (SUPPORTED_PRICE_CURRENCIES as readonly string[]).includes(msg.value)) { await config().update('currency', msg.value, true); }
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
		panel.onDidDispose(() => { panel = undefined; selected = undefined; });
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
		...(host.onDidChangeProject ? [host.onDidChangeProject(() => { if (panel) { render(); void refresh(); } })] : []),
		workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('cloudforge.pricing')) { void refresh(); }
			if (event.affectsConfiguration('cloudforge.finops.convertCurrencies')) { fxIssue = undefined; ensureRates(); render(); }
		}),
	];
	const disposable = Disposable.from(changed, ...disposables);
	return {
		dispose: () => disposable.dispose(),
		latest: () => { const estimate = current(host.current()?.architectureId); return estimate ? { estimate, currency: currency() } : undefined; },
		ensure: () => refresh(),
		onDidChange: changed.event,
	};
}
