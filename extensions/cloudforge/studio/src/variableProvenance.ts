/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure secret-safe variable provenance, runtime-specific precedence (Terraform vs OpenTofu),
// and metadata-only source-declared outputs model (M6 T20–T21). Zero React or DOM dependencies.

import type { Architecture } from './model.ts';
import type { FileOutput } from './outputs.ts';
import { outputSourceFile } from './outputs.ts';
import type { FileVariable, FileVariableSource } from './resourceValues.ts';
import { isSensitiveConflictField } from './sourceConflicts.ts';
import { isSensitiveProperty } from './variables.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';
import type { HostEnginePlanReport } from './webviewBridge.ts';

export const REDACTED_OUTPUT_EXPRESSION = '[Redacted sensitive expression]';

export type PrecedenceRuntime = 'terraform' | 'opentofu' | 'unknown';

export interface RuntimePrecedenceGuide {
	readonly runtime: PrecedenceRuntime;
	readonly label: string;
	readonly tiers: readonly string[];
	readonly runtimeNote: string;
}

/**
 * Documented variable-value precedence per runtime (highest priority first).
 * Never merges Terraform and OpenTofu into one generic rule or guesses an unknown runtime.
 */
export function runtimeVariablePrecedence(engine?: 'terraform' | 'opentofu' | 'openTofu'): RuntimePrecedenceGuide {
	if (engine === 'terraform') {
		return {
			runtime: 'terraform',
			label: 'Terraform variable precedence (highest first)',
			tiers: [
				'1. CLI -var / -var-file flags and HCP Terraform workspace variables',
				'2. *.auto.tfvars and *.auto.tfvars.json (lexical order)',
				'3. terraform.tfvars.json',
				'4. terraform.tfvars',
				'5. TF_VAR_* environment variables',
				'6. variable block default in .tf / .tf.json',
			],
			runtimeNote: 'Terraform CLI docs list CLI/HCP at the top tier; exact collision behavior between CLI and HCP depends on the workspace run context. Root .tfvars files do not directly supply child module inputs.',
		};
	}
	if (engine === 'opentofu' || engine === 'openTofu') {
		return {
			runtime: 'opentofu',
			label: 'OpenTofu variable precedence (highest first)',
			tiers: [
				'1. CLI -var / -var-file flags (later flags win)',
				'2. *.auto.tfvars and *.auto.tfvars.json (lexical order)',
				'3. terraform.tfvars.json',
				'4. terraform.tfvars',
				'5. TF_VAR_* environment variables',
				'6. variable block default in .tf / .tofu / JSON',
			],
			runtimeNote: 'OpenTofu documents that later map/object values override earlier tiers rather than deep-merging, and supports .tofu / .tofu.json declarations. Root .tfvars files do not directly supply child module inputs.',
		};
	}
	return {
		runtime: 'unknown',
		label: 'Runtime not established (Terraform vs. OpenTofu)',
		tiers: [
			'1. CLI -var / -var-file flags (plus HCP Terraform on Terraform runs)',
			'2. *.auto.tfvars / *.auto.tfvars.json (lexical order)',
			'3. terraform.tfvars.json',
			'4. terraform.tfvars',
			'5. TF_VAR_* environment variables',
			'6. variable block default',
		],
		runtimeNote: 'Target runtime (Terraform vs. OpenTofu) is not established from the current workspace metadata. Effective precedence and map/object override rules depend on the exact engine and version used at runtime.',
	};
}

export type VariableDeclarationOrigin = 'source-declared' | 'studio-draft-only' | 'referenced-undeclared';
export type VariableDefaultStatus = 'defaulted' | 'required' | 'redacted-default' | 'expression-default';

