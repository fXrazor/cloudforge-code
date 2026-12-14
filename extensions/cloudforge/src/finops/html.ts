/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * FinOps center pages: the sidebar summary and the cost dashboard tab (Cloudcraft-style budget:
 * category totals, a category/service donut, top resources and line items). No `vscode` import,
 * so tests load it. All text from the files or the price APIs is escaped; the pages only post
 * named actions back. Categorical colours follow COST_CATEGORIES in a fixed order (validated
 * palette, light and dark steps), and every mark also carries a text label or legend entry.
 */

import { COST_CATEGORIES, HOURS_PER_MONTH, money, projectOverview, resourceTotals, scopeTotals, unpricedReasons, type ArchitectureCost, type CostCategory, type CostEstimate, type CostLine, type CurrencyTotal } from './model.ts';
import { COVERED_TYPES_NOTE } from './rules.ts';
import { combinedTotal, type FxRates } from './fx.ts';
import { COST_MANAGEMENT_SOURCE, monthToDateShare, type BilledSummary } from './billing.ts';
import { PRICE_CURRENCY_NAMES, SUPPORTED_PRICE_CURRENCIES } from '../pricing/azureRetailPrices.ts';

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[character] ?? character);
}

/** Slot order = COST_CATEGORIES order. Light / dark steps of the validated categorical palette. */
const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

export function categorySlot(category: CostCategory): number {
	return COST_CATEGORIES.indexOf(category) + 1;
}

export type Period = 'month' | 'hour';

const TYPE_PREFIX = /^(azurerm|azuread|azapi|aws|google)_/;
/** `azurerm_linux_virtual_machine.web[0]` → `web` and `Linux virtual machine`. */
export function resourceLabel(address: string, type: string): { name: string; kind: string } {
	const bare = address.replace(/\[[^\]]*\]$/, '');
	const words = type.replace(TYPE_PREFIX, '').replace(/_/g, ' ');
	return { name: bare.slice(bare.lastIndexOf('.') + 1) + (bare === address ? '' : address.slice(bare.length)), kind: words ? words[0].toUpperCase() + words.slice(1) : type };
}

const SCOPE_ICON: Record<string, string> = {
	module: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 0v18M4 7.5l8 4.5 8-4.5',
	resourceGroup: 'M3.5 7.5A1.5 1.5 0 0 1 5 6h4.2l1.8 2H19a1.5 1.5 0 0 1 1.5 1.5V17A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17Z',
	network: 'M4 7h16M4 12h16M4 17h16M8 4v16M16 4v16',
	project: 'M4 6h16v12H4zM4 10h16',
	provider: 'M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6-1.5A4.5 4.5 0 0 1 17 18Z',
};
function scopeIcon(kind: string): string {
	return `<svg class="scope-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${SCOPE_ICON[kind] ?? SCOPE_ICON.provider}"/></svg>`;
}

export interface FinOpsPage {
	readonly state: 'empty' | 'loading' | 'ready' | 'error';
	readonly estimate?: CostEstimate;
	readonly message?: string;
	readonly period: Period;
	readonly currency: string;
	readonly awsRegion: string;
	readonly usesAws: boolean;
	readonly now: number;
	/** Architecture switcher: every architecture in the project, with what is known of its cost. */
	readonly architectures?: readonly ArchitectureCost[];
	/** `*` = all architectures; otherwise the architecture the dashboard shows. */
	readonly selected?: string;
	/** Labelled currency conversion: off unless the person turns it on. */
	readonly fx?: { readonly enabled: boolean; readonly rates?: FxRates; readonly issue?: string };
	/** Observed month-to-date cost from Azure Cost Management, read only when the person asks. */
	readonly billing?: { readonly state: 'off' | 'loading' | 'ready' | 'error'; readonly message?: string; readonly summary?: BilledSummary; readonly retrievedAt?: string; readonly subscription?: string };
}

function amount(value: number, currency: string, period: Period): string {
	return period === 'hour' ? money(value / HOURS_PER_MONTH, currency, 4) : money(value, currency);
}

const PER = (period: Period) => period === 'hour' ? '/h' : '/mo';

function fxDate(date: string): string {
	const d = new Date(`${date}T00:00:00Z`);
	return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Under per-currency totals: an offer to add an approximate combined total, or that total, always
 * labelled as converted, with its rate date and source. Nothing when there is only one currency.
 */
export function fxBlock(totals: readonly { readonly currency: string; readonly monthly: number }[], page: FinOpsPage): string {
	if (totals.length < 2) { return ''; }
	const fx = page.fx;
	if (!fx?.enabled) {
		return `<p class="note fx">Totals stay per currency. <button type="button" class="link" data-action="convertOn">Show an approximate combined total</button> <span>(fetches the European Central Bank's public reference rates; nothing about you or your project is sent)</span></p>`;
	}
	const off = '<button type="button" class="link" data-action="convertOff">Turn off</button>';
	if (!fx.rates) {
		return fx.issue
			? `<p class="note fx warn-text" role="status">No combined total: ${escapeHtml(fx.issue)} ${off}</p>`
			: '<p class="note fx" role="status"><span class="spinner" aria-hidden="true"></span>Fetching reference rates…</p>';
	}
	const combined = combinedTotal(totals, page.currency, fx.rates);
	if (!combined) { return ''; }
	if (!combined.ok) {
		return `<p class="note fx warn-text">No combined total: the ECB publishes no reference rate for ${escapeHtml(combined.missing.join(', '))}, and CloudForge does not add up part of it. ${off}</p>`;
	}
	return `<div class="fx-total" title="Approximate. Converted, not a list price."><span class="approx" aria-label="approximately">≈</span> <span class="fx-amount">${escapeHtml(amount(combined.monthly, combined.currency, page.period))}</span><span class="per">${PER(page.period)}</span> <span class="pill">converted</span></div>
<p class="note fx">All currencies combined in ${escapeHtml(combined.currency)}, converting ${escapeHtml(combined.converted.join(', '))} at the ECB euro reference rates of ${escapeHtml(fxDate(combined.date))}. Approximate: your provider bills at its own exchange rate. Line items stay in their list currency. ${off}</p>`;
}

function palette(): string {
	const decl = (set: readonly string[]) => set.map((hex, i) => `--series-${i + 1}: ${hex};`).join(' ');
	return `body { ${decl(SERIES_LIGHT)} } body.vscode-dark, body.vscode-high-contrast:not(.vscode-high-contrast-light) { ${decl(SERIES_DARK)} }`;
}

const BASE_CSS = `
html, body { height: 100%; }
[hidden] { display: none !important; }
body { margin: 0; font: var(--vscode-font-size)/1.45 var(--vscode-font-family); color: var(--vscode-foreground); font-variant-numeric: tabular-nums; }
::selection { background: var(--vscode-editor-selectionBackground); }
button, select, input { font: inherit; }
button:focus-visible, select:focus-visible, input:focus-visible, summary:focus-visible, [tabindex]:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.note { color: var(--vscode-descriptionForeground); font-size: 12px; margin: 2px 0; }
.mono { font-family: var(--vscode-editor-font-family); font-size: 12px; }
.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: 1px solid transparent; border-radius: 2px; padding: 4px 12px; cursor: pointer; }
.primary:hover { background: var(--vscode-button-hoverBackground); }
.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 1px solid transparent; border-radius: 2px; padding: 4px 12px; cursor: pointer; }
.secondary:hover { background: var(--vscode-button-secondaryHoverBackground, var(--vscode-button-secondaryBackground)); }
.swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; }
.pill { display: inline-block; padding: 0 6px; border-radius: 9px; font-size: 11px; line-height: 16px; border: 1px solid var(--vscode-panel-border); color: var(--vscode-descriptionForeground); white-space: nowrap; }
.pill.unpriced { color: var(--vscode-editorWarning-foreground, #d29922); border-color: color-mix(in srgb, var(--vscode-editorWarning-foreground, #d29922) 50%, transparent); }
.pill.free { color: var(--vscode-descriptionForeground); }
.issue { padding: 6px 8px; margin: 8px 0; border-radius: 4px; font-size: 12px; border: 1px solid color-mix(in srgb, var(--vscode-editorWarning-foreground, #d29922) 45%, transparent); background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #d29922) 10%, transparent); }
.spinner { width: 12px; height: 12px; border: 2px solid var(--vscode-progressBar-background); border-right-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; display: inline-block; vertical-align: -2px; margin-right: 6px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;

function head(nonce: string, cspSource: string, css: string): string {
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">${palette()}${BASE_CSS}${css}</style></head>`;
}

