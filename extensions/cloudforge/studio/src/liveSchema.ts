/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure adapter from the Rust service's `FormSchema` (`extensions/cloudforge/src/canvas/schemaForm.ts`)
 * into CloudForge Studio's `AttrDef` and `BlockDefinition` models.
 *
 * Curated `cloudlab-core` metadata (`refTypes`, `refAttr`, `cidr`, `default`) is preserved when
 * present so imported Rust provider schemas enrich forms and diagnostics without
 * losing typed reference or inheritance constraints.
 */

import { quickStartValue, withQuickStart } from './quickStartDefaults.ts';
import { limits, type AttrDef, type AttrType } from './cloudlab-core/catalog/types.ts';
import { rulesForVersion, withValues } from './providerRules.ts';
import type { BlockDefinition } from './formDefinition.ts';
import type { LiteralShape } from '../../src/canvas/literalSchema.ts';
import { attributeBlockShape, writesAsBlocks } from './cloudlab-core/catalog/attributeBlocks.ts';

export type HostSchemaKind = 'resource' | 'dataSource';
export type HostFieldAccess = 'required' | 'optional' | 'computedOnly';
export type HostFieldValueType = 'string' | 'number' | 'bool' | 'listString' | 'mapString' | 'json';

export interface HostFormAttribute {
	readonly literalShape?: LiteralShape;
	readonly name: string;
	readonly path: string;
	readonly access: HostFieldAccess;
	readonly valueType: HostFieldValueType;
	readonly description: string;
	readonly sensitive?: boolean;
	readonly deprecated?: boolean;
	readonly writeOnly?: boolean;
	readonly optionalComputed?: boolean;
	readonly options?: readonly string[];
	readonly placeholder?: string;
}

export interface HostFormBlockType {
	readonly name: string;
	readonly path: string;
	readonly minItems?: number;
	readonly maxItems?: number;
	readonly deprecated?: boolean;
	readonly description: string;
	readonly attributes: readonly HostFormAttribute[];
}

export interface HostSchemaOutput {
	readonly name: string;
	readonly valueType: HostFieldValueType;
	readonly description: string;
	readonly knownAtApply: boolean;
}

/** Visual form coverage for one type, from the service's `getCatalogueCoverage`. */
export interface HostFormCoverage {
	readonly complete: boolean;
	readonly paths: number;
	readonly readOnly: number;
	readonly gaps: readonly { readonly path: string; readonly reason: string }[];
}

export interface HostFormSchema {
	readonly selection?: { readonly sourceRevision: string; readonly address: string; readonly snapshotSha256: string; readonly lockedVersionVerified: true };
	readonly kind: HostSchemaKind;
	readonly typeName: string;
	readonly providerSource: string;
	readonly providerVersion: string;
	readonly description: string;
	readonly docsUrl: string;
	readonly exampleHcl: string;
	readonly attributes: readonly HostFormAttribute[];
	readonly blocks: readonly HostFormBlockType[];
	readonly outputs: readonly HostSchemaOutput[];
	readonly coverage?: HostFormCoverage;
}

export function schemaKey(type: string, kind?: string) {
	return kind === 'data' || kind === 'dataSource' ? 'data.' + type : type;
}
export type LiveSchemaMap = Readonly<Record<string, HostFormSchema>>;

/** JSON controls can represent complex literal collections which older coverage reports marked code-only. */
export function formCoverageGaps(schema: HostFormSchema): HostFormCoverage['gaps'] {
	const normalize = (path: string) => path.replace(/\[(?:\d*|\*)\]/g, '');
	const attributes = [...schema.attributes, ...schema.blocks.flatMap(block => block.attributes)];
	return (schema.coverage?.gaps ?? []).filter(gap => !attributes.some(attribute => {
		const path = normalize(attribute.path), target = normalize(gap.path);
		return target === path || (['listString','mapString','json'].includes(attribute.valueType) && target.startsWith(path + '.'));
	}));
}

function mapFieldType(valueType: HostFieldValueType): AttrType {
	switch (valueType) {
		case 'number': return 'number';
		case 'bool': return 'bool';
		case 'listString': return 'list';
		case 'mapString': return 'map';
		case 'json': return 'json';
		case 'string':
		default:
			return 'string';
	}
}

