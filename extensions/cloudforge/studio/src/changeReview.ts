/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure guarded change-review provenance model (M4 T12 + M6 T22).
// Summarizes structured Studio edits vs. preserved unsupported HCL, groups diagnostics strictly
// by origin with staleness and non-execution boundaries, redacts sensitive field values, and
// enforces fail-closed save readiness. Zero React or DOM dependencies.

import { isExpr, type Value } from './cloudlab-core/model.ts';
import type { Architecture, OutputDefinition, Resource } from './model.ts';
import { isStaleDiagnostic, type Diagnostic } from './diagnostics.ts';
import { isSensitiveConflictField, type SourceFieldConflict } from './sourceConflicts.ts';
import { parseStructuredExpression } from './structuredExpression.ts';
import type { LiveProjectionState, LiveProjectionStatus } from './liveProjectionState.ts';
import { terraformValueText, type TerraformExtraBody } from './additionalTerraform.ts';
import { resourceSourceFile } from './terraformProjection.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { outputSourceFile } from './outputs.ts';
import { isSensitiveProperty } from './variables.ts';
import { resourceTitle } from './resourceNaming.ts';
import type {
	HostEnginePlanReport,
	HostEngineValidateReport,
	HostValidationRun,
} from './webviewBridge.ts';

export const REDACTED_VALUE = '[Redacted sensitive value]';

export type ReviewChangeOrigin = 'structured-expression' | 'guided-field' | 'raw-extra';
export type StructuredExpressionKind = 'varRef' | 'resourceAttrRef' | 'stringTemplate';

export interface ReviewChangeItem {
	readonly id: string;
	readonly fileName: string;
	readonly resourceAddress: string;
	readonly resourceLabel: string;
	readonly fieldPath: string;
	readonly origin: ReviewChangeOrigin;
	readonly expressionKind?: StructuredExpressionKind;
	readonly before?: string;
	readonly after?: string;
	readonly sensitive: boolean;
}

export interface PreservedUnsupportedItem {
	readonly id: string;
	readonly fileName: string;
	readonly resourceAddress: string;
	readonly resourceLabel: string;
	readonly kind: 'expression' | 'block';
	readonly construct: string;
	readonly sensitive: boolean;
	readonly note: string;
}

export interface TargetFileChangesSummary {
	readonly changes: readonly ReviewChangeItem[];
	readonly preservedUnsupported: readonly PreservedUnsupportedItem[];
	readonly hasSensitiveChanges: boolean;
}

export type ReviewDiagnosticOrigin = 'buffer-parse' | 'local' | 'validation' | 'cli' | 'plan';

export interface ReviewDiagnosticItem {
	readonly id: string;
	readonly severity: 'error' | 'warning' | 'info';
	readonly message: string;
	readonly location?: string;
	readonly stale: boolean;
}

export interface ReviewDiagnosticGroup {
	readonly origin: ReviewDiagnosticOrigin;
	readonly label: string;
	readonly summary: string;
	readonly stale: boolean;
	readonly sourceRevision?: string;
	readonly boundaryNote: string;
	readonly items: readonly ReviewDiagnosticItem[];
}

export type SaveBlockCode =
	| 'UNRESOLVED_CONFLICTS'
	| 'DIRTY_EDITOR_BUFFER'
	| 'STALE_PREVIEW'
	| 'FILE_MISMATCH'
	| 'BUSY'
	| 'NO_PREVIEW';

export type SaveRecoveryAction = 'review-conflicts' | 'refresh-preview' | 'save-editor';

export interface SaveReadiness {
	readonly canSave: boolean;
	readonly blockCode?: SaveBlockCode;
	readonly blockMessage?: string;
	readonly recoveryAction?: SaveRecoveryAction;
	readonly blockingFiles?: readonly string[];
}

export interface ChangeReviewSummary {
	readonly targetFiles: readonly string[];
	readonly diskSourceRevision?: string;
	readonly diskRevisionShort?: string;
	readonly previewSourceRevision?: string;
	readonly previewRevisionShort?: string;
	readonly previewMatchesDisk: boolean;
	readonly bufferStatus: LiveProjectionStatus;
	readonly bufferStatusLabel: string;
	readonly dirtyTargetFiles: readonly string[];
	readonly omittedFileCount: number;
	readonly conflictCount: number;
	readonly changes: readonly ReviewChangeItem[];
	readonly preservedUnsupported: readonly PreservedUnsupportedItem[];
	readonly hasSensitiveChanges: boolean;
	readonly diagnosticGroups: readonly ReviewDiagnosticGroup[];
	readonly readiness: SaveReadiness;
	readonly nonExecutionNote: string;
}

