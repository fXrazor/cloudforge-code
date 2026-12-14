/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { azureResourceGroupNames, costQueryBody, costQueryUrl, isCostQueryNextLink, monthToDateShare, parseCostQuery, summariseBilling } from '../src/finops/billing.ts';
import { billingPanel, type FinOpsPage } from '../src/finops/html.ts';
import { buildEstimate, toLine } from '../src/finops/model.ts';
import type { CostInput } from '../src/finops/inputs.ts';

const SUB = '00000000-1111-2222-3333-444444444444';

test('builds a read-only month-to-date query for a valid subscription only', () => {
	assert.equal(costQueryUrl(SUB), `https://management.azure.com/subscriptions/${SUB}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`);
	assert.equal(costQueryUrl('../x'), undefined);
	const body = JSON.parse(costQueryBody('Cost'));
	assert.equal(body.type, 'ActualCost');
	assert.equal(body.timeframe, 'MonthToDate');
	assert.deepEqual(body.dataset.grouping, [{ type: 'Dimension', name: 'ResourceGroupName' }]);
	assert.equal(isCostQueryNextLink(`https://management.azure.com/subscriptions/${SUB}/providers/Microsoft.CostManagement/query?api-version=2023-11-01&$skiptoken=abc`, SUB), true);
	assert.equal(isCostQueryNextLink('https://evil.example/subscriptions/x', SUB), false);
	assert.equal(isCostQueryNextLink(`https://management.azure.com/subscriptions/${SUB}/resourceGroups/x`, SUB), false);
});

test('reads both modern and legacy result columns', () => {
	const modern = parseCostQuery({ properties: { columns: [{ name: 'Cost', type: 'Number' }, { name: 'ResourceGroupName', type: 'String' }, { name: 'Currency', type: 'String' }], rows: [[12.5, 'rg-web', 'GBP'], ['x', 'bad', 'GBP'], [1, 'rg-x', 'pounds']], nextLink: null } })!;
	assert.deepEqual(modern.rows, [{ resourceGroup: 'rg-web', cost: 12.5, currency: 'GBP' }]);
	assert.equal(modern.nextLink, undefined);
	const legacy = parseCostQuery({ properties: { columns: [{ name: 'PreTaxCost' }, { name: 'ResourceGroup' }, { name: 'Currency' }], rows: [[2.1, 'ScreenSharingTest-peer', 'USD']] } })!;
	assert.equal(legacy.rows[0].cost, 2.1);
	assert.equal(parseCostQuery({ error: { code: 'x' } }), undefined);
});

test('matches billed cost to the resource groups an architecture names, case-insensitively', () => {
	const input = (address: string, type: string, values: Record<string, string>) => ({ address, type, cloud: 'azure', values: new Map(Object.entries(values)), expressions: new Set(), regionFrom: 'resource', scope: { key: 'p', label: 'p', kind: 'provider' } }) as unknown as CostInput;
	const names = azureResourceGroupNames([input('azurerm_resource_group.main', 'azurerm_resource_group', { name: 'RG-Web' }), input('azurerm_storage_account.s', 'azurerm_storage_account', { resource_group_name: 'rg-shared' }), input('azurerm_key_vault.k', 'azurerm_key_vault', {})]);
	assert.deepEqual(names, ['rg-shared', 'rg-web']);
	const summary = summariseBilling([{ resourceGroup: 'rg-web', cost: 10, currency: 'GBP' }, { resourceGroup: 'RG-WEB', cost: 5, currency: 'GBP' }, { resourceGroup: 'rg-other', cost: 100, currency: 'GBP' }], names);
	assert.deepEqual(summary.architecture, [{ currency: 'GBP', cost: 15 }]);
	assert.deepEqual(summary.subscription, [{ currency: 'GBP', cost: 115 }]);
	assert.deepEqual(summary.notBilled, ['rg-shared']);
	assert.equal(summary.groups[0].inArchitecture, true);
	assert.equal(summariseBilling([], []).matchable, false);
});

test('month-to-date share', () => {
	const mid = monthToDateShare(new Date(Date.UTC(2026, 11, 16)));
	assert.equal(mid.daysInMonth, 31);
	assert.equal(mid.days, 15);
	assert.ok(Math.abs(mid.share - 15 / 31) < 1e-9);
});

test('the dashboard offers billed cost only for Azure estimates and labels what it is', () => {
	const line = toLine({ address: 'azurerm_linux_virtual_machine.vm', resourceType: 'azurerm_linux_virtual_machine', cloud: 'azure', region: 'uksouth', regionAssumed: false, spec: { label: 'Compute', category: 'Compute', service: 'Virtual Machines', sku: 'B2s', unit: 'hour', quantity: 730, multiplier: 1, assumptions: [] }, price: { rate: '0.04', currency: 'GBP', source: 'Azure', retrievedAt: 'now' } } as unknown as Parameters<typeof toLine>[0]);
	const estimate = buildEstimate('web', 'r1', [line], [], false, new Date(0));
	const page = (billing: FinOpsPage['billing']): FinOpsPage => ({ state: 'ready', period: 'month', currency: 'GBP', awsRegion: 'us-east-1', usesAws: false, now: Date.UTC(2026, 11, 16), estimate, billing });
	assert.match(billingPanel(page({ state: 'off' }), estimate), /data-action="billingLoad"/);
	assert.equal(billingPanel(page(undefined), estimate), '');
	assert.match(billingPanel(page({ state: 'error', message: 'Link an Azure subscription' }), estimate), /role="alert">Link an Azure subscription/);
	const ready = billingPanel(page({ state: 'ready', subscription: 'Dev', retrievedAt: new Date(Date.UTC(2026, 11, 16)).toISOString(), summary: summariseBilling([{ resourceGroup: 'rg-web', cost: 12, currency: 'GBP' }], ['rg-web']) }), estimate);
	assert.match(ready, /Billed, this architecture/);
	assert.match(ready, /£12\.00/);
	assert.match(ready, /Azure estimate for the same 15 of 31 days/);
	assert.match(ready, /Azure Cost Management · actual cost, month to date/);
});
