/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * What CloudForge checks between a plan and its deployment: the company's own rules, which can stop
 * it, and the vCPUs the account may still use in the region, which only warn.
 */

import type { DeploymentDiagnostic } from './deployment.ts';

export interface RuleFinding {
	readonly message: string;
	readonly file: string;
}

export interface PlanRules {
	readonly files: number;
	readonly denied: readonly RuleFinding[];
	readonly warned: readonly RuleFinding[];
}

export type LimitProvider = 'azure' | 'aws' | 'google';

/** Machines that a plan adds. Without a region, the one of the linked account counts. */
export interface PlanNeed {
	readonly provider: LimitProvider;
	readonly region: string;
	readonly size: string;
	readonly count: number;
	readonly spot: boolean;
}

export interface CloudLimit {
	readonly region: string;
	readonly name: string;
	readonly limit: number;
	readonly used: number;
	readonly needed: number;
	readonly enough: boolean;
}

export interface CloudLimits {
	readonly provider: LimitProvider;
	/** `ok`, or why the cloud gave no answer. */
	readonly status: string;
	readonly limits: readonly CloudLimit[];
	readonly unavailable: readonly { readonly region: string; readonly size: string }[];
}

export interface CheckLine {
	readonly tone: 'ok' | 'warn';
	readonly text: string;
}

const providerNames: Readonly<Record<LimitProvider, string>> = { azure: 'Azure', aws: 'AWS', google: 'Google Cloud' };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, max: number): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= max && !/\p{Cc}/u.test(value);
}

function isCount(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isProvider(value: unknown): value is LimitProvider {
	return value === 'azure' || value === 'aws' || value === 'google';
}

function records(value: unknown, max: number): Record<string, unknown>[] {
	return Array.isArray(value) ? value.slice(0, max).filter(isRecord) : [];
}

function parseFindings(value: unknown): RuleFinding[] {
	return records(value, 100).flatMap(item => typeof item.message === 'string' && item.message
		? [{ message: item.message.replace(/\p{Cc}+/gu, ' ').slice(0, 1000), file: isText(item.file, 300) ? item.file : 'policies' }]
		: []);
}

/** `rules` of a plan. There are none when the project has no rules. */
export function parsePlanRules(value: unknown): PlanRules | undefined {
	return isRecord(value) && isCount(value.files)
		? { files: value.files, denied: parseFindings(value.denied), warned: parseFindings(value.warned) }
		: undefined;
}

/** `needs` of a plan. An older service has none. */
export function parsePlanNeeds(value: unknown): PlanNeed[] {
	return records(value, 100).flatMap(item => isProvider(item.provider) && isText(item.size, 64) && isCount(item.count) && item.count > 0
		? [{ provider: item.provider, region: isText(item.region, 64) ? item.region : '', size: item.size, count: item.count, spot: item.spot === true }]
		: []);
}

/** Strictly parses a `checkCloudLimits` reply. */
export function parseCloudLimits(value: unknown): CloudLimits | undefined {
	if (!isRecord(value) || !isProvider(value.provider) || !isText(value.status, 32)) {
		return undefined;
	}
	return {
		provider: value.provider,
		status: value.status,
		limits: records(value.limits, 200).flatMap(row => isText(row.region, 64) && isText(row.name, 160) && isCount(row.limit) && isCount(row.used) && isCount(row.needed)
			? [{ region: row.region, name: row.name, limit: row.limit, used: row.used, needed: row.needed, enough: row.enough === true }]
			: []),
		unavailable: records(value.unavailable, 100).flatMap(row => isText(row.region, 64) && isText(row.size, 64) ? [{ region: row.region, size: row.size }] : []),
	};
}

export function ruleDiagnostics(rules: PlanRules | undefined): DeploymentDiagnostic[] {
	const list = (findings: readonly RuleFinding[], severity: string) => findings.map(({ message, file }) => ({ severity, summary: `Company rule: ${message}`, detail: file }));
	return rules ? [...list(rules.denied, 'error'), ...list(rules.warned, 'warning')] : [];
}

/** What would make the deployment fail halfway. */
export function limitDiagnostics(checked: readonly CloudLimits[]): DeploymentDiagnostic[] {
	return checked.flatMap(({ provider, limits, unavailable }) => [
		...limits.filter(row => !row.enough).map(row => ({
			severity: 'warning',
			summary: `Not enough quota in ${row.region}: this needs ${row.needed} vCPUs of ${row.name}, and ${Math.max(0, row.limit - row.used)} of ${row.limit} are free.`,
			detail: `Choose another size or region, or ask ${providerNames[provider]} for a higher limit.`,
		})),
		...unavailable.map(row => ({
			severity: 'warning',
			summary: `${row.size} is not available to this account in ${row.region}.`,
			detail: 'Choose another size or region.',
		})),
	]);
}

/** One line per check for the Deploy panel. What is wrong is listed with the plan's other findings. */
export function checkLines(rules: PlanRules | undefined, needs: readonly PlanNeed[], checked: readonly CloudLimits[] | undefined): CheckLine[] {
	const lines: CheckLine[] = [];
	if (rules) {
		const problems = rules.denied.length + rules.warned.length;
		lines.push(problems
			? { tone: 'warn', text: `Company rules: ${problems} ${problems === 1 ? 'finding' : 'findings'}` }
			: { tone: 'ok', text: 'Follows the company rules' });
	}
	if (!needs.length || !checked) {
		return lines;
	}
	for (const { provider, status, limits, unavailable } of checked) {
		const name = providerNames[provider];
		if (status !== 'ok') {
			// Rights to deploy do not always include the right to read limits, so this is no problem in itself.
			lines.push({ tone: 'warn', text: `${name} quota not checked: ${status === 'signInRequired' ? 'sign in again' : status === 'denied' ? 'this account may not read it' : status === 'noRegion' ? 'the plan does not say which region' : `${name} gave no answer`}` });
		} else if (unavailable.length || limits.some(row => !row.enough)) {
			lines.push({ tone: 'warn', text: `Not enough ${name} quota` });
		} else if (limits.length) {
			const tightest = limits.reduce((a, b) => b.limit - b.used - b.needed < a.limit - a.used - a.needed ? b : a);
			lines.push({ tone: 'ok', text: `Enough ${name} quota: ${tightest.needed} vCPUs needed, ${tightest.limit - tightest.used} free in ${tightest.region}` });
		}
	}
	return lines;
}
