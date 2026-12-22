/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A new cloud resource as it lands on the canvas: suggested settings, required blocks, region, file and container.

import { additionalBlocks, requiredBlockInstances } from './formDefinition.ts';
import { placementRegionFor } from './fixture.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { Architecture, CatalogueEntry, Position, Provider, Resource } from './model.ts';
import { newResourceFile } from './projectFiles.ts';
import { quickStartSettings } from './quickStartDefaults.ts';
import { availableRegion } from './regionMatch.ts';
import { visualResourcePlacement } from './resourceHierarchy.ts';
import type { HostCloudRegionsPayload } from './webviewBridge.ts';

export interface NewResource {
	readonly id: string; readonly entry: CatalogueEntry; readonly provider: Provider; readonly position: Position; readonly parentId?: string; readonly name?: string;
	readonly settings?: Record<string, string>; readonly resourceRefs?: Resource['resourceRefs']; readonly fieldBindings?: Resource['fieldBindings'];
	/** The design belongs to a project, so the resource needs a file. */ readonly hosted: boolean;
	readonly regions?: HostCloudRegionsPayload; readonly schemas?: LiveSchemaMap;
}

export function catalogueResource(architecture: Architecture, wanted: NewResource): Resource | { readonly problem: string } {
	const { id, entry, provider, position } = wanted;
	const settings = {
		...Object.fromEntries(entry.fields.filter(field => field.required && !['name', 'location', 'region'].includes(field.name)).map(field => [field.name, field.default === undefined ? '' : String(field.default)])),
		...(entry.blockKind === 'data' ? {} : quickStartSettings(entry.type)), ...wanted.settings
	};
	const directory = entry.type.startsWith('azuread_'); const parentId = directory ? undefined : wanted.parentId;
	const regionless = directory || /^(aws_iam_|google_service_account|google_project_iam_|azurerm_role_)/.test(entry.type);
	const resource: Resource = {
		id, kind: 'generic', catalogue: entry, provider, ...(entry.blockKind === 'data' ? { blockKind: 'data' as const } : {}),
		name: wanted.name?.trim() || entry.type.replace(/^(azurerm|azuread|aws|google)_/, '') + '_' + id.slice(0, 4),
		...(wanted.hosted ? { sourceFile: newResourceFile(architecture, { kind: 'generic', provider, catalogue: entry }) } : {}),
		region: regionless ? '' : availableRegion(placementRegionFor(architecture, provider, wanted.parentId), wanted.regions), settings, blocks: [],
		...(wanted.resourceRefs ? { resourceRefs: wanted.resourceRefs } : {}), ...(wanted.fieldBindings ? { fieldBindings: wanted.fieldBindings } : {}), positions: { visual: position, technical: position }
	};
	resource.blocks = requiredBlockInstances(additionalBlocks(resource, wanted.schemas));
	const placement = visualResourcePlacement(architecture, resource, parentId); if (!placement.ok) { return { problem: placement.reason }; }
	resource.parentId = placement.parentId; if (parentId && parentId !== placement.parentId) { resource.visualParentId = parentId; }
	return resource;
}