function isSensitiveField(name: string): boolean {
	return isSensitiveConflictField(name) || isSensitiveProperty(name);
}

function normalizeFileName(file: string): string {
	return file.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

function fileBaseName(file: string): string {
	const normalized = normalizeFileName(file);
	const idx = normalized.lastIndexOf('/');
	return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function matchesTargetFile(candidate: string, targetSet: ReadonlySet<string>): boolean {
	if (targetSet.size === 0) {
		return false;
	}
	const norm = normalizeFileName(candidate);
	return targetSet.has(norm) || targetSet.has(fileBaseName(norm));
}

function formatReviewValue(raw: string | undefined, sensitive: boolean): string | undefined {
	if (raw === undefined) {
		return undefined;
	}
	if (sensitive) {
		return REDACTED_VALUE;
	}
	const compact = raw.replace(/\s+/g, ' ').trim();
	return compact.length > 120 ? compact.slice(0, 117) + '…' : compact;
}

function classifyExpression(raw: string): StructuredExpressionKind | undefined {
	const parsed = parseStructuredExpression(raw);
	if (parsed.kind === 'varRef' || parsed.kind === 'resourceAttrRef' || parsed.kind === 'stringTemplate') {
		return parsed.kind;
	}
	return undefined;
}

function extraValueToString(value: Value | undefined): string | undefined {
	if (value === undefined) {
		return undefined;
	}
	try {
		return terraformValueText(value);
	} catch {
		return isExpr(value) ? value.$expr : JSON.stringify(value);
	}
}

function collectPreservedExtras(
	body: TerraformExtraBody | undefined,
	fileName: string,
	resourceAddress: string,
	resourceLabel: string,
	out: PreservedUnsupportedItem[],
	prefix = '',
): void {
	if (!body) {
		return;
	}
	for (const [attrName, value] of Object.entries(body.attrs)) {
		const path = prefix ? `${prefix}.${attrName}` : attrName;
		if (isExpr(value)) {
			const parsed = parseStructuredExpression(value.$expr);
			if (parsed.kind === 'unsupported') {
				out.push({
					id: `${resourceAddress}:expr:${path}`,
					fileName,
					resourceAddress,
					resourceLabel,
					kind: 'expression',
					construct: path,
					sensitive: isSensitiveField(attrName),
					note: 'Preserved untouched as raw Terraform expression outside the structured builder subset.',
				});
			}
		} else {
			out.push({
				id: `${resourceAddress}:attr:${path}`,
				fileName,
				resourceAddress,
				resourceLabel,
				kind: 'expression',
				construct: path,
				sensitive: isSensitiveField(attrName),
				note: 'Preserved untouched as raw additional Terraform attribute.',
			});
		}
	}
	for (const block of body.blocks) {
		const path = prefix ? `${prefix}.${block.type}` : block.type;
		if (!block.resourceBlockId) {
			out.push({
				id: `${resourceAddress}:block:${path}:${out.length}`,
				fileName,
				resourceAddress,
				resourceLabel,
				kind: 'block',
				construct: path,
				sensitive: false,
				note: 'Preserved untouched as raw Terraform block.',
			});
		} else {
			collectPreservedExtras(block.body, fileName, resourceAddress, resourceLabel, out, path);
		}
	}
}

function findBaselineResource(baseline: Architecture | null | undefined, resource: Resource): Resource | undefined {
	if (!baseline) {
		return undefined;
	}
	const byId = baseline.resources.find(item => item.id === resource.id);
	if (byId) {
		return byId;
	}
	const address = resourceIdentity(resource);
	return baseline.resources.find(item => resourceIdentity(item) === address);
}

/**
 * Diffs Studio's current `architecture` against `baseline` for `targetFiles`, attributing
 * structured `T11` expression edits, guided form edits, raw additional Terraform edits, and
 * preserved unsupported HCL constructs with secret-safe redaction.
 */
export function summarizeTargetFileChanges(
	architecture: Architecture,
	baseline: Architecture | null | undefined,
	targetFiles: readonly string[],
): TargetFileChangesSummary {
	const targetSet = new Set(targetFiles.map(normalizeFileName));
	if (targetSet.size === 0) {
		return { changes: [], preservedUnsupported: [], hasSensitiveChanges: false };
	}

	const changes: ReviewChangeItem[] = [];
	const preservedUnsupported: PreservedUnsupportedItem[] = [];
	let hasSensitiveChanges = false;

	for (const resource of architecture.resources) {
		const fileName = resourceSourceFile(resource);
		if (!matchesTargetFile(fileName, targetSet)) {
			continue;
		}
		const address = resourceIdentity(resource);
		const label = resourceTitle(resource, architecture);
		const base = findBaselineResource(baseline, resource);

		// Preserved unsupported HCL constructs in this target resource
		collectPreservedExtras(resource.terraformExtras, fileName, address, label, preservedUnsupported);

		if (!base) {
			changes.push({
				id: `${address}:added`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: 'resource',
				origin: 'guided-field',
				after: 'New resource block',
				sensitive: false,
			});
			continue;
		}

		if (base.name !== resource.name || base.terraformName !== resource.terraformName) {
			changes.push({
				id: `${address}:name`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: 'name',
				origin: 'guided-field',
				before: formatReviewValue(base.terraformName ?? base.name, false),
				after: formatReviewValue(resource.terraformName ?? resource.name, false),
				sensitive: false,
			});
		}

		if (base.region !== resource.region) {
			changes.push({
				id: `${address}:region`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: 'region',
				origin: 'guided-field',
				before: formatReviewValue(base.region, false),
				after: formatReviewValue(resource.region, false),
				sensitive: false,
			});
		}

		// Diff guided form settings
		const settingKeys = new Set([...Object.keys(base.settings), ...Object.keys(resource.settings)]);
		for (const key of [...settingKeys].sort()) {
			const beforeRaw = base.settings[key];
			const afterRaw = resource.settings[key];
			if (beforeRaw === afterRaw) {
				continue;
			}
			const sensitive = isSensitiveField(key);
			if (sensitive) {
				hasSensitiveChanges = true;
			}
			const exprKind = afterRaw ? classifyExpression(afterRaw) : undefined;
			changes.push({
				id: `${address}:setting:${key}`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: key,
				origin: exprKind ? 'structured-expression' : 'guided-field',
				...(exprKind ? { expressionKind: exprKind } : {}),
				before: formatReviewValue(beforeRaw, sensitive),
				after: formatReviewValue(afterRaw, sensitive),
				sensitive,
			});
		}

		// Diff variable bindings
		const baseBindings = base.fieldBindings ?? {};
		const curBindings = resource.fieldBindings ?? {};
		const bindingKeys = new Set([...Object.keys(baseBindings), ...Object.keys(curBindings)]);
		for (const key of [...bindingKeys].sort()) {
			const beforeId = baseBindings[key]?.variableId;
			const afterId = curBindings[key]?.variableId;
			if (beforeId === afterId) {
				continue;
			}
			const fieldName = key.replace(/^[^:]+:/, '');
			const sensitive = isSensitiveField(fieldName);
			if (sensitive) {
				hasSensitiveChanges = true;
			}
			const beforeVar = beforeId ? architecture.variables?.find(v => v.id === beforeId)?.name ?? baseline?.variables?.find(v => v.id === beforeId)?.name : undefined;
			const afterVar = afterId ? architecture.variables?.find(v => v.id === afterId)?.name : undefined;
			changes.push({
				id: `${address}:binding:${key}`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: fieldName,
				origin: afterVar ? 'structured-expression' : 'guided-field',
				...(afterVar ? { expressionKind: 'varRef' as const } : {}),
				before: formatReviewValue(beforeVar ? `var.${beforeVar}` : undefined, sensitive),
				after: formatReviewValue(afterVar ? `var.${afterVar}` : 'Unbound', sensitive),
				sensitive,
			});
		}

		// Diff terraformExtras attributes (including T11 structured expressions stored via withExtraFieldValue)
		const baseExtras = base.terraformExtras?.attrs ?? {};
		const curExtras = resource.terraformExtras?.attrs ?? {};
		const extraKeys = new Set([...Object.keys(baseExtras), ...Object.keys(curExtras)]);
		for (const key of [...extraKeys].sort()) {
			const beforeText = extraValueToString(baseExtras[key]);
			const afterText = extraValueToString(curExtras[key]);
			if (beforeText === afterText) {
				continue;
			}
			const sensitive = isSensitiveField(key);
			if (sensitive) {
				hasSensitiveChanges = true;
			}
			const exprKind = afterText ? classifyExpression(afterText) : undefined;
			changes.push({
				id: `${address}:extra:${key}`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: key,
				origin: exprKind ? 'structured-expression' : 'raw-extra',
				...(exprKind ? { expressionKind: exprKind } : {}),
				before: formatReviewValue(beforeText, sensitive),
				after: formatReviewValue(afterText, sensitive),
				sensitive,
			});
		}

		// Diff terraformExtras blocks
		const baseBlocksJson = JSON.stringify(base.terraformExtras?.blocks ?? []);
		const curBlocksJson = JSON.stringify(resource.terraformExtras?.blocks ?? []);
		if (baseBlocksJson !== curBlocksJson) {
			changes.push({
				id: `${address}:extra-blocks`,
				fileName,
				resourceAddress: address,
				resourceLabel: label,
				fieldPath: 'additional blocks',
				origin: 'raw-extra',
				after: `${resource.terraformExtras?.blocks.length ?? 0} additional block(s)`,
				sensitive: false,
			});
		}
	}

	// Diff declared outputs in target files
	const baseOutputs = new Map<string, OutputDefinition>((baseline?.outputs ?? []).map(o => [o.name, o]));
	for (const output of architecture.outputs ?? []) {
		const fileName = outputSourceFile(architecture, output);
		if (!matchesTargetFile(fileName, targetSet)) {
			continue;
		}
		const prev = baseOutputs.get(output.name);
		if (prev && prev.value === output.value && prev.description === output.description && !!prev.sensitive === !!output.sensitive) {
			continue;
		}
		const sensitive = !!output.sensitive || !!prev?.sensitive || isSensitiveField(output.name);
		if (sensitive) {
			hasSensitiveChanges = true;
		}
		const exprKind = classifyExpression(output.value);
		changes.push({
			id: `output.${output.name}`,
			fileName,
			resourceAddress: `output.${output.name}`,
			resourceLabel: `output.${output.name}`,
			fieldPath: 'value',
			origin: exprKind ? 'structured-expression' : 'guided-field',
			...(exprKind ? { expressionKind: exprKind } : {}),
			before: formatReviewValue(prev?.value, sensitive),
			after: formatReviewValue(output.value, sensitive),
			sensitive,
		});
	}

	return {
		changes: changes.slice(0, 64),
		preservedUnsupported: preservedUnsupported.slice(0, 64),
		hasSensitiveChanges,
	};
}

export interface ReviewDiagnosticsInput {
	readonly architecture: Architecture;
	readonly targetFiles: readonly string[];
	readonly diskSourceRevision?: string;
	readonly liveProjection: LiveProjectionState;
	readonly diagnostics: readonly Diagnostic[];
	readonly validationRun?: HostValidationRun | null;
	readonly engineReport?: HostEngineValidateReport | null;
	readonly enginePlanReport?: HostEnginePlanReport | null;
}

const MAX_ITEMS_PER_GROUP = 12;

/**
 * Groups diagnostics relevant to `targetFiles` strictly by origin so local catalogue checks,
 * unsaved buffer parse errors, Rust validation, CLI validate, and read-only plan previews are
 * never conflated.
 */
export function summarizeReviewDiagnostics(input: ReviewDiagnosticsInput): ReviewDiagnosticGroup[] {
	const targetSet = new Set(input.targetFiles.map(normalizeFileName));
	const targetResourceIds = new Set(
		input.architecture.resources
			.filter(resource => matchesTargetFile(resourceSourceFile(resource), targetSet))
			.map(resource => resource.id),
	);
	const groups: ReviewDiagnosticGroup[] = [];

	// 1. Unsaved editor buffer parse diagnostics
	const bufferDiags = input.liveProjection.diagnostics.filter(diag =>
		!diag.file || matchesTargetFile(diag.file, targetSet) || input.liveProjection.status === 'invalid-stale',
	);
	if (bufferDiags.length > 0) {
		groups.push({
			origin: 'buffer-parse',
			label: 'Unsaved editor buffer syntax',
			summary: `${bufferDiags.length} parse ${bufferDiags.length === 1 ? 'diagnostic' : 'diagnostics'} in open editor buffers.`,
			stale: input.liveProjection.status === 'invalid-stale' || input.liveProjection.status === 'stale',
			sourceRevision: input.liveProjection.diskSourceRevision ?? input.diskSourceRevision,
			boundaryNote: 'Buffer parse diagnostics reflect unsaved editor text, not saved disk files.',
			items: bufferDiags.slice(0, MAX_ITEMS_PER_GROUP).map((diag, idx) => ({
				id: `buf-${idx}`,
				severity: diag.severity === 'error' ? 'error' : diag.severity === 'warning' ? 'warning' : 'info',
				message: diag.message,
				location: diag.file ? `${diag.file}${diag.line ? `:${diag.line}` : ''}` : undefined,
				stale: false,
			})),
		});
	}

	const matchesScope = (finding: Diagnostic): boolean => {
		if (finding.location?.fileName && matchesTargetFile(finding.location.fileName, targetSet)) {
			return true;
		}
		if (finding.resourceId && targetResourceIds.has(finding.resourceId)) {
			return true;
		}
		if (finding.targets?.some(target => targetResourceIds.has(target.resourceId))) {
			return true;
		}
		return false;
	};

	// 2. Local Studio checks
	const localFindings = input.diagnostics.filter(d => (!d.source || d.source === 'local') && matchesScope(d));
	if (localFindings.length > 0) {
		groups.push({
			origin: 'local',
			label: 'Local Studio checks',
			summary: `${localFindings.length} local ${localFindings.length === 1 ? 'finding' : 'findings'} in target file scope.`,
			stale: false,
			boundaryNote: 'Deterministic catalogue checks only — not Terraform or cloud provider validation.',
			items: localFindings.slice(0, MAX_ITEMS_PER_GROUP).map(d => ({
				id: d.id,
				severity: d.severity,
				message: d.message,
				location: d.path,
				stale: false,
			})),
		});
	}

	// 3. Rust service validation
	const validationFindings = input.diagnostics.filter(d => d.source === 'validation' && matchesScope(d));
	if (validationFindings.length > 0 || input.validationRun) {
		const runRev = input.validationRun?.capturedRevision ?? validationFindings[0]?.sourceRevision;
		const stale = !!(input.validationRun?.stale || (runRev && input.diskSourceRevision && runRev !== input.diskSourceRevision));
		groups.push({
			origin: 'validation',
			label: 'Rust service validation',
			summary: input.validationRun
				? `Outcome: ${input.validationRun.outcome.replaceAll('_', ' ')} (${input.validationRun.coverage} coverage).`
				: `${validationFindings.length} validation ${validationFindings.length === 1 ? 'finding' : 'findings'}.`,
			stale,
			sourceRevision: runRev,
			boundaryNote: 'Checked against pinned local provider schemas on saved disk source; not cloud API validation.',
			items: validationFindings.slice(0, MAX_ITEMS_PER_GROUP).map(d => ({
				id: d.id,
				severity: d.severity,
				message: d.message,
				location: d.location ? `${d.location.fileName}${d.location.line ? `:${d.location.line}` : ''}` : d.path,
				stale: isStaleDiagnostic(d, input.architecture, input.diskSourceRevision),
			})),
		});
	}

	// 4. Engine CLI validate
	const cliFindings = input.diagnostics.filter(d => d.source === 'cli' && matchesScope(d));
	if (cliFindings.length > 0 || input.engineReport) {
		const engineName = input.engineReport
			? `${input.engineReport.engine === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${input.engineReport.engineVersion}`
			: 'Engine CLI';
		const cliRev = input.engineReport?.sourceRevision ?? cliFindings[0]?.sourceRevision;
		const stale = !!(cliRev && input.diskSourceRevision && cliRev !== input.diskSourceRevision);
		groups.push({
			origin: 'cli',
			label: `${engineName} validate`,
			summary: input.engineReport
				? (input.engineReport.valid ? 'CLI validate passed on saved disk source.' : `${input.engineReport.errorCount} error(s), ${input.engineReport.warningCount} warning(s).`)
				: `${cliFindings.length} CLI ${cliFindings.length === 1 ? 'finding' : 'findings'}.`,
			stale,
			sourceRevision: cliRev,
			boundaryNote: 'Configuration-local validate only; does not query remote cloud APIs or reflect unsaved edits.',
			items: cliFindings.slice(0, MAX_ITEMS_PER_GROUP).map(d => ({
				id: d.id,
				severity: d.severity,
				message: d.message,
				location: d.location ? `${d.location.fileName}${d.location.line ? `:${d.location.line}` : ''}` : d.path,
				stale: isStaleDiagnostic(d, input.architecture, input.diskSourceRevision),
			})),
		});
	}

	// 5. Existing read-only plan preview metadata (never executed here, never applied)
	if (input.enginePlanReport) {
		const plan = input.enginePlanReport;
		const engineName = `${plan.engine === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${plan.engineVersion}`;
		const stale = !!(input.diskSourceRevision && plan.sourceRevision !== input.diskSourceRevision);
		groups.push({
			origin: 'plan',
			label: `${engineName} plan preview`,
			summary: plan.status === 'planned'
				? `+${plan.summary.create} create · ~${plan.summary.update} update · ±${plan.summary.replace} replace · -${plan.summary.delete} delete (literal values stripped).`
				: `Plan preview failed (${plan.diagnostics.length} diagnostic(s)).`,
			stale,
			sourceRevision: plan.sourceRevision,
			boundaryNote: 'Read-only speculative preview — not applied. Source revision match does not establish full input completeness (.tfvars, lockfile, and local modules are outside disk sourceRevision).',
			items: plan.diagnostics.slice(0, MAX_ITEMS_PER_GROUP).map((diag, idx) => ({
				id: `plan-${idx}`,
				severity: diag.severity,
				message: diag.summary,
				location: diag.filename ? `${diag.filename}${diag.line ? `:${diag.line}` : ''}` : undefined,
				stale,
			})),
		});
	}

	return groups;
}

export interface SaveReadinessInput {
	readonly busy: boolean;
	readonly hasPreview: boolean;
	readonly previewSourceRevision?: string;
	readonly diskSourceRevision?: string;
	readonly previewFileName?: string;
	readonly expectedFileName?: string;
	readonly targetFiles: readonly string[];
	readonly liveProjection: LiveProjectionState;
	readonly pendingConflicts: readonly SourceFieldConflict[];
}

/**
 * Deterministic fail-closed save gate mirroring the host `DIRTY_EDITOR_BUFFER` and `STALE_SOURCE`
 * guarantees directly in the Change Review UI before any apply message is sent.
 */
export function evaluateSaveReadiness(input: SaveReadinessInput): SaveReadiness {
	if (input.pendingConflicts.length > 0) {
		const count = input.pendingConflicts.length;
		return {
			canSave: false,
			blockCode: 'UNRESOLVED_CONFLICTS',
			blockMessage: `${count === 1 ? '1 unresolved same-field source conflict' : `${count} unresolved same-field source conflicts`} must be reviewed before saving.`,
			recoveryAction: 'review-conflicts',
		};
	}

	const targetSet = new Set(input.targetFiles.map(normalizeFileName));
	const dirtyTargetFiles = input.liveProjection.dirtyFiles.filter(file => matchesTargetFile(file, targetSet));
	if (dirtyTargetFiles.length > 0) {
		const invalidSet = new Set(input.liveProjection.invalidFiles.map(entry => normalizeFileName(entry.relativePath)));
		const hasInvalid = dirtyTargetFiles.some(file => invalidSet.has(normalizeFileName(file)));
		return {
			canSave: false,
			blockCode: 'DIRTY_EDITOR_BUFFER',
			blockMessage: hasInvalid
				? `Open editor buffer ${dirtyTargetFiles.join(', ')} has unsaved syntax errors. Fix and save or revert it in the editor before saving from Studio.`
				: `Open editor buffer ${dirtyTargetFiles.join(', ')} has unsaved edits. Save or revert it in the editor before saving from Studio.`,
			recoveryAction: 'save-editor',
			blockingFiles: dirtyTargetFiles,
		};
	}

	if (input.hasPreview && input.previewSourceRevision && input.diskSourceRevision && input.previewSourceRevision !== input.diskSourceRevision) {
		return {
			canSave: false,
			blockCode: 'STALE_PREVIEW',
			blockMessage: `Save preview is stale (preview rev ${input.previewSourceRevision.slice(0, 8)} vs. disk rev ${input.diskSourceRevision.slice(0, 8)}). Refresh the preview before saving.`,
			recoveryAction: 'refresh-preview',
		};
	}

	if (input.hasPreview && input.expectedFileName && input.previewFileName && input.previewFileName !== input.expectedFileName) {
		return {
			canSave: false,
			blockCode: 'FILE_MISMATCH',
			blockMessage: `Preview was generated for ${input.previewFileName}. Refresh the preview for ${input.expectedFileName} before saving.`,
			recoveryAction: 'refresh-preview',
		};
	}

	if (input.busy) {
		return { canSave: false, blockCode: 'BUSY' };
	}

	if (!input.hasPreview) {
		return { canSave: false, blockCode: 'NO_PREVIEW' };
	}

	return { canSave: true };
}

function describeBufferStatus(state: LiveProjectionState): string {
	switch (state.status) {
		case 'saved': return 'Saved disk source';
		case 'live': return `Live unsaved buffer (${state.dirtyFiles.length} dirty)`;
		case 'partial': return `Partial live buffer (${state.dirtyFiles.length} dirty)`;
		case 'invalid-stale': return 'Invalid unsaved syntax (canvas retained last-valid)';
		case 'stale': return 'Disk changed while projecting unsaved buffers';
		case 'unavailable': return 'Live buffer projection unavailable';
	}
}

export interface BuildChangeReviewInput {
	readonly architecture: Architecture;
	readonly baseline: Architecture | null | undefined;
	readonly targetFiles: readonly string[];
	readonly diskSourceRevision?: string;
	readonly previewSourceRevision?: string;
	readonly previewFileName?: string;
	readonly expectedFileName?: string;
	readonly hasPreview: boolean;
	readonly busy: boolean;
	readonly liveProjection: LiveProjectionState;
	readonly pendingConflicts: readonly SourceFieldConflict[];
	readonly diagnostics: readonly Diagnostic[];
	readonly validationRun?: HostValidationRun | null;
	readonly engineReport?: HostEngineValidateReport | null;
	readonly enginePlanReport?: HostEnginePlanReport | null;
}

export function buildChangeReviewSummary(input: BuildChangeReviewInput): ChangeReviewSummary {
	const targetSet = new Set(input.targetFiles.map(normalizeFileName));
	const dirtyTargetFiles = input.liveProjection.dirtyFiles.filter(file => matchesTargetFile(file, targetSet));
	const fileChanges = summarizeTargetFileChanges(input.architecture, input.baseline, input.targetFiles);
	const diagnosticGroups = summarizeReviewDiagnostics({
		architecture: input.architecture,
		targetFiles: input.targetFiles,
		diskSourceRevision: input.diskSourceRevision,
		liveProjection: input.liveProjection,
		diagnostics: input.diagnostics,
		validationRun: input.validationRun,
		engineReport: input.engineReport,
		enginePlanReport: input.enginePlanReport,
	});
	const readiness = evaluateSaveReadiness({
		busy: input.busy,
		hasPreview: input.hasPreview,
		previewSourceRevision: input.previewSourceRevision,
		diskSourceRevision: input.diskSourceRevision,
		previewFileName: input.previewFileName,
		expectedFileName: input.expectedFileName,
		targetFiles: input.targetFiles,
		liveProjection: input.liveProjection,
		pendingConflicts: input.pendingConflicts,
	});

	const previewMatchesDisk = !input.previewSourceRevision
		|| !input.diskSourceRevision
		|| input.previewSourceRevision === input.diskSourceRevision;

	return {
		targetFiles: input.targetFiles,
		diskSourceRevision: input.diskSourceRevision,
		diskRevisionShort: input.diskSourceRevision?.slice(0, 8),
		previewSourceRevision: input.previewSourceRevision,
		previewRevisionShort: input.previewSourceRevision?.slice(0, 8),
		previewMatchesDisk,
		bufferStatus: input.liveProjection.status,
		bufferStatusLabel: describeBufferStatus(input.liveProjection),
		dirtyTargetFiles,
		omittedFileCount: input.liveProjection.omittedFiles.length,
		conflictCount: input.pendingConflicts.length,
		changes: fileChanges.changes,
		preservedUnsupported: fileChanges.preservedUnsupported,
		hasSensitiveChanges: fileChanges.hasSensitiveChanges,
		diagnosticGroups,
		readiness,
		nonExecutionNote: 'Saving writes Terraform source files through Rust guarded save only. It does not run validate, plan, or apply.',
	};
}
