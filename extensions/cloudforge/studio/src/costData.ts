/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type DecimalString = string;
export type CurrencyCode = string;
export type ProviderId = 'aws' | 'azure' | 'google';
export type Freshness = 'current' | 'stale' | 'unknown';

export type CostPeriod =
	| { readonly granularity: 'day' | 'month'; readonly startDate: string; readonly endDateExclusive: string; readonly sourceTimeZone?: string }
	| { readonly granularity: 'hour' | 'custom'; readonly startAt: string; readonly endAtExclusive: string };

export type UnitReference =
	| { readonly status: 'canonical'; readonly id: string }
	| { readonly status: 'unrecognized'; readonly providerUnit: string };

export type Money = { readonly value: DecimalString; readonly currency: CurrencyCode };

export type CatalogueProvenance = {
	readonly provider: ProviderId;
	readonly sourceKind: 'public-catalogue';
	readonly catalogueId: string;
	readonly serviceId: string;
	readonly skuId: string;
	readonly region?: string;
	readonly retrievedAt: string;
	readonly freshness: Freshness;
};

export type BillingProvenance = {
	readonly provider: ProviderId;
	readonly sourceKind: 'billing-api' | 'billing-export';
	readonly scopeRef: string;
	readonly nativeMetricId: string;
	readonly semanticBasis: 'actual-net-non-amortized';
	readonly derivation: 'native-net' | 'reported-components';
	readonly retrievedAt: string;
	readonly freshness: Freshness;
	readonly finality: 'provisional' | 'final' | 'unknown';
};

export type EstimateAssumption = {
	readonly name: string;
	readonly value: DecimalString;
	readonly unit: UnitReference;
	readonly origin: 'user' | 'approved-default';
};

export type ComponentCategory = 'charge' | 'credit' | 'adjustment' | 'tax' | 'other';
export type CostComponent = {
	readonly category: ComponentCategory;
	readonly amount: Money;
	readonly includedInNet: boolean;
};

export type ComponentBreakdown =
	| { readonly status: 'reported'; readonly items: readonly CostComponent[] }
	| { readonly status: 'not-reported' };

export type ResourceAttribution =
	| { readonly status: 'verified'; readonly resourceId: string; readonly confidence: 'verified' }
	| { readonly status: 'unmatched' | 'ambiguous' | 'unsupported' };

export type CostRecord =
	| {
		readonly kind: 'catalogue-price';
		readonly unitPrice: Money;
		readonly unit: UnitReference;
		readonly source: CatalogueProvenance;
		readonly effectivePeriod: CostPeriod;
	}
	| {
		readonly kind: 'estimate';
		readonly amount: Money;
		readonly period: CostPeriod;
		readonly assumptions: readonly EstimateAssumption[];
		readonly source: CatalogueProvenance;
		readonly attribution: ResourceAttribution;
	}
	| {
		readonly kind: 'observed-cost';
		readonly netAmount: Money;
		readonly usagePeriod: CostPeriod;
		readonly source: BillingProvenance;
		readonly components: ComponentBreakdown;
		readonly attribution: ResourceAttribution;
	};

export type CostIssue = { readonly code: string; readonly retryable: boolean };
export type CollectionOutcome =
	| { readonly status: 'complete'; readonly records: readonly CostRecord[]; readonly issues: readonly CostIssue[] }
	| { readonly status: 'partial'; readonly records: readonly CostRecord[]; readonly issues: readonly [CostIssue, ...CostIssue[]] }
	| { readonly status: 'unavailable'; readonly issues: readonly [CostIssue, ...CostIssue[]] };

const ISO_4217_CURRENCIES = new Set((
	'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL'
).split(' '));

type JsonObject = Record<string, unknown>;

function invalid(label: string): never {
	throw new Error('Invalid cost data: ' + label);
}

function asObject(value: unknown, allowedKeys: readonly string[], label: string): JsonObject {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) { return invalid(label); }
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) { return invalid(label); }
	const object = value as JsonObject;
	if (Object.keys(object).some(key => !allowedKeys.includes(key))) { return invalid(label); }
	return object;
}

function required(object: JsonObject, key: string, label: string): unknown {
	if (!Object.hasOwn(object, key)) { return invalid(label); }
	return object[key];
}

