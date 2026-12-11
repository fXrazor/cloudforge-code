/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Bounded structured Terraform expression AST, parser, validator, and formatter (M4 T11).
// Supports only `varRef`, `resourceAttrRef`, and `stringTemplate`; everything outside this
// subset parses as `{ kind: 'unsupported', raw }` and is preserved verbatim without rewriting.
// Pure TypeScript with zero React or DOM imports.

export type TemplateSegment =
	| { readonly kind: 'text'; readonly value: string }
	| { readonly kind: 'var'; readonly name: string }
	| { readonly kind: 'local'; readonly name: string }
	| { readonly kind: 'resourceAttr'; readonly resourceType: string; readonly resourceName: string; readonly attribute: string };

export type StructuredExpression =
	| { readonly kind: 'varRef'; readonly name: string }
	| { readonly kind: 'resourceAttrRef'; readonly resourceType: string; readonly resourceName: string; readonly attribute: string }
	| { readonly kind: 'stringTemplate'; readonly segments: readonly TemplateSegment[] }
	| { readonly kind: 'unsupported'; readonly raw: string };

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const RESOURCE_TYPE = /^[a-z][a-z0-9]*_[a-z0-9_]+$/;
const ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_PREFIXES = new Set(['var', 'local', 'module', 'data', 'each', 'count', 'path', 'terraform']);

export function isValidTerraformIdentifier(value: string): boolean {
	return IDENTIFIER.test(value);
}

function parseSingleReference(expr: string):
	| { readonly kind: 'var'; readonly name: string }
	| { readonly kind: 'resourceAttr'; readonly resourceType: string; readonly resourceName: string; readonly attribute: string }
	| undefined {
	const trimmed = expr.trim();
	const varMatch = /^var\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(trimmed);
	if (varMatch) {
		return { kind: 'var', name: varMatch[1] };
	}
	const attrMatch = /^([a-z][a-z0-9]*_[a-z0-9_]+)\.([A-Za-z_][A-Za-z0-9_-]*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
	if (attrMatch && !RESERVED_PREFIXES.has(attrMatch[1])) {
		return {
			kind: 'resourceAttr',
			resourceType: attrMatch[1],
			resourceName: attrMatch[2],
			attribute: attrMatch[3],
		};
	}
	return undefined;
}

/**
 * Parses a Terraform expression into the bounded V1 structured subset (`varRef`, `resourceAttrRef`,
 * or `stringTemplate`). Any construct outside that subset returns `{ kind: 'unsupported', raw }`
 * with `raw` untouched.
 */
export function parseStructuredExpression(raw: string): StructuredExpression {
	const trimmed = raw.trim();
	const direct = parseSingleReference(trimmed);
	if (direct) {
		return direct.kind === 'var'
			? { kind: 'varRef', name: direct.name }
			: { kind: 'resourceAttrRef', resourceType: direct.resourceType, resourceName: direct.resourceName, attribute: direct.attribute };
	}
	if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
		return { kind: 'unsupported', raw };
	}

	const segments: TemplateSegment[] = [];
	let textBuffer = '';
	let hasInterpolation = false;
	const inner = trimmed.slice(1, -1);

	const flushText = () => {
		if (textBuffer.length > 0) {
			segments.push({ kind: 'text', value: textBuffer });
			textBuffer = '';
		}
	};

	for (let i = 0; i < inner.length; i++) {
		const ch = inner[i];
		if (ch === '\\') {
			if (i + 1 >= inner.length) {
				return { kind: 'unsupported', raw };
			}
			const next = inner[i + 1];
			if (next === '"' || next === '\\') {
				textBuffer += next;
				i += 1;
				continue;
			}
			// Any other escape sequence (\n, \uXXXX, etc.) stays raw-only to guarantee exact round-trip.
			return { kind: 'unsupported', raw };
		}
		if (ch === '"') {
			// Unescaped quote inside template means malformed or multi-string expression.
			return { kind: 'unsupported', raw };
		}
		// Terraform literal escape: $${ -> literal ${
		if (ch === '$' && inner[i + 1] === '$' && inner[i + 2] === '{') {
			textBuffer += '${';
			i += 2;
			continue;
		}
		// Interpolation: ${...}
		if (ch === '$' && inner[i + 1] === '{') {
			const closeIndex = inner.indexOf('}', i + 2);
			if (closeIndex < 0) {
				return { kind: 'unsupported', raw };
			}
			const body = inner.slice(i + 2, closeIndex);
			if (body.includes('{') || body.includes('"')) {
				return { kind: 'unsupported', raw };
			}
			const local = /^local\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(body.trim());
			const ref = local ? { kind: 'local' as const, name: local[1] } : parseSingleReference(body);
			if (!ref) {
				return { kind: 'unsupported', raw };
			}
			flushText();
			segments.push(ref);
			hasInterpolation = true;
			i = closeIndex;
			continue;
		}
		if (ch === '%' && inner[i + 1] === '%' && inner[i + 2] === '{') {
			textBuffer += '%{';
			i += 2;
			continue;
		}
		// Directive %{ ... } is outside V1 subset.
		if (ch === '%' && inner[i + 1] === '{') {
			return { kind: 'unsupported', raw };
		}
		textBuffer += ch;
	}
	flushText();

	// Plain quoted literals with zero interpolations stay outside the expression builder.
	if (!hasInterpolation) {
		return { kind: 'unsupported', raw };
	}
	return { kind: 'stringTemplate', segments };
}