function primaryTotal(estimate: CostEstimate | undefined, currency: string): CurrencyTotal | undefined {
	return estimate?.totals.find(total => total.currency === currency) ?? estimate?.totals[0];
}

/**
 * Adds the priced line items up again, per currency, and compares them with the headline totals.
 * The dashboard shows the result under the line items so the numbers can be checked by eye.
 */
export function reconcile(estimate: CostEstimate): { currency: string; lines: number; total: number; matches: boolean }[] {
	const sums = new Map<string, number>();
	for (const line of estimate.lines) {
		if (line.status === 'priced' && line.price && line.monthly !== undefined) { sums.set(line.price.currency, (sums.get(line.price.currency) ?? 0) + line.monthly); }
	}
	return estimate.totals.map(t => {
		const lines = sums.get(t.currency) ?? 0;
		// Each category's services must add up to that category, or the outer donut ring would misalign.
		const perCategory = t.byCategory.every(c => Math.abs(t.byService.filter(sv => sv.category === c.category).reduce((a, sv) => a + sv.monthly, 0) - c.monthly) < 0.005);
		const parts = [t.byCategory.reduce((a, c) => a + c.monthly, 0), t.byService.reduce((a, c) => a + c.monthly, 0)];
		const close = (x: number) => Math.abs(x - t.monthly) < 0.005 + t.monthly * 1e-9;
		return { currency: t.currency, lines, total: t.monthly, matches: close(lines) && parts.every(close) && perCategory };
	});
}

// ---- Donut ----------------------------------------------------------------------------------

function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
	const p = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
	const large = a1 - a0 > Math.PI ? 1 : 0;
	return `M${p(r1, a0)}A${r1} ${r1} 0 ${large} 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
}

/** Inner ring: categories. Outer ring: services inside each category, same hue. 2px surface gaps. */
export function donutSvg(total: CurrencyTotal, period: Period, size = 220): string {
	if (total.monthly <= 0) { return ''; }
	const c = size / 2;
	const gap = 0.012;
	let a = 0;
	const inner: string[] = [];
	const outer: string[] = [];
	for (const cat of total.byCategory) {
		const span = (cat.monthly / total.monthly) * Math.PI * 2;
		const slot = categorySlot(cat.category);
		const share = Math.round((cat.monthly / total.monthly) * 1000) / 10;
		const label = `${cat.category}: ${amount(cat.monthly, total.currency, period)}${PER(period)} (${share}%)`;
		inner.push(`<path d="${arc(c, c, c * 0.42, c * 0.68, a + gap, a + Math.max(span - gap, gap * 1.5))}" fill="var(--series-${slot})" data-tip="${escapeHtml(label)}" tabindex="0" role="img" aria-label="${escapeHtml(label)}"><title>${escapeHtml(label)}</title></path>`);
		let b = a;
		for (const service of total.byService.filter(s => s.category === cat.category)) {
			const sSpan = (service.monthly / total.monthly) * Math.PI * 2;
			const sLabel = `${service.service}: ${amount(service.monthly, total.currency, period)}${PER(period)}`;
			outer.push(`<path d="${arc(c, c, c * 0.72, c * 0.96, b + gap, b + Math.max(sSpan - gap, gap * 1.5))}" fill="var(--series-${slot})" fill-opacity="0.62" data-tip="${escapeHtml(sLabel)}"><title>${escapeHtml(sLabel)}</title></path>`);
			b += sSpan;
		}
		a += span;
	}
	// Fit the total inside the hole (about 0.6 em per tabular digit), never past 18px.
	const centre = amount(total.monthly, total.currency, period);
	const centreFont = Math.min(18, Math.floor((c * 0.42 * 2 * 0.78) / (centre.length * 0.6)));
	return `<svg class="donut" viewBox="0 0 ${size} ${size}" role="group" aria-label="Cost share by category (inner ring) and service (outer ring)">${outer.join('')}${inner.join('')}<text x="${c}" y="${c - 4}" text-anchor="middle" class="donut-total" font-size="${centreFont}">${escapeHtml(centre)}</text><text x="${c}" y="${c + 14}" text-anchor="middle" class="donut-sub">${period === 'hour' ? 'per hour' : 'per month'}</text></svg>`;
}

// ---- Sidebar --------------------------------------------------------------------------------

export function buildFinOpsSidebarHtml(page: FinOpsPage, nonce: string, cspSource: string): string {
	const estimate = page.estimate;
	const total = primaryTotal(estimate, page.currency);
	let body: string;
	if (page.state === 'empty') {
		body = `<p class="lead">Open an architecture to estimate what it costs to run.</p><p class="note">CloudForge reads sizes, tiers and counts from your Terraform and looks up list prices for each region.</p>`;
	} else if (page.state === 'loading' && !estimate) {
		body = `<p class="status" role="status"><span class="spinner" aria-hidden="true"></span>Looking up list prices…</p>`;
	} else if (page.state === 'error' && !estimate) {
		body = `<p class="issue" role="alert">${escapeHtml(page.message ?? 'The estimate could not be built.')}</p>`;
	} else if (estimate) {
		const totals = estimate.totals.length
			? estimate.totals.map(t => `<div class="total"><span class="big">${escapeHtml(amount(t.monthly, t.currency, page.period))}</span><span class="per">${PER(page.period)}</span></div>`).join('')
			: '<div class="total"><span class="big muted">No priced resources</span></div>';
		const bar = total && total.monthly > 0 ? `<div class="stack" role="img" aria-label="${escapeHtml(total.byCategory.map(c => `${c.category} ${amount(c.monthly, total.currency, page.period)}`).join(', '))}">${total.byCategory.map(c => `<span style="flex:${c.monthly.toFixed(4)}" class="seg s${categorySlot(c.category)}" title="${escapeHtml(`${c.category}: ${amount(c.monthly, total.currency, page.period)}`)}"></span>`).join('')}</div>
<ul class="cats">${total.byCategory.map(c => `<li><span class="swatch s${categorySlot(c.category)}"></span><span class="name">${escapeHtml(c.category)}</span><span class="val">${escapeHtml(amount(c.monthly, total.currency, page.period))}</span></li>`).join('')}</ul>` : '';
		const top = total ? resourceTotals(estimate, total.currency).slice(0, 5) : [];
		const unpriced = [...new Set(estimate.lines.filter(l => l.status === 'unpriced').map(l => l.address))];
		const scopes = total ? scopeTotals(estimate, total.currency).slice(0, 6) : [];
		body = `<section aria-label="Estimated total"><h2 class="first">${page.period === 'hour' ? 'Known cost per hour' : 'Known monthly cost'}</h2>${totals}${fxBlock(estimate.totals, page)}${unpriced.length ? `<p class="note"><strong class="warn-text">At least this much:</strong> ${unpriced.length} resource${unpriced.length === 1 ? ' is' : 's are'} not in the total.</p>` : '<p class="note">List prices × quantities in your Terraform. Not a bill.</p>'}${bar}</section>
