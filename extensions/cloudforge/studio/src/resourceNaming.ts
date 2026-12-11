/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';

/** A valid Terraform identifier derived from a resource name (`rg-app 1` becomes `rg-app_1`). */
export function identifierFromName(name: string): string {
	const cleaned = name.trim().replace(/[^A-Za-z0-9_-]/g, '_');
	if (!cleaned) {
		return 'resource';
	}
	return /^[A-Za-z_]/.test(cleaned) ? cleaned : '_' + cleaned;
}

/**
 * The patch for a name edit. While a resource is not yet in the Terraform files and its
 * identifier still follows its name, the identifier follows the new name (kept unique per type).
 * Once saved, or after someone set the identifier by hand, only the name changes.
 */
export function namePatch(resource: Resource, name: string, architecture: Architecture | undefined, sourceBacked: boolean): Pick<Resource, 'name'> & Partial<Pick<Resource, 'terraformName'>> {
	const following = !resource.terraformName || resource.terraformName === identifierFromName(resource.name);
	if (sourceBacked || !following) {
		return { name };
	}
	const type = resourceDefinition(resource).type;
	const taken = new Set((architecture?.resources ?? [])
		.filter(item => item.id !== resource.id && resourceDefinition(item).type === type)
		.map(item => terraformIdentifier(item)));
	const base = identifierFromName(name);
	let candidate = base;
	for (let index = 2; taken.has(candidate); index++) {
		candidate = base + '_' + index;
	}
	return { name, terraformName: candidate };
}
