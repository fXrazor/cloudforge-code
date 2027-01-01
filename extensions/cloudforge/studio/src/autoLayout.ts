/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Automatic diagram layout for Design mode, used when an architecture is opened for the first time
 * (a template, an imported project). Nothing re-arranges a saved canvas.
 *
 * It follows the usual rules for readable infrastructure diagrams (layered layouts as in dagre and
 * ELK, the Azure and AWS reference diagrams):
 * - Containers hold what is deployed into them. A resource attached to one subnet sits in that
 *   subnet, and supporting resources (diagnostic settings, role assignments, associations) sit with
 *   the resource they configure, so most lines stay short and local.
 * - Inside every container, and on the canvas itself, things are placed in columns by dependency:
 *   what a resource uses is to its left, what uses it is to its right, so lines flow one way.
 * - Within a column, each item lines up with the items it connects to, and the order is chosen to
 *   keep lines from crossing (barycentre ordering).
 * - Spacing is generous and regular: room for labels under icons, wider gaps between columns than
 *   between rows so lines have space to bend, and containers sized to fit their contents.
 */
import type { Architecture, Resource } from './model.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { resourceDefinition } from './fixture.ts';
import { copiesReach } from './copies.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { drawnDimensions, inheritedDependencies, isIconContainer, isResourceContainer, visualAncestors, visualParentId } from './resourceHierarchy.ts';
import { resourceTitle } from './resourceNaming.ts';

export const LAYOUT = {
	/** Width of a resource cell: the 140px label under the icon plus a little air. */
	cellWidth: 156,
	/** Space under an icon for its two-line label. */
	labelHeight: 66,
	/** Icon offset from the top of its cell, for the issue badge above the icon. */
	iconTop: 10,
	columnGap: 96,
	subColumnGap: 28,
	rowGap: 18,
	padX: 36,
	padTop: 76,
	padBottom: 32,
	emptyWidth: 300,
	emptyHeight: 180,
	minContainerWidth: 320,
	/** Preferred width to height ratio when a group of items is wrapped into columns. */
	aspect: 1.5,
	/** A row of dependency columns narrower than this never folds into fewer columns. */
	foldWidth: 1100,
	/** Connected multi-layer columns keep up to this many aligned rows without wrapping into crossed sub-columns. */
	parallelRowCap: 12,
} as const;


/** `[before, after]`: `after` uses `before` (Terraform reference) or a drawn line runs from before to after. */
export type LayoutPair = readonly [string, string];

const SUBNET_TYPES = new Set(['azurerm_subnet', 'aws_subnet', 'google_compute_subnetwork']);
const ATTACHED_DISK_TYPES = new Set(['azurerm_managed_disk', 'aws_ebs_volume', 'google_compute_disk']);
const DISK_ATTACHMENT_PATTERN = /(?:data_disk_attachment|volume_attachment|attached_disk)$/;

/**
 * Adds layout-only ordering pairs (`[vm, disk]`) when an attachment connects a compute host and a
 * disk so Turn-1 layout aligns them left-to-right (`NIC -> VM -> Disk -> Attachment`) instead of
 * stacking VMs and disks into the same column. Never touches Terraform or drawn edges.
 */
function withCompanionOrder(architecture: Architecture, pairs: readonly LayoutPair[]): LayoutPair[] {
	const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const preds = new Map<string, string[]>();
	const seen = new Set<string>();
	const out: LayoutPair[] = [];
	for (const pair of pairs) {
		const key = pair[0] + '\u0000' + pair[1];
		if (!seen.has(key)) { seen.add(key); out.push(pair); }
		const list = preds.get(pair[1]);
		if (list) { list.push(pair[0]); } else { preds.set(pair[1], [pair[0]]); }
	}
	for (const resource of architecture.resources) {
		if (!DISK_ATTACHMENT_PATTERN.test(typeOf(resource))) { continue; }
		const inputs = preds.get(resource.id);
		if (!inputs || inputs.length < 2) { continue; }
		const disks = inputs.filter(id => { const item = byId.get(id); return !!item && ATTACHED_DISK_TYPES.has(typeOf(item)); });
		const hosts = inputs.filter(id => { const item = byId.get(id); return !!item && !ATTACHED_DISK_TYPES.has(typeOf(item)) && !isResourceContainer(item); });
		for (const host of hosts) {
			for (const disk of disks) {
				if (host === disk) { continue; }
				const key = host + '\u0000' + disk;
				if (!seen.has(key)) { seen.add(key); out.push([host, disk]); }
			}
		}
	}
	return out;
}

