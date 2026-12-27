/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LAYOUT } from './autoLayout.ts';
import { copiesReach } from './copies.ts';
import type { Architecture, Resource } from './model.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { isResourceContainer } from './resourceHierarchy.ts';

export interface CanvasBounds { left: number; top: number; right: number; bottom: number }

/** Icons, labels, and container rect actually drawn for a resource. */
export function resourceCanvasBounds(resource: Resource, architecture: Pick<Architecture, 'variables'>): CanvasBounds {
	const { x, y } = resource.positions.visual;
	if (isResourceContainer(resource)) {
		const width = resource.containerSize?.width ?? LAYOUT.minContainerWidth;
		const height = resource.containerSize?.height ?? LAYOUT.emptyHeight;
		return { left: x, top: y, right: x + width, bottom: y + height };
	}
	const icon = resourceIconSize(resource);
	const labelWidth = Math.max(LAYOUT.cellWidth, icon + 108);
	const left = x + icon / 2 - labelWidth / 2; const reach = copiesReach(resource, architecture, icon);
	return { left, top: y - LAYOUT.iconTop, right: left + labelWidth + reach.x, bottom: y + icon + LAYOUT.labelHeight + reach.y };
}
