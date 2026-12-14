/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Catalogue price adapters for the cost estimate (provider-price-catalogs module):
 * - Azure Retail Prices API: public, unauthenticated, `eq` filters only, bounded paging.
 * - AWS Price List Query API (`GetProducts`) through the signed-in AWS CLI, read-only.
 * - Google Cloud Billing Catalog API with a `gcloud` access token, read-only.
 * Every response is untrusted: shapes, units, currencies and amounts are validated, and a
 * missing, partial or failed lookup is reported as such, never as a zero price.
 */

import { isSafeNextPageLink, type FetchLike } from '../pricing/azureRetailPrices.ts';
import type { PriceRef, ResolvedPrice } from './model.ts';

const DECIMAL_RE = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,15})?$/;

/** A JSON number as a plain decimal string (no exponent), or undefined. */
export function decimalOf(value: unknown): string | undefined {
	if (typeof value === 'string') {
		const trimmed = value.trim().replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
		return DECIMAL_RE.test(trimmed) ? trimmed : undefined;
	}
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) { return undefined; }
	const text = value.toFixed(10).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
	return DECIMAL_RE.test(text) ? text : undefined;
}

export type PriceLookup = { readonly price: ResolvedPrice } | { readonly issue: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---- Azure ----------------------------------------------------------------------------------

export const AZURE_SOURCE = 'Azure Retail Prices API';
const AZURE_ENDPOINT = 'https://prices.azure.com/api/retail/prices';
const ODATA_VALUE = /^[A-Za-z0-9 _.()/+-]{1,128}$/;

export function azureQueryUrl(ref: Extract<PriceRef, { cloud: 'azure' }>, currency: string): string | undefined {
	if (!/^[a-z0-9]{2,40}$/.test(ref.region) || !ODATA_VALUE.test(ref.serviceName)) { return undefined; }
	const clauses = [`serviceName eq '${ref.serviceName}'`, `armRegionName eq '${ref.region}'`, `priceType eq 'Consumption'`];
	for (const [field, value] of Object.entries(ref.eq)) {
		if (!/^[A-Za-z]{1,32}$/.test(field) || !ODATA_VALUE.test(value)) { return undefined; }
		clauses.push(`${field} eq '${value}'`);
	}
	const params = new URLSearchParams({ 'api-version': '2023-01-01-preview', currencyCode: `'${currency}'`, '$filter': clauses.join(' and ') });
	return `${AZURE_ENDPOINT}?${params.toString()}`;
}

/** Picks one rate from validated retail items: wanted unit, OS, no Spot/Low Priority/DevTest, primary meter region, then lowest. */
export function pickAzureItem(items: readonly unknown[], ref: Extract<PriceRef, { cloud: 'azure' }>, currency: string, retrievedAt: string): PriceLookup {
	type Candidate = { rate: string; primary: boolean; meter: string; tier: number; effective?: string };
	const candidates: Candidate[] = [];
	for (const raw of items.slice(0, 5000)) {
		if (!isRecord(raw)) { continue; }
		const s = (key: string) => typeof raw[key] === 'string' ? raw[key] as string : '';
		if (raw.type !== 'Consumption' || s('unitOfMeasure') !== ref.unitOfMeasure || s('currencyCode').toUpperCase() !== currency) { continue; }
		const names = `${s('meterName')} ${s('skuName')} ${s('productName')}`;
		if (/\b(spot|low priority|dev\/test|devtest)\b/i.test(names)) { continue; }
		if (ref.os) {
			const windows = /\bwindows\b/i.test(s('productName'));
			if ((ref.os === 'windows') !== windows) { continue; }
		}
		const rate = decimalOf(raw.retailPrice);
		if (rate === undefined) { continue; }
		const effective = s('effectiveStartDate');
		const tier = typeof raw.tierMinimumUnits === 'number' && Number.isFinite(raw.tierMinimumUnits) && raw.tierMinimumUnits >= 0 ? raw.tierMinimumUnits : 0;
		candidates.push({ rate, primary: raw.isPrimaryMeterRegion !== false, tier, meter: `${s('productName')} · ${s('meterName')}`.slice(0, 200), ...(effective && !Number.isNaN(Date.parse(effective)) ? { effective } : {}) });
	}
	if (!candidates.length) { return { issue: 'No matching Azure list price for this SKU and region.' }; }
	// Tiered meters list volume rates (cheaper above 50 TB) and free allowances (0 for the first 5 GB):
	// use the first paid tier, never a volume rate nobody reaches and never the free allowance.
	const paid = candidates.filter(c => Number(c.rate) > 0);
	const pool = paid.length ? paid : candidates;
	pool.sort((a, b) => a.tier - b.tier || Number(b.primary) - Number(a.primary) || Number(a.rate) - Number(b.rate));
	const best = pool[0];
	return { price: { rate: best.rate, currency, source: AZURE_SOURCE, retrievedAt, meter: best.meter, ...(best.effective ? { effectiveFrom: best.effective } : {}) } };
}

/** Reads all pages of one query (bounded to 10). */
export async function fetchAzureItems(url: string, fetchFn: FetchLike, timeoutMs = 20_000): Promise<{ items: unknown[] } | { issue: string }> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	const items: unknown[] = [];
	let next: string | undefined = url;
	try {
		for (let page = 0; next && page < 10; page++) {
			let body: unknown;
			try {
				const response = await fetchFn(next, { signal: controller.signal, headers: { Accept: 'application/json' } });
				if (!response.ok) { return { issue: response.status === 429 ? 'Azure price list is rate limiting; try again shortly.' : `Azure price list answered HTTP ${response.status}.` }; }
				body = await response.json();
			} catch {
				return { issue: controller.signal.aborted ? 'Azure price list timed out.' : 'Azure price list could not be reached (offline or blocked).' };
			}
			if (!isRecord(body) || !Array.isArray(body.Items)) { return { issue: 'Azure price list returned an unexpected response.' }; }
			items.push(...body.Items);
			next = isSafeNextPageLink(body.NextPageLink) ? body.NextPageLink : undefined;
		}
	} finally {
		clearTimeout(timer);
	}
	return { items };
}