/** Every dependency and drawn line between resources, oriented so the used resource comes first. */
export function layoutPairs(architecture: Architecture): LayoutPair[] {
	const ids = new Set(architecture.resources.map(resource => resource.id));
	const pairs: LayoutPair[] = [];
	const seen = new Set<string>();
	const add = (before: string | undefined, after: string | undefined) => {
		if (!before || !after || before === after || !ids.has(before) || !ids.has(after)) { return; }
		const key = before + '\u0000' + after;
		if (!seen.has(key)) { seen.add(key); pairs.push([before, after]); }
	};
	for (const connection of architecture.connections) {
		// A Terraform edge comes from the used resource as well (`orientServiceEdgesForCanvas`).
		add(endpointElementId(connection.source), endpointElementId(connection.target));
	}
	for (const dependency of inheritedDependencies(architecture)) { add(dependency.source, dependency.target); }
	return pairs;
}

const typeOf = (resource: Resource) => resourceDefinition(resource).type;

/**
 * Visual containers for resources whose container says little: a resource attached to a subnet goes
 * into that subnet, one attached through a network interface goes where the interface is, and a
 * resource on the bare canvas that only configures others (diagnostic settings, role assignments,
 * policy assignments) goes next to the resource it configures. A resource only moves deeper within
 * the containers it is already in, never across them. Only the visual container changes, never
 * Terraform inheritance.
 */
export function suggestVisualContainers(
	architecture: Architecture,
	pairs: readonly LayoutPair[],
	movable: (resource: Resource) => boolean = resource => !resource.canvasLocked,
	onlyAttachments = false
): Map<string, string> {
	const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const uses = new Map<string, string[]>();
	const usedBy = new Map<string, number>();
	const usedByList = new Map<string, string[]>();
	for (const [before, after] of pairs) {
		uses.set(after, [...(uses.get(after) ?? []), before]);
		usedBy.set(before, (usedBy.get(before) ?? 0) + 1);
		usedByList.set(before, [...(usedByList.get(before) ?? []), after]);
	}
	const parents = new Map<string, string | undefined>(architecture.resources.map(resource => [resource.id, visualParentId(resource)]));
	const chain = (id: string | undefined): string[] => {
		const out: string[] = []; const seen = new Set<string>();
		while (id && !seen.has(id)) { seen.add(id); out.push(id); id = parents.get(id); }
		return out;
	};
	const sameProvider = (resource: Resource, containerId: string) => byId.get(containerId)?.provider === resource.provider && isResourceContainer(byId.get(containerId)!);
	const suggestions = new Map<string, string>();
	const accept = (resource: Resource, containerId: string | undefined) => {
		if (!containerId || containerId === resource.id || !sameProvider(resource, containerId)) { return false; }
		const current = parents.get(resource.id);
		const ancestry = chain(containerId);
		if (ancestry.includes(resource.id)) { return false; }
		// Only refine: the new container must sit inside the current one (or the resource is loose).
		if (current && current !== containerId && !ancestry.includes(current)) { return false; }
		if (current === containerId) { return false; }
		parents.set(resource.id, containerId); suggestions.set(resource.id, containerId);
		return true;
	};
	const commonContainer = (ids: readonly string[]) => {
		const chains = ids.map(id => chain(id));
		return chains[0]?.find(candidate => chains.every(item => item.includes(candidate)));
	};
	const leaves = architecture.resources.filter(resource => !isResourceContainer(resource) && !typeOf(resource).startsWith('kubernetes_') && resource.visualParentId !== null && movable(resource));
	const top = (id: string) => chain(id).at(-1);
	if (!onlyAttachments) {
		// 1. Network attachment: subnets referenced directly. A loose resource (no resource group of its
		// own) moves only when everything it uses sits under the same top container: a firewall rule that
		// lists a spoke subnet's address range is not deployed into that subnet.
		for (const resource of leaves) {
			const used = uses.get(resource.id) ?? [];
			const subnets = [...new Set(used.filter(id => { const item = byId.get(id); return !!item && SUBNET_TYPES.has(typeOf(item)) && item.provider === resource.provider; }))];
			const target = subnets.length === 1 ? subnets[0] : subnets.length > 1 ? commonContainer(subnets) : undefined;
			if (!target) { continue; }
			if (!parents.get(resource.id) && used.some(id => parents.get(id) !== undefined || isResourceContainer(byId.get(id)!) ? top(id) !== top(target) : false)) { continue; }
			accept(resource, target);
		}
		// 2. Attachment through a network interface (a VM next to its NIC).
		for (const resource of leaves) {
			if (suggestions.has(resource.id)) { continue; }
			const nics = (uses.get(resource.id) ?? []).filter(id => { const item = byId.get(id); return !!item && /network_interface$|_network_interface$/.test(typeOf(item)); });
			if (nics.length === 1) { accept(resource, parents.get(nics[0])); }
		}
	}
	// 2b. Disk attachments sit with their VM, and single-VM disks sit visually beside that VM
	// inside the same resource group/VPC (refining visual placement only, never Terraform).
	for (const resource of leaves) {
		if (suggestions.has(resource.id)) { continue; }
		if (!DISK_ATTACHMENT_PATTERN.test(typeOf(resource))) { continue; }
		const containers = [...new Set((uses.get(resource.id) ?? []).map(id => parents.get(id)).filter((id): id is string => !!id && id !== parents.get(resource.id)))];
		const deepest = containers.filter(c => !containers.some(other => other !== c && chain(other).includes(c)));
		if (deepest.length === 1) { accept(resource, deepest[0]); }
	}
	for (const resource of leaves) {
		if (suggestions.has(resource.id) || !ATTACHED_DISK_TYPES.has(typeOf(resource))) { continue; }
		const users = (usedByList.get(resource.id) ?? []).filter(id => byId.get(id)?.provider === resource.provider);
		if (users.length !== 1) { continue; }
		const targetContainer = parents.get(users[0]);
		if (targetContainer && targetContainer !== parents.get(resource.id)) { accept(resource, targetContainer); }
	}
	if (!onlyAttachments) {
		// 3. Loose resources that configure another resource sit with it.
		for (const resource of leaves) {
			if (parents.get(resource.id) || suggestions.has(resource.id)) { continue; }
			const targets = (uses.get(resource.id) ?? []).map(id => byId.get(id)).filter((item): item is Resource => !!item && item.provider === resource.provider);
			if (!targets.length) { continue; }
			const target = [...targets].sort((a, b) => (usedBy.get(a.id) ?? 0) - (usedBy.get(b.id) ?? 0))[0];
			accept(resource, isResourceContainer(target) ? target.id : parents.get(target.id));
		}
	}
	return suggestions;
}

