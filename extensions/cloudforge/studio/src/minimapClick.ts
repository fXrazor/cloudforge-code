/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A press this small, in screen pixels, is a click. Anything longer is a drag that pans. */
const clickSlop = 6;

export interface MinimapMatrix { readonly a: number; readonly b: number; readonly c: number; readonly d: number; readonly e: number; readonly f: number }

/** Flow point under a screen point. `inverse` is the minimap svg's screen transform, inverted. */
export function minimapFlowPoint(inverse: MinimapMatrix, clientX: number, clientY: number): { x: number; y: number } {
	return {
		x: inverse.a * clientX + inverse.c * clientY + inverse.e,
		y: inverse.b * clientX + inverse.d * clientY + inverse.f,
	};
}

/** True when the pointer barely moved, so the press should move the view to that point. */
export function minimapClick(dx: number, dy: number): boolean {
	return dx * dx + dy * dy <= clickSlop * clickSlop;
}
