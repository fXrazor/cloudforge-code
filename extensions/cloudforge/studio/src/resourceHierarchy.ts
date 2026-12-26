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
import { containerRules, type ContainerRule } from './containerRules.ts';
import { isExpr, isRef, type Value } from './cloudlab-core/model.ts';
import type { TerraformExtraBody } from './additionalTerraform.ts';
import { resourceTitle } from './resourceNaming.ts';
import { copiesReach } from './copies.ts';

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
const addressCache = new WeakMap<readonly Resource[], Map<string, Resource>>();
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
	addressCache.delete(resources);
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
	return { ok: true, parentId: inheritedParent, reason: 'Place visually inside ' + (resourceTitle(parent, architecture)) + (inheritedParent !== parentId ? ' · Terraform inheritance ' + (inheritedParent ? 'from ' + (resourceById(architecture, inheritedParent)?.name ?? inheritedParent) : 'unchanged') : '') };
}
export type Placement = { ok: boolean; parentId?: string; reason: string };
export function resourcePlacement(architecture: Architecture, child: Resource, parentId?: string): Placement {
	if (!parentId) { return {ok:true,reason:'Move to the canvas'}; }
	const parent = resourceById(architecture, parentId);
	if (!parent || !isResourceContainer(parent)) { return {ok:false,reason:'Choose an infrastructure container.'}; }
	if (parent.id===child.id || resourceAncestors(architecture,parent).some(item=>item.id===child.id)) { return {ok:false,reason:'A resource cannot be nested inside itself or its descendants.'}; }
	if (child.provider!==parent.provider) { return {ok:false,reason:'Resources from different cloud providers cannot share an infrastructure container.'}; }
	const { parents } = containerRules(child);
	const candidates = [parent,...resourceAncestors(architecture,parent)];
	const accepted = candidates.find(candidate=>isTerraformContainer(candidate) && candidate.provider===child.provider && (child.kind==='module' || parents.includes(resourceDefinition(candidate).type)));
	if (accepted) { return {ok:true,parentId:accepted.id,reason:'Place inside '+(resourceTitle(accepted, architecture))+(accepted.id!==parent.id?' (nearest compatible ancestor)':'')}; }
	return {ok:false,reason:resourceDefinition(child).label+' cannot be placed inside '+resourceDefinition(parent).label+'.'+(parents.length?' Choose '+parents.map(type=>getDef(type)?.displayName??type).join(' or ')+'.':' This resource belongs at the top level.')};
}

export type InheritedReference = { path: string[]; source: Resource; attribute: string; expression: string; /** Sibling arguments that rule it out in one block. */ unless?: readonly string[] };
/** What a resource itself says for a container argument, ahead of anything it could inherit. */
export type ExplicitContainerValue = { kind: 'reference'; source: Resource; attribute: string } | { kind: 'value'; value: string } | { kind: 'other' };

function resourceAtAddress(architecture: Architecture, address: string): Resource | undefined {
	let index = addressCache.get(architecture.resources);
	if (!index) { index = new Map(architecture.resources.map(resource => [resourceAddress(resource), resource])); addressCache.set(architecture.resources, index); }
	return index.get(address);
}
/** A Terraform expression that is exactly one attribute of a resource on the canvas. */
export function referencedResource(architecture: Architecture, value: Value): { source: Resource; attribute: string } | undefined {
	if (isRef(value)) { const source = resourceById(architecture, value.$ref); return source && { source, attribute: value.attr }; }
	const match = isExpr(value) ? /^((?:data\.)?[a-z][a-z0-9_]*\.[A-Za-z_][\w-]*)\.([a-z][a-z0-9_]*)$/.exec(value.$expr.trim()) : null;
	const source = match ? resourceAtAddress(architecture, match[1]) : undefined;
	return source && { source, attribute: match![2] };
}
const blockBody = (body: TerraformExtraBody | undefined, blockId: string): TerraformExtraBody | undefined => {
	for (const block of body?.blocks ?? []) { if (block.resourceBlockId === blockId) { return block.body; } const found = blockBody(block.body, blockId); if (found) { return found; } }
	return undefined;
};
/** The blocks a nested argument (`network_interface.ip_configuration.subnet_id`) lives in. */
function leafBlocks(blocks: Resource['blocks'], path: readonly string[]): Resource['blocks'] {
	if (path.length === 0) { return []; }
	const found = blocks.filter(block => block.type === path[0]);
	return path.length === 1 ? found : found.flatMap(block => leafBlocks(block.blocks, path.slice(1)));
}
/** Binding keys (see `bindingKey` in fieldBindings.ts) of one container argument. */
const keysOf = (rule: ContainerRule, blockId?: string) => blockId ? [JSON.stringify(['block', blockId, rule.attr.split('.').at(-1)])]
	: rule.attr === 'location' ? [JSON.stringify(['region']), JSON.stringify(['setting', 'location'])] : [JSON.stringify(['setting', rule.attr])];
