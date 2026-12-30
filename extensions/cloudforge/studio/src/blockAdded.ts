/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Detects genuinely newly added blocks (ignoring host rekeys, undo and redo) and formats
// plain-word confirmation messages for the toast and screen reader.

import { resourceDefinition } from './fixture.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';
import { shapeDefinitions } from './shapes.ts';

/** True when the user asked Windows or the browser to reduce motion. */
export function isReducedMotion(): boolean {
	return typeof window !== 'undefined'
		&& typeof window.matchMedia === 'function'
		&& window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * IDs of resources and drawings present in `after` that were not in `before`.
 * Resources are matched by both id and Terraform address, so a host refresh that renumbers
 * nodes (PR 137) never triggers a false add animation or jump.
 */
export function detectAddedIds(before: Architecture, after: Architecture): string[] {
	const priorIds = new Set<string>();
	const priorAddresses = new Set<string>();
	for (const resource of before.resources) {
		priorIds.add(resource.id);
		priorAddresses.add(resourceIdentity(resource));
	}
	for (const item of before.items) {
		priorIds.add(item.id);
	}
	const added: string[] = [];
	for (const resource of after.resources) {
		if (!priorIds.has(resource.id) && !priorAddresses.has(resourceIdentity(resource))) {
			added.push(resource.id);
		}
	}
	for (const item of after.items) {
		if (!priorIds.has(item.id)) {
			added.push(item.id);
		}
	}
	return added;
}

function boardItemLabel(item: BoardItem): string {
	if (item.card) { return 'Page card'; }
	if (item.kanban) { return 'Board'; }
	if (item.table) { return 'Table'; }
	if (item.mind) { return 'Mind map node'; }
	if (item.block) { return item.text.trim() || 'Block'; }
	if (item.kind === 'note') { return 'Sticky note'; }
	if (item.kind === 'text') { return 'Text'; }
	if (item.kind === 'frame') { return item.slide ? 'Slide' : 'Frame'; }
	if (item.kind === 'icon') { return item.text.trim() || 'Icon'; }
	if (item.kind === 'ink') { return 'Drawing'; }
	if (item.kind === 'shape') {
		return shapeDefinitions.find(def => def.id === item.shape)?.label ?? 'Shape';
	}
	return 'Block';
}

function parentContainerText(architecture: Architecture, resource: Resource): string | undefined {
	const containerId = resource.visualParentId ?? resource.parentId;
	if (!containerId) { return undefined; }
	const parent = architecture.resources.find(item => item.id === containerId);
	if (!parent) { return undefined; }
	const parentLabel = resourceDefinition(parent).label;
	const parentName = resourceTitle(parent, architecture);
	return parentName && parentName.toLowerCase() !== parentLabel.toLowerCase()
		? `${parentLabel} ${parentName}`
		: parentLabel;
}

function parentFrameText(architecture: Architecture, id: string): string | undefined {
	const frame = architecture.items.find(item => item.kind === 'frame' && item.members.includes(id));
	if (!frame) { return undefined; }
	return frame.text.trim() ? `frame ${frame.text.trim()}` : 'frame';
}

/**
 * Plain-word confirmation for what was added and where:
 * - 1 resource in a container: "Subnet added to Virtual network main"
 * - 1 resource on the canvas: "Storage account added"
 * - Many at once: "6 blocks added"
 */
export function addedSummary(architecture: Architecture, addedIds: readonly string[], actor?: string): string {
	if (!addedIds.length) { return ''; }
	const by = actor ? ` by ${actor}` : '';
	if (addedIds.length > 1) {
		return `${addedIds.length} blocks added${by}`;
	}
	const id = addedIds[0];
	const resource = architecture.resources.find(item => item.id === id);
	if (resource) {
		const label = resourceDefinition(resource).label;
		const where = parentContainerText(architecture, resource) ?? parentFrameText(architecture, id);
		return where ? `${label} added to ${where}${by}` : `${label} added${by}`;
	}
	const item = architecture.items.find(entry => entry.id === id);
	if (item) {
		const label = boardItemLabel(item);
		const where = parentFrameText(architecture, id);
		return where ? `${label} added to ${where}${by}` : `${label} added${by}`;
	}
	return `Block added${by}`;
}
