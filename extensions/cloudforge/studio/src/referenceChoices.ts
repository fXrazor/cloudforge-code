/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource } from './model.ts';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { eligibleReferenceTargets } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { StructuredExpression, TemplateSegment } from './structuredExpression.ts';

/** The expression builder can store a bare attribute name. `identity[0].principal_id` stays on the reference control. */
const SIMPLE_ATTRIBUTE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface ExpressionResourceChoice { readonly resource: Resource; readonly attribute: string }
export interface ExpressionResourceLimit {
	readonly constrained: boolean;
	readonly choices: readonly ExpressionResourceChoice[];
	readonly lockedAttribute?: string;
	readonly label: string;
}

function sameBoardResource(resource: Resource, type: string, name: string): boolean {
	return resource.kind !== 'module' && resourceDefinition(resource).type === type && terraformIdentifier(resource) === name;
}

/**
 * Resources the expression builder may offer for this field.
 * No owner keeps today's unfiltered list (the caller treats `undefined` that way).
 * A field with no documented target offers nothing: not every resource, and not every resource on the same cloud.
 * A documented target is offered even when it belongs to another provider.
 */
export function expressionResourceChoices(architecture: Architecture, owner: Resource | undefined, definition?: AttrDef, liveSchemas?: LiveSchemaMap): ExpressionResourceLimit | undefined {
	if (!owner) { return undefined; }
	const types = definition?.refTypes;
	if (!types?.length) { return { constrained: false, choices: [], label: 'matching resource' }; }
	const seen = new Set<string>();
	const choices: ExpressionResourceChoice[] = [];
	for (const candidate of eligibleReferenceTargets(architecture, owner, definition, liveSchemas)) {
		if (candidate.resource.kind === 'module' || !SIMPLE_ATTRIBUTE.test(candidate.attribute) || seen.has(candidate.resource.id)) { continue; }
		seen.add(candidate.resource.id);
		choices.push({ resource: candidate.resource, attribute: candidate.attribute });
	}
	const lockedAttribute = choices.length > 0 && choices.every(choice => choice.attribute === choices[0].attribute) ? choices[0].attribute : undefined;
	const label = types.length === 1 ? getDef(types[0])?.displayName ?? 'matching resource' : 'matching resource';
	return { constrained: true, choices, ...(lockedAttribute ? { lockedAttribute } : {}), label };
}

function resourceSegments(draft: StructuredExpression): readonly { readonly resourceType: string; readonly resourceName: string }[] {
	if (draft.kind === 'resourceAttrRef') { return [draft]; }
	if (draft.kind === 'stringTemplate') { return draft.segments.filter((segment): segment is Extract<TemplateSegment, { kind: 'resourceAttr' }> => segment.kind === 'resourceAttr'); }
	return [];
}

/** An on-board resource this field does not accept. A name that is not on the board is left as written. */
export function expressionChoiceError(draft: StructuredExpression, architecture: Pick<Architecture, 'resources'>, limit: ExpressionResourceLimit | undefined): string | undefined {
	if (!limit?.constrained) { return undefined; }
	for (const segment of resourceSegments(draft)) {
		const onBoard = architecture.resources.some(resource => sameBoardResource(resource, segment.resourceType, segment.resourceName));
		if (!onBoard) { continue; }
		const allowed = limit.choices.some(choice => sameBoardResource(choice.resource, segment.resourceType, segment.resourceName));
		if (!allowed) { return 'Choose a ' + limit.label + ' from this architecture.'; }
	}
	return undefined;
}

/** Preview the documented attribute for an allowed resource. The stored expression changes only when Update is clicked. */
export function applyLockedAttribute(draft: StructuredExpression, limit: ExpressionResourceLimit | undefined): StructuredExpression {
	const locked = limit?.lockedAttribute;
	if (!locked) { return draft; }
	const allowed = (type: string, name: string) => limit.choices.some(choice => sameBoardResource(choice.resource, type, name));
	if (draft.kind === 'resourceAttrRef' && allowed(draft.resourceType, draft.resourceName) && draft.attribute !== locked) {
		return { ...draft, attribute: locked };
	}
	if (draft.kind !== 'stringTemplate') { return draft; }
	let changed = false;
	const segments = draft.segments.map(segment => {
		if (segment.kind === 'resourceAttr' && allowed(segment.resourceType, segment.resourceName) && segment.attribute !== locked) {
			changed = true;
			return { ...segment, attribute: locked };
		}
		return segment;
	});
	return changed ? { kind: 'stringTemplate', segments } : draft;
}
