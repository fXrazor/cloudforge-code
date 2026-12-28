/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Policy documents: the JSON that IAM policies, Azure Policy definitions and GCP IAM policies hold
 * in a string argument. Terraform writes them as `jsonencode({...})`, a heredoc or a quoted string.
 *
 * The form keeps the file's own text until the policy is edited, so an untouched policy is never
 * reformatted. An edit writes `jsonencode(...)`, the form HashiCorp recommends. Terraform
 * expressions inside a policy are shown as `${aws_s3_bucket.logs.arn}`; IAM policy variables such
 * as `${aws:username}` stay literal and are written escaped (`$${aws:username}`).
 */

import { key, parseHcl } from './cloudlab-core/hcl.ts';
import { isExpr, isRef, type Value } from './cloudlab-core/model.ts';
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import type { PolicyTemplate } from './policyTemplates.ts';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type PolicyDialect = 'aws-iam' | 'azure-policy-rule' | 'azure-policy-parameters' | 'azure-assignment-parameters' | 'azure-policy-metadata' | 'gcp-iam' | 'json';
/** What an IAM document does: grants to its holder, guards a resource, or says who may assume a role. */
export type IamRole = 'identity' | 'resource' | 'trust';

export interface PolicyKind {
	readonly dialect: PolicyDialect;
	readonly role?: IamRole;
	readonly label: string;
}

const azureDefinitions = /^azurerm_(management_group_)?policy_(set_)?definition$/;
const azureAssignments = /^azurerm_(management_group|subscription|resource_group|resource)_policy_assignment$/;
const azurePolicyMeta = /^azurerm_(management_group_|subscription_|resource_group_|resource_)?policy_(definition|set_definition|assignment|exemption)$/;
/** AWS arguments that hold some other JSON (lifecycle rules, redrive, delivery settings), not IAM. */
const awsOtherJson: Readonly<Record<string, readonly string[]>> = {
	aws_ecr_lifecycle_policy: ['policy'],
	aws_ecr_repository_creation_template: ['lifecycle_policy'],
	aws_opensearchserverless_lifecycle_policy: ['policy'],
	aws_opensearchserverless_security_policy: ['policy'],
	aws_opensearchserverless_access_policy: ['policy'],
	aws_cloudwatch_log_data_protection_policy: ['policy_document'],
	aws_cloudwatch_log_account_policy: ['policy_document'],
	aws_cloudwatch_log_index_policy: ['policy_document'],
	aws_sns_topic_data_protection_policy: ['policy'],
	aws_networkmanager_core_network: ['base_policy_document'],
	aws_networkmanager_core_network_policy_attachment: ['policy_document'],
	aws_dlm_lifecycle_policy: [],
	aws_ses_receipt_filter: [],
	aws_iot_policy_attachment: [],
	aws_eks_pod_identity_association: [],
};
const awsJsonSettings = new Set(['redrive_policy', 'redrive_allow_policy', 'delivery_policy', 'filter_policy', 'archive_policy', 'replay_policy']);
const awsIdentity = /^aws_iam_(role|user|group)_policy$|^aws_iam_policy$|^aws_ssoadmin_permission_set_inline_policy$|^aws_iot_policy$/;

