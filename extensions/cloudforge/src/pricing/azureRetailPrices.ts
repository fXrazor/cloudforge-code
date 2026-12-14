/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Azure Retail Prices adapter for VM sizes (public, unauthenticated catalogue:
 * https://prices.azure.com/api/retail/prices). These are list (retail) rates for a region, never
 * billed cost: no discounts, reservations, savings plans, credits or taxes. Amounts stay decimal
 * strings as the API sent them; nothing is persisted in the project and no account data is sent.
 */

export const AZURE_RETAIL_PRICES_ENDPOINT = 'https://prices.azure.com/api/retail/prices';
export const AZURE_RETAIL_PRICES_API_VERSION = '2023-01-01-preview';
export const AZURE_RETAIL_PRICES_SOURCE = 'Azure Retail Prices API (pay-as-you-go list rates)';
/** Every currency the Azure Retail Prices API lists (Microsoft, April 2021). Google's catalogue accepts any ISO 4217 code, so these all work there too; AWS lists USD only. */
export const SUPPORTED_PRICE_CURRENCIES = ['USD', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'DKK', 'EUR', 'GBP', 'INR', 'JPY', 'KRW', 'NOK', 'NZD', 'RUB', 'SEK', 'TWD'] as const;
/** Currency names for menus (English). */
export const PRICE_CURRENCY_NAMES: Readonly<Record<string, string>> = { USD: 'US dollar', AUD: 'Australian dollar', BRL: 'Brazilian real', CAD: 'Canadian dollar', CHF: 'Swiss franc', CNY: 'Chinese yuan', DKK: 'Danish krone', EUR: 'Euro', GBP: 'British pound', INR: 'Indian rupee', JPY: 'Japanese yen', KRW: 'South Korean won', NOK: 'Norwegian krone', NZD: 'New Zealand dollar', RUB: 'Russian ruble', SEK: 'Swedish krona', TWD: 'New Taiwan dollar' };
export type PriceCurrency = typeof SUPPORTED_PRICE_CURRENCIES[number];

const LOCATION_RE = /^[a-z0-9]{2,40}$/;
const DECIMAL_RE = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,12})?$/;
const MAX_PAGES = 25;
const MAX_PRICED_SKUS = 3000;

export interface AzureVmSkuPrice {
	/** ARM SKU name as Azure lists it (`Standard_D2s_v5`). */
	readonly sku: string;
	/** Hourly pay-as-you-go rate for Linux, decimal string. */
	readonly linuxHourly?: string;
	/** Hourly pay-as-you-go rate including the Windows licence, decimal string. */
	readonly windowsHourly?: string;
}

export type AzureVmPricesStatus = 'ok' | 'partial' | 'unavailable' | 'disabled';

export interface AzureVmPricesPayload {
	readonly status: AzureVmPricesStatus;
	readonly detail?: string;
	readonly location: string;
	readonly currency: PriceCurrency;
	readonly retrievedAt: string;
	/** Earliest `effectiveStartDate` seen, so the UI can say which price list it used. */
	readonly effectiveFrom?: string;
	readonly source: string;
	readonly prices: readonly AzureVmSkuPrice[];
}

export function normalizePriceCurrency(value: unknown): PriceCurrency {
	const upper = typeof value === 'string' ? value.trim().toUpperCase() : '';
	return (SUPPORTED_PRICE_CURRENCIES as readonly string[]).includes(upper) ? upper as PriceCurrency : 'USD';
}

/** First page URL: Virtual Machines, one region, pay-as-you-go meters only. */
export function buildAzureVmPricesUrl(location: string, currency: PriceCurrency): string | undefined {
	const loc = location.trim().toLowerCase();
	if (!LOCATION_RE.test(loc)) {
		return undefined;
	}
	const filter = `serviceName eq 'Virtual Machines' and armRegionName eq '${loc}' and priceType eq 'Consumption'`;
	const params = new URLSearchParams({ 'api-version': AZURE_RETAIL_PRICES_API_VERSION, currencyCode: `'${currency}'`, '$filter': filter });
	return `${AZURE_RETAIL_PRICES_ENDPOINT}?${params.toString()}`;
}