interface Box { width: number; height: number }
interface Laid {
	readonly box: Box;
	/** Each resource inside (and the item itself): its centre relative to the item's top-left corner. */
	readonly anchors: Map<string, { x: number; y: number }>;
	/** Positions of the direct children relative to the item's top-left corner. */
	readonly children: Map<string, { x: number; y: number }>;
}

/** The cell of one icon and its name. */
const cellWidth = (icon: number) => Math.max(LAYOUT.cellWidth, icon + 108);

/** A block that repeats takes the room of all its copies. The first one stands in the top left cell. */
function leafBox(resource: Resource, architecture: Architecture): Box {
	const icon = resourceIconSize(resource); const reach = copiesReach(resource, architecture, icon);
	return { width: cellWidth(icon) + reach.x, height: LAYOUT.iconTop + icon + LAYOUT.labelHeight + reach.y };
}

function categoryKey(resource: Resource): string {
	const type = typeOf(resource);
	return (isResourceContainer(resource) ? '0' : '1') + (getDef(type)?.category ?? 'zz') + ' ' + type + ' ' + (resourceTitle(resource));
}

/**
 * Arrange items with known sizes into dependency columns. `pairs` are between the items themselves;
 * `links` keep the resource-level ends so items line up with the exact resource they connect to.
 */