export interface VariableProvenanceEntry {
	readonly name: string;
	readonly origin: VariableDeclarationOrigin;
	readonly file?: string;
	readonly typeLabel: string;
	readonly sensitive: boolean;
	readonly nullable?: boolean;
	readonly ephemeral?: boolean;
	readonly defaultStatus: VariableDefaultStatus;
	readonly duplicate?: boolean;
	readonly effectiveStatus: 'unknown';
	readonly effectiveSummary: string;
}

export interface VariableProvenanceSummary {
	readonly diskRevisionShort?: string;
	readonly freshness: 'current' | 'provisional-buffer' | 'stale';
	readonly precedence: RuntimePrecedenceGuide;
	readonly observedVariableFiles: readonly FileVariableSource[];
	readonly unsavedVariableFileCandidates: readonly string[];
	readonly unobservedSources: readonly string[];
	readonly sensitiveBoundaryNote: string;
	readonly entries: readonly VariableProvenanceEntry[];
}

export interface BuildVariableProvenanceInput {
	readonly architecture: Architecture;
	readonly fileVariables?: readonly FileVariable[];
	readonly variableFiles?: readonly FileVariableSource[];
	readonly diskSourceRevision?: string;
	readonly liveProjection?: LiveProjectionState;
	readonly engine?: 'terraform' | 'opentofu' | 'openTofu';
}

function isSensitiveName(name: string): boolean {
	return isSensitiveConflictField(name) || isSensitiveProperty(name);
}

function isTfvarsPath(path: string): boolean {
	const lower = path.toLowerCase();
	return lower.endsWith('.tfvars') || lower.endsWith('.tfvars.json');
}

/**
 * Builds secret-safe variable declaration provenance without ever returning secret literals or
 * claiming an effective runtime value when external sources are unobserved.
 */
