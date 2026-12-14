/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateCost, type EngineIo } from '../src/finops/engine.ts';
import { buildFinOpsDashboardHtml, buildFinOpsSidebarHtml } from '../src/finops/html.ts';
import { parseCostInputs, regionOfZone } from '../src/finops/inputs.ts';
import { costBadges, estimateCsv, resourceTotals, type CostEstimate, type CostLine } from '../src/finops/model.ts';
import { contractDecimal, contractId, estimateOutcome, estimateRecords } from '../src/finops/records.ts';
import { parseCollectionOutcome, parseCostRecord } from '../studio/src/costData.ts';
import { appServiceSkuName, azureDiskTier, componentsFor, gcpMachineShape, postgresFlexibleSku } from '../src/finops/rules.ts';
import { awsGetProductsArgs, azureQueryUrl, decimalOf, parseGcpSkus, pickAwsPrice, pickAzureItem, pickGcpSku } from '../src/finops/sources.ts';

const lit = (value: unknown) => ({ kind: 'literal', value });
const decode = (url: string) => decodeURIComponent(url.replace(/\+/g, ' '));
const expr = (text: string) => ({ kind: 'expression', text });

export const VALUES = {
	sourceRevision: 'rev-1',
	variables: [{ name: 'location', file: 'variables.tf', sensitive: false, default: lit('UK South') }],
	resources: [
		{ address: 'azurerm_resource_group.rg', file: 'main.tf', attributes: { name: lit('rg'), location: expr('var.location') }, blocks: [] },
		{ address: 'azurerm_linux_virtual_machine.web', file: 'main.tf', attributes: { size: lit('Standard_D2s_v5'), location: expr('azurerm_resource_group.rg.location'), count: lit(2), admin_password: { kind: 'redacted' } }, blocks: [{ name: 'os_disk', attributes: { storage_account_type: lit('Premium_LRS'), disk_size_gb: lit(100) }, blocks: [] }] },
		{ address: 'azurerm_virtual_network.hub', file: 'main.tf', attributes: { location: expr('azurerm_resource_group.rg.location') }, blocks: [] },
		{ address: 'azurerm_storage_account.logs', file: 'main.tf', attributes: { location: lit('uksouth') }, blocks: [] },
		{ address: 'azurerm_public_ip.lb', file: 'main.tf', attributes: { location: lit('uksouth'), for_each: expr('toset(var.names)') }, blocks: [] },
		{ address: 'aws_instance.app', file: 'aws.tf', attributes: { instance_type: lit('t3.micro') }, blocks: [] },
		{ address: 'google_compute_instance.vm', file: 'gcp.tf', attributes: { machine_type: lit('e2-standard-2'), zone: lit('europe-west2-b') }, blocks: [{ name: 'boot_disk', attributes: {}, blocks: [{ name: 'initialize_params', attributes: { type: lit('pd-balanced'), size: lit(20) }, blocks: [] }] }] },
		{ address: 'data.azurerm_client_config.me', file: 'main.tf', attributes: {}, blocks: [] },
		{ address: 'random_string.suffix', file: 'main.tf', attributes: {}, blocks: [] },
	],
};

test('reads literal values, variable defaults, group locations, zones and counts', () => {
	const parsed = parseCostInputs(VALUES);
	assert.ok(parsed);
	const by = new Map(parsed.inputs.map(input => [input.address, input]));
	assert.equal(by.has('data.azurerm_client_config.me'), false, 'data sources are not costed');
	const vm = by.get('azurerm_linux_virtual_machine.web')!;
	assert.equal(vm.region, 'uksouth');
	assert.equal(vm.regionFrom, 'resourceGroup');
	assert.equal(vm.count, 2);
	assert.equal(vm.values.get('os_disk.disk_size_gb'), 100);
	assert.equal(vm.values.has('admin_password'), false, 'redacted values are never read');
	assert.equal(by.get('azurerm_public_ip.lb')!.count, undefined, 'for_each has no literal count');
	assert.equal(by.get('google_compute_instance.vm')!.region, 'europe-west2');
	assert.equal(by.get('google_compute_instance.vm')!.values.get('boot_disk.initialize_params.size'), 20);
	assert.equal(regionOfZone('us-central1-a'), 'us-central1');
	assert.equal(parseCostInputs({ resources: [] }), undefined);
});