${scopes.length > 1 ? `<h2>By where it deploys</h2><ul class="top">${scopes.map(sc => `<li><span class="addr" title="${escapeHtml(sc.label)}">${escapeHtml(sc.label)}</span><span class="val">${sc.monthly > 0 ? escapeHtml(amount(sc.monthly, total!.currency, page.period)) : '—'}${sc.unpriced ? ` <span class="warn-text" title="${sc.unpriced} not estimated, so this is at least">+</span>` : ''}</span></li>`).join('')}</ul>` : ''}
${top.length ? `<h2>Top costs</h2><ul class="top">${top.map(r => `<li><span class="swatch s${categorySlot(r.category)}"></span><span class="addr" title="${escapeHtml(r.address)}">${escapeHtml(resourceLabel(r.address, r.resourceType).name)} <span class="note">${escapeHtml(resourceLabel(r.address, r.resourceType).kind)}</span></span><span class="val">${escapeHtml(amount(r.monthly, total!.currency, page.period))}</span></li>`).join('')}</ul>` : ''}
<h2>Coverage</h2><p class="note">${estimate.pricedResources} of ${estimate.resources} resources priced${unpriced.length ? ` · <strong class="warn-text">${unpriced.length} not estimated</strong>` : ''}.</p>
${unpriced.length ? `<details><summary>Not estimated</summary><ul class="top">${unpriced.slice(0, 20).map(a => `<li><span class="mono addr" title="${escapeHtml(a)}">${escapeHtml(a)}</span></li>`).join('')}</ul></details>` : ''}
${estimate.sourceIssues.map(issue => `<p class="issue">${escapeHtml(issue)}</p>`).join('')}
${page.state === 'loading' ? '<p class="note" role="status"><span class="spinner" aria-hidden="true"></span>Refreshing…</p>' : ''}`;
	} else {
		body = '';
	}
	return `${head(nonce, cspSource, `
body { display: flex; flex-direction: column; }
main { flex: 1; overflow: auto; padding: 8px 12px 12px; }
footer { display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border)); }
footer .primary { flex: 1; }
h2.first { margin-top: 8px; }
h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; margin: 16px 0 4px; color: var(--vscode-sideBarTitle-foreground, var(--vscode-foreground)); }
.lead { margin: 8px 0 4px; }
.total { display: flex; align-items: baseline; gap: 4px; }
.big { font-size: 24px; font-weight: 600; letter-spacing: -0.01em; }
.big.muted { font-size: 14px; font-weight: 500; color: var(--vscode-descriptionForeground); }
.fx-total { display: flex; align-items: baseline; gap: 4px; margin-top: 4px; color: var(--vscode-descriptionForeground); }
.fx-total .fx-amount { font-size: 16px; font-weight: 600; color: var(--vscode-foreground); }
.fx-total .approx { font-weight: 600; }
.link { background: none; border: 0; padding: 0; margin: 0 2px; font: inherit; color: var(--vscode-textLink-foreground); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.per { color: var(--vscode-descriptionForeground); }
.stack { display: flex; gap: 2px; height: 8px; margin: 10px 0 6px; border-radius: 4px; overflow: hidden; }
.seg { min-width: 2px; }
${COST_CATEGORIES.map((_, i) => `.s${i + 1} { background: var(--series-${i + 1}); }`).join(' ')}
ul { list-style: none; margin: 0; padding: 0; }
.cats li, .top li { display: flex; align-items: center; gap: 8px; padding: 2px 0; min-width: 0; }
.name { flex: 1; } .val { margin-left: auto; white-space: nowrap; }
.addr { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.warn-text { color: var(--vscode-editorWarning-foreground, #d29922); font-weight: 500; }
summary { cursor: pointer; font-size: 12px; color: var(--vscode-descriptionForeground); margin: 4px 0; }
.status { display: flex; align-items: center; }
`)}<body><main>${body}</main>
<footer><button type="button" class="primary" data-action="openDashboard"${page.state === 'empty' ? ' disabled' : ''}>Open cost dashboard</button><button type="button" class="secondary" data-action="refresh" title="Look up prices again"${page.state === 'empty' ? ' disabled' : ''}>Refresh</button></footer>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', e => { const t = e.target.closest('[data-action]'); if (t && !t.disabled) { vscode.postMessage({ type: t.dataset.action }); } });
</script></body></html>`;
}


// ---- Architecture switcher -------------------------------------------------------------------

function tabTotal(item: ArchitectureCost, page: FinOpsPage): string {
	if (item.status === 'loading') { return '<span class="spinner" aria-hidden="true"></span>'; }
	if (item.status === 'error') { return '<span class="warn-text">!</span>'; }
	const total = item.estimate && primaryTotal(item.estimate, page.currency);
	if (!item.estimate || item.status !== 'ready') { return ''; }
	if (!total) { return '<span class="tab-amount muted">—</span>'; }
	return `<span class="tab-amount">${escapeHtml(amount(total.monthly, total.currency, page.period))}${item.estimate.unpricedResources ? '<span class="warn-text" title="Some resources are not in this total">+</span>' : ''}</span>`;
}

export function architectureTabs(page: FinOpsPage): string {
	const items = page.architectures ?? [];
	if (items.length < 2) { return ''; }
	const all = page.selected === '*';
	return `<nav class="arch-tabs" role="tablist" aria-label="Architecture">
<button type="button" role="tab" class="arch-tab all" data-arch="*" aria-selected="${all}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z"/></svg><span class="tab-name">All architectures</span><span class="tab-count">${items.length}</span></button>
${items.map(item => `<button type="button" role="tab" class="arch-tab" data-arch="${escapeHtml(item.architectureId)}" aria-selected="${!all && page.selected === item.architectureId}" title="${escapeHtml(item.name)}${item.open ? ' (open on the canvas)' : ''}">${item.open ? '<span class="open-dot" aria-label="open on the canvas"></span>' : ''}<span class="tab-name">${escapeHtml(item.name)}</span>${tabTotal(item, page)}</button>`).join('')}
</nav>`;
}

export function overviewBody(page: FinOpsPage): string {
	const items = page.architectures ?? [];
	const overview = projectOverview(items, page.currency);
	const main = overview.totals.find(t => t.currency === page.currency) ?? overview.totals[0];
	const max = Math.max(0, ...overview.rows.map(r => r.monthly ?? 0));
	const pending = items.length - overview.estimated;
	const hero = `<section class="hero panel" aria-label="Project total">
	<div class="hero-main"><h2>${page.period === 'hour' ? 'Known cost per hour' : 'Known monthly cost'} · ${overview.architectures} architecture${overview.architectures === 1 ? '' : 's'}</h2>
	${overview.totals.length ? overview.totals.map(t => `<div class="hero-total"><span class="hero-amount">${escapeHtml(amount(t.monthly, t.currency, page.period))}</span><span class="per">${PER(page.period)}</span>${overview.totals.length > 1 ? `<span class="pill">${escapeHtml(t.currency)}</span>` : ''}</div>`).join('') : '<div class="hero-total"><span class="hero-amount muted">No priced architectures yet</span></div>'}
	${overview.unpricedResources || pending ? `<p class="hero-note warn"><strong>At least this much.</strong> ${[overview.unpricedResources ? `${overview.unpricedResources} resource${overview.unpricedResources === 1 ? ' is' : 's are'} not estimated` : '', pending ? `${pending} architecture${pending === 1 ? ' is' : 's are'} not estimated yet` : ''].filter(Boolean).join(' and ')}, so the project costs more than this.</p>` : '<p class="hero-note">Every architecture is estimated, and every resource is priced or free at list price.</p>'}
	${fxBlock(overview.totals, page)}</div>
	<div class="hero-side"><h2>Coverage</h2>
		<div class="coverage" role="img" aria-label="${overview.pricedResources} priced, ${overview.resources - overview.pricedResources - overview.unpricedResources} free, ${overview.unpricedResources} not estimated">${[['priced', overview.pricedResources], ['free', overview.resources - overview.pricedResources - overview.unpricedResources], ['unpriced', overview.unpricedResources]].filter(([, n]) => (n as number) > 0).map(([c, n]) => `<span class="cov-${c}" style="flex:${n}"></span>`).join('')}</div>
		<ul class="cov-legend"><li><span class="cov-dot cov-priced"></span><b>${overview.pricedResources}</b> priced</li><li><span class="cov-dot cov-free"></span><b>${overview.resources - overview.pricedResources - overview.unpricedResources}</b> free</li><li><span class="cov-dot cov-unpriced"></span><b>${overview.unpricedResources}</b> not estimated</li></ul>
		${main && page.period === 'month' ? `<p class="note">${escapeHtml(amount(main.monthly * 12, main.currency, 'month'))} a year at these rates</p>` : ''}
	</div>