export function buildVariableProvenance(input: BuildVariableProvenanceInput): VariableProvenanceSummary {
	const fileVarByName = new Map((input.fileVariables ?? []).map(v => [v.name, v]));
	const duplicates = new Set<string>();
	const declared = new Set<string>();
	for (const entry of input.fileVariables ?? []) {
		if (declared.has(entry.name)) { duplicates.add(entry.name); }
		declared.add(entry.name);
	}
	const observedVariableFiles = input.variableFiles ?? [];
	const unsavedVariableFileCandidates = (input.liveProjection?.dirtyFiles ?? []).filter(isTfvarsPath);

	const unobservedSources = [
		'CLI -var / -var-file flags',
		'TF_VAR_* environment variables',
		'Remote workspace / CI variables',
		...(observedVariableFiles.length > 0 ? ['Observed .tfvars file contents (redacted by policy)'] : []),
	];

	const freshness: VariableProvenanceSummary['freshness'] =
		input.liveProjection?.status === 'invalid-stale' || input.liveProjection?.status === 'stale'
			? 'stale'
			: input.liveProjection?.status === 'live' || input.liveProjection?.status === 'partial'
				? 'provisional-buffer'
				: 'current';

	const seen = new Set<string>();
	const entries: VariableProvenanceEntry[] = [];

	for (const variable of input.architecture.variables ?? []) {
		seen.add(variable.name);
		const fileVar = fileVarByName.get(variable.name);
		const sensitive = variable.sensitive || !!fileVar?.sensitive || isSensitiveName(variable.name);
		const ephemeral = fileVar?.ephemeral;
		const nullable = fileVar?.nullable;

		let defaultStatus: VariableDefaultStatus;
		if (fileVar) {
			if (!fileVar.default) {
				defaultStatus = variable.defaultValue !== undefined ? (sensitive || ephemeral ? 'redacted-default' : 'defaulted') : 'required';
			} else if (fileVar.default.kind === 'redacted' || sensitive || ephemeral) {
				defaultStatus = 'redacted-default';
			} else if (fileVar.default.kind === 'expression') {
				defaultStatus = 'expression-default';
			} else {
				defaultStatus = 'defaulted';
			}
		} else if (variable.defaultValue !== undefined) {
			defaultStatus = sensitive || ephemeral ? 'redacted-default' : 'defaulted';
		} else {
			defaultStatus = 'required';
		}

		const effectiveSummary = defaultStatus === 'required'
			? 'Effective value unknown (required input; no default declared and runtime sources are unobserved).'
			: 'Effective value unknown (declared default only; CLI, TF_VAR_*, .tfvars, and remote inputs are unobserved).';

		entries.push({
			name: variable.name,
			...(duplicates.has(variable.name) ? { duplicate: true } : {}),
			origin: fileVar ? 'source-declared' : 'studio-draft-only',
			...(fileVar ? { file: fileVar.file } : {}),
			typeLabel: fileVar?.type ?? variable.type,
			sensitive,
			...(nullable !== undefined ? { nullable } : {}),
			...(ephemeral !== undefined ? { ephemeral } : {}),
			defaultStatus,
			effectiveStatus: 'unknown',
			effectiveSummary,
		});
	}

	// Include any source-declared variables not yet in architecture.variables
	for (const fileVar of input.fileVariables ?? []) {
		if (seen.has(fileVar.name)) {
			continue;
		}
		const sensitive = fileVar.sensitive || isSensitiveName(fileVar.name);
		const defaultStatus: VariableDefaultStatus = !fileVar.default
			? 'required'
			: fileVar.default.kind === 'redacted' || sensitive || fileVar.ephemeral
				? 'redacted-default'
				: fileVar.default.kind === 'expression'
					? 'expression-default'
					: 'defaulted';
		entries.push({
			name: fileVar.name,
			origin: 'source-declared',
			file: fileVar.file,
			typeLabel: fileVar.type ?? 'any',
			sensitive,
			...(fileVar.nullable !== undefined ? { nullable: fileVar.nullable } : {}),
			...(fileVar.ephemeral !== undefined ? { ephemeral: fileVar.ephemeral } : {}),
			defaultStatus,
			effectiveStatus: 'unknown',
			effectiveSummary: defaultStatus === 'required'
				? 'Effective value unknown (required input; runtime sources are unobserved).'
				: 'Effective value unknown (declared default only; runtime sources are unobserved).',
		});
	}

	entries.sort((a, b) => a.name.localeCompare(b.name));

	return {
		...(input.diskSourceRevision ? { diskRevisionShort: input.diskSourceRevision.slice(0, 8) } : {}),
		freshness,
		precedence: runtimeVariablePrecedence(input.engine),
		observedVariableFiles,
		unsavedVariableFileCandidates,
		unobservedSources,
		sensitiveBoundaryNote: 'Marking a variable sensitive hides ordinary UI/CLI output only; it does not remove values from Terraform state or plan artifacts. Saved variable profiles are out of scope in V1.',
		entries,
	};
}

export interface DeclaredOutputMetadata {
	readonly id: string;
	readonly name: string;
	readonly file: string;
	readonly origin: 'source-declared' | 'studio-draft-only';
	readonly sensitive: boolean;
	readonly description?: string;
	readonly expression: string;
}

export interface PlanOutputChangeMetadata {
	readonly name: string;
	readonly actions: readonly string[];
	readonly sensitive: boolean;
}

export interface OutputsProvenanceSummary {
	readonly diskRevisionShort?: string;
	readonly freshness: 'current' | 'provisional-buffer' | 'stale';
	readonly declared: readonly DeclaredOutputMetadata[];
	readonly declaredBoundaryNote: string;
	readonly planChanges?: {
		readonly engineLabel: string;
		readonly sourceRevisionShort: string;
		readonly stale: boolean;
		readonly boundaryNote: string;
		readonly items: readonly PlanOutputChangeMetadata[];
	};
	readonly runtimeState: {
		readonly status: 'unavailable';
		readonly message: string;
	};
}

export interface BuildOutputsProvenanceInput {
	readonly architecture: Architecture;
	readonly fileOutputs?: readonly FileOutput[];
	readonly diskSourceRevision?: string;
	readonly liveProjection?: LiveProjectionState;
	readonly enginePlanReport?: HostEnginePlanReport | null;
}