test('maps sizes to the provider meters', () => {
	assert.deepEqual(azureDiskTier('Premium_LRS', 100), { product: 'Premium SSD Managed Disks', sku: 'P10 LRS' });
	assert.deepEqual(azureDiskTier('StandardSSD_ZRS', 30), { product: 'Standard SSD Managed Disks', sku: 'E4 ZRS' });
	assert.deepEqual(azureDiskTier('Standard_LRS', 8), { product: 'Standard HDD Managed Disks', sku: 'S4 LRS' });
	assert.equal(azureDiskTier('PremiumV2_LRS', 100), undefined);
	assert.equal(appServiceSkuName('P1v3'), 'P1 v3');
	assert.equal(appServiceSkuName('B1'), 'B1');
	assert.deepEqual(postgresFlexibleSku('GP_Standard_D2s_v3'), { tier: 'General Purpose', series: 'Dsv3', vcores: 2 });
	assert.deepEqual(postgresFlexibleSku('B_Standard_B1ms'), { tier: 'Burstable', burstable: 'B1MS' });
	assert.deepEqual(gcpMachineShape('n2-standard-4'), { core: 'N2 Instance Core', ram: 'N2 Instance Ram', cpu: 4, ramGb: 16 });
	assert.equal(gcpMachineShape('e2-micro')!.cpu, 0.25);
	assert.equal(gcpMachineShape('n2-custom-4-8192'), undefined);
});

test('usage-billed and unknown types are unpriced with a reason, never zero', () => {
	const parsed = parseCostInputs(VALUES)!;
	const storage = componentsFor(parsed.inputs.find(i => i.address === 'azurerm_storage_account.logs')!);
	assert.equal(storage[0].unpricedReason?.startsWith('Billed by usage'), true);
	const random = componentsFor(parsed.inputs.find(i => i.address === 'random_string.suffix')!);
	assert.equal(random[0].free, true, 'non-cloud helper resources cost nothing');
});

test('builds safe provider queries', () => {
	const url = azureQueryUrl({ cloud: 'azure', serviceName: 'Storage', region: 'uksouth', eq: { productName: 'Premium SSD Managed Disks', skuName: 'P10 LRS' }, unitOfMeasure: '1/Month' }, 'GBP')!;
	assert.match(decode(url), /serviceName eq 'Storage' and armRegionName eq 'uksouth' and priceType eq 'Consumption' and productName eq 'Premium SSD Managed Disks' and skuName eq 'P10 LRS'/);
	assert.equal(azureQueryUrl({ cloud: 'azure', serviceName: 'Storage', region: 'uk south', eq: {}, unitOfMeasure: '1/Month' }, 'USD'), undefined);
	assert.equal(azureQueryUrl({ cloud: 'azure', serviceName: 'Storage', region: 'uksouth', eq: { skuName: "x' or 1 eq 1" }, unitOfMeasure: '1/Month' }, 'USD'), undefined, 'no OData injection');
	const args = awsGetProductsArgs({ cloud: 'aws', serviceCode: 'AmazonEC2', region: 'eu-west-2', filters: { instanceType: 't3.micro' }, unit: 'Hrs' }, 'dev')!;
	assert.deepEqual(args.slice(-3), ['Type=TERM_MATCH,Field=regionCode,Value=eu-west-2', '--profile', 'dev']);
	assert.ok(args.includes('Type=TERM_MATCH,Field=instanceType,Value=t3.micro'));
	assert.equal(awsGetProductsArgs({ cloud: 'aws', serviceCode: 'AmazonEC2', region: 'eu-west-2', filters: { instanceType: 't3.micro;rm -rf' }, unit: 'Hrs' }), undefined);
	assert.equal(decimalOf('0.0960000000'), '0.096');
	assert.equal(decimalOf(1e-7), '0.0000001');
	assert.equal(decimalOf(-1), undefined);
});

const azureItems = [
	{ type: 'Consumption', unitOfMeasure: '1 Hour', currencyCode: 'GBP', retailPrice: 0.0832, meterName: 'D2s v5', skuName: 'D2s v5', productName: 'Virtual Machines Dsv5 Series', isPrimaryMeterRegion: true, effectiveStartDate: '2026-01-01T00:00:00Z', armSkuName: 'Standard_D2s_v5' },
	{ type: 'Consumption', unitOfMeasure: '1 Hour', currencyCode: 'GBP', retailPrice: 0.0181, meterName: 'D2s v5 Spot', skuName: 'D2s v5 Spot', productName: 'Virtual Machines Dsv5 Series', isPrimaryMeterRegion: true, armSkuName: 'Standard_D2s_v5' },
	{ type: 'Consumption', unitOfMeasure: '1 Hour', currencyCode: 'GBP', retailPrice: 0.1568, meterName: 'D2s v5', skuName: 'D2s v5', productName: 'Virtual Machines Dsv5 Series Windows', isPrimaryMeterRegion: true, armSkuName: 'Standard_D2s_v5' },
	{ type: 'Consumption', unitOfMeasure: '1/Month', currencyCode: 'GBP', retailPrice: 15.12, meterName: 'P10 LRS Disk', skuName: 'P10 LRS', productName: 'Premium SSD Managed Disks', isPrimaryMeterRegion: true },
];

