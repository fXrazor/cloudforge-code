/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource } from './model.ts';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { StructuredExpression } from './structuredExpression.ts';
import { expressionResourceChoices } from './fieldBindings.ts';
import { expressionParts } from './terraformExpression.ts';
import { resourceDefinition } from './fixture.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import { resourceTitle } from './resourceNaming.ts';

function boardResource(architecture: Pick<Architecture, 'resources'>, type: string, name: string): Resource | undefined {
	return architecture.resources.find(candidate => resourceDefinition(candidate).type === type && terraformIdentifier(candidate) === name);
}

/** The builder must not save a resource that is on the board but not allowed for this field. A name that is not on the board is left alone. */
export function expressionChoiceError(architecture: Pick<Architecture, 'resources'>, owner: Resource, draft: StructuredExpression, definition?: AttrDef, liveSchemas?: LiveSchemaMap): string | undefined {
	const limit = expressionResourceChoices(architecture, owner, definition, liveSchemas);
	const named = draft.kind === 'resourceAttrRef' ? [draft]
		: draft.kind === 'stringTemplate' ? draft.segments.filter(segment => segment.kind === 'resourceAttr')
		: [];
	for (const item of named) {
		const resource = boardResource(architecture, item.resourceType, item.resourceName);
		if (!resource || limit.choices.some(choice => choice.resource.id === resource.id)) { continue; }
		return 'Choose a ' + limit.label + ' from this architecture.';
	}
	return undefined;
}

/** Shown on the field when the saved expression points at a resource this field cannot take. */
export function foreignReferenceWarning(architecture: Pick<Architecture, 'resources' | 'variables'>, owner: Resource, expression: string, definition?: AttrDef, liveSchemas?: LiveSchemaMap): string | undefined {
	const limit = expressionResourceChoices(architecture, owner, definition, liveSchemas);
	for (const part of expressionParts(expression, architecture)) {
		if (part.kind !== 'resource' || part.data || !part.resource) { continue; }
		if (limit.choices.some(choice => choice.resource.id === part.resource!.id)) { continue; }
		const title = resourceTitle(part.resource, architecture);
		const label = resourceDefinition(part.resource).label;
		const takes = 'This field takes a ' + limit.label + ' from this architecture.';
		if (part.resource.provider !== owner.provider) { return title + ' is a ' + label + ' on another cloud. ' + takes; }
		if (limit.constrained) { return title + ' is a ' + label + '. ' + takes; }
	}
	return undefined;
}
