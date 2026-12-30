/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * The Design canvas node projection, kept out of the component so it is testable and fast.
 * Every lookup is a map built once per call (the old inline version scanned the whole model per
 * node and went cubic on large diagrams), and the node cache hands back the previous node object
 * when nothing it shows changed, so React Flow and the memoised node components skip it.
 */
import { slideFrames } from './slideFrames.ts';
import { hiddenMindIds, MindIndex } from './mindMap.ts';
import type { Dispatch } from 'react';
import type { Action, Architecture, BoardItem, DesignMode, Resource } from './model.ts';
import type { CanvasNode, MindNodeView, ResourceNodeType } from './ResourceNode.tsx';
import { filledFrame, sceneOrder } from './canvasOperations.ts';
import { shapeTextColor } from './shapes.ts';
import { architectureDiagnostics, type Diagnostic } from './diagnostics.ts';
import { closedExtent, drawnDimensions, inheritedDependencies, isIconContainer, isResourceContainer, resourceById, visualChildren, visualDescendants, visualParentId } from './resourceHierarchy.ts';
import { infrastructureRelationships, type InfrastructureRelationship } from './infrastructureRelationships.ts';
import { copiesView, sameCopies } from './copies.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { resourceDefinition } from './fixture.ts';
import { fieldDefinition, fieldExpression } from './fieldBindings.ts';
import { isSensitiveProperty } from './variables.ts';
import type { CostBadgeView } from './costBadges.ts';
import type { CommentPinView } from './canvasComments.ts';
import { resourceTitle } from './resourceNaming.ts';

export interface CanvasProjectionInputs {
	readonly dependencies?: ReturnType<typeof inheritedDependencies>;
	readonly diagnostics?: readonly Diagnostic[];
	readonly relationships?: readonly InfrastructureRelationship[];
	readonly dispatch?: Dispatch<Action>;
	readonly onOpen?: (id: string) => void;
	readonly onOpenDetails?: (id: string) => void;
	/** Board item id whose text editor should open, and the request token. */
	readonly editRequest?: { readonly id: string; readonly token: number };
	/** Adds a node beside or below a mind-map node and opens it for typing. */
	readonly onMindAdd?: (of: string, as: 'child' | 'sibling') => void;
	/** FinOps cost badge per resource id (see costBadges.ts). */
	readonly costs?: ReadonlyMap<string, CostBadgeView>;
	/** AI Studio comment pin per resource id (see canvasComments.ts). */
	readonly comments?: ReadonlyMap<string, CommentPinView>;
	readonly onComment?: (commentId: string) => void;
	/** Reuses unchanged node objects from the previous projection. */
	readonly cache?: CanvasNodeCache;
}
const noop = () => undefined;
const origin0 = { x: 0, y: 0 };

/** Remembers the last node object per id, so an unchanged node keeps its identity across edits. */
export class CanvasNodeCache {
	private nodes = new Map<string, CanvasNode>();
	reuse(next: CanvasNode): CanvasNode {
		const previous = this.nodes.get(next.id);
		return previous && sameNode(previous, next) ? previous : next;
	}
	remember(nodes: readonly CanvasNode[]) { this.nodes = new Map(nodes.map(node => [node.id, node])); }
}

/** The text a technical-mode node shows for one setting: its bound expression, value, or a mask. */
function settingText(resource: Resource, name: string, value: string, architecture: Architecture): string {
	return isSensitiveProperty(name, fieldDefinition(resource, { kind: 'setting', name })?.sensitive) ? 'Sensitive value' : fieldExpression(resource, { kind: 'setting', name }, architecture.variables, architecture) ?? value;
}

type FillStyle = { '--on-fill'?: string };
const onFill = (colour: string | undefined): FillStyle => colour ? { '--on-fill': colour } : {};

