/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Where somebody looks at the graph from, and where that puts each dot on the screen. The flat graph is the same thing
// looked at from straight in front, so both views share everything that is drawn and clicked.
import type { GraphLayout } from './graphLayout.ts';

export interface Point { readonly x: number; readonly y: number; readonly z: number }
/** The point that is looked at, how large things are there, and from which side. */
export interface Camera extends Point { readonly zoom: number; /** Around the upright line, in radians. */ readonly turn: number; /** From above or below. */ readonly tilt: number }
/** How far the eye is from the point it looks at when the zoom is 1. */ export const EYE = 1000; /** Nearer than this to the eye is behind it. */ export const NEAR = 25;
/** Closer than this the point that is looked at goes along, so that one flies on through the graph. */ const HERE = 110; /** Flying never gets slower than from this far away. */ const PACE = 260;
export const straight = { turn: 0, tilt: 0 }; export const askew = { turn: -.6, tilt: .38 }; export const steepest = 1.45;

/** Dots shrink more slowly than the picture, so that what matters is still seen from far away, and grow more slowly too. */
export const scaleOf = (zoom: number) => Math.min(4, zoom ** (zoom > 1 ? .55 : .65));
/** In depth a dot really is as large as it is near, which is what shows the depth. Only far away it stays a little larger. */
export const deepScale = (zoom: number) => zoom > 4 ? 4 * (zoom / 4) ** .6 : zoom > 1 ? zoom : zoom ** .6;

/** From one graph to another: where the dots were before. */
export interface Morph { readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array; readonly part: number }
export const ease = (part: number) => 1 - (1 - part) ** 3;
/** Half a turn too far is the same as the shorter way round. */
export const shortest = (turn: number) => turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
export function between(from: Camera, to: Camera, part: number): Camera { const mix = (key: 'x' | 'y' | 'z' | 'turn' | 'tilt') => from[key] + (to[key] - from[key]) * part; return { x: mix('x'), y: mix('y'), z: mix('z'), turn: mix('turn'), tilt: mix('tilt'), zoom: from.zoom * (to.zoom / from.zoom) ** part }; }

/** What the camera sees: a place on the screen for each dot. */
export class View {
	x = new Float32Array(0); y = new Float32Array(0); /** The zoom where the dot is. 0 when it is behind the eye, and then `x` and `y` are how far beside the eye it is. */ zoom = new Float32Array(0); depth = new Float32Array(0); nearest = 0; farthest = 0; /** How far away the last dot is that is in the window. */ ahead = 0;
	camera: Camera = { x: 0, y: 0, z: 0, zoom: 1, ...straight }; wide = 0; high = 0; /** 0 is the flat graph, 1 the one in depth, and between them one becomes the other. */ real = 0; private cosTurn = 1; private sinTurn = 0; private cosTilt = 1; private sinTilt = 0;

