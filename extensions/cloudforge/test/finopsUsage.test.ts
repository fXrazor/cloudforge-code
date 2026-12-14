/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CostInput } from '../src/finops/inputs.ts';
import { componentsFor } from '../src/finops/rules.ts';
import { pickAzureItem } from '../src/finops/sources.ts';
import { buildFinOpsDashboardHtml } from '../src/finops/html.ts';
import { buildEstimate, toLine } from '../src/finops/model.ts';
import { isUsageAmount, parseUsage, usageFingerprint, withUsage } from '../src/finops/usage.ts';

function input(address: string, type: string, values: Record<string, string>, usage?: Record<string, number>): CostInput {
	return {
		address, type, cloud: type.startsWith('azurerm_') ? 'azure' : 'aws', values: new Map(Object.entries(values)), expressions: new Set(), count: 1,
		region: type.startsWith('azurerm_') ? 'uksouth' : 'eu-west-2', regionFrom: 'resource',
		scope: { key: 'provider', label: 'Provider', kind: 'provider' },
		...(usage ? { usage } : {}),
	} as CostInput;
}

test('usage-billed parts ask for an amount and stay unpriced without one', () => {
	const [spec] = componentsFor(input('azurerm_log_analytics_workspace.main', 'azurerm_log_analytics_workspace', {}));
	assert.equal(spec.quantity, undefined);
	assert.match(spec.unpricedReason!, /enter GB ingested a month/);
	assert.deepEqual(spec.usage, { key: 'ingestedGb', label: 'GB ingested' });
});

test('an entered amount prices the part from the catalogue and says what is left out', () => {
	const [logs] = componentsFor(input('azurerm_log_analytics_workspace.main', 'azurerm_log_analytics_workspace', {}, { ingestedGb: 40 }));
	assert.equal(logs.quantity, 40);
	assert.equal(logs.unit, 'GB');
	assert.equal(logs.unpricedReason, undefined);
	assert.equal(logs.price?.cloud, 'azure');
	assert.ok(logs.assumptions.some(a => /free allowances/.test(a)));

	const [blob] = componentsFor(input('azurerm_storage_account.data', 'azurerm_storage_account', { account_replication_type: 'GRS', access_tier: 'Cool' }, { storedGb: 500 }));
	assert.equal(blob.sku, 'Cool GRS · Block blob');
	assert.deepEqual(blob.price && 'eq' in blob.price ? blob.price.eq : undefined, { productName: 'General Block Blob v2', skuName: 'Cool GRS', meterName: 'Cool GRS Data Stored' });

	const [premium] = componentsFor(input('azurerm_storage_account.fast', 'azurerm_storage_account', { account_tier: 'Premium', account_replication_type: 'LRS' }, { storedGb: 5 }));
	assert.equal(premium.price, undefined);
	assert.match(premium.unpricedReason!, /Only Standard StorageV2/);

	const [s3] = componentsFor(input('aws_s3_bucket.assets', 'aws_s3_bucket', {}, { storedGb: 100 }));
	assert.equal(s3.price?.cloud, 'aws');
	assert.equal(s3.quantity, 100);
	const [cw] = componentsFor(input('aws_cloudwatch_log_group.app', 'aws_cloudwatch_log_group', {}, { ingestedGb: 2 }));
	assert.equal(cw.price?.cloud === 'aws' && cw.price.unit, 'GB');
});

test('tiered Azure meters use the first paid tier, not the free allowance or a volume rate', () => {
	const ref = { cloud: 'azure' as const, serviceName: 'Log Analytics', region: 'uksouth', eq: {}, unitOfMeasure: '1 GB' };
	const row = (tierMinimumUnits: number, retailPrice: number) => ({ type: 'Consumption', unitOfMeasure: '1 GB', currencyCode: 'USD', retailPrice, tierMinimumUnits, meterName: 'Analytics Logs Data Ingestion', productName: 'Log Analytics' });
	const picked = pickAzureItem([row(0, 0), row(5, 2.88)], ref, 'USD', 'now');
	assert.equal('price' in picked && picked.price.rate, '2.88');
	const blob = pickAzureItem([row(512000, 0.0166), row(0, 0.0184), row(51200, 0.0177)], ref, 'USD', 'now');
	assert.equal('price' in blob && blob.price.rate, '0.0184');
});

test('the dashboard offers to add usage, and shows GB quantities', () => {
	const ask = toLine({ address: 'aws_s3_bucket.assets', resourceType: 'aws_s3_bucket', cloud: 'aws', region: 'eu-west-2', regionAssumed: false, spec: componentsFor(input('aws_s3_bucket.assets', 'aws_s3_bucket', {}))[0] } as Parameters<typeof toLine>[0]);
	const estimate = buildEstimate('web', 'r1', [ask], [], false, new Date(0));
	const html = buildFinOpsDashboardHtml({ state: 'ready', period: 'month', currency: 'USD', awsRegion: 'eu-west-2', now: 0, usesAws: true, estimate, selected: 'a' } as Parameters<typeof buildFinOpsDashboardHtml>[0], 'n', 'csp');
	assert.match(html, /data-usage="aws_s3_bucket.assets" data-usage-key="storedGb"/);
	assert.match(html, />Add GB stored</);
});

test('stored usage is validated, edited immutably and fingerprinted', () => {
	assert.deepEqual(parseUsage({ 'a.b': { storedGb: 10, bad: -1, 'x y': 2 }, 'c.d': 'nope', e: { ingestedGb: Number.NaN } }), { 'a.b': { storedGb: 10 } });
	assert.deepEqual(parseUsage(['x']), {});
	const one = withUsage({}, 'a.b', 'storedGb', 10);
	const two = withUsage(one, 'a.b', 'storedGb', 20);
	assert.deepEqual(one, { 'a.b': { storedGb: 10 } });
	assert.deepEqual(withUsage(two, 'a.b', 'storedGb', undefined), {});
	assert.notEqual(usageFingerprint(one), usageFingerprint(two));
	assert.equal(usageFingerprint({}), 'u0');
	assert.equal(usageFingerprint({ x: { a: 1, b: 2 } }), usageFingerprint({ x: { b: 2, a: 1 } }));
	assert.equal(isUsageAmount(-0.5), false);
	assert.equal(isUsageAmount(Infinity), false);
});