function toAttrDef(attribute: HostFormAttribute, curated: AttrDef | undefined, known: ReturnType<typeof rulesForVersion>): AttrDef {
	const type = mapFieldType(attribute.valueType);
	const rule = known.rules[schemaPath(attribute.path || attribute.name).join('.')];
	const values = !attribute.options?.length && rule?.options ? [...rule.options] : undefined;
	return {
		name: attribute.name,
		...(attribute.literalShape ? { literalShape: attribute.literalShape } : {}),
		type,
		required: attribute.access === 'required',
		description: attribute.description || curated?.description || '',
		...(attribute.options?.length ? { options: [...attribute.options] } : {}),
		...limits(rule),
		...(values ? !known.sure ? { suggestions: values } : withValues(type, values) : {}),
		...(curated?.refTypes?.length ? { refTypes: [...curated.refTypes] } : {}),
		...(curated?.refAttr ? { refAttr: curated.refAttr } : {}),
		...(curated?.cidr ? { cidr: true } : {}),
		...(attribute.sensitive || curated?.sensitive ? { sensitive: true } : {}),
		...(attribute.placeholder ? { placeholder: attribute.placeholder } : curated?.placeholder ? { placeholder: curated.placeholder } : {}),
		...(attribute.deprecated || curated?.deprecated ? { deprecated: true } : {}),
		...(attribute.writeOnly || curated?.writeOnly ? { writeOnly: true } : {}),
		...(attribute.optionalComputed || curated?.optionalComputed ? { optionalComputed: true } : {}),
	};
}

const schemaPath = (path: string) => path.replace(/\[(?:\d*|\*)\]/g, '').split('.').filter(Boolean);

function valueTypeOf(shape: LiteralShape | undefined): HostFieldValueType {
	switch (shape?.kind) {
		case 'string': case 'number': case 'bool': return shape.kind;
		case 'list': case 'set': return shape.element && ['string', 'number'].includes(shape.element.kind) ? 'listString' : 'json';
		case 'map': return shape.element?.kind === 'string' ? 'mapString' : 'json';
		default: return 'json';
	}
}

/**
 * SDKv2 list/set-of-object attributes (azurerm `security_rule`, AWS `ingress`...) become
 * repeatable blocks, so they are edited and written as `security_rule { ... }` (see
 * attributeBlocks.ts). Curated metadata marks the members the provider requires.
 */
export function withAttributeBlocks(schema: HostFormSchema, curatedAttributes: readonly AttrDef[] = []): HostFormSchema {
	const curatedAt = (path: readonly string[]): AttrDef | undefined => {
		let attributes = curatedAttributes; let found: AttrDef | undefined;
		for (const name of path) { found = attributes.find(attribute => attribute.name === name); attributes = found?.children ?? []; }
		return found;
	};
	const added: HostFormBlockType[] = [];
	const promotable = (attribute: HostFormAttribute) => attribute.access !== 'computedOnly' && !!attributeBlockShape(attribute.literalShape) && writesAsBlocks(schema.typeName, schemaPath(attribute.path || attribute.name));
	const toBlock = (attribute: HostFormAttribute): void => {
		const element = attributeBlockShape(attribute.literalShape)!;
		const path = attribute.path || attribute.name;
		const curated = curatedAt(schemaPath(path));
		const attributes: HostFormAttribute[] = [];
		for (const [name, member] of Object.entries(element.members ?? {})) {
			const hint = curated?.children?.find(child => child.name === name);
			const child: HostFormAttribute = {
				name, path: path + '.' + name, access: hint?.required ? 'required' : 'optional', valueType: valueTypeOf(member.shape),
				description: member.description ?? '',
				...(member.shape && !['string', 'number', 'bool'].includes(member.shape.kind) ? { literalShape: member.shape } : {}),
				...(member.sensitive ? { sensitive: true } : {}),
				...(hint?.options?.length ? { options: hint.options } : {}),
			};
			if (promotable(child)) { toBlock(child); } else { attributes.push(child); }
		}
		const order = (curated?.children ?? []).map(child => child.name);
		const rank = (name: string) => { const index = order.indexOf(name); return index < 0 ? order.length : index; };
		added.push({
			name: attribute.name, path, description: attribute.description || curated?.description || '',
			...(attribute.literalShape?.minItems !== undefined ? { minItems: attribute.literalShape.minItems } : {}),
			...(attribute.literalShape?.maxItems !== undefined ? { maxItems: attribute.literalShape.maxItems } : {}),
			attributes: attributes.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item.name) - rank(b.item.name) || a.index - b.index).map(({ item }) => item),
		});
	};
	const keep = (attribute: HostFormAttribute) => { if (!promotable(attribute)) { return true; } toBlock(attribute); return false; };
	const attributes = schema.attributes.filter(keep);
	const blocks = schema.blocks.map(block => ({ ...block, attributes: block.attributes.filter(keep) }));
	return added.length ? { ...schema, attributes, blocks: [...blocks, ...added] } : schema;
}

