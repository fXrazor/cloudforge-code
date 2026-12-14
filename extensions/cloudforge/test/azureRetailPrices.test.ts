/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';
import { buildAzureVmPricesUrl, fetchAzureVmPrices, isSafeNextPageLink, normalizePriceCurrency, parseAzureVmPricesPayload, parseRetailItem, summariseVmPrices, type FetchLike } from '../src/pricing/azureRetailPrices.ts';

const item = (over: Record<string, unknown> = {}) => ({
	currencyCode: 'USD', retailPrice: 0.096, unitPrice: 0.096, armRegionName: 'uksouth', location: 'UK South',
	effectiveStartDate: '2026-11-01T00:00:00Z', meterName: 'D2s v5', productName: 'Virtual Machines Dsv5 Series',
	skuName: 'D2s v5', serviceName: 'Virtual Machines', unitOfMeasure: '1 Hour', type: 'Consumption',
	isPrimaryMeterRegion: true, armSkuName: 'Standard_D2s_v5', ...over,
});

function pages(bodies: readonly unknown[], seen: string[] = []): FetchLike {
	let i = 0;
	return async url => {
		seen.push(url);
		const body = bodies[i++];
		if (body instanceof Error) { throw body; }
		if (typeof body === 'number') { return { ok: false, status: body, json: async () => ({}) }; }
		return { ok: true, status: 200, json: async () => body };
	};
}

test('first page URL asks for one region, pay-as-you-go VM meters and the chosen currency', () => {
	const url = new URL(buildAzureVmPricesUrl('UKSouth', 'GBP')!);
	assert.equal(url.origin + url.pathname, 'https://prices.azure.com/api/retail/prices');
	assert.equal(url.searchParams.get('currencyCode'), `'GBP'`);
	assert.equal(url.searchParams.get('$filter'), `serviceName eq 'Virtual Machines' and armRegionName eq 'uksouth' and priceType eq 'Consumption'`);
	assert.equal(buildAzureVmPricesUrl("uksouth' or 1 eq 1", 'USD'), undefined);
	assert.equal(normalizePriceCurrency('gbp'), 'GBP');
	assert.equal(normalizePriceCurrency('XYZ'), 'USD');
});

test('only https next-page links back to prices.azure.com are followed', () => {
	assert.equal(isSafeNextPageLink('https://prices.azure.com:443/api/retail/prices?$skip=1000'), true);
	assert.equal(isSafeNextPageLink('https://evil.example/api/retail/prices'), false);
	assert.equal(isSafeNextPageLink('http://prices.azure.com/api/retail/prices'), false);
	assert.equal(isSafeNextPageLink(null), false);
});

test('Spot, Low Priority, non-hourly, reservation and malformed meters are dropped', () => {
	assert.ok(parseRetailItem(item()));
	assert.equal(parseRetailItem(item({ meterName: 'D2s v5 Spot' })), undefined);
	assert.equal(parseRetailItem(item({ skuName: 'D2s v5 Low Priority' })), undefined);
	assert.equal(parseRetailItem(item({ unitOfMeasure: '1/Month' })), undefined);
	assert.equal(parseRetailItem(item({ type: 'Reservation' })), undefined);
	assert.equal(parseRetailItem(item({ retailPrice: -1 })), undefined);
	assert.equal(parseRetailItem(item({ retailPrice: '0.1' })), undefined);
	assert.equal(parseRetailItem(item({ retailPrice: 1e-7 })), undefined, 'exponent form is not a decimal string');
	assert.equal(parseRetailItem({ armSkuName: 'x' }), undefined);
});

test('one Linux and one Windows price per SKU, primary meter first, then the lowest', () => {
	const parsed = [
		item(),
		item({ retailPrice: 0.2, productName: 'Virtual Machines Dsv5 Series Windows' }),
		item({ retailPrice: 0.05, isPrimaryMeterRegion: false }),
		item({ armSkuName: 'Standard_B2s', retailPrice: 0.0416, effectiveStartDate: '2026-10-01T00:00:00Z' }),
		item({ armSkuName: 'Standard_B2s', retailPrice: 0.05 }),
	].map(raw => parseRetailItem(raw)!);
	const { prices, effectiveFrom } = summariseVmPrices(parsed);
	assert.deepEqual(prices, [
		{ sku: 'Standard_B2s', linuxHourly: '0.0416' },
		{ sku: 'Standard_D2s_v5', linuxHourly: '0.096', windowsHourly: '0.2' },
	]);
	assert.equal(effectiveFrom, '2026-10-01T00:00:00Z');
});

test('reads every page; other currencies in a response are ignored', async () => {
	const seen: string[] = [];
	const result = await fetchAzureVmPrices('uksouth', 'USD', pages([
		{ Items: [item(), item({ currencyCode: 'GBP', armSkuName: 'Standard_X' })], NextPageLink: 'https://prices.azure.com:443/api/retail/prices?$skip=1000' },
		{ Items: [item({ armSkuName: 'Standard_B2s', retailPrice: 0.0416 })], NextPageLink: null },
	], seen), { now: () => new Date('2026-12-13T12:00:00Z') });
	assert.equal(seen.length, 2);
	assert.equal(result.status, 'ok');
	assert.equal(result.retrievedAt, '2026-12-13T12:00:00.000Z');
	assert.deepEqual(result.prices.map(p => p.sku), ['Standard_B2s', 'Standard_D2s_v5']);
});

test('a failure after the first page is partial; before any page it is unavailable, never zero prices', async () => {
	const partial = await fetchAzureVmPrices('uksouth', 'USD', pages([
		{ Items: [item()], NextPageLink: 'https://prices.azure.com/api/retail/prices?$skip=1000' }, 429,
	]));
	assert.equal(partial.status, 'partial');
	assert.match(partial.detail ?? '', /rate limited/);
	assert.equal(partial.prices.length, 1);
	const offline = await fetchAzureVmPrices('uksouth', 'USD', pages([new Error('ENOTFOUND')]));
	assert.equal(offline.status, 'unavailable');
	assert.deepEqual(offline.prices, []);
	const odd = await fetchAzureVmPrices('uksouth', 'USD', pages([{ nope: true }]));
	assert.equal(odd.status, 'unavailable');
	const badRegion = await fetchAzureVmPrices('', 'USD', pages([]));
	assert.equal(badRegion.status, 'unavailable');
});

test('cached payloads are re-validated before use', () => {
	const good = { status: 'ok', location: 'uksouth', currency: 'USD', retrievedAt: '2026-12-13T12:00:00Z', source: 'x', prices: [{ sku: 'Standard_B2s', linuxHourly: '0.0416' }, { sku: 'bad', linuxHourly: 'NaN' }] };
	assert.deepEqual(parseAzureVmPricesPayload(good)?.prices, [{ sku: 'Standard_B2s', linuxHourly: '0.0416' }]);
	assert.equal(parseAzureVmPricesPayload({ ...good, status: 'unavailable' }), undefined);
	assert.equal(parseAzureVmPricesPayload({ ...good, currency: 'XYZ' }), undefined);
	assert.equal(parseAzureVmPricesPayload({ ...good, location: '../x' }), undefined);
});

test('requestAzureVmPrices uses the same strict location check as the SKU requests', () => {
	assert.deepEqual(parseWebviewMessage({ type: 'requestAzureVmPrices', location: 'UKSouth', refresh: true }), { type: 'requestAzureVmPrices', location: 'uksouth', refresh: true });
	assert.equal(parseWebviewMessage({ type: 'requestAzureVmPrices', location: "uk' or 1" }), undefined);
});
