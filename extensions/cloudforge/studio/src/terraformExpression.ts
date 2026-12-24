/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * A field "Configured in Terraform" holds an expression the form cannot edit as a plain value, such as
 * `azurerm_network_security_group.spoke.id` or `"${var.prefix}-gateway"`. This explains it in plain
 * words and finds its parts, so the form can open the resource it uses, swap it for another of the
 * same type, or edit the variables it reads, without writing Terraform.
 */
import type { Architecture, Resource } from './model.ts';
import type { VariableDefinition, VariableValue } from './variables.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceDefinition } from './fixture.ts';
import { fieldLabel } from './fieldLabel.ts';
import { formatStructuredExpression, parseStructuredExpression } from './structuredExpression.ts';
import { resourceTitle } from './resourceNaming.ts';

export type ExpressionPart =
	| { readonly kind: 'resource'; readonly address: string; readonly attribute?: string; readonly resource?: Resource; readonly data: boolean }
	| { readonly kind: 'variable'; readonly name: string; readonly variable?: VariableDefinition }
	| { readonly kind: 'local'; readonly name: string };

const REFERENCE = /(?<![\w.$-])(data\.)?([a-z][a-z0-9]*_[a-z0-9_]+)\.([A-Za-z_][\w-]*)((?:\[[^\]]*\])?)(?:\.([A-Za-z_][\w]*))?/g;
const NAMED = /(?<![\w.$-])(var|local)\.([A-Za-z_][\w-]*)/g;
const FUNCTION = /(?<![\w.$-])([a-z][a-z0-9_]*)\s*\(/g;

/** Resources, data sources, variables and locals the expression reads, in order of first use. */
export function expressionParts(expression: string, architecture: Pick<Architecture, 'resources' | 'variables'>): ExpressionPart[] {
	const parts: ExpressionPart[] = [];
	const seen = new Set<string>();
	const byAddress = new Map(architecture.resources.map(resource => [resourceIdentity(resource), resource]));
	const found: { index: number; part: ExpressionPart; key: string }[] = [];
	for (const match of expression.matchAll(REFERENCE)) {
		const [, data, type, name, , attribute] = match;
		if (type === 'var' || type === 'local' || type === 'module' || type === 'each' || type === 'count' || type === 'path' || type === 'terraform') { continue; }
		const address = type + '.' + name;
		const resource = byAddress.get(address);
		found.push({ index: match.index, key: (data ? 'data.' : '') + address, part: { kind: 'resource', address: (data ? 'data.' : '') + address, ...(attribute ? { attribute } : {}), ...(resource ? { resource } : {}), data: !!data } });
	}
	for (const match of expression.matchAll(NAMED)) {
		const [, scope, name] = match;
		const variable = scope === 'var' ? architecture.variables?.find(item => item.name === name) : undefined;
		found.push({ index: match.index, key: scope + '.' + name, part: scope === 'var' ? { kind: 'variable', name, ...(variable ? { variable } : {}) } : { kind: 'local', name } });
	}
	for (const item of found.sort((a, b) => a.index - b.index)) {
		if (!seen.has(item.key)) { seen.add(item.key); parts.push(item.part); }
	}
	return parts;
}

/** Terraform functions the expression calls, such as cidrsubnet or merge. */
export function expressionFunctions(expression: string): string[] {
	const text = expression.replace(/"(?:[^"\\]|\\.)*"/g, value => value.replace(/[^${}]/g, ' '));
	return [...new Set([...text.matchAll(FUNCTION)].map(match => match[1]).filter(name => !['for', 'if', 'in'].includes(name)))];
}

const plainValue = (value: VariableValue | undefined): string | undefined =>
	typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;

export function variableCurrentValue(variable: VariableDefinition): VariableValue | undefined {
	return variable.value !== undefined ? variable.value : variable.defaultValue;
}

/**
 * The value Terraform will use, when it only depends on variables with known values: `var.name` or a
 * quoted text with `${var.name}` inside. Anything else (resource attributes, functions) is only known
 * after apply, so there is no preview.
 */
export function expressionPreview(expression: string, variables: readonly VariableDefinition[] | undefined): string | undefined {
	const lookup = (name: string) => { const variable = variables?.find(item => item.name === name); return variable && !variable.sensitive ? plainValue(variableCurrentValue(variable)) : undefined; };
	const parsed = parseStructuredExpression(expression);
	if (parsed.kind === 'varRef') { return lookup(parsed.name); }
	if (parsed.kind !== 'stringTemplate') { return undefined; }
	let preview = '';
	for (const segment of parsed.segments) {
		const value = segment.kind === 'text' ? segment.value : segment.kind === 'var' ? lookup(segment.name) : undefined;
		if (value === undefined) { return undefined; }
		preview += value;
	}
	return preview;
}

/** Data sources that describe who runs Terraform. They are never drawn, so their address alone says little. */
const WELL_KNOWN_DATA: Readonly<Record<string, string>> = {
	azurerm_client_config: 'the account running Terraform',
	azuread_client_config: 'the account running Terraform',
	azurerm_subscription: 'the current subscription',
	aws_caller_identity: 'the account running Terraform',
	aws_region: 'the current region',
	aws_partition: 'the current AWS partition',
	google_client_config: 'the account running Terraform',
	google_project: 'the current project',
};
function wellKnownData(address: string): string | undefined {
	const type = /^data\.([a-z0-9_]+)\./.exec(address)?.[1];
	return type && Object.hasOwn(WELL_KNOWN_DATA, type) ? WELL_KNOWN_DATA[type] : undefined;
}

type ResourcePart = Extract<ExpressionPart, { kind: 'resource' }>;

