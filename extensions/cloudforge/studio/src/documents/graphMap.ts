/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// A small map of the areas, seen from above, with where somebody is and which way they look. Inside a graph in depth
// one sees what is near and loses the whole.
import type { View } from './graphCamera.ts';

export interface MapArea { readonly x: number; readonly z: number; readonly size: number; readonly count: number }
interface Placed { readonly at: number; readonly x: number; readonly y: number; readonly size: number }

/** Where each area lies on a map of this size, the largest first. */
export function mapPlaces(areas: readonly MapArea[], wide: number, high: number): { readonly places: readonly Placed[]; readonly put: (x: number, z: number) => { x: number; y: number } } {
	const shown = areas.map((area, at) => ({ ...area, at })).filter(area => area.count); let left = Infinity; let right = -Infinity; let near = Infinity; let far = -Infinity;
	for (const { x, z, size } of shown) { left = Math.min(left, x - size); right = Math.max(right, x + size); near = Math.min(near, z - size); far = Math.max(far, z + size); }
	const scale = Math.min((wide - 28) / Math.max(1, right - left), (high - 28) / Math.max(1, far - near)); const put = (x: number, z: number) => ({ x: wide / 2 + (x - (left + right) / 2) * scale, y: high / 2 - (z - (near + far) / 2) * scale });
	return { put, places: shown.map(({ at, x, z, size }) => ({ at, ...put(x, z), size: Math.max(4, size * scale) })).sort((a, b) => b.size - a.size) };
}
/** The area under a place on the map, the smallest when several lie there. */
export function mapAt(areas: readonly MapArea[], wide: number, high: number, x: number, y: number): number { return mapPlaces(areas, wide, high).places.filter(place => Math.hypot(place.x - x, place.y - y) <= place.size + 2).at(-1)?.at ?? -1; }

export function drawMap(context: CanvasRenderingContext2D, areas: readonly MapArea[], view: View, wide: number, high: number, ratio: number, paint: { readonly text: string; readonly mark: string; /** The area somebody is in or points at. */ readonly chosen: number }): void {
	context.setTransform(ratio, 0, 0, ratio, 0, 0); context.globalAlpha = 1; context.clearRect(0, 0, wide, high); const { places, put } = mapPlaces(areas, wide, high);
	for (const { at, x, y, size } of places) { context.beginPath(); context.arc(x, y, size, 0, Math.PI * 2); context.fillStyle = context.strokeStyle = at === paint.chosen ? paint.mark : paint.text; context.globalAlpha = at === paint.chosen ? .3 : .1; context.fill(); context.globalAlpha = at === paint.chosen ? 1 : .4; context.lineWidth = 1; context.stroke(); }
	// Somebody outside the map stands at its edge.
	const { eye, camera } = view; const spot = put(eye.x, eye.z); const x = Math.min(wide - 9, Math.max(9, spot.x)); const y = Math.min(high - 9, Math.max(9, spot.y)); const aim = put(camera.x, camera.z); const turn = Math.atan2(aim.y - spot.y, aim.x - spot.x);
	context.globalAlpha = 1; context.fillStyle = paint.mark; context.beginPath(); context.moveTo(x + Math.cos(turn) * 7, y + Math.sin(turn) * 7); context.lineTo(x + Math.cos(turn + 2.5) * 6, y + Math.sin(turn + 2.5) * 6); context.lineTo(x + Math.cos(turn - 2.5) * 6, y + Math.sin(turn - 2.5) * 6); context.closePath(); context.fill();
}