function fakeIo(calls: string[]): EngineIo {
	return {
		now: () => new Date('2026-12-13T18:00:00Z'),
		async fetch(url) {
			calls.push(url);
			const filter = decode(url);
			const items = azureItems.filter(item => (/armSkuName eq 'Standard_D2s_v5'/.test(filter) && item.armSkuName) || (/skuName eq 'P10 LRS'/.test(filter) && item.skuName === 'P10 LRS'));
			if (url.startsWith('https://cloudbilling.googleapis.com/')) {
				return { ok: true, status: 200, json: async () => ({ skus: [
					{ skuId: 'AAAA-1', description: 'E2 Instance Core running in London', category: { usageType: 'OnDemand' }, serviceRegions: ['europe-west2'], pricingInfo: [{ effectiveTime: '2026-12-01T00:00:00Z', pricingExpression: { usageUnit: 'h', tieredRates: [{ unitPrice: { currencyCode: 'GBP', units: '0', nanos: 21000000 } }] } }] },
					{ skuId: 'AAAA-2', description: 'E2 Instance Ram running in London', category: { usageType: 'OnDemand' }, serviceRegions: ['europe-west2'], pricingInfo: [{ pricingExpression: { usageUnit: 'GiBy.h', tieredRates: [{ unitPrice: { currencyCode: 'GBP', units: '0', nanos: 2800000 } }] } }] },
					{ skuId: 'AAAA-3', description: 'Spot Preemptible E2 Instance Core running in London', category: { usageType: 'Preemptible' }, serviceRegions: ['europe-west2'], pricingInfo: [{ pricingExpression: { usageUnit: 'h', tieredRates: [{ unitPrice: { currencyCode: 'GBP', units: '0', nanos: 5000000 } }] } }] },
				] }) };
			}
			return { ok: true, status: 200, json: async () => ({ Items: items, NextPageLink: null }) };
		},
		async runAws(args) {
			calls.push(args.join(' '));
			const product = { product: { sku: 'SKU1', attributes: {} }, terms: { OnDemand: { 'SKU1.JRTCKXETXF': { effectiveDate: '2026-11-01T00:00:00Z', priceDimensions: { d: { unit: 'Hrs', description: '$0.0104 per On Demand Linux t3.micro Instance Hour', pricePerUnit: { USD: '0.0104000000' } } } } } } };
			const ebs = { product: { sku: 'SKU2' }, terms: { OnDemand: { t: { priceDimensions: { d: { unit: 'GB-Mo', description: '$0.08 per GB-month of General Purpose (gp3)', pricePerUnit: { USD: '0.0800000000' } } } } } } };
			return { ok: true, stdout: JSON.stringify({ PriceList: [JSON.stringify(args.includes('Type=TERM_MATCH,Field=productFamily,Value=Storage') ? ebs : product)] }) };
		},
		gcpToken: async () => 'ya29.synthetic-token-for-tests',
	};
}

test('canvas badges keep one currency and skip free or unpriced resources', () => {
	const line = (address: string, status: CostLine['status'], monthly?: number, currency = 'GBP'): CostLine => ({
		address, resourceType: 'azurerm_public_ip', cloud: 'azure', regionAssumed: false, component: 'IP', category: 'Networking', service: 'IP', sku: 'Standard', unit: 'hour', status, monthly, assumptions: [],
		...(monthly !== undefined ? { price: { rate: '0.005', currency, source: 'test', retrievedAt: '2026-12-14T00:00:00Z' } } : {}),
	});
	const estimate: CostEstimate = {
		architectureName: 'web', sourceRevision: 'rev', createdAt: '2026-12-14T00:00:00Z',
		lines: [line('azurerm_public_ip.lb', 'priced', 3.65), line('azurerm_virtual_network.hub', 'free'), line('azurerm_storage_account.logs', 'unpriced'), line('aws_instance.app', 'priced', 7.59, 'USD')],
		totals: [], resources: 4, pricedResources: 2, unpricedResources: 1, sourceIssues: [], truncated: false,
	};
	assert.deepEqual(costBadges(estimate, 'GBP'), [{ address: 'azurerm_public_ip.lb', label: '£3.65/mo' }]);
	assert.deepEqual(costBadges(estimate, 'USD'), [{ address: 'aws_instance.app', label: 'US$7.59/mo' }]);
});