/** Deterministic local validation for a structured expression (never executes HCL). */
export function validateStructuredExpression(expr: StructuredExpression): string | undefined {
	switch (expr.kind) {
		case 'unsupported':
			return undefined;
		case 'varRef':
			if (!expr.name.trim()) { return 'Choose or enter a variable name.'; }
			if (!IDENTIFIER.test(expr.name)) { return 'Variable names must start with a letter or underscore and use letters, digits, _ or -.'; }
			return undefined;
		case 'resourceAttrRef':
			if (!RESOURCE_TYPE.test(expr.resourceType) || RESERVED_PREFIXES.has(expr.resourceType)) { return 'Choose a valid Terraform resource type.'; }
			if (!IDENTIFIER.test(expr.resourceName)) { return 'Choose a valid Terraform resource name.'; }
			if (!ATTRIBUTE_NAME.test(expr.attribute)) { return 'Enter a valid Terraform attribute name (for example, id or name).'; }
			return undefined;
		case 'stringTemplate': {
			if (!expr.segments.length) { return 'Add at least one variable or resource reference segment.'; }
			let hasRef = false;
			for (const segment of expr.segments) {
				if (segment.kind === 'var' || segment.kind === 'local') {
					hasRef = true;
					if (!IDENTIFIER.test(segment.name)) { return `Invalid ${segment.kind === 'var' ? 'variable' : 'local'} name "${segment.name}".`; }
				} else if (segment.kind === 'resourceAttr') {
					hasRef = true;
					if (!RESOURCE_TYPE.test(segment.resourceType) || RESERVED_PREFIXES.has(segment.resourceType)) {
						return `Invalid resource type "${segment.resourceType}".`;
					}
					if (!IDENTIFIER.test(segment.resourceName)) {
						return `Invalid resource name "${segment.resourceName}".`;
					}
					if (!ATTRIBUTE_NAME.test(segment.attribute)) {
						return `Invalid attribute name "${segment.attribute}".`;
					}
				}
			}
			if (!hasRef) { return 'A template needs at least one variable or resource reference; otherwise use a plain field value.'; }
			return undefined;
		}
	}
}

function escapeTemplateText(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\$\{/g, () => '$${')
		.replace(/%\{/g, '%%{');
}

/** Exposes trailing literal text without changing any byte of the expression that precedes it. */
export function editableNameSuffix(expression: string, parsed: StructuredExpression) {
	if (parsed.kind !== 'stringTemplate') { return undefined; }
	const suffix = parsed.segments.at(-1);
	const value = suffix?.kind === 'text' ? suffix.value : '';
	const end = expression.trimEnd().length - 1;
	const encoded = escapeTemplateText(value);
	const start = end - encoded.length;
	if (expression.slice(start, end) !== encoded) { return undefined; }
	return {
		value,
		prefix: expression.slice(expression.indexOf('"') + 1, start),
		replace: (value: string) => expression.slice(0, start) + escapeTemplateText(value) + expression.slice(end),
	};
}

/** Formats a structured expression back into exact Terraform HCL syntax. */
export function formatStructuredExpression(expr: StructuredExpression): string {
	switch (expr.kind) {
		case 'unsupported':
			return expr.raw;
		case 'varRef':
			return `var.${expr.name}`;
		case 'resourceAttrRef':
			return `${expr.resourceType}.${expr.resourceName}.${expr.attribute}`;
		case 'stringTemplate': {
			const inner = expr.segments.map(segment => {
				if (segment.kind === 'text') { return escapeTemplateText(segment.value); }
				if (segment.kind === 'var') { return `\${var.${segment.name}}`; }
				if (segment.kind === 'local') { return `\${local.${segment.name}}`; }
				return `\${${segment.resourceType}.${segment.resourceName}.${segment.attribute}}`;
			}).join('');
			return `"${inner}"`;
		}
	}
}
