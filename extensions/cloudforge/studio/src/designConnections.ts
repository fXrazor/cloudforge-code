/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, DesignMode } from './model.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { drawnDimensions, isIconContainer, isResourceContainer } from './resourceHierarchy.ts';
import { elementEndpoint, endpointElementId, endpointExists, endpointKey, normaliseEndpoint, type DesignEndpoint } from './connectionEndpoints.ts';
import { floatingAnchors, type ElementBox } from './connectionGeometry.ts';
import { isFloating } from './designEdgePresentation.ts';
import type { DesignConnection } from './model.ts';
import type { Position as SidePosition } from '@xyflow/react';
import { resourceTitle } from './resourceNaming.ts';

export function connectableElements(architecture: Architecture) {
	return [
		...architecture.resources.map(resource => ({ id: resource.id, label: resourceTitle(resource, architecture), kind: 'resource' })),
		...architecture.items.filter(item => item.kind !== 'frame').map(item => ({ id: item.id, label: item.text || 'Untitled ' + item.kind, kind: item.kind }))
	];
}

export function canConnect(architecture: Architecture, source: string, target: string) {
	return canConnectEndpoints(architecture, elementEndpoint(source), elementEndpoint(target));
}

export function canConnectEndpoints(architecture: Architecture, source: DesignEndpoint, target: DesignEndpoint, ignoredId?: string): boolean {
	const ids = new Set(connectableElements(architecture).map(element => element.id));
	if (!endpointExists(source, ids) || !endpointExists(target, ids)) { return false; }
	const sourceId = endpointElementId(source); const targetId = endpointElementId(target);
	if (sourceId && sourceId === targetId) { return false; }
	if (source.kind === 'point' && target.kind === 'point' && source.position.x === target.position.x && source.position.y === target.position.y) { return false; }
	return !architecture.connections.some(link => link.id !== ignoredId && endpointKey(link.source, 'source') === endpointKey(source, 'source') && endpointKey(link.target, 'target') === endpointKey(target, 'target'));
}

/** World-space ports and loose endpoints share screen/export geometry. */
export function connectionAnchor(architecture: Architecture, endpoint: DesignEndpoint | string, side: 'source' | 'target', mode: DesignMode) {
	const value = normaliseEndpoint(endpoint);
	if (!value) { return undefined; }
	if (value.kind === 'point') { return value.position; }
	const id = value.elementId;
	const port = value.port ?? (side === 'source' ? 'output' : 'input'); const right = port === 'output';
	const resource = architecture.resources.find(resource => resource.id === id);
	if (resource) {
		const container = isResourceContainer(resource); const box = container ? drawnDimensions(architecture, resource, mode) : undefined;
		const size = box ? box.width : mode === 'visual' ? resourceIconSize(resource) : 244; const height = box ? box.height : mode === 'visual' ? resourceIconSize(resource) : 200;
		const origin = resource.positions[mode];
		if (value.anchor) { return { x: Math.round((origin.x + size * value.anchor.x) * 10) / 10, y: Math.round((origin.y + height * value.anchor.y) * 10) / 10 }; }
		if (port === 'top' || port === 'bottom') { return { x: origin.x + size / 2, y: origin.y + (port === 'bottom' ? height : 0) }; }
		return { x: origin.x + (right ? size : 0), y: origin.y + (isIconContainer(resource, mode) ? height / 2 : container ? 22 : mode === 'visual' ? size / 2 : 100) };
	}
	const item = architecture.items.find(item => item.id === id && item.kind !== 'frame');
	if (!item) { return undefined; }
	const angle = (item.rotation ?? 0) * Math.PI / 180; const centre = { x: item.positions[mode].x + item.width / 2, y: item.positions[mode].y + item.height / 2 };
	if (value.anchor) {
		const lx = (value.anchor.x - 0.5) * item.width; const ly = (value.anchor.y - 0.5) * item.height;
		return { x: Math.round((centre.x + lx * Math.cos(angle) - ly * Math.sin(angle)) * 10) / 10, y: Math.round((centre.y + lx * Math.sin(angle) + ly * Math.cos(angle)) * 10) / 10 };
	}
	if (port === 'top' || port === 'bottom') { const radius = (port === 'bottom' ? 1 : -1) * item.height / 2; return { x: centre.x - radius * Math.sin(angle), y: centre.y + radius * Math.cos(angle) }; }
	const radius = (right ? 1 : -1) * item.width / 2;
	return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) };
}

/** The world-space box an element occupies on the design canvas (a resource icon includes its caption). */
export function elementBox(architecture: Architecture, id: string, mode: DesignMode): ElementBox | undefined {
	const resource = architecture.resources.find(item => item.id === id);
	if (resource) {
		const origin = resource.positions[mode];
		if (isResourceContainer(resource)) { return { ...origin, ...drawnDimensions(architecture, resource, mode) }; }
		const size = mode === 'visual' ? resourceIconSize(resource) : 244;
		return { x: origin.x, y: origin.y, width: size, height: mode === 'visual' ? size + 40 : 200 };
	}
	const item = architecture.items.find(entry => entry.id === id && entry.kind !== 'frame');
	return item ? { ...item.positions[mode], width: item.width, height: item.height } : undefined;
}

/** Both ends of a connection, floating ones resolved against the other element as on screen. */
export function connectionEnds(architecture: Architecture, connection: DesignConnection, mode: DesignMode): { source: { x: number; y: number }; target: { x: number; y: number }; sides?: { source: SidePosition; target: SidePosition } } | undefined {
	if (isFloating(connection)) {
		const a = elementBox(architecture, endpointElementId(connection.source)!, mode); const b = elementBox(architecture, endpointElementId(connection.target)!, mode);
		if (a && b) { const f = floatingAnchors(a, b); return { source: { x: f.sourceX, y: f.sourceY }, target: { x: f.targetX, y: f.targetY }, sides: { source: f.sourcePosition, target: f.targetPosition } }; }
	}
	const source = connectionAnchor(architecture, connection.source, 'source', mode); const target = connectionAnchor(architecture, connection.target, 'target', mode);
	return source && target ? { source, target } : undefined;
}
