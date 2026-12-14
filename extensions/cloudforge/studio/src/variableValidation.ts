/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Low-code Terraform `validation` rules. Each rule is stored as the preset the person picked, so
 * the form can show it again, and is written to HCL as a `condition` + `error_message` pair.
 */
export type ValidationRule =
	| { kind: 'allowed'; values: string[]; message?: string }
	| { kind: 'length'; min?: number; max?: number; message?: string }
	| { kind: 'range'; min?: number; max?: number; message?: string }
	| { kind: 'pattern'; regex: string; message?: string }
	| { kind: 'count'; min?: number; max?: number; message?: string }
	| { kind: 'custom'; condition: string; message: string };

export const validationKinds: Record<ValidationRule['kind'], { label: string; help: string }> = {
	allowed: { label: 'Allowed values', help: 'Only accept one of these values.' },
	length: { label: 'Text length', help: 'Minimum and/or maximum number of characters.' },
	range: { label: 'Number range', help: 'Smallest and/or largest number allowed.' },
	pattern: { label: 'Matches a pattern', help: 'A regular expression the whole value must match.' },
	count: { label: 'Number of items', help: 'How many entries the list or map may have.' },
	custom: { label: 'Custom condition', help: 'Any Terraform expression that is true for a valid value.' },
};

/** Which presets make sense for a variable type. */
export function validationKindsFor(type: string): ValidationRule['kind'][] {
	if (type === 'string') { return ['allowed', 'length', 'pattern', 'custom']; }
	if (type === 'number') { return ['allowed', 'range', 'custom']; }
	if (type.startsWith('list') || type.startsWith('map') || type.startsWith('set')) { return ['count', 'custom']; }
	return ['custom'];
}

const q = (text: string) => JSON.stringify(text);
const both = (parts: string[]) => parts.length ? parts.join(' && ') : 'true';

export function validationCondition(rule: ValidationRule, name: string, type = 'string'): string {
	const v = 'var.' + name;
	switch (rule.kind) {
		case 'allowed': return `contains([${rule.values.map(value => type === 'number' && value.trim() !== '' && !Number.isNaN(Number(value)) ? String(Number(value)) : q(value)).join(', ')}], ${v})`;
		case 'length': return both([rule.min !== undefined ? `length(${v}) >= ${rule.min}` : '', rule.max !== undefined ? `length(${v}) <= ${rule.max}` : ''].filter(Boolean));
		case 'range': return both([rule.min !== undefined ? `${v} >= ${rule.min}` : '', rule.max !== undefined ? `${v} <= ${rule.max}` : ''].filter(Boolean));
		case 'count': return both([rule.min !== undefined ? `length(${v}) >= ${rule.min}` : '', rule.max !== undefined ? `length(${v}) <= ${rule.max}` : ''].filter(Boolean));
		case 'pattern': return `can(regex(${q('^(?:' + rule.regex + ')$')}, ${v}))`;
		case 'custom': return rule.condition.trim();
	}
}

export function validationMessage(rule: ValidationRule, name: string): string {
	if (rule.message?.trim()) { return rule.message.trim(); }
	switch (rule.kind) {
		case 'allowed': return `${name} must be one of: ${rule.values.join(', ')}.`;
		case 'length': return `${name} must be ${span(rule.min, rule.max)} characters long.`;
		case 'range': return `${name} must be ${span(rule.min, rule.max)}.`;
		case 'count': return `${name} must have ${span(rule.min, rule.max)} items.`;
		case 'pattern': return `${name} must match the pattern ${rule.regex}.`;
		case 'custom': return rule.message;
	}
}

function span(min?: number, max?: number): string {
	if (min !== undefined && max !== undefined) { return `between ${min} and ${max}`; }
	if (min !== undefined) { return `at least ${min}`; }
	if (max !== undefined) { return `at most ${max}`; }
	return 'valid';
}

/** A problem with the rule itself, shown under it before Save. */
export function validationRuleIssue(rule: ValidationRule): string | undefined {
	switch (rule.kind) {
		case 'allowed': return rule.values.filter(value => value.trim()).length ? undefined : 'Add at least one allowed value.';
		case 'length': case 'range': case 'count':
			if (rule.min === undefined && rule.max === undefined) { return 'Set a minimum, a maximum or both.'; }
			return rule.min !== undefined && rule.max !== undefined && rule.min > rule.max ? 'The minimum is larger than the maximum.' : undefined;
		case 'pattern': try { new RegExp(rule.regex); return rule.regex ? undefined : 'Enter a pattern.'; } catch { return 'This pattern is not a valid regular expression.'; }
		case 'custom': return !rule.condition.trim() ? 'Enter a condition.' : !rule.message.trim() ? 'Enter the error message people see.' : !/\bvar\./.test(rule.condition) ? 'The condition must refer to the variable (var.name).' : undefined;
	}
}

/** HCL lines for all rules, indented for a variable block. */
export function validationBlocks(rules: readonly ValidationRule[] | undefined, name: string, type: string): string[] {
	return (rules ?? []).filter(rule => !validationRuleIssue(rule)).flatMap(rule => ['', '  validation {', `    condition     = ${validationCondition(rule, name, type)}`, `    error_message = ${q(validationMessage(rule, name))}`, '  }']);
}

/** Checks a literal value against the presets that can be evaluated without Terraform. */
export function validationFailure(rules: readonly ValidationRule[] | undefined, name: string, value: unknown): string | undefined {
	for (const rule of rules ?? []) {
		if (validationRuleIssue(rule)) { continue; }
		const fail = () => validationMessage(rule, name);
		if (rule.kind === 'allowed' && !rule.values.map(String).includes(String(value))) { return fail(); }
		if ((rule.kind === 'length' || rule.kind === 'count') && value !== null && value !== undefined) {
			const size = typeof value === 'string' || Array.isArray(value) ? value.length : typeof value === 'object' ? Object.keys(value).length : undefined;
			if (size !== undefined && ((rule.min !== undefined && size < rule.min) || (rule.max !== undefined && size > rule.max))) { return fail(); }
		}
		if (rule.kind === 'range' && typeof value === 'number' && ((rule.min !== undefined && value < rule.min) || (rule.max !== undefined && value > rule.max))) { return fail(); }
		if (rule.kind === 'pattern' && typeof value === 'string' && !new RegExp('^(?:' + rule.regex + ')$').test(value)) { return fail(); }
	}
	return undefined;
}
