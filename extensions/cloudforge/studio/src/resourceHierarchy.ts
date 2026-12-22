/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, DesignMode, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { containerIconSize, resourceIconSize } from './resourceGeometry.ts';
import { bindingTarget, fieldTargetPath } from './fieldBindings.ts';
import { forgetReferenceIndex } from './exclusiveReferences.ts';

const containerCache = new WeakMap<Resource, boolean>();
const isTerraformContainer = (resource: Resource) => resource.blockKind !== 'data' && !!getDef(resourceDefinition(resource).type)?.container;
/** Cached per resource object: resources are immutable, and this sits on every canvas hot path. */
export const isResourceContainer = (resource: Resource) => {
	let value = containerCache.get(resource);
	if (value === undefined) { value = !!resource.containerSize || isTerraformContainer(resource); containerCache.set(resource, value); }
	return value;
};
export const terraformIdentifier = (resource: Resource) => resource.terraformName ?? resource.name.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^(?=[^A-Za-z_])/, '_');
export const resourceAddress = (resource: Resource) => (resource.blockKind === 'data' ? 'data.' : '') + resourceDefinition(resource).type + '.' + terraformIdentifier(resource);

/**
 * Lookups over one resources array, built once and cached by array identity. Every edit makes a new
 * array, so the index never goes stale; the length check also covers an array still being built.
 * Without it, ancestor/descendant walks rebuilt an id map per call and large diagrams went cubic.
 */
interface HierarchyIndex {
	readonly length: number;
	readonly byId: Map<string, Resource>;
	/** Child ids per visual parent, built on first use; ids resolve through `byId` so they see replacements. */
	visualChildren?: Map<string, string[]>;
	readonly ancestors: Map<string, Resource[]>;
	readonly visualAncestors: Map<string, Resource[]>;
	visualDescendants?: ReadonlyMap<string, readonly Resource[]>;
}
const hierarchyCache = new WeakMap<readonly Resource[], HierarchyIndex>();
function hierarchy(resources: readonly Resource[]): HierarchyIndex {
	const cached = hierarchyCache.get(resources);
	if (cached && cached.length === resources.length) { return cached; }
	const byId = new Map<string, Resource>();
	for (const resource of resources) { byId.set(resource.id, resource); }
	const index: HierarchyIndex = { length: resources.length, byId, ancestors: new Map(), visualAncestors: new Map() };
	hierarchyCache.set(resources, index);
	return index;
}
function forgetLinks(index: HierarchyIndex) { index.visualChildren = undefined; index.ancestors.clear(); index.visualAncestors.clear(); index.visualDescendants = undefined; }
/**
 * Call after changing parentId, visualParentId or resourceRefs of resources in an array in place.
 * Only builders that mutate a fresh array need this. Cheap: the id map is kept, links are re-derived.
 */
export function forgetResourceIndex(resources: readonly Resource[]): void {
	const index = hierarchyCache.get(resources);
	if (index) { forgetLinks(index); }
	forgetReferenceIndex(resources);
}
/** Replaces `resources[at]` in a working array with a copy whose parents are unchanged, keeping its index current. */
function replaceIndexed(resources: Resource[], at: number, next: Resource) {
	resources[at] = next;
	const index = hierarchyCache.get(resources);
	// Child ids stay valid (parents did not change); cached chains hold the old objects, so they go.
	if (index) { index.byId.set(next.id, next); index.ancestors.clear(); index.visualAncestors.clear(); index.visualDescendants = undefined; }
}
/** The resource with this id, by map lookup rather than a scan. */
export function resourceById(architecture: Pick<Architecture, 'resources'>, id: string | undefined): Resource | undefined {
	return id === undefined ? undefined : hierarchy(architecture.resources).byId.get(id);
}
/** Resources whose visual parent (explicit or inherited) is this id, in model order. */
export function visualChildren(architecture: Pick<Architecture, 'resources'>, id: string): readonly Resource[] {
	const index = hierarchy(architecture.resources);
	if (!index.visualChildren) {
		const children = new Map<string, string[]>();
		for (const resource of architecture.resources) { const parent = visualParentId(resource); if (parent) { const list = children.get(parent); if (list) { list.push(resource.id); } else { children.set(parent, [resource.id]); } } }
		index.visualChildren = children;
	}
	return (index.visualChildren.get(id) ?? []).map(child => index.byId.get(child)!);
}