export function designCanvasNodes(architecture: Architecture, mode: DesignMode, selectedIds: readonly string[], inputs: CanvasProjectionInputs = {}): CanvasNode[] {
	const dependencies = inputs.dependencies ?? inheritedDependencies(architecture);
	const diagnostics = inputs.diagnostics ?? architectureDiagnostics(architecture);
	const relationships = inputs.relationships ?? infrastructureRelationships(architecture);
	const dispatch = inputs.dispatch ?? noop; const onOpen = inputs.onOpen ?? noop; const onOpenDetails = inputs.onOpenDetails ?? noop;
	const technical = mode === 'technical';
	const order = new Map<string, number>(); sceneOrder(architecture).forEach((id, index) => { if (!order.has(id)) { order.set(id, index); } });
	const selected = new Set(selectedIds);
	// Below zero, so lines and elements stay above every frame and container box.
	const backdropLayer = (id: string) => (order.get(id) ?? 0) - order.size - 1;
	/** Dark or light text for what lies on a frame with its own colour; undefined on the bare canvas. */
	const textOn = (frame: BoardItem | undefined) => frame && filledFrame(frame) ? shapeTextColor(frame.fill!) : undefined;
	const frameOf = new Map<string, BoardItem>();
	for (const item of architecture.items) { if (item.kind === 'frame') { for (const member of item.members) { if (!frameOf.has(member)) { frameOf.set(member, item); } } } }
	const findingsFor = new Map<string, Diagnostic[]>();
	for (const finding of diagnostics) { const list = findingsFor.get(finding.resourceId); if (list) { list.push(finding); } else { findingsFor.set(finding.resourceId, [finding]); } }
	const dependencyNames = new Map<string, string[]>();
	for (const edge of dependencies) { const from = resourceById(architecture, edge.source); const name = from ? resourceTitle(from, architecture) : edge.source; const list = dependencyNames.get(edge.target); if (list) { list.push(name); } else { dependencyNames.set(edge.target, [name]); } }
	const inputsOf = new Map<string, Set<string>>(); const dependentsOf = new Map<string, Set<string>>();
	for (const link of relationships) {
		(inputsOf.get(link.target) ?? inputsOf.set(link.target, new Set()).get(link.target)!).add(link.source);
		(dependentsOf.get(link.source) ?? dependentsOf.set(link.source, new Set()).get(link.source)!).add(link.target);
	}
	const reuse = (node: CanvasNode) => inputs.cache ? inputs.cache.reuse(node) : node;
	const parentOf = new Map<string, string | undefined>();

	const slides = new Map(slideFrames(architecture).map((item, index) => [item.id, index + 1]));
	const mind = new MindIndex(architecture.items); const folded = hiddenMindIds(architecture.items);
	const boardNodes: CanvasNode[] = architecture.items.filter(item => !folded.has(item.id)).map(item => {
		parentOf.set(item.id, undefined);
		return {
			id: item.id, type: 'board' as const, position: item.positions[mode],
			data: { item, mode, dispatch, slide: slides.get(item.id), ...(item.mind ? { mind: mindView(mind, item), onMindAdd: inputs.onMindAdd } : {}), editToken: inputs.editRequest?.id === item.id ? inputs.editRequest.token : 0 },
			style: { width: item.width, height: item.height, ...onFill(textOn(item.kind === 'frame' ? item : frameOf.get(item.id))) },
			ariaLabel: item.kind === 'ink' ? 'Freehand drawing' : item.kind + ', ' + item.text,
			selected: selected.has(item.id), draggable: mode === 'visual' && !item.canvasLocked, connectable: mode === 'visual', deletable: mode === 'visual',
			zIndex: item.kind === 'frame' ? backdropLayer(item.id) : (order.get(item.id) ?? -1) + 1,
		};
	});
	const resourceNodes: CanvasNode[] = architecture.resources.map(resource => {
		const parent: Resource | BoardItem | undefined = resourceById(architecture, visualParentId(resource)) ?? frameOf.get(resource.id);
		parentOf.set(resource.id, parent?.id);
		const parentPosition = parent ? parent.positions[mode] : origin0;
		const position = resourceById(architecture, resource.id)?.positions[mode] ?? origin0;
		const container = isResourceContainer(resource);
		const settings = technical ? Object.entries(resource.settings).slice(0, container ? 1 : 2).map(([name, value]) => ({ name, text: settingText(resource, name, value, architecture) })) : [];
		const data: ResourceNodeType['data'] = {
			resource, mode, dispatch, autoSpacing: false, onConnections: onOpenDetails, onReview: onOpen, origin: parentPosition, variables: architecture.variables,
			childCount: visualChildren(architecture, resource.id).length,
			dependencies: dependencyNames.get(resource.id) ?? [],
			findings: findingsFor.get(resource.id) ?? [],
			incomingCount: inputsOf.get(resource.id)?.size ?? 0, outgoingCount: dependentsOf.get(resource.id)?.size ?? 0,
			boundName: fieldExpression(resource, { kind: 'name' }, architecture.variables, architecture),
			boundRegion: fieldExpression(resource, { kind: 'region' }, architecture.variables, architecture),
			settings, extent: isIconContainer(resource, mode) ? closedExtent(architecture, resource) : undefined,
			copies: copiesView(resource, architecture, resourceIconSize(resource)),
			cost: inputs.costs?.get(resource.id),
			comment: inputs.comments?.get(resource.id),
			onComment: inputs.onComment,
		};
		return {
			id: resource.id, type: 'resource' as const, parentId: parent?.id,
			style: container ? drawnDimensions(architecture, resource, mode) : mode === 'visual' ? { width: resourceIconSize(resource), height: resourceIconSize(resource), ...onFill(visualParentId(resource) ? undefined : textOn(frameOf.get(resource.id))) } : undefined,
			position: { x: position.x - parentPosition.x, y: position.y - parentPosition.y },
			data, ariaLabel: resourceTitle(resource, architecture) + ', ' + resourceDefinition(resource).label + (data.copies ? '. ' + data.copies.title : ''),
			selected: selected.has(resource.id),
			draggable: mode === 'visual' && !(resource.canvasLocked || container && visualDescendants(architecture, resource.id).some(child => child.canvasLocked)),
			connectable: mode === 'visual', deletable: mode === 'visual',
			zIndex: container && !isIconContainer(resource, mode) ? backdropLayer(resource.id) : (order.get(resource.id) ?? -1) + 1,
		};
	});
	// React Flow needs parents before children: a stable sort by nesting depth, counted once per node.
	const depth = new Map<string, number>();
	const depthOf = (id: string): number => {
		const known = depth.get(id); if (known !== undefined) { return known; }
		let count = 0; let parent = parentOf.get(id); const seen = new Set<string>([id]);
		while (parent && !seen.has(parent)) { seen.add(parent); count++; parent = parentOf.get(parent); }
		depth.set(id, count); return count;
	};
	const all = [...boardNodes, ...resourceNodes];
	for (const node of all) { depthOf(node.id); }
	return all.map((node, index) => ({ node, index, depth: depth.get(node.id)! }))
		.sort((a, b) => a.depth - b.depth || a.index - b.index)
		.map(({ node }) => reuse(node));
}

