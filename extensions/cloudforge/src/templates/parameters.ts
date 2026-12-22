/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Create-from-template parameters: which of a template's variables the draft form offers, how they
// are checked, and the terraform.tfvars written into the new architecture. When the package has a
// parameters.schema.json only the fields it declares appear (spec §3.5); otherwise every variable
// does. Cloud account ids are never asked for here (they belong to Cloud Connections) and
// sensitive values are never written. Zero vscode imports; tested directly in Node.

import { parseLiteral } from './hclScan.ts';
import { DEFAULT_WHY_REQUIRED, guideFor } from './parameterGuide.ts';
import type { TemplateVariable } from './preview.ts';
import { isValidArchitectureName } from '../importSelections.ts';

export type ParameterKind = 'string' | 'number' | 'bool' | 'map' | 'list';
export type ParameterSkip = 'cloudAccount' | 'sensitive' | 'complex';

export interface ParameterField {
	readonly name: string;
	readonly title: string;
	readonly kind: ParameterKind;
	readonly format?: string;
	readonly group?: string;
	readonly description?: string;
	/** Where to find the value or how to choose one (schema x-cloudforge-help, else built-in guidance). */
	readonly help?: string;
	/** An example value (schema examples[0], else built-in guidance). */
	readonly example?: string;
	/** Set when the wizard needs a value from the user: why the template cannot be created without it. */
	readonly whyRequired?: string;
	readonly required: boolean;
	/** Whether Terraform has a default, including an empty or computed default. */
	readonly hasDefault: boolean;
	/** Display text for a literal Terraform default. */
	readonly defaultText: string;
	/** Set when the wizard shows the field but does not ask for a value. */
	readonly skip?: ParameterSkip;
	/** Choices for an enum. */
	readonly options?: readonly string[];
}

const CLOUD_ACCOUNT = /^(?:project(?:_id)?|subscription(?:_id)?|tenant(?:_id)?|account(?:_id)?|billing_account(?:_id)?|organization(?:_id)?|org_id|client_id|client_secret)$/;
const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/;
const MAX_FIELDS = 64;
const MAX_VALUE = 4096;

