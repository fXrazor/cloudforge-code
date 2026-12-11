/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Trivy misconfiguration scan: a strict parser for `trivy config --format json` output and a
// small summary, plus the argument list to run it. No vscode imports so it is unit tested in
// Node. Findings name a file, line and rule; the scan is advisory and never blocks adding a
// template. Trivy is an external, optional tool (https://trivy.dev); when it is not installed
// the caller skips the scan and says so.

export type TrivySeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export interface TrivyFinding {
	readonly id: string;
	readonly title: string;
	readonly severity: TrivySeverity;
	readonly message: string;
	/** The Terraform file the finding is in, as Trivy reported it (relative target). */
	readonly file: string;
	readonly line?: number;
	/** The Terraform resource address, when Trivy attributed one. */
	readonly resource?: string;
	readonly url?: string;
}

export interface TrivySummary {
	readonly critical: number;
	readonly high: number;
	readonly medium: number;
	readonly low: number;
	readonly unknown: number;
	readonly total: number;
}

const SEVERITIES: readonly TrivySeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'];
/** A misconfiguration report is capped so a huge scan cannot flood the UI. */
export const MAX_TRIVY_FINDINGS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 512): string | undefined {
	return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

function line(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

/** The `trivy config` arguments for a folder, JSON on stdout. */
export function trivyConfigArgs(folder: string): string[] {
	return ['config', '--quiet', '--format', 'json', folder];
}

/**
 * Parses `trivy config --format json` output. Anything that does not match the documented shape
 * is dropped rather than trusted. Returns the findings and whether the report was truncated.
 */
export function parseTrivyReport(value: unknown): { readonly findings: TrivyFinding[]; readonly truncated: boolean } {
	const findings: TrivyFinding[] = [];
	if (!isRecord(value) || !Array.isArray(value.Results)) {
		return { findings, truncated: false };
	}
	let truncated = false;
	for (const result of value.Results) {
		if (!isRecord(result) || !Array.isArray(result.Misconfigurations)) {
			continue;
		}
		const target = text(result.Target, 1024) ?? '';
		for (const item of result.Misconfigurations) {
			if (findings.length >= MAX_TRIVY_FINDINGS) {
				truncated = true;
				break;
			}
			if (!isRecord(item)) {
				continue;
			}
			const id = text(item.ID, 128);
			const severity = SEVERITIES.includes(item.Severity as TrivySeverity) ? item.Severity as TrivySeverity : undefined;
			if (!id || !severity) {
				continue;
			}
			const cause = isRecord(item.CauseMetadata) ? item.CauseMetadata : undefined;
			const finding: TrivyFinding = {
				id,
				title: text(item.Title, 512) ?? id,
				severity,
				message: text(item.Message, 1024) ?? text(item.Description, 1024) ?? '',
				file: target || 'template',
				...(line(cause?.StartLine) ? { line: line(cause?.StartLine) } : {}),
				...(text(cause?.Resource, 256) ? { resource: text(cause?.Resource, 256) } : {}),
				...(text(item.PrimaryURL, 512) ? { url: text(item.PrimaryURL, 512) } : {}),
			};
			findings.push(finding);
		}
		if (truncated) {
			break;
		}
	}
	return { findings, truncated };
}

/** Counts by severity for a one-line summary. */
export function summariseTrivy(findings: readonly TrivyFinding[]): TrivySummary {
	const counts: Record<TrivySeverity, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };
	for (const finding of findings) {
		counts[finding.severity]++;
	}
	return {
		critical: counts.CRITICAL,
		high: counts.HIGH,
		medium: counts.MEDIUM,
		low: counts.LOW,
		unknown: counts.UNKNOWN,
		total: findings.length,
	};
}

/** A short, plain summary for a non-blocking warning, for example "2 high, 1 medium". */
export function describeTrivySummary(summary: TrivySummary): string {
	if (!summary.total) {
		return 'No issues found';
	}
	const parts: string[] = [];
	if (summary.critical) { parts.push(`${summary.critical} critical`); }
	if (summary.high) { parts.push(`${summary.high} high`); }
	if (summary.medium) { parts.push(`${summary.medium} medium`); }
	if (summary.low) { parts.push(`${summary.low} low`); }
	if (summary.unknown) { parts.push(`${summary.unknown} unknown`); }
	return parts.join(', ');
}

const SEVERITY_RANK: Readonly<Record<TrivySeverity, number>> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, UNKNOWN: 4 };

/** Findings sorted worst-first (critical → unknown), stable within a severity. */
export function sortTrivyFindings(findings: readonly TrivyFinding[]): TrivyFinding[] {
	return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}