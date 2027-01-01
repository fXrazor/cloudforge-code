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
import { providerValues, providerValueVersions } from './providerValues.data.ts';
import { bindingKey, bindingTarget, fieldPath, fieldTargetPath, type FieldTarget } from './fieldBindings.ts';
import { dynamicBlockConfigured, extraFieldValue, setOnlyInFile } from './additionalTerraform.ts';
import { setAttributeEnhancer, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { limits } from './cloudlab-core/catalog/types.ts';
import { applyQuickStart } from './quickStartDefaults.ts';

/** Members are argument or block paths from the resource root, without list indexes (e.g. `site_config.application_stack`). */
/** `together`: the provider's RequiredWith ("all of … must be specified"): once one member is set, all must be. A one-member group is simply required. */
export interface OneOfRule { readonly members: readonly string[]; readonly exactly: boolean; readonly together?: boolean }
/** A value rule for one argument (path without indexes, e.g. `sku.tier`): allowed values, or the shape the provider checks. */
export interface ValueRule { readonly options?: readonly string[]; readonly itemOptions?: readonly string[]; readonly format?: 'arm-id' | 'arn' | 'iam-member'; readonly example?: string; readonly min?: number; readonly max?: number; readonly length?: readonly [number, number]; readonly anyCase?: boolean }
export interface ProviderRuleSet { readonly provider: string; readonly version: string; readonly oneOf: Readonly<Record<string, readonly OneOfRule[]>>; readonly values?: Readonly<Record<string, Readonly<Record<string, ValueRule>>>>; readonly retired?: Readonly<Record<string, string>> }

/** Resource types the provider marks deprecated or retiring (Dale, 6 Dec: hidden from the palette; existing ones get a warning). */
export function retiredMessage(type: string): string | undefined {
	for (const set of providerRuleData) { const message = set.retired?.[type]; if (message !== undefined) { return message || 'The provider marks this resource type as deprecated.'; } }
	return undefined;
}

/** A retirement notice from a validate diagnostic ("Deprecated Resource"). */
export function parseRetiredDiagnostic(summary: string, detail: string): string | undefined {
	return /^Deprecated Resource$/i.test(summary.trim()) ? detail.replace(/\s+/g, ' ').trim().slice(0, 300) : undefined;
}

export function oneOfRules(type: string): readonly OneOfRule[] {
	for (const set of providerRuleData) { const rules = set.oneOf[type]; if (rules) { return rules; } }
	return [];
}

/** A pick-one rule from a validate diagnostic, or undefined when the diagnostic is something else. */
export function parseOneOfDiagnostic(summary: string, detail: string): OneOfRule | undefined {
	const together = /all of `([^`]+)` must be specified/.exec(detail);
	if (together) { const members = normalise(together[1].split(',')); return members.length > 1 ? { members, exactly: false, together: true } : undefined; }
	const sdk = /one of `([^`]+)` must be specified/.exec(detail);
	if (sdk) { const members = normalise(sdk[1].split(',')); return members.length > 0 ? { members, exactly: /Invalid combination of arguments/.test(summary) } : undefined; }
	const onlyOne = /one \(and only one\) of \[(.+?)\] is required/.exec(detail);
	if (onlyOne) { const members = normalise(splitList(onlyOne[1])); return members.length > 1 ? { members, exactly: true } : undefined; }
	const block = /Block ([A-Za-z_][A-Za-z0-9_]*) must have a configuration value as the provider has marked it as required/.exec(detail);
	if (block) { return { members: [block[1]], exactly: true }; }
	const exactly = /Exactly one of these attributes must be configured:\s*\[(.+)\]/.exec(detail);
	if (exactly) { const members = normalise(splitList(exactly[1])); return members.length > 1 ? { members, exactly: true } : undefined; }
	const atLeast = /At least one attribute out of \[(.+)\] must be specified/.exec(detail);
	if (atLeast) { const members = normalise(splitList(atLeast[1])); return members.length > 1 ? { members, exactly: false } : undefined; }
	return undefined;
}

const splitList = (text: string): string[] => { const out: string[] = []; let depth = 0, current = ''; for (const char of text) { if (char === '[') { depth++; } if (char === ']') { depth--; } if (char === ',' && depth === 0) { out.push(current); current = ''; } else { current += char; } } out.push(current); return out; };
/** Plugin framework sibling paths: `a[0].b.<.c` means `a[0].b` and `a[0].c`. */
const siblings = (members: string[]): string[] => members.flatMap(member => { const parts = member.trim().split('.<.'); if (parts.length === 1) { return [member]; } const base = parts[0].split('.').slice(0, -1).join('.'); return [parts[0], ...parts.slice(1).map(part => (base ? base + '.' : '') + part)]; });
const normalise = (raw: string[]) => { const members = siblings(raw); return [...new Set(members.map(member => member.trim().replace(/^Root\(|\)$/g, '').replace(/\[\d+\]|\.\d+(?=\.|$)/g, '').replace(/^\./, '')).filter(member => /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(member)))].sort(); };

/** Merge rules, keeping existing ones; returns the number added. */
export function mergeOneOf(into: Record<string, OneOfRule[]>, type: string, rule: OneOfRule): boolean {
	const list = into[type] ??= [];
	const key = (rule.together ? '&' : '') + rule.members.join(',');
	const existing = list.find(item => (item.together ? '&' : '') + item.members.join(',') === key);
	if (existing) { if (rule.exactly && !existing.exactly) { list[list.indexOf(existing)] = rule; } return false; }
	list.push(rule);
	return true;
}

/** Scopes a rule applies in: the resource root (no `blockId`), or each instance of the block that holds all its members. */
function scopes(resource: Resource, rule: OneOfRule): { prefix: string[]; values: Record<string, string>; blocks: ResourceBlock[]; blockId?: string }[] {
	const paths = rule.members.map(member => member.split('.'));
	const prefix: string[] = [];
	for (let index = 0; paths.every(path => path.length > index + 1) && paths.every(path => path[index] === paths[0][index]); index++) { prefix.push(paths[0][index]); }
	let level: { values: Record<string, string>; blocks: ResourceBlock[]; blockId?: string }[] = [{ values: resource.settings, blocks: resource.blocks }];
	for (const type of prefix) { level = level.flatMap(scope => scope.blocks.filter(block => block.type === type).map(block => ({ values: block.values, blocks: block.blocks, blockId: block.id }))); }
	return level.map(scope => ({ ...scope, prefix }));
}

type Scope = { values: Record<string, string>; blocks: ResourceBlock[]; blockId?: string };

/**
 * How sure it is that an argument or block is set. `maybe` is written in the file, but Terraform decides whether it
 * is there: a `dynamic` block can come out empty, and an expression can be null. That is enough to call it set, and
 * not enough to say that it collides with another one.
 */
function presence(resource: Resource, scope: Scope, relative: string[]): 'set' | 'maybe' | undefined {
	const [head, ...rest] = relative;
	const inDynamic = dynamicBlockConfigured(resource, head, scope.blockId);
	if (rest.length) {
		const inner = scope.blocks.filter(block => block.type === head).map(block => presence(resource, { values: block.values, blocks: block.blocks, blockId: block.id }, rest));
		return inner.includes('set') ? 'set' : inner.includes('maybe') || inDynamic ? 'maybe' : undefined;
	}
	const valueKeys = new Set<string>([head]);
	for (const name of Object.keys(scope.values)) {
		const path = scope.blockId ? fieldPath(name).join('.') : fieldTargetPath(resource, { kind: 'setting', name }).join('.');
		if (path === head) { valueKeys.add(name); }
	}
	for (const key of [...Object.keys(resource.fieldBindings ?? {}), ...Object.keys(resource.resourceRefs ?? {})]) {
		const target = bindingTarget(key);
		if (scope.blockId && target?.kind === 'block' && target.blockId === scope.blockId && fieldPath(target.name).join('.') === head) { valueKeys.add(target.name); }
		else if (!scope.blockId && target?.kind === 'setting' && fieldTargetPath(resource, target).join('.') === head) { valueKeys.add(target.name); }
	}
	for (const name of valueKeys) {
		if ((scope.values[name] ?? '').trim() !== '' && scope.values[name] !== '[]') { return 'set'; }
	}
	if (scope.blocks.some(block => block.type === head)) { return 'set'; }
	for (const name of valueKeys) {
		const target: FieldTarget = scope.blockId ? { kind: 'block', blockId: scope.blockId, name } : { kind: 'setting', name };
		const key = bindingKey(target);
		const extra = extraFieldValue(resource, target);
		if (extra !== undefined) { return /\bnull\b/.test(JSON.stringify(extra)) ? 'maybe' : 'set'; }
		if (resource.resourceRefs?.[key]) { return 'set'; }
		// A variable can be null too: `source_image_id = var.image` beside a dynamic source_image_reference.
		if (resource.fieldBindings?.[key]) { return 'maybe'; }
	}
	if (!scope.blockId && resource.terraformExtras?.blocks?.some(block => block.type === head)) { return 'set'; }
	return inDynamic || setOnlyInFile(resource, head, scope.blockId) ? 'maybe' : undefined;
}
const present = (resource: Resource, scope: Scope, relative: string[]): boolean => presence(resource, scope, relative) !== undefined;

/** Places where a pick-one rule has no member set: the values and blocks to fill there, and the members relative to it. */
export function unmetOneOf(resource: Resource, rule: OneOfRule): { prefix: string[]; values: Record<string, string>; blocks: ResourceBlock[]; members: string[] }[] {
	if (rule.together) { return []; }
	return scopes(resource, rule).flatMap(scope => { const relative = rule.members.map(member => member.split('.').slice(scope.prefix.length)); return relative.some(path => present(resource, scope, path)) ? [] : [{ prefix: scope.prefix, values: scope.values, blocks: scope.blocks, members: relative.map(path => path.join('.')) }]; });
}

/** Places where a set-together rule has some members set but not all: the values and blocks there, and the missing members. */
export function unmetTogether(resource: Resource, rule: OneOfRule): { prefix: string[]; values: Record<string, string>; blocks: ResourceBlock[]; set: string[]; missing: string[] }[] {
	if (!rule.together) { return []; }
	return scopes(resource, rule).flatMap(scope => {
		const relative = rule.members.map(member => member.split('.').slice(scope.prefix.length));
		const set = relative.filter(path => presence(resource, scope, path) === 'set').map(path => path.join('.'));
		const missing = relative.filter(path => !present(resource, scope, path)).map(path => path.join('.'));
		return set.length && missing.length ? [{ prefix: scope.prefix, values: scope.values, blocks: scope.blocks, set, missing }] : [];
	});
}

/** Form issues for unmet pick-one rules, worded for the form: "address_space: Set one of address_space or ip_address_pool". */
export function oneOfIssues(resource: Resource, type: string, missingCheckedElsewhere = false): string[] {
	const issues: string[] = [];
	for (const rule of oneOfRules(type)) {
		if (rule.together) { for (const scope of unmetTogether(resource, rule)) { const where = scope.prefix.length ? scope.prefix.join('.') + '.' : ''; issues.push(where + scope.missing[0] + ': Set together with ' + scope.set.join(', ')); } continue; }
		for (const scope of scopes(resource, rule)) {
			const relative = rule.members.map(member => member.split('.').slice(scope.prefix.length));
			const set = relative.filter(path => present(resource, scope, path));
			const sure = set.filter(path => presence(resource, scope, path) === 'set');
			const names = relative.map(path => path.join('.'));
			const where = scope.prefix.length ? scope.prefix.join('.') + '.' : '';
			const list = names.length === 1 ? names[0] : names.length === 2 ? names.join(' or ') : names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1];
			if (!set.length) { if (!missingCheckedElsewhere) { issues.push(where + names[0] + (names.length === 1 ? ': Required' : ': Set one of ' + list)); } }
			else if (rule.exactly && sure.length > 1) { issues.push(where + sure[0].join('.') + ': Set only one of ' + list); }
		}
	}
	return issues;
}