/** What a node shows about its place in the map: how much hangs from it, and which way. */
function mindView(index: MindIndex, item: BoardItem): MindNodeView {
	const root = index.root(item.id)!; const left = item.positions.visual.x + item.width / 2 < root.positions.visual.x + root.width / 2;
	return { below: index.descendants(item.id).length, side: root.mind?.layout === 'down' ? 'down' : left ? 'left' : 'right', centre: root.id === item.id };
}

const sameArray = <T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean = Object.is) => a === b || a.length === b.length && a.every((item, index) => same(item, b[index]));
const sameStyle = (a: CanvasNode['style'], b: CanvasNode['style']) => a === b || !!a && !!b && a.width === b.width && a.height === b.height && (a as FillStyle)['--on-fill'] === (b as FillStyle)['--on-fill'];
function sameData(a: CanvasNode, b: CanvasNode): boolean {
	if (a.type === 'board' && b.type === 'board') { return a.data.item === b.data.item && a.data.mode === b.data.mode && a.data.dispatch === b.data.dispatch && a.data.editToken === b.data.editToken && a.data.onMindAdd === b.data.onMindAdd && a.data.mind?.below === b.data.mind?.below && a.data.mind?.side === b.data.mind?.side && a.data.mind?.centre === b.data.mind?.centre; }
	if (a.type !== 'resource' || b.type !== 'resource') { return false; }
	const x = a.data; const y = b.data;
	return x.resource === y.resource && x.mode === y.mode && x.dispatch === y.dispatch && x.onConnections === y.onConnections && x.onReview === y.onReview && x.variables === y.variables
		&& x.origin.x === y.origin.x && x.origin.y === y.origin.y && x.childCount === y.childCount && x.extent?.x === y.extent?.x && x.extent?.y === y.extent?.y && x.extent?.width === y.extent?.width && x.extent?.height === y.extent?.height && x.incomingCount === y.incomingCount && x.outgoingCount === y.outgoingCount
		&& x.boundName === y.boundName && x.boundRegion === y.boundRegion && sameArray(x.dependencies, y.dependencies)
		&& sameCopies(x.copies, y.copies)
		&& x.cost?.text === y.cost?.text && x.cost?.title === y.cost?.title
		&& x.comment?.title === y.comment?.title && x.comment?.count === y.comment?.count && x.comment?.severity === y.comment?.severity && x.onComment === y.onComment
		&& sameArray(x.findings, y.findings, (f, g) => f.id === g.id && f.message === g.message)
		&& sameArray(x.settings, y.settings, (s, t) => s.name === t.name && s.text === t.text);
}
function sameNode(a: CanvasNode, b: CanvasNode): boolean {
	return a.type === b.type && a.parentId === b.parentId && a.position.x === b.position.x && a.position.y === b.position.y && sameStyle(a.style, b.style)
		&& a.selected === b.selected && a.draggable === b.draggable && a.connectable === b.connectable && a.deletable === b.deletable && a.zIndex === b.zIndex && a.ariaLabel === b.ariaLabel && sameData(a, b);
}

/**
 * An edited node keeps the size React Flow measured for it. Without one the node is hidden until it is
 * measured again, and everything anchored to it (the + handles, the selection bar) unmounts between
 * pointer down and up, so the first click after typing is lost. A node whose size was edited has its new size.
 */
export function keepMeasured(node: CanvasNode, current: CanvasNode | undefined): CanvasNode {
	if (!current?.measured || current.type !== node.type || current.data.mode !== node.data.mode) { return node; }
	const { width, height } = node.style ?? {};
	if (current.style?.width === width && current.style?.height === height) { return { ...node, measured: current.measured }; }
	// An element with a size is exactly as big as its style says. Without a size it would be invisible until it is measured, which flickers while it is resized.
	return typeof width === 'number' && typeof height === 'number' ? { ...node, measured: { width, height } } : node;
}
