/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Elements that were moved by an edit, an undo or an agent slide to their new place instead of jumping, so the eye can
// follow them. Lines follow, because the positions themselves change. What a hand dragged is already where it belongs.

export interface GlideNode { readonly id: string; readonly position: { readonly x: number; readonly y: number }; readonly parentId?: string }
export interface Glide { readonly from: ReadonlyMap<string, { x: number; y: number }>; readonly to: ReadonlyMap<string, { x: number; y: number }>; readonly ms: number }

/** Shorter moves are nudges and snaps, which must feel immediate. */
const shortest = 24;
/** Moving more at once costs frames, and nobody can follow it. */
const most = 200;

function absolute<T extends GlideNode>(nodes: readonly T[]) {
	const byId = new Map(nodes.map(node => [node.id, node]));
	return (id: string | undefined) => { let x = 0; let y = 0; const seen = new Set<string>(); for (let node = id === undefined ? undefined : byId.get(id); node && !seen.has(node.id); node = node.parentId === undefined ? undefined : byId.get(node.parentId)) { seen.add(node.id); x += node.position.x; y += node.position.y; } return { x, y }; };
}

/**
 * The shown elements under the ids they have now. The service numbers resources by their place in the list, so one that
 * is added or removed gives the ones after it the id of a neighbour. By id alone each would slide in from that neighbour.
 */
export function shownUnderNewIds<T extends GlideNode>(shown: readonly T[], before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): readonly T[] {
	const known = new Set(before.values()); const idOf = new Map<string, string>();
	for (const [id, address] of now) { if (!idOf.has(address)) { idOf.set(address, id); } }
	const follow = (id: string) => {
		const address = before.get(id); if (address === undefined) { return id; }
		const here = now.get(id); if (here === address) { return id; }
		// Not a neighbour that took the id over, but the same resource with a new name.
		return idOf.get(address) ?? (here !== undefined && !known.has(here) ? id : `gone:${address}`);
	};
	if (shown.every(node => follow(node.id) === node.id && (node.parentId === undefined || follow(node.parentId) === node.parentId))) { return shown; }
	return shown.map(node => ({ ...node, id: follow(node.id), ...(node.parentId === undefined ? {} : { parentId: follow(node.parentId) }) }));
}

/** What has to slide, and for how long; `undefined` when everything can simply be put in place. */
export function planGlide(shown: readonly GlideNode[], next: readonly GlideNode[]): Glide | undefined {
	const old = new Map(shown.map(node => [node.id, node])); const was = absolute(shown); const willBe = absolute(next); const start = new Map<string, { x: number; y: number }>(); const end = new Map<string, { x: number; y: number }>(); let far = 0;
	for (const node of next) {
		const before = old.get(node.id); if (!before) { continue; }
		// In a new container the start is counted from that container, so the element leaves from where it is seen.
		const same = before.parentId === node.parentId; const from = same ? before.position : (() => { const a = was(node.id); const b = willBe(node.parentId); return { x: a.x - b.x, y: a.y - b.y }; })();
		const distance = Math.hypot(node.position.x - from.x, node.position.y - from.y); if (distance < 0.5) { continue; }
		far = Math.max(far, distance); start.set(node.id, { ...from }); end.set(node.id, { ...node.position });
	}
	return far >= shortest && start.size <= most ? { from: start, to: end, ms: Math.round(Math.min(520, 240 + far / 4)) } : undefined;
}

/** Where a sliding element is at this moment: quick at first, slow at the end. */
export function glideAt(glide: Glide, id: string, elapsed: number): { x: number; y: number } | undefined {
	const from = glide.from.get(id); const to = glide.to.get(id); if (!from || !to) { return undefined; }
	const left = 1 - Math.min(1, Math.max(0, elapsed / glide.ms)); const part = 1 - left ** 3; return part >= 1 ? to : { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
}