/** Whether `attribute` of `type` holds a policy document, and which language it is written in. */
export function policyKind(type: string, attribute: string): PolicyKind | undefined {
	if (azureDefinitions.test(type) && attribute === 'policy_rule') { return { dialect: 'azure-policy-rule', label: 'Policy rule' }; }
	if (azureDefinitions.test(type) && attribute === 'parameters') { return { dialect: 'azure-policy-parameters', label: 'Parameter definitions' }; }
	if (azureAssignments.test(type) && attribute === 'parameters') { return { dialect: 'azure-assignment-parameters', label: 'Parameter values' }; }
	if (azurePolicyMeta.test(type) && attribute === 'metadata') { return { dialect: 'azure-policy-metadata', label: 'Metadata' }; }
	if (type.startsWith('google_') && /_iam_policy$/.test(type) && attribute === 'policy_data') { return { dialect: 'gcp-iam', role: 'resource', label: 'IAM policy' }; }
	if (type.startsWith('aws_')) {
		const other = awsOtherJson[type];
		if (other) { return other.includes(attribute) ? { dialect: 'json', label: 'JSON document' } : undefined; }
		if (awsJsonSettings.has(attribute) && type !== 'aws_ses_receipt_rule') { return { dialect: 'json', label: 'JSON document' }; }
		if (type === 'aws_iam_role' && attribute === 'assume_role_policy') { return { dialect: 'aws-iam', role: 'trust', label: 'Trust policy' }; }
		if (attribute === 'policy' && awsIdentity.test(type) || attribute === 'inline_policy' || attribute === 'session_policy') { return { dialect: 'aws-iam', role: 'identity', label: 'IAM policy' }; }
		if (/^(policy|policy_document|access_policy|resource_policy|repository_policy|delivery_destination_policy|[a-z0-9]+_policy_document)$/.test(attribute)) { return { dialect: 'aws-iam', role: 'resource', label: 'Resource policy' }; }
	}
	return undefined;
}

export type PolicyRead =
	| { readonly state: 'empty' }
	| { readonly state: 'json'; readonly value: Json; readonly origin: 'literal' | 'jsonencode' }
	| { readonly state: 'expression'; readonly text: string }
	| { readonly state: 'invalid'; readonly text: string; readonly error: string };

/** IAM policy variables (`${aws:username}`, `${s3:prefix}`, `${*}`) are not Terraform interpolations. */
const iamVariable = (inner: string) => /^[A-Za-z0-9-]+:[^}]*$|^[*?$]$/.test(inner);

/** A template string (`"${aws_s3_bucket.b.arn}/*"`) as policy text: Terraform parts keep `${...}`. */
function templateText(text: string): string | undefined {
	const match = /^"([\s\S]*)"$/.exec(text.trim());
	if (!match) { return undefined; }
	let out = '';
	const body = match[1];
	for (let index = 0; index < body.length; index++) {
		const character = body[index];
		if (character === '\\' && index + 1 < body.length) {
			const next = body[++index];
			out += ({ n: '\n', r: '\r', t: '\t' } as Record<string, string>)[next] ?? next;
		} else if (character === '$' && body[index + 1] === '$' && body[index + 2] === '{') {
			out += '$'; index++;
		} else { out += character; }
	}
	return out;
}

/** An HCL value from the reader as policy JSON; expressions become `${...}` strings. */
export function hclToJson(value: Value): Json {
	if (isExpr(value)) {
		const text = value.$expr.trim();
		return text.startsWith('"') ? templateText(text) ?? '${' + text + '}' : '${' + text + '}';
	}
	if (isRef(value)) { return '${' + value.$ref + '}'; }
	if (Array.isArray(value)) { return value.map(hclToJson); }
	if (value !== null && typeof value === 'object') { return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, hclToJson(child as Value)])); }
	return value;
}

/** The argument of `jsonencode(...)`, when the whole expression is one call. */
function jsonencodeArgument(text: string): string | undefined {
	const match = /^jsonencode\s*\(([\s\S]*)\)\s*$/.exec(text.trim());
	if (!match) { return undefined; }
	// The closing parenthesis must close the call, not an inner group: `jsonencode(a)(b)` is rejected.
	let depth = 0; let quoted = false;
	for (let index = 0; index < match[1].length; index++) {
		const character = match[1][index];
		if (quoted) { if (character === '\\') { index++; } else if (character === '"') { quoted = false; } continue; }
		if (character === '"') { quoted = true; } else if ('([{'.includes(character)) { depth++; } else if (')]}'.includes(character)) { depth--; if (depth < 0) { return undefined; } }
	}
	return depth === 0 ? match[1] : undefined;
}

