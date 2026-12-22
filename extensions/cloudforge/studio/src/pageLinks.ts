/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Links from a page to elements of the design. A resource is known by its Terraform address, because its
// canvas id is given out anew when a project is opened; a drawing keeps the id it was made with.

import type { Architecture } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { resourceIdentity } from './resourceIdentity.ts';

export interface PageElement { readonly ref: string; readonly id: string; readonly title: string; readonly type: string; readonly icon?: string }

export function pageElements(architecture: Architecture): PageElement[] {
	return [
		...architecture.resources.map(resource => ({ ref: resourceIdentity(resource), id: resource.id, title: resource.label || resource.name || 'Unnamed resource', type: resourceDefinition(resource).label, icon: './assets/' + resourceGraphic(resource).icon })),
		...architecture.items.filter(item => item.kind !== 'ink' && item.text.trim()).map(item => ({ ref: item.id, id: item.id, title: item.text.trim().split('\n')[0].slice(0, 80), type: item.kind === 'frame' ? 'Frame' : item.doc ? 'Page' : item.kind === 'note' ? 'Sticky note' : 'Drawing' }))
	].filter(element => !/[\s()<>"]/.test(element.ref));
}
export const findElement = (architecture: Architecture, ref: string) => architecture.resources.find(resource => resourceIdentity(resource) === ref)?.id ?? architecture.items.find(item => item.id === ref)?.id;