</section>`;
	const rows = overview.rows.map(row => {
		const est = row.status === 'ready' ? row.estimate : undefined;
		const share = main && main.monthly > 0 && row.monthly !== undefined ? Math.round((row.monthly / main.monthly) * 1000) / 10 : undefined;
		const value = row.status === 'loading' ? '<span class="note"><span class="spinner" aria-hidden="true"></span>Estimating…</span>'
			: row.status === 'error' ? `<span class="warn-text" title="${escapeHtml(row.message ?? '')}">Could not estimate</span>`
				: !est ? '<span class="note">Not estimated yet</span>'
					: row.monthly !== undefined ? `<span class="num strong">${escapeHtml(amount(row.monthly, page.currency, page.period))}</span>${est.unpricedResources ? '<span class="warn-text" title="Some resources are not in this total"> +</span>' : ''}`
						: est.totals.length ? `<span class="note">${escapeHtml(est.totals.map(t => amount(t.monthly, t.currency, page.period)).join(' · '))}</span>` : '<span class="note">No priced resources</span>';
		return `<li class="arch-row">
	<button type="button" class="arch-open" data-arch="${escapeHtml(row.architectureId)}" title="Show the cost of ${escapeHtml(row.name)}"><b>${row.open ? '<span class="open-dot" aria-label="open on the canvas"></span>' : ''}${escapeHtml(row.name)}</b><span>${est ? `${est.resources} resources · ${est.pricedResources} priced${est.unpricedResources ? ` · <span class="warn-text">${est.unpricedResources} not estimated</span>` : ''}${row.topCategory ? ` · mostly ${escapeHtml(row.topCategory)}` : ''}` : row.open ? 'Open on the canvas' : '&nbsp;'}</span></button>
	<span class="track">${row.monthly !== undefined && max > 0 ? `<span class="fill arch-fill" style="width:${Math.max(1, (row.monthly / max) * 100).toFixed(2)}%"></span>` : ''}</span>
	<span class="arch-value">${value}${share !== undefined ? `<span class="note share">${share}%</span>` : ''}${row.otherCurrencies.length ? `<span class="pill" title="Also has costs in ${escapeHtml(row.otherCurrencies.join(', '))}, not in this column">+ ${escapeHtml(row.otherCurrencies.join(', '))}</span>` : ''}</span>
</li>`;
	}).join('');
	return `${hero}
<section class="panel arch-list-panel"><div class="items-head"><h2>Architectures</h2>${pending ? '<button type="button" class="secondary" data-action="estimateAll">Estimate all</button>' : ''}</div>
<ul class="arch-list">${rows}</ul>
<p class="note">Each architecture is estimated from its saved files, the same way as its own tab. Select one to see its categories, scopes and line items.</p></section>`;
}

// ---- Dashboard ------------------------------------------------------------------------------

/** The dashboard's way to enter a usage amount CloudForge cannot read from Terraform. */
/**
 * Billed so far this month (Azure Cost Management), next to the list-price estimate for the same
 * days. Offered, never fetched on its own; says what it matched and what it cannot know.
 */
export function billingPanel(page: FinOpsPage, estimate: CostEstimate): string {
	const billing = page.billing;
	if (!billing || !estimate.lines.some(line => line.cloud === 'azure')) { return ''; }
	const head = '<h2>Billed so far this month · Azure</h2>';
	if (billing.state === 'off') {
		return `<section class="panel billed" aria-label="Billed cost">${head}<p class="note">Compare this estimate with what Azure has actually billed this month for the resource groups in this architecture. Reads Azure Cost Management with your Azure CLI sign-in, only when you ask; nothing is changed or saved.</p><button type="button" class="secondary" data-action="billingLoad">Show billed cost</button></section>`;
	}
	if (billing.state === 'loading') {
		return `<section class="panel billed" aria-label="Billed cost">${head}<p class="note" role="status"><span class="spinner" aria-hidden="true"></span>Reading Azure Cost Management…</p></section>`;
	}
	if (billing.state === 'error' || !billing.summary) {
		return `<section class="panel billed" aria-label="Billed cost">${head}<p class="issue" role="alert">${escapeHtml(billing.message ?? 'Billed cost could not be read.')}</p><button type="button" class="secondary" data-action="billingRefresh">Try again</button></section>`;
	}
	const summary = billing.summary;
	const at = billing.retrievedAt ? new Date(billing.retrievedAt) : new Date(page.now);
	const mtd = monthToDateShare(at);
	const list = (totals: readonly { currency: string; cost: number }[]) => totals.length ? totals.map(t => escapeHtml(money(t.cost, t.currency))).join(' + ') : '—';
	// Only the Azure lines: billed cost here is Azure's, so AWS and Google estimates stay out of the comparison.
	const azureMonthly = new Map<string, number>();
	for (const line of estimate.lines) {
		if (line.cloud === 'azure' && line.status === 'priced' && line.monthly !== undefined && line.price) { azureMonthly.set(line.price.currency, (azureMonthly.get(line.price.currency) ?? 0) + line.monthly); }
	}
	const sameDays = [...azureMonthly].map(([currency, monthly]) => money(monthly * mtd.share, currency)).join(' + ');
	const rows = summary.groups.slice(0, 12).map(g => `<tr${g.inArchitecture ? ' class="mine"' : ''}><td class="mono">${escapeHtml(g.resourceGroup)}</td><td>${g.inArchitecture ? '<span class="pill">in this architecture</span>' : ''}</td><td class="num">${escapeHtml(money(g.cost, g.currency))}</td></tr>`).join('');
	const matched = summary.matchable
		? `<div class="billed-figures"><div><span class="label">Billed, this architecture's resource groups</span><span class="value">${list(summary.architecture)}</span></div><div><span class="label">Azure estimate for the same ${mtd.days} of ${mtd.daysInMonth} days</span><span class="value">${escapeHtml(sameDays || '—')}</span></div><div><span class="label">Whole subscription</span><span class="value">${list(summary.subscription)}</span></div></div>`
		: `<div class="billed-figures"><div><span class="label">Whole subscription</span><span class="value">${list(summary.subscription)}</span></div></div><p class="note warn-text">This architecture gives no literal resource group name, so CloudForge cannot tell which billed cost is its own.</p>`;
	return `<section class="panel billed" aria-label="Billed cost">${head}${matched}
${summary.notBilled.length ? `<p class="note">No cost billed yet this month for ${escapeHtml(summary.notBilled.join(', '))} (new, empty or not deployed).</p>` : ''}
${rows ? `<details class="why"><summary>By resource group (${summary.groups.length})</summary><table class="billed-groups"><tbody>${rows}</tbody></table>${summary.groups.length > 12 ? `<p class="note">and ${summary.groups.length - 12} more</p>` : ''}</details>` : ''}
<p class="note">${escapeHtml(COST_MANAGEMENT_SOURCE)} for subscription ${escapeHtml(billing.subscription ?? '')}, read ${escapeHtml(at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}. Azure updates it a few times a day, so the last hours are missing. A resource group can hold resources this architecture does not deploy, and billed cost includes usage, discounts and tax rules the list-price estimate leaves out. <button type="button" class="link" data-action="billingRefresh">Refresh billed cost</button></p></section>`;
}

function usageButton(line: CostLine): string {
	const usage = line.usage!;
	const text = usage.value === undefined ? `Add ${usage.label}` : 'Edit';
	return `<div class="usage-cell"><button type="button" class="link usage" data-usage="${escapeHtml(line.address)}" data-usage-key="${escapeHtml(usage.key)}" title="Enter ${escapeHtml(usage.label)} a month. Kept in this workspace only.">${escapeHtml(text)}</button></div>`;
}