function arrangeItems(
	items: readonly { id: string; box: Box; key: string; anchors: Map<string, { x: number; y: number }> }[],
	links: readonly { from: string; fromAnchor: string; to: string; toAnchor: string }[],
): { positions: Map<string, { x: number; y: number }>; width: number; height: number } {
	const positions = new Map<string, { x: number; y: number }>();
	if (!items.length) { return { positions, width: 0, height: 0 }; }
	const byId = new Map(items.map(item => [item.id, item]));
	const succ = new Map<string, Set<string>>(items.map(item => [item.id, new Set()]));
	const pred = new Map<string, Set<string>>(items.map(item => [item.id, new Set()]));
	for (const link of links) {
		if (link.from === link.to || !byId.has(link.from) || !byId.has(link.to)) { continue; }
		succ.get(link.from)!.add(link.to); pred.get(link.to)!.add(link.from);
	}
	// Break cycles: depth-first in a stable natural-numeric order (`vm-2` before `vm-10`), dropping edges back into the current path.
	const order = [...items].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })).map(item => item.id);
	const state = new Map<string, 1 | 2>();
	const dropped = new Set<string>();
	const visit = (id: string) => {
		state.set(id, 1);
		for (const next of [...succ.get(id)!].sort()) {
			if (state.get(next) === 1) { dropped.add(id + '\u0000' + next); continue; }
			if (!state.has(next)) { visit(next); }
		}
		state.set(id, 2);
	};
	for (const id of order) { if (!state.has(id)) { visit(id); } }
	const forward = (a: string, b: string) => !dropped.has(a + '\u0000' + b);
	const connected = order.filter(id => succ.get(id)!.size || pred.get(id)!.size);
	const isolated = order.filter(id => !succ.get(id)!.size && !pred.get(id)!.size);
	// Longest-path ranks, then pull sources next to their first user so their lines stay short.
	const rank = new Map<string, number>();
	const rankOf = (id: string, path = new Set<string>()): number => {
		const known = rank.get(id); if (known !== undefined) { return known; }
		path.add(id);
		let value = 0;
		for (const before of pred.get(id)!) { if (forward(before, id) && !path.has(before)) { value = Math.max(value, rankOf(before, path) + 1); } }
		path.delete(id); rank.set(id, value); return value;
	};
	for (const id of connected) { rankOf(id); }
	for (const id of connected) {
		const before = [...pred.get(id)!].filter(other => forward(other, id));
		const after = [...succ.get(id)!].filter(other => forward(id, other)).map(other => rank.get(other)!);
		if (!before.length && after.length) { rank.set(id, Math.max(0, Math.min(...after) - 1)); }
	}
	const ranks: string[][] = [];
	for (const id of connected) { (ranks[rank.get(id)!] ??= []).push(id); }
	const layers = ranks.filter(layer => layer?.length);
	// Barycentre ordering, a few sweeps each way.
	const index = new Map<string, number>();
	const reindex = () => layers.forEach(layer => layer.forEach((id, position) => index.set(id, position)));
	reindex();
	const neighbours = (id: string) => [...succ.get(id)!, ...pred.get(id)!];
	for (let sweep = 0; sweep < 6; sweep++) {
		const sequence = sweep % 2 === 0 ? layers.slice(1) : layers.slice(0, -1).reverse();
		for (const layer of sequence) {
			const layerSet = new Set(layer);
			const score = new Map(layer.map(id => {
				const near = neighbours(id).filter(other => !layerSet.has(other)).map(other => index.get(other)!).filter(value => value !== undefined);
				return [id, near.length ? near.reduce((sum, value) => sum + value, 0) / near.length : index.get(id)!] as const;
			}));
			layer.sort((a, b) => score.get(a)! - score.get(b)! || index.get(a)! - index.get(b)!);
			layer.forEach((id, position) => index.set(id, position));
		}
	}
	// Columns wrap when they grow much taller than the group's preferred height.
	const box = (id: string) => byId.get(id)!.box;
	const area = items.reduce((sum, item) => sum + (item.box.width + LAYOUT.subColumnGap) * (item.box.height + LAYOUT.rowGap), 0);
	const tallest = Math.max(...items.map(item => item.box.height));
	const limit = Math.max(tallest, Math.sqrt(area / LAYOUT.aspect)) * 1.2;
	const wrap = (ids: readonly string[], keepAligned = false): string[][] => {
		// In multi-layer pipelines (e.g. 6 NIC -> VM -> Disk -> Attachment rows), wrapping a connected layer into
		// two sub-columns forces lines from sub-column 1 to cut straight across sub-column 2. Keep each connected
		// layer as one clean vertical column up to `parallelRowCap` rows.
		if (keepAligned && ids.length <= LAYOUT.parallelRowCap) { return ids.length ? [[...ids]] : [[]]; }
		const columns: string[][] = [[]]; let height = 0;
		for (const id of ids) {
			const column = columns[columns.length - 1];
			if (column.length && height + LAYOUT.rowGap + box(id).height > limit) { columns.push([id]); height = box(id).height; }
			else { column.push(id); height += (column.length > 1 ? LAYOUT.rowGap : 0) + box(id).height; }
		}
		return columns;
	};
	const alignMultiLayer = layers.length > 1;
	const columnWidth = (column: readonly string[]) => Math.max(...column.map(id => box(id).width));
	const columnHeight = (column: readonly string[]) => column.reduce((sum, id, position) => sum + box(id).height + (position ? LAYOUT.rowGap : 0), 0);
	const measure = (groups: readonly string[][]) => {
		const blocks = groups.map(group => wrap(group, alignMultiLayer));
		const width = blocks.reduce((sum, block, index) => sum + block.reduce((inner, column, position) => inner + columnWidth(column) + (position ? LAYOUT.subColumnGap : 0), 0) + (index ? LAYOUT.columnGap : 0), 0);
		return { width, height: Math.max(0, ...blocks.flat().map(columnHeight)) };
	};
	// A long chain of columns folds: neighbouring columns share a column, top to bottom, until the
	// group is no more than about twice as wide as it is tall. A short row is left as it is.
	let groups = layers.map(layer => [...layer]);
	while (groups.length > 1) {
		const now = measure(groups);
		if (now.width <= Math.max(LAYOUT.foldWidth, now.height * 2.2)) { break; }
		let best = -1; let bestScore = Infinity;
		for (let index = 0; index < groups.length - 1; index++) {
			const merged = [...groups.slice(0, index), [...groups[index], ...groups[index + 1]], ...groups.slice(index + 2)];
			const size = measure(merged);
			const score = Math.abs(Math.log(size.width / Math.max(1, size.height) / LAYOUT.aspect));
			if (score < bestScore) { best = index; bestScore = score; }
		}
		groups = [...groups.slice(0, best), [...groups[best], ...groups[best + 1]], ...groups.slice(best + 2)];
	}
	const blocks = groups.map(group => wrap(group, alignMultiLayer));
	// Place columns left to right. Each column is packed, then moved up or down so its items sit, on
	// average, level with what they connect to.
	const anchorY = (id: string, resourceId: string) => byId.get(id)!.anchors.get(resourceId)?.y ?? box(id).height / 2;
	const columnOf = new Map<string, number>();
	const columns: string[][] = blocks.flat();
	columns.forEach((column, position) => column.forEach(id => columnOf.set(id, position)));
	const desired = (id: string, placed: (other: string) => boolean): number | undefined => {
		const targets: number[] = [];
		for (const link of links) {
			if (link.from === id && link.to !== id && placed(link.to)) { targets.push(positions.get(link.to)!.y + anchorY(link.to, link.toAnchor) - anchorY(id, link.fromAnchor)); }
			else if (link.to === id && link.from !== id && placed(link.from)) { targets.push(positions.get(link.from)!.y + anchorY(link.from, link.fromAnchor) - anchorY(id, link.toAnchor)); }
		}
		return targets.length ? targets.reduce((sum, value) => sum + value, 0) / targets.length : undefined;
	};
	const stack = (column: string[], x: number, placed: (other: string) => boolean) => {
		const wanted = column.map((id, position) => ({ id, position, y: desired(id, placed) }));
		// Items with a target keep target order; the rest keep their ordering position between them.
		const withTarget = wanted.filter(item => item.y !== undefined).sort((a, b) => a.y! - b.y! || a.position - b.position);
		const sequence: typeof wanted = []; let next = 0;
		for (const item of wanted) { sequence.push(item.y === undefined ? item : withTarget[next++]); }
		const tops: number[] = []; let cursor = 0;
		for (const item of sequence) { tops.push(cursor); cursor += box(item.id).height + LAYOUT.rowGap; }
		const offsets = sequence.flatMap((item, index) => item.y === undefined ? [] : [item.y - tops[index]]);
		const shift = offsets.length ? Math.round(offsets.reduce((sum, value) => sum + value, 0) / offsets.length) : 0;
		sequence.forEach((item, index) => positions.set(item.id, { x, y: tops[index] + shift }));
		column.splice(0, column.length, ...sequence.map(item => item.id));
	};
	const xs: number[] = []; let x = 0;
	for (const block of blocks) {
		for (const [position, column] of block.entries()) {
			xs.push(x);
			x += columnWidth(column) + (position === block.length - 1 ? LAYOUT.columnGap : LAYOUT.subColumnGap);
		}
	}
	// First pass left to right against placed columns, then passes against all other columns.
	columns.forEach((column, position) => stack(column, xs[position], other => positions.has(other) && columnOf.get(other)! < position));
	for (let pass = 0; pass < 3; pass++) {
		columns.forEach((column, position) => stack(column, xs[position], other => positions.has(other) && columnOf.get(other) !== position));
	}
	// Centre narrow items in their column.
	columns.forEach((column, position) => {
		const width = columnWidth(column);
		for (const id of column) { if (box(id).width < width) { positions.get(id)!.x = xs[position] + Math.round((width - box(id).width) / 2); } }
	});
	if (positions.size) {
		const minY = Math.min(...[...positions.values()].map(position => position.y));
		for (const position of positions.values()) { position.y -= minY; }
	}
	// Unconnected items go below a wide group and beside a tall one, in tidy rows or columns.
	if (isolated.length) {
		const connectedWidth = positions.size ? Math.max(...[...positions.entries()].map(([id, at]) => at.x + box(id).width)) : 0;
		const connectedHeight = positions.size ? Math.max(...[...positions.entries()].map(([id, at]) => at.y + box(id).height)) : 0;
		const below = positions.size > 0 && connectedWidth >= connectedHeight * LAYOUT.aspect;
		if (below) {
			const rowWidth = Math.max(connectedWidth, columnWidth(isolated));
			let cursorX = 0; let cursorY = connectedHeight + LAYOUT.columnGap / 2; let rowHeight = 0;
			for (const id of isolated) {
				if (cursorX > 0 && cursorX + box(id).width > rowWidth) { cursorX = 0; cursorY += rowHeight + LAYOUT.rowGap; rowHeight = 0; }
				positions.set(id, { x: cursorX, y: cursorY });
				cursorX += box(id).width + LAYOUT.subColumnGap; rowHeight = Math.max(rowHeight, box(id).height);
			}
		} else {
			let cursorX = positions.size ? connectedWidth + LAYOUT.columnGap : 0;
			for (const column of wrap(isolated)) {
				let cursorY = 0; const width = columnWidth(column);
				for (const id of column) { positions.set(id, { x: cursorX + Math.round((width - box(id).width) / 2), y: cursorY }); cursorY += box(id).height + LAYOUT.rowGap; }
				cursorX += width + LAYOUT.subColumnGap;
			}
		}
	}
	const width = Math.max(...items.map(item => positions.get(item.id)!.x + item.box.width));
	const height = Math.max(...items.map(item => positions.get(item.id)!.y + item.box.height));
	return { positions, width, height };
}