function text(value: unknown, maxLength: number, label: string): string {
	if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || !/^[\x20-\x7E]+$/.test(value)) {
		return invalid(label);
	}
	return value;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], label: string): T {
	if (typeof value !== 'string' || !choices.includes(value as T)) { return invalid(label); }
	return value as T;
}

function hasAccountNumber(value: string): boolean {
	return /\d{12}/.test(value);
}

function safeIdentifier(value: unknown, label: string): string {
	const result = text(value, 128, label);
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(result) || result.includes('..') || hasAccountNumber(result)) {
		return invalid(label);
	}
	return result;
}

function resourceIdentifier(value: unknown, label: string): string {
	const result = text(value, 128, label);
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(result) || result.includes('..') || /^\d{12}$/.test(result)) {
		return invalid(label);
	}
	return result;
}

function metricIdentifier(value: unknown, label: string): string {
	const result = text(value, 128, label);
	if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(result) || result.startsWith('/') || result.includes('..') || result[1] === ':' || hasAccountNumber(result)) {
		return invalid(label);
	}
	return result;
}

function isUuid(value: string): boolean {
	return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
}

export function parseDecimalString(value: unknown): DecimalString {
	const result = text(value, 64, 'decimal');
	if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?$/.test(result) || result === '-0') {
		return invalid('decimal');
	}
	return result;
}

export function parseCurrencyCode(value: unknown): CurrencyCode {
	const result = text(value, 3, 'currency code');
	if (!/^[A-Z]{3}$/.test(result) || !ISO_4217_CURRENCIES.has(result)) {
		return invalid('currency code');
	}
	return result;
}

function parseMoney(value: unknown): Money {
	const object = asObject(value, ['value', 'currency'], 'money');
	return {
		value: parseDecimalString(required(object, 'value', 'money')),
		currency: parseCurrencyCode(required(object, 'currency', 'money'))
	};
}

function dateParts(value: string): [number, number, number] | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) { return undefined; }
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year === 0 || month < 1 || month > 12) { return undefined; }
	const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
	const daysInMonth = month === 2 ? (leapYear ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
	return day >= 1 && day <= daysInMonth ? [year, month, day] : undefined;
}

function daysFromCivil(year: number, month: number, day: number): number {
	const adjustedYear = year - (month <= 2 ? 1 : 0);
	const era = Math.floor(adjustedYear / 400);
	const yearOfEra = adjustedYear - era * 400;
	const monthOfYear = month + (month > 2 ? -3 : 9);
	const dayOfYear = Math.floor((153 * monthOfYear + 2) / 5) + day - 1;
	const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
	return era * 146097 + dayOfEra;
}

function validTimeZone(value: unknown): string {
	const zone = text(value, 64, 'source time zone');
	const parts = zone.split('/');
	if (parts.some(part => !/^[A-Za-z0-9_+-]+$/.test(part) || part === '.' || part === '..')) {
		return invalid('source time zone');
	}
	return zone;
}

function timestampParts(value: string): { seconds: number; fraction: string } | undefined {
	const match = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,32}))?(Z|z|[+-]\d{2}:\d{2})$/.exec(value);
	if (!match) { return undefined; }
	const date = dateParts(match[1]);
	const hour = Number(match[2]);
	const minute = Number(match[3]);
	const second = Number(match[4]);
	if (!date || hour > 23 || minute > 59 || second > 60) { return undefined; }
	let offsetMinutes = 0;
	if (match[6] !== 'Z' && match[6] !== 'z') {
		if (match[6] === '-00:00') { return undefined; }
		const offsetHour = Number(match[6].slice(1, 3));
		const offsetMinute = Number(match[6].slice(4, 6));
		if (offsetHour > 23 || offsetMinute > 59) { return undefined; }
		offsetMinutes = (match[6][0] === '+' ? 1 : -1) * (offsetHour * 60 + offsetMinute);
	}
	const seconds = daysFromCivil(...date) * 86400 + hour * 3600 + minute * 60 + second - offsetMinutes * 60;
	return { seconds, fraction: (match[5] ?? '').replace(/0+$/, '') };
}

function parseTimestamp(value: unknown, label: string): string {
	const result = text(value, 64, label);
	if (!timestampParts(result)) { return invalid(label); }
	return result;
}