/** Reads the policy in `attribute`: the file's expression when there is one, else the form value. */
export function readPolicy(resource: Resource, attribute: string): PolicyRead {
	const extra = resource.terraformExtras?.attrs[attribute];
	if (extra !== undefined) {
		if (isExpr(extra)) { return readExpression(extra.$expr); }
		if (typeof extra === 'string') { return parseText(extra); }
		return { state: 'json', value: hclToJson(extra), origin: 'jsonencode' };
	}
	return parseText(resource.settings[attribute] ?? '');
}

function readExpression(text: string): PolicyRead {
	const argument = jsonencodeArgument(text);
	if (argument !== undefined) {
		try {
			const parsed = parseHcl('value = ' + argument);
			if (Object.hasOwn(parsed.attrs, 'value') && !parsed.blocks.length) {
				const value = parsed.attrs.value;
				if (isExpr(value) && !/^[[{]/.test(value.$expr.trim())) { return { state: 'expression', text }; }
				return { state: 'json', value: hclToJson(value), origin: 'jsonencode' };
			}
		} catch { /* fall through to the raw expression */ }
	}
	return { state: 'expression', text };
}

function parseText(text: string): PolicyRead {
	if (!text.trim()) { return { state: 'empty' }; }
	// A form value can hold an interpolation such as a catalogue default: "${jsonencode({...})}".
	const interpolation = /^\$\{([\s\S]*)\}$/.exec(text.trim());
	if (interpolation && !text.trim().startsWith('${"')) { return readExpression(interpolation[1]); }
	// A form holds the plain text `${aws:username}` as `$${aws:username}`. Writing the policy adds the second "$" again.
	try { return { state: 'json', value: JSON.parse(text.replace(/\$\$\{([^{}]*)\}/g, (all, inner: string) => iamVariable(inner.trim()) ? '${' + inner + '}' : all)) as Json, origin: 'literal' }; }
	catch (error) { return { state: 'invalid', text, error: error instanceof Error ? error.message : 'Not valid JSON' }; }
}

const escapeLiteral = (text: string) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/%\{/g, '%%{');

/** A policy string as HCL: `${expr}` alone is the bare expression; IAM variables are escaped. */
function stringHcl(text: string): string {
	const whole = /^\$\{([^{}]+)\}$/.exec(text);
	if (whole && !iamVariable(whole[1].trim())) { return whole[1].trim(); }
	let out = '';
	let rest = text;
	for (let match = /\$\{([^{}]*)\}/.exec(rest); match; match = /\$\{([^{}]*)\}/.exec(rest)) {
		out += escapeLiteral(rest.slice(0, match.index));
		out += iamVariable(match[1].trim()) ? '$${' + match[1] + '}' : '${' + match[1] + '}';
		rest = rest.slice(match.index + match[0].length);
	}
	return '"' + out + escapeLiteral(rest).replace(/\$\{/g, '$${') + '"';
}

/** JSON as an HCL expression, laid out as `terraform fmt` would. */
export function jsonHcl(value: Json, indent = ''): string {
	if (value === null) { return 'null'; }
	if (typeof value === 'string') { return stringHcl(value); }
	if (typeof value !== 'object') { return JSON.stringify(value); }
	const inner = indent + '  ';
	if (Array.isArray(value)) {
		if (!value.length) { return '[]'; }
		const items = value.map(item => jsonHcl(item, inner));
		const flat = '[' + items.join(', ') + ']';
		return value.every(item => item === null || typeof item !== 'object') && flat.length + indent.length <= 100 ? flat : '[\n' + items.map(item => inner + item).join(',\n') + ',\n' + indent + ']';
	}
	const entries = Object.entries(value);
	if (!entries.length) { return '{}'; }
	const lines = entries.map(([name, child]) => ({ name: key(name), text: jsonHcl(child, inner) }));
	// Consecutive single-line entries align their `=`, as terraform fmt does.
	const out: string[] = [];
	for (let start = 0; start < lines.length;) {
		let end = start;
		while (end < lines.length && !lines[end].text.includes('\n')) { end++; }
		if (end === start) { out.push(inner + lines[start].name + ' = ' + lines[start].text); start++; continue; }
		const width = Math.max(...lines.slice(start, end).map(line => line.name.length));
		for (const line of lines.slice(start, end)) { out.push(inner + line.name.padEnd(width) + ' = ' + line.text); }
		start = end;
	}
	return '{\n' + out.join('\n') + '\n' + indent + '}';
}

/** `jsonencode(...)` for a top-level resource argument: inner lines indented as `terraform fmt` does. */
export const jsonencodeText = (value: Json, indent = '  ') => 'jsonencode(' + jsonHcl(value, indent) + ')';

/** The resource patch that stores `value` in `attribute` as `jsonencode(...)`, or clears it. */
export function policyPatch(resource: Resource, attribute: string, value: Json | undefined): Pick<Resource, 'settings' | 'terraformExtras'> {
	const settings = { ...resource.settings };
	const extras = structuredClone(resource.terraformExtras ?? { attrs: {}, blocks: [] });
	if (value === undefined) {
		delete settings[attribute];
		delete extras.attrs[attribute];
	} else {
		// The form value is cleared so Terraform gets one definition of the argument.
		delete settings[attribute];
		extras.attrs[attribute] = { $expr: jsonencodeText(value) };
	}
	return { settings, terraformExtras: extras };
}

/**
 * The patch for an edit from the policy editor. A library Azure rule brings the rest of its
 * definition: parameters, mode, a category in metadata, and a display name when there is none.
 */
export function applyPolicy(resource: Resource, attribute: string, value: Json | undefined, template?: PolicyTemplate): Pick<Resource, 'settings' | 'terraformExtras'> {
	let patch = policyPatch(resource, attribute, value);
	if (template?.azure && value !== undefined && policyKind(resourceDefinition(resource).type, attribute)?.dialect === 'azure-policy-rule') {
		const next = { ...resource, ...patch };
		patch = policyPatch(next, 'parameters', template.azure.parameters);
		const metadata = readPolicy(next, 'metadata');
		patch = policyPatch({ ...next, ...patch }, 'metadata', { ...(metadata.state === 'json' && isObject(metadata.value) ? metadata.value : {}), category: template.azure.category, version: '1.0.0' });
		const settings: Record<string, string> = { ...patch.settings, mode: template.azure.mode, policy_type: resource.settings.policy_type || 'Custom' };
		if (!resource.settings.display_name?.trim()) { settings.display_name = template.title; }
		if (!resource.settings.description?.trim()) { settings.description = template.description; }
		patch = { ...patch, settings };
	}
	return patch;
}

export const prettyJson = (value: Json) => JSON.stringify(value, null, 2);

export interface PolicyFinding {
	readonly level: 'error' | 'warning' | 'info';
	readonly message: string;
}

const list = (value: Json | undefined): Json[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const isObject = (value: Json | undefined): value is { [key: string]: Json } => !!value && typeof value === 'object' && !Array.isArray(value);
const hasWildcard = (value: Json | undefined) => list(value).some(item => item === '*');

/** Checks that catch the policies reviewers stop: bad syntax, admin grants, public resources. */
export function policyFindings(kind: PolicyKind, value: Json): PolicyFinding[] {
	switch (kind.dialect) {
		case 'aws-iam': return iamFindings(value, kind.role ?? 'identity');
		case 'azure-policy-rule': return azureRuleFindings(value);
		case 'azure-policy-parameters': return azureParameterFindings(value);
		case 'gcp-iam': return gcpFindings(value);
		default: return [];
	}
}

const iamEffects = new Set(['Allow', 'Deny']);
const iamKeys = new Set(['Sid', 'Effect', 'Principal', 'NotPrincipal', 'Action', 'NotAction', 'Resource', 'NotResource', 'Condition']);

function iamFindings(value: Json, role: IamRole): PolicyFinding[] {
	const out: PolicyFinding[] = [];
	if (!isObject(value)) { return [{ level: 'error', message: 'An IAM policy is a JSON object with Version and Statement.' }]; }
	if (value.Version !== '2012-10-17') { out.push({ level: value.Version === undefined ? 'warning' : 'error', message: value.Version === undefined ? 'Add "Version": "2012-10-17". Without it AWS uses the 2008 language, where policy variables such as ${aws:username} do not work.' : 'Version must be "2012-10-17" (or the legacy "2008-10-17"), not a date of your choosing.' }); }
	const statements = list(value.Statement);
	if (!statements.length) { out.push({ level: 'error', message: 'The policy has no Statement.' }); }
	const sids = new Set<string>();
	statements.forEach((statement, index) => {
		const name = 'Statement ' + (index + 1) + (isObject(statement) && typeof statement.Sid === 'string' && statement.Sid ? ' (' + statement.Sid + ')' : '');
		if (!isObject(statement)) { out.push({ level: 'error', message: name + ' is not an object.' }); return; }
		for (const member of Object.keys(statement)) { if (!iamKeys.has(member)) { out.push({ level: 'error', message: name + ': unknown element ' + member + '.' }); } }
		if (typeof statement.Sid === 'string') {
			if (sids.has(statement.Sid)) { out.push({ level: 'error', message: name + ': Sid must be unique in the policy.' }); }
			sids.add(statement.Sid);
			if (statement.Sid && !/^[A-Za-z0-9]+$/.test(statement.Sid) && role !== 'resource') { out.push({ level: 'warning', message: name + ': IAM accepts only letters and digits in a Sid.' }); }
		}
		if (!iamEffects.has(String(statement.Effect))) { out.push({ level: 'error', message: name + ': Effect must be Allow or Deny.' }); }
		if (statement.Action === undefined && statement.NotAction === undefined) { out.push({ level: 'error', message: name + ': add Action (or NotAction).' }); }
		const principal = statement.Principal ?? statement.NotPrincipal;
		if (role === 'identity') {
			if (principal !== undefined) { out.push({ level: 'error', message: name + ': an identity policy has no Principal; it applies to whoever holds it.' }); }
			if (statement.Resource === undefined && statement.NotResource === undefined) { out.push({ level: 'error', message: name + ': add Resource (or NotResource).' }); }
		}
		if (role !== 'identity' && principal === undefined) { out.push({ level: 'error', message: name + ': a ' + (role === 'trust' ? 'trust' : 'resource') + ' policy needs a Principal.' }); }
		if (statement.Effect !== 'Allow') { return; }
		const actions = list(statement.Action).map(String);
		if (actions.includes('*') && hasWildcard(statement.Resource)) { out.push({ level: 'warning', message: name + ': allows every action on every resource (administrator access). Name the actions this workload needs.' }); }
		else if (actions.some(action => /^[a-z0-9-]+:\*$/.test(action)) && hasWildcard(statement.Resource)) { out.push({ level: 'warning', message: name + ': allows a whole service (' + actions.filter(action => /:\*$/.test(action)).join(', ') + ') on every resource.' }); }
		if (statement.NotAction !== undefined) { out.push({ level: 'warning', message: name + ': Allow with NotAction grants every other action, including ones AWS adds later.' }); }
		if (actions.some(action => /^iam:(PassRole|\*)$/.test(action)) && hasWildcard(statement.Resource)) { out.push({ level: 'warning', message: name + ': iam:PassRole on every role lets the holder hand any role to a service. Limit it to the roles it passes.' }); }
		const everyone = principal === '*' || isObject(principal) && hasWildcard(principal.AWS);
		if (everyone && statement.Condition === undefined) { out.push({ level: 'warning', message: name + ': allows anyone (Principal "*") with no Condition. This makes the resource public.' }); }
		if (role === 'trust' && isObject(principal) && principal.Federated !== undefined && statement.Condition === undefined) { out.push({ level: 'warning', message: name + ': a federated trust with no Condition lets every identity of that provider assume the role (for GitHub, every repository).' }); }
	});
	return out;
}

const azureEffects = ['append', 'audit', 'auditifnotexists', 'deny', 'denyaction', 'deployifnotexists', 'disabled', 'manual', 'modify', 'addtonetworkgroup', 'mutate'];
const azureOperators = ['equals', 'notequals', 'like', 'notlike', 'match', 'matchinsensitively', 'notmatch', 'notmatchinsensitively', 'contains', 'notcontains', 'in', 'notin', 'containskey', 'notcontainskey', 'less', 'lessorequals', 'greater', 'greaterorequals', 'exists'];

/** Parameter names a rule uses through `[parameters('name')]`. */
export function referencedParameters(value: Json): string[] {
	const names = new Set<string>();
	const visit = (item: Json) => {
		if (typeof item === 'string') { for (const match of item.matchAll(/parameters\(\s*'([^']+)'\s*\)/g)) { names.add(match[1]); } }
		else if (Array.isArray(item)) { item.forEach(visit); }
		else if (isObject(item)) { Object.values(item).forEach(visit); }
	};
	visit(value);
	return [...names];
}

function azureRuleFindings(value: Json): PolicyFinding[] {
	if (!isObject(value)) { return [{ level: 'error', message: 'A policy rule is a JSON object with "if" and "then".' }]; }
	const out: PolicyFinding[] = [];
	if (!isObject(value.if)) { out.push({ level: 'error', message: 'Add the "if" condition.' }); } else { out.push(...conditionFindings(value.if, 'if')); }
	if (!isObject(value.then)) { out.push({ level: 'error', message: 'Add "then" with an effect.' }); }
	else {
		const effect = value.then.effect;
		if (typeof effect !== 'string') { out.push({ level: 'error', message: 'then.effect is required.' }); }
		else if (!effect.startsWith('[') && !azureEffects.includes(effect.toLowerCase())) { out.push({ level: 'error', message: 'then.effect "' + effect + '" is not an Azure Policy effect.' }); }
		const lower = typeof effect === 'string' ? effect.toLowerCase() : '';
		if (['auditifnotexists', 'deployifnotexists'].includes(lower) && !(isObject(value.then.details) && typeof value.then.details.type === 'string')) { out.push({ level: 'error', message: effect + ' needs then.details.type: the related resource type to look for.' }); }
		if (lower === 'deployifnotexists' && !(isObject(value.then.details) && isObject(value.then.details.deployment))) { out.push({ level: 'error', message: 'deployIfNotExists needs then.details.deployment.' }); }
		if (['deployifnotexists', 'modify'].includes(lower) && !(isObject(value.then.details) && list(value.then.details.roleDefinitionIds).length)) { out.push({ level: 'warning', message: effect + ' needs then.details.roleDefinitionIds, and its assignment needs a managed identity, to make changes.' }); }
		if (lower === 'modify' && !(isObject(value.then.details) && list(value.then.details.operations).length)) { out.push({ level: 'error', message: 'modify needs then.details.operations.' }); }
	}
	return out;
}

function conditionFindings(condition: Json, path: string): PolicyFinding[] {
	if (!isObject(condition)) { return [{ level: 'error', message: path + ' is not a condition object.' }]; }
	const out: PolicyFinding[] = [];
	for (const group of ['allOf', 'anyOf'] as const) {
		if (condition[group] !== undefined) {
			const items = condition[group];
			if (!Array.isArray(items) || !items.length) { out.push({ level: 'error', message: path + '.' + group + ' must be a non-empty list.' }); }
			else { items.forEach((item, index) => out.push(...conditionFindings(item, path + '.' + group + '[' + index + ']'))); }
			return out;
		}
	}
	if (condition.not !== undefined) { return conditionFindings(condition.not, path + '.not'); }
	if (condition.field === undefined && condition.value === undefined && condition.count === undefined) { out.push({ level: 'error', message: path + ': a condition needs field, value or count.' }); return out; }
	const operators = Object.keys(condition).filter(name => azureOperators.includes(name.toLowerCase()));
	if (condition.count === undefined && operators.length !== 1) { out.push({ level: 'error', message: path + ': use exactly one operator (equals, in, like, exists…).' }); }
	return out;
}

const parameterTypes = ['string', 'array', 'object', 'boolean', 'integer', 'float', 'datetime'];

function azureParameterFindings(value: Json): PolicyFinding[] {
	if (!isObject(value)) { return [{ level: 'error', message: 'Parameters are a JSON object keyed by parameter name.' }]; }
	const out: PolicyFinding[] = [];
	for (const [name, definition] of Object.entries(value)) {
		if (!isObject(definition)) { out.push({ level: 'error', message: name + ' is not a parameter definition.' }); continue; }
		if (typeof definition.type !== 'string' || !parameterTypes.includes(definition.type.toLowerCase())) { out.push({ level: 'error', message: name + ': type must be String, Array, Object, Boolean, Integer, Float or DateTime.' }); }
		if (Array.isArray(definition.allowedValues) && definition.defaultValue !== undefined && !Array.isArray(definition.defaultValue) && !definition.allowedValues.includes(definition.defaultValue)) { out.push({ level: 'error', message: name + ': defaultValue is not one of allowedValues.' }); }
	}
	return out;
}

/** Rule parameters that the definition's `parameters` do not declare, and declared ones never used. */
export function parameterMismatch(rule: Json | undefined, parameters: Json | undefined): PolicyFinding[] {
	if (rule === undefined) { return []; }
	const used = referencedParameters(rule);
	const declared = isObject(parameters) ? Object.keys(parameters) : [];
	return [
		...used.filter(name => !declared.includes(name)).map(name => ({ level: 'error' as const, message: 'The rule uses parameters(\'' + name + '\') but Parameters does not declare it.' })),
		...declared.filter(name => !used.includes(name)).map(name => ({ level: 'info' as const, message: 'Parameter ' + name + ' is declared but the rule never uses it.' })),
	];
}

function gcpFindings(value: Json): PolicyFinding[] {
	if (!isObject(value)) { return [{ level: 'error', message: 'A GCP IAM policy is a JSON object with bindings.' }]; }
	const out: PolicyFinding[] = [{ level: 'info', message: 'This policy is authoritative: applying it removes every binding on the resource that it does not list, including ones added in the console.' }];
	list(value.bindings).forEach((binding, index) => {
		if (!isObject(binding) || typeof binding.role !== 'string' || !list(binding.members).length) { out.push({ level: 'error', message: 'Binding ' + (index + 1) + ' needs a role and at least one member.' }); return; }
		if (/^roles\/(owner|editor)$/.test(binding.role)) { out.push({ level: 'warning', message: 'Binding ' + (index + 1) + ' grants the basic role ' + binding.role + '. Prefer a predefined role for the job.' }); }
		if (list(binding.members).some(member => member === 'allUsers' || member === 'allAuthenticatedUsers')) { out.push({ level: 'warning', message: 'Binding ' + (index + 1) + ' makes the resource public (allUsers or allAuthenticatedUsers).' }); }
	});
	return out;
}

/** Terraform references inside a policy (`${aws_s3_bucket.logs.arn}`), for links to canvas resources. */
export function policyReferences(value: Json): string[] {
	const out = new Set<string>();
	const visit = (item: Json) => {
		if (typeof item === 'string') { for (const match of item.matchAll(/\$\{([^{}]+)\}/g)) { if (!iamVariable(match[1].trim())) { out.add(match[1].trim()); } } }
		else if (Array.isArray(item)) { item.forEach(visit); }
		else if (isObject(item)) { Object.values(item).forEach(visit); }
	};
	visit(value);
	return [...out];
}

/** Every policy argument a resource has, with what it holds. */
export function resourcePolicies(resource: Resource, names: readonly string[]): { name: string; kind: PolicyKind; read: PolicyRead }[] {
	const type = resourceDefinition(resource).type;
	return names.flatMap(name => { const kind = policyKind(type, name); return kind ? [{ name, kind, read: readPolicy(resource, name) }] : []; });
}

/** The `parameters` of the definition an assignment's policy_definition_id points at on the canvas. */
export function assignedDefinitionParameters(architecture: Architecture | undefined, assignment: Resource): { [key: string]: Json } | undefined {
	const binding = Object.entries(assignment.resourceRefs ?? {}).find(([name]) => name.endsWith('"policy_definition_id"]'))?.[1];
	const target = architecture?.resources.find(item => binding?.refs.some(ref => ref.resourceId === item.id));
	if (!target) { return undefined; }
	const read = readPolicy(target, 'parameters');
	return read.state === 'json' && isObject(read.value) ? read.value : read.state === 'empty' ? {} : undefined;
}

/**
 * Policy checks for the Problems list: each policy argument on its own, an Azure definition's rule
 * against its parameters, and an assignment against the definition it assigns.
 */
export function policyDiagnostics(architecture: Architecture): { resourceId: string; severity: 'error' | 'warning'; message: string; path: string }[] {
	const out: { resourceId: string; severity: 'error' | 'warning'; message: string; path: string }[] = [];
	for (const resource of architecture.resources) {
		const names = [...new Set([...Object.keys(resource.settings), ...Object.keys(resource.terraformExtras?.attrs ?? {})])];
		const policies = resourcePolicies(resource, names);
		for (const policy of policies) {
			if (policy.read.state === 'invalid') { out.push({ resourceId: resource.id, severity: 'error', message: policy.kind.label + ' is not valid JSON: ' + policy.read.error, path: policy.name }); continue; }
			if (policy.read.state !== 'json') { continue; }
			for (const finding of policyFindings(policy.kind, policy.read.value)) { if (finding.level !== 'info') { out.push({ resourceId: resource.id, severity: finding.level, message: policy.kind.label + ': ' + finding.message, path: policy.name }); } }
		}
		const rule = policies.find(policy => policy.kind.dialect === 'azure-policy-rule');
		if (rule?.read.state === 'json') {
			const parameters = readPolicy(resource, 'parameters');
			for (const finding of parameterMismatch(rule.read.value, parameters.state === 'json' ? parameters.value : undefined)) { if (finding.level === 'error') { out.push({ resourceId: resource.id, severity: 'error', message: finding.message, path: 'parameters' }); } }
		}
		if (/_policy_assignment$/.test(resourceDefinition(resource).type)) {
			const declared = assignedDefinitionParameters(architecture, resource);
			if (declared) {
				const values = readPolicy(resource, 'parameters');
				const given = values.state === 'json' && isObject(values.value) ? values.value : {};
				for (const [name, definition] of Object.entries(declared)) {
					if (isObject(definition) && definition.defaultValue === undefined && !Object.hasOwn(given, name)) { out.push({ resourceId: resource.id, severity: 'error', message: 'The assigned definition needs a value for parameter ' + name + ' (it has no default).', path: 'parameters' }); }
				}
				for (const name of Object.keys(given)) { if (!Object.hasOwn(declared, name)) { out.push({ resourceId: resource.id, severity: 'error', message: 'Parameter ' + name + ' is not declared by the assigned definition; Azure rejects the assignment.', path: 'parameters' }); } }
			}
		}
	}
	return out;
}
