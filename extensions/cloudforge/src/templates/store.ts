/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// One cache of the template library for the Templates view and the Template Library page, so both
// show the same list and a template is read from the service once. The Rust service stays the
// authority: every response goes through the strict parsers in model.ts.

import { EventEmitter, type Event } from 'vscode';
import { parameterFields, type ParameterField } from './parameters';
import { buildTemplateDiagram, templateVariables, type CatalogueLookup, type DiagramProvider, type TemplateDiagram } from './preview';
import { shareInFlight, shouldRefreshCatalogue, type CatalogueAutoRefresh, type CatalogueRefreshReport, type OnlineCatalogueStatus, type OnlineTemplateDownloadResult, type OnlineTemplatePackagePage, type TemplateClient, type TemplateDetails, type TemplateListPage, type TemplateResult, type TemplateSummary } from './model';

export interface TemplateView {
	readonly details: TemplateDetails;
	readonly diagram: TemplateDiagram;
	readonly fields: readonly ParameterField[];
}

const LIST_LIMIT = 200;
const MAX_LISTED = 1000;
/** The online catalogue's status is read again at most this often unless asked. */
const STATUS_INTERVAL_MS = 5 * 60 * 1000;

export class TemplateStore {
	private page: TemplateListPage | undefined;
	private pageError: string | undefined;
	private loading: Promise<void> | undefined;
	private readonly views = new Map<string, Promise<TemplateResult<TemplateView>>>();
	private readonly resolvedViews = new Map<string, TemplateView>();
	private readonly changeEmitter = new EventEmitter<void>();
	readonly onDidChange: Event<void> = this.changeEmitter.event;
	private onlineStatus: OnlineCatalogueStatus | undefined;
	private statusReadAt = 0;
	private refreshing: Promise<CatalogueRefreshReport | undefined> | undefined;
	private downloading = false;
	private onlinePage: OnlineTemplatePackagePage | undefined;
	private onlinePageError: string | undefined;
	private onlineLoading: Promise<void> | undefined;
	private readonly onlineDownloads = new Map<string, Promise<TemplateResult<OnlineTemplateDownloadResult>>>();

	constructor(
		private readonly client: TemplateClient,
		private readonly catalogue: () => Promise<CatalogueLookup>,
		private readonly autoRefresh: () => CatalogueAutoRefresh = () => 'daily',
	) { }

	/** The official online catalogue's status, once read. */
	get online(): OnlineCatalogueStatus | undefined {
		return this.onlineStatus;
	}

	/** True while the online catalogue is being downloaded. */
	get isRefreshing(): boolean {
		return this.downloading;
	}

	/**
	 * Downloads the official online catalogue when the setting allows it: `force` is the Refresh
	 * button. Resolves undefined when nothing was downloaded. The list reloads when it changed.
	 */
	refreshOnline(force = false): Promise<CatalogueRefreshReport | undefined> {
		if (this.refreshing) {
			return this.refreshing;
		}
		if (!force && Date.now() - this.statusReadAt < STATUS_INTERVAL_MS) {
			return Promise.resolve(undefined);
		}
		const run = (async () => {
			const status = await this.client.onlineStatus();
			this.statusReadAt = Date.now();
			if (status.ok) {
				this.onlineStatus = status.value;
			}
			if (!shouldRefreshCatalogue(this.onlineStatus, this.autoRefresh(), force, Date.now())) {
				this.changeEmitter.fire();
				return undefined;
			}
			this.downloading = true;
			this.changeEmitter.fire();
			try {
				const result = await this.client.refreshCatalogue();
				if (!result.ok) {
					return { state: 'failed' as const, message: result.message, templateCount: 0, downloaded: 0, failed: [] };
				}
				this.onlineStatus = result.value.online;
				return result.value.report;
			} finally {
				this.downloading = false;
			}
		})();
		// Callers that join an in-flight refresh must wait for the library reload too. Storing only
		// the download lets the second caller return before the list has the new packages.
		let settled: Promise<CatalogueRefreshReport | undefined>;
		settled = run.then(async report => {
			if (report && (report.state === 'updated' || report.downloaded > 0)) {
				await this.load(true);
			} else {
				this.changeEmitter.fire();
			}
			return report;
		}).finally(() => {
			if (this.refreshing === settled) {
				this.refreshing = undefined;
			}
		});
		this.refreshing = settled;
		return settled;
	}

	get current(): TemplateListPage | undefined {
		return this.page;
	}

	get error(): string | undefined {
		return this.pageError;
	}