/**
 * Places for a few elements that stand in the same container, by what uses what. Each keeps its size, and a container
 * keeps its contents as they are. The group stays where its top left corner was.
 */
export function arrangeTogether(architecture: Architecture, ids: readonly string[], pairs: readonly LayoutPair[] = layoutPairs(architecture)): Map<string, { x: number; y: number }> {
	const members = architecture.resources.filter(resource => ids.includes(resource.id));
	const box = (resource: Resource): Box => {
		if (!isResourceContainer(resource)) { return leafBox(resource, architecture); }
		const drawn = drawnDimensions(architecture, resource, 'visual');
		return isIconContainer(resource) ? { width: cellWidth(drawn.width), height: LAYOUT.iconTop + drawn.height + LAYOUT.labelHeight } : drawn;
	};
	/** From the corner of a cell to the icon in it. A box fills its cell. */
	const inset = (resource: Resource) => {
		if (isResourceContainer(resource) && !isIconContainer(resource)) { return { x: 0, y: 0 }; }
		const icon = isResourceContainer(resource) ? drawnDimensions(architecture, resource, 'visual').width : resourceIconSize(resource);
		return { x: Math.round((cellWidth(icon) - icon) / 2), y: LAYOUT.iconTop };
	};
	const owner = new Map<string, string>(); const chosen = new Set(ids); const boxes = new Map(members.map(member => [member.id, box(member)]));
	const anchors = new Map<string, Map<string, { x: number; y: number }>>(members.map(member => { const size = boxes.get(member.id)!; return [member.id, new Map([[member.id, { x: size.width / 2, y: size.height / 2 }]])]; }));
	for (const resource of architecture.resources) {
		const top = chosen.has(resource.id) ? resource : visualAncestors(architecture, resource).find(parent => chosen.has(parent.id)); if (!top) { continue; }
		owner.set(resource.id, top.id); if (top === resource) { continue; }
		const icon = resourceIconSize(resource) / 2; const from = top.positions.visual; const at = resource.positions.visual;
		anchors.get(top.id)?.set(resource.id, { x: at.x - from.x + icon, y: at.y - from.y + icon });
	}
	const orderedPairs = withCompanionOrder(architecture, pairs);
	const links = orderedPairs.flatMap(([before, after]) => { const from = owner.get(before); const to = owner.get(after); return from && to && from !== to ? [{ from, fromAnchor: before, to, toAnchor: after }] : []; });
	const { positions } = arrangeItems(members.map(member => ({ id: member.id, box: boxes.get(member.id)!, key: categoryKey(member), anchors: anchors.get(member.id)! })), links);
	const corner = (axis: 'x' | 'y') => Math.min(...members.map(member => member.positions.visual[axis] - inset(member)[axis]));
	const origin = { x: corner('x'), y: corner('y') };
	return new Map(members.map(member => { const at = positions.get(member.id)!; const by = inset(member); return [member.id, { x: Math.round(origin.x + at.x + by.x), y: Math.round(origin.y + at.y + by.y) }]; }));
}