/** The resource, when the expression is nothing but one attribute of it. */
function singleResource(text: string, parts: readonly ExpressionPart[]): ResourcePart | undefined {
	const part = parts.length === 1 && parts[0].kind === 'resource' ? parts[0] : undefined;
	return part && new RegExp('^' + part.address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\[[^\\]]*\\])?(?:\\.[A-Za-z_]\\w*)?$').test(text) ? part : undefined;
}

export interface ExpressionSummary {
	/** What the value is, in a few words: a resource name, `var.name`, or the expression itself. */
	readonly title: string;
	/** The part of it that is used, or the value it has now. */
	readonly detail?: string;
	readonly resource?: Resource;
	/** The title is Terraform code. */
	readonly code: boolean;
	/** Something the value needs is not in this architecture. */
	readonly missing?: string;
}

/** One line for the form. The field editor explains the rest. */
export function expressionSummary(expression: string, architecture: Pick<Architecture, 'resources' | 'variables'>, preview?: string): ExpressionSummary {
	const text = expression.trim();
	const parts = expressionParts(text, architecture);
	const absent = parts.find(part => part.kind === 'variable' ? !part.variable : part.kind === 'resource' && !part.data && !part.resource);
	const missing = !absent ? undefined : absent.kind === 'variable' ? 'var.' + absent.name + ' is not declared' : absent.kind === 'resource' ? absent.address + ' is not on the canvas' : undefined;
	const part = singleResource(text, parts);
	if (part) {
		const known = part.resource ? undefined : wellKnownData(part.address);
		return {
			title: part.resource ? resourceTitle(part.resource, architecture) : known ? known[0].toUpperCase() + known.slice(1) : part.address,
			...(part.attribute ? { detail: fieldLabel(part.attribute) } : {}), ...(part.resource ? { resource: part.resource } : {}), code: !part.resource && !known, ...(missing ? { missing } : {}),
		};
	}
	return { title: text, ...(preview !== undefined ? { detail: preview || 'Empty text' } : {}), code: true, ...(missing ? { missing } : {}) };
}

/** One plain sentence about what the expression does. */
export function describeExpression(expression: string, parts: readonly ExpressionPart[], architecture?: Pick<Architecture, 'variables'>): string {
	const text = expression.trim();
	const resources = parts.filter((part): part is Extract<ExpressionPart, { kind: 'resource' }> => part.kind === 'resource');
	const variables = parts.filter(part => part.kind === 'variable');
	const functions = expressionFunctions(text);
	const name = (part: Extract<ExpressionPart, { kind: 'resource' }>) => part.resource ? resourceTitle(part.resource, architecture) + ' (' + resourceDefinition(part.resource).label + ')' : wellKnownData(part.address) ?? part.address;
	const part = singleResource(text, parts);
	if (part) {
		return part.attribute ? 'Uses the ' + (part.attribute === 'id' ? 'ID' : fieldLabel(part.attribute).toLowerCase()) + ' of ' + name(part) + '.' : 'Uses ' + name(part) + '.';
	}
	if (/^var\.[A-Za-z_][\w-]*$/.test(text)) { return 'Uses the value of variable ' + text.slice(4) + '.'; }
	if (/^"/.test(text) && variables.length && !resources.length) { return 'Text built from ' + (variables.length === 1 ? 'variable ' : 'variables ') + variables.map(part => part.kind === 'variable' ? part.name : '').join(', ') + '.'; }
	const pieces: string[] = [];
	if (resources.length) { pieces.push(resources.length === 1 ? name(resources[0]) : resources.length + ' resources'); }
	if (variables.length) { pieces.push(variables.length === 1 ? 'a variable' : variables.length + ' variables'); }
	if (functions.length) { return 'Calculated with ' + functions.map(item => item + '()').join(', ') + (pieces.length ? ' from ' + pieces.join(' and ') : '') + '.'; }
	return pieces.length ? 'Uses ' + pieces.join(' and ') + '.' : 'A Terraform expression.';
}

/** Replaces a resource address in traversals, leaving quoted literal text alone. */
export function replaceReference(expression: string, from: string, to: string): string {
	const parsed = parseStructuredExpression(expression);
	if (parsed.kind === 'stringTemplate') {
		const [resourceType, resourceName, ...rest] = to.split('.');
		if (!resourceType || !resourceName || rest.length) { return expression; }
		let changed = false;
		const segments = parsed.segments.map(segment => {
			if (segment.kind !== 'resourceAttr' || `${segment.resourceType}.${segment.resourceName}` !== from) { return segment; }
			changed = true;
			return { ...segment, resourceType, resourceName };
		});
		return changed ? formatStructuredExpression({ ...parsed, segments }) : expression;
	}
	// Leave general HCL templates, heredocs and comments to the Terraform editor.
	if (/\$\{|%\{|\/\/|\/\*|<<|#/.test(expression)) { return expression; }
	const pattern = new RegExp('(?<![\\w.$-])' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[.\\[\\s,)\\]}]|$)', 'g');
	const tokens = expression.split(/("(?:[^"\\]|\\.)*")/);
	if (tokens.some((token, index) => index % 2 === 0 && token.includes('"'))) { return expression; }
	return tokens.map((token, index) => index % 2 === 0 ? token.replace(pattern, () => to) : token).join('');
}

/** Resources of the same type that could stand in for this one. */
export function sameTypeResources(architecture: Pick<Architecture, 'resources'>, resource: Resource, self?: Resource): Resource[] {
	const type = resourceDefinition(resource).type;
	return architecture.resources.filter(item => item.id !== self?.id && item.kind === resource.kind && resourceDefinition(item).type === type);
}