/** Only follow next-page links back to the same public endpoint. */
export function isSafeNextPageLink(link: unknown): link is string {
	if (typeof link !== 'string' || link.length > 2048) {
		return false;
	}
	try {
		const url = new URL(link);
		return url.protocol === 'https:' && url.hostname === 'prices.azure.com' && (url.port === '' || url.port === '443') && url.pathname === '/api/retail/prices';
	} catch {
		return false;
	}
}

interface RetailItem {
	readonly armSkuName: string;
	readonly retailPrice: string;
	readonly windows: boolean;
	readonly primary: boolean;
	readonly effectiveStartDate?: string;
	readonly currencyCode: string;
}

function asDecimalString(value: unknown): string | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
		return undefined;
	}
	// JSON numbers round-trip as their shortest form; anything in exponent form is rejected.
	const text = String(value);
	return DECIMAL_RE.test(text) ? text : undefined;
}

/** Validates one retail item and keeps only hourly, on-demand VM meters (no Spot or Low Priority). */
export function parseRetailItem(raw: unknown): RetailItem | undefined {
	if (!raw || typeof raw !== 'object') {
		return undefined;
	}
	const item = raw as Record<string, unknown>;
	const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;
	const armSkuName = str(item.armSkuName, 128);
	const meterName = str(item.meterName, 256) ?? '';
	const skuName = str(item.skuName, 256) ?? '';
	const productName = str(item.productName, 256) ?? '';
	const currencyCode = str(item.currencyCode, 3);
	if (!armSkuName || !currencyCode || item.type !== 'Consumption' || item.unitOfMeasure !== '1 Hour') {
		return undefined;
	}
	if (/\b(spot|low priority)\b/i.test(meterName) || /\b(spot|low priority)\b/i.test(skuName)) {
		return undefined;
	}
	const retailPrice = asDecimalString(item.retailPrice);
	if (retailPrice === undefined) {
		return undefined;
	}
	const effective = str(item.effectiveStartDate, 40);
	return {
		armSkuName,
		retailPrice,
		windows: /\bwindows\b/i.test(productName),
		primary: item.isPrimaryMeterRegion !== false,
		...(effective && !Number.isNaN(Date.parse(effective)) ? { effectiveStartDate: effective } : {}),
		currencyCode: currencyCode.toUpperCase(),
	};
}

function lowerDecimal(a: string, b: string): string {
	return Number(a) <= Number(b) ? a : b;
}

/** Folds validated items into one price per SKU and OS, preferring primary-region meters, then the lowest rate. */
export function summariseVmPrices(items: readonly RetailItem[]): { prices: AzureVmSkuPrice[]; effectiveFrom?: string } {
	type Slot = { value: string; primary: boolean };
	const bySku = new Map<string, { sku: string; linux?: Slot; windows?: Slot }>();
	let effectiveFrom: string | undefined;
	for (const item of items) {
		const key = item.armSkuName.toLowerCase();
		const entry = bySku.get(key) ?? { sku: item.armSkuName };
		const slotName = item.windows ? 'windows' : 'linux';
		const current = entry[slotName];
		if (!current || (item.primary && !current.primary)) {
			entry[slotName] = { value: item.retailPrice, primary: item.primary };
		} else if (item.primary === current.primary) {
			entry[slotName] = { value: lowerDecimal(current.value, item.retailPrice), primary: current.primary };
		}
		bySku.set(key, entry);
		if (item.effectiveStartDate && (!effectiveFrom || Date.parse(item.effectiveStartDate) < Date.parse(effectiveFrom))) {
			effectiveFrom = item.effectiveStartDate;
		}
	}
	const prices = [...bySku.values()]
		.sort((a, b) => a.sku.localeCompare(b.sku))
		.slice(0, MAX_PRICED_SKUS)
		.map(entry => ({
			sku: entry.sku,
			...(entry.linux ? { linuxHourly: entry.linux.value } : {}),
			...(entry.windows ? { windowsHourly: entry.windows.value } : {}),
		}));
	return { prices, ...(effectiveFrom ? { effectiveFrom } : {}) };
}

export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Reads every page for one region (bounded). A failure after some pages gives `partial` with the
 * prices read so far; a failure before any page gives `unavailable`. Never a zero-price success.
 */
