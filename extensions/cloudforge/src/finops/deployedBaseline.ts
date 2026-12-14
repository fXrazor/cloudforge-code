/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The list-price estimate of what CloudForge last deployed for an architecture, kept so a new plan
 * can show what it changes in monthly cost. It is the estimate of the files that were applied, not
 * observed cloud cost, and it is forgotten when a deployment fails or is interrupted (what is
 * deployed is then unknown). Kept in workspace state; holds no values, only addresses and amounts.
 */

export interface BaselineCost {
	readonly monthly?: number;
	readonly partial: boolean;
	readonly free: boolean;
}

export interface DeployedBaseline {
	readonly sourceRevision: string;
	readonly currency: string;
	readonly recordedAt: number;
	/** Keyed by resource address without index (`type.name`, `module.m.type.name`). */
	readonly items: Readonly<Record<string, BaselineCost>>;
}

export const BASELINE_KEY_PREFIX = 'cloudforge.finops.deployedBaseline.';
const MAX_ITEMS = 4000;

export function baselineKey(architectureName: string): string {
	return BASELINE_KEY_PREFIX + architectureName;
}

export function makeBaseline(sourceRevision: string, currency: string, costs: ReadonlyMap<string, BaselineCost> | undefined, recordedAt: number): DeployedBaseline {
	const items: Record<string, BaselineCost> = {};
	for (const [address, cost] of [...(costs ?? new Map()).entries()].slice(0, MAX_ITEMS)) {
		items[address] = { ...(cost.monthly !== undefined ? { monthly: cost.monthly } : {}), partial: cost.partial, free: cost.free };
	}
	return { sourceRevision, currency, recordedAt, items };
}

/** Reads a stored baseline, dropping anything malformed. */
export function parseBaseline(value: unknown): DeployedBaseline | undefined {
	if (!value || typeof value !== 'object') { return undefined; }
	const v = value as Record<string, unknown>;
	if (typeof v.sourceRevision !== 'string' || typeof v.currency !== 'string' || typeof v.recordedAt !== 'number' || !v.items || typeof v.items !== 'object') { return undefined; }
	const items: Record<string, BaselineCost> = {};
	for (const [address, raw] of Object.entries(v.items as Record<string, unknown>).slice(0, MAX_ITEMS)) {
		if (!raw || typeof raw !== 'object') { continue; }
		const r = raw as Record<string, unknown>;
		if (typeof r.partial !== 'boolean' || typeof r.free !== 'boolean' || (r.monthly !== undefined && (typeof r.monthly !== 'number' || !Number.isFinite(r.monthly)))) { continue; }
		items[address] = { ...(typeof r.monthly === 'number' ? { monthly: r.monthly } : {}), partial: r.partial, free: r.free };
	}
	return { sourceRevision: v.sourceRevision, currency: v.currency, recordedAt: v.recordedAt, items };
}
