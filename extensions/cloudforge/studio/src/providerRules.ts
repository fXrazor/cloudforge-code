/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Pick-one rules: argument groups the provider enforces in its code (ExactlyOneOf / AtLeastOneOf),
 * which its published schema does not show. They are learnt from `tofu validate` by
 * scripts/form-build-terraform.ts --learn-rules and stored per provider version in providerRules.data.ts.
 */
import type { Resource, ResourceBlock } from './model.ts';
import { providerRuleData } from './providerRules.data.ts';
import { bindingKey } from './fieldBindings.ts';
import { extraFieldValue } from './additionalTerraform.ts';

/** Members are argument or block paths from the resource root, without list indexes (e.g. `site_config.application_stack`). */
export interface OneOfRule { readonly members: readonly string[]; readonly exactly: boolean }
export interface ProviderRuleSet { readonly provider: string; readonly version: string; readonly oneOf: Readonly<Record<string, readonly OneOfRule[]>> }

export function oneOfRules(type: string): readonly OneOfRule[] {
	for (const set of providerRuleData) { const rules = set.oneOf[type]; if (rules) { return rules; } }
	return [];
}

/** A pick-one rule from a validate diagnostic, or undefined when the diagnostic is something else. */
export function parseOneOfDiagnostic(summary: string, detail: string): OneOfRule | undefined {
	const sdk = /one of `([^`]+)` must be specified/.exec(detail);
	if (sdk) { const members = normalise(sdk[1].split(',')); return members.length > 1 ? { members, exactly: /Invalid combination of arguments/.test(summary) } : undefined; }
	const exactly = /Exactly one of these attributes must be configured:\s*\[(.+)\]/.exec(detail);
	if (exactly) { const members = normalise(splitList(exactly[1])); return members.length > 1 ? { members, exactly: true } : undefined; }
	const atLeast = /At least one attribute out of \[(.+)\] must be specified/.exec(detail);
	if (atLeast) { const members = normalise(splitList(atLeast[1])); return members.length > 1 ? { members, exactly: false } : undefined; }
	return undefined;
}

const splitList = (text: string): string[] => { const out: string[] = []; let depth = 0, current = ''; for (const char of text) { if (char === '[') { depth++; } if (char === ']') { depth--; } if (char === ',' && depth === 0) { out.push(current); current = ''; } else { current += char; } } out.push(current); return out; };
const normalise = (members: string[]) => [...new Set(members.map(member => member.trim().replace(/^Root\(|\)$/g, '').replace(/\[\d+\]|\.\d+(?=\.|$)/g, '').replace(/^\./, '')).filter(member => /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(member)))].sort();

/** Merge rules, keeping existing ones; returns the number added. */
export function mergeOneOf(into: Record<string, OneOfRule[]>, type: string, rule: OneOfRule): boolean {
	const list = into[type] ??= [];
	const key = rule.members.join(',');
	const existing = list.find(item => item.members.join(',') === key);
	if (existing) { if (rule.exactly && !existing.exactly) { list[list.indexOf(existing)] = rule; } return false; }
	list.push(rule);
	return true;
}

/** Scopes a rule applies in: the resource root, or each instance of the block that holds all its members. */
function scopes(resource: Resource, rule: OneOfRule): { prefix: string[]; values: Record<string, string>; blocks: ResourceBlock[]; root: boolean }[] {
	const paths = rule.members.map(member => member.split('.'));
	const prefix: string[] = [];
	for (let index = 0; paths.every(path => path.length > index + 1) && paths.every(path => path[index] === paths[0][index]); index++) { prefix.push(paths[0][index]); }
	let level: { values: Record<string, string>; blocks: ResourceBlock[]; root: boolean }[] = [{ values: resource.settings, blocks: resource.blocks, root: true }];
	for (const type of prefix) { level = level.flatMap(scope => scope.blocks.filter(block => block.type === type).map(block => ({ values: block.values, blocks: block.blocks, root: false }))); }
	return level.map(scope => ({ ...scope, prefix }));
}

function present(resource: Resource, scope: { values: Record<string, string>; blocks: ResourceBlock[]; root: boolean }, relative: string[]): boolean {
	const [head, ...rest] = relative;
	if (rest.length) { return scope.blocks.some(block => block.type === head && present(resource, { values: block.values, blocks: block.blocks, root: false }, rest)); }
	if ((scope.values[head] ?? '').trim() !== '' && scope.values[head] !== '[]') { return true; }
	if (scope.blocks.some(block => block.type === head)) { return true; }
	if (scope.root) {
		if (extraFieldValue(resource, { kind: 'setting', name: head }) !== undefined) { return true; }
		const key = bindingKey({ kind: 'setting', name: head });
		if (resource.fieldBindings?.[key] || resource.resourceRefs?.[key]) { return true; }
		if (resource.terraformExtras?.blocks?.some(block => block.type === head)) { return true; }
	}
	return false;
}

/** Places where a pick-one rule has no member set: the values and blocks to fill there, and the members relative to it. */
export function unmetOneOf(resource: Resource, rule: OneOfRule): { prefix: string[]; values: Record<string, string>; blocks: ResourceBlock[]; members: string[] }[] {
	return scopes(resource, rule).flatMap(scope => { const relative = rule.members.map(member => member.split('.').slice(scope.prefix.length)); return relative.some(path => present(resource, scope, path)) ? [] : [{ prefix: scope.prefix, values: scope.values, blocks: scope.blocks, members: relative.map(path => path.join('.')) }]; });
}

/** Form issues for unmet pick-one rules, worded for the form: "address_space: Set one of address_space or ip_address_pool". */
export function oneOfIssues(resource: Resource, type: string, missingCheckedElsewhere = false): string[] {
	const issues: string[] = [];
	for (const rule of oneOfRules(type)) {
		for (const scope of scopes(resource, rule)) {
			const relative = rule.members.map(member => member.split('.').slice(scope.prefix.length));
			const set = relative.filter(path => present(resource, scope, path));
			const names = relative.map(path => path.join('.'));
			const where = scope.prefix.length ? scope.prefix.join('.') + '.' : '';
			const list = names.length === 2 ? names.join(' or ') : names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1];
			if (!set.length) { if (!missingCheckedElsewhere) { issues.push(where + names[0] + ': Set one of ' + list); } }
			else if (rule.exactly && set.length > 1) { issues.push(where + set[0].join('.') + ': Set only one of ' + list); }
		}
	}
	return issues;
}