export function resourceAncestors(architecture: Architecture, resource: Resource): Resource[] {
	const index = hierarchy(architecture.resources);
	const known = index.byId.get(resource.id) === resource ? index.ancestors.get(resource.id) : undefined;
	if (known) { return [...known]; }
	const result: Resource[] = []; const seen = new Set([resource.id]);
	let parent = resource.parentId;
	while (parent && !seen.has(parent)) { seen.add(parent); const item = index.byId.get(parent); if (!item) { break; } result.push(item); parent = item.parentId; }
	if (index.byId.get(resource.id) === resource) { index.ancestors.set(resource.id, result); }
	return [...result];
}
export function resourceDescendants(architecture: Architecture, id: string): Resource[] {
	return architecture.resources.filter(resource=>resourceAncestors(architecture,resource).some(parent=>parent.id===id));
}
export const visualParentId = (resource: Resource) => resource.visualParentId === undefined ? resource.parentId : resource.visualParentId ?? undefined;
export function visualAncestors(architecture: Architecture, resource: Resource): Resource[] {
	const index = hierarchy(architecture.resources);
	const own = index.byId.get(resource.id) === resource;
	const known = own ? index.visualAncestors.get(resource.id) : undefined;
	if (known) { return [...known]; }
	const result: Resource[] = []; const seen = new Set([resource.id]);
	let parent = visualParentId(resource);
	while (parent && !seen.has(parent)) { seen.add(parent); const item = index.byId.get(parent); if (!item || !isResourceContainer(item) || item.provider !== resource.provider) { break; } result.push(item); parent = visualParentId(item); }
	if (own) { index.visualAncestors.set(resource.id, result); }
	return [...result];
}
export function visualDescendants(architecture: Architecture, id: string): Resource[] {
	const index = hierarchy(architecture.resources);
	if (!index.visualDescendants) {
		// Inverted once from every resource's ancestor chain, so the answer matches visualAncestors exactly.
		const descendants = new Map<string, Resource[]>();
		for (const resource of architecture.resources) {
			for (const ancestor of visualAncestors(architecture, resource)) { const list = descendants.get(ancestor.id); if (list) { list.push(resource); } else { descendants.set(ancestor.id, [resource]); } }
		}
		index.visualDescendants = descendants;
	}
	return [...(index.visualDescendants.get(id) ?? [])];
}
/** Container deletion includes both owned resources and visual contents, including locked checks. */
export function containedDescendants(architecture: Architecture, id: string): Resource[] {
	const ids = new Set([id]); let size = 0;
	while (size !== ids.size) { size = ids.size; for (const resource of architecture.resources) { if (resource.parentId && ids.has(resource.parentId) || visualParentId(resource) && ids.has(visualParentId(resource)!)) { ids.add(resource.id); } } }
	return architecture.resources.filter(resource => resource.id !== id && ids.has(resource.id));
}
/** Diagram ownership is independent of the nearest provider-compatible inheritance container. */
export function visualResourcePlacement(architecture: Architecture, child: Resource, parentId?: string): Placement {
	if (!parentId) { return { ok: true, reason: 'Move to the canvas · clear container inheritance' }; }
	const parent = resourceById(architecture, parentId);
	if (!parent || !isResourceContainer(parent) || child.provider !== parent.provider) { return { ok: false, reason: 'Choose a container from the same cloud provider.' }; }
	if (parent.id === child.id || [...visualAncestors(architecture, parent), ...resourceAncestors(architecture, parent)].some(item => item.id === child.id)) { return { ok: false, reason: 'A container cannot be placed inside itself or its descendants.' }; }
	if (resourceDefinition(child).type === 'azurerm_resource_group' && (resourceDefinition(parent).type === 'azurerm_resource_group' || visualAncestors(architecture, parent).some(item => resourceDefinition(item).type === 'azurerm_resource_group') || resourceAncestors(architecture, parent).some(item => resourceDefinition(item).type === 'azurerm_resource_group'))) {
		return { ok: false, reason: 'Azure resource groups cannot be nested. Move this resource group onto the canvas.' };
	}
	let semantic = resourcePlacement(architecture, child, parentId);
	// Imported templates can have a visual ancestor without a configured Terraform parent.
	if (!semantic.ok) {
		for (const ancestor of visualAncestors(architecture, parent)) {
			semantic = resourcePlacement(architecture, child, ancestor.id);
			if (semantic.ok) { break; }
		}
	}
	const inheritedParent = semantic.ok ? semantic.parentId : child.parentId;
	return { ok: true, parentId: inheritedParent, reason: 'Place visually inside ' + (parent.label || parent.name) + (inheritedParent !== parentId ? ' · Terraform inheritance ' + (inheritedParent ? 'from ' + (resourceById(architecture, inheritedParent)?.name ?? inheritedParent) : 'unchanged') : '') };
}
export type Placement = { ok: boolean; parentId?: string; reason: string };
export function resourcePlacement(architecture: Architecture, child: Resource, parentId?: string): Placement {
	if (!parentId) { return {ok:true,reason:'Move to the canvas'}; }
	const parent = resourceById(architecture, parentId);
	if (!parent || !isResourceContainer(parent)) { return {ok:false,reason:'Choose an infrastructure container.'}; }
	if (parent.id===child.id || resourceAncestors(architecture,parent).some(item=>item.id===child.id)) { return {ok:false,reason:'A resource cannot be nested inside itself or its descendants.'}; }
	if (child.provider!==parent.provider) { return {ok:false,reason:'Resources from different cloud providers cannot share an infrastructure container.'}; }
	const definition = getDef(resourceDefinition(child).type);
	const candidates = [parent,...resourceAncestors(architecture,parent)];
	const accepted = candidates.find(candidate=>isTerraformContainer(candidate) && candidate.provider===child.provider && (child.kind==='module' || definition?.parents.includes(resourceDefinition(candidate).type) || !definition && resourceDefinition(candidate).type==='azurerm_resource_group'));
	if (accepted) { return {ok:true,parentId:accepted.id,reason:'Place inside '+(accepted.label||accepted.name)+(accepted.id!==parent.id?' (nearest compatible ancestor)':'')}; }
	return {ok:false,reason:definition ? resourceDefinition(child).label+' cannot be placed inside '+resourceDefinition(parent).label+'.'+(definition.parents.length?' Choose '+definition.parents.map(type=>getDef(type)?.displayName??type).join(' or ')+'.':' This resource belongs at the top level.') : 'No nesting rule is available for this resource. Use a visual frame instead.'};
}