function lineRow(line: CostLine, page: FinOpsPage): string {
	const status = line.status === 'priced' && line.monthly !== undefined && line.price
		? `<td class="num strong">${escapeHtml(amount(line.monthly, line.price.currency, page.period))}</td>`
		: line.status === 'free' ? '<td class="num"><span class="pill free">Free</span></td>' : '<td class="num"><span class="pill unpriced">Not estimated</span></td>';
	const qty = line.quantity !== undefined ? `${line.quantity}${line.unit === 'hour' ? ' h' : line.unit === 'GB-month' || line.unit === 'GB' ? ' GB' : ''}` : '—';
	const rate = line.price ? `${escapeHtml(line.price.rate)} ${escapeHtml(line.price.currency)}/${line.unit === 'hour' ? 'h' : line.unit === 'GB-month' ? 'GB-mo' : line.unit === 'GB' ? 'GB' : 'mo'}` : '—';
	const detail = [
		...line.assumptions,
		...(line.reason ? [line.reason] : []),
		...(line.price ? [`${line.price.source}${line.price.meter ? ` · ${line.price.meter}` : ''}${line.price.effectiveFrom ? ` · effective ${line.price.effectiveFrom.slice(0, 10)}` : ''}`] : []),
	];
	const search = [line.address, line.service, line.sku, line.region ?? '', line.category, line.component, line.scope?.label ?? ''].join(' ').toLowerCase();
	return `<tr data-cat="${escapeHtml(line.category)}" data-status="${line.status}" data-search="${escapeHtml(search)}">
<td><span class="swatch" style="background: var(--series-${categorySlot(line.category)})"></span></td>
<td><button type="button" class="mono addr linkish" data-reveal="${escapeHtml(line.address)}" title="Show on the canvas">${escapeHtml(line.address)}</button><div class="note">${escapeHtml(line.component)} · ${escapeHtml(line.service)}${line.scope ? ` · ${escapeHtml(line.scope.label)}` : ''}</div>${detail.length ? `<details class="why"><summary>Details</summary><ul>${detail.map(d => `<li>${escapeHtml(d)}</li>`).join('')}</ul></details>` : ''}</td>
<td>${escapeHtml(line.sku)}</td>
<td>${line.region ? `${escapeHtml(line.region)}${line.regionAssumed ? ' <span class="pill" title="From the AWS region setting">assumed</span>' : ''}` : '<span class="note">—</span>'}</td>
<td class="num">${escapeHtml(qty)}${line.usage ? usageButton(line) : ''}</td>
<td class="num">${line.multiplier ?? '—'}</td>
<td class="num mono">${rate}</td>
${status}</tr>`;
}