function timestampIsBefore(start: string, end: string): boolean {
	const first = timestampParts(start);
	const second = timestampParts(end);
	if (!first || !second) { return false; }
	if (first.seconds !== second.seconds) { return first.seconds < second.seconds; }
	const width = Math.max(first.fraction.length, second.fraction.length);
	const firstFraction = first.fraction.padEnd(width, '0');
	const secondFraction = second.fraction.padEnd(width, '0');
	return firstFraction < secondFraction;
}

export function parseCostPeriod(value: unknown): CostPeriod {
	const object = asObject(value, [
		'granularity', 'startDate', 'endDateExclusive', 'sourceTimeZone', 'startAt', 'endAtExclusive'
	], 'period');
	const granularity = oneOf(required(object, 'granularity', 'period'), ['day', 'month', 'hour', 'custom'] as const, 'period granularity');
	if (granularity === 'day' || granularity === 'month') {
		const allowed = ['granularity', 'startDate', 'endDateExclusive', 'sourceTimeZone'];
		asObject(value, allowed, 'date period');
		const startDate = text(required(object, 'startDate', 'date period'), 10, 'start date');
		const endDateExclusive = text(required(object, 'endDateExclusive', 'date period'), 10, 'end date');
		if (!dateParts(startDate) || !dateParts(endDateExclusive) || startDate >= endDateExclusive) { return invalid('date period'); }
		return {
			granularity,
			startDate,
			endDateExclusive,
			...(Object.hasOwn(object, 'sourceTimeZone') ? { sourceTimeZone: validTimeZone(object.sourceTimeZone) } : {})
		};
	}
	const allowed = ['granularity', 'startAt', 'endAtExclusive'];
	asObject(value, allowed, 'timestamp period');
	const startAt = parseTimestamp(required(object, 'startAt', 'timestamp period'), 'start timestamp');
	const endAtExclusive = parseTimestamp(required(object, 'endAtExclusive', 'timestamp period'), 'end timestamp');
	if (!timestampIsBefore(startAt, endAtExclusive)) { return invalid('timestamp period'); }
	return { granularity, startAt, endAtExclusive };
}

export function parseUnitReference(value: unknown): UnitReference {
	const object = asObject(value, ['status', 'id', 'providerUnit'], 'unit');
	const status = oneOf(required(object, 'status', 'unit'), ['canonical', 'unrecognized'] as const, 'unit status');
	if (status === 'canonical') {
		asObject(value, ['status', 'id'], 'canonical unit');
		const id = text(required(object, 'id', 'canonical unit'), 64, 'canonical unit');
		if (!/^[a-z][a-z0-9-]*$/.test(id)) { return invalid('canonical unit'); }
		return { status, id };
	}
	asObject(value, ['status', 'providerUnit'], 'unrecognized unit');
	const providerUnit = text(required(object, 'providerUnit', 'unrecognized unit'), 64, 'provider unit');
	if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(providerUnit) || providerUnit.endsWith('/') || providerUnit.split('/').some(part => !part || part === '.' || part === '..')) {
		return invalid('provider unit');
	}
	return { status, providerUnit };
}

function parseProvider(value: unknown): ProviderId {
	return oneOf(value, ['aws', 'azure', 'google'] as const, 'provider');
}

function parseFreshness(value: unknown): Freshness {
	return oneOf(value, ['current', 'stale', 'unknown'] as const, 'freshness');
}

function parseCatalogueProvenance(value: unknown): CatalogueProvenance {
	const object = asObject(value, [
		'provider', 'sourceKind', 'catalogueId', 'serviceId', 'skuId', 'region', 'retrievedAt', 'freshness'
	], 'catalogue provenance');
	if (required(object, 'sourceKind', 'catalogue provenance') !== 'public-catalogue') { return invalid('catalogue source kind'); }
	return {
		provider: parseProvider(required(object, 'provider', 'catalogue provenance')),
		sourceKind: 'public-catalogue',
		catalogueId: safeIdentifier(required(object, 'catalogueId', 'catalogue provenance'), 'catalogue identifier'),
		serviceId: safeIdentifier(required(object, 'serviceId', 'catalogue provenance'), 'service identifier'),
		skuId: safeIdentifier(required(object, 'skuId', 'catalogue provenance'), 'SKU identifier'),
		...(Object.hasOwn(object, 'region') ? { region: safeIdentifier(object.region, 'region') } : {}),
		retrievedAt: parseTimestamp(required(object, 'retrievedAt', 'catalogue provenance'), 'retrieval timestamp'),
		freshness: parseFreshness(required(object, 'freshness', 'catalogue provenance'))
	};
}

