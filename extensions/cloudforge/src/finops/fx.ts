/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Labelled currency conversion for FinOps. List prices stay in the currency each catalogue
 * returns (AWS lists USD only), and those per-currency totals stay on screen. When the person
 * turns conversion on, CloudForge adds one approximate combined total, converted at the European
 * Central Bank's daily euro reference rates, and always says so. Nothing is converted silently,
 * line items are never converted, and a currency without a reference rate means no combined total
 * at all (never a partial sum). The rates request carries no data about the person or project.
 */

export const ECB_RATES_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const ECB_SOURCE = 'European Central Bank euro reference rates';

export interface FxRates {
	/** Units of each currency per 1 EUR (EUR itself is 1). */
	readonly perEur: Readonly<Record<string, number>>;
	/** The reference date the ECB published the rates for (YYYY-MM-DD). */
	readonly date: string;
	readonly source: string;
	/** When CloudForge fetched them (ISO time). */
	readonly retrievedAt: string;
}

/** Reads the ECB daily XML (`<Cube time='…'><Cube currency='USD' rate='1.05'/>…`). Undefined when it is not that. */
export function parseEcbRates(xml: string, retrievedAt: string): FxRates | undefined {
	if (typeof xml !== 'string' || xml.length > 200_000) { return undefined; }
	const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
	if (!date) { return undefined; }
	const perEur: Record<string, number> = { EUR: 1 };
	const pattern = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d{1,9}(?:\.\d{1,10})?)['"]\s*\/>/g;
	let count = 0;
	for (let match = pattern.exec(xml); match && count < 100; match = pattern.exec(xml), count++) {
		const rate = Number(match[2]);
		if (Number.isFinite(rate) && rate > 0) { perEur[match[1]] = rate; }
	}
	return Object.keys(perEur).length > 1 ? { perEur, date, source: ECB_SOURCE, retrievedAt } : undefined;
}

/** Accepts only well-formed cached rates. */
export function parseStoredRates(raw: unknown): FxRates | undefined {
	if (!raw || typeof raw !== 'object') { return undefined; }
	const r = raw as Partial<FxRates>;
	if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || typeof r.retrievedAt !== 'string' || !r.perEur || typeof r.perEur !== 'object') { return undefined; }
	const perEur: Record<string, number> = {};
	for (const [code, rate] of Object.entries(r.perEur)) {
		if (/^[A-Z]{3}$/.test(code) && typeof rate === 'number' && Number.isFinite(rate) && rate > 0) { perEur[code] = rate; }
	}
	return perEur.EUR === 1 && Object.keys(perEur).length > 1 ? { perEur, date: r.date, source: ECB_SOURCE, retrievedAt: r.retrievedAt } : undefined;
}

export function convert(value: number, from: string, to: string, rates: FxRates): number | undefined {
	if (from === to) { return value; }
	const a = rates.perEur[from];
	const b = rates.perEur[to];
	return a && b ? value / a * b : undefined;
}

export type CombinedTotal =
	| { readonly ok: true; readonly monthly: number; readonly currency: string; readonly converted: readonly string[]; readonly date: string; readonly source: string }
	| { readonly ok: false; readonly missing: readonly string[] };

/**
 * One approximate total in `target` from per-currency totals. Only offered when there is more than
 * one currency; if any currency has no reference rate, there is no combined total.
 */
export function combinedTotal(totals: readonly { readonly currency: string; readonly monthly: number }[], target: string, rates: FxRates): CombinedTotal | undefined {
	if (totals.length < 2) { return undefined; }
	const missing = [...new Set([target, ...totals.map(t => t.currency)])].filter(code => !rates.perEur[code]);
	if (missing.length) { return { ok: false, missing }; }
	let monthly = 0;
	for (const total of totals) { monthly += convert(total.monthly, total.currency, target, rates)!; }
	return { ok: true, monthly, currency: target, converted: totals.map(t => t.currency).filter(code => code !== target), date: rates.date, source: rates.source };
}
