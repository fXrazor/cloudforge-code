/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Observed (billed) cost from Azure Cost Management: month-to-date actual cost of the project's
 * linked subscription, by resource group. Read only, on request, with the person's Azure CLI
 * sign-in; nothing is written anywhere and the figures stay in memory. It is matched to an
 * architecture only by the resource group names its files give literally, and it says so: a
 * group can hold resources this architecture does not deploy.
 */

import type { CostInput } from './inputs.ts';

export const COST_MANAGEMENT_API_VERSION = '2023-11-01';
export const COST_MANAGEMENT_SOURCE = 'Azure Cost Management · actual cost, month to date';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function costQueryUrl(subscriptionId: string): string | undefined {
	return GUID.test(subscriptionId) ? `https://management.azure.com/subscriptions/${subscriptionId.toLowerCase()}/providers/Microsoft.CostManagement/query?api-version=${COST_MANAGEMENT_API_VERSION}` : undefined;
}

/** Only follows paging links back to the same Cost Management endpoint. */
export function isCostQueryNextLink(link: unknown, subscriptionId: string): link is string {
	if (typeof link !== 'string' || link.length > 4096) { return false; }
	try {
		const url = new URL(link);
		return url.protocol === 'https:' && url.hostname === 'management.azure.com' && url.pathname.toLowerCase() === `/subscriptions/${subscriptionId.toLowerCase()}/providers/microsoft.costmanagement/query`;
	} catch { return false; }
}

/**
 * Month-to-date actual cost by resource group. `Cost` is the column on Microsoft Customer
 * Agreement and EA subscriptions; older pay-as-you-go ones call it `PreTaxCost`.
 */
export function costQueryBody(costColumn: 'Cost' | 'PreTaxCost'): string {
	return JSON.stringify({
		type: 'ActualCost', timeframe: 'MonthToDate',
		dataset: { granularity: 'None', aggregation: { totalCost: { name: costColumn, function: 'Sum' } }, grouping: [{ type: 'Dimension', name: 'ResourceGroupName' }] },
	});
}

export interface BilledRow { readonly resourceGroup: string; readonly cost: number; readonly currency: string }

/** Reads a query result page; undefined when it is not one. */
export function parseCostQuery(json: unknown): { readonly rows: readonly BilledRow[]; readonly nextLink?: string } | undefined {
	const props = json && typeof json === 'object' ? (json as { properties?: unknown }).properties : undefined;
	if (!props || typeof props !== 'object') { return undefined; }
	const { columns, rows, nextLink } = props as { columns?: unknown; rows?: unknown; nextLink?: unknown };
	if (!Array.isArray(columns) || !Array.isArray(rows)) { return undefined; }
	const names = columns.map(c => c && typeof c === 'object' && typeof (c as { name?: unknown }).name === 'string' ? (c as { name: string }).name.toLowerCase() : '');
	const costAt = names.findIndex(n => n === 'cost' || n === 'pretaxcost' || n === 'totalcost' || n === 'costinbillingcurrency');
	const groupAt = names.findIndex(n => n === 'resourcegroupname' || n === 'resourcegroup');
	const currencyAt = names.findIndex(n => n === 'currency' || n === 'billingcurrency');
	if (costAt < 0 || groupAt < 0 || currencyAt < 0) { return undefined; }
	const out: BilledRow[] = [];
	for (const row of rows.slice(0, 10_000)) {
		if (!Array.isArray(row)) { continue; }
		const cost = row[costAt], group = row[groupAt], currency = row[currencyAt];
		if (typeof cost !== 'number' || !Number.isFinite(cost) || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) { continue; }
		out.push({ resourceGroup: typeof group === 'string' ? group.slice(0, 90) : '', cost, currency });
	}
	return { rows: out, ...(typeof nextLink === 'string' && nextLink ? { nextLink } : {}) };
}

/** Resource group names an architecture's files give literally (lower-case, as Azure compares them). */
export function azureResourceGroupNames(inputs: readonly CostInput[]): string[] {
	const names = new Set<string>();
	for (const input of inputs) {
		const name = input.type === 'azurerm_resource_group' ? input.values.get('name') : input.cloud === 'azure' ? input.values.get('resource_group_name') : undefined;
		if (typeof name === 'string' && name.trim()) { names.add(name.trim().toLowerCase()); }
	}
	return [...names].sort();
}

export interface BilledGroup { readonly resourceGroup: string; readonly cost: number; readonly currency: string; readonly inArchitecture: boolean }

export interface BilledSummary {
	readonly subscription: readonly { readonly currency: string; readonly cost: number }[];
	/** Month-to-date cost of the groups this architecture names, per currency. */
	readonly architecture: readonly { readonly currency: string; readonly cost: number }[];
	readonly groups: readonly BilledGroup[];
	/** Groups the architecture names that have no cost this month (new, empty or not deployed). */
	readonly notBilled: readonly string[];
	/** Whether the architecture names any group literally (otherwise nothing can be matched). */
	readonly matchable: boolean;
}

export function summariseBilling(rows: readonly BilledRow[], groupNames: readonly string[]): BilledSummary {
	const wanted = new Set(groupNames.map(n => n.toLowerCase()));
	const byKey = new Map<string, { resourceGroup: string; cost: number; currency: string }>();
	for (const row of rows) {
		const key = `${row.resourceGroup.toLowerCase()}|${row.currency}`;
		const entry = byKey.get(key) ?? { resourceGroup: row.resourceGroup.toLowerCase() || '(no resource group)', cost: 0, currency: row.currency };
		entry.cost += row.cost;
		byKey.set(key, entry);
	}
	const groups: BilledGroup[] = [...byKey.values()].map(g => ({ ...g, inArchitecture: wanted.has(g.resourceGroup) })).sort((a, b) => Number(b.inArchitecture) - Number(a.inArchitecture) || b.cost - a.cost);
	const sum = (list: readonly BilledGroup[]) => {
		const totals = new Map<string, number>();
		for (const g of list) { totals.set(g.currency, (totals.get(g.currency) ?? 0) + g.cost); }
		return [...totals].map(([currency, cost]) => ({ currency, cost })).sort((a, b) => b.cost - a.cost);
	};
	const billedNames = new Set(groups.filter(g => g.inArchitecture).map(g => g.resourceGroup));
	return {
		subscription: sum(groups),
		architecture: sum(groups.filter(g => g.inArchitecture)),
		groups,
		notBilled: [...wanted].filter(n => !billedNames.has(n)).sort(),
		matchable: wanted.size > 0,
	};
}

/** The share of a monthly estimate that falls in the month so far (for a like-for-like comparison). */
export function monthToDateShare(now: Date): { readonly share: number; readonly days: number; readonly daysInMonth: number } {
	const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
	const elapsed = (now.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) / 86_400_000;
	return { share: Math.min(1, Math.max(0, elapsed / daysInMonth)), days: Math.floor(elapsed), daysInMonth };
}