// ---- AWS ------------------------------------------------------------------------------------

export const AWS_SOURCE = 'AWS Price List Query API (On-Demand)';

/** Region code → the Price List `location` is not needed: `regionCode` is a filterable attribute. */
export function awsGetProductsArgs(ref: Extract<PriceRef, { cloud: 'aws' }>, profile?: string): string[] | undefined {
	if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(ref.region) || !/^[A-Za-z][A-Za-z0-9]{1,39}$/.test(ref.serviceCode)) { return undefined; }
	const filters = { ...ref.filters, regionCode: ref.region };
	const args = ['pricing', 'get-products', '--region', 'us-east-1', '--service-code', ref.serviceCode, '--format-version', 'aws_v1', '--max-items', '100', '--output', 'json', '--filters'];
	for (const [field, value] of Object.entries(filters)) {
		if (!/^[A-Za-z]{2,40}$/.test(field) || !/^[A-Za-z0-9 ._()/-]{1,80}$/.test(value)) { return undefined; }
		args.push(`Type=TERM_MATCH,Field=${field},Value=${value}`);
	}
	if (profile && /^[A-Za-z0-9_.-]{1,64}$/.test(profile)) { args.push('--profile', profile); }
	return args;
}

/** Reads a GetProducts reply (`PriceList` is an array of JSON strings) and picks the lowest On-Demand rate in `unit`. */
export function pickAwsPrice(reply: unknown, ref: Extract<PriceRef, { cloud: 'aws' }>, retrievedAt: string): PriceLookup {
	if (!isRecord(reply) || !Array.isArray(reply.PriceList)) { return { issue: 'AWS Price List returned an unexpected response.' }; }
	type Candidate = { rate: string; sku: string; description: string; effective?: string };
	const candidates: Candidate[] = [];
	for (const entry of reply.PriceList.slice(0, 200)) {
		let product: unknown;
		try { product = typeof entry === 'string' ? JSON.parse(entry) : entry; } catch { continue; }
		if (!isRecord(product) || !isRecord(product.terms) || !isRecord(product.terms.OnDemand)) { continue; }
		const sku = isRecord(product.product) && typeof product.product.sku === 'string' ? product.product.sku : '';
		for (const term of Object.values(product.terms.OnDemand)) {
			if (!isRecord(term) || !isRecord(term.priceDimensions)) { continue; }
			const effective = typeof term.effectiveDate === 'string' && !Number.isNaN(Date.parse(term.effectiveDate)) ? term.effectiveDate : undefined;
			for (const dim of Object.values(term.priceDimensions)) {
				if (!isRecord(dim) || dim.unit !== ref.unit || !isRecord(dim.pricePerUnit)) { continue; }
				const description = typeof dim.description === 'string' ? dim.description.slice(0, 200) : '';
				if (ref.descriptionIncludes && !description.toLowerCase().includes(ref.descriptionIncludes.toLowerCase())) { continue; }
				// Tiered dimensions (first N GB free) start above 0; use the open-ended tier from 0 only.
				if (typeof dim.beginRange === 'string' && dim.beginRange !== '0') { continue; }
				const rate = decimalOf(dim.pricePerUnit.USD);
				if (rate === undefined || Number(rate) === 0) { continue; }
				candidates.push({ rate, sku, description, ...(effective ? { effective } : {}) });
			}
		}
	}
	if (!candidates.length) { return { issue: 'No matching AWS On-Demand price for this type and region.' }; }
	candidates.sort((a, b) => Number(a.rate) - Number(b.rate));
	const best = candidates[0];
	return { price: { rate: best.rate, currency: 'USD', source: AWS_SOURCE, retrievedAt, meter: best.description || best.sku, ...(best.effective ? { effectiveFrom: best.effective } : {}) } };
}