function explicitContainerValue(architecture: Architecture, resource: Resource, rule: ContainerRule, block?: Resource['blocks'][number]): ExplicitContainerValue | undefined {
	const name = rule.attr.split('.').at(-1)!;
	for (const key of keysOf(rule, block?.id)) {
		const binding = resource.resourceRefs?.[key];
		if (binding?.refs.length === 1 && !binding.items?.length) { const source = resourceById(architecture, binding.refs[0].resourceId); if (source) { return { kind: 'reference', source, attribute: binding.refs[0].attribute }; } }
		if (binding?.items?.length || resource.fieldBindings?.[key]) { return { kind: 'other' }; }
	}
	const written = (block ? blockBody(resource.terraformExtras, block.id) : resource.terraformExtras)?.attrs[block ? name : rule.attr];
	if (written !== undefined) { const found = referencedResource(architecture, written); return found ? { kind: 'reference', ...found } : { kind: 'other' }; }
	// The region is always filled in, so a plain one only counts as chosen once "Use own value" recorded it.
	const text = (block ? block.values[name] : rule.attr === 'location' ? undefined : resource.settings[rule.attr])?.trim();
	return text ? { kind: 'value', value: text } : undefined;
}
/** A data source looks an existing resource up, so it only takes the arguments that lookup accepts. */
function rulesOf(resource: Resource): readonly ContainerRule[] {
	const { inherit } = containerRules(resource);
	if (resource.blockKind !== 'data' || !inherit.length) { return inherit; }
	const lookup = getDef(resourceDefinition(resource).type)?.dataArgs;
	return inherit.filter(rule => lookup?.includes(rule.attr));
}
const sameReference = (value: ExplicitContainerValue | undefined, source: Resource, rule: ContainerRule) => value?.kind === 'reference' && value.source.id === source.id && value.attribute === rule.fromAttr;

/**
 * Container arguments a resource takes from the boxes that own it. Order of precedence: "Use own value",
 * then anything the resource sets itself (a value, variable, reference or expression), then the container,
 * then the provider's default. A container never overwrites what someone set.
 */
