/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Line jumps: where a line crosses another, it can hop over it so the two are not read as joined.

import type { Architecture, Position } from './model.ts';
import { connectionPath } from './connectionGeometry.ts';
import { connectionEnds } from './designConnections.ts';

type Run = readonly [Position, Position];
const JUMP = 6;

/** The straight stretches of a path of M, L and Q commands; the small rounded corners are left out. */
function straightRuns(path: string): Run[] {
	const out: Run[] = []; let at: Position | undefined;
	for (const [, command, rest] of path.matchAll(/([MLQC])([^MLQC]*)/g)) {
		const n = (rest.match(/-?\d+\.?\d*(?:e-?\d+)?/g) ?? []).map(Number); const to = { x: n[n.length - 2], y: n[n.length - 1] };
		if (command === 'L' && at) { out.push([at, to]); }
		at = to;
	}
	return out;
}

function crossing([a, b]: Run, [c, d]: Run): Position | undefined {
	const rx = b.x - a.x; const ry = b.y - a.y; const sx = d.x - c.x; const sy = d.y - c.y; const cross = rx * sy - ry * sx;
	if (Math.abs(cross) < 1e-6) { return undefined; }
	const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / cross; const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / cross;
	return t > 0 && t < 1 && u > 0.001 && u < 0.999 ? { x: a.x + rx * t, y: a.y + ry * t } : undefined;
}

/** For each line that jumps, the points where it crosses another. Of two lines that both jump, only the later one does. */
export function lineCrossings(architecture: Architecture): ReadonlyMap<string, readonly Position[]> {
	const out = new Map<string, Position[]>();
	if (!architecture.connections.some(line => line.jumps)) { return out; }
	const lines = architecture.connections.filter(line => line.origin?.kind !== 'service' && line.routing !== 'curve').flatMap(line => {
		const ends = connectionEnds(architecture, line, 'visual');
		return ends ? [{ line, runs: straightRuns(connectionPath(line, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides)[0]) }] : [];
	});
	lines.forEach(({ line, runs }, index) => {
		if (!line.jumps) { return; }
		const points = lines.flatMap((other, at) => at === index || (other.line.jumps && at > index) ? [] : runs.flatMap(run => other.runs.flatMap(second => crossing(run, second) ?? [])));
		if (points.length) { out.set(line.id, points); }
	});
	return out;
}

/** The path with a small arc over each crossing. A point that is not on the path (any more) is ignored. */
export function withJumps(path: string, points: readonly Position[] | undefined): string {
	if (!points?.length) { return path; }
	let at: Position | undefined;
	return path.replace(/([MLQC])([^MLQC]*)/g, (whole, command: string, rest: string) => {
		const n = (rest.match(/-?\d+\.?\d*(?:e-?\d+)?/g) ?? []).map(Number); const to = { x: n[n.length - 2], y: n[n.length - 1] }; const from = at; at = to;
		if (command !== 'L' || !from) { return whole; }
		const length = Math.hypot(to.x - from.x, to.y - from.y); if (length < JUMP * 3) { return whole; }
		const ux = (to.x - from.x) / length; const uy = (to.y - from.y) / length; let last = JUMP * 1.2; let out = '';
		const along = points.filter(point => Math.abs((point.x - from.x) * uy - (point.y - from.y) * ux) < 0.75).map(point => (point.x - from.x) * ux + (point.y - from.y) * uy).sort((a, b) => a - b);
		for (const distance of along) {
			if (distance - JUMP < last || distance + JUMP > length - JUMP * 1.2) { continue; }
			const p = (d: number) => `${Math.round((from.x + ux * d) * 100) / 100},${Math.round((from.y + uy * d) * 100) / 100}`;
			// The hop goes up on a line running across, and to the right on one running down, whichever way it was drawn.
			const sweep = Math.abs(ux) >= Math.abs(uy) ? (ux > 0 ? 1 : 0) : uy > 0 ? 1 : 0;
			out += `L${p(distance - JUMP)} A${JUMP},${JUMP} 0 0 ${sweep} ${p(distance + JUMP)} `; last = distance + JUMP;
		}
		return out + whole;
	});
}
