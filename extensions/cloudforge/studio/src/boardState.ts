/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, DesignConnection } from './model.ts';
import type { HostBoardResource, HostBoardState, HostNodeSummary } from './webviewBridge.ts';
import { nodeAddress, rekeyArchitecture } from './resourceIdentity.ts';

/**
 * What an architecture shows that Terraform cannot hold: drawings (notes, shapes, text, pen strokes,
 * icons, frames), connectors drawn between elements, the styling of derived lines, groups, layer order,
 * resized containers, display labels and canvas detachment. It is saved with the view state so a
 * reopened canvas shows it again. Resource ids inside it are the ids of that view state; the
 * `addresses` saved beside it say which Terraform block each id was.
 */

/** The host stores at most this much per architecture (JSON characters); it matches the host cap. */
export const MAX_BOARD_CHARS = 768 * 1024;
const MAX_BOARD_RESOURCES = 2048;

const SERVICE_DEFAULT_KEYS = new Set(['id', 'origin', 'source', 'target']);

/** A derived connector only needs saving once the user has styled it; its default label is its edge kind. */
function styledServiceConnection(connection: DesignConnection): boolean {
	const defaultLabel = connection.origin?.edgeKind && connection.origin.edgeKind !== 'reference' ? connection.origin.edgeKind : undefined;
	return Object.entries(connection).some(([key, value]) => value !== undefined && !SERVICE_DEFAULT_KEYS.has(key) && !(key === 'label' && value === defaultLabel));
}

export function serialiseBoard(architecture: Architecture): HostBoardState | undefined {
	const connections = architecture.connections.filter(connection => connection.origin?.kind !== 'service' || styledServiceConnection(connection));
	const resources: Record<string, HostBoardResource> = {};
	for (const resource of architecture.resources.slice(0, MAX_BOARD_RESOURCES)) {
		const entry: HostBoardResource = {
			...(resource.containerSize ? { containerSize: { width: Math.round(resource.containerSize.width), height: Math.round(resource.containerSize.height) } } : {}),
			...(resource.label ? { label: resource.label } : {}),
			...(resource.visualParentId !== undefined ? { visualParentId: resource.visualParentId } : {}),
			...(resource.canvasLocked ? { canvasLocked: true } : {}),
		};
		if (Object.keys(entry).length) { resources[resource.id] = entry; }
	}
	const groups = (architecture.groups ?? []).filter(group => group.members.length > 1);
	const styles = architecture.dependencyStyles && Object.keys(architecture.dependencyStyles).length ? architecture.dependencyStyles : undefined;
	const board: HostBoardState = {
		items: architecture.items,
		connections,
		...(groups.length ? { groups } : {}),
		...(architecture.layerOrder?.length ? { layerOrder: architecture.layerOrder } : {}),
		...(styles ? { dependencyStyles: styles } : {}),
		...(Object.keys(resources).length ? { resources } : {}),
	};
	return board.items.length || board.connections.length || Object.keys(board).length > 2 ? board : undefined;
}

/** JSON size of a board as the host will measure it. */
export function boardSize(board: HostBoardState | undefined): number {
	return board ? JSON.stringify(board).length : 0;
}

/**
 * Saved view-state id → current node id. An id whose Terraform address the snapshot still has follows
 * that address; an id whose address is gone maps to undefined, so its drawing links are dropped rather
 * than attached to whichever block now has the old id. Without saved addresses ids are taken as they are.
 */
export function boardIdResolver(nodes: readonly Pick<HostNodeSummary, 'id' | 'kind' | 'resourceType' | 'name'>[], addresses: Readonly<Record<string, string>> | undefined): (id: string) => string | undefined {
	if (!addresses) { return id => id; }
	const byAddress = new Map<string, string>();
	for (const node of nodes) {
		const address = nodeAddress(node);
		if (address && !byAddress.has(address)) { byAddress.set(address, node.id); }
	}
	return id => Object.hasOwn(addresses, id) ? byAddress.get(addresses[id]) : id;
}

/**
 * The saved board as an architecture with no resources, renamed to the snapshot's ids, for the
 * projection to carry like a previous canvas. Links to resources that no longer exist are pruned there.
 */
export function boardArchitecture(board: HostBoardState, resolve: (id: string) => string | undefined): Pick<Architecture, 'items' | 'connections' | 'groups' | 'layerOrder' | 'dependencyStyles'> {
	const referenced = new Set<string>();
	for (const item of board.items) { item.members.forEach(id => referenced.add(id)); }
	for (const connection of board.connections) {
		if (connection.source.kind === 'element') { referenced.add(connection.source.elementId); }
		if (connection.target.kind === 'element') { referenced.add(connection.target.elementId); }
		const parts = connection.id.split('->');
		if (parts.length === 2) { parts.forEach(id => referenced.add(id)); }
	}
	for (const group of board.groups ?? []) { group.members.forEach(id => referenced.add(id)); }
	for (const id of board.layerOrder ?? []) { referenced.add(id); }
	for (const key of Object.keys(board.dependencyStyles ?? {})) {
		const parts = key.split(':');
		if (parts.length === 3 && parts[0] === 'dependency') { referenced.add(parts[1]); referenced.add(parts[2]); }
	}
	const itemIds = new Set(board.items.map(item => item.id));
	const map = new Map<string, string>();
	for (const id of referenced) {
		if (itemIds.has(id)) { continue; }
		const current = resolve(id);
		// A resource that is gone gets an id nothing has, so endpoint and member checks drop it.
		const target = current ?? id + '~removed';
		if (target !== id) { map.set(id, target); }
	}
	const architecture: Architecture = {
		name: '',
		resources: [],
		items: structuredClone([...board.items]),
		connections: structuredClone([...board.connections]),
		...(board.groups ? { groups: structuredClone(board.groups.map(group => ({ ...group, members: [...group.members] }))) } : {}),
		...(board.layerOrder ? { layerOrder: [...board.layerOrder] } : {}),
		...(board.dependencyStyles ? { dependencyStyles: structuredClone({ ...board.dependencyStyles }) } : {}),
	};
	const rekeyed = rekeyArchitecture(architecture, map);
	return { items: rekeyed.items, connections: rekeyed.connections, groups: rekeyed.groups, layerOrder: rekeyed.layerOrder, dependencyStyles: rekeyed.dependencyStyles };
}