function parseBillingProvenance(value: unknown): BillingProvenance {
	const object = asObject(value, [
		'provider', 'sourceKind', 'scopeRef', 'nativeMetricId', 'semanticBasis', 'derivation', 'retrievedAt', 'freshness', 'finality'
	], 'billing provenance');
	const sourceKind = oneOf(required(object, 'sourceKind', 'billing provenance'), ['billing-api', 'billing-export'] as const, 'billing source kind');
	const semanticBasis = required(object, 'semanticBasis', 'billing provenance');
	if (semanticBasis !== 'actual-net-non-amortized') { return invalid('metric semantic basis'); }
	const derivation = oneOf(required(object, 'derivation', 'billing provenance'), ['native-net', 'reported-components'] as const, 'metric derivation');
	const scopeRef = text(required(object, 'scopeRef', 'billing provenance'), 42, 'scope reference');
	if (!/^scope-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(scopeRef)) {
		return invalid('scope reference');
	}
	return {
		provider: parseProvider(required(object, 'provider', 'billing provenance')),
		sourceKind,
		scopeRef,
		nativeMetricId: metricIdentifier(required(object, 'nativeMetricId', 'billing provenance'), 'native metric identifier'),
		semanticBasis: 'actual-net-non-amortized',
		derivation,
		retrievedAt: parseTimestamp(required(object, 'retrievedAt', 'billing provenance'), 'retrieval timestamp'),
		freshness: parseFreshness(required(object, 'freshness', 'billing provenance')),
		finality: oneOf(required(object, 'finality', 'billing provenance'), ['provisional', 'final', 'unknown'] as const, 'finality')
	};
}

function parseAttribution(value: unknown): ResourceAttribution {
	const object = asObject(value, ['status', 'resourceId', 'confidence'], 'attribution');
	const status = oneOf(required(object, 'status', 'attribution'), ['verified', 'unmatched', 'ambiguous', 'unsupported'] as const, 'attribution status');
	if (status === 'verified') {
		asObject(value, ['status', 'resourceId', 'confidence'], 'verified attribution');
		const resourceId = resourceIdentifier(required(object, 'resourceId', 'verified attribution'), 'resource identifier');
		if (required(object, 'confidence', 'verified attribution') !== 'verified') { return invalid('attribution confidence'); }
		return { status, resourceId, confidence: 'verified' };
	}
	asObject(value, ['status'], 'unverified attribution');
	return { status };
}

function parseAssumption(value: unknown): EstimateAssumption {
	const object = asObject(value, ['name', 'value', 'unit', 'origin'], 'estimate assumption');
	const amount = parseDecimalString(required(object, 'value', 'estimate assumption'));
	if (amount.startsWith('-')) { return invalid('negative estimate assumption'); }
	return {
		name: safeIdentifier(required(object, 'name', 'estimate assumption'), 'assumption name'),
		value: amount,
		unit: parseUnitReference(required(object, 'unit', 'estimate assumption')),
		origin: oneOf(required(object, 'origin', 'estimate assumption'), ['user', 'approved-default'] as const, 'assumption origin')
	};
}

function parseComponent(value: unknown): CostComponent {
	const object = asObject(value, ['category', 'amount', 'includedInNet'], 'cost component');
	const includedInNet = required(object, 'includedInNet', 'cost component');
	if (typeof includedInNet !== 'boolean') { return invalid('component inclusion'); }
	return {
		category: oneOf(required(object, 'category', 'cost component'), ['charge', 'credit', 'adjustment', 'tax', 'other'] as const, 'component category'),
		amount: parseMoney(required(object, 'amount', 'cost component')),
		includedInNet
	};
}

function parseComponents(value: unknown): ComponentBreakdown {
	const object = asObject(value, ['status', 'items'], 'component breakdown');
	const status = oneOf(required(object, 'status', 'component breakdown'), ['reported', 'not-reported'] as const, 'component status');
	if (status === 'not-reported') {
		asObject(value, ['status'], 'unreported component breakdown');
		return { status };
	}
	asObject(value, ['status', 'items'], 'reported component breakdown');
	const items = required(object, 'items', 'component breakdown');
	if (!Array.isArray(items) || items.length > 128) { return invalid('component list'); }
	return { status, items: items.map(parseComponent) };
}

