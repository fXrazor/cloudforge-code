/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyFromHourly, sortSkusByPrice, vmPriceOs, vmPricesNotice, vmSkuPrice } from './vmPrices.ts';
import type { HostAzureVmPricesPayload } from './webviewBridge.ts';

const payload: HostAzureVmPricesPayload = {
	status: 'ok', location: 'uksouth', currency: 'USD', retrievedAt: '2026-12-13T12:00:00.000Z', source: 'Azure Retail Prices API',
	prices: [{ sku: 'Standard_B2s', linuxHourly: '0.0416', windowsHourly: '0.0496' }, { sku: 'Standard_D2s_v5', linuxHourly: '0.096' }],
};

test('monthly list price is exact hourly × 730, rounded to cents', () => {
	assert.equal(monthlyFromHourly('0.096'), '70.08');
	assert.equal(monthlyFromHourly('0.0416'), '30.37');
	assert.equal(monthlyFromHourly('0.00685'), '5.00');
	assert.equal(monthlyFromHourly('12'), '8760.00');
	assert.equal(monthlyFromHourly('1e-3'), undefined);
	assert.equal(monthlyFromHourly('-1'), undefined);
});

test('the price follows the resource OS and the SKU name in any case', () => {
	assert.equal(vmPriceOs('azurerm_windows_virtual_machine'), 'windows');
	assert.equal(vmPriceOs('azurerm_linux_virtual_machine_scale_set'), 'linux');
	assert.equal(vmSkuPrice(payload, 'standard_b2s', 'windows')?.monthly, '36.21');
	assert.equal(vmSkuPrice(payload, 'Standard_D2s_v5', 'windows'), undefined, 'no Windows meter, no guessed price');
	assert.equal(vmSkuPrice({ ...payload, status: 'unavailable' }, 'Standard_B2s', 'linux'), undefined);
});

test('cheapest first keeps sizes without a price at the end, in their order', () => {
	const skus = [{ name: 'Standard_D2s_v5' }, { name: 'Standard_E2s_v5' }, { name: 'Standard_B2s' }, { name: 'Standard_A1' }];
	assert.deepEqual(sortSkusByPrice(skus, payload, 'linux').map(s => s.name), ['Standard_B2s', 'Standard_D2s_v5', 'Standard_E2s_v5', 'Standard_A1']);
});

test('the notice says these are list prices, not a bill', () => {
	assert.match(vmPricesNotice(payload, 'linux') ?? '', /Not your bill/);
	assert.match(vmPricesNotice({ ...payload, status: 'partial', detail: 'Some pages failed.' }, 'linux') ?? '', /Some pages failed/);
	assert.equal(vmPricesNotice({ ...payload, status: 'disabled', detail: 'Off.' }, 'linux'), 'Off.');
});