/** What the providers answered when asked for every argument (providerValues.data.ts), and beside it the shapes learnt before. */
export function valueRules(type: string): Readonly<Record<string, ValueRule>> {
	const learnt = providerRuleData.find(set => set.values?.[type])?.values?.[type] ?? {};
	const asked = providerValues[type] ?? {};
	return Object.fromEntries([...new Set([...Object.keys(learnt), ...Object.keys(asked)])].map(path => {
		const { options, itemOptions, ...shape } = learnt[path] ?? {};
		return [path, asked[path] ? { ...(asked[path].options ? {} : { ...(options ? { options } : {}), ...(itemOptions ? { itemOptions } : {}) }), ...shape, ...asked[path] } : learnt[path]];
	}));
}

/**
 * The rule for one argument of the provider version that an architecture really uses. A newer provider may take more
 * values, and one of another major version other ones, so there the list only suggests, or is left out.
 */
export function rulesForVersion(type: string, version: string): { readonly rules: Readonly<Record<string, ValueRule>>; readonly sure: boolean } {
	const parts = (text: string) => text.split('.').map(part => Number.parseInt(part, 10) || 0);
	const [used, asked] = [parts(version), parts(providerValueVersions[type.split('_')[0]] ?? '')];
	if (used[0] !== asked[0]) { return { rules: {}, sure: false }; }
	const at = used.findIndex((part, index) => part !== (asked[index] ?? 0));
	return { rules: providerValues[type] ?? {}, sure: at < 0 || used[at] < (asked[at] ?? 0) };
}

