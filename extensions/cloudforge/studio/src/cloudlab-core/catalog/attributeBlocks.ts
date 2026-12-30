/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * "Attributes as blocks". Terraform SDKv2 providers declare some repeatable settings, such as
 * azurerm `security_rule` or AWS `ingress`, as a list of objects (ConfigModeAttr) and accept
 * them in block syntax:
 *
 *   security_rule {
 *     name     = "allow-https"
 *     priority = 100
 *   }
 *
 * That is how every provider example and style guide writes them, and how Brainboard edits them
 * (one block per rule, "Add block"). The form, the generator and file hydration therefore treat
 * these attributes as repeatable blocks. Plugin-framework nested attributes are different: they
 * only accept `name = [...]`, so they are left alone. They are recognised because the service
 * reports access (required/optional) for their members; SDKv2 object types carry none.
 */

import type { LiteralShape } from '../../../../src/canvas/literalSchema.ts';
import { limits, type AttrDef, type AttrType } from './types.ts';

/** AWS mixes SDKv2 and plugin-framework resources, so only these known SDKv2 attributes move. */
const awsAttributeBlocks = new Set([
	'aws_security_group.ingress', 'aws_security_group.egress',
	'aws_default_security_group.ingress', 'aws_default_security_group.egress',
	'aws_network_acl.ingress', 'aws_network_acl.egress',
	'aws_default_network_acl.ingress', 'aws_default_network_acl.egress',
	'aws_route_table.route', 'aws_default_route_table.route',
]);

/** The element object of a list/set-of-object shape written by an SDKv2 provider, if it is one. */
export function attributeBlockShape(shape: LiteralShape | undefined): LiteralShape | undefined {
	if (!shape || (shape.kind !== 'list' && shape.kind !== 'set')) { return undefined; }
	const element = shape.element;
	if (element?.kind !== 'object' || !element.members || !Object.keys(element.members).length) { return undefined; }
	return Object.values(element.members).every(member => member.access === undefined) ? element : undefined;
}

/** Whether `resourceType.path` may be written as blocks: azurerm is SDKv2 throughout. */
export function writesAsBlocks(resourceType: string, path: readonly string[]): boolean {
	if (resourceType.startsWith('azurerm_')) { return true; }
	if (resourceType.startsWith('aws_')) { return path.length === 1 && awsAttributeBlocks.has(resourceType + '.' + path[0]); }
	return false;
}

function memberType(shape: LiteralShape | undefined): AttrType {
	switch (shape?.kind) {
		case 'string': return 'string';
		case 'number': return 'number';
		case 'bool': return 'bool';
		case 'list': case 'set': return shape.element && ['string', 'number'].includes(shape.element.kind) ? 'list' : 'json';
		case 'map': return shape.element?.kind === 'string' ? 'map' : 'json';
		default: return 'json';
	}
}

/** The block form of one SDKv2 list/set-of-object attribute, keeping curated metadata. */
function promote(resourceType: string, attribute: AttrDef, curated: AttrDef | undefined, path: string[]): AttrDef {
	const element = attributeBlockShape(attribute.literalShape)!;
	const known = new Map((curated?.children ?? []).map(child => [child.name, child]));
	const names = Object.keys(element.members ?? {});
	// Curated order first (name, priority, direction...), then the rest as the provider lists them.
	const ordered = [...(curated?.children ?? []).map(child => child.name).filter(name => names.includes(name)), ...names.filter(name => !known.has(name))];
	const children = ordered.map((name): AttrDef => {
		const member = element.members![name]!;
		const hint = known.get(name);
		const child: AttrDef = {
			name,
			type: memberType(member.shape),
			description: member.description || hint?.description || '',
			...(member.shape && !['string', 'number', 'bool'].includes(member.shape.kind) ? { literalShape: member.shape } : {}),
			...(hint?.required ? { required: true } : {}),
			...(hint?.options?.length ? { options: [...hint.options] } : {}),
			...(hint?.itemOptions?.length ? { itemOptions: [...hint.itemOptions] } : {}),
			...limits(hint),
			...(hint?.default !== undefined ? { default: hint.default } : {}),
			...(hint?.placeholder ? { placeholder: hint.placeholder } : {}),
			...(hint?.refTypes?.length ? { refTypes: [...hint.refTypes] } : {}),
			...(hint?.refAttr ? { refAttr: hint.refAttr } : {}),
			...(hint?.cidr ? { cidr: true } : {}),
			...(member.sensitive || hint?.sensitive ? { sensitive: true } : {}),
		};
		return attributeBlockShape(member.shape) && writesAsBlocks(resourceType, [...path, name]) ? promote(resourceType, child, hint, [...path, name]) : child;
	});
	return {
		name: attribute.name,
		type: 'block',
		repeat: attribute.literalShape?.maxItems !== 1,
		description: attribute.description || curated?.description || '',
		...(attribute.required || curated?.required ? { required: true } : {}),
		...(attribute.literalShape?.minItems !== undefined ? { minItems: attribute.literalShape.minItems } : {}),
		...(attribute.literalShape?.maxItems !== undefined ? { maxItems: attribute.literalShape.maxItems } : {}),
		...(attribute.deprecated ? { deprecated: true } : {}),
		children,
	};
}

/**
 * Turns SDKv2 list/set-of-object attributes of `resourceType` into repeatable blocks, at any
 * depth. `curated` supplies hand-written metadata (required members, options, defaults).
 */
export function promoteAttributeBlocks(resourceType: string, attributes: readonly AttrDef[], curated: readonly AttrDef[] = [], path: string[] = []): AttrDef[] {
	return attributes.map(attribute => {
		const hint = curated.find(item => item.name === attribute.name);
		if (attribute.type === 'block') {
			return attribute.children?.length ? { ...attribute, children: promoteAttributeBlocks(resourceType, attribute.children, hint?.children, [...path, attribute.name]) } : attribute;
		}
		if (attribute.readOnly || !attributeBlockShape(attribute.literalShape) || !writesAsBlocks(resourceType, [...path, attribute.name])) { return attribute; }
		return promote(resourceType, attribute, hint, [...path, attribute.name]);
	});
}

const plainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value) && !('$expr' in value) && !('$ref' in value);

/**
 * The entries of an attribute-syntax value (`security_rule = [{ ... }]`) as block bodies, or
 * undefined when it is not a literal list of objects. Attribute syntax needs every member, so
 * members left null or empty are dropped: in block syntax an absent member means the same.
 */
export function attributeValueAsBlocks(value: unknown): Record<string, unknown>[] | undefined {
	if (!Array.isArray(value) || !value.every(plainObject)) { return undefined; }
	return value.map(entry => Object.fromEntries(Object.entries(entry).filter(([, member]) => member !== null && !(Array.isArray(member) && !member.length))));
}
