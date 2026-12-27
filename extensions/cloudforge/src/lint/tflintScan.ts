/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// TFLint static analysis & combined architecture lint normalization (TFLint + Trivy).
// Pure TypeScript with zero `vscode` imports so it is directly unit-tested in Node.

import type { TrivyFinding } from '../templates/trivyScan.ts';

export type LintSeverity = 'error' | 'warning' | 'info';

export interface TflintFinding {
	readonly rule: string;
	readonly severity: LintSeverity;
	readonly message: string;
	readonly file: string;
	readonly line?: number;
	readonly column?: number;
	readonly url?: string;
}

export interface TflintSummary {
	readonly errors: number;
	readonly warnings: number;
	readonly info: number;
	readonly total: number;
}

export interface ArchitectureLintFinding {
	readonly tool: 'tflint' | 'trivy';
	readonly severity: LintSeverity;
	readonly code: string;
	readonly message: string;
	readonly file: string;
	readonly line?: number;
	readonly column?: number;
	readonly url?: string;
}

export const MAX_TFLINT_FINDINGS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeText(value: unknown, max = 1024): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) {
		return undefined;
	}
	return trimmed;
}

function positiveInt(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

function safeHttpsUrl(value: unknown): string | undefined {
	const raw = safeText(value, 512);
	if (!raw || !raw.startsWith('https://')) {
		return undefined;
	}
	return raw;
}

/** Rejects absolute paths, Windows drives, parent traversal (`..`), and control chars. */
export function sanitizeRelativeLintFile(value: unknown): string | undefined {
	const raw = safeText(value, 512);
	if (!raw) {
		return undefined;
	}
	const unified = raw.replace(/\\/g, '/').replace(/^\.\//, '');
	if (!unified || unified.startsWith('/') || /^[A-Za-z]:/.test(unified) || unified.includes('\0')) {
		return undefined;
	}
	const segments = unified.split('/');
	if (segments.some(seg => !seg || seg === '.' || seg === '..')) {
		return undefined;
	}
	return unified;
}

function mapTflintSeverity(raw: unknown): LintSeverity | undefined {
	switch (raw) {
		case 'error': return 'error';
		case 'warning': return 'warning';
		case 'notice': return 'info';
		default: return undefined;
	}
}

/** Fixed, shell-free TFLint CLI arguments requesting JSON output without ANSI color. */
export function tflintArgs(configFile?: string): string[] {
	return ['--format=json', '--no-color', ...(configFile ? ['--config=' + configFile] : [])];
}

/**
 * Strictly parses `tflint --format=json` output (`{ issues, errors }`).
 * Malformed entries and path-escaping filenames are dropped; total findings are capped at 500.
 */
export function parseTflintReport(value: unknown): { readonly findings: TflintFinding[]; readonly truncated: boolean } {
	const findings: TflintFinding[] = [];
	if (!isRecord(value)) {
		return { findings, truncated: false };
	}
	let truncated = false;

	if (Array.isArray(value.issues)) {
		for (const item of value.issues) {
			if (findings.length >= MAX_TFLINT_FINDINGS) {
				truncated = true;
				break;
			}
			if (!isRecord(item) || !isRecord(item.rule)) {
				continue;
			}
			const rule = safeText(item.rule.name, 160);
			const severity = mapTflintSeverity(item.rule.severity);
			const message = safeText(item.message, 1024);
			const range = isRecord(item.range) ? item.range : undefined;
			const file = sanitizeRelativeLintFile(range?.filename);
			if (!rule || !severity || !message || !file) {
				continue;
			}
			const start = isRecord(range?.start) ? range.start : undefined;
			const line = positiveInt(start?.line);
			const column = positiveInt(start?.column);
			const url = safeHttpsUrl(item.rule.link);
			findings.push({
				rule,
				severity,
				message,
				file,
				...(line ? { line } : {}),
				...(column ? { column } : {}),
				...(url ? { url } : {}),
			});
		}
	}

	if (!truncated && Array.isArray(value.errors)) {
		for (const item of value.errors) {
			if (findings.length >= MAX_TFLINT_FINDINGS) {
				truncated = true;
				break;
			}
			if (!isRecord(item)) {
				continue;
			}
			const message = safeText(item.message, 1024);
			if (!message) {
				continue;
			}
			const range = isRecord(item.range) ? item.range : undefined;
			const rawFile = range?.filename;
			const file = rawFile !== undefined ? sanitizeRelativeLintFile(rawFile) : 'main.tf';
			if (!file) {
				continue;
			}
			const start = isRecord(range?.start) ? range.start : undefined;
			const line = positiveInt(start?.line);
			const column = positiveInt(start?.column);
			findings.push({
				rule: 'tflint.error',
				severity: 'error',
				message,
				file,
				...(line ? { line } : {}),
				...(column ? { column } : {}),
			});
		}
	}

	return { findings, truncated };
}

/** Why TFLint could not run at all: an error that names no place in a file. */
export function tflintRefusal(stdout: string): string | undefined {
	try {
		const report: unknown = JSON.parse(stdout);
		const errors = isRecord(report) && Array.isArray(report.errors) ? report.errors.filter(isRecord) : [];
		return errors.filter(item => !isRecord(item.range)).map(item => safeText(item.message)).find(message => !!message);
	} catch {
		return undefined;
	}
}

export function summariseTflint(findings: readonly TflintFinding[]): TflintSummary {
	let errors = 0;
	let warnings = 0;
	let info = 0;
	for (const finding of findings) {
		if (finding.severity === 'error') { errors++; }
		else if (finding.severity === 'warning') { warnings++; }
		else { info++; }
	}
	return { errors, warnings, info, total: findings.length };
}

export function describeTflintSummary(summary: TflintSummary): string {
	if (summary.total === 0) {
		return 'No issues found';
	}
	const parts: string[] = [];
	if (summary.errors > 0) {
		parts.push(`${summary.errors} ${summary.errors === 1 ? 'error' : 'errors'}`);
	}
	if (summary.warnings > 0) {
		parts.push(`${summary.warnings} ${summary.warnings === 1 ? 'warning' : 'warnings'}`);
	}
	if (summary.info > 0) {
		parts.push(`${summary.info} ${summary.info === 1 ? 'notice' : 'notices'}`);
	}
	return parts.join(', ');
}

function mapTrivySeverity(severity: TrivyFinding['severity']): LintSeverity {
	switch (severity) {
		case 'CRITICAL':
		case 'HIGH':
			return 'error';
		case 'MEDIUM':
		case 'LOW':
			return 'warning';
		default:
			return 'info';
	}
}

const SEVERITY_RANK: Record<LintSeverity, number> = { error: 0, warning: 1, info: 2 };

/**
 * Combines TFLint and Trivy findings with approved severity separation:
 * - Errors: TFLint `error` + Trivy `CRITICAL` / `HIGH`
 * - Warnings: TFLint `warning` + Trivy `MEDIUM` / `LOW`
 * - Info: TFLint `notice` + Trivy `UNKNOWN`
 */
export function normalizeLintFindings(
	tflintFindings: readonly TflintFinding[],
	trivyFindings: readonly TrivyFinding[],
): {
	readonly findings: ArchitectureLintFinding[];
	readonly counts: TflintSummary;
} {
	const combined: ArchitectureLintFinding[] = [];
	for (const item of tflintFindings) {
		combined.push({
			tool: 'tflint',
			severity: item.severity,
			code: item.rule,
			message: item.message,
			file: item.file,
			...(item.line ? { line: item.line } : {}),
			...(item.column ? { column: item.column } : {}),
			...(item.url ? { url: item.url } : {}),
		});
	}
	for (const item of trivyFindings) {
		const file = sanitizeRelativeLintFile(item.file) ?? 'main.tf';
		const msg = item.message && item.message !== item.title
			? `${item.title}: ${item.message}`
			: item.title;
		combined.push({
			tool: 'trivy',
			severity: mapTrivySeverity(item.severity),
			code: item.id,
			message: `[${item.severity}] ${msg}`,
			file,
			...(item.line ? { line: item.line } : {}),
			...(item.url ? { url: item.url } : {}),
		});
	}
	combined.sort((a, b) =>
		SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
		|| a.file.localeCompare(b.file)
		|| (a.line ?? 0) - (b.line ?? 0)
		|| a.code.localeCompare(b.code)
	);
	let errors = 0;
	let warnings = 0;
	let info = 0;
	for (const item of combined) {
		if (item.severity === 'error') { errors++; }
		else if (item.severity === 'warning') { warnings++; }
		else { info++; }
	}
	return {
		findings: combined,
		counts: { errors, warnings, info, total: combined.length },
	};
}