export function suggestTemplateDraftName(templateId: string, existing: readonly string[]): string {
	const slug = (templateId.split('.').pop() ?? '').replace(/[^a-z0-9-]/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80);
	const base = isValidArchitectureName(slug) ? slug : 'template';
	const taken = new Set(existing.map(name => name.toLowerCase()));
	let name = base;
	for (let index = 2; taken.has(name.toLowerCase()); index++) {
		name = `${base}-${index}`;
	}
	return name;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function kindFromVariable(variable: TemplateVariable | undefined): ParameterKind | 'complex' {
	const type = variable?.type?.replace(/\s+/g, '');
	if (type) {
		if (type === 'string') {
			return 'string';
		}
		if (type === 'number') {
			return 'number';
		}
		if (type === 'bool') {
			return 'bool';
		}
		if (/^map\((string|number|bool)\)$/.test(type)) {
			return 'map';
		}
		if (/^(list|set)\((string|number)\)$/.test(type)) {
			return 'list';
		}
		if (type !== 'any') {
			return 'complex';
		}
	}
	const literal = parseLiteral(variable?.defaultRaw);
	if (typeof literal === 'number') {
		return 'number';
	}
	if (typeof literal === 'boolean') {
		return 'bool';
	}
	if (Array.isArray(literal)) {
		return 'list';
	}
	if (isRecord(literal)) {
		return 'map';
	}
	return literal === undefined && variable?.defaultRaw !== undefined ? 'complex' : 'string';
}

function kindFromSchema(type: unknown): ParameterKind | undefined {
	switch (type) {
		case 'string': return 'string';
		case 'number': case 'integer': return 'number';
		case 'boolean': return 'bool';
		case 'object': return 'map';
		case 'array': return 'list';
		default: return undefined;
	}
}

/** Default text for a field from the variable's HCL default. Complex defaults start empty. */
function defaultText(variable: TemplateVariable | undefined, kind: ParameterKind): string {
	const literal = parseLiteral(variable?.defaultRaw);
	if (literal === undefined) {
		return '';
	}
	if (kind === 'map' && isRecord(literal)) {
		return Object.entries(literal).map(([key, value]) => key + '=' + value).join('\n');
	}
	if (kind === 'list' && Array.isArray(literal)) {
		return literal.join(', ');
	}
	return typeof literal === 'object' ? '' : String(literal);
}

function humanize(name: string): string {
	const words = name.replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The wizard's fields, ordered by schema group and order, then variable order. */
export function parameterFields(schema: unknown, variables: readonly TemplateVariable[]): ParameterField[] {
	const byName = new Map(variables.map(variable => [variable.name, variable]));
	const properties = isRecord(schema) && isRecord(schema.properties) ? schema.properties : undefined;
	const required = new Set(isRecord(schema) && Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === 'string') : []);
	const groups = isRecord(schema) && Array.isArray(schema['x-cloudforge-groups']) ? schema['x-cloudforge-groups'].filter((item): item is string => typeof item === 'string') : [];
	const names = properties ? Object.keys(properties).filter(name => byName.has(name)) : variables.map(variable => variable.name);
	const fields: (ParameterField & { readonly sortGroup: number; readonly sortOrder: number; readonly sortIndex: number })[] = [];
	names.filter(name => PARAMETER_NAME.test(name)).slice(0, MAX_FIELDS).forEach((name, index) => {
		const variable = byName.get(name);
		const property = properties && isRecord(properties[name]) ? properties[name] as Record<string, unknown> : undefined;
		const variableKind = kindFromVariable(variable);
		const kind = kindFromSchema(property?.type) ?? (variableKind === 'complex' ? 'string' : variableKind);
		const groupValue = property?.['x-cloudforge-group'] ?? property?.['x-group'];
		const group = typeof groupValue === 'string' ? groupValue : undefined;
		const order = typeof property?.['x-cloudforge-order'] === 'number' ? property['x-cloudforge-order'] as number : 1000;
		const format = typeof property?.format === 'string' ? property.format as string : undefined;
		const guide = guideFor(name, format);
		const text = (key: string) => typeof property?.[key] === 'string' && (property[key] as string).trim() ? (property[key] as string).trim() : undefined;
		const authored = text('description') ?? variable?.description?.trim();
		// A description that only repeats the title says nothing; prefer the guide's purpose then.
		const title = typeof property?.title === 'string' ? property.title as string : humanize(name);
		const description = authored && authored.toLowerCase() !== title.toLowerCase() ? authored : guide.purpose ?? authored;
		const guidance = text('x-cloudforge-help') ?? guide.help;
		const help = format === 'region' ? [guidance, 'Check service and SKU availability for the selected region and account before deployment.'].filter(Boolean).join(' ') : guidance;
		const examples = Array.isArray(property?.examples) ? (property!.examples as unknown[]).filter((item): item is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof item)) : [];
		const example = examples.length ? String(examples[0]) : guide.example;
		const isRequired = required.has(name) || variable?.defaultRaw === undefined;
		const startsEmpty = defaultText(variable, kindFromSchema(property?.type) ?? (variableKind === 'complex' ? 'string' : variableKind)) === '';
		const whyRequired = isRequired && startsEmpty ? text('x-cloudforge-why-required') ?? guide.whyRequired ?? DEFAULT_WHY_REQUIRED : undefined;
		const options = Array.isArray(property?.enum) ? (property!.enum as unknown[]).filter((item): item is string => typeof item === 'string').slice(0, 64) : undefined;
		const skip: ParameterSkip | undefined = CLOUD_ACCOUNT.test(name)
			? 'cloudAccount'
			: variable?.sensitive || property?.['x-cloudforge-sensitive'] === true || property?.writeOnly === true
				? 'sensitive'
				: variableKind === 'complex' && !kindFromSchema(property?.type) ? 'complex' : undefined;
		fields.push({
			name,
			title,
			kind,
			...(format ? { format } : {}),
			...(group ? { group } : {}),
			...(description ? { description } : {}),
			...(help ? { help } : {}),
			...(example ? { example } : {}),
			...(whyRequired ? { whyRequired } : {}),
			required: isRequired,
			hasDefault: variable?.defaultRaw !== undefined,
			defaultText: defaultText(variable, kind),
			...(skip ? { skip } : {}),
			...(options && options.length ? { options } : {}),
			sortGroup: group ? (groups.indexOf(group) + 1 || groups.length + 1) : groups.length + 2,
			sortOrder: order,
			sortIndex: index,
		});
	});
	fields.sort((a, b) => a.sortGroup - b.sortGroup || a.sortOrder - b.sortOrder || a.sortIndex - b.sortIndex);
	return fields.map(({ sortGroup: _g, sortOrder: _o, sortIndex: _i, ...field }) => field);
}

