/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Usage amounts (GB stored, GB ingested) entered in the FinOps dashboard for resources whose cost
 * depends on usage Terraform does not describe. Kept per architecture in workspace state only:
 * they never leave the machine and never change the .tf files.
 */

/** Amounts by Terraform address, then by usage key (`storedGb`). */
export type UsageByAddress = Readonly<Record<string, Readonly<Record<string, number>>>>;

const MAX_ADDRESSES = 2000;
const MAX_AMOUNT = 1e12;

export function isUsageAmount(value: number): boolean {
	return Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT;
}

/** Reads stored usage, dropping anything malformed. */
export function parseUsage(raw: unknown): UsageByAddress {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return {}; }
	const out: Record<string, Record<string, number>> = {};
	for (const [address, metrics] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_ADDRESSES)) {
		if (address.length > 512 || !metrics || typeof metrics !== 'object' || Array.isArray(metrics)) { continue; }
		const kept: Record<string, number> = {};
		for (const [key, value] of Object.entries(metrics as Record<string, unknown>)) {
			if (/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(key) && typeof value === 'number' && isUsageAmount(value)) { kept[key] = value; }
		}
		if (Object.keys(kept).length) { out[address] = kept; }
	}
	return out;
}

/** Sets or (with undefined) clears one amount, returning a new object. */
export function withUsage(current: UsageByAddress, address: string, key: string, value: number | undefined): UsageByAddress {
	const next: Record<string, Record<string, number>> = {};
	for (const [a, metrics] of Object.entries(current)) { next[a] = { ...metrics }; }
	const metrics = next[address] ?? {};
	if (value === undefined || !isUsageAmount(value)) { delete metrics[key]; } else { metrics[key] = value; }
	if (Object.keys(metrics).length) { next[address] = metrics; } else { delete next[address]; }
	return next;
}

/** A stable short string that changes whenever any amount changes (part of the estimate cache key). */
export function usageFingerprint(usage: UsageByAddress): string {
	const parts = Object.keys(usage).sort().map(address => `${address}=${Object.keys(usage[address]).sort().map(key => `${key}:${usage[address][key]}`).join(',')}`);
	if (!parts.length) { return 'u0'; }
	let hash = 2166136261;
	for (const ch of parts.join(';')) { hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0; }
	return `u${parts.length}-${hash.toString(36)}`;
}
