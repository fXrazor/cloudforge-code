import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure deterministic, secret-free Source-Backed Next-Step Guidance engine (M6 T17).
// Grounds every recommendation in explicit evidence provenance, freshness, and boundaries;
// never calls AI/network services, never mutates state, and never emits success-shaped fallbacks
// when evidence is unavailable. Zero React or DOM dependencies.

import type { Architecture, Resource } from './model.ts';
import { isStaleDiagnostic, type Diagnostic } from './diagnostics.ts';
import type { SourceFieldConflict } from './sourceConflicts.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { hasTerraformExtras } from './additionalTerraform.ts';
import { resourceSourceFile } from './terraformProjection.ts';
import { resourceDefinition } from './fixture.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import type {
	HostDependencyReport,
	HostEngineValidateReport,
	HostExportAuditReport,
	HostValidationRun,
} from './webviewBridge.ts';

export type GuidanceEvidenceClass =
	| 'source-fact'
	| 'schema-fact'
	| 'local-check'
	| 'engine-result'
	| 'unavailable';

export type GuidanceFreshness =
	| 'current'
	| 'provisional-buffer'
	| 'stale'
	| 'unavailable';

export type GuidanceActionKind =
	| 'review-conflicts'
	| 'refresh-source'
	| 'open-source'
	| 'reveal-issue'
	| 'open-save-review'
	| 'focus-parameters'
	| 'focus-code';

export interface GuidanceAction {
	readonly kind: GuidanceActionKind;
	readonly label: string;
	readonly diagnostic?: Diagnostic;
	readonly fieldPath?: string;
}

export interface NextStepGuidance {
	readonly id: string;
	readonly evidenceClass: GuidanceEvidenceClass;
	readonly freshness: GuidanceFreshness;
	readonly sourceIdentity: string;
	readonly title: string;
	readonly why: string;
	readonly doesNotEstablish: string;
	readonly action?: GuidanceAction;
}

export interface ArchitectureGuidanceInput {
	readonly isHosted: boolean;
	readonly architecture: Architecture;
	readonly diskSourceRevision?: string;
	readonly canvasDirty: boolean;
	readonly liveProjection: LiveProjectionState;
	readonly pendingConflicts: readonly SourceFieldConflict[];
	readonly diagnostics: readonly Diagnostic[];
	readonly validationRun?: HostValidationRun | null;
	readonly engineReport?: HostEngineValidateReport | null;
	readonly dependencyReport?: HostDependencyReport | null;
	readonly exportAuditReport?: HostExportAuditReport | null;
}

export interface ResourceGuidanceInput {
	readonly resource: Resource;
	readonly architecture: Architecture;
	readonly diskSourceRevision?: string;
	readonly liveProjection: LiveProjectionState;
	readonly pendingConflicts: readonly SourceFieldConflict[];
	readonly diagnostics: readonly Diagnostic[];
	readonly liveSchemas?: LiveSchemaMap;
	readonly hasSource?: boolean;
}

function shortRev(revision?: string): string {
	return revision ? `rev ${revision.slice(0, 8)}` : 'no disk revision';
}