	/** Loads the list once; `force` reads it again (Refresh, after an import or removal). */
	async load(force = false): Promise<void> {
		while (this.loading) {
			await this.loading;
			if (!force) {
				return;
			}
		}
		if (this.page && !force) {
			return;
		}
		const run = (async () => {
			let result = await this.client.list({ limit: LIST_LIMIT });
			// The service answers at most 200 at a time; a full My Library must not cut the list short.
			while (result.ok && result.value.templates.length < Math.min(result.value.total, MAX_LISTED)) {
				const next = await this.client.list({ limit: LIST_LIMIT, offset: result.value.templates.length });
				if (!next.ok || !next.value.templates.length) { break; }
				result = { ok: true, value: { ...result.value, templates: [...result.value.templates, ...next.value.templates] } };
			}
			if (result.ok) {
				this.page = result.value;
				this.pageError = undefined;
			} else {
				this.pageError = result.message;
			}
			if (force) {
				// Built-in packages are embedded in the running service binary and cannot change on refresh;
				// keeping them avoids re-fetching dozens of previews every time the user refreshes.
				const keepBuiltins = new Set(
					(this.page?.templates ?? [])
						.filter(t => t.source === 'builtin')
						.map(t => `${t.id}@${t.version}`),
				);
				for (const key of [...this.views.keys()]) {
					if (!keepBuiltins.has(key)) {
						this.views.delete(key);
						this.resolvedViews.delete(key);
					}
				}
			}
		})();
		this.loading = run;
		try {
			await run;
		} finally {
			if (this.loading === run) {
				this.loading = undefined;
			}
		}
		this.changeEmitter.fire();
	}

	find(templateId: string, version?: string): TemplateSummary | undefined {
		return this.page?.templates.find(t => t.id === templateId && (!version || t.version === version));
	}

	/** Q08: the newest indexed official entries with cached availability, once loaded. */
	get onlinePackages(): OnlineTemplatePackagePage | undefined {
		return this.onlinePage;
	}

	get onlinePackagesError(): string | undefined {
		return this.onlinePageError;
	}

	/** True while the cached catalogue index is being read. */
	get isOnlineLoading(): boolean {
		return this.onlineLoading !== undefined;
	}

	/**
	 * Q08: load the online catalogue's indexed entries (downloaded vs notDownloaded). Reads the
	 * verified cached index only — no network. `force` reads it again. The not-downloaded entries
	 * are the candidates for Q09 download; browse stays separate from the usable `page` list.
	 */
	async loadOnline(force = false): Promise<void> {
		while (this.onlineLoading) {
			await this.onlineLoading;
			if (!force) {
				return;
			}
		}
		if (this.onlinePage && !force) {
			return;
		}
		const run = (async () => {
			const result = await this.client.listOnline({ limit: LIST_LIMIT });
			if (result.ok) {
				this.onlinePage = result.value;
				this.onlinePageError = undefined;
			} else {
				// Keep the last good index. A missing catalogue must not blank the library.
				this.onlinePageError = result.message;
			}
			this.changeEmitter.fire();
		})();
		this.onlineLoading = run;
		try {
			await run;
		} finally {
			if (this.onlineLoading === run) {
				this.onlineLoading = undefined;
			}
		}
	}

	/**
	 * Q09: download one not-downloaded official package, then reload availability and the usable
	 * list so a freshly downloaded template appears in Downloaded. Resolves the download outcome.
	 */
	async downloadOnline(templateId: string, version: string): Promise<TemplateResult<OnlineTemplateDownloadResult>> {
		return shareInFlight(this.onlineDownloads, `${templateId}@${version}`, async () => {
			const result = await this.client.downloadOnline(templateId, version);
			if (result.ok && result.value.downloaded) {
				await this.load(true);
				await this.loadOnline(true);
			} else {
				this.changeEmitter.fire();
			}
			return result;
		});
	}

	/** Synchronous cache lookup for already-loaded views so reopening the library renders previews immediately. */
	cachedView(templateId: string, version: string): TemplateView | undefined {
		return this.resolvedViews.get(templateId + '@' + version);
	}

	/** Details plus the derived preview and wizard fields, cached per id and version. */
	view(templateId: string, version: string): Promise<TemplateResult<TemplateView>> {
		const key = templateId + '@' + version;
		let pending = this.views.get(key);
		if (!pending) {
			pending = (async (): Promise<TemplateResult<TemplateView>> => {
				const result = await this.client.details(templateId, version);
				if (!result.ok) {
					return result;
				}
				const details = result.value;
				const lookup = await this.catalogue();
				const provider = (details.summary.providers[0] ?? 'other') as DiagramProvider;
				const diagram = buildTemplateDiagram(details.terraformFiles, lookup, details.layout, provider);
				const fields = parameterFields(details.parameters, templateVariables(details.terraformFiles));
				const value: TemplateView = { details, diagram, fields };
				this.resolvedViews.set(key, value);
				return { ok: true, value };
			})();
			this.views.set(key, pending);
			// A failed read is not cached, so Refresh or reopening tries again.
			void pending.then(result => {
				if (!result.ok) {
					this.views.delete(key);
					this.resolvedViews.delete(key);
				}
			});
		}
		return pending;
	}

	dispose(): void {
		this.changeEmitter.dispose();
	}
}