	look(camera: Camera, wide: number, high: number): this { this.camera = camera; this.wide = wide; this.high = high; this.cosTurn = Math.cos(camera.turn); this.sinTurn = Math.sin(camera.turn); this.cosTilt = Math.cos(camera.tilt); this.sinTilt = Math.sin(camera.tilt); return this; }
	/** How large a dot is on the screen, as a share of its size. */
	scale(zoom: number): number { return this.real === 0 ? scaleOf(zoom) : scaleOf(zoom) * (1 - this.real) + deepScale(zoom) * this.real; }
	/** How clearly something is seen that is this far away. What lies behind the point that is looked at fades, and so does what flies past right beside the eye. */
	clear(depth: number): number { const middle = Math.max(EYE / this.camera.zoom, 420); if (depth < HERE) { return Math.max(0, (depth - NEAR) / (HERE - NEAR)); } return depth <= middle ? 1 : 1 - .68 * Math.min(1, (depth - middle) / Math.max(1, this.farthest - middle)) ** .8; }
	/** Puts all dots on the screen. */
	project(layout: Pick<GraphLayout, 'x' | 'y' | 'z'>, morph?: Morph): void {
		const count = layout.x.length; if (this.x.length !== count) { this.x = new Float32Array(count); this.y = new Float32Array(count); this.zoom = new Float32Array(count); this.depth = new Float32Array(count); }
		const { cosTurn, sinTurn, cosTilt, sinTilt, camera, x, y, zoom, depth } = this; const far = EYE / camera.zoom; const midX = this.wide / 2; const midY = this.high / 2; let nearest = Infinity; let farthest = 0; let ahead = 0; const { wide, high } = this;
		for (let at = 0; at < count; at++) {
			let dx = layout.x[at]; let dy = layout.y[at]; let dz = layout.z[at]; if (morph) { dx = morph.x[at] + (dx - morph.x[at]) * morph.part; dy = morph.y[at] + (dy - morph.y[at]) * morph.part; dz = morph.z[at] + (dz - morph.z[at]) * morph.part; } dx -= camera.x; dy -= camera.y; dz -= camera.z;
			const back = cosTurn * dz - sinTurn * dx; const away = far + sinTilt * dy + cosTilt * back; depth[at] = away; if (away < NEAR) { zoom[at] = 0; x[at] = cosTurn * dx + sinTurn * dz; y[at] = cosTilt * dy - sinTilt * back; continue; }
			const here = EYE / away; zoom[at] = here; x[at] = midX + (cosTurn * dx + sinTurn * dz) * here; y[at] = midY + (cosTilt * dy - sinTilt * back) * here; if (away < nearest) { nearest = away; } if (away > farthest) { farthest = away; } if (away > ahead && x[at] > 0 && y[at] > 0 && x[at] < wide && y[at] < high) { ahead = away; }
		}
		this.nearest = nearest; this.farthest = farthest; this.ahead = ahead;
	}
	/** How far beside, below and in front of the eye a dot is. */
	beside(at: number): [number, number, number] { const { [at]: zoom } = this.zoom; return zoom ? [(this.x[at] - this.wide / 2) / zoom, (this.y[at] - this.high / 2) / zoom, this.depth[at]] : [this.x[at], this.y[at], this.depth[at]]; }
	/** Where a line goes over the screen. What is behind the eye is cut off, so that a line stays while one flies past its end. */
	line(a: number, b: number): [number, number, number, number] | undefined {
		if (this.zoom[a] && this.zoom[b]) { return [this.x[a], this.y[a], this.x[b], this.y[b]]; } if (!this.zoom[a] && !this.zoom[b]) { return undefined; }
		const one = this.beside(a); const other = this.beside(b); const part = (one[2] - NEAR) / (one[2] - other[2]); const cut = EYE / NEAR; const end = [this.wide / 2 + (one[0] + (other[0] - one[0]) * part) * cut, this.high / 2 + (one[1] + (other[1] - one[1]) * part) * cut] as const;
		return this.zoom[a] ? [this.x[a], this.y[a], ...end] : [...end, this.x[b], this.y[b]];
	}
	/** Where the eye itself is. */
	get eye(): Point { const back = this.along(0, 0, -EYE / this.camera.zoom); return { x: this.camera.x + back.x, y: this.camera.y + back.y, z: this.camera.z + back.z }; }
	/** The camera after flying towards a place on the screen, or away from it. The steps get smaller near what is looked at, but one never gets stuck there, and never flies out of the graph at the other side. */
	flown(by: number, x: number, y: number, least: number): Camera {
		const { camera } = this; const far = EYE / camera.zoom; const pace = Math.max(far, PACE); let step = by > 0 ? pace * (1 - Math.exp(-by)) : -pace * (Math.exp(-by) - 1); step = Math.min(step, Math.max(0, this.ahead - HERE * 1.4) * .5); const most = EYE / least; if (far - step > most) { step = far - most; }
		const next = Math.max(HERE, far - step); const to = this.along((x - this.wide / 2) / EYE * step, (y - this.high / 2) / EYE * step, step + next - far); return { ...camera, x: camera.x + to.x, y: camera.y + to.y, z: camera.z + to.z, zoom: EYE / next };
	}
	/** One point on the screen, or nothing when it is behind the eye. */
	point(point: Point): { x: number; y: number; zoom: number; depth: number } | undefined {
		const dx = point.x - this.camera.x; const dy = point.y - this.camera.y; const dz = point.z - this.camera.z; const back = this.cosTurn * dz - this.sinTurn * dx; const depth = EYE / this.camera.zoom + this.sinTilt * dy + this.cosTilt * back; if (depth < NEAR) { return undefined; }
		const zoom = EYE / depth; return { x: this.wide / 2 + (this.cosTurn * dx + this.sinTurn * dz) * zoom, y: this.high / 2 + (this.cosTilt * dy - this.sinTilt * back) * zoom, zoom, depth };
	}
	/** A step that is given as it is seen on the screen, as a step in the graph. */
	along(right: number, down: number, away = 0): Point { const up = this.cosTilt * down + this.sinTilt * away; const back = this.cosTilt * away - this.sinTilt * down; return { x: this.cosTurn * right - this.sinTurn * back, y: up, z: this.sinTurn * right + this.cosTurn * back }; }
	/** The place in the graph under a place on the screen, as deep as asked, or where the camera looks. */
	under(x: number, y: number, depth = EYE / this.camera.zoom): Point { const step = this.along((x - this.wide / 2) * depth / EYE, (y - this.high / 2) * depth / EYE, depth - EYE / this.camera.zoom); return { x: this.camera.x + step.x, y: this.camera.y + step.y, z: this.camera.z + step.z }; }
	/** The camera after zooming in or out around a point, which stays where it is on the screen. */
	zoomed(to: number, around: Point): Camera { const { camera } = this; const share = camera.zoom / to; return { ...camera, zoom: to, x: around.x + (camera.x - around.x) * share, y: around.y + (camera.y - around.y) * share, z: around.z + (camera.z - around.z) * share }; }
}

