/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * FinOps center model: the architecture-cost estimate (CF-FINOPS-GRAPH-001, Estimate mode only).
 * An estimate is list (catalogue) price × an explicit quantity. Nothing here is billed cost, and a
 * component without a price or quantity stays visible as unpriced, never as zero. Totals are kept
 * per currency and never converted. Amounts are numbers for arithmetic; the catalogue rate is kept
 * as the decimal string the provider sent so the line item can show exactly what was used.
 */

export type Cloud = 'azure' | 'aws' | 'google';

/** Fixed order: it is also the categorical colour order of the dashboard charts. */
export const COST_CATEGORIES = ['Compute', 'Containers', 'Database', 'Networking', 'Storage', 'Security', 'Monitoring', 'Other'] as const;
export type CostCategory = typeof COST_CATEGORIES[number];

export const HOURS_PER_MONTH = 730;

export type PriceUnit = 'hour' | 'month' | 'GB-month' | 'GB';

export type PriceRef =
	| { readonly cloud: 'azure'; readonly serviceName: string; readonly region: string; readonly eq: Readonly<Record<string, string>>; readonly unitOfMeasure: string; readonly os?: 'linux' | 'windows' }
	| { readonly cloud: 'aws'; readonly serviceCode: string; readonly region: string; readonly filters: Readonly<Record<string, string>>; readonly unit: string; readonly descriptionIncludes?: string }
	| { readonly cloud: 'google'; readonly serviceId: string; readonly region: string; readonly descriptionPrefix: string; readonly usageUnit: string };

/** One priced part of a resource (a VM's compute, its OS disk, an AKS node pool). */
export interface ComponentSpec {
	readonly label: string;
	readonly category: CostCategory;
	/** Service name shown in the breakdown (`Virtual Machines`, `Managed Disks`, `EC2`). */
	readonly service: string;
	/** What the price is for, as a person reads it (`Standard_D2s_v5 · Linux`). */
	readonly sku: string;
	readonly unit: PriceUnit;
	readonly price?: PriceRef;
	/** Units per month for one instance (730 hours, 128 GB…), or undefined when unknown. */
	readonly quantity?: number;
	/** Multiplier for the component (resource count × node count…), or undefined when unknown. */
	readonly multiplier?: number;
	/** Assumptions behind the quantity, shown and exported with the line. */
	readonly assumptions: readonly string[];
	/** Free by the provider's price list (a VNet, a resource group). */
	readonly free?: true;
	/** Why it cannot be estimated, when it cannot. */
	readonly unpricedReason?: string;
	/** A usage amount the person can enter in the FinOps dashboard to price this part. */
	readonly usage?: UsageMetric;
}

/** A usage quantity CloudForge cannot read from Terraform, entered per resource in the dashboard. */
export interface UsageMetric {
	readonly key: string;
	/** What to enter, as a person reads it (`GB stored`). */
	readonly label: string;
	/** The amount entered, when there is one. */
	readonly value?: number;
}

export interface ResolvedPrice {
	/** Rate per `unit`, decimal string as the catalogue gave it. */
	readonly rate: string;
	readonly currency: string;
	readonly source: string;
	readonly effectiveFrom?: string;
	readonly retrievedAt: string;
	/** The provider's own SKU/meter label for traceability. */
	readonly meter?: string;
}

export type LineStatus = 'priced' | 'free' | 'unpriced';

export interface CostLine {
	readonly address: string;
	readonly resourceType: string;
	readonly cloud: Cloud | 'other';
	readonly region?: string;
	readonly regionAssumed: boolean;
	readonly component: string;
	readonly category: CostCategory;
	readonly service: string;
	readonly sku: string;
	readonly unit: PriceUnit;
	readonly quantity?: number;
	readonly multiplier?: number;
	readonly status: LineStatus;
	readonly monthly?: number;
	readonly price?: ResolvedPrice;
	readonly assumptions: readonly string[];
	readonly reason?: string;
	/** Where Terraform deploys the resource (resource group, VPC, project, module or provider). */
	readonly scope?: { readonly key: string; readonly label: string; readonly kind: string };
	/** The usage amount this line is priced from, or can be priced from once entered. */
	readonly usage?: UsageMetric;
}

export interface CurrencyTotal {
	readonly currency: string;
	readonly monthly: number;
	readonly byCategory: readonly { readonly category: CostCategory; readonly monthly: number }[];
	readonly byService: readonly { readonly service: string; readonly category: CostCategory; readonly monthly: number }[];
}

export interface CostEstimate {
	readonly architectureName: string;
	readonly sourceRevision: string;
	readonly createdAt: string;
	readonly lines: readonly CostLine[];
	readonly totals: readonly CurrencyTotal[];
	readonly resources: number;
	readonly pricedResources: number;
	readonly unpricedResources: number;
	/** Price sources that failed, with the reason (`AWS Price List: sign in with the AWS CLI`). */
	readonly sourceIssues: readonly string[];
	/** The service returned fewer resource values than the graph shows. */
	readonly truncated: boolean;
}

