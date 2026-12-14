/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Exports priced lines as `estimate` records of the approved cost-data contract
 * (studio/src/costData.ts, Codex's cost-data-contracts module). Studio's test runs these records
 * through `parseCostRecord`, so the export cannot drift from the contract.
 */

import type { CostEstimate, CostLine } from './model.ts';

const CATALOGUE: Readonly<Record<string, string>> = { azure: 'azure-retail-prices', aws: 'aws-price-list', google: 'gcp-billing-catalog' };

/** Contract decimal: no exponent, no trailing zeros, cent precision is enough for an estimate. */
export function contractDecimal(value: number): string {
	const fixed = Math.max(0, value).toFixed(6).replace(/\.?0+$/, '');
	return fixed === '' || fixed === '-0' ? '0' : fixed;
}

/** Contract identifier: `[A-Za-z0-9][A-Za-z0-9._-]*`, ≤128, no `..`, no 12-digit run. */
export function contractId(value: string): string | undefined {
	const id = value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[^A-Za-z0-9]+/, '').replace(/\.{2,}/g, '.').slice(0, 128).replace(/[-.]+$/, '');
	return id && !/\d{12}/.test(id) ? id : undefined;
}

function monthPeriod(createdAt: string): { granularity: 'month'; startDate: string; endDateExclusive: string } {
	const date = new Date(createdAt);
	const y = date.getUTCFullYear();
	const m = date.getUTCMonth();
	const pad = (n: number) => String(n).padStart(2, '0');
	const next = m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 };
	return { granularity: 'month', startDate: `${y}-${pad(m + 1)}-01`, endDateExclusive: `${next.y}-${pad(next.m + 1)}-01` };
}

export function estimateRecords(estimate: CostEstimate): unknown[] {
	const period = monthPeriod(estimate.createdAt);
	const records: unknown[] = [];
	for (const line of estimate.lines) {
		const record = lineRecord(line, period, estimate.createdAt);
		if (record) { records.push(record); }
	}
	return records.slice(0, 256);
}

function lineRecord(line: CostLine, period: ReturnType<typeof monthPeriod>, createdAt: string): unknown | undefined {
	if (line.status !== 'priced' || line.monthly === undefined || !line.price || line.cloud === 'other') { return undefined; }
	const serviceId = contractId(line.service);
	const skuId = contractId(line.sku);
	const region = line.region ? contractId(line.region) : undefined;
	if (!serviceId || !skuId) { return undefined; }
	const resourceId = contractId(line.address);
	const ageMs = Date.parse(createdAt) - Date.parse(line.price.retrievedAt);
	const assumptions = [
		...(line.quantity !== undefined ? [{ name: line.unit === 'hour' ? 'hours-per-month' : line.unit === 'GB-month' || line.unit === 'GB' ? 'gigabytes' : 'units-per-month', value: contractDecimal(line.quantity), unit: { status: 'canonical', id: line.unit === 'hour' ? 'hour' : line.unit === 'GB-month' || line.unit === 'GB' ? 'gigabyte' : 'month' }, origin: 'approved-default' }] : []),
		...(line.multiplier !== undefined ? [{ name: 'instance-count', value: contractDecimal(line.multiplier), unit: { status: 'canonical', id: 'count' }, origin: 'user' }] : []),
	];
	return {
		kind: 'estimate',
		amount: { value: contractDecimal(line.monthly), currency: line.price.currency },
		period,
		assumptions,
		source: {
			provider: line.cloud,
			sourceKind: 'public-catalogue',
			catalogueId: CATALOGUE[line.cloud],
			serviceId,
			skuId,
			...(region ? { region } : {}),
			retrievedAt: line.price.retrievedAt,
			freshness: ageMs >= 0 && ageMs < 24 * 3_600_000 ? 'current' : 'stale',
		},
		// A design resource's own estimate: the address is the resource, no billing match involved.
		attribution: resourceId && resourceId === line.address ? { status: 'verified', resourceId, confidence: 'verified' } : { status: 'unsupported' },
	};
}

/**
 * The export envelope in the cost-data contract's collection-outcome shape. Issues carry codes only
 * (no provider text, which can hold account or path details); a partial outcome always names at
 * least one issue, as the contract requires.
 */
export function estimateOutcome(estimate: CostEstimate): { status: 'complete' | 'partial'; records: unknown[]; issues: { code: string; retryable: boolean }[] } {
	const issues: { code: string; retryable: boolean }[] = [];
	if (estimate.sourceIssues.length) { issues.push({ code: 'PRICE_SOURCE_UNAVAILABLE', retryable: true }); }
	if (estimate.unpricedResources > 0) { issues.push({ code: 'RESOURCES_NOT_ESTIMATED', retryable: false }); }
	if (estimate.truncated) { issues.push({ code: 'ARCHITECTURE_TRUNCATED', retryable: false }); }
	return { status: issues.length ? 'partial' : 'complete', records: estimateRecords(estimate), issues };
}