/** Room that has to stay free at the edges of the window, in pixels. */
export interface Edges { readonly side: number; readonly right: number; readonly above: number; readonly below: number }
/** Where the camera has to be to have all of the graph in the window. */
export function wholeGraph(layout: GraphLayout, wide: number, high: number, edges: Edges, from: Pick<Camera, 'turn' | 'tilt'>, limits: readonly [number, number]): Camera | undefined {
	const count = layout.x.length; if (!count) { return undefined; } const roomX = Math.max(1, wide - edges.side * 2 - edges.right); const roomY = Math.max(1, high - edges.above - edges.below); let zoom: number; const middle = { x: 0, y: 0, z: 0 };
	const span = (values: Float32Array): [number, number] => { let least = Infinity; let most = -Infinity; for (let at = 0; at < count; at++) { least = Math.min(least, values[at] - layout.size[at]); most = Math.max(most, values[at] + layout.size[at]); } return [least, most]; };
	const [left, right] = span(layout.x); const [top, bottom] = span(layout.y); middle.x = (left + right) / 2; middle.y = (top + bottom) / 2;
	if (layout.deep) {
		// A ball looks the same from every side, so that nothing leaves the window while it turns.
		const [front, back] = span(layout.z); middle.z = (front + back) / 2; let size = 1; for (let at = 0; at < count; at++) { size = Math.max(size, Math.hypot(layout.x[at] - middle.x, layout.y[at] - middle.y, layout.z[at] - middle.z) + layout.size[at]); }
		zoom = EYE / (size * Math.sqrt(1 + (EYE / (Math.min(roomX, roomY) / 2)) ** 2));
	} else { zoom = Math.min(roomX / Math.max(1, right - left), roomY / Math.max(1, bottom - top)); }
	zoom = Math.min(limits[1], Math.max(limits[0], zoom)); const camera: Camera = { ...middle, zoom, turn: from.turn, tilt: from.tilt }; const step = new View().look(camera, wide, high).along(edges.right / 2 / zoom, (edges.below - edges.above) / 2 / zoom); return { ...camera, x: middle.x + step.x, y: middle.y + step.y, z: middle.z + step.z };
}
