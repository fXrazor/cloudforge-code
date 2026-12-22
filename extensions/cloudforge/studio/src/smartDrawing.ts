/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { thinStroke } from './ink.ts';
import type { Position } from './model.ts';
import type { ShapeId } from './shapes.ts';

export type SmartResult =
	| { kind: 'line'; from: Position; to: Position; arrow: boolean }
	| { kind: 'shape'; shape: ShapeId; position: Position; width: number; height: number };

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const travelled = (points: readonly Position[]) => points.reduce((sum, point, index) => index ? sum + distance(point, points[index - 1]) : 0, 0);
function fromChord(point: Position, a: Position, b: Position): number {
	const length = distance(a, b); return length ? Math.abs((b.x - a.x) * (a.y - point.y) - (a.x - point.x) * (b.y - a.y)) / length : distance(point, a);
}

function hull(points: readonly Position[]): Position[] {
	const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
	const turn = (o: Position, a: Position, b: Position) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
	const half = (list: Position[]) => { const out: Position[] = []; for (const point of list) { while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], point) <= 0) { out.pop(); } out.push(point); } out.pop(); return out; };
	return [...half(sorted), ...half(sorted.reverse())];
}
const area = (points: readonly Position[]) => Math.abs(points.reduce((sum, point, index) => { const next = points[(index + 1) % points.length]; return sum + point.x * next.y - next.x * point.y; }, 0)) / 2;

/**
 * What a rough sketch was meant to be: a straight line, an arrow (a line with a hook or head at its
 * end), a rectangle, circle, diamond or triangle. Undefined when it is none of them, so the stroke
 * stays as drawn. `scale` is world units per screen pixel.
 */
export function recogniseStroke(raw: readonly Position[], scale = 1): SmartResult | undefined {
	const points = thinStroke([...raw], 3 * scale);
	if (points.length < 3) { return undefined; }
	const left = Math.min(...points.map(point => point.x)); const right = Math.max(...points.map(point => point.x));
	const top = Math.min(...points.map(point => point.y)); const bottom = Math.max(...points.map(point => point.y));
	const width = right - left; const height = bottom - top; const size = Math.hypot(width, height); const length = travelled(points);
	if (size < 24 * scale) { return undefined; }
	const first = points[0]; const last = points[points.length - 1];

	if (distance(first, last) < Math.max(size * 0.22, 14 * scale) && length > size * 1.7) {
		if (width < 16 * scale || height < 16 * scale) { return undefined; }
		const outline = hull(points); const filled = area(outline) / (width * height);
		// A scribble goes round far more than once; a shape does not.
		if (length > (width + height) * 2.6) { return undefined; }
		const nearTop = outline.reduce((a, b) => b.y < a.y ? b : a); const nearBottom = outline.reduce((a, b) => b.y > a.y ? b : a);
		const nearLeft = outline.reduce((a, b) => b.x < a.x ? b : a); const nearRight = outline.reduce((a, b) => b.x > a.x ? b : a);
		const middle = (value: number, start: number, span: number) => Math.abs((value - start) / span - 0.5) < 0.22;
		const shape: ShapeId | undefined = filled > 0.86 ? 'rectangle' : filled > 0.66 ? 'ellipse'
			: middle(nearTop.x, left, width) && middle(nearBottom.x, left, width) && middle(nearLeft.y, top, height) && middle(nearRight.y, top, height) ? 'diamond'
			: filled > 0.4 && middle(nearTop.x, left, width) ? 'triangle' : undefined;
		if (!shape) { return undefined; }
		// Nearly equal sides were meant to be equal.
		const even = Math.abs(width - height) < Math.max(width, height) * 0.14; const side = Math.round((width + height) / 2);
		return { kind: 'shape', shape, position: { x: Math.round(left), y: Math.round(top) }, width: even ? side : Math.round(width), height: even ? side : Math.round(height) };
	}

	let tip = points.length - 1;
	points.forEach((point, index) => { if (distance(point, first) > distance(points[tip], first)) { tip = index; } });
	const shaft = points.slice(0, tip + 1); const reach = distance(first, points[tip]);
	if (Math.max(...shaft.map(point => fromChord(point, first, points[tip]))) > Math.max(reach * 0.08, 5 * scale) || travelled(shaft) > reach * 1.25) { return undefined; }
	const tail = travelled(points.slice(tip)); const strays = Math.max(0, ...points.slice(tip).map(point => distance(point, points[tip])));
	if (strays > reach * 0.5) { return undefined; }
	return { kind: 'line', from: first, to: points[tip], arrow: tail > Math.max(reach * 0.08, 10 * scale) };
}

/** Ray casting: is the point inside the loop drawn with the lasso? */
export function insideLasso(point: Position, loop: readonly Position[]): boolean {
	let inside = false;
	for (let index = 0, previous = loop.length - 1; index < loop.length; previous = index++) {
		const a = loop[index]; const b = loop[previous];
		if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) { inside = !inside; }
	}
	return inside;
}