export function inheritedReferences(architecture: Architecture, resource: Resource): InheritedReference[] {
	const rules = rulesOf(resource);
	if (!rules.length || !resource.parentId) { return []; }
	const ancestors = resourceAncestors(architecture,resource).filter(item=>item.provider===resource.provider);
	return rules.flatMap(rule=>{
		if (resource.inheritanceOverrides?.includes(rule.attr)) { return []; }
		const source = ancestors.find(item=>resourceDefinition(item).type===rule.fromType);
		if (!source) { return []; }
		const path=rule.attr.split('.');
		const nearer = rule.unless?.map(name => [...path.slice(0,-1),name].join('.'));
		if (nearer && rules.some(item => nearer.includes(item.attr) && !resource.inheritanceOverrides?.includes(item.attr) && ancestors.some(box => resourceDefinition(box).type===item.fromType))) { return []; }
		const free = path.length === 1 ? takesFrom(architecture, resource, rule, source) : Object.hasOwn(resource.settings, rule.attr) ? !resource.settings[rule.attr].trim()
			: leafBlocks(resource.blocks, path.slice(0, -1)).some(block => takesFrom(architecture, resource, rule, source, block));
		return free ? [{path,source,attribute:rule.fromAttr,expression:resourceAddress(source)+'.'+rule.fromAttr,...(rule.unless?{unless:rule.unless}:{})}] : [];
	});
}
function takesFrom(architecture: Architecture, resource: Resource, rule: ContainerRule, source: Resource, block?: Resource['blocks'][number]): boolean {
	const own = explicitContainerValue(architecture, resource, rule, block);
	if (own) { return sameReference(own, source, rule); }
	const sibling = (name: string) => { const values = block ? block.values : resource.settings; const key = JSON.stringify(block ? ['block', block.id, name] : ['setting', name]); return !!values[name]?.trim() || !!resource.resourceRefs?.[key]?.refs.length || !!resource.fieldBindings?.[key] || (block ? blockBody(resource.terraformExtras, block.id) : resource.terraformExtras)?.attrs[name] !== undefined; };
	return !rule.unless?.some(sibling);
}
/** `blockId` tells apart repeated blocks, where one entry may be set and another inherited. */
export function inheritedReference(architecture: Architecture, resource: Resource, path: string[], blockId?: string): InheritedReference | undefined {
	const attr = path.filter(part=>!/^\d+$/.test(part)).join('.');
	const reference = inheritedReferences(architecture,resource).find(reference=>reference.path.join('.')===attr);
	if (!reference || !blockId || reference.path.length === 1) { return reference; }
	const block = leafBlocks(resource.blocks, reference.path.slice(0, -1)).find(item => item.id === blockId);
	const rule = containerRules(resource).inherit.find(item => item.attr === attr)!;
	return block && takesFrom(architecture, resource, rule, reference.source, block) ? reference : undefined;
}

/** What the container would supply if the resource set nothing itself; the form offers it as "Use inherited". */
export function availableContainerReference(architecture: Architecture, resource: Resource, path: string[]): InheritedReference | undefined {
	const attr = path.filter(part=>!/^\d+$/.test(part)).join('.');
	const rule = rulesOf(resource).find(item => item.attr === attr); if (!rule) { return undefined; }
	const source = resourceAncestors(architecture, resource).find(item => item.provider === resource.provider && resourceDefinition(item).type === rule.fromType);
	return source && { path: rule.attr.split('.'), source, attribute: rule.fromAttr, expression: resourceAddress(source) + '.' + rule.fromAttr };
}

/** A container argument that points somewhere other than the box the resource is drawn in. */
export interface ContainerConflict { readonly path: string; readonly container: Resource; readonly expression: string; readonly own: ExplicitContainerValue }
export function containerConflicts(architecture: Architecture, resource: Resource): ContainerConflict[] {
	const rules = rulesOf(resource);
	if (!rules.length || !resource.parentId && !visualParentId(resource)) { return []; }
	const boxes = [...resourceAncestors(architecture, resource), ...visualAncestors(architecture, resource)];
	return rules.flatMap(rule => {
		// Being in another region than the group is allowed, and has its own check.
		if (rule.attr === 'location') { return []; }
		const container = boxes.find(item => resourceDefinition(item).type === rule.fromType);
		if (!container) { return []; }
		const path = rule.attr.split('.');
		const owns = path.length === 1 ? [explicitContainerValue(architecture, resource, rule)] : leafBlocks(resource.blocks, path.slice(0, -1)).map(block => explicitContainerValue(architecture, resource, rule, block));
		const own = owns.find(value => value?.kind === 'reference' ? resourceDefinition(value.source).type === rule.fromType && value.source.blockKind !== 'data' && value.source.id !== container.id
			: value?.kind === 'value' && value.value !== container.settings[rule.fromAttr] && !(rule.fromAttr === 'name' && value.value === container.name));
		return own ? [{ path: rule.attr, container, expression: resourceAddress(container) + '.' + rule.fromAttr, own }] : [];
	});
}