export function describeAwsCliFailure(stderr: string, notFound: boolean): string {
	if (notFound) { return 'AWS prices need the AWS CLI (not found on PATH).'; }
	if (/AccessDenied|not authorized/i.test(stderr)) { return 'AWS prices need pricing:GetProducts permission for the signed-in AWS profile.'; }
	if (/Unable to locate credentials|ExpiredToken|SSO|token.*expired/i.test(stderr)) { return 'AWS prices need an AWS CLI sign-in (run aws sso login or aws configure).'; }
	return 'The AWS Price List could not be read.';
}

// ---- Google Cloud ---------------------------------------------------------------------------

export const GCP_SOURCE = 'Google Cloud Billing Catalog API (list prices)';

export interface GcpSku {
	readonly description: string;
	readonly regions: readonly string[];
	readonly usageUnit: string;
	readonly rate: string;
	readonly currency: string;
	readonly skuId: string;
	readonly effectiveFrom?: string;
}

function money(units: unknown, nanos: unknown): string | undefined {
	const u = typeof units === 'string' ? Number(units) : typeof units === 'number' ? units : 0;
	const n = typeof nanos === 'number' ? nanos : 0;
	if (!Number.isFinite(u) || u < 0 || !Number.isInteger(n) || n < 0 || n >= 1e9) { return undefined; }
	return decimalOf((u * 1e9 + n) / 1e9);
}

/** Keeps the On-Demand SKUs a rule can use (instance cores/RAM, PD capacity, cluster fees). */
export function parseGcpSkus(page: unknown, wanted: readonly string[]): { skus: GcpSku[]; next?: string } | undefined {
	if (!isRecord(page) || (page.skus !== undefined && !Array.isArray(page.skus))) { return undefined; }
	const skus: GcpSku[] = [];
	for (const raw of (page.skus as unknown[] | undefined) ?? []) {
		if (!isRecord(raw) || typeof raw.description !== 'string' || typeof raw.skuId !== 'string') { continue; }
		const description = raw.description.slice(0, 200);
		if (!wanted.some(prefix => description.startsWith(prefix)) || /preemptible|spot|commitment|sole tenancy|custom/i.test(description)) { continue; }
		const category = isRecord(raw.category) ? raw.category : {};
		if (category.usageType !== 'OnDemand') { continue; }
		const info = Array.isArray(raw.pricingInfo) && isRecord(raw.pricingInfo[0]) ? raw.pricingInfo[0] : undefined;
		const expr = info && isRecord(info.pricingExpression) ? info.pricingExpression : undefined;
		const tiers = expr && Array.isArray(expr.tieredRates) ? expr.tieredRates.filter(isRecord) : [];
		// The last tier is the open-ended rate (a first tier at 0 can be a free allowance).
		const tier = tiers[tiers.length - 1];
		const unitPrice = tier && isRecord(tier.unitPrice) ? tier.unitPrice : undefined;
		const rate = unitPrice ? money(unitPrice.units, unitPrice.nanos) : undefined;
		const currency = unitPrice && typeof unitPrice.currencyCode === 'string' ? unitPrice.currencyCode : '';
		if (!rate || !/^[A-Z]{3}$/.test(currency) || typeof expr?.usageUnit !== 'string') { continue; }
		const regions = Array.isArray(raw.serviceRegions) ? raw.serviceRegions.filter((r): r is string => typeof r === 'string').slice(0, 64) : [];
		const effective = info && typeof info.effectiveTime === 'string' && !Number.isNaN(Date.parse(info.effectiveTime)) ? info.effectiveTime : undefined;
		skus.push({ description, regions, usageUnit: expr.usageUnit, rate, currency, skuId: raw.skuId.slice(0, 32), ...(effective ? { effectiveFrom: effective } : {}) });
	}
	const next = typeof page.nextPageToken === 'string' && /^[A-Za-z0-9_-]{1,512}$/.test(page.nextPageToken) ? page.nextPageToken : undefined;
	return { skus, ...(next ? { next } : {}) };
}

export function pickGcpSku(skus: readonly GcpSku[], ref: Extract<PriceRef, { cloud: 'google' }>, retrievedAt: string): PriceLookup {
	const matches = skus.filter(sku => sku.description.startsWith(ref.descriptionPrefix) && sku.usageUnit === ref.usageUnit && (sku.regions.includes(ref.region) || (ref.region === 'global' && sku.regions.includes('global'))));
	if (!matches.length) { return { issue: 'No matching Google Cloud list price for this machine/disk and region.' }; }
	const best = [...matches].sort((a, b) => Number(a.rate) - Number(b.rate))[0];
	return { price: { rate: best.rate, currency: best.currency, source: GCP_SOURCE, retrievedAt, meter: `${best.description} (${best.skuId})`, ...(best.effectiveFrom ? { effectiveFrom: best.effectiveFrom } : {}) } };
}

export function gcpSkusUrl(serviceId: string, currency: string, pageToken?: string): string | undefined {
	if (!/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(serviceId) || !/^[A-Z]{3}$/.test(currency)) { return undefined; }
	const params = new URLSearchParams({ currencyCode: currency, pageSize: '5000' });
	if (pageToken) { params.set('pageToken', pageToken); }
	return `https://cloudbilling.googleapis.com/v1/services/${serviceId}/skus?${params.toString()}`;
}