/** Convert editable (non-computedOnly) live Rust `FormSchema` attributes to `AttrDef[]`. */
export function liveSchemaAttributes(source: HostFormSchema, curatedAttributes: readonly AttrDef[] = []): AttrDef[] {
	const schema = withAttributeBlocks(source, curatedAttributes);
	const known = rulesForVersion(schema.kind === 'dataSource' ? '' : schema.typeName, schema.providerVersion);
	const curatedByName = new Map(curatedAttributes.filter(attr => attr.type !== 'block').map(attr => [attr.name, attr]));
	const merged = new Map<string, AttrDef>();
	for (const attr of schema.attributes) {
		if (attr.access === 'computedOnly') {
			continue;
		}
		merged.set(attr.name, withQuickStart(toAttrDef(attr, curatedByName.get(attr.name), known), quickStartValue(schema.typeName, attr.name)));
	}
	return [...merged.values()];
}

/** Convert live Rust `FormSchema` nested blocks to Studio `BlockDefinition[]`, preserving curated child rules. */
export function liveSchemaBlocks(source: HostFormSchema, curatedAttributes: readonly AttrDef[] = []): BlockDefinition[] {
	const schema = withAttributeBlocks(source, curatedAttributes);
	const known = rulesForVersion(schema.kind === 'dataSource' ? '' : schema.typeName, schema.providerVersion);
	const definitions = new Map<string, BlockDefinition>();
	const pathOf = (path: string) => path.replace(/\[(?:\d*|\*)\]/g, '').split('.').filter(Boolean);
	const curatedAt = (path: string[]): AttrDef | undefined => {
		let attributes = curatedAttributes;
		let found: AttrDef | undefined;
		for (const name of path) { found = attributes.find(attribute => attribute.name === name); attributes = found?.children ?? []; }
		return found;
	};

	for (const block of schema.blocks) {
		const path = pathOf(block.path || block.name);
		const curated = curatedAt(path);
		const curatedChildren = new Map((curated?.children ?? []).filter(child => child.type !== 'block').map(child => [child.name, child]));
		const attributes: AttrDef[] = block.attributes
			.filter(attr => attr.access !== 'computedOnly')
			.map(attr => withQuickStart(toAttrDef(attr, curatedChildren.get(attr.name), known), quickStartValue(schema.typeName, [...path, attr.name].join('.'))));
		const fields = Object.fromEntries(
			attributes
				.map(attr => [attr.name, attr.default ?? curatedChildren.get(attr.name)?.default] as const)
				.filter(([, value]) => value !== undefined)
				.map(([name, value]) => [name, typeof value === 'string' ? value : JSON.stringify(value)])
		);
		const max = typeof block.maxItems === 'number' && block.maxItems > 0 ? block.maxItems : Infinity;
		definitions.set(path.join('.'), {
			type: block.name,
			label: block.name.replaceAll('_', ' '),
			max,
			min: block.minItems,
			required: typeof block.minItems === 'number' && block.minItems > 0,
			...(block.deprecated || curated?.deprecated ? { deprecated: true } : {}),
			description: block.description || curated?.description,
			attributes,
			fields,
			children: [],
		});
	}

	// Rust sends a flat list with full paths. Reconstruct the actual nesting, never a second root block.
	const out: BlockDefinition[] = [];
	for (const [path, definition] of definitions) {
		const parts = path.split('.');
		if (parts.length === 1) { out.push(definition); }
		else { definitions.get(parts.slice(0, -1).join('.'))?.children.push(definition); }
	}
	return out;
}

/** Shared recursive tree for field binding/validation, matching the nested form exactly. */
export function liveSchemaDefinitionTree(schema: HostFormSchema, curatedAttributes: readonly AttrDef[] = []): AttrDef[] {
	const convert = (block: BlockDefinition): AttrDef => ({
		name: block.type, type: 'block', description: block.description ?? '', required: block.required,
		...(block.deprecated ? { deprecated: true } : {}),
		repeat: block.max > 1, children: [...block.attributes ?? [], ...block.children.map(convert)],
	});
	return [...liveSchemaAttributes(schema, curatedAttributes), ...liveSchemaBlocks(schema, curatedAttributes).map(convert)];
}

/** Exported attribute names known for a resource from its live Rust `FormSchema`. */
export function liveSchemaOutputs(schema: HostFormSchema | undefined): string[] {
	if (!schema) {
		return [];
	}
	const names = new Set<string>();
	for (const output of schema.outputs) {
		names.add(output.name);
	}
	for (const attr of schema.attributes) {
		if (attr.access === 'computedOnly') {
			names.add(attr.name);
		}
	}
	return [...names];
}