test('estimates an architecture end to end with per-currency totals', async () => {
	const parsed = parseCostInputs(VALUES)!;
	const calls: string[] = [];
	const estimate = await estimateCost(parsed.inputs, { architectureName: 'web', sourceRevision: 'rev-1', currency: 'GBP', awsRegion: 'eu-west-2', enabled: { azure: true, aws: true, google: true } }, fakeIo(calls));
	const vm = estimate.lines.find(l => l.address === 'azurerm_linux_virtual_machine.web' && l.component === 'Compute')!;
	assert.equal(vm.status, 'priced');
	assert.equal(vm.price?.rate, '0.0832', 'Linux, not Spot or Windows');
	assert.equal(Math.round(vm.monthly! * 100) / 100, Math.round(0.0832 * 730 * 2 * 100) / 100);
	const disk = estimate.lines.find(l => l.address === 'azurerm_linux_virtual_machine.web' && l.component === 'OS disk')!;
	assert.equal(disk.sku, 'P10 LRS (100 GiB)');
	assert.equal(disk.monthly, 15.12 * 2);
	assert.equal(estimate.lines.find(l => l.address === 'azurerm_public_ip.lb')!.status, 'unpriced', 'for_each count is unknown');
	assert.equal(estimate.lines.find(l => l.address === 'azurerm_virtual_network.hub')!.status, 'free');
	const ec2 = estimate.lines.find(l => l.address === 'aws_instance.app' && l.component === 'Compute')!;
	assert.equal(ec2.price?.currency, 'USD');
	assert.equal(ec2.regionAssumed, true);
	assert.ok(calls.some(c => c.includes('Field=regionCode,Value=eu-west-2')));
	const gcpCpu = estimate.lines.find(l => l.address === 'google_compute_instance.vm' && l.component === 'vCPU')!;
	assert.equal(gcpCpu.price?.rate, '0.021', 'on-demand, not preemptible');
	assert.deepEqual(estimate.totals.map(t => t.currency).sort(), ['GBP', 'USD'], 'currencies are never summed together');
	assert.equal(estimate.unpricedResources >= 2, true);
	assert.equal(resourceTotals(estimate, 'GBP')[0].address, 'azurerm_linux_virtual_machine.web');
	// Only catalogue queries leave the machine: no resource names or file paths.
	assert.equal(calls.some(c => /web|main\.tf|rg/.test(c.replace(/eu-west-2|europe-west2|uksouth|webapp/g, ''))), false);
});

test('a failed source is reported, not priced as zero', async () => {
	const parsed = parseCostInputs(VALUES)!;
	const io: EngineIo = { ...fakeIo([]), runAws: async () => ({ ok: false, stderr: 'Unable to locate credentials', notFound: false }), gcpToken: async () => undefined };
	const estimate = await estimateCost(parsed.inputs, { architectureName: 'web', sourceRevision: 'rev-1', currency: 'GBP', awsRegion: 'us-east-1', enabled: { azure: true, aws: true, google: true } }, io);
	assert.equal(estimate.lines.find(l => l.address === 'aws_instance.app')!.status, 'unpriced');
	assert.ok(estimate.sourceIssues.some(i => /AWS CLI sign-in/.test(i)));
	assert.ok(estimate.sourceIssues.some(i => /gcloud sign-in/.test(i)));
	assert.equal(estimate.totals.some(t => t.currency === 'USD'), false);
});

