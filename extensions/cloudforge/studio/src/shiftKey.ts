/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useSyncExternalStore } from 'react';

let held = false; const listeners = new Set<() => void>();
const set = (next: boolean) => { if (next !== held) { held = next; listeners.forEach(listener => listener()); } };
if (typeof window !== 'undefined') {
	const track = (event: KeyboardEvent | PointerEvent) => set(event.shiftKey);
	for (const type of ['keydown', 'keyup', 'pointerdown', 'pointermove'] as const) { window.addEventListener(type, track, true); }
	window.addEventListener('blur', () => set(false));
}

/** Is Shift down right now? */
export const shiftHeld = () => held;
/** The same, for a component that looks different while it is. */
export function useShiftHeld(): boolean {
	return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, shiftHeld, () => false);
}

interface Placed { readonly id: string; readonly position: { x: number; y: number } }
/** Keeps a drag on a straight line: everything moves along the axis the first element moved furthest on. */
export function alongOneAxis<T extends Placed>(nodes: readonly T[], moving: readonly string[], from: ReadonlyMap<string, { x: number; y: number }>): T[] {
	const lead = nodes.find(node => node.id === moving[0]); const start = lead && from.get(lead.id); if (!lead || !start) { return [...nodes]; }
	const across = Math.abs(lead.position.x - start.x) >= Math.abs(lead.position.y - start.y); const ids = new Set(moving);
	return nodes.map(node => { const at = ids.has(node.id) ? from.get(node.id) : undefined; return at ? { ...node, position: across ? { x: node.position.x, y: at.y } : { x: at.x, y: node.position.y } } : node; });
}