/** A value rule from a validate diagnostic: allowed values, an Azure id shape (with the validator's example), an ARN or an IAM member. */
export function parseValueDiagnostic(summary: string, detail: string): ValueRule | undefined {
	detail = summary + '\n' + detail;
	const quoted = (list: string) => [...list.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(match => match[1]);
	const sdkEnum = /expected .+? to be one of \[(.*?)\], got /s.exec(detail);
	if (sdkEnum) { const options = (sdkEnum[1].includes('"') ? quoted(sdkEnum[1]) : sdkEnum[1].split(/\s+/)).filter(Boolean); return options.length ? { options } : undefined; }
	const frameworkEnum = /value must be one of:\s*\[(.*?)\]/s.exec(detail);
	if (frameworkEnum) { const options = quoted(frameworkEnum[1]).filter(Boolean); return options.length ? { options } : undefined; }
	const awsEnum = /Valid Values:\s*\[([^\]]*)\]/.exec(detail);
	if (awsEnum) { const options = awsEnum[1].split(/\s+/).filter(Boolean); return options.length ? { options } : undefined; }
	const literal = /doesn't match regexp "\^([A-Za-z0-9_.-]+)\$"/.exec(detail);
	if (literal) { return { options: [literal[1]] }; }
	// The validator's own example id; never the check's stand-in (…/providers/Example/items/fbt).
	const armId = [...detail.matchAll(/(\/subscriptions\/[^\s`"',]+)/g)].map(match => match[1]).find(id => !/\/Example\/items\//.test(id));
	if (armId && /ID/.test(detail)) { return { format: 'arm-id', example: armId.replace(/[.:]$/, '') }; }
	if (/Invalid ARN|is an invalid ARN/.test(summary + ' ' + detail)) { return { format: 'arn' }; }
	if (/invalid value .* for member/i.test(detail)) { return { format: 'iam-member' }; }
	return undefined;
}

/** The argument path (blocks then argument, no indexes) that main.tf line `line` (1-based) sets. */
export function argumentPathAt(code: readonly string[], line: number): string | undefined {
	const at = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(code[line - 1] ?? '');
	if (!at) { return undefined; }
	const path = [at[2]];
	let indent = at[1].length;
	for (let index = line - 2; index >= 0 && indent > 0; index--) {
		const header = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*\{\s*$/.exec(code[index]);
		if (header && header[1].length < indent) { path.unshift(header[2]); indent = header[1].length; }
		else if (/^\s*resource "/.test(code[index])) { break; }
	}
	return path.join('.');
}

export function mergeValue(into: Record<string, Record<string, ValueRule>>, type: string, path: string, rule: ValueRule): boolean {
	const rules = into[type] ??= {};
	// Keep what was learnt first: only add missing parts, so two validators that disagree can't swap the rule every round.
	const existing = rules[path] ?? {};
	const added = Object.fromEntries(Object.entries(rule).filter(([key]) => !(key in existing)));
	if (!Object.keys(added).length) { return false; }
	rules[path] = { ...existing, ...added };
	return true;
}

/** Whether a value is in the list, as the provider compares it. */
export const listed = (value: string, options: readonly string[], anyCase?: boolean): boolean => options.includes(value) || !!anyCase && options.some(option => option.toLowerCase() === value.toLowerCase());

/** What is wrong with the size of a literal value: a number outside its limits, or a text of the wrong length. */
export function limitIssue(value: string, attribute: Pick<AttrDef, 'type' | 'min' | 'max' | 'length'>): string | undefined {
	const { min, max, length } = attribute;
	if (attribute.type === 'number' && Number.isFinite(Number(value)) && (Number(value) < (min ?? -Infinity) || Number(value) > (max ?? Infinity))) { return min === undefined ? 'Enter ' + max + ' or less' : max === undefined ? 'Enter ' + min + ' or more' : 'Enter a number from ' + min + ' to ' + max; }
	if (attribute.type === 'string' && length && !looksLikeExpression(value) && ([...value].length < length[0] || [...value].length > length[1])) { return length[0] === length[1] ? 'Enter exactly ' + length[0] + ' characters' : 'Enter ' + length[0] + ' to ' + length[1] + ' characters'; }
	return undefined;
}

/** Where the list belongs: the values of a text, or each item of a list. For a map the provider means its keys, which the form does not check. */
export const withValues = (type: AttrDef['type'], values: string[]): Pick<AttrDef, 'options' | 'itemOptions'> => type === 'list' ? { itemOptions: values } : type === 'map' || type === 'json' || type === 'block' ? {} : { options: values };

/** Fold value rules into loaded provider forms, so fields get their allowed values, formats and examples. */
const enhance = (attributes: AttrDef[], rules: Readonly<Record<string, ValueRule>>, prefix: string): AttrDef[] => attributes.map(attribute => {
	const rule = rules[prefix + attribute.name];
	const options = (rule?.options ?? rule?.itemOptions)?.filter(Boolean);
	const next = rule ? { ...attribute, ...(options ? withValues(attribute.type, [...options]) : {}), ...limits(rule), ...(rule.format ? { format: rule.format } : {}), ...(rule.example ? { example: rule.example, placeholder: attribute.placeholder ?? rule.example } : {}) } : attribute;
	return next.children ? { ...next, children: enhance(next.children, rules, prefix + attribute.name + '.') } : next;
});
/** Formats every provider uses by naming convention, before anything is learnt: AWS *_arn(s), Google IAM members. */
const conventions = (type: string, attributes: AttrDef[]): AttrDef[] => attributes.map(attribute => {
	const arn = type.startsWith('aws_') && /_arns?$|^arn$/.test(attribute.name) && !attribute.readOnly && (attribute.type === 'string' || attribute.type === 'list');
	const member = type.startsWith('google_') && /_iam_(member|binding)$/.test(type) && /^members?$/.test(attribute.name);
	const next = !attribute.format && (arn || member) ? { ...attribute, format: arn ? 'arn' as const : 'iam-member' as const } : attribute;
	return next.children ? { ...next, children: conventions(type, next.children) } : next;
});
/** A one-member pick-one group is a plain requirement: mark the argument or block required so the form flags it and new resources get the block. */
const requiredByRule = (type: string, attributes: AttrDef[]): AttrDef[] => {
	const names = new Set(oneOfRules(type).filter(rule => rule.members.length === 1 && !rule.together && !rule.members[0].includes('.')).map(rule => rule.members[0]));
	return names.size ? attributes.map(attribute => names.has(attribute.name) && !attribute.required && !attribute.readOnly ? { ...attribute, required: true } : attribute) : attributes;
};
setAttributeEnhancer((type, attributes) => { const rules = valueRules(type); return applyQuickStart(type, requiredByRule(type, conventions(type, Object.keys(rules).length ? enhance(attributes, rules, '') : attributes))); });

export const looksLikeExpression = (value: string) => /^(var|local|data|module)\.|^[a-z][a-z0-9]*_[a-z0-9_]+\.[A-Za-z_]|\$\{/.test(value.trim());

/** Format check for one literal value (lists are checked item by item). */
export function formatIssue(value: string, attribute: Pick<AttrDef, 'format' | 'example' | 'type'>): string | undefined {
	if (!attribute.format || looksLikeExpression(value)) { return undefined; }
	let items: string[] = [value];
	if (attribute.type === 'list') { try { const parsed: unknown = JSON.parse(value); if (Array.isArray(parsed)) { items = parsed.filter((item): item is string => typeof item === 'string'); } } catch { return undefined; } }
	for (const item of items) {
		if (looksLikeExpression(item)) { continue; }
		if (attribute.format === 'arn' && !/^arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:(\d{12}|aws)?:.+/.test(item)) { return 'Enter an ARN, for example arn:aws:iam::123456789012:role/name'; }
		if (attribute.format === 'iam-member' && !/^(allUsers|allAuthenticatedUsers|(user|serviceAccount|group|domain|principal|principalSet|deleted:user|deleted:serviceAccount|deleted:group|projectOwner|projectEditor|projectViewer):\S+)$/.test(item)) { return 'Enter a member such as user:name@example.com or serviceAccount:name@project.iam.gserviceaccount.com'; }
		if (attribute.format === 'arm-id') {
			const shape = (text: string) => text.split('/').map((part, index) => index % 2 === 1 ? part.toLowerCase() : '*').join('/');
			if (!item.startsWith('/subscriptions/') || (attribute.example && shape(item) !== shape(attribute.example))) { return 'Enter an Azure resource ID' + (attribute.example ? ' like ' + attribute.example : ' (/subscriptions/…)'); }
		}
	}
	return undefined;
}
