/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * A scaled-up copy of the multi-cloud estate for performance checks: the 126-resource estate is
 * repeated `copies` times side by side with fresh ids, and resources are nested inside their
 * containers (resource groups, VNets, VPCs, projects) the way an imported Terraform project is.
 * Preview with `?sample=estate-large` (8 copies, about 1,000 resources) or `?sample=estate-large&copies=16`.
 */
import type { Architecture, Resource } from './model.ts';
import { estateArchitecture } from './estateFixture.ts';

export function largeEstateArchitecture(copies = 8, nested = true): Architecture {
	const base = estateArchitecture();
	const resources: Resource[] = [];
	const columns = Math.max(1, Math.ceil(Math.sqrt(copies)));
	for (let copy = 0; copy < copies; copy++) {
		const suffix = copy ? '~' + copy : '';
		const id = (value: string) => value + suffix;
		const dx = (copy % columns) * 2600; const dy = Math.floor(copy / columns) * 2600;
		for (const resource of base.resources) {
			const resourceRefs = Object.fromEntries(Object.entries(resource.resourceRefs ?? {}).map(([key, binding]) => [key, { ...binding, refs: binding.refs.map(ref => ({ ...ref, resourceId: id(ref.resourceId) })) }]));
			const position = { x: resource.positions.visual.x + dx, y: resource.positions.visual.y + dy };
			const next: Resource = { ...resource, id: id(resource.id), name: resource.name + suffix.replace('~', '-'), parentId: resource.parentId && id(resource.parentId), resourceRefs, positions: { visual: position, technical: { ...position } } };
			if (nested) { delete next.visualParentId; }
			resources.push(next);
		}
	}
	return { ...base, name: 'Large multi-cloud estate (' + resources.length + ' resources)', resources };
}