function parseIssue(value: unknown): CostIssue {
	const object = asObject(value, ['code', 'retryable'], 'cost issue');
	const code = text(required(object, 'code', 'cost issue'), 64, 'issue code');
	if (!/^[A-Z][A-Z0-9_]*$/.test(code)) { return invalid('issue code'); }
	const retryable = required(object, 'retryable', 'cost issue');
	if (typeof retryable !== 'boolean') { return invalid('issue retryable'); }
	return { code, retryable };
}

function parseRecords(value: unknown): CostRecord[] {
	if (!Array.isArray(value) || value.length > 256) { return invalid('cost record list'); }
	return value.map(parseCostRecord);
}

function parseIssues(value: unknown): CostIssue[] {
	if (!Array.isArray(value) || value.length > 64) { return invalid('cost issue list'); }
	return value.map(parseIssue);
}

export function parseCostRecord(value: unknown): CostRecord {
	const object = asObject(value, [
		'kind', 'unitPrice', 'unit', 'source', 'effectivePeriod', 'amount', 'period', 'assumptions', 'attribution',
		'netAmount', 'usagePeriod', 'components'
	], 'cost record');
	const kind = oneOf(required(object, 'kind', 'cost record'), ['catalogue-price', 'estimate', 'observed-cost'] as const, 'cost record kind');
	if (kind === 'catalogue-price') {
		asObject(value, ['kind', 'unitPrice', 'unit', 'source', 'effectivePeriod'], 'catalogue price');
		const unitPrice = parseMoney(required(object, 'unitPrice', 'catalogue price'));
		if (unitPrice.value.startsWith('-')) { return invalid('negative catalogue price'); }
		return {
			kind,
			unitPrice,
			unit: parseUnitReference(required(object, 'unit', 'catalogue price')),
			source: parseCatalogueProvenance(required(object, 'source', 'catalogue price')),
			effectivePeriod: parseCostPeriod(required(object, 'effectivePeriod', 'catalogue price'))
		};
	}
	if (kind === 'estimate') {
		asObject(value, ['kind', 'amount', 'period', 'assumptions', 'source', 'attribution'], 'estimate');
		const amount = parseMoney(required(object, 'amount', 'estimate'));
		if (amount.value.startsWith('-')) { return invalid('negative estimate'); }
		const assumptions = required(object, 'assumptions', 'estimate');
		if (!Array.isArray(assumptions) || assumptions.length > 128) { return invalid('estimate assumptions'); }
		return {
			kind,
			amount,
			period: parseCostPeriod(required(object, 'period', 'estimate')),
			assumptions: assumptions.map(parseAssumption),
			source: parseCatalogueProvenance(required(object, 'source', 'estimate')),
			attribution: parseAttribution(required(object, 'attribution', 'estimate'))
		};
	}
	asObject(value, ['kind', 'netAmount', 'usagePeriod', 'source', 'components', 'attribution'], 'observed cost');
	return {
		kind,
		netAmount: parseMoney(required(object, 'netAmount', 'observed cost')),
		usagePeriod: parseCostPeriod(required(object, 'usagePeriod', 'observed cost')),
		source: parseBillingProvenance(required(object, 'source', 'observed cost')),
		components: parseComponents(required(object, 'components', 'observed cost')),
		attribution: parseAttribution(required(object, 'attribution', 'observed cost'))
	};
}

export function parseCollectionOutcome(value: unknown): CollectionOutcome {
	const object = asObject(value, ['status', 'records', 'issues'], 'collection outcome');
	const status = oneOf(required(object, 'status', 'collection outcome'), ['complete', 'partial', 'unavailable'] as const, 'collection status');
	const issues = parseIssues(required(object, 'issues', 'collection outcome'));
	if (status === 'complete') {
		asObject(value, ['status', 'records', 'issues'], 'complete collection');
		return { status, records: parseRecords(required(object, 'records', 'complete collection')), issues };
	}
	if (issues.length === 0) { return invalid('collection issue required'); }
	if (status === 'partial') {
		asObject(value, ['status', 'records', 'issues'], 'partial collection');
		return {
			status,
			records: parseRecords(required(object, 'records', 'partial collection')),
			issues: issues as [CostIssue, ...CostIssue[]]
		};
	}
	asObject(value, ['status', 'issues'], 'unavailable collection');
	return { status, issues: issues as [CostIssue, ...CostIssue[]] };
}
