/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combinedTotal, convert, parseEcbRates, parseStoredRates } from '../src/finops/fx.ts';
import { fxBlock, type FinOpsPage } from '../src/finops/html.ts';

// The shape of https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml (rates illustrative).
const ECB = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
	<gesmes:subject>Reference rates</gesmes:subject>
	<gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender>
	<Cube>
		<Cube time='2026-12-11'>
			<Cube currency='USD' rate='1.0500'/>
			<Cube currency='JPY' rate='160.12'/>
			<Cube currency='GBP' rate='0.84000'/>
			<Cube currency='BAD' rate='-1'/>
		</Cube>
	</Cube>
</gesmes:Envelope>`;

const page = (fx: FinOpsPage['fx']): FinOpsPage => ({ state: 'ready', period: 'month', currency: 'GBP', awsRegion: 'us-east-1', usesAws: true, now: 0, fx });

test('reads the ECB daily reference rates and nothing else', () => {
	const rates = parseEcbRates(ECB, '2026-12-14T09:00:00Z')!;
	assert.equal(rates.date, '2026-12-11');
	assert.deepEqual(rates.perEur, { EUR: 1, USD: 1.05, JPY: 160.12, GBP: 0.84 });
	assert.equal(parseEcbRates('<html>blocked</html>', 'now'), undefined);
	assert.deepEqual(parseStoredRates(JSON.parse(JSON.stringify(rates))), rates);
	assert.equal(parseStoredRates({ date: 'x', perEur: {}, retrievedAt: 'now' }), undefined);
	assert.equal(convert(105, 'USD', 'GBP', rates)!.toFixed(2), '84.00');
	assert.equal(convert(1, 'TWD', 'GBP', rates), undefined);
});

test('a combined total is offered only for several currencies, and never as a partial sum', () => {
	const rates = parseEcbRates(ECB, 'now')!;
	assert.equal(combinedTotal([{ currency: 'GBP', monthly: 10 }], 'GBP', rates), undefined);
	const both = combinedTotal([{ currency: 'GBP', monthly: 100 }, { currency: 'USD', monthly: 105 }], 'GBP', rates)!;
	assert.ok(both.ok && Math.abs(both.monthly - 184) < 1e-9);
	assert.deepEqual(both.ok && both.converted, ['USD']);
	const missing = combinedTotal([{ currency: 'TWD', monthly: 100 }, { currency: 'USD', monthly: 1 }], 'GBP', rates)!;
	assert.deepEqual(!missing.ok && missing.missing, ['TWD']);
});

test('the dashboard labels converted totals and asks before fetching rates', () => {
	const totals = [{ currency: 'GBP', monthly: 100 }, { currency: 'USD', monthly: 105 }];
	assert.equal(fxBlock([totals[0]], page({ enabled: false })), '');
	assert.match(fxBlock(totals, page({ enabled: false })), /data-action="convertOn"/);
	assert.match(fxBlock(totals, page({ enabled: true })), /Fetching reference rates/);
	assert.match(fxBlock(totals, page({ enabled: true, issue: 'the ECB reference rates could not be fetched (offline or blocked).' })), /No combined total/);
	const shown = fxBlock(totals, page({ enabled: true, rates: parseEcbRates(ECB, 'now')! }));
	assert.match(shown, /≈/);
	assert.match(shown, />converted</);
	assert.match(shown, /ECB euro reference rates of 11 Dec 2026/);
	assert.match(shown, /£184\.00/);
	assert.match(shown, /data-action="convertOff"/);
});
