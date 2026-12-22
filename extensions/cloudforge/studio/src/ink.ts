/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { BoardItem, Position } from './model.ts';

/** Freehand strokes are drawings only: they never reach Terraform. Without a colour a stroke is black on light and light on dark. */
export const inkDefaults: { strokeColor: string | undefined; strokeWidth: number; minSize: number; maxWidth: number } = { strokeColor: undefined, strokeWidth: 3, minSize: 16, maxWidth: 24 };
export type InkStyle = { strokeColor?: string; strokeWidth: number };

/** Presentation-only pen preferences obey the same weight limit as drawing styles. */
export function normaliseInkStyle(style: Partial<InkStyle>): InkStyle {
	return {
		strokeColor: /^#[0-9a-f]{6}$/i.test(style.strokeColor ?? '') ? style.strokeColor! : inkDefaults.strokeColor,
		strokeWidth: Number.isFinite(style.strokeWidth) ? Math.max(1, Math.min(inkDefaults.maxWidth, Math.round(style.strokeWidth!))) : inkDefaults.strokeWidth
	};
}

/** Drop points closer than `spacing` to the last kept point, always keeping the final point. */
export function thinStroke(points: Position[], spacing: number): Position[] {
	const kept: Position[] = [];
	for (const point of points) {
		const last = kept[kept.length - 1];
		if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= spacing) { kept.push(point); }
	}
	const final = points[points.length - 1];
	if (final && kept[kept.length - 1] !== final && kept.length > 1) { kept.push(final); }
	return kept;
}

/** Smooth path through the points using quadratic curves between midpoints. */
export function strokePath(points: Position[]): string {
	const round = (value: number) => Math.round(value * 100) / 100;
	if (!points.length) { return ''; }
	if (points.length === 1) { return `M${round(points[0].x)} ${round(points[0].y)}l0 0`; }
	let path = `M${round(points[0].x)} ${round(points[0].y)}`;
	for (let index = 1; index < points.length - 1; index++) {
		const point = points[index]; const next = points[index + 1];
		path += `Q${round(point.x)} ${round(point.y)} ${round((point.x + next.x) / 2)} ${round((point.y + next.y) / 2)}`;
	}
	const last = points[points.length - 1];
	return path + `L${round(last.x)} ${round(last.y)}`;
}

type Segment = readonly [Position, Position, Position, Position];
const minus = (a: Position, b: Position) => ({ x: a.x - b.x, y: a.y - b.y });
const plus = (a: Position, b: Position, scale = 1) => ({ x: a.x + b.x * scale, y: a.y + b.y * scale });
const dot = (a: Position, b: Position) => a.x * b.x + a.y * b.y;
const unit = (a: Position) => { const length = Math.hypot(a.x, a.y) || 1; return { x: a.x / length, y: a.y / length }; };
const bezierAt = ([a, b, c, d]: Segment, t: number): Position => {
	const s = 1 - t; const w0 = s * s * s; const w1 = 3 * s * s * t; const w2 = 3 * s * t * t; const w3 = t * t * t;
	return { x: a.x * w0 + b.x * w1 + c.x * w2 + d.x * w3, y: a.y * w0 + b.y * w1 + c.y * w2 + d.y * w3 };
};

/** Points an even `spacing` apart along the stroke, so slow and fast parts are smoothed alike. */
function evenly(points: Position[], spacing: number): Position[] {
	const out = [points[0]]; let carried = 0;
	for (let index = 1; index < points.length; index++) {
		const from = points[index - 1]; const to = points[index]; const length = Math.hypot(to.x - from.x, to.y - from.y);
		let at = spacing - carried;
		for (; at <= length; at += spacing) { out.push({ x: from.x + (to.x - from.x) * at / length, y: from.y + (to.y - from.y) * at / length }); }
		carried = length - (at - spacing);
	}
	const last = points[points.length - 1]; const end = out[out.length - 1];
	if (out.length > 1 && Math.hypot(last.x - end.x, last.y - end.y) < spacing / 2) { out[out.length - 1] = last; } else { out.push(last); }
	return out;
}

/** Even out hand tremor by averaging each point with its neighbours; the ends stay put. */
function steady(points: Position[], passes: number): Position[] {
	let current = points;
	for (let pass = 0; pass < passes; pass++) {
		const before = current;
		current = before.map((point, index) => index === 0 || index === before.length - 1 ? point : { x: (before[index - 1].x + point.x * 2 + before[index + 1].x) / 4, y: (before[index - 1].y + point.y * 2 + before[index + 1].y) / 4 });
	}
	return current;
}

