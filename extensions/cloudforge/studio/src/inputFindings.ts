/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The inputs a plan would stop on. The Variables panel, the header, Issues and Problems all read this,
// so they can't disagree. Zero React/DOM imports; tested directly in Node.

import type { Diagnostic } from './diagnostics.ts';
import { bindingTarget, fieldTargetPath } from './fieldBindings.ts';
import type { InputReply } from './inputFiles.ts';
import type { Architecture } from './model.ts';
import type { FileVariable } from './resourceValues.ts';
import { variableUses, type VariableDefinition } from './variables.ts';

export const INPUT_UNDECLARED = 'input-undeclared';
export const INPUT_NEEDS_VALUE = 'input-needs-value';
/** Findings about an input, not about what a file says: saving the resource is still right. */
export const isInputFinding = (finding: Pick<Diagnostic, 'code'>): boolean => finding.code === INPUT_UNDECLARED || finding.code === INPUT_NEEDS_VALUE;
/** The variable that a finding of `inputFindings` is about. */
export const inputOfFinding = (finding: Pick<Diagnostic, 'id' | 'code'>): string | undefined => isInputFinding(finding) ? finding.id.slice(finding.id.indexOf(':') + 1) : undefined;

type Uses = ReadonlyMap<string, ReadonlySet<string>>;

/** Names that resources use and no variable declares. */
export function undeclaredInputs(architecture: Architecture, fileVariables: readonly FileVariable[] = [], uses: Uses = variableUses(architecture)): string[] {
	const declared = new Set([...(architecture.variables ?? []), ...fileVariables].map(item => item.name));
	return [...uses.keys()].filter(name => !declared.has(name));
}

/** True when a plan finds a value for this input: a default, a loaded file, a stored secret or a linked account. */
export function inputHasValue(variable: VariableDefinition, inventory: InputReply, fileVariables: readonly FileVariable[] = [], environmentFile?: string): boolean {
	const { name } = variable;
	return variable.defaultValue !== undefined
		|| fileVariables.some(item => item.name === name && item.default !== undefined)
		|| !!inventory.stored?.includes(name)
		|| !!inventory.projectBindings?.includes(name)
		|| !!inventory.files?.some(file => (file.autoLoaded || file.file === environmentFile) && file.names.includes(name))
		|| !!inventory.review?.rows?.some(row => row.name === name && row.sources.length > 0);
}

/** Used inputs without a value. Empty until the engine has said which files and secrets there are. */
export function inputsWithoutValue(architecture: Architecture, inventory: InputReply | undefined, fileVariables: readonly FileVariable[] = [], environmentFile?: string, uses: Uses = variableUses(architecture)): VariableDefinition[] {
	return inventory?.files ? (architecture.variables ?? []).filter(variable => uses.has(variable.name) && !inputHasValue(variable, inventory, fileVariables, environmentFile)) : [];
}

/** One finding for each input, on the first resource that uses it: undeclared stops Terraform, without a value stops a plan. */
export function inputFindings(architecture: Architecture, options: {
	readonly inventory?: InputReply; readonly fileVariables?: readonly FileVariable[]; readonly environmentFile?: string;
	/** Some files could not be read, so a declaration may be there without Studio knowing. */ readonly declarationsUnknown?: boolean;
}): Diagnostic[] {
	const uses = variableUses(architecture);
	const finding = (name: string, severity: Diagnostic['severity'], code: string, message: string, remediation: string): Diagnostic => {
		const ids = uses.get(name)!;
		const resource = architecture.resources.find(item => ids.has(item.id));
		const others = ids.size - 1;
		const path = resource && fieldOfInput(architecture, resource, name);
		return { id: code + ':' + name, resourceId: resource?.id ?? '', severity, code, source: 'local', remediation, ...(path ? { path } : {}),
			message: 'var.' + name + ' ' + message + (others > 0 ? ' ' + others + ' other resource' + (others === 1 ? ' uses' : 's use') + ' it too.' : '') };
	};
	return [
		...(options.declarationsUnknown ? [] : undeclaredInputs(architecture, options.fileVariables, uses)).map(name => finding(name, 'error', INPUT_UNDECLARED, 'is used but not declared.', 'Declare it in Variables, or use a variable that is there.')),
		...inputsWithoutValue(architecture, options.inventory, options.fileVariables, options.environmentFile, uses).map(({ name }) => finding(name, 'warning', INPUT_NEEDS_VALUE, 'needs a value before you deploy.', 'Set it in Variables.')),
	];
}

function fieldOfInput(architecture: Architecture, resource: Architecture['resources'][number], name: string): string | undefined {
	const id = architecture.variables?.find(item => item.name === name)?.id;
	const key = id && Object.entries(resource.fieldBindings ?? {}).find(([, binding]) => binding.variableId === id)?.[0];
	const target = key ? bindingTarget(key) : undefined;
	if (target) { return fieldTargetPath(resource, target).join('.'); }
	const text = new RegExp('\\bvar\\.' + name + '(?![\\w-])');
	const setting = Object.keys(resource.settings).find(item => text.test(resource.settings[item]));
	return setting && fieldTargetPath(resource, { kind: 'setting', name: setting }).join('.');
}