export async function fetchAzureVmPrices(
	location: string,
	currency: PriceCurrency,
	fetchFn: FetchLike,
	options: { timeoutMs?: number; now?: () => Date } = {},
): Promise<AzureVmPricesPayload> {
	const now = options.now ?? (() => new Date());
	const loc = location.trim().toLowerCase();
	const base = { location: loc, currency, source: AZURE_RETAIL_PRICES_SOURCE } as const;
	const firstUrl = buildAzureVmPricesUrl(loc, currency);
	if (!firstUrl) {
		return { ...base, status: 'unavailable', detail: 'Choose an Azure region to see prices.', retrievedAt: now().toISOString(), prices: [] };
	}
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
	const items: RetailItem[] = [];
	let url: string | undefined = firstUrl;
	let pages = 0;
	let failure: string | undefined;
	try {
		while (url && pages < MAX_PAGES) {
			let body: unknown;
			try {
				const response = await fetchFn(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
				if (!response.ok) {
					failure = response.status === 429 ? 'Azure price list is busy (rate limited). Try again shortly.' : `Azure price list answered HTTP ${response.status}.`;
					break;
				}
				body = await response.json();
			} catch {
				failure = controller.signal.aborted ? 'Azure price list timed out.' : 'Azure price list could not be reached (offline or blocked).';
				break;
			}
			if (!body || typeof body !== 'object' || !Array.isArray((body as Record<string, unknown>).Items)) {
				failure = 'Azure price list returned an unexpected response.';
				break;
			}
			pages++;
			for (const raw of (body as { Items: unknown[] }).Items) {
				const item = parseRetailItem(raw);
				if (item && item.currencyCode === currency) {
					items.push(item);
				}
			}
			const next: unknown = (body as Record<string, unknown>).NextPageLink;
			url = isSafeNextPageLink(next) ? next : undefined;
		}
		if (!failure && url) {
			failure = 'Azure price list had more pages than CloudForge reads; some sizes have no price.';
		}
	} finally {
		clearTimeout(timer);
	}
	const { prices, effectiveFrom } = summariseVmPrices(items);
	const retrievedAt = now().toISOString();
	if (failure) {
		return pages > 0 && prices.length
			? { ...base, status: 'partial', detail: failure, retrievedAt, ...(effectiveFrom ? { effectiveFrom } : {}), prices }
			: { ...base, status: 'unavailable', detail: failure, retrievedAt, prices: [] };
	}
	return { ...base, status: 'ok', retrievedAt, ...(effectiveFrom ? { effectiveFrom } : {}), prices };
}

/** Validates a payload read back from the on-disk cache (or any untrusted copy). */
export function parseAzureVmPricesPayload(value: unknown): AzureVmPricesPayload | undefined {
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const v = value as Record<string, unknown>;
	if ((v.status !== 'ok' && v.status !== 'partial') || typeof v.location !== 'string' || !LOCATION_RE.test(v.location)
		|| typeof v.retrievedAt !== 'string' || Number.isNaN(Date.parse(v.retrievedAt)) || !Array.isArray(v.prices)) {
		return undefined;
	}
	const currency = normalizePriceCurrency(v.currency);
	if (currency !== v.currency) {
		return undefined;
	}
	const prices: AzureVmSkuPrice[] = [];
	for (const raw of v.prices.slice(0, MAX_PRICED_SKUS)) {
		if (!raw || typeof raw !== 'object') { continue; }
		const p = raw as Record<string, unknown>;
		if (typeof p.sku !== 'string' || !p.sku || p.sku.length > 128) { continue; }
		const ok = (d: unknown) => typeof d === 'string' && DECIMAL_RE.test(d);
		if (!ok(p.linuxHourly) && !ok(p.windowsHourly)) { continue; }
		prices.push({
			sku: p.sku,
			...(ok(p.linuxHourly) ? { linuxHourly: p.linuxHourly as string } : {}),
			...(ok(p.windowsHourly) ? { windowsHourly: p.windowsHourly as string } : {}),
		});
	}
	return {
		status: v.status,
		...(typeof v.detail === 'string' && v.detail.length <= 256 ? { detail: v.detail } : {}),
		location: v.location,
		currency,
		retrievedAt: v.retrievedAt,
		...(typeof v.effectiveFrom === 'string' && !Number.isNaN(Date.parse(v.effectiveFrom)) ? { effectiveFrom: v.effectiveFrom } : {}),
		source: AZURE_RETAIL_PRICES_SOURCE,
		prices,
	};
}