/** Points where the stroke turns sharply: these stay corners instead of being rounded away. */
function cornerIndexes(points: Position[], reach: number): number[] {
	const corners = [0]; let best = -1; let bestTurn = 0;
	const away = (index: number, step: 1 | -1) => { let at = index; while (at + step >= 0 && at + step < points.length && Math.hypot(points[at].x - points[index].x, points[at].y - points[index].y) < reach) { at += step; } return points[at]; };
	const close = () => { if (best > corners[corners.length - 1] && best < points.length - 1) { corners.push(best); } best = -1; bestTurn = 0; };
	for (let index = 1; index < points.length - 1; index++) {
		const turn = 1 - dot(unit(minus(points[index], away(index, -1))), unit(minus(away(index, 1), points[index])));
		// 1 - cos(75°): gentler bends are curves.
		if (turn > 0.74) { if (turn > bestTurn) { best = index; bestTurn = turn; } } else if (best >= 0) { close(); }
	}
	if (best >= 0) { close(); }
	return [...corners, points.length - 1];
}

/** Least-squares cubic fit (Schneider, "An algorithm for automatically fitting digitized curves"), split where the error is largest. */
function fitCurve(points: Position[], startDirection: Position, endDirection: Position, tolerance: number, out: Segment[]): void {
	const first = points[0]; const last = points[points.length - 1]; const chord = Math.hypot(last.x - first.x, last.y - first.y);
	if (points.length === 2) { out.push([first, plus(first, startDirection, chord / 3), plus(last, endDirection, chord / 3), last]); return; }
	const lengths = [0]; for (let index = 1; index < points.length; index++) { lengths.push(lengths[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y)); }
	const total = lengths[lengths.length - 1] || 1;
	let times = lengths.map(length => length / total);
	let split = Math.floor(points.length / 2);
	for (let attempt = 0; attempt < 5; attempt++) {
		let c00 = 0; let c01 = 0; let c11 = 0; let x0 = 0; let x1 = 0;
		for (let index = 0; index < points.length; index++) {
			const t = times[index]; const s = 1 - t; const b0 = s * s * s; const b1 = 3 * s * s * t; const b2 = 3 * s * t * t; const b3 = t * t * t;
			const a0 = { x: startDirection.x * b1, y: startDirection.y * b1 }; const a1 = { x: endDirection.x * b2, y: endDirection.y * b2 };
			const rest = { x: points[index].x - first.x * (b0 + b1) - last.x * (b2 + b3), y: points[index].y - first.y * (b0 + b1) - last.y * (b2 + b3) };
			c00 += dot(a0, a0); c01 += dot(a0, a1); c11 += dot(a1, a1); x0 += dot(a0, rest); x1 += dot(a1, rest);
		}
		const determinant = c00 * c11 - c01 * c01;
		let left = determinant ? (x0 * c11 - x1 * c01) / determinant : 0; let right = determinant ? (c00 * x1 - c01 * x0) / determinant : 0;
		// Handles pointing backwards or running far past the chord make loops; fall back to thirds.
		if (left < chord * 1e-3 || right < chord * 1e-3 || left > total * 1.5 || right > total * 1.5) { left = right = chord / 3; }
		const curve: Segment = [first, plus(first, startDirection, left), plus(last, endDirection, right), last];
		let error = 0;
		for (let index = 1; index < points.length - 1; index++) { const at = bezierAt(curve, times[index]); const distance = Math.hypot(at.x - points[index].x, at.y - points[index].y); if (distance > error) { error = distance; split = index; } }
		if (error <= tolerance) { out.push(curve); return; }
		if (error > tolerance * 6) { break; }
		times = times.map((time, index) => {
			const s = 1 - time; const at = minus(bezierAt(curve, time), points[index]);
			const d1 = { x: 3 * (s * s * (curve[1].x - curve[0].x) + 2 * s * time * (curve[2].x - curve[1].x) + time * time * (curve[3].x - curve[2].x)), y: 3 * (s * s * (curve[1].y - curve[0].y) + 2 * s * time * (curve[2].y - curve[1].y) + time * time * (curve[3].y - curve[2].y)) };
			const d2 = { x: 6 * (s * (curve[2].x - 2 * curve[1].x + curve[0].x) + time * (curve[3].x - 2 * curve[2].x + curve[1].x)), y: 6 * (s * (curve[2].y - 2 * curve[1].y + curve[0].y) + time * (curve[3].y - 2 * curve[2].y + curve[1].y)) };
			const slope = dot(d1, d1) + dot(at, d2);
			return slope ? Math.max(0, Math.min(1, time - dot(at, d1) / slope)) : time;
		});
	}
	const before = points[Math.max(0, split - 2)]; const after = points[Math.min(points.length - 1, split + 2)]; const centre = unit(minus(before, after));
	fitCurve(points.slice(0, split + 1), startDirection, centre, tolerance, out);
	fitCurve(points.slice(split), { x: -centre.x, y: -centre.y }, endDirection, tolerance, out);
}