export function buildFinOpsDashboardHtml(page: FinOpsPage, nonce: string, cspSource: string): string {
	const estimate = page.estimate;
	const total = primaryTotal(estimate, page.currency);
	const controls = `<div class="controls" role="toolbar" aria-label="Estimate options">
<div class="seg-toggle" role="group" aria-label="Period"><button type="button" data-period="month" aria-pressed="${page.period === 'month'}">Monthly</button><button type="button" data-period="hour" aria-pressed="${page.period === 'hour'}">Hourly</button></div>
<label>Currency <select id="currency">${SUPPORTED_PRICE_CURRENCIES.map(c => `<option value="${c}"${c === page.currency ? ' selected' : ''}>${c} · ${escapeHtml(PRICE_CURRENCY_NAMES[c] ?? c)}</option>`).join('')}</select></label>
${page.usesAws ? `<label title="AWS resources take their region from the provider block, which CloudForge does not read for prices">AWS region <input id="awsRegion" class="mono" value="${escapeHtml(page.awsRegion)}" size="12" spellcheck="false"></label>` : ''}
<button type="button" class="secondary" data-action="refresh">Refresh prices</button>
<button type="button" class="secondary" data-action="exportCsv"${estimate && page.selected !== '*' ? '' : ' disabled'}>Export CSV</button>
<button type="button" class="secondary" data-action="exportJson"${estimate && page.selected !== '*' ? '' : ' disabled'} title="Estimate records in the CloudForge cost-data contract">Export JSON</button>
</div>`;
	let body: string;
	if (page.selected === '*') {
		body = overviewBody(page);
	} else if (!estimate) {
		body = page.state === 'loading'
			? '<div class="skeleton" role="status" aria-label="Looking up list prices"><div></div><div></div><div></div></div>'
			: `<p class="issue" role="${page.state === 'error' ? 'alert' : 'status'}">${escapeHtml(page.message ?? 'Open an architecture to estimate its cost.')}</p>`;
	} else {
		const multi = estimate.totals.length > 1 ? `<p class="note">Totals stay per currency (AWS lists USD only); line items and charts are not converted. Charts show ${escapeHtml(total!.currency)}.</p>` : '';
		const categories = total
			? `<table class="cats" aria-label="Totals by category"><tbody>${total.byCategory.map(c => `<tr><th scope="row"><span class="swatch" style="background: var(--series-${categorySlot(c.category)})"></span>${escapeHtml(c.category)}</th><td class="num">${escapeHtml(amount(c.monthly, total.currency, page.period))}<span class="per">${PER(page.period)}</span></td><td class="num share">${Math.round((c.monthly / total.monthly) * 1000) / 10}%</td></tr>`).join('')}</tbody>
<tfoot>${estimate.totals.map(t => `<tr><th scope="row">Total${estimate.totals.length > 1 ? ` (${escapeHtml(t.currency)})` : ''}</th><td class="num grand">${escapeHtml(amount(t.monthly, t.currency, page.period))}<span class="per">${PER(page.period)}</span></td><td></td></tr>`).join('')}</tfoot></table>`
			: '<p class="lead">Nothing in this architecture has a list price yet.</p>';
		const top = total ? resourceTotals(estimate, total.currency).slice(0, 8) : [];
		const max = top[0]?.monthly ?? 0;
		const bars = top.length ? `<ol class="bars" aria-label="Top resources by cost">${top.map(r => {
			const label = `${r.address}: ${amount(r.monthly, total!.currency, page.period)}${PER(page.period)}`;
			const nice = resourceLabel(r.address, r.resourceType);
			return `<li data-tip="${escapeHtml(label)}"><button type="button" class="res" data-reveal="${escapeHtml(r.address)}" title="Show ${escapeHtml(r.address)} on the canvas"><b>${escapeHtml(nice.name)}</b><span>${escapeHtml(nice.kind)}</span></button><span class="track"><span class="fill" style="width:${Math.max(1, (r.monthly / max) * 100).toFixed(2)}%; background: var(--series-${categorySlot(r.category)})"></span></span><span class="num">${escapeHtml(amount(r.monthly, total!.currency, page.period))}</span></li>`;
		}).join('')}</ol>` : '';
		const unpricedCount = new Set(estimate.lines.filter(l => l.status === 'unpriced').map(l => l.address)).size;
		const usedCats = COST_CATEGORIES.filter(c => estimate.lines.some(l => l.category === c));
		const sources = [...new Set(estimate.lines.flatMap(l => l.price ? [`${l.price.source}${l.price.effectiveFrom ? `, effective ${l.price.effectiveFrom.slice(0, 10)}` : ''}`] : []))];
		const resourcesFree = estimate.resources - estimate.pricedResources - estimate.unpricedResources;
		const coverage = [
			{ cls: 'priced', n: estimate.pricedResources, label: 'priced' },
			{ cls: 'free', n: resourcesFree, label: 'free' },
			{ cls: 'unpriced', n: estimate.unpricedResources, label: 'not estimated' },
		];
		const headline = estimate.totals.length
			? estimate.totals.map(t => `<div class="hero-total"><span class="hero-amount">${escapeHtml(amount(t.monthly, t.currency, page.period))}</span><span class="per">${PER(page.period)}</span>${estimate.totals.length > 1 ? `<span class="pill">${escapeHtml(t.currency)}</span>` : ''}</div>`).join('')
			: '<div class="hero-total"><span class="hero-amount muted">No priced resources yet</span></div>';
		const truth = estimate.unpricedResources
			? `<p class="hero-note warn"><strong>At least this much.</strong> ${estimate.unpricedResources} resource${estimate.unpricedResources === 1 ? ' is' : 's are'} not in the total (usage-billed services or values CloudForge could not read), so the real cost is higher.</p>`
			: `<p class="hero-note">Every resource is priced or free at list price. Usage such as data transfer is not included.</p>`;
		const scopes = total ? scopeTotals(estimate, total.currency) : [];
		const scopeMax = Math.max(0, ...scopes.map(sc => sc.monthly));
		const scopePanel = scopes.length > 0 ? `<div class="panel scopes"><h2>By where it deploys</h2><p class="note">The same blocks as the Deployment Studio: resource group, VPC, project, module or provider account.</p><ul class="scope-list">${scopes.map(sc => `<li>
	<div class="scope-head">${scopeIcon(sc.kind)}<span class="scope-name" title="${escapeHtml(sc.label)}">${escapeHtml(sc.label)}</span><span class="num strong">${sc.monthly > 0 ? escapeHtml(amount(sc.monthly, total!.currency, page.period)) : '<span class="note">—</span>'}</span></div>
	<div class="scope-bar" role="img" aria-label="${escapeHtml(sc.byCategory.map(c => `${c.category} ${amount(c.monthly, total!.currency, page.period)}`).join(', ') || 'No priced cost')}" style="width:${scopeMax > 0 ? Math.max(sc.monthly > 0 ? 2 : 0, (sc.monthly / scopeMax) * 100).toFixed(2) : 0}%">${sc.byCategory.map(c => `<span style="flex:${c.monthly.toFixed(4)}; background: var(--series-${categorySlot(c.category)})" data-tip="${escapeHtml(`${c.category}: ${amount(c.monthly, total!.currency, page.period)}`)}"></span>`).join('')}</div>
	<div class="note">${sc.resources} resource${sc.resources === 1 ? '' : 's'}${sc.unpriced ? ` · <span class="warn-text">${sc.unpriced} not estimated</span>` : ''}</div>
</li>`).join('')}</ul></div>` : '';
		const services = total ? total.byService.slice(0, 10) : [];
		const svcName = (sv: { service: string; category: string }) => total!.byService.filter(o => o.service === sv.service).length > 1 ? `${sv.service} · ${sv.category}` : sv.service;
		const serviceMax = services[0]?.monthly ?? 0;
		const servicePanel = services.length ? `<div class="svc"><h2>By service</h2><ol class="bars svc-bars" aria-label="Cost by service">${services.map(sv => `<li data-tip="${escapeHtml(`${svcName(sv)}: ${amount(sv.monthly, total!.currency, page.period)}${PER(page.period)} (${Math.round((sv.monthly / total!.monthly) * 1000) / 10}%)`)}"><span class="addr" title="${escapeHtml(svcName(sv))}">${escapeHtml(svcName(sv))}</span><span class="track"><span class="fill" style="width:${Math.max(1, (sv.monthly / serviceMax) * 100).toFixed(2)}%; background: var(--series-${categorySlot(sv.category)})"></span></span><span class="num">${escapeHtml(amount(sv.monthly, total!.currency, page.period))}</span></li>`).join('')}</ol>${total!.byService.length > services.length ? `<p class="note">and ${total!.byService.length - services.length} more services in the line items</p>` : ''}</div>` : '';
		const check = reconcile(estimate);
		const reasons = unpricedReasons(estimate);
		const gaps = reasons.length ? `<div class="panel gaps" id="gaps"><h2>Not in the total</h2><p class="note">Shown so nothing is silently counted as zero. Set the value in the resource, or add usage, to price it.</p><ul class="gap-list">${reasons.map(r => `<li><div class="gap-reason">${escapeHtml(r.reason)}</div><div class="gap-items">${r.addresses.slice(0, 12).map(a => { const t = estimate.lines.find(l => l.address === a)?.resourceType ?? ''; const nice = resourceLabel(a, t); return `<button type="button" class="res chiplike" data-reveal="${escapeHtml(a)}" title="Show ${escapeHtml(a)} on the canvas"><b>${escapeHtml(nice.name)}</b><span>${escapeHtml(nice.kind)}</span></button>`; }).join('')}${r.addresses.length > 12 ? `<span class="note">and ${r.addresses.length - 12} more</span>` : ''}</div></li>`).join('')}</ul></div>` : '';
		body = `
<section class="hero panel" aria-label="Estimated total">
	<div class="hero-main"><h2>${page.period === 'hour' ? 'Known cost per hour' : 'Known monthly cost'}</h2>${headline}${fxBlock(estimate.totals, page)}${truth}</div>
	<div class="hero-side">
		<h2>Coverage</h2>
		<div class="coverage" role="img" aria-label="${escapeHtml(coverage.map(c => `${c.n} ${c.label}`).join(', '))}">${coverage.filter(c => c.n > 0).map(c => `<span class="cov-${c.cls}" style="flex:${c.n}"></span>`).join('')}</div>
		<ul class="cov-legend">${coverage.map(c => `<li><span class="cov-dot cov-${c.cls}"></span><b>${c.n}</b> ${c.label}</li>`).join('')}</ul>
		${total && page.period === 'month' ? `<p class="note">${escapeHtml(amount(total.monthly / HOURS_PER_MONTH, total.currency, 'month'))} an hour · ${escapeHtml(amount(total.monthly * 12, total.currency, 'month'))} a year at these rates</p>` : ''}
	</div>
</section>
${billingPanel(page, estimate)}
<section class="panel breakdown" aria-label="Cost breakdown">
	<div class="chart">${total ? donutSvg(total, page.period) : ''}<ul class="legend">${(total?.byCategory ?? []).map(c => `<li><span class="swatch" style="background: var(--series-${categorySlot(c.category)})"></span>${escapeHtml(c.category)}</li>`).join('')}</ul><p class="note">Inner ring: category. Outer ring: service. Hover a slice for its amount.</p></div>
	<div class="totals"><h2>By category</h2>${multi}${categories}
		${unpricedCount ? `<p class="note"><button type="button" class="link" data-show="unpriced">${unpricedCount} not estimated</button> · not in these totals</p>` : ''}</div>
	${servicePanel}
</section>
<section class="summary details">
	${scopePanel}
	${bars ? `<div class="panel"><h2>Top resources</h2>${bars}</div>` : ''}
	${gaps}
</section>
${estimate.sourceIssues.map(issue => `<p class="issue" role="note">${escapeHtml(issue)}</p>`).join('')}
${estimate.truncated ? '<p class="issue">The architecture is larger than the service returns values for; some resources are missing from this estimate.</p>' : ''}
<section class="panel items"><div class="items-head"><h2>Line items</h2>
<div class="filters"><input type="search" id="filter" placeholder="Filter by resource, SKU, region" aria-label="Filter line items">
<div class="chips" role="group" aria-label="Category">${usedCats.map(c => `<button type="button" class="chip" data-cat="${escapeHtml(c)}" aria-pressed="false"><span class="swatch" style="background: var(--series-${categorySlot(c)})"></span>${escapeHtml(c)}</button>`).join('')}<button type="button" class="chip" data-status="unpriced" aria-pressed="false">Not estimated</button></div></div></div>
<div class="table-wrap"><table class="lines"><thead><tr><th aria-label="Category"></th><th>Resource</th><th>SKU</th><th>Region</th><th class="num">Qty / mo</th><th class="num">Count</th><th class="num">List rate</th><th class="num">${page.period === 'hour' ? 'Per hour' : 'Per month'}</th></tr></thead>
<tbody>${estimate.lines.map(line => lineRow(line, page)).join('')}</tbody>
<tfoot>${check.map(c => `<tr class="recon"><th colspan="7" scope="row">Sum of all priced line items${check.length > 1 ? ` (${escapeHtml(c.currency)})` : ''} <span class="${c.matches ? 'ok-text' : 'warn-text'}">${c.matches ? '✓ matches the total above' : '⚠ does not match the total above'}</span></th><td class="num strong">${escapeHtml(amount(c.lines, c.currency, page.period))}</td></tr>`).join('')}</tfoot></table><p class="note" id="no-rows" hidden>No line items match.</p></div></section>
<footer class="sources"><p class="note"><strong>How this is calculated.</strong> List (pay-as-you-go) rates × the quantities in your Terraform: ${HOURS_PER_MONTH} hours a month for always-on resources, sizes and counts as written. Not included: discounts, reservations and savings plans, credits, taxes, support, data transfer and usage you have not stated. Usage-billed services are listed as not estimated, never as zero.</p>
${sources.length ? `<p class="note">Prices: ${escapeHtml(sources.join('; '))}. Looked up ${escapeHtml(new Date(estimate.createdAt).toLocaleString())}; cached for 24 hours.</p>` : ''}
<p class="note">${escapeHtml(COVERED_TYPES_NOTE)}</p></footer>`;
	}
	return `${head(nonce, cspSource, `
body { padding: 0 clamp(16px, 2.2vw, 40px) 24px; max-width: 2400px; margin: 0 auto; box-sizing: border-box; }
header.top { position: sticky; top: 0; z-index: 2; background: var(--vscode-editor-background); padding: 16px 0 12px; border-bottom: 1px solid var(--vscode-panel-border); display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; }
h1 { font-size: 18px; font-weight: 600; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 13px; font-weight: 600; margin: 0 0 8px; }
.sub { margin: 2px 0 0; color: var(--vscode-descriptionForeground); font-size: 12px; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.controls label { display: flex; align-items: center; gap: 6px; color: var(--vscode-descriptionForeground); font-size: 12px; }
select, input { color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 2px; padding: 3px 6px; }
.seg-toggle { display: inline-flex; border: 1px solid var(--vscode-panel-border); border-radius: 4px; overflow: hidden; }
.seg-toggle button { background: transparent; color: inherit; border: 0; padding: 4px 10px; cursor: pointer; }
.seg-toggle button[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.arch-tabs { flex-basis: 100%; display: flex; gap: 2px; overflow-x: auto; margin: 4px 0 -13px; scrollbar-width: thin; }
.arch-tab { display: inline-flex; align-items: center; gap: 8px; flex: none; max-width: 260px; padding: 7px 12px 8px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--vscode-descriptionForeground); cursor: pointer; border-radius: 6px 6px 0 0; }
.arch-tab:hover { color: var(--vscode-foreground); background: color-mix(in srgb, var(--vscode-foreground) 6%, transparent); }
.arch-tab[aria-selected="true"] { color: var(--vscode-foreground); border-bottom-color: #8B5CF6; background: color-mix(in srgb, #8B5CF6 12%, transparent); }
.arch-tab svg { width: 14px; height: 14px; fill: currentColor; opacity: .8; }
.tab-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.tab-amount, .tab-count { font-size: 11px; padding: 0 6px; border-radius: 9px; background: color-mix(in srgb, var(--vscode-foreground) 9%, transparent); white-space: nowrap; }
.tab-amount.muted { color: var(--vscode-descriptionForeground); }
.open-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #8B5CF6; margin-right: 6px; flex: none; }
.arch-list { list-style: none; margin: 0; padding: 0 16px 8px; display: grid; }
.arch-row { display: grid; grid-template-columns: minmax(180px, 1.3fr) minmax(80px, 1fr) minmax(170px, auto); gap: 16px; align-items: center; padding: 10px 0; border-top: 1px solid var(--vscode-panel-border); }
.arch-row:first-child { border-top: 0; }
.arch-open { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; text-align: left; font: inherit; }
.arch-open b { display: inline-flex; align-items: center; font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arch-open span { font-size: 12px; color: var(--vscode-descriptionForeground); }
.arch-open:hover b { color: var(--vscode-textLink-foreground); text-decoration: underline; }
.arch-fill { background: #8B5CF6; }
.arch-value { display: flex; align-items: baseline; justify-content: flex-end; gap: 8px; white-space: nowrap; }
.arch-value .share { width: 44px; text-align: right; }
.arch-list-panel { padding: 0; margin-top: 16px; }
.hero { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(260px, 1fr); gap: 24px; margin: 16px 0 0; align-items: start; }
.hero h2 { color: var(--vscode-descriptionForeground); font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
.hero-total { display: flex; align-items: baseline; gap: 6px; }
.usage-cell { margin-top: 2px; text-align: right; }
.usage-cell .usage { font-size: 11px; }
.billed .billed-figures { display: flex; flex-wrap: wrap; gap: 12px 28px; margin: 6px 0 8px; }
.billed .billed-figures > div { display: flex; flex-direction: column; gap: 2px; }
.billed .billed-figures .label { font-size: 11px; color: var(--vscode-descriptionForeground); }
.billed .billed-figures .value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.billed .billed-groups { width: auto; min-width: min(640px, 100%); border-collapse: collapse; margin-top: 4px; }
.billed .billed-groups td { padding: 3px 6px; border-bottom: 1px solid var(--vscode-panel-border); }
.billed .billed-groups tr.mine td:first-child { font-weight: 600; }
.hero-amount { font-size: 34px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.1; }
.fx-total { display: flex; align-items: baseline; gap: 4px; margin-top: 4px; color: var(--vscode-descriptionForeground); }
.fx-total .fx-amount { font-size: 20px; font-weight: 600; color: var(--vscode-foreground); }
.fx-total .approx { font-weight: 600; }
.note.fx .link { margin: 0 2px; }
.hero-amount.muted { font-size: 18px; color: var(--vscode-descriptionForeground); }
.hero-note { margin: 8px 0 0; max-width: 60ch; color: var(--vscode-descriptionForeground); }
.hero-note.warn { padding: 8px 10px; border-radius: 8px; border-left: 3px solid var(--vscode-editorWarning-foreground, #d29922); background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #d29922) 10%, transparent); color: var(--vscode-foreground); }
.coverage { display: flex; gap: 2px; height: 10px; border-radius: 5px; overflow: hidden; margin: 4px 0 8px; background: color-mix(in srgb, var(--vscode-foreground) 8%, transparent); }
.cov-priced { background: var(--vscode-charts-green, #3fb950); }
.cov-free { background: color-mix(in srgb, var(--vscode-foreground) 35%, transparent); }
.cov-unpriced { background: repeating-linear-gradient(135deg, var(--vscode-editorWarning-foreground, #d29922) 0 4px, color-mix(in srgb, var(--vscode-editorWarning-foreground, #d29922) 45%, transparent) 4px 7px); }
.cov-legend { list-style: none; margin: 0 0 6px; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; }
.cov-legend li { display: flex; align-items: center; gap: 6px; }
.cov-dot { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.summary.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); margin-top: 0; }
@media (max-width: 860px) { .hero, .summary.two { grid-template-columns: 1fr; } }
.scope-list, .gap-list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 12px; }
.scope-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.scope-icon { width: 15px; height: 15px; flex: none; fill: none; stroke: var(--vscode-descriptionForeground); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.scope-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.scope-bar { display: flex; gap: 2px; height: 8px; margin: 5px 0 3px; border-radius: 4px; overflow: hidden; min-width: 0; }
.scope-bar span { min-width: 2px; }
.gap-reason { font-size: 12px; margin-bottom: 6px; }
.gap-items { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.res { display: inline-flex; flex-direction: column; align-items: flex-start; min-width: 0; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; text-align: left; font: inherit; }
.res b { font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.res span { font-size: 11px; color: var(--vscode-descriptionForeground); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.res:hover b { color: var(--vscode-textLink-foreground); text-decoration: underline; }
.res.chiplike { padding: 4px 10px; border-radius: 8px; border: 1px solid var(--vscode-panel-border); }
.linkish { display: block; max-width: 100%; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; text-align: left; }
.linkish:hover { color: var(--vscode-textLink-foreground); text-decoration: underline; }
.warn-text { color: var(--vscode-editorWarning-foreground, #d29922); }
.breakdown { display: grid; grid-template-columns: clamp(240px, 30vw, 520px) minmax(260px, 1fr) minmax(280px, 1.2fr); gap: clamp(16px, 2vw, 36px); margin: 16px 0; align-items: start; }
.breakdown .svc h2, .breakdown .totals h2 { margin-top: 2px; }
.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 16px; margin: 16px 0; align-items: start; }
@media (max-width: 1100px) { .breakdown { grid-template-columns: clamp(220px, 38vw, 360px) minmax(0, 1fr); } .breakdown .svc { grid-column: 1 / -1; } }
@media (max-width: 640px) { .breakdown { grid-template-columns: 1fr; } }
.ok-text { color: var(--vscode-charts-green, #3fb950); font-weight: 400; margin-left: 8px; }
.recon th { font-weight: 600; color: var(--vscode-foreground) !important; position: static !important; }
.recon th .warn-text { font-weight: 400; margin-left: 8px; }
.recon th, .recon td { border-top: 2px solid var(--vscode-panel-border); padding: 10px 8px; }
.hero-amount { font-size: clamp(30px, 2.6vw, 48px) !important; }
.panel { padding: 16px; border-radius: 12px; background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background)); }
.cats { width: 100%; border-collapse: collapse; }
.cats th { text-align: left; font-weight: 400; padding: 6px 0; white-space: nowrap; }
.cats th .swatch { margin-right: 8px; vertical-align: -1px; }
.cats td { padding: 6px 0 6px 12px; }
.cats tbody tr + tr th, .cats tbody tr + tr td { border-top: 1px solid var(--vscode-panel-border); }
.cats td.num:not(.share) { font-size: 16px; font-weight: 600; }
.cats .share { color: var(--vscode-descriptionForeground); font-size: 12px; width: 48px; }
.cats tfoot th, .cats tfoot td { border-top: 2px solid var(--vscode-foreground); padding-top: 10px; font-weight: 600; }
.grand { font-size: 22px !important; }
.per { font-size: 12px; font-weight: 400; color: var(--vscode-descriptionForeground); margin-left: 2px; }
.num { text-align: right; white-space: nowrap; }
.chart { display: flex; flex-direction: column; align-items: center; min-width: 0; }
.donut { width: 100%; height: auto; max-width: 520px; aspect-ratio: 1; }
.donut path { stroke: var(--vscode-sideBar-background, var(--vscode-editorWidget-background)); stroke-width: 1; cursor: default; }
.donut path:hover, .donut path:focus { fill-opacity: 1; filter: brightness(1.08); outline: none; }
.donut-total { font-weight: 600; fill: var(--vscode-foreground); }
.donut-sub { font-size: 9px; fill: var(--vscode-descriptionForeground); }
.legend { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 4px 12px; justify-content: center; font-size: 12px; }
.legend li { display: flex; align-items: center; gap: 6px; }
.bars { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.bars li { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(60px, 1fr) 96px; gap: 12px; align-items: center; }
.track { height: 8px; background: color-mix(in srgb, var(--vscode-foreground) 8%, transparent); border-radius: 4px; overflow: hidden; }
.fill { display: block; height: 100%; border-radius: 0 4px 4px 0; }
.addr { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.items { margin-top: 16px; padding: 0; }
.items-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 16px 16px 8px; }
.items-head h2 { margin: 0; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.filters input { width: 220px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 12px; border: 1px solid var(--vscode-panel-border); background: transparent; color: inherit; cursor: pointer; font-size: 12px; }
.chip[aria-pressed="true"] { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); border-color: var(--vscode-focusBorder); }
.table-wrap { overflow-x: auto; padding: 0 0 8px; }
.lines { width: 100%; border-collapse: collapse; font-size: 12px; }
.lines th { text-align: left; font-weight: 600; color: var(--vscode-descriptionForeground); padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); position: sticky; top: 0; background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background)); }
.lines th.num { text-align: right; }
.lines td { padding: 8px; border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border) 60%, transparent); vertical-align: top; }
.lines td:first-child { padding-right: 0; width: 10px; } .lines td:first-child .swatch { margin-top: 4px; }
.lines td:nth-child(2) { max-width: 360px; }
.lines tr:hover td { background: var(--vscode-list-hoverBackground); }
.strong { font-weight: 600; font-size: 13px; }
.why summary { cursor: pointer; color: var(--vscode-textLink-foreground); font-size: 11px; margin-top: 2px; }
.why ul { margin: 4px 0 0 16px; padding: 0; color: var(--vscode-descriptionForeground); }
.link { background: none; border: 0; padding: 0; color: var(--vscode-textLink-foreground); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.lead { margin: 8px 0; }
.sources { margin-top: 16px; }
.skeleton { display: grid; grid-template-columns: clamp(240px, 30vw, 520px) 1fr 1.2fr; gap: 16px; margin: 16px 0; }
.skeleton div { height: 220px; border-radius: 12px; background: color-mix(in srgb, var(--vscode-foreground) 6%, transparent); }
#tip { position: fixed; pointer-events: none; z-index: 5; padding: 4px 8px; border-radius: 4px; font-size: 12px; background: var(--vscode-editorHoverWidget-background); color: var(--vscode-editorHoverWidget-foreground, var(--vscode-foreground)); border: 1px solid var(--vscode-editorHoverWidget-border); box-shadow: 0 2px 8px rgba(0,0,0,.24); }
`)}<body>
<header class="top"><div><h1>Cost estimate${page.selected === '*' ? ' · All architectures' : estimate ? ` · ${escapeHtml(estimate.architectureName)}` : ''}</h1><p class="sub">List prices for each resource's region and SKU. An estimate, not a bill.${page.state === 'loading' && estimate ? ' <span class="spinner" aria-hidden="true"></span>Refreshing…' : ''}</p></div>${controls}${architectureTabs(page)}</header>
<main>${body}</main>
<div id="tip" role="tooltip" hidden></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', e => {
	const a = e.target.closest('[data-action]'); if (a && !a.disabled) { vscode.postMessage({ type: a.dataset.action }); return; }
	const arch = e.target.closest('[data-arch]'); if (arch) { vscode.postMessage({ type: 'selectArchitecture', value: arch.dataset.arch }); return; }
	const u = e.target.closest('[data-usage]'); if (u) { vscode.postMessage({ type: 'setUsage', value: { address: u.dataset.usage, key: u.dataset.usageKey } }); return; }
	const r = e.target.closest('[data-reveal]'); if (r) { vscode.postMessage({ type: 'reveal', value: r.dataset.reveal }); return; }
	const p = e.target.closest('[data-period]'); if (p) { vscode.postMessage({ type: 'period', value: p.dataset.period }); return; }
	const chip = e.target.closest('.chip'); if (chip) { chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true')); applyFilter(); return; }
	const show = e.target.closest('[data-show]'); if (show) { document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.status === 'unpriced'))); applyFilter(); document.querySelector('.items').scrollIntoView({ behavior: 'smooth' }); return; }
});
const currency = document.getElementById('currency'); if (currency) { currency.addEventListener('change', () => vscode.postMessage({ type: 'currency', value: currency.value })); }
const region = document.getElementById('awsRegion'); if (region) { region.addEventListener('change', () => vscode.postMessage({ type: 'awsRegion', value: region.value.trim() })); }
const filter = document.getElementById('filter');
function applyFilter() {
	const q = (filter && filter.value || '').trim().toLowerCase();
	const cats = [...document.querySelectorAll('.chip[data-cat][aria-pressed="true"]')].map(c => c.dataset.cat);
	const unpricedOnly = !!document.querySelector('.chip[data-status="unpriced"][aria-pressed="true"]');
	let shown = 0;
	document.querySelectorAll('.lines tbody tr').forEach(tr => { const ok = (!q || tr.dataset.search.includes(q)) && (!cats.length || cats.includes(tr.dataset.cat)) && (!unpricedOnly || tr.dataset.status === 'unpriced'); tr.hidden = !ok; if (ok) { shown++; } });
	const none = document.getElementById('no-rows'); if (none) { none.hidden = shown > 0; }
}
if (filter) { filter.addEventListener('input', applyFilter); }
const tip = document.getElementById('tip');
document.addEventListener('pointermove', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const x = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8); tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
document.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t) { const r = t.getBoundingClientRect(); tip.textContent = t.dataset.tip; tip.hidden = false; tip.style.left = r.left + 'px'; tip.style.top = (r.bottom + 6) + 'px'; } });
document.addEventListener('focusout', () => { tip.hidden = true; });
</script></body></html>`;
}
