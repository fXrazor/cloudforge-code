/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// What the architecture overview shows for one field: the Terraform expression the files write
// and, when it only depends on variables, the value Terraform will use (var.address_space →
// 10.10.0.0/16, cidrsubnet(var.address_space, 4, 1) → 10.10.16.0/20). Pure: no React.

import type { Architecture, Resource } from './model.ts';
import type { Value } from './cloudlab-core/model.ts';
import { extraFieldValue } from './additionalTerraform.ts';
import { fieldExpression, type FieldTarget } from './fieldBindings.ts';
import { evaluateCidrExpression } from './networkAddressing.ts';
import { expressionPreview } from './terraformExpression.ts';

/** HCL text of an expression kept from the files, or undefined for references and objects. */
function valueText(value: Value | undefined): string | undefined {
	if (value === undefined || value === null) { return undefined; }
	if (typeof value === 'string') { return JSON.stringify(value); }
	if (typeof value === 'number' || typeof value === 'boolean') { return String(value); }
	if (Array.isArray(value)) {
		const items = value.map(valueText);
		return items.every((item): item is string => item !== undefined) ? '[' + items.join(', ') + ']' : undefined;
	}
	return typeof value === 'object' && '$expr' in value && typeof value.$expr === 'string' ? value.$expr : undefined;
}

export interface SummaryValue {
	/** The value Terraform will use, when it is known before plan. */
	readonly resolved?: string;
	/** The expression written in the files. */
	readonly expression: string;
}

/** The expression a field is set with (variable, reference or kept Terraform), and its known value. */
export function summaryValue(resource: Resource, target: FieldTarget, architecture: Pick<Architecture, 'resources' | 'variables'> & Architecture): SummaryValue | undefined {
	const expression = fieldExpression(resource, target, architecture.variables, architecture) ?? valueText(extraFieldValue(resource, target));
	if (!expression) { return undefined; }
	const resolved = evaluateCidrExpression(expression, architecture.variables) ?? expressionPreview(expression, architecture.variables);
	return resolved !== undefined && resolved !== expression ? { expression, resolved } : { expression };
}