function normalizePath(file: string): string {
	return file.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

function matchesFile(candidate: string, target: string): boolean {
	const a = normalizePath(candidate);
	const b = normalizePath(target);
	return a === b || a.endsWith('/' + b) || b.endsWith('/' + a);
}

function diagnosticPriority(item: Diagnostic): number {
	if (item.source === 'cli') { return 0; }
	if (item.source === 'validation') { return 1; }
	if (item.source === 'graph') { return 2; }
	return 3;
}

/**
 * Evaluates one deterministic, evidence-backed next step for the architecture.
 * Strictly follows priority order and never returns a success-shaped fallback when evidence
 * is missing, stale, or unavailable.
 */
export function evaluateArchitectureGuidance(input: ArchitectureGuidanceInput): NextStepGuidance {
	const diskId = shortRev(input.diskSourceRevision);

	// 1. Unresolved same-field conflicts always take highest priority
	if (input.pendingConflicts.length > 0) {
		const count = input.pendingConflicts.length;
		const fields = input.pendingConflicts.slice(0, 3).map(c => `${c.resourceLabel}.${c.fieldPath}`).join(', ');
		return {
			id: 'arch-conflicts',
			evidenceClass: 'source-fact',
			freshness: 'stale',
			sourceIdentity: diskId,
			title: count === 1 ? 'Review 1 source conflict before saving' : `Review ${count} source conflicts before saving`,
			why: `Both Studio and Terraform source changed the same field(s) (${fields}${count > 3 ? ` and ${count - 3} more` : ''}). Both values are preserved until you choose which to keep.`,
			doesNotEstablish: 'No files have been overwritten and no validation or plan has run.',
			action: { kind: 'review-conflicts', label: 'Review conflicts' },
		};
	}

	// 2. Invalid unsaved editor buffer (canvas retained last-valid projection)
	if (input.liveProjection.status === 'invalid-stale') {
		const files = input.liveProjection.invalidFiles.length > 0
			? input.liveProjection.invalidFiles.map(f => f.documentVersion !== undefined ? `${f.relativePath} (v${f.documentVersion})` : f.relativePath).join(', ')
			: input.liveProjection.dirtyFiles.join(', ') || 'an open Terraform buffer';
		return {
			id: 'arch-invalid-buffer',
			evidenceClass: 'source-fact',
			freshness: 'stale',
			sourceIdentity: `${diskId} · unsaved ${files}`,
			title: 'Fix syntax errors in the unsaved editor buffer',
			why: `Unsaved edits in ${files} could not be parsed. Studio retained the last valid projection marked stale rather than dropping resources.`,
			doesNotEstablish: 'Saved disk files have not changed; diagnostics reflect unsaved editor text only.',
			action: { kind: 'refresh-source', label: 'Refresh from disk' },
		};
	}

	// 3. Stale disk drift while projecting unsaved buffers
	if (input.liveProjection.status === 'stale') {
		return {
			id: 'arch-stale-drift',
			evidenceClass: 'source-fact',
			freshness: 'stale',
			sourceIdentity: diskId,
			title: 'Refresh workspace source after disk change',
			why: 'Workspace files changed on disk while projecting unsaved editor buffers. Refresh to align Studio with the latest disk revision before editing or saving.',
			doesNotEstablish: 'Studio does not auto-merge disk drift into unsaved buffers.',
			action: { kind: 'refresh-source', label: 'Refresh from disk' },
		};
	}

	// 4. Live unsaved editor buffers driving provisional Studio view
	if (input.liveProjection.status === 'live' || input.liveProjection.status === 'partial') {
		const files = input.liveProjection.dirtyFiles.join(', ') || 'open editor files';
		const snap = input.liveProjection.ephemeralSnapshotKey ? `buffer ${input.liveProjection.ephemeralSnapshotKey.slice(0, 8)}` : 'unsaved buffer';
		return {
			id: 'arch-live-buffer',
			evidenceClass: 'source-fact',
			freshness: 'provisional-buffer',
			sourceIdentity: `${diskId} · ${snap}`,
			title: 'Save or revert unsaved editor buffers before saving from Studio',
			why: `Studio is showing a live provisional projection from unsaved edits in ${files}. Guarded Studio saves to those files stay blocked until the editor buffers are saved or reverted.`,
			doesNotEstablish: 'Unsaved editor buffers are not persisted on disk and have not been validated by Terraform or a cloud provider.',
		};
	}

	// 5. Active errors (strictly separated from warnings; origin-aware)
	const errors = input.diagnostics
		.filter(item => item.severity === 'error')
		.sort((a, b) => diagnosticPriority(a) - diagnosticPriority(b));
	if (errors.length > 0) {
		const top = errors[0];
		const stale = isStaleDiagnostic(top, input.architecture, input.diskSourceRevision);
		const isEngine = top.source === 'cli' || top.source === 'validation';
		const originLabel = top.source === 'cli'
			? (input.engineReport ? `${input.engineReport.engine === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${input.engineReport.engineVersion} validate` : 'CLI validate')
			: top.source === 'validation'
				? 'Rust service validation'
				: 'Local Studio checks';
		return {
			id: `arch-error-${top.id}`,
			evidenceClass: isEngine ? 'engine-result' : 'local-check',
			freshness: stale ? 'stale' : 'current',
			sourceIdentity: `${originLabel} · ${shortRev(top.sourceRevision ?? input.diskSourceRevision)}`,
			title: errors.length === 1
				? `Resolve 1 error from ${originLabel}`
				: `Resolve ${errors.length} errors (starting with ${originLabel})`,
			why: stale
				? `${top.message} (This check ran on an earlier source revision; re-run validation after fixing or refreshing.)`
				: top.message,
			doesNotEstablish: isEngine
				? 'Engine/service validation checks configuration syntax and local schemas only; it does not validate remote cloud APIs or apply changes.'
				: 'Local Studio checks use catalogue metadata only; Terraform and cloud provider validation have not run.',
			action: { kind: 'reveal-issue', label: 'Inspect first error', diagnostic: top },
		};
	}

	// 6. Unsaved Studio draft changes ready for guarded review
	if (input.isHosted && input.diskSourceRevision && input.canvasDirty) {
		return {
			id: 'arch-save-draft',
			evidenceClass: 'source-fact',
			freshness: 'current',
			sourceIdentity: diskId,
			title: 'Review and save Studio draft changes to Terraform',
			why: 'Your Studio draft differs from the loaded disk snapshot with zero blocking errors or conflicts. Guarded save previews exact file changes and preserves unsupported HCL.',
			doesNotEstablish: 'Saving writes Terraform source files only; it does not run Terraform validate, plan, or apply.',
			action: { kind: 'open-save-review', label: 'Preview & save' },
		};
	}

	// 7. Workspace readiness / lockfile gaps
	if (input.isHosted && input.dependencyReport && (input.dependencyReport.lockState === 'absent' || input.dependencyReport.lockState === 'invalid')) {
		const stale = !!(input.diskSourceRevision && input.dependencyReport.sourceRevision !== input.diskSourceRevision);
		return {
			id: 'arch-lockfile',
			evidenceClass: 'source-fact',
			freshness: stale ? 'stale' : 'current',
			sourceIdentity: `Dependency report · ${shortRev(input.dependencyReport.sourceRevision)}`,
			title: input.dependencyReport.lockState === 'absent'
				? 'Provider lockfile (.terraform.lock.hcl) is missing'
				: 'Provider lockfile (.terraform.lock.hcl) is invalid',
			why: 'Without a valid provider lockfile, provider versions and offline reproducibility cannot be verified.',
			doesNotEstablish: 'CloudForge does not automatically run init or download providers from this panel.',
		};
	}
	if (input.isHosted && input.exportAuditReport && !input.exportAuditReport.reproducible) {
		const stale = !!(input.diskSourceRevision && input.exportAuditReport.sourceRevision !== input.diskSourceRevision);
		return {
			id: 'arch-reproducibility',
			evidenceClass: 'source-fact',
			freshness: stale ? 'stale' : 'current',
			sourceIdentity: `Export audit · ${shortRev(input.exportAuditReport.sourceRevision)}`,
			title: 'Review unresolved reproducibility items',
			why: input.exportAuditReport.unresolvedReasonKinds.length > 0
				? `Export audit reported: ${input.exportAuditReport.unresolvedReasonKinds.join(', ')}.`
				: 'Export audit indicates this architecture is not yet reproducible offline.',
			doesNotEstablish: 'Audit findings reflect local metadata only; no provider download or engine command has run.',
		};
	}

	// 8. Unavailable evidence in hosted mode (never a success-shaped fallback)
	if (input.isHosted && (!input.diskSourceRevision || input.liveProjection.status === 'unavailable')) {
		return {
			id: 'arch-unavailable',
			evidenceClass: 'unavailable',
			freshness: 'unavailable',
			sourceIdentity: input.diskSourceRevision ? diskId : 'No workspace snapshot',
			title: !input.diskSourceRevision
				? 'Source evidence unavailable — open a project architecture'
				: 'Live buffer projection is currently unavailable',
			why: !input.diskSourceRevision
				? 'No Terraform workspace snapshot is loaded in this canvas tab yet.'
				: (input.liveProjection.reason ?? 'The CloudForge service could not project the current unsaved buffers.'),
			doesNotEstablish: 'Unavailable evidence does not mean the configuration is valid or error-free.',
			...(input.diskSourceRevision ? { action: { kind: 'refresh-source' as const, label: 'Refresh from disk' } } : {}),
		};
	}

	// 9. Warnings-only state (distinct from errors and clean)
	const warnings = input.diagnostics.filter(item => item.severity === 'warning');
	if (warnings.length > 0) {
		const top = warnings[0];
		const stale = isStaleDiagnostic(top, input.architecture, input.diskSourceRevision);
		return {
			id: `arch-warning-${top.id}`,
			evidenceClass: top.source === 'cli' || top.source === 'validation' ? 'engine-result' : 'local-check',
			freshness: stale ? 'stale' : 'current',
			sourceIdentity: shortRev(top.sourceRevision ?? input.diskSourceRevision),
			title: warnings.length === 1 ? 'Review 1 warning (0 errors)' : `Review ${warnings.length} warnings (0 errors)`,
			why: top.message,
			doesNotEstablish: 'Warnings do not prove runtime safety; remote cloud validation and apply have not run.',
			action: { kind: 'reveal-issue', label: 'Inspect first warning', diagnostic: top },
		};
	}

	// 10. Clean baseline with explicit non-execution boundary
	const hasCurrentCliPass = !!(input.engineReport?.valid && input.diskSourceRevision && input.engineReport.sourceRevision === input.diskSourceRevision);
	return {
		id: 'arch-clean',
		evidenceClass: hasCurrentCliPass ? 'engine-result' : 'local-check',
		freshness: 'current',
		sourceIdentity: hasCurrentCliPass && input.engineReport
			? `${input.engineReport.engine === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${input.engineReport.engineVersion} validate · ${diskId}`
			: input.isHosted ? `Local checks · ${diskId}` : 'In-memory sample preview',
		title: hasCurrentCliPass
			? 'No errors in current CLI validate and local checks'
			: 'No blocking errors in current local checks',
		why: hasCurrentCliPass
			? 'Both local Studio checks and CLI validate reported zero errors for this disk revision.'
			: 'Local catalogue checks found no errors for the current architecture model.',
		doesNotEstablish: 'Cloud API validation, remote state comparison, and terraform/tofu apply have not run.',
	};
}

/**
 * Evaluates one deterministic, evidence-backed next step for a selected resource in `ResourceWorkspace`.
 */
export function evaluateResourceGuidance(input: ResourceGuidanceInput): NextStepGuidance {
	const { resource } = input;
	const fileName = resourceSourceFile(resource);
	const diskId = shortRev(input.diskSourceRevision);

	// 1. Resource-specific same-field conflict
	const resourceConflicts = input.pendingConflicts.filter(c => c.resourceId === resource.id);
	if (resourceConflicts.length > 0) {
		return {
			id: `res-conflict-${resource.id}`,
			evidenceClass: 'source-fact',
			freshness: 'stale',
			sourceIdentity: `${fileName} · ${diskId}`,
			title: `Resolve ${resourceConflicts.length} field conflict${resourceConflicts.length === 1 ? '' : 's'} on this resource`,
			why: `Competing Studio and Terraform source values exist for ${resourceConflicts.map(c => c.fieldPath).join(', ')}.`,
			doesNotEstablish: 'Neither version has been overwritten.',
			action: { kind: 'review-conflicts', label: 'Review conflicts' },
		};
	}

	// 2. Unsaved invalid or dirty editor buffer for this resource's file
	const invalidEntry = input.liveProjection.invalidFiles.find(entry => matchesFile(entry.relativePath, fileName));
	if (invalidEntry) {
		return {
			id: `res-invalid-${resource.id}`,
			evidenceClass: 'source-fact',
			freshness: 'stale',
			sourceIdentity: `${fileName}${invalidEntry.documentVersion !== undefined ? ` v${invalidEntry.documentVersion}` : ''} · ${diskId}`,
			title: `Fix syntax errors in unsaved ${fileName}`,
			why: `This resource's file has unparseable unsaved edits in the editor. Studio retained the last valid values marked stale.`,
			doesNotEstablish: 'Disk source has not changed; form edits cannot save to this file until the editor buffer is fixed and saved or reverted.',
			...(input.hasSource ? { action: { kind: 'open-source' as const, label: `Open ${fileName}` } } : {}),
		};
	}
	if (input.liveProjection.dirtyFiles.some(dirty => matchesFile(dirty, fileName))) {
		return {
			id: `res-dirty-${resource.id}`,
			evidenceClass: 'source-fact',
			freshness: 'provisional-buffer',
			sourceIdentity: `${fileName} · unsaved buffer`,
			title: `${fileName} has unsaved edits in the editor`,
			why: 'Values shown here include a live provisional projection from the open editor buffer.',
			doesNotEstablish: 'Unsaved buffer text is not saved on disk and blocks guarded Studio saves to this file.',
			...(input.hasSource ? { action: { kind: 'open-source' as const, label: `Open ${fileName}` } } : {}),
		};
	}

	// 3. Diagnostics on this resource (errors before warnings)
	const resourceFindings = input.diagnostics
		.filter(item => item.resourceId === resource.id || item.targets?.some(t => t.resourceId === resource.id))
		.sort((a, b) => (a.severity === b.severity ? diagnosticPriority(a) - diagnosticPriority(b) : a.severity === 'error' ? -1 : 1));
	if (resourceFindings.length > 0) {
		const top = resourceFindings[0];
		const stale = isStaleDiagnostic(top, input.architecture, input.diskSourceRevision);
		const isEngine = top.source === 'cli' || top.source === 'validation';
		return {
			id: `res-diag-${top.id}`,
			evidenceClass: isEngine ? 'engine-result' : 'local-check',
			freshness: stale ? 'stale' : 'current',
			sourceIdentity: `${fileName} · ${shortRev(top.sourceRevision ?? input.diskSourceRevision)}`,
			title: top.severity === 'error' ? 'Fix error on this resource' : 'Review warning on this resource',
			why: top.message,
			doesNotEstablish: isEngine
				? 'Engine/service diagnostics do not validate live cloud permissions or remote state.'
				: 'Local checks use catalogue metadata only; Terraform and cloud provider validation have not run.',
			action: top.path
				? { kind: 'focus-parameters', label: `Focus ${top.path}`, fieldPath: top.path }
				: { kind: 'focus-code', label: 'Inspect Terraform pane' },
		};
	}

	// 4. Preserved unsupported HCL in terraformExtras
	if (hasTerraformExtras(resource.terraformExtras)) {
		return {
			id: `res-extras-${resource.id}`,
			evidenceClass: 'source-fact',
			freshness: 'current',
			sourceIdentity: `${fileName} · ${diskId}`,
			title: 'Additional Terraform constructs are preserved untouched',
			why: 'Supported fields remain editable in Parameters and the structured expression builder; additional Terraform expressions or blocks are preserved verbatim without silent rewriting.',
			doesNotEstablish: 'Full provider schema validation is unavailable for raw additional Terraform constructs.',
			action: { kind: 'focus-code', label: 'Inspect Terraform pane' },
		};
	}

	// 5. Schema provenance (live pinned vs. bundled vs. unavailable)
	const typeName = resourceDefinition(resource).type;
	const liveSchema = input.liveSchemas?.[schemaKey(typeName, resource.blockKind)];
	const bundled = getDef(typeName);
	if (!liveSchema && !bundled && resource.kind !== 'module') {
		return {
			id: `res-no-schema-${resource.id}`,
			evidenceClass: 'unavailable',
			freshness: 'unavailable',
			sourceIdentity: `${typeName} · no schema loaded`,
			title: 'No complete provider schema loaded for this resource type',
			why: 'Only primitive fields are checked locally. Import or verify the provider schema in Providers for full attribute coverage, or edit raw Terraform directly.',
			doesNotEstablish: 'Absence of local findings does not validate provider-specific arguments.',
			action: input.hasSource
				? { kind: 'open-source', label: `Open ${fileName}` }
				: { kind: 'focus-code', label: 'Inspect Terraform pane' },
		};
	}

	const schemaIdentity = liveSchema
		? `Pinned schema ${liveSchema.providerSource}${liveSchema.providerVersion ? ' ' + liveSchema.providerVersion : ''}`
		: `Bundled catalogue (${typeName})`;
	return {
		id: `res-clean-${resource.id}`,
		evidenceClass: 'schema-fact',
		freshness: 'current',
		sourceIdentity: `${schemaIdentity} · ${fileName}`,
		title: 'Supported form and structured expression editing available',
		why: 'No local issues were found on this resource. You can edit supported fields in Parameters, use the structured expression builder for references/templates, or view Terraform source.',
		doesNotEstablish: 'Schema metadata checks do not run Terraform validate, provider API checks, or apply.',
	};
}