export interface ArrangeOptions {
	/** Top-left corner for the arranged diagram. Default: where the resources start now, or 60,60. */
	readonly origin?: { x: number; y: number };
	/** Also move resources into the subnets and containers they attach to (`'attachments'` refines only data disks & attachments). */
	readonly refineContainers?: boolean | 'attachments';
	/** Dependencies to arrange by. Default: from the architecture's lines and references. */
	readonly pairs?: readonly LayoutPair[];
}

/**
 * Lay out every resource on the canvas: containers sized to their contents, contents in dependency
 * columns. Locked resources keep their place and their containers are not rearranged.
 */
export function arrangeArchitecture(architecture: Architecture, options: ArrangeOptions = {}): Architecture {
	if (!architecture.resources.length) { return architecture; }
	const pairs = options.pairs ?? layoutPairs(architecture);
	let resources = architecture.resources;
	if (options.refineContainers) {
		const suggestions = suggestVisualContainers(architecture, pairs, undefined, options.refineContainers === 'attachments');
		if (suggestions.size) { resources = resources.map(resource => suggestions.has(resource.id) ? { ...resource, visualParentId: suggestions.get(resource.id)! } : resource); }
	}
	const current: Architecture = { ...architecture, resources };
	// Visual parent of each resource, as Design mode draws it (same provider, a container).
	const parentOf = new Map<string, string | undefined>(resources.map(resource => [resource.id, visualAncestors(current, resource)[0]?.id]));
	const children = new Map<string | undefined, Resource[]>();
	for (const resource of resources) { const parent = parentOf.get(resource.id); const list = children.get(parent); if (list) { list.push(resource); } else { children.set(parent, [resource]); } }
	const pinned = (resource: Resource): boolean => !!resource.canvasLocked || (children.get(resource.id) ?? []).some(pinned);
	// The child of `container` (or a top-level resource) that holds `id`.
	const holder = (id: string, container: string | undefined): string | undefined => {
		let at: string | undefined = id; const seen = new Set<string>();
		while (at && !seen.has(at)) { seen.add(at); const parent = parentOf.get(at); if (parent === container) { return at; } at = parent; }
		return undefined;
	};
	const laid = new Map<string, Laid>();
	const layout = (resource: Resource): Laid => {
		const known = laid.get(resource.id); if (known) { return known; }
		if (!isResourceContainer(resource)) {
			const box = leafBox(resource, architecture); const icon = resourceIconSize(resource);
			const result: Laid = { box, anchors: new Map([[resource.id, { x: cellWidth(icon) / 2, y: LAYOUT.iconTop + icon / 2 }]]), children: new Map() };
			laid.set(resource.id, result); return result;
		}
		const inside = children.get(resource.id) ?? [];
		if (!inside.length) {
			const box = { width: Math.max(LAYOUT.emptyWidth, resource.containerSize?.width ?? 0), height: Math.max(LAYOUT.emptyHeight, resource.containerSize?.height ?? 0) };
			const result: Laid = { box, anchors: new Map([[resource.id, { x: box.width / 2, y: box.height / 2 }]]), children: new Map() };
			laid.set(resource.id, result); return result;
		}
		const group = arrangeGroup(inside, resource.id);
		const box = { width: Math.max(LAYOUT.minContainerWidth, group.width + LAYOUT.padX * 2), height: group.height + LAYOUT.padTop + LAYOUT.padBottom };
		const offsetX = Math.round((box.width - group.width) / 2);
		const anchors = new Map<string, { x: number; y: number }>([[resource.id, { x: box.width / 2, y: box.height / 2 }]]);
		const placed = new Map<string, { x: number; y: number }>();
		for (const child of inside) {
			const at = group.positions.get(child.id)!; const local = { x: at.x + offsetX, y: at.y + LAYOUT.padTop };
			placed.set(child.id, local);
			for (const [id, anchor] of laid.get(child.id)!.anchors) { anchors.set(id, { x: local.x + anchor.x, y: local.y + anchor.y }); }
		}
		const result: Laid = { box, anchors, children: placed };
		laid.set(resource.id, result); return result;
	};
	// A pair links two different children of exactly one container: the lowest container holding both
	// (above it both sit in the same child). Grouping once replaces a scan of every pair per container.
	type Link = { from: string; fromAnchor: string; to: string; toAnchor: string };
	const linksIn = new Map<string | undefined, Link[]>();
	const strictAncestors = (id: string): string[] => { const out: string[] = []; const seen = new Set([id]); let at = parentOf.get(id); while (at && !seen.has(at)) { seen.add(at); out.push(at); at = parentOf.get(at); } return out; };
	const orderedPairs = withCompanionOrder(current, pairs);
	for (const [before, after] of orderedPairs) {
		const upper = new Set(strictAncestors(after));
		const container = strictAncestors(before).find(id => upper.has(id));
		const from = holder(before, container); const to = holder(after, container);
		if (from && to && from !== to) { const list = linksIn.get(container); if (list) { list.push({ from, fromAnchor: before, to, toAnchor: after }); } else { linksIn.set(container, [{ from, fromAnchor: before, to, toAnchor: after }]); } }
	}
	const arrangeGroup = (members: readonly Resource[], container: string | undefined) => {
		const items = members.map(member => { const result = layout(member); return { id: member.id, box: result.box, key: categoryKey(member), anchors: result.anchors }; });
		return arrangeItems(items, linksIn.get(container) ?? []);
	};
	const roots = (children.get(undefined) ?? []).filter(resource => !pinned(resource));
	const group = arrangeGroup(roots, undefined);
	const loose = resources.filter(resource => !parentOf.get(resource.id));
	const origin = options.origin ?? (loose.length ? { x: Math.min(...loose.map(resource => resource.positions.visual.x)), y: Math.min(...loose.map(resource => resource.positions.visual.y)) } : { x: 60, y: 60 });
	const next = new Map<string, Resource>();
	const place = (resource: Resource, x: number, y: number) => {
		const result = laid.get(resource.id)!;
		const icon = isResourceContainer(resource) ? 0 : resourceIconSize(resource);
		const position = isResourceContainer(resource) ? { x, y } : { x: x + Math.round((cellWidth(icon) - icon) / 2), y: y + LAYOUT.iconTop };
		const updated: Resource = { ...resource, positions: { visual: { ...position }, technical: { ...position } }, ...(isResourceContainer(resource) ? { containerSize: { ...result.box } } : {}) };
		next.set(resource.id, updated);
		for (const child of children.get(resource.id) ?? []) {
			const local = result.children.get(child.id);
			if (local) { place(child, x + local.x, y + local.y); }
		}
	};
	for (const root of roots) { const at = group.positions.get(root.id)!; place(root, Math.round(origin.x + at.x), Math.round(origin.y + at.y)); }
	return { ...architecture, resources: resources.map(resource => next.get(resource.id) ?? resource) };
}