export type InheritedReference = { path: string[]; source: Resource; attribute: string; expression: string };
export function inheritedReferences(architecture: Architecture, resource: Resource): InheritedReference[] {
	const ancestors = resourceAncestors(architecture,resource).filter(item=>item.provider===resource.provider);
	return (getDef(resourceDefinition(resource).type)?.inherit??[]).flatMap(rule=>{
		if (resource.inheritanceOverrides?.includes(rule.attr)) { return []; }
		const path=rule.attr.split('.');
		const materialized=(blocks:Resource['blocks'],parts:string[]):boolean=>parts.length===0||blocks.some(block=>block.type===parts[0]&&materialized(block.blocks,parts.slice(1)));
		if(path.length>1&&!Object.hasOwn(resource.settings,rule.attr)&&!materialized(resource.blocks,path.slice(0,-1))){return [];}
		const source = ancestors.find(item=>resourceDefinition(item).type===rule.fromType);
		return source ? [{path,source,attribute:rule.fromAttr,expression:resourceAddress(source)+'.'+rule.fromAttr}] : [];
	});
}
export function inheritedReference(architecture: Architecture, resource: Resource, path: string[]): InheritedReference | undefined {
	return inheritedReferences(architecture,resource).find(reference=>reference.path.join('.')===path.filter(part=>!/^\d+$/.test(part)).join('.'));
}
export function explicitResourceReferences(architecture: Architecture, resource: Resource): InheritedReference[] {
	const out: InheritedReference[] = [];
	for (const [key, binding] of Object.entries(resource.resourceRefs ?? {})) {
		const target = bindingTarget(key);
		if (!target) { continue; }
		const path = fieldTargetPath(resource, target);
		for (const entry of binding.refs) {
			const source = resourceById(architecture, entry.resourceId);
			if (source) {
				out.push({ path, source, attribute: entry.attribute, expression: resourceAddress(source) + '.' + entry.attribute });
			}
		}
	}
	return out;
}
export function inheritedDependencies(architecture:Architecture) {
	return architecture.resources.flatMap(resource=>{
		const references=[...inheritedReferences(architecture,resource),...explicitResourceReferences(architecture,resource)];
		const sources=[...new Set(references.map(reference=>reference.source.id))];
		return sources.map(source=>({id:'dependency:'+source+':'+resource.id,source,target:resource.id,fields:[...new Set(references.filter(reference=>reference.source.id===source).map(reference=>reference.path.join('.')))]}));
	});
}