/** Rounds to a cent for display; the estimate keeps full precision. */
export function money(amount: number, currency: string, digits = 2): string {
	try {
		// Whole-unit currencies (JPY, KRW) keep their own minor digits; hourly rates (digits > 2) still show more.
		const minor = new Intl.NumberFormat('en-GB', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
		const places = digits > 2 ? Math.max(digits, minor) : minor;
		return new Intl.NumberFormat('en-GB', { style: 'currency', currency, minimumFractionDigits: places, maximumFractionDigits: places }).format(amount);
	} catch {
		return `${amount.toFixed(digits)} ${currency}`;
	}
}

export function monthlyOf(spec: ComponentSpec, rate: number): number | undefined {
	if (spec.quantity === undefined || spec.multiplier === undefined || !Number.isFinite(rate) || rate < 0) {
		return undefined;
	}
	return rate * spec.quantity * spec.multiplier;
}

export interface LineInput {
	readonly address: string;
	readonly resourceType: string;
	readonly cloud: Cloud | 'other';
	readonly region?: string;
	readonly regionAssumed: boolean;
	readonly spec: ComponentSpec;
	readonly price?: ResolvedPrice;
	readonly priceIssue?: string;
	readonly scope?: CostLine['scope'];
}

export function toLine(input: LineInput): CostLine {
	const { spec } = input;
	const base = {
		address: input.address, resourceType: input.resourceType, cloud: input.cloud,
		...(input.region ? { region: input.region } : {}), regionAssumed: input.regionAssumed,
		component: spec.label, category: spec.category, service: spec.service, sku: spec.sku, unit: spec.unit,
		...(spec.quantity !== undefined ? { quantity: spec.quantity } : {}),
		...(spec.multiplier !== undefined ? { multiplier: spec.multiplier } : {}),
		assumptions: spec.assumptions,
		...(input.scope ? { scope: input.scope } : {}),
		...(spec.usage ? { usage: spec.usage } : {}),
	};
	if (spec.free) {
		return { ...base, status: 'free' };
	}
	if (spec.unpricedReason) {
		return { ...base, status: 'unpriced', reason: spec.unpricedReason };
	}
	if (!input.price) {
		return { ...base, status: 'unpriced', reason: input.priceIssue ?? 'No list price matched this SKU and region.' };
	}
	const monthly = monthlyOf(spec, Number(input.price.rate));
	if (monthly === undefined) {
		return { ...base, status: 'unpriced', price: input.price, reason: spec.multiplier === undefined ? 'The count is not a literal (count, for_each or autoscale); set it to estimate.' : 'The quantity is unknown.' };
	}
	return { ...base, status: 'priced', price: input.price, monthly };
}

export function totalsOf(lines: readonly CostLine[]): CurrencyTotal[] {
	const byCurrency = new Map<string, { monthly: number; categories: Map<CostCategory, number>; services: Map<string, { service: string; category: CostCategory; monthly: number }> }>();
	for (const line of lines) {
		if (line.status !== 'priced' || line.monthly === undefined || !line.price) { continue; }
		const entry = byCurrency.get(line.price.currency) ?? { monthly: 0, categories: new Map(), services: new Map() };
		entry.monthly += line.monthly;
		entry.categories.set(line.category, (entry.categories.get(line.category) ?? 0) + line.monthly);
		// Keyed by category too: AKS node pools bill as "Virtual Machines" under Containers, and must
		// not merge with Compute VMs, or the outer donut ring would overrun its category.
		const key = `${line.category}\u0000${line.service}`;
		const service = entry.services.get(key) ?? { service: line.service, category: line.category, monthly: 0 };
		service.monthly += line.monthly;
		entry.services.set(key, service);
		byCurrency.set(line.price.currency, entry);
	}
	return [...byCurrency.entries()]
		.sort((a, b) => b[1].monthly - a[1].monthly)
		.map(([currency, entry]) => ({
			currency,
			monthly: entry.monthly,
			// Largest first, so the donut, the table and the legend read in the same order.
			byCategory: COST_CATEGORIES.filter(category => entry.categories.has(category)).map(category => ({ category, monthly: entry.categories.get(category)! })).sort((a, b) => b.monthly - a.monthly),
			byService: [...entry.services.values()].map(value => ({ ...value })).sort((a, b) => b.monthly - a.monthly),
		}));
}

export function buildEstimate(architectureName: string, sourceRevision: string, lines: readonly CostLine[], sourceIssues: readonly string[], truncated: boolean, now: Date): CostEstimate {
	const resources = new Map<string, LineStatus[]>();
	for (const line of lines) {
		resources.set(line.address, [...(resources.get(line.address) ?? []), line.status]);
	}
	let priced = 0, unpriced = 0;
	for (const statuses of resources.values()) {
		if (statuses.includes('unpriced')) { unpriced++; } else if (statuses.includes('priced')) { priced++; }
	}
	return {
		architectureName, sourceRevision, createdAt: now.toISOString(), lines,
		totals: totalsOf(lines), resources: resources.size, pricedResources: priced, unpricedResources: unpriced,
		sourceIssues: [...new Set(sourceIssues)], truncated,
	};
}

/** One priced resource for the inspector. Free and unpriced resources are left off, and currencies are not mixed. */
export function costBadges(estimate: CostEstimate, currency: string): { readonly address: string; readonly label: string }[] {
	return resourceTotals(estimate, currency).slice(0, 500).map(entry => ({
		address: entry.address,
		label: money(entry.monthly, currency) + '/mo',
	}));
}

/** Per-resource monthly totals in one currency, largest first (the "top costs" list and bar chart). */
export function resourceTotals(estimate: CostEstimate, currency: string): { address: string; resourceType: string; category: CostCategory; monthly: number; unpriced: boolean }[] {
	const map = new Map<string, { address: string; resourceType: string; category: CostCategory; monthly: number; unpriced: boolean }>();
	for (const line of estimate.lines) {
		const entry = map.get(line.address) ?? { address: line.address, resourceType: line.resourceType, category: line.category, monthly: 0, unpriced: false };
		if (line.status === 'priced' && line.price?.currency === currency && line.monthly !== undefined) { entry.monthly += line.monthly; }
		if (line.status === 'unpriced') { entry.unpriced = true; }
		map.set(line.address, entry);
	}
	return [...map.values()].filter(entry => entry.monthly > 0).sort((a, b) => b.monthly - a.monthly);
}

function csvCell(value: string | number | undefined): string {
	if (value === undefined) { return ''; }
	const text = String(value);
	// Leading =, +, - or @ would run as a formula in a spreadsheet.
	const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
	return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function estimateCsv(estimate: CostEstimate): string {
	const header = ['Resource', 'Type', 'Cloud', 'Region', 'Component', 'Category', 'Service', 'SKU', 'Status', 'Unit', 'Quantity per month', 'Count', 'Rate', 'Currency', 'Monthly', 'Source', 'Effective from', 'Assumptions', 'Reason'];
	const rows = estimate.lines.map(line => [
		line.address, line.resourceType, line.cloud, line.region ? `${line.region}${line.regionAssumed ? ' (assumed)' : ''}` : '', line.component, line.category, line.service, line.sku, line.status,
		line.unit, line.quantity, line.multiplier, line.price?.rate, line.price?.currency, line.monthly !== undefined ? line.monthly.toFixed(2) : undefined,
		line.price?.source, line.price?.effectiveFrom, line.assumptions.join('; '), line.reason,
	].map(csvCell).join(','));
	return [`# CloudForge cost estimate for ${csvCell(estimate.architectureName)}: list prices x stated quantities, not a bill. Created ${estimate.createdAt}.`, header.join(','), ...rows].join('\n') + '\n';
}

export interface ScopeTotal {
	readonly key: string;
	readonly label: string;
	readonly kind: string;
	/** Priced amount in the chosen currency. */
	readonly monthly: number;
	readonly resources: number;
	/** Resources in the scope with at least one part that could not be estimated. */
	readonly unpriced: number;
	readonly byCategory: readonly { readonly category: CostCategory; readonly monthly: number }[];
}

/**
 * Cost per deploy scope in one currency, largest first. A scope whose resources are all free or
 * unpriced still appears (with 0 priced and its unpriced count), so it is never hidden.
 */
export function scopeTotals(estimate: CostEstimate, currency: string): ScopeTotal[] {
	const map = new Map<string, { key: string; label: string; kind: string; monthly: number; resources: Set<string>; unpriced: Set<string>; categories: Map<CostCategory, number> }>();
	for (const line of estimate.lines) {
		const scope = line.scope ?? { key: 'unknown', label: 'Not placed', kind: 'provider' };
		const entry = map.get(scope.key) ?? { ...scope, monthly: 0, resources: new Set<string>(), unpriced: new Set<string>(), categories: new Map<CostCategory, number>() };
		entry.resources.add(line.address);
		if (line.status === 'unpriced') { entry.unpriced.add(line.address); }
		if (line.status === 'priced' && line.monthly !== undefined && line.price?.currency === currency) {
			entry.monthly += line.monthly;
			entry.categories.set(line.category, (entry.categories.get(line.category) ?? 0) + line.monthly);
		}
		map.set(scope.key, entry);
	}
	return [...map.values()]
		.map(e => ({ key: e.key, label: e.label, kind: e.kind, monthly: e.monthly, resources: e.resources.size, unpriced: e.unpriced.size, byCategory: COST_CATEGORIES.filter(c => e.categories.has(c)).map(category => ({ category, monthly: e.categories.get(category)! })) }))
		.sort((a, b) => b.monthly - a.monthly || b.resources - a.resources || a.label.localeCompare(b.label));
}

/** Why resources were not estimated, grouped by reason, so the gap is visible and explained. */
export function unpricedReasons(estimate: CostEstimate): { reason: string; addresses: string[] }[] {
	const map = new Map<string, Set<string>>();
	for (const line of estimate.lines) {
		if (line.status !== 'unpriced') { continue; }
		const reason = line.reason ?? 'Not estimated.';
		map.set(reason, (map.get(reason) ?? new Set()).add(line.address));
	}
	return [...map.entries()].map(([reason, set]) => ({ reason, addresses: [...set] })).sort((a, b) => b.addresses.length - a.addresses.length);
}

/** Per-resource cost in one currency for other views (Deployment Studio, canvas). */
export interface ResourceCost {
	readonly monthly?: number;
	readonly currency?: string;
	/** True when some part of the resource could not be estimated, so `monthly` is a lower bound. */
	readonly partial: boolean;
	readonly free: boolean;
}

export function costByAddress(estimate: CostEstimate, currency: string): Map<string, ResourceCost> {
	const out = new Map<string, { monthly?: number; currency?: string; partial: boolean; free: boolean }>();
	for (const line of estimate.lines) {
		const entry = out.get(line.address) ?? { partial: false, free: true };
		if (line.status !== 'free') { entry.free = false; }
		if (line.status === 'unpriced') { entry.partial = true; }
		if (line.status === 'priced' && line.monthly !== undefined && line.price) {
			// Currencies are never mixed: a part priced in another currency makes the total partial.
			if (line.price.currency === currency) { entry.monthly = (entry.monthly ?? 0) + line.monthly; entry.currency = currency; } else { entry.partial = true; }
		}
		out.set(line.address, entry);
	}
	return out;
}

// ---- Project overview (architecture switcher) -------------------------------------------------

export interface ArchitectureCost {
	readonly architectureId: string;
	readonly name: string;
	/** The architecture open on the canvas. */
	readonly open: boolean;
	readonly estimate?: CostEstimate;
	/** Why there is no estimate (not built yet, still loading, or an error message). */
	readonly status: 'ready' | 'pending' | 'loading' | 'error';
	readonly message?: string;
}

export interface ProjectOverview {
	/** Known monthly cost per currency across the estimated architectures; currencies are never added together. */
	readonly totals: readonly { readonly currency: string; readonly monthly: number }[];
	readonly architectures: number;
	readonly estimated: number;
	readonly resources: number;
	readonly pricedResources: number;
	readonly unpricedResources: number;
	/** Architectures in the chosen currency, most expensive first; ones without that currency follow. */
	readonly rows: readonly (ArchitectureCost & { readonly monthly?: number; readonly otherCurrencies: readonly string[]; readonly topCategory?: CostCategory })[];
}

export function projectOverview(items: readonly ArchitectureCost[], currency: string): ProjectOverview {
	const sums = new Map<string, number>();
	let resources = 0, priced = 0, unpriced = 0, estimated = 0;
	const rows = items.map(item => {
		const estimate = item.status === 'ready' ? item.estimate : undefined;
		if (!estimate) { return { ...item, otherCurrencies: [] as string[] }; }
		estimated++;
		resources += estimate.resources;
		priced += estimate.pricedResources;
		unpriced += estimate.unpricedResources;
		for (const total of estimate.totals) { sums.set(total.currency, (sums.get(total.currency) ?? 0) + total.monthly); }
		const mine = estimate.totals.find(total => total.currency === currency);
		const top = mine?.byCategory.slice().sort((a, b) => b.monthly - a.monthly)[0];
		return {
			...item,
			...(mine ? { monthly: mine.monthly } : {}),
			otherCurrencies: estimate.totals.filter(total => total.currency !== currency).map(total => total.currency),
			...(top && top.monthly > 0 ? { topCategory: top.category } : {}),
		};
	});
	rows.sort((a, b) => (b.monthly ?? -1) - (a.monthly ?? -1) || a.name.localeCompare(b.name));
	const totals = [...sums.entries()].map(([c, monthly]) => ({ currency: c, monthly })).sort((a, b) => (a.currency === currency ? -1 : b.currency === currency ? 1 : a.currency.localeCompare(b.currency)));
	return { totals, architectures: items.length, estimated, resources, pricedResources: priced, unpricedResources: unpriced, rows };
}
