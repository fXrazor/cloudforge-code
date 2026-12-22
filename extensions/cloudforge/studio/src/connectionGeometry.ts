/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getBezierPath, getSmoothStepPath, getStraightPath, Position } from '@xyflow/react';
import type { DesignConnection } from './model.ts';

const portPosition = (port: string) => port === 'top' ? Position.Top : port === 'bottom' ? Position.Bottom : port === 'input' ? Position.Left : Position.Right;
const isVertical = (pos: Position) => pos === Position.Top || pos === Position.Bottom;

function roundedOrthogonalPath(rawPoints: readonly { readonly x: number; readonly y: number }[], radius = 5): string {
	// Collapse duplicates and collinear intermediate points so corners stay clean.
	const pts: { x: number; y: number }[] = [];
	for (const pt of rawPoints) {
		const prev = pts.at(-1);
		if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.01) { continue; }
		pts.push({ x: pt.x, y: pt.y });
	}
	const simplified: { x: number; y: number }[] = [];
	for (const pt of pts) {
		while (simplified.length >= 2) {
			const a = simplified[simplified.length - 2];
			const b = simplified[simplified.length - 1];
			const collinearX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - pt.x) < 0.01;
			const collinearY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - pt.y) < 0.01;
			if (collinearX || collinearY) { simplified.pop(); }
			else { break; }
		}
		simplified.push(pt);
	}
	if (simplified.length < 2) {
		const only = simplified[0] ?? { x: 0, y: 0 };
		return `M${only.x},${only.y}`;
	}
	let d = `M${simplified[0].x},${simplified[0].y}`;
	for (let i = 1; i < simplified.length - 1; i++) {
		const prev = simplified[i - 1];
		const cur = simplified[i];
		const next = simplified[i + 1];
		const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
		const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
		const r = Math.min(radius, d1 / 2, d2 / 2);
		if (r < 0.5) {
			d += ` L${cur.x},${cur.y}`;
			continue;
		}
		const sx = cur.x - ((cur.x - prev.x) / d1) * r;
		const sy = cur.y - ((cur.y - prev.y) / d1) * r;
		const ex = cur.x + ((next.x - cur.x) / d2) * r;
		const ey = cur.y + ((next.y - cur.y) / d2) * r;
		d += ` L${sx},${sy} Q${cur.x},${cur.y} ${ex},${ey}`;
	}
	const last = simplified[simplified.length - 1];
	return `${d} L${last.x},${last.y}`;
}

export interface ElementBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface FloatingAnchors {
	readonly sourceX: number; readonly sourceY: number; readonly sourcePosition: Position;
	readonly targetX: number; readonly targetY: number; readonly targetPosition: Position;
	/** One box sits inside the other (a container and something it holds). */
	readonly nested: boolean;
}

const inside = (inner: ElementBox, outer: ElementBox) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

/**
 * Floating connection points, as draw.io and React Flow's floating edges do: each end leaves from the
 * side of its element that faces the other element, instead of a fixed left/right port. A line to a
 * container never starts in its title row, so it cannot run across the resource group or VNet name.
 * `headerHeight` is the height of a container's title row; nested pairs connect the inner element's
 * top to the bottom of that row.
 */
export function floatingAnchors(source: ElementBox, target: ElementBox, headerHeight = 44): FloatingAnchors {
	const centre = (box: ElementBox) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
	const sourceInTarget = inside(source, target); const targetInSource = inside(target, source);
	if (sourceInTarget || targetInSource) {
		const inner = sourceInTarget ? source : target; const outer = sourceInTarget ? target : source;
		const x = Math.min(Math.max(centre(inner).x, outer.x + 12), outer.x + outer.width - 12);
		const innerPoint = { x: centre(inner).x, y: inner.y, position: Position.Top };
		const outerPoint = { x, y: outer.y + Math.min(headerHeight, outer.height / 2), position: Position.Bottom };
		const [s, t] = sourceInTarget ? [innerPoint, outerPoint] : [outerPoint, innerPoint];
		return { sourceX: s.x, sourceY: s.y, sourcePosition: s.position, targetX: t.x, targetY: t.y, targetPosition: t.position, nested: true };
	}
	const a = centre(source); const b = centre(target);
	const gapX = Math.max(target.x - (source.x + source.width), source.x - (target.x + target.width));
	const gapY = Math.max(target.y - (source.y + source.height), source.y - (target.y + target.height));
	if (gapX >= gapY) {
		const right = b.x >= a.x;
		return {
			sourceX: right ? source.x + source.width : source.x, sourceY: a.y, sourcePosition: right ? Position.Right : Position.Left,
			targetX: right ? target.x : target.x + target.width, targetY: b.y, targetPosition: right ? Position.Left : Position.Right, nested: false,
		};
	}
	const down = b.y >= a.y;
	return {
		sourceX: a.x, sourceY: down ? source.y + source.height : source.y, sourcePosition: down ? Position.Bottom : Position.Top,
		targetX: b.x, targetY: down ? target.y : target.y + target.height, targetPosition: down ? Position.Top : Position.Bottom, nested: false,
	};
}