/** The resource with nothing of its own in a container argument, so the container supplies it. `which` limits it to some values. */
export function withoutOwnContainerValue(architecture: Architecture, resource: Resource, attr: string, which?: (own: ExplicitContainerValue) => boolean): Resource {
	const rule = containerRules(resource).inherit.find(item => item.attr === attr);
	if (!rule) { return resource; }
	const path = attr.split('.'); const name = path.at(-1)!;
	let next = resource;
	for (const block of path.length === 1 ? [undefined] : leafBlocks(resource.blocks, path.slice(0, -1))) {
		const own = explicitContainerValue(architecture, resource, rule, block);
		if (!own || which && !which(own)) { continue; }
		const drop = <T,>(record: Record<string, T> | undefined) => { if (!record || !keysOf(rule, block?.id).some(key => Object.hasOwn(record, key))) { return record; } const kept = { ...record }; for (const key of keysOf(rule, block?.id)) { delete kept[key]; } return kept; };
		const clear = (body: TerraformExtraBody): TerraformExtraBody => { const attrs = { ...body.attrs }; delete attrs[name]; return { ...body, attrs }; };
		const inBlock = (body: TerraformExtraBody): TerraformExtraBody => ({ ...body, blocks: body.blocks.map(item => ({ ...item, body: item.resourceBlockId === block?.id ? clear(item.body) : inBlock(item.body) })) });
		const blank = (blocks: Resource['blocks']): Resource['blocks'] => blocks.map(item => item.id === block?.id ? { ...item, values: { ...item.values, [name]: '' } } : { ...item, blocks: blank(item.blocks) });
		const settings = { ...next.settings }; if (!block && attr !== 'location') { delete settings[attr]; }
		next = { ...next, settings, blocks: block ? blank(next.blocks) : next.blocks, ...(next.resourceRefs ? { resourceRefs: drop(next.resourceRefs) } : {}), ...(next.fieldBindings ? { fieldBindings: drop(next.fieldBindings) } : {}), ...(next.terraformExtras ? { terraformExtras: block ? inBlock(next.terraformExtras) : clear(next.terraformExtras) } : {}) };
	}
	// A value that stays keeps its "Use own value" mark.
	if (next === resource && which || !resource.inheritanceOverrides?.includes(attr)) { return next; }
	return { ...next, inheritanceOverrides: resource.inheritanceOverrides.filter(item => item !== attr) };
}
/**
 * A resource put in another box: a reference to the box it left follows the move, because the person just
 * moved it. A typed value, a variable or any other expression stays, and shows as a conflict if it disagrees.
 */
function withMovedContainer(architecture: Architecture, resource: Resource, parentId: string): Resource {
	const moved = { ...resource, parentId };
	const boxes = resourceAncestors({ ...architecture, resources: architecture.resources.map(item => item.id === resource.id ? moved : item) }, moved);
	return containerRules(resource).inherit.reduce((next, rule) => {
		const box = boxes.find(item => resourceDefinition(item).type === rule.fromType);
		return box ? withoutOwnContainerValue(architecture, next, rule.attr, own => own.kind === 'reference' && own.source.id !== box.id && own.source.blockKind !== 'data' && resourceDefinition(own.source).type === rule.fromType) : next;
	}, resource);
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
	if (mode === 'visual' && !isResourceContainer(resource)) { const icon = resourceIconSize(resource); const reach = copiesReach(resource, architecture, icon); return { ...at, width: icon + reach.x, height: icon + reach.y }; }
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
	const next = {...architecture,resources:architecture.resources.map(resource=>resource.id===id?{...(placement.parentId&&placement.parentId!==child.parentId?withMovedContainer(architecture,resource,placement.parentId):resource),parentId:placement.parentId,visualParentId:visual}:resource),items:architecture.items.map(item=>item.members.includes(id)&&!staysInFrame(item,child,visualContainerId??placement.parentId)?{...item,members:item.members.filter(member=>member!==id)}:item)};
	return fitResourceContainers(next);
}
