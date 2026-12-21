/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Single source of truth for architecture findings (errors + warnings).
 *
 * Merges host-side diagnostics (graph snapshot, Rust validation, Terraform/OpenTofu validate -json)
 * with Studio-local checks (name, field issues, CIDR ranges, subnet containment, security rules,
 * policies, outputs, network overlaps).
 *
 * Both the Studio webview and the CloudForge side panel import from here so they always show
 * identical error/warning counts for the same architecture.
 */
import { projectHostDiagnostics } from './serviceAdapter.ts';
import { architectureDiagnostics, type Diagnostic } from './diagnostics.ts';
import type { Architecture } from './model.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { HostGraphSnapshot, HostValidationRun, HostEngineValidateReport } from './webviewBridge.ts';

export interface UnifiedDiagnosticsResult {
	readonly findings: readonly Diagnostic[];
	readonly errorCount: number;
	readonly warningCount: number;
}

/** Compute the unified findings array and derived error/warning counts. */
export function computeUnifiedDiagnostics(
	architecture: Architecture,
	liveSchemas: LiveSchemaMap,
	hostSnapshot: HostGraphSnapshot | null | undefined,
	validationRun: HostValidationRun | null | undefined,
	engineReport: HostEngineValidateReport | null | undefined
): UnifiedDiagnosticsResult {
	const currentRevision = hostSnapshot?.sourceRevision;
	const hostFindings = projectHostDiagnostics(architecture, hostSnapshot ?? null, validationRun ?? null, engineReport ?? null, currentRevision);
	const localFindings = architectureDiagnostics(architecture, liveSchemas);
	const findings = [...hostFindings, ...localFindings];
	return {
		findings,
		errorCount: findings.filter(item => item.severity === 'error').length,
		warningCount: findings.filter(item => item.severity === 'warning').length,
	};
}

/** Host-side findings only (graph + Rust validation + Terraform CLI validate). Useful for
 *  contexts that don't have the full Studio architecture model (e.g. the side panel webview
 *  rendered in the extension host). */
export function computeHostDiagnosticsCount(
	architecture: Architecture,
	hostSnapshot: HostGraphSnapshot | null | undefined,
	validationRun: HostValidationRun | null | undefined,
	engineReport: HostEngineValidateReport | null | undefined
): { errorCount: number; warningCount: number } {
	const currentRevision = hostSnapshot?.sourceRevision;
	const hostFindings = projectHostDiagnostics(architecture, hostSnapshot ?? null, validationRun ?? null, engineReport ?? null, currentRevision);
	return {
		errorCount: hostFindings.filter(item => item.severity === 'error').length,
		warningCount: hostFindings.filter(item => item.severity === 'warning').length,
	};
}