type Point = { readonly x: number; readonly y: number };
/** Control points of the smooth curve between nodes `index` and `index + 1` (Catmull-Rom). */
function splineHandles(nodes: readonly Point[], index: number): [Point, Point] {
	const a = nodes[index]; const b = nodes[index + 1]; const before = nodes[index - 1] ?? a; const after = nodes[index + 2] ?? b;
	const round = (value: number) => Math.round(value * 100) / 100;
	return [{ x: round(a.x + (b.x - before.x) / 6), y: round(a.y + (b.y - before.y) / 6) }, { x: round(b.x - (after.x - a.x) / 6), y: round(b.y - (after.y - a.y) / 6) }];
}
function segmentMiddle(routing: DesignConnection['routing'], nodes: readonly Point[], index: number): Point {
	const a = nodes[index]; const b = nodes[index + 1];
	if (routing !== 'curve') { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
	const [c, d] = splineHandles(nodes, index);
	return { x: (a.x + 3 * c.x + 3 * d.x + b.x) / 8, y: (a.y + 3 * c.y + 3 * d.y + b.y) / 8 };
}

export const connectionBends = (connection: Pick<DesignConnection, 'points' | 'waypoint'>): readonly Point[] => connection.points?.length ? connection.points : connection.waypoint ? [connection.waypoint] : [];
/** One bend is a `waypoint`, more are `points`; writing both keys keeps them from disagreeing. */
export const bendPatch = (bends: readonly Point[]): Pick<DesignConnection, 'points' | 'waypoint'> => bends.length > 1 ? { points: bends.map(point => ({ x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 })), waypoint: undefined } : { points: undefined, waypoint: bends[0] && { ...bends[0] } };

/** Where the bend handles of a selected line sit: on each bend, and (straight and curved lines) between them to add another. */
export function bendHandles(connection: DesignConnection, source: Point, target: Point, middle: Point): { at: Point; index: number; add: boolean }[] {
	const bends = connectionBends(connection);
	if (!bends.length) { return [{ at: middle, index: 0, add: true }]; }
	const existing = bends.map((at, index) => ({ at, index, add: false }));
	if (connection.routing !== 'straight' && connection.routing !== 'curve') { return existing; }
	const nodes = [source, ...bends, target];
	if (connection.routing === 'curve' && bends.length === 1) {
		// A single bend is one quadratic through the bend at its middle: these are its quarter points.
		const c = { x: 2 * bends[0].x - (source.x + target.x) / 2, y: 2 * bends[0].y - (source.y + target.y) / 2 };
		const at = (t: number) => ({ x: (1 - t) ** 2 * source.x + 2 * t * (1 - t) * c.x + t * t * target.x, y: (1 - t) ** 2 * source.y + 2 * t * (1 - t) * c.y + t * t * target.y });
		return [...existing, { at: at(0.25), index: 0, add: true }, { at: at(0.75), index: 1, add: true }];
	}
	return [...existing, ...nodes.slice(1).map((_, index) => ({ at: segmentMiddle(connection.routing, nodes, index), index, add: true }))];
}

/** One geometry implementation for screen and presentation export. */
export function connectionPath(connection: DesignConnection, sourceX: number, sourceY: number, targetX: number, targetY: number, sides?: { readonly source: Position; readonly target: Position }): [string, number, number, number, number] {
	const sourcePosition = sides?.source ?? (connection.source.kind === 'element' ? portPosition(connection.source.port ?? 'output') : sourceX <= targetX ? Position.Right : Position.Left);
	const targetPosition = sides?.target ?? (connection.target.kind === 'element' ? portPosition(connection.target.port ?? 'input') : sourceX <= targetX ? Position.Left : Position.Right);
	const bends = connection.points ?? [];
	if (bends.length > 1) {
		const nodes = [{ x: sourceX, y: sourceY }, ...bends, { x: targetX, y: targetY }];
		const middle = segmentMiddle(connection.routing, nodes, Math.floor((nodes.length - 1) / 2));
		if (connection.routing === 'straight') { return ['M' + nodes.map(node => `${node.x},${node.y}`).join(' L'), middle.x, middle.y, 0, 0]; }
		if (connection.routing === 'curve') {
			return [`M${sourceX},${sourceY}` + nodes.slice(1).map((node, index) => { const [a, b] = splineHandles(nodes, index); return ` C${a.x},${a.y} ${b.x},${b.y} ${node.x},${node.y}`; }).join(''), middle.x, middle.y, 0, 0];
		}
		const raw = nodes.flatMap((node, index) => index === nodes.length - 1 ? [node] : [node, index % 2 ? { x: node.x, y: nodes[index + 1].y } : { x: nodes[index + 1].x, y: node.y }]);
		return [roundedOrthogonalPath(raw, 5), middle.x, middle.y, 0, 0];
	}
	const wp = connection.waypoint ?? bends[0];
	if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
		const wx = wp.x;
		const wy = wp.y;
		if (connection.routing === 'straight') {
			return [`M${sourceX},${sourceY} L${wx},${wy} L${targetX},${targetY}`, wx, wy, 0, 0];
		}
		if (connection.routing === 'curve') {
			// Quadratic Bezier passing directly through (wx, wy) at t = 0.5.
			const cx = Math.round((2 * wx - (sourceX + targetX) / 2) * 100) / 100;
			const cy = Math.round((2 * wy - (sourceY + targetY) / 2) * 100) / 100;
			return [`M${sourceX},${sourceY} Q${cx},${cy} ${targetX},${targetY}`, wx, wy, 0, 0];
		}
		// Elbow: rounded 90-degree orthogonal route honouring source/target port axes through (wx, wy).
		const sVert = isVertical(sourcePosition);
		const tVert = isVertical(targetPosition);
		let raw: { x: number; y: number }[];
		if (!sVert && !tVert) {
			const minY = Math.min(sourceY, targetY);
			const maxY = Math.max(sourceY, targetY);
			if (Math.abs(sourceY - targetY) > 8 && wy >= minY && wy <= maxY) {
				raw = [{ x: sourceX, y: sourceY }, { x: wx, y: sourceY }, { x: wx, y: wy }, { x: wx, y: targetY }, { x: targetX, y: targetY }];
			} else {
				const sDir = sourcePosition === Position.Left ? -1 : 1;
				const tDir = targetPosition === Position.Left ? -1 : 1;
				const stub = Math.min(24, Math.max(12, Math.abs(targetX - sourceX) / 4));
				const sx = sourceX + sDir * stub;
				const tx = targetX + tDir * stub;
				raw = [{ x: sourceX, y: sourceY }, { x: sx, y: sourceY }, { x: sx, y: wy }, { x: wx, y: wy }, { x: tx, y: wy }, { x: tx, y: targetY }, { x: targetX, y: targetY }];
			}
		} else if (sVert && tVert) {
			const minX = Math.min(sourceX, targetX);
			const maxX = Math.max(sourceX, targetX);
			if (Math.abs(sourceX - targetX) > 8 && wx >= minX && wx <= maxX) {
				raw = [{ x: sourceX, y: sourceY }, { x: sourceX, y: wy }, { x: wx, y: wy }, { x: targetX, y: wy }, { x: targetX, y: targetY }];
			} else {
				const sDir = sourcePosition === Position.Top ? -1 : 1;
				const tDir = targetPosition === Position.Top ? -1 : 1;
				const stub = Math.min(24, Math.max(12, Math.abs(targetY - sourceY) / 4));
				const sy = sourceY + sDir * stub;
				const ty = targetY + tDir * stub;
				raw = [{ x: sourceX, y: sourceY }, { x: sourceX, y: sy }, { x: wx, y: sy }, { x: wx, y: wy }, { x: wx, y: ty }, { x: targetX, y: ty }, { x: targetX, y: targetY }];
			}
		} else {
			const firstBend = sVert ? { x: sourceX, y: wy } : { x: wx, y: sourceY };
			const secondBend = tVert ? { x: targetX, y: wy } : { x: wx, y: targetY };
			raw = [{ x: sourceX, y: sourceY }, firstBend, { x: wx, y: wy }, secondBend, { x: targetX, y: targetY }];
		}
		const d = roundedOrthogonalPath(raw, 5);
		return [d, wx, wy, 0, 0];
	}
	const points = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
	return connection.routing === 'straight' ? getStraightPath(points) : connection.routing === 'curve' ? getBezierPath(points) : getSmoothStepPath({ ...points, borderRadius: 5 });
}

/** Conservative SVG path bounds include curve control points, used by export and focus. */
export function connectionPathBounds(connection: DesignConnection, sourceX: number, sourceY: number, targetX: number, targetY: number, sides?: { readonly source: Position; readonly target: Position }) {
	const values = connectionPath(connection, sourceX, sourceY, targetX, targetY, sides)[0].match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
	const xs = values.filter((_, index) => index % 2 === 0); const ys = values.filter((_, index) => index % 2 === 1);
	const x = Math.min(sourceX, targetX, ...xs); const y = Math.min(sourceY, targetY, ...ys);
	return { x, y, width: Math.max(sourceX, targetX, ...xs) - x, height: Math.max(sourceY, targetY, ...ys) - y };
}

export function connectionDash(connection: DesignConnection) {
	const width = connection.width ?? 1.5;
	return connection.pattern === 'dashed' ? `${width * 4} ${width * 3}` : connection.pattern === 'dotted' ? `${width} ${width * 3}` : undefined;
}
