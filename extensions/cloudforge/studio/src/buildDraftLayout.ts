/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Architecture } from './model.ts';
import { guidedProjection, type PreviewBox, type PreviewLine, type ProposedNode } from './guidedProjection.ts';
import { drawnDimensions, visualParentId } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';

export interface DraftNode { readonly address: string; readonly dependsOn: readonly string[]; readonly copies?: number }
export interface DraftDrawing { readonly boxes: readonly (PreviewBox & { readonly isNew: boolean; readonly copies?: number })[]; /** Boxes on the canvas that get larger to hold what is new. */ readonly grown: readonly PreviewBox[]; readonly lines: readonly (PreviewLine & { readonly from: PreviewBox; readonly to: PreviewBox })[] }

/** Above this, only what the design is connected to counts for the layout, so that it stays quick while it grows. */
const MANY = 300;

/** Where the blocks of an unfinished design go: the places the canvas will give them once it is applied. */
export function draftDrawing(draft: readonly DraftNode[], current: Architecture): DraftDrawing {
	const byId = new Map(current.resources.map(resource => [resource.id, resource]));
	const identity = new Map(current.resources.map(resource => [resource.id, resourceIdentity(resource)]));
	const parentOf = (id: string) => { const parent = visualParentId(byId.get(id)!); return parent && byId.has(parent) ? parent : undefined; };
	const here = new Set(identity.values());
	let shown = current.resources.map(resource => resource.id);
	if (shown.length > MANY) {
		const wanted = new Set(draft.flatMap(node => [node.address, ...node.dependsOn]));
		const keep = new Set<string>();
		for (const id of shown) {
			if (!wanted.has(identity.get(id)!)) { continue; }
			for (let at: string | undefined = id; at && !keep.has(at); at = parentOf(at)) { keep.add(at); }
		}
		shown = [...keep];
	}
	const existing: ProposedNode[] = shown.map(id => { const parent = parentOf(id); return { address: identity.get(id)!, change: 'Existing', dependsOn: parent ? [identity.get(parent)!] : [] }; });
	const fresh = draft.filter(node => !here.has(node.address)).map(node => ({ ...node, change: 'Added' }));
	const { boxes, lines } = guidedProjection([...existing, ...fresh], current);
	const added = new Set(fresh.map(node => node.address));
	const changed = new Set(draft.filter(node => here.has(node.address)).map(node => node.address));
	const copies = new Map(draft.flatMap(node => node.copies ? [[node.address, node.copies] as const] : []));
	const grown = boxes.filter(box => {
		const now = box.container && here.has(box.address) && current.resources.find(resource => identity.get(resource.id) === box.address); if (!now) { return false; }
		const size = drawnDimensions(current, now, 'visual'); const at = now.positions.visual;
		return box.x + box.width > at.x + size.width + 1 || box.y + box.height > at.y + size.height + 1;
	});
	return {
		grown,
		boxes: boxes.filter(box => added.has(box.address) || changed.has(box.address)).map(box => ({ ...box, isNew: added.has(box.address), ...(copies.has(box.address) ? { copies: copies.get(box.address)! } : {}) })),
		lines: lines.filter(line => added.has(line.source) || added.has(line.target))
			.map(line => ({ ...line, from: boxes.find(box => box.address === line.source)!, to: boxes.find(box => box.address === line.target)! }))
	};
}

interface Rect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The view that shows the whole design in the part of the canvas that the tools, the bar on top and the chat leave free. */
export function draftView(boxes: readonly PreviewBox[], pane: Rect, chat?: Rect): { x: number; y: number; zoom: number } {
	const left = Math.min(...boxes.map(box => box.x)); const top = Math.min(...boxes.map(box => box.y));
	const width = Math.max(...boxes.map(box => box.x + box.width)) - left; const height = Math.max(...boxes.map(box => box.y + box.height)) - top;
	const free = { left: 80, top: 130, right: pane.right - pane.left - 30, bottom: pane.bottom - pane.top - 40 };
	const fit = (area: typeof free) => Math.min(1, (area.right - area.left) / width, (area.bottom - area.top) / height);
	// The chat stands beside the design or under it, whichever leaves more room.
	const areas = chat ? [{ ...free, right: Math.min(free.right, chat.left - pane.left - 30) }, { ...free, bottom: Math.min(free.bottom, chat.top - pane.top - 20) }] : [free];
	const area = areas.reduce((best, next) => fit(next) > fit(best) ? next : best);
	const zoom = Math.max(0.1, fit(area));
	return { x: (area.left + area.right) / 2 - (left + width / 2) * zoom, y: (area.top + area.bottom) / 2 - (top + height / 2) * zoom, zoom };
}