/** Absolute model positions are projected to React Flow only at the rendering boundary. */
export function resourceDimensions(architecture: Architecture, resource: Resource, mode: DesignMode, visited = new Set<string>()): {width:number;height:number} {
	if (!isResourceContainer(resource) || visited.has(resource.id)) { return mode==='visual'?{width:resourceIconSize(resource),height:resourceIconSize(resource)}:{width:244,height:310}; }
	const seen = new Set(visited).add(resource.id); const position = resource.positions[mode];
	let width = resource.containerSize?.width??440; let height = resource.containerSize?.height??300;
	for (const child of visualChildren(architecture, resource.id)) {
		const area = footprint(architecture,child,mode,seen);
		width = Math.max(width,area.x-position.x+area.width+32);
		height = Math.max(height,area.y-position.y+area.height+(mode==='visual'&&!isResourceContainer(child)?64:32));
	}
	return {width,height};
}
/** Everything a resource covers. A closed container covers its icon and what is in it, wherever that was moved to. */
function footprint(architecture: Architecture, resource: Resource, mode: DesignMode, visited = new Set<string>()): { x: number; y: number; width: number; height: number } {
	const at = resource.positions[mode];
	if (!isIconContainer(resource, mode) || visited.has(resource.id)) { return { ...at, ...resourceDimensions(architecture, resource, mode, visited) }; }
	const seen = new Set(visited).add(resource.id); let left = at.x; let top = at.y; let right = at.x + containerIconSize; let bottom = at.y + containerIconSize;
	for (const child of visualChildren(architecture, resource.id)) {
		const area = footprint(architecture, child, mode, seen);
		left = Math.min(left, area.x); top = Math.min(top, area.y); right = Math.max(right, area.x + area.width); bottom = Math.max(bottom, area.y + area.height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}
/** The border of a closed container, measured from its icon: hidden until the container is selected or something is dragged in it. */
export function closedExtent(architecture: Architecture, resource: Resource): { x: number; y: number; width: number; height: number } {
	const at = resource.positions.visual; const box = openedBox(architecture, resource);
	if (box) { return { ...box, x: box.x - at.x, y: box.y - at.y }; }
	const area = footprint(architecture, resource, 'visual'); const pad = 24;
	return { x: area.x - at.x - pad, y: area.y - at.y - pad, width: area.width + pad * 2, height: area.height + pad * 2 + 24 };
}
/** The box a closed container with contents opens to. It is also the outline shown while closed, so the two always match. */
export function openedBox(architecture: Architecture, resource: Resource, keepSize = true): { x: number; y: number; width: number; height: number } | undefined {
	const children = visualChildren(architecture, resource.id).map(item => footprint(architecture, item, 'visual'));
	if (!children.length) { return undefined; }
	const at = resource.positions.visual;
	const x = Math.min(at.x, ...children.map(item => item.x - 32)); const y = Math.min(at.y, ...children.map(item => item.y - 68));
	const size = keepSize ? resource.containerSize ?? { width: 440, height: 300 } : { width: 280, height: 180 };
	return { x, y, width: Math.max(size.width, at.x + containerIconSize - x, ...children.map(item => item.x + item.width + 32 - x)), height: Math.max(size.height, at.y + containerIconSize - y, ...children.map(item => item.y + item.height + 64 - y)) };
}
/**
 * The container a dragged resource ends up in, from the one under the pointer. A closed container has no
 * edge to cross, so its contents stay in it wherever they are put, unless they are dropped in another container.
 */
export function containerAfterDrag(architecture: Architecture, resource: Resource, under?: string): string | undefined {
	const closed = visualAncestors(architecture, resource).find(item => isIconContainer(item));
	return closed && (!under || visualAncestors(architecture, closed).some(item => item.id === under)) ? closed.id : under;
}
/** A container drawn as its icon and name only; the technical graph always shows the box. */
export const isIconContainer = (resource: Resource, mode: DesignMode = 'visual') => mode === 'visual' && resource.containerStyle === 'icon' && isResourceContainer(resource);
/** The size an element is drawn at, which is what lines attach to. `resourceDimensions` stays the space a container keeps for its contents. */
export function drawnDimensions(architecture: Architecture, resource: Resource, mode: DesignMode): { width: number; height: number } {
	return isIconContainer(resource, mode) ? { width: containerIconSize, height: containerIconSize } : resourceDimensions(architecture, resource, mode);
}
export function fitResourceContainers(architecture: Architecture): Architecture {
	// One working copy updated in place (with its index kept current), rather than a new array, and so
	// a rebuilt index, for every container that moves or grows.
	const working = [...architecture.resources]; const current = { ...architecture, resources: working };
	const at = new Map(working.map((resource, index) => [resource.id, index]));
	let changed = false;
	for (const container of [...working].filter(isResourceContainer).sort((a,b)=>visualAncestors(architecture,b).length-visualAncestors(architecture,a).length)) {
		// A closed container is only its icon, so that stays put; its box is fitted when it is opened.
		if (container.containerStyle === 'icon') { continue; }
		const children = visualChildren(current, container.id).map(item => footprint(current, item, 'visual')); if (!children.length) { continue; }
		const index = at.get(container.id)!; const original = working[index];
		const x = Math.min(original.positions.visual.x,...children.map(item=>item.x-32));
		const y = Math.min(original.positions.visual.y,...children.map(item=>item.y-68));
		const shifted = {...original,positions:{visual:{x,y},technical:{x,y}}};
		replaceIndexed(working, index, shifted);
		// Design mode draws resources as icons (Technical mode is the Technical Graph, with its own layout),
		// so containers fit their icon contents rather than 244px configuration cards.
		const containerSize = resourceDimensions(current,shifted,'visual');
		if (x!==original.positions.visual.x || y!==original.positions.visual.y || containerSize.width!==original.containerSize?.width || containerSize.height!==original.containerSize?.height) { replaceIndexed(working, index, {...shifted,containerSize}); changed = true; }
		else { replaceIndexed(working, index, original); }
	}
	return changed ? current : architecture;
}
/** A resource moved about inside its frame, or out of a frame that is closed, is still in it. */
function staysInFrame(frame: Architecture['items'][number], resource: Resource, container?: string): boolean {
	if (container || frame.kind !== 'frame') { return false; }
	const at = resource.positions.visual; const half = resourceIconSize(resource) / 2; const from = frame.positions.visual;
	return frame.containerStyle === 'icon' || at.x + half >= from.x && at.x + half <= from.x + frame.width && at.y + half >= from.y && at.y + half <= from.y + frame.height;
}
export function reparentResource(architecture: Architecture, id: string, parentId: string|undefined, visualContainerId?: string|null): Architecture {
	const child = resourceById(architecture, id); if (!child || child.canvasLocked) { return architecture; }
	const placement = resourcePlacement(architecture,child,parentId); if (!placement.ok) { return architecture; }
	if (visualContainerId && !visualResourcePlacement(architecture, child, visualContainerId).ok) { return architecture; }
	const visual = visualContainerId === placement.parentId ? undefined : visualContainerId;
	if (child.parentId===placement.parentId && child.visualParentId===visual && !architecture.items.some(item=>item.members.includes(id))) { return architecture; }
	const next = {...architecture,resources:architecture.resources.map(resource=>resource.id===id?{...resource,parentId:placement.parentId,visualParentId:visual}:resource),items:architecture.items.map(item=>item.members.includes(id)&&!staysInFrame(item,child,visualContainerId??placement.parentId)?{...item,members:item.members.filter(member=>member!==id)}:item)};
	return fitResourceContainers(next);
}
