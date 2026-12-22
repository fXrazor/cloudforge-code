/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What someone drew on an architecture that Terraform does not record: drawings, lines, groups,
// layer order and dependency-line styles. Saved whole in the host view state so it is all still
// there when the architecture is closed and opened again.
// Zero React/DOM imports; tested directly in Node.

import { restoreDrawingItems } from './drawingItems.ts';
import { parseSavedViews } from './savedViews.ts';
import type { Architecture, DependencyStyle, DesignConnection } from './model.ts';

export type Board = Pick<Architecture, 'items' | 'connections' | 'groups' | 'layerOrder' | 'dependencyStyles' | 'views'>;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isPoint = (value: unknown) => isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

/** The board as plain data, or undefined when nothing was drawn. */
export function serializeBoard(architecture: Architecture): Board | undefined {
	const { items, connections, groups, layerOrder, dependencyStyles, views } = architecture;
	if (!items.length && !connections.length && !groups?.length && !layerOrder?.length && !dependencyStyles && !views?.length) {
		return undefined;
	}
	return structuredClone({
		items, connections,
		...(groups?.length ? { groups } : {}),
		...(layerOrder?.length ? { layerOrder } : {}),
		...(dependencyStyles ? { dependencyStyles } : {}),
		...(views?.length ? { views } : {}),
	});
}

function isConnection(value: unknown): value is DesignConnection {
	const isEndpoint = (end: unknown) => isRecord(end) && (end.kind === 'element' ? typeof end.elementId === 'string' : isPoint(end.position));
	return isRecord(value) && typeof value.id === 'string' && !!value.id && isEndpoint(value.source) && isEndpoint(value.target)
		&& (value.waypoint === undefined || isPoint(value.waypoint))
		&& (value.points === undefined || Array.isArray(value.points) && value.points.every(isPoint));
}

/**
 * Reads a saved board. `resolve` follows a saved resource id to the id that resource has now;
 * anything attached to a resource that is gone is dropped by the caller's own pruning.
 */
export function restoreBoard(value: unknown, resolve: (id: string) => string | undefined, resourceIds: ReadonlySet<string>): Board | undefined {
	if (!isRecord(value) || !Array.isArray(value.items) || !Array.isArray(value.connections)) {
		return undefined;
	}
	const items = restoreDrawingItems({ annotations: value.items }, resolve, resourceIds);
	const drawn = new Set(items.map(item => item.id));
	const follow = (id: string) => drawn.has(id) ? id : resolve(id) ?? id;
	const followPair = (id: string, separator: string) => id.split(separator).map(follow).join(separator);
	const connections = value.connections.filter(isConnection).map(saved => {
		const connection = structuredClone(saved);
		if (connection.id.includes('->')) { connection.id = followPair(connection.id, '->'); }
		for (const end of ['source', 'target'] as const) {
			const endpoint = connection[end];
			if (endpoint.kind === 'element') { connection[end] = { ...endpoint, elementId: follow(endpoint.elementId) }; }
		}
		return connection;
	});
	const groups = (Array.isArray(value.groups) ? value.groups : []).flatMap(group => isRecord(group) && typeof group.id === 'string' && typeof group.label === 'string' && Array.isArray(group.members)
		? [{ id: group.id, label: group.label, members: group.members.filter((id): id is string => typeof id === 'string').map(follow) }] : []);
	const layerOrder = (Array.isArray(value.layerOrder) ? value.layerOrder : []).filter((id): id is string => typeof id === 'string').map(follow);
	const dependencyStyles: Record<string, DependencyStyle> = {};
	for (const [key, style] of Object.entries(isRecord(value.dependencyStyles) ? value.dependencyStyles : {})) {
		if (isRecord(style)) {
			dependencyStyles[key.startsWith('dependency:') ? 'dependency:' + followPair(key.slice(11), ':') : key] = { ...style };
		}
	}
	const views = parseSavedViews(value.views, follow);
	return {
		items, connections,
		...(groups.length ? { groups } : {}),
		...(layerOrder.length ? { layerOrder } : {}),
		...(Object.keys(dependencyStyles).length ? { dependencyStyles } : {}),
		...(views ? { views } : {}),
	};
}