test('pickers validate provider responses', () => {
	const ref = { cloud: 'azure' as const, serviceName: 'Virtual Machines', region: 'uksouth', eq: {}, unitOfMeasure: '1 Hour', os: 'windows' as const };
	const win = pickAzureItem(azureItems, ref, 'GBP', 'now');
	assert.equal('price' in win && win.price.rate, '0.1568');
	assert.ok('issue' in pickAzureItem([{ type: 'Consumption', unitOfMeasure: '1 Hour', currencyCode: 'GBP', retailPrice: '1e3' }], ref, 'GBP', 'now'));
	assert.ok('issue' in pickAwsPrice({ PriceList: ['not json'] }, { cloud: 'aws', serviceCode: 'AmazonEC2', region: 'us-east-1', filters: {}, unit: 'Hrs' }, 'now'));
	assert.equal(parseGcpSkus({ skus: 'x' }, []), undefined);
	assert.ok('issue' in pickGcpSku([], { cloud: 'google', serviceId: 'x', region: 'europe-west2', descriptionPrefix: 'E2', usageUnit: 'h' }, 'now'));
});

test('exports are spreadsheet-safe and contract-shaped', async () => {
	const parsed = parseCostInputs({ ...VALUES, resources: [{ address: 'azurerm_linux_virtual_machine.web', file: 'main.tf', attributes: { size: lit('Standard_D2s_v5'), location: lit('uksouth') }, blocks: [] }] })!;
	const estimate = await estimateCost(parsed.inputs, { architectureName: '=HYPERLINK("x")', sourceRevision: 'rev', currency: 'GBP', awsRegion: 'us-east-1', enabled: { azure: true, aws: true, google: true } }, fakeIo([]));
	const csv = estimateCsv(estimate);
	assert.doesNotMatch(csv, /,=HYPERLINK/);
	assert.match(csv, /'=HYPERLINK/);
	const records = estimateRecords(estimate) as { amount: { value: string } }[];
	assert.ok(records.length >= 1);
	assert.match(records[0].amount.value, /^\d+(\.\d*[1-9])?$/);
	assert.equal(contractDecimal(12.5), '12.5');
	assert.equal(contractDecimal(100), '100');
	assert.equal(contractId('Standard_D2s_v5 · Linux'), 'Standard_D2s_v5-Linux');
	assert.equal(contractId('123456789012'), undefined);
});

test('every exported record passes the strict cost-data contract parser', async () => {
	const parsed = parseCostInputs(VALUES)!;
	const estimate = await estimateCost(parsed.inputs, { architectureName: 'web', sourceRevision: 'rev-1', currency: 'GBP', awsRegion: 'eu-west-2', enabled: { azure: true, aws: true, google: true } }, fakeIo([]));
	const records = estimateRecords(estimate);
	assert.ok(records.length >= 4);
	for (const record of records) {
		assert.doesNotThrow(() => parseCostRecord(record), JSON.stringify(record));
	}
	const outcome = estimateOutcome(estimate);
	assert.equal(outcome.status, 'partial', 'unpriced resources make the export partial');
	assert.doesNotThrow(() => parseCollectionOutcome(outcome));
	const failed = await estimateCost(parsed.inputs, { architectureName: 'web', sourceRevision: 'rev-1', currency: 'GBP', awsRegion: 'eu-west-2', enabled: { azure: true, aws: true, google: true } }, { ...fakeIo([]), runAws: async () => ({ ok: false, stderr: 'Unable to locate credentials', notFound: false }) });
	assert.ok(estimateOutcome(failed).issues.some(i => i.code === 'PRICE_SOURCE_UNAVAILABLE'));
	assert.doesNotThrow(() => parseCollectionOutcome(estimateOutcome(failed)));
});

test('pages escape file and catalogue text', async () => {
	const parsed = parseCostInputs({ ...VALUES, resources: [{ address: 'azurerm_linux_virtual_machine.x', file: 'main.tf', attributes: { size: lit('<img src=x onerror=alert(1)>'), location: lit('uksouth') }, blocks: [] }] })!;
	const estimate = await estimateCost(parsed.inputs, { architectureName: '<b>arch</b>', sourceRevision: 'rev', currency: 'GBP', awsRegion: 'us-east-1', enabled: { azure: true, aws: true, google: true } }, fakeIo([]));
	const page = { state: 'ready' as const, estimate, period: 'month' as const, currency: 'GBP', awsRegion: 'us-east-1', usesAws: false, now: 0 };
	for (const html of [buildFinOpsDashboardHtml(page, 'n', 'c'), buildFinOpsSidebarHtml(page, 'n', 'c')]) {
		assert.doesNotMatch(html, /<img src=x/);
		assert.doesNotMatch(html, /<b>arch<\/b>/);
	}
	assert.match(buildFinOpsSidebarHtml({ ...page, state: 'empty', estimate: undefined }, 'n', 'c'), /Open an architecture/);
});
