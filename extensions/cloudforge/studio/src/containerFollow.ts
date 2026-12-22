import type { Architecture, Position, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { bindingKey, type FieldTarget } from './fieldBindings.ts';
import { fitResourceContainers, isResourceContainer, resourceAncestors, resourceById, resourceDimensions, resourcePlacement, visualChildren, visualDescendants, visualParentId } from './resourceHierarchy.ts';

/** Space kept between the icons placed inside a container (icon plus its caption). */
const SLOT = { width: 120, height: 116 };
const INSET = { left: 32, top: 68 };

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The first free slot inside a container, row by row, that clears every element already there.
 * When the container is full the slot opens a new row underneath (the container then grows to fit).
 */
export function freeSlotInside(architecture: Architecture, container: Resource, child: Resource): Position {
	const origin = container.positions.visual;
	const size = resourceDimensions(architecture, child, 'visual');
	const area = resourceDimensions(architecture, container, 'visual');
	const taken: Box[] = visualChildren(architecture, container.id).filter(item => item.id !== child.id)
		.map(item => ({ ...item.positions.visual, ...resourceDimensions(architecture, item, 'visual') }))
		.map(box => ({ x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + (isResourceContainer(child) ? 32 : 56) }));
	const columns = Math.max(1, Math.floor((area.width - INSET.left * 2 + (SLOT.width - size.width)) / SLOT.width));
	for (let row = 0; row < 200; row++) {
		for (let column = 0; column < columns; column++) {
			const spot = { x: origin.x + INSET.left + column * SLOT.width, y: origin.y + INSET.top + row * SLOT.height };
			if (!taken.some(box => overlaps(box, { ...spot, ...size }))) { return spot; }
		}
	}
	return { x: origin.x + INSET.left, y: origin.y + area.height };
}

/** Where a rule's field lives: a top-level setting, or one level down in the first block of that type (NIC `ip_configuration.subnet_id`). */
function ruleTarget(resource: Resource, attr: string): FieldTarget | undefined {
	const parts = attr.split('.');
	if (parts.length === 1) { return { kind: 'setting', name: attr }; }
	const block = parts.length === 2 ? resource.blocks.find(item => item.type === parts[0]) : undefined;
	return block ? { kind: 'block', blockId: block.id, name: parts[1] } : undefined;
}

/** The container a field picks: a typed reference to a container of the rule's type, or a literal equal to one's name. */
function chosenContainer(architecture: Architecture, resource: Resource, rule: { attr: string; fromType: string; fromAttr: string }, target: FieldTarget): { target: Resource; viaReference: boolean } | undefined {
	const refs = resource.resourceRefs?.[bindingKey(target)]?.refs;
	if (refs?.length === 1) {
		const container = resourceById(architecture, refs[0].resourceId);
		return container && resourceDefinition(container).type === rule.fromType && isResourceContainer(container) && refs[0].attribute === rule.fromAttr ? { target: container, viaReference: true } : undefined;
	}
	if (target.kind !== 'setting') { return undefined; }
	const literal = resource.settings[rule.attr]?.trim();
	if (!literal || rule.fromAttr !== 'name' || !resource.inheritanceOverrides?.includes(rule.attr)) { return undefined; }
	const matches = architecture.resources.filter(item => item.id !== resource.id && item.provider === resource.provider && resourceDefinition(item).type === rule.fromType && isResourceContainer(item) && (item.settings.name ?? item.name) === literal);
	return matches.length === 1 ? { target: matches[0], viaReference: false } : undefined;
}

/**
 * When a resource's container field (Azure resource group or virtual network, AWS VPC or subnet,
 * Google network or subnetwork) is switched to another container on the canvas, the resource
 * moves into that container at a free spot, with anything drawn inside it. A typed reference
 * becomes container inheritance, which writes the same Terraform reference.
 */
export function followContainerField(architecture: Architecture, id: string): Architecture {
	const resource = resourceById(architecture, id);
	if (!resource || resource.canvasLocked) { return architecture; }
	const curated = getDef(resourceDefinition(resource).type)?.inherit ?? [];
	// Catalogue types without curated inheritance hold their container as a typed reference
	// (`resource_group_name`, `vpc_id`, `network`): those count too, and keep the reference.
	const referenced = Object.entries(resource.resourceRefs ?? {}).flatMap(([key, binding]) => {
		const parsed = JSON.parse(key) as unknown[];
		const container = binding.refs.length === 1 ? resourceById(architecture, binding.refs[0].resourceId) : undefined;
		if (parsed[0] !== 'setting' || typeof parsed[1] !== 'string' || !container || !isResourceContainer(container) || curated.some(rule => rule.attr === parsed[1])) { return []; }
		return [{ attr: parsed[1], fromType: resourceDefinition(container).type, fromAttr: binding.refs[0].attribute, keep: true }];
	});
	for (const rule of [...curated.map(rule => ({ ...rule, keep: false })), ...referenced]) {
		const field = ruleTarget(resource, rule.attr);
		const chosen = field && chosenContainer(architecture, resource, rule, field);
		if (!chosen) { continue; }
		const { target } = chosen;
		const current = [resource.parentId ? resourceById(architecture, resource.parentId) : undefined, ...resourceAncestors(architecture, resource)].find(item => item && resourceDefinition(item).type === rule.fromType);
		const shownIn = visualParentId(resource);
		// Already there: the reference repeats what the container gives, or the drawing already shows it.
		if (chosen.viaReference ? current?.id === target.id : shownIn === target.id) { continue; }
		// Drawn outside every container: the person put it there, so picking a field never moves it.
		const outside = !shownIn;
		if (outside && !chosen.viaReference) { continue; }
		if (chosen.viaReference) {
			const placement = resourcePlacement(architecture, resource, target.id);
			if (!placement.ok || placement.parentId !== target.id) { continue; }
			const put = (next: Resource) => outside ? { ...architecture, resources: architecture.resources.map(item => item.id === next.id ? { ...next, visualParentId: null } : item) } : place(architecture, next, target);
			if (rule.keep) { return put({ ...resource, parentId: target.id, visualParentId: undefined }); }
			const resourceRefs = { ...resource.resourceRefs }; delete resourceRefs[bindingKey(field!)];
			const settings = { ...resource.settings }; if (field!.kind === 'setting') { delete settings[rule.attr]; }
			const blocks = field!.kind === 'block' ? resource.blocks.map(block => block.id === (field as { blockId: string }).blockId ? { ...block, values: Object.fromEntries(Object.entries(block.values).filter(([name]) => name !== (field as { name: string }).name)) } : block) : resource.blocks;
			// Overrides are stored by field path, without list indexes.
			const moved: Resource = { ...resource, parentId: placement.parentId, visualParentId: undefined, resourceRefs, settings, blocks, inheritanceOverrides: (resource.inheritanceOverrides ?? []).filter(item => item.replace(/\.\d+(?=\.|$)/g, '') !== rule.attr) };
			return put(moved);
		}
		return place(architecture, { ...resource, visualParentId: resource.parentId === target.id ? undefined : target.id }, target);
	}
	return architecture;
}

/** Puts the resource (and everything drawn inside it) at a free slot in its new container. */
function place(architecture: Architecture, moved: Resource, container: Resource): Architecture {
	const withParent = { ...architecture, resources: architecture.resources.map(item => item.id === moved.id ? moved : item) };
	const spot = freeSlotInside(withParent, container, moved);
	const dx = spot.x - moved.positions.visual.x; const dy = spot.y - moved.positions.visual.y;
	const shifted = new Set([moved.id, ...visualDescendants(architecture, moved.id).map(item => item.id)]);
	return fitResourceContainers({
		...withParent,
		resources: withParent.resources.map(item => shifted.has(item.id) ? { ...item, positions: { ...item.positions, visual: { x: item.positions.visual.x + dx, y: item.positions.visual.y + dy } } } : item),
		items: withParent.items.map(item => ({ ...item, members: item.members.filter(member => member !== moved.id) })),
	});
}
