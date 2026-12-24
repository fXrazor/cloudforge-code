/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { sceneOrder } from './canvasOperations.ts';
import { blocks } from './blocks.ts';
import { isResourceContainer } from './resourceHierarchy.ts';
import type { Architecture, Position } from './model.ts';
import { resourceTitle } from './resourceNaming.ts';

export type HitBox = { x: number; y: number; width: number; height: number };

/** Everything under a point, topmost first. `boxes` holds what is drawn now, in canvas coordinates. */
export function elementsAt(architecture: Architecture, boxes: ReadonlyMap<string, HitBox>, point: Position): string[] {
	return sceneOrder(architecture).filter(id => {
		const box = boxes.get(id);
		return !!box && point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
	}).reverse();
}

/** The innermost container or frame drawn as a box; one shown as an icon only has no inside to click. */
export function boxAt(architecture: Architecture, under: readonly string[]): string | undefined {
	const boxes = new Set([...architecture.resources.filter(isResourceContainer), ...architecture.items.filter(item => item.kind === 'frame')].filter(item => item.containerStyle !== 'icon').map(item => item.id));
	return under.find(id => boxes.has(id));
}

/** What Alt+click picks: the element below the selected one, starting again at the top after the last. */
export function nextBeneath(under: readonly string[], selectedId: string | undefined): string | undefined {
	const at = selectedId === undefined ? -1 : under.indexOf(selectedId);
	return at < 0 ? under[1] ?? under[0] : under[(at + 1) % under.length];
}

const kindNames = { note: 'Sticky note', frame: 'Frame', shape: 'Shape', ink: 'Pen drawing', icon: 'Icon', text: 'Text' } as const;
/** Name and kind for a list the person picks from. */
export function elementTitle(architecture: Architecture, id: string): { name: string; kind: string } {
	const resource = architecture.resources.find(item => item.id === id);
	if (resource) { return { name: resourceTitle(resource, architecture), kind: isResourceContainer(resource) ? 'Container' : 'Resource' }; }
	const item = architecture.items.find(entry => entry.id === id);
	const kind = !item ? '' : item.block ? blocks[item.block].label : item.kind === 'frame' && item.slide ? 'Slide' : kindNames[item.kind];
	const text = item?.text.replace(/\s+/g, ' ').trim() ?? '';
	return { name: text.length > 40 ? text.slice(0, 39) + '…' : text || kind, kind };
}
