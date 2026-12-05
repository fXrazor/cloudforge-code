/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Plain-English sentence for one proposed change, written before the change lands (live sync
// design, Phase 4). Pure: no React, no DOM, no HCL. The sentence comes from the operation, never
// from generated text. Sensitive values are never printed.

export type ChangeKind = 'setField' | 'addResource' | 'removeResource' | 'renameResource';

/** Risk class, from the existing field-impact guidance. `none` means no effect on a live resource. */
export type ChangeRisk = 'none' | 'restart' | 'replacement';

export interface ProposedChange {
	readonly kind: ChangeKind;
	/** Human label of the resource, such as `web-tier`. Never a Terraform internal ID. */
	readonly resourceLabel: string;
	/** Field path such as `sku` or `network_rules.default_action`. Required for `setField`. */
	readonly field?: string;
	readonly before?: string;
	readonly after?: string;
	/** A new name for `renameResource`. */
	readonly newLabel?: string;
	readonly sensitive?: boolean;
	readonly risk?: ChangeRisk;
	/** Resources that depend on the changed one, so removal or rename can name them. */
	readonly dependents?: readonly string[];
}

export interface ChangeSentence {
	readonly text: string;
	readonly risk: ChangeRisk;
	/** A replacement or removal needs an explicit confirm step before it is applied. */
	readonly needsConfirm: boolean;
}

const REDACTED = '[hidden]';

function value(change: ProposedChange, raw: string | undefined): string {
	if (change.sensitive) { return REDACTED; }
	if (raw === undefined || raw === '') { return 'empty'; }
	return `“${raw}”`;
}

function risk(change: ProposedChange): ChangeRisk {
	return change.risk ?? 'none';
}

function consequence(level: ChangeRisk): string {
	switch (level) {
		case 'replacement': return 'This replaces the resource, so its existing data can be lost.';
		case 'restart': return 'This restarts the resource.';
		default: return 'This takes effect on the next plan, with no restart.';
	}
}

function dependentNote(change: ProposedChange): string {
	const names = change.dependents ?? [];
	if (names.length === 0) { return ''; }
	const shown = names.slice(0, 3).join(', ');
	const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
	return ` ${shown}${more} depend on it.`;
}

/**
 * One sentence that says what the change does, its risk, and what depends on it.
 * `needsConfirm` is true for replacement, removal and rename: those stop for an explicit confirm.
 */
export function describeChange(change: ProposedChange): ChangeSentence {
	const level = risk(change);
	switch (change.kind) {
		case 'setField': {
			const field = change.field ?? 'a setting';
			const text = `Set ${field} on ${change.resourceLabel} from ${value(change, change.before)} to ${value(change, change.after)}. ${consequence(level)}`;
			return { text, risk: level, needsConfirm: level === 'replacement' };
		}
		case 'addResource': {
			const text = `Add ${change.resourceLabel}, with its safe defaults filled in. Nothing else changes.`;
			return { text, risk: 'none', needsConfirm: false };
		}
		case 'removeResource': {
			const text = `Remove ${change.resourceLabel} from the code.${dependentNote(change)} The resource is deleted on the next apply.`;
			return { text, risk: 'replacement', needsConfirm: true };
		}
		case 'renameResource': {
			const to = change.newLabel ?? 'a new name';
			const text = `Rename ${change.resourceLabel} to ${to}. This replaces the resource, so its existing data can be lost.${dependentNote(change)}`;
			return { text, risk: 'replacement', needsConfirm: true };
		}
	}
}