function validCidr(text: string): boolean {
	const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(text);
	return !!match && match.slice(1, 5).every(part => Number(part) <= 255) && Number(match[5]) <= 32;
}

function mapEntries(text: string): [string, string][] | undefined {
	const out: [string, string][] = [];
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) {
			continue;
		}
		const index = trimmed.indexOf('=');
		const key = index > 0 ? trimmed.slice(0, index).trim() : '';
		if (!key || key.length > 128) {
			return undefined;
		}
		out.push([key, trimmed.slice(index + 1).trim()]);
	}
	return out;
}

function listItems(text: string): string[] {
	return text.split(/[,\n]/).map(item => item.trim()).filter(Boolean);
}

/** A plain-language problem with one value, or undefined when it is fine. */
export function validateParameter(field: ParameterField, text: string): string | undefined {
	if (field.skip) {
		return undefined;
	}
	const value = text.trim();
	if (value.length > MAX_VALUE) {
		return 'This value is too long.';
	}
	if (!value) {
		return undefined;
	}
	if (field.options && !field.options.includes(value)) {
		return 'Choose one of: ' + field.options.join(', ') + '.';
	}
	switch (field.kind) {
		case 'number':
			return /^-?\d+(\.\d+)?$/.test(value) ? undefined : field.title + ' must be a number.';
		case 'bool':
			return value === 'true' || value === 'false' ? undefined : field.title + ' must be true or false.';
		case 'map':
			return mapEntries(value) ? undefined : 'Write one key=value pair per line.';
	}
	// A list checks every entry with the same rule as a single value.
	const items = field.kind === 'list' ? listItems(value) : [value];
	if (field.format === 'cidr' && !items.every(validCidr)) {
		return field.kind === 'list' ? 'Each address range must look like 10.0.0.0/16.' : 'Use an address range like 10.0.0.0/16.';
	}
	if (field.format === 'naming-prefix' && !items.every(item => /^[a-z][a-z0-9-]{0,23}$/.test(item))) {
		return 'Use up to 24 lowercase letters, digits and hyphens, starting with a letter.';
	}
	if (field.format === 'region' && !items.every(item => /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){1,40}$/.test(item))) {
		return 'Use a region name such as uksouth, eu-west-2 or europe-west2.';
	}
	return undefined;
}

export function validateParameters(fields: readonly ParameterField[], values: Readonly<Record<string, string>>): Record<string, string> {
	const errors: Record<string, string> = Object.create(null);
	for (const field of fields) {
		const problem = validateParameter(field, Object.hasOwn(values, field.name) ? values[field.name] : '');
		if (problem) {
			errors[field.name] = problem;
		}
	}
	return errors;
}