/**
 * Builds strictly separated metadata-only output projections:
 * 1) Source-declared HCL output metadata (never presented as evaluated runtime values, sensitive redacted),
 * 2) Existing sanitized plan output changes (metadata only, revision/stale bound, non-applied),
 * 3) Runtime / state outputs explicitly marked unavailable in Studio.
 */
export function buildOutputsProvenance(input: BuildOutputsProvenanceInput): OutputsProvenanceSummary {
	const fileOutByName = new Map((input.fileOutputs ?? []).map(o => [o.name, o]));
	const freshness: OutputsProvenanceSummary['freshness'] =
		input.liveProjection?.status === 'invalid-stale' || input.liveProjection?.status === 'stale'
			? 'stale'
			: input.liveProjection?.status === 'live' || input.liveProjection?.status === 'partial'
				? 'provisional-buffer'
				: 'current';

	const seen = new Set<string>();
	const declared: DeclaredOutputMetadata[] = [];

	for (const output of input.architecture.outputs ?? []) {
		seen.add(output.name);
		const fileOut = fileOutByName.get(output.name);
		const sensitive = !!output.sensitive || !!fileOut?.sensitive || isSensitiveName(output.name);
		declared.push({
			id: output.id,
			name: output.name,
			file: fileOut?.file ?? outputSourceFile(input.architecture, output),
			origin: fileOut ? 'source-declared' : 'studio-draft-only',
			sensitive,
			...(output.description ?? fileOut?.description ? { description: output.description ?? fileOut?.description } : {}),
			expression: sensitive ? REDACTED_OUTPUT_EXPRESSION : output.value,
		});
	}

	// Include source-declared outputs whose values Rust omitted (e.g., sensitive literals)
	for (const fileOut of input.fileOutputs ?? []) {
		if (seen.has(fileOut.name)) {
			continue;
		}
		const sensitive = fileOut.sensitive || isSensitiveName(fileOut.name);
		declared.push({
			id: `output.${fileOut.name}`,
			name: fileOut.name,
			file: fileOut.file,
			origin: 'source-declared',
			sensitive,
			...(fileOut.description ? { description: fileOut.description } : {}),
			expression: sensitive || !fileOut.value ? REDACTED_OUTPUT_EXPRESSION : fileOut.value,
		});
	}

	declared.sort((a, b) => a.name.localeCompare(b.name));

	const plan = input.enginePlanReport;
	const planChanges = plan
		? {
			engineLabel: `${plan.engine === 'openTofu' ? 'OpenTofu' : 'Terraform'} ${plan.engineVersion}`,
			sourceRevisionShort: plan.sourceRevision.slice(0, 8),
			stale: !!(input.diskSourceRevision && plan.sourceRevision !== input.diskSourceRevision),
			boundaryNote: 'Read-only speculative plan preview — not applied. Source revision match does not establish full input completeness (.tfvars, lockfile, and local modules are outside disk sourceRevision).',
			items: plan.outputChanges.slice(0, 128).map(item => ({
				name: item.name,
				actions: item.actions,
				sensitive: item.sensitive,
			})),
		}
		: undefined;

	return {
		...(input.diskSourceRevision ? { diskRevisionShort: input.diskSourceRevision.slice(0, 8) } : {}),
		freshness,
		declared: declared.slice(0, 256),
		declaredBoundaryNote: 'Declared HCL output expressions only — not an evaluated runtime output or deployed state value. Sensitive expressions are redacted.',
		...(planChanges ? { planChanges } : {}),
		runtimeState: {
			status: 'unavailable',
			message: 'Runtime output values are unavailable in Studio — no terraform/tofu apply or remote state read has run. Local state output names (metadata only), when present on disk, appear in Project Status.',
		},
	};
}