/** A few smooth curves through a hand-drawn stroke, keeping real corners. `scale` is world units per screen pixel. */
export function smoothStroke(points: Position[], scale = 1): Segment[] {
	const thinned = thinStroke(points, 2 * scale);
	if (thinned.length < 2) { return []; }
	const even = evenly(thinned, 2.5 * scale);
	const corners = cornerIndexes(steady(even, 1), 14 * scale); const out: Segment[] = [];
	for (let index = 1; index < corners.length; index++) {
		const piece = steady(even.slice(corners[index - 1], corners[index] + 1), 8);
		if (piece.length < 2) { continue; }
		const reach = Math.min(piece.length - 1, 4);
		fitCurve(piece, unit(minus(piece[reach], piece[0])), unit(minus(piece[piece.length - 1 - reach], piece[piece.length - 1])), 2 * scale, out);
	}
	return out;
}

const segmentsPath = (segments: readonly Segment[]) => {
	const round = (value: number) => Math.round(value * 100) / 100;
	return segments.length ? `M${round(segments[0][0].x)} ${round(segments[0][0].y)}` + segments.map(([, b, c, d]) => `C${round(b.x)} ${round(b.y)} ${round(c.x)} ${round(c.y)} ${round(d.x)} ${round(d.y)}`).join('') : '';
};

/**
 * Turn a stroke in flow coordinates into a drawing's box and a path in a 0–100 viewBox, so
 * the stroke stretches with the element when it is resized. The box is padded by the stroke
 * width and never thinner than `inkDefaults.minSize`. `smooth: false` keeps the points as they are.
 */
export function strokeToInk(points: Position[], strokeWidth = inkDefaults.strokeWidth, zoom = 1, smooth = true): { position: Position; width: number; height: number; path: string } | undefined {
	const finite = points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
	if (!finite.length) { return undefined; }
	const scale = 1 / Math.max(0.1, zoom);
	const segments = smooth ? smoothStroke(finite, scale) : [];
	const outline = segments.length ? segments.flatMap(segment => Array.from({ length: 13 }, (_, step) => bezierAt(segment, step / 12))) : thinStroke(finite, smooth ? 2 * scale : 0.01);
	const pad = strokeWidth;
	const left = Math.min(...outline.map(point => point.x)); const top = Math.min(...outline.map(point => point.y));
	const right = Math.max(...outline.map(point => point.x)); const bottom = Math.max(...outline.map(point => point.y));
	const width = Math.round(Math.max(inkDefaults.minSize, right - left + pad * 2)); const height = Math.round(Math.max(inkDefaults.minSize, bottom - top + pad * 2));
	const x = Math.round((left + right - width) / 2); const y = Math.round((top + bottom - height) / 2);
	const place = (point: Position) => ({ x: (point.x - x) / width * 100, y: (point.y - y) / height * 100 });
	const path = segments.length ? segmentsPath(segments.map(([a, b, c, d]) => [place(a), place(b), place(c), place(d)] as const)) : smooth || outline.length < 3 ? strokePath(outline.map(place)) : 'M' + outline.map(place).map(point => `${Math.round(point.x * 100) / 100} ${Math.round(point.y * 100) / 100}`).join('L');
	return { position: { x, y }, width, height, path };
}

