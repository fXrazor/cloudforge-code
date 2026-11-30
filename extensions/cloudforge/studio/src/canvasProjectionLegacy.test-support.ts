/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Dispatch } from 'react';
import type { Action, Architecture, DesignMode } from './model.ts';
import type { CanvasNode } from './ResourceNode.tsx';
import { sceneOrder } from './canvasOperations.ts';
import { architectureDiagnostics, type Diagnostic } from './diagnostics.ts';
import { inheritedDependencies, isResourceContainer, resourceDimensions, visualAncestors, visualDescendants, visualParentId } from './resourceHierarchy.ts';
import { infrastructureRelationships, type InfrastructureRelationship } from './infrastructureRelationships.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { resourceDefinition } from './fixture.ts';

export interface CanvasProjectionInputs {
	readonly dependencies?: ReturnType<typeof inheritedDependencies>;
	readonly diagnostics?: readonly Diagnostic[];
	readonly relationships?: readonly InfrastructureRelationship[];
	readonly dispatch?: Dispatch<Action>;
	readonly onOpen?: (id: string) => void;
	readonly onOpenDetails?: (id: string) => void;
}
const noop = () => undefined;

/** LEGACY (benchmark baseline): the node projection DesignCanvas ran before the large-diagram pass. */
export function legacyDesignCanvasNodes(architecture: Architecture, mode: DesignMode, selectedIds: readonly string[], inputs: CanvasProjectionInputs = {}): CanvasNode[] {
	const dependencies = inputs.dependencies ?? inheritedDependencies(architecture);
	const diagnostics = inputs.diagnostics ?? architectureDiagnostics(architecture);
	const relationships = inputs.relationships ?? infrastructureRelationships(architecture);
	const dispatch = inputs.dispatch ?? noop; const onOpen = inputs.onOpen ?? noop; const onOpenDetails = inputs.onOpenDetails ?? noop;
	const order = sceneOrder(architecture);
	const resourcePosition = (id: string) => architecture.resources.find(resource => resource.id === id)?.positions[mode] ?? { x: 0, y: 0 };
	const resourceNodes: CanvasNode[] = architecture.resources.map(resource => {
		const parent = architecture.resources.find(item=>item.id===visualParentId(resource)) ?? architecture.items.find(item => item.kind === 'frame' && item.members.includes(resource.id));
		const parentPosition = parent ? parent.positions[mode] : { x: 0, y: 0 };
		const position = resourcePosition(resource.id);
		const container = isResourceContainer(resource);
		return {
			id: resource.id, type: 'resource', parentId: parent?.id,
			style: container ? resourceDimensions(architecture,resource,mode) : mode === 'visual' ? {width:resourceIconSize(resource),height:resourceIconSize(resource)} : undefined,
			position: { x: position.x - parentPosition.x, y: position.y - parentPosition.y },
			data: { resource, mode, dispatch, architecture, autoSpacing: false, onConnections: onOpenDetails, relationships: relationships as InfrastructureRelationship[], onReview:onOpen, origin: parentPosition, variables: architecture.variables, childCount:architecture.resources.filter(item=>visualParentId(item)===resource.id).length, dependencies: dependencies.filter(edge => edge.target === resource.id).map(edge => architecture.resources.find(candidate => candidate.id === edge.source)?.name ?? edge.source), findings: diagnostics.filter(finding => finding.resourceId === resource.id) }, ariaLabel: resource.name + ', ' + resourceDefinition(resource).label
		} as unknown as CanvasNode;
	});
	const boardNodes: CanvasNode[] = architecture.items.map(item => ({
		id: item.id, type: 'board', position: item.positions[mode],
		data: { item, mode, dispatch, editToken: 0 },
		style: { width: item.width, height: item.height },
		zIndex: item.kind === 'frame' ? -1 : 1,
		ariaLabel: item.kind === 'ink' ? 'Freehand drawing' : item.kind + ', ' + item.text
	}));
	return [...boardNodes, ...resourceNodes].map(node => ({
		...node, selected: selectedIds.includes(node.id), draggable: mode === 'visual' && !(node.type === 'board' ? node.data.item.canvasLocked : node.data.resource.canvasLocked||isResourceContainer(node.data.resource)&&visualDescendants(architecture,node.id).some(child=>child.canvasLocked)), connectable: mode === 'visual', deletable: mode === 'visual',
		zIndex: node.type === 'board' && node.data.item.kind === 'frame' ? -100 : node.type==='resource' && isResourceContainer(node.data.resource) ? -80+visualAncestors(architecture,node.data.resource).length : order.indexOf(node.id) + 1
	} as CanvasNode)).sort((a, b) => {
		const depth = (node: CanvasNode) => { let parent = node.parentId; let count = 0; const seen = new Set<string>(); while (parent && !seen.has(parent)) { seen.add(parent); count++; parent = [...boardNodes, ...resourceNodes].find(node => node.id === parent)?.parentId; } return count; };
		return depth(a) - depth(b);
	});
}

/** LEGACY (test oracle): the full-scan hierarchy walks the index replaced. */
export function legacyVisualAncestors(architecture: Architecture, resource: Architecture['resources'][number]) {
	const byId = new Map(architecture.resources.map(item => [item.id, item])); const result: Architecture['resources'] = []; const seen = new Set([resource.id]);
	let parent = visualParentId(resource);
	while (parent && !seen.has(parent)) { seen.add(parent); const item = byId.get(parent); if (!item || !isResourceContainer(item) || item.provider !== resource.provider) { break; } result.push(item); parent = visualParentId(item); }
	return result;
}
export function legacyVisualDescendants(architecture: Architecture, id: string) {
	return architecture.resources.filter(resource => legacyVisualAncestors(architecture, resource).some(parent => parent.id === id));
}
