/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// How a proposed design lies in its preview: the way the canvas will show it. What is on the canvas keeps its place, and
// what is new goes where the canvas would put it. It never enters the canvas, its history or a save.

import { LAYOUT } from './autoLayout.ts';
import type { Architecture } from './model.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { drawnDimensions, isResourceContainer, visualAncestors, visualParentId } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';

export interface ProposedNode { readonly address: string; readonly change: string; readonly dependsOn: readonly string[] }
export interface PreviewBox { readonly address: string; readonly name: string; readonly type: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly container: boolean; readonly depth: number }
/** Room between a card and the edge of its box. */
const EDGE = 14;

export interface PreviewLine { readonly source: string; readonly target: string }

/** `azurerm_subnet.app`, `data.azurerm_client_config.current` or `module.network`. */
function parts(address: string): { kind: 'resource' | 'data' | 'module'; type: string; name: string } {
	const [first, second = '', third] = address.split('.');
	return first === 'module' ? { kind: 'module', type: 'module', name: second } : first === 'data' ? { kind: 'data', type: second, name: third ?? second } : { kind: 'resource', type: first, name: second };
}

export function proposedArchitecture(nodes: readonly ProposedNode[], current?: Architecture): Architecture {
	const known = new Set(nodes.map(node => node.address));
	return projectGraphSnapshotToArchitecture({
		workspaceId: 'preview', architectureId: 'preview', architectureName: 'preview', sourceRevision: '0'.repeat(64), status: 'complete', diagnostics: [],
		nodes: nodes.map(({ address }) => { const { kind, type, name } = parts(address); return { id: address, kind, resourceType: kind === 'module' ? null : type, name, label: address, hasSource: true, sourceFile: 'main.tf' }; }),
		edges: nodes.flatMap(node => [...new Set(node.dependsOn)].filter(other => known.has(other) && other !== node.address).map(other => ({ fromId: node.address, toId: other, kind: 'reference' })))
	}, current ? { previousArchitecture: { ...current, items: [], connections: [], groups: [] } } : {}).architecture;
}

export function guidedProjection(nodes: readonly ProposedNode[], current?: Architecture): { boxes: PreviewBox[]; lines: PreviewLine[] } {
	const architecture = proposedArchitecture(nodes, current);
	const boxes = architecture.resources.map(resource => {
		const address = resourceIdentity(resource);
		const { type, name } = parts(address);
		const { x, y } = resource.positions.visual;
		const container = isResourceContainer(resource);
		// A card takes the place of the canvas's icon and its name.
		const width = 118;
		const area = container ? { x, y, ...drawnDimensions(architecture, resource, 'visual') } : { x: x + (resourceIconSize(resource) - width) / 2, y: y - LAYOUT.iconTop, width, height: resourceIconSize(resource) + LAYOUT.labelHeight };
		return { address, name, type, ...area, container, depth: visualAncestors(architecture, resource).length, inside: visualParentId(resource) && architecture.resources.find(parent => parent.id === visualParentId(resource)) };
	}).sort((a, b) => a.depth - b.depth);
	// Cards are wider than icons, so a box may have to grow a little to hold them. Innermost first.
	for (const { inside, ...box } of [...boxes].reverse()) {
		const outer = inside && boxes.find(item => item.address === resourceIdentity(inside));
		if (!outer) { continue; }
		const own = boxes.find(item => item.address === box.address)!;
		outer.width = Math.max(outer.width, own.x + own.width + EDGE - outer.x);
		outer.height = Math.max(outer.height, own.y + own.height + EDGE - outer.y);
	}
	const drawn = new Set(boxes.map(box => box.address));
	const boxed = new Set(boxes.filter(box => box.container).map(box => box.address));
	// That something lies in a box already says it depends on it.
	const lines = nodes.flatMap(node => [...new Set(node.dependsOn)].filter(other => drawn.has(other) && !boxed.has(other) && !boxed.has(node.address)).map(other => ({ source: other, target: node.address })));
	return { boxes: boxes.map(({ inside: _inside, ...box }) => box), lines };
}