/** The points a saved stroke passes through, in canvas coordinates, close enough together to test for hits. */
export function inkPoints(item: Pick<BoardItem, 'path' | 'positions' | 'width' | 'height' | 'rotation'>, mode: 'visual' | 'technical' = 'visual'): Position[] {
	const local: Position[] = []; let at: Position = { x: 0, y: 0 };
	const size = (a: Position, b: Position) => Math.hypot((b.x - a.x) * item.width, (b.y - a.y) * item.height) / 100;
	const curve = (segment: Segment) => { const steps = Math.max(4, Math.min(200, Math.ceil((size(segment[0], segment[1]) + size(segment[1], segment[2]) + size(segment[2], segment[3])) / 2))); for (let step = 1; step <= steps; step++) { local.push(bezierAt(segment, step / steps)); } };
	const line = (to: Position) => { const from = at; const steps = Math.max(1, Math.min(400, Math.ceil(size(from, to) / 2))); for (let step = 1; step <= steps; step++) { local.push({ x: from.x + (to.x - from.x) * step / steps, y: from.y + (to.y - from.y) * step / steps }); } };
	for (const [, command, text] of (item.path ?? '').matchAll(/([MLQCl])([^MLQCl]*)/g)) {
		const values = text.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
		const pair = (index: number): Position => ({ x: values[index], y: values[index + 1] });
		if (command === 'M' && values.length >= 2) { at = pair(0); local.push(at); for (let index = 2; index + 1 < values.length; index += 2) { line(pair(index)); at = pair(index); } }
		else if (command === 'L') { for (let index = 0; index + 1 < values.length; index += 2) { line(pair(index)); at = pair(index); } }
		else if (command === 'Q') { for (let index = 0; index + 3 < values.length; index += 4) { const c = pair(index); const end = pair(index + 2); curve([at, { x: at.x + (c.x - at.x) * 2 / 3, y: at.y + (c.y - at.y) * 2 / 3 }, { x: end.x + (c.x - end.x) * 2 / 3, y: end.y + (c.y - end.y) * 2 / 3 }, end]); at = end; } }
		else if (command === 'C') { for (let index = 0; index + 5 < values.length; index += 6) { curve([at, pair(index), pair(index + 2), pair(index + 4)]); at = pair(index + 4); } }
	}
	const origin = item.positions[mode]; const angle = (item.rotation ?? 0) * Math.PI / 180; const cos = Math.cos(angle); const sin = Math.sin(angle);
	return local.map(point => {
		const x = (point.x / 100 - 0.5) * item.width; const y = (point.y / 100 - 0.5) * item.height;
		return { x: origin.x + item.width / 2 + x * cos - y * sin, y: origin.y + item.height / 2 + x * sin + y * cos };
	});
}

function distanceToTrail(point: Position, trail: readonly Position[]): number {
	let best = Infinity;
	for (let index = 0; index < trail.length; index++) {
		const a = trail[Math.max(0, index - 1)]; const b = trail[index]; const dx = b.x - a.x; const dy = b.y - a.y; const length = dx * dx + dy * dy;
		const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
		best = Math.min(best, Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t));
	}
	return best;
}

/** Does an eraser of this radius, moved along `trail`, touch the stroke? */
export function inkTouches(item: BoardItem, trail: readonly Position[], radius: number): boolean {
	const reach = radius + (item.strokeWidth ?? inkDefaults.strokeWidth) / 2;
	return inkPoints(item).some(point => distanceToTrail(point, trail) <= reach);
}

/** What is left of a stroke after rubbing along `trail`: undefined when untouched, otherwise the remaining pieces. */
export function cutInk(item: BoardItem, trail: readonly Position[], radius: number, makeId: () => string): BoardItem[] | undefined {
	const points = inkPoints(item); const runs: Position[][] = [[]]; let touched = false;
	for (const point of points) {
		if (distanceToTrail(point, trail) <= radius) { touched = true; if (runs[runs.length - 1].length) { runs.push([]); } } else { runs[runs.length - 1].push(point); }
	}
	if (!touched) { return undefined; }
	return runs.filter(run => run.length > 1).flatMap((run, index) => {
		const piece = strokeToInk(run, item.strokeWidth ?? inkDefaults.strokeWidth, 1, false); if (!piece) { return []; }
		const next: BoardItem = { ...item, id: index ? makeId() : item.id, path: piece.path, width: piece.width, height: piece.height, positions: { visual: piece.position, technical: piece.position } };
		delete next.rotation; return [next];
	});
}