/** An HCL string literal; `${` and `%{` are escaped so a value can never become an expression. */
export function hclString(value: string): string {
	return '"' + value
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\r/g, '\\r')
		.replace(/\n/g, '\\n')
		.replace(/\t/g, '\\t')
		.replace(/\$\{/g, () => '$${')
		.replace(/%\{/g, () => '%%{') + '"';
}

function hclKey(key: string): string {
	return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(key) ? key : hclString(key);
}

function hclValue(field: ParameterField, value: string): string {
	switch (field.kind) {
		case 'number':
		case 'bool':
			return value;
		case 'map': {
			const entries = mapEntries(value) ?? [];
			return entries.length ? '{\n' + entries.map(([key, item]) => '  ' + hclKey(key) + ' = ' + hclString(item)).join('\n') + '\n}' : '{}';
		}
		case 'list':
			return '[' + listItems(value).map(hclString).join(', ') + ']';
		default:
			return hclString(value);
	}
}

/**
 * HCL expressions for the values the user typed, keyed by variable name. Blank, sensitive,
 * cloud-account and complex fields are left out, so their Terraform defaults stay as they are.
 * Used when a template is added to an open architecture: the values become variable defaults.
 */
export function parameterDefaults(fields: readonly ParameterField[], values: Readonly<Record<string, string>>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const field of fields) {
		const value = Object.hasOwn(values, field.name) ? values[field.name].trim() : '';
		if (!field.skip && value) {
			out[field.name] = hclValue(field, value);
		}
	}
	return out;
}

/**
 * Draft inputs for the new architecture. Blank values retain their Terraform defaults or get a
 * reminder when Terraform needs a value. Sensitive values are never written here.
 */
export function renderTfvars(
	template: { readonly id: string; readonly version: string },
	fields: readonly ParameterField[],
	values: Readonly<Record<string, string>>,
): string | undefined {
	const lines: string[] = [];
	for (const field of fields) {
		if (field.skip === 'cloudAccount') {
			if (field.required && !field.hasDefault) {
				lines.push(`# ${field.name}: supply the cloud account ID before planning.`);
			}
			continue;
		}
		if (field.skip === 'sensitive') {
			lines.push(`# ${field.name}: sensitive. Set it in your terminal (TF_VAR_${field.name}); it is never written here.`);
			continue;
		}
		if (field.skip) {
			if (field.required && !field.hasDefault) {
				lines.push(`# ${field.name}: provide this value before planning.`);
			}
			continue;
		}
		const value = Object.hasOwn(values, field.name) ? values[field.name].trim() : '';
		if (value) {
			lines.push(field.name + ' = ' + hclValue(field, value));
		} else if (field.required && !field.hasDefault) {
			lines.push(`# ${field.name}: provide this value before planning.`);
		}
	}
	if (!lines.length) {
		return undefined;
	}
	return `# Values for this architecture, from CloudForge template ${template.id} ${template.version}.\n# Edit freely. Nothing here is a secret.\n\n${lines.join('\n')}\n`;
}

/**
 * Values for an add. Variables the architecture already declares are left out, so this file cannot
 * override them. Renamed variables are written under the new name. Sensitive values are never written.
 */
export function renderAddTfvars(
	template: { readonly id: string; readonly version: string },
	fields: readonly ParameterField[],
	values: Readonly<Record<string, string>>,
	decisions: readonly { readonly from: string; readonly to: string; readonly action: string }[],
): string | undefined {
	const names = new Map(decisions.filter(item => item.action !== 'reuse').map(item => [item.from, item.to]));
	if (!names.size) {
		return undefined;
	}
	const mappedFields = fields.filter(field => names.has(field.name)).map(field => ({ ...field, name: names.get(field.name)! }));
	const mappedValues: Record<string, string> = {};
	for (const field of fields) {
		const to = names.get(field.name);
		if (to && Object.hasOwn(values, field.name)) {
			mappedValues[to] = values[field.name];
		}
	}
	return renderTfvars(template, mappedFields, mappedValues);
}
