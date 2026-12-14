/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * List-price helpers for SKU pickers. Prices are public pay-as-you-go rates for one region, never a
 * bill. Money stays a decimal string until it is formatted for display.
 */
import type { HostAzureVmPricesPayload, HostAzureVmSkuInfo } from './webviewBridge.ts';

/** Hours used for a monthly figure (Azure's own calculator uses 730). */
export const HOURS_PER_MONTH = 730;

export type VmPriceOs = 'linux' | 'windows';

export function vmPriceOs(typeName: string): VmPriceOs {
	return /windows/i.test(typeName) ? 'windows' : 'linux';
}

const DECIMAL_RE = /^(0|[1-9][0-9]*)(\.[0-9]+)?$/;

/** Exact `hourly × hours`, rounded half-up to 2 decimal places, as a decimal string. */
export function monthlyFromHourly(hourly: string, hours = HOURS_PER_MONTH): string | undefined {
	const match = DECIMAL_RE.exec(hourly);
	if (!match || !Number.isInteger(hours) || hours < 0) {
		return undefined;
	}
	const fraction = match[2] ? match[2].slice(1) : '';
	const scaled = BigInt(match[1] + fraction) * BigInt(hours);
	const scale = 10n ** BigInt(fraction.length);
	// Round half-up to cents.
	const cents = (scaled * 100n * 2n + scale) / (scale * 2n);
	const whole = cents / 100n;
	const rest = (cents % 100n).toString().padStart(2, '0');
	return `${whole}.${rest}`;
}

export function formatMoney(currency: string, amount: string): string {
	try {
		return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount));
	} catch {
		return `${amount} ${currency}`;
	}
}

export interface VmSkuPriceView {
	readonly hourly: string;
	readonly monthly: string;
	readonly label: string;
}

/** The list price of one SKU for the resource's OS, or `undefined` when the price list has none. */
export function vmSkuPrice(payload: HostAzureVmPricesPayload | null | undefined, skuName: string, os: VmPriceOs): VmSkuPriceView | undefined {
	if (!payload || (payload.status !== 'ok' && payload.status !== 'partial') || !skuName.trim()) {
		return undefined;
	}
	const needle = skuName.trim().toLowerCase();
	const entry = payload.prices.find(price => price.sku.toLowerCase() === needle);
	const hourly = os === 'windows' ? entry?.windowsHourly : entry?.linuxHourly;
	const monthly = hourly ? monthlyFromHourly(hourly) : undefined;
	if (!hourly || !monthly) {
		return undefined;
	}
	return { hourly, monthly, label: formatMoney(payload.currency, monthly) + '/mo' };
}

/** Cheapest first; sizes without a list price keep their order after the priced ones. */
export function sortSkusByPrice<T extends Pick<HostAzureVmSkuInfo, 'name'>>(skus: readonly T[], payload: HostAzureVmPricesPayload | null | undefined, os: VmPriceOs): T[] {
	const priced = skus.map((sku, index) => ({ sku, index, monthly: vmSkuPrice(payload, sku.name, os)?.monthly }));
	return priced.sort((a, b) => {
		if (a.monthly && b.monthly) {
			return Number(a.monthly) - Number(b.monthly) || a.index - b.index;
		}
		if (a.monthly || b.monthly) {
			return a.monthly ? -1 : 1;
		}
		return a.index - b.index;
	}).map(item => item.sku);
}

/** One line that says what the prices are, and what they are not. */
export function vmPricesNotice(payload: HostAzureVmPricesPayload | null | undefined, os: VmPriceOs): string | undefined {
	if (!payload) {
		return undefined;
	}
	if (payload.status === 'disabled' || payload.status === 'unavailable') {
		return payload.detail ?? 'List prices are not available right now.';
	}
	const day = payload.retrievedAt.slice(0, 10);
	const base = `List prices for ${payload.location} in ${payload.currency}, ${os === 'windows' ? 'Windows licence included' : 'Linux'}, pay-as-you-go × ${HOURS_PER_MONTH} h, from the Azure price list (${day}). Not your bill: no discounts, reservations, savings plans, disks, bandwidth or tax.`;
	return payload.status === 'partial' ? `${base} ${payload.detail ?? 'Some sizes have no price.'}` : base;
}
