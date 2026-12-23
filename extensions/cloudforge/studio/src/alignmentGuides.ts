/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
export type GuideBox = { id: string; x: number; y: number; width: number; height: number; parentId?: string };
export type GuideLine = { x1: number; y1: number; x2: number; y2: number; kind?: 'spacing' };
type Span = { start: number; size: number; cross: number; crossSize: number };
type SpacingSnap = { delta: number; pairs: [Span, Span][]; shifted: Span };

/**
 * Equal-spacing snap along one axis: the moving span can sit centred between its nearest
 * neighbours, or repeat a gap that already exists between neighbouring elements in its row.
 * Spans are axis-neutral (start/size along the axis, cross/crossSize across it).
 */
export function spacingSnap(moving: Span, targets: Span[], threshold: number): SpacingSnap | undefined {
	const end = (span: Span) => span.start + span.size;
	const row = targets.filter(span => span.cross < moving.cross + moving.crossSize && span.cross + span.crossSize > moving.cross).sort((a, b) => a.start - b.start);
	let before: Span | undefined;
	for (const span of row) {
		if (end(span) <= moving.start && (!before || end(span) > end(before))) { before = span; }
	}
	const after = row.find(span => span.start >= end(moving));
	const gaps: [Span, Span][] = [];
	// Valid boxes have positive sizes, so an end at or before this start belongs to an earlier span.
	// For matching ends, visit the earliest row entry last to keep the original tie order.
	const byEnd = row.map((span, index) => ({ span, index, end: end(span) }))
		.sort((a, b) => a.end - b.end || b.index - a.index);
	let cursor = 0;
	for (const span of row) {
		while (cursor < byEnd.length && byEnd[cursor].end <= span.start) { cursor++; }
		const previous = byEnd[cursor - 1];
		if (previous && previous.end < span.start) { gaps.push([previous.span, span]); }
	}
	let best: SpacingSnap | undefined;
	const offer = (start: number, pairs: (shifted: Span) => [Span, Span][]) => {
		const delta = start - moving.start;
		if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) { const shifted = { ...moving, start }; best = { delta, pairs: pairs(shifted), shifted }; }
	};
	if (before && after && after.start - end(before) > moving.size) { offer((end(before) + after.start - moving.size) / 2, shifted => [[before, shifted], [shifted, after]]); }
	for (const pair of gaps) {
		const gap = pair[1].start - end(pair[0]);
		if (before) { offer(end(before) + gap, shifted => [[before, shifted], pair]); }
		if (after) { offer(after.start - gap - moving.size, shifted => [[shifted, after], pair]); }
	}
	return best;
}


type Box = Pick<GuideBox, 'x' | 'y' | 'width' | 'height'>;

/** One line for each edge or centre of `box` that others share, running past everything that lines up on it. */
function matchingLines(box: Box, targets: readonly Box[], axis: 'x' | 'y', padding: number, edges: readonly number[] = [0, 0.5, 1]): GuideLine[] {
	const flat = axis === 'x'; const start = (item: Box) => flat ? item.x : item.y; const size = (item: Box) => flat ? item.width : item.height;
	const cross = (item: Box) => flat ? item.y : item.x; const crossEnd = (item: Box) => cross(item) + (flat ? item.height : item.width);
	const shared = (at: number, target: Box) => [0, 0.5, 1].some(part => Math.abs(start(target) + size(target) * part - at) < 0.5);
	// Where both edges line up the centre does too, which goes without saying.
	const both = edges.length === 3 && targets.some(target => shared(start(box), target)) && targets.some(target => shared(start(box) + size(box), target));
	const lines: GuideLine[] = [];
	for (const edge of edges) {
		if (both && edge === 0.5) { continue; }
		const at = start(box) + size(box) * edge; let low = cross(box); let high = crossEnd(box); let found = false;
		for (const target of targets) {
			if (!shared(at, target)) { continue; }
			found = true; low = Math.min(low, cross(target)); high = Math.max(high, crossEnd(target));
		}
		if (found) { lines.push(flat ? { x1: at, x2: at, y1: low - padding, y2: high + padding } : { y1: at, y2: at, x1: low - padding, x2: high + padding }); }
	}
	return lines;
}

/**
 * Guides while one element is resized. Only the edges that moved since `from` can snap: to the edges and
 * centres of other elements, or to the size of another one. `fixed` shows the lines without snapping.
 */
export function resizeGuides(boxes: GuideBox[], id: string, from: Box, zoom: number, fixed = false): { box: Box; lines: GuideLine[] } {
	const byId = new Map(boxes.map(box => [box.id, box])); const box = byId.get(id);
	if (!box) { return { box: from, lines: [] }; }
	const inside = (item: GuideBox | undefined, outer: string) => { const seen = new Set<string>(); for (let at = item?.parentId; at && !seen.has(at); at = byId.get(at)?.parentId) { if (at === outer) { return true; } seen.add(at); } return false; };
	const targets = boxes.filter(item => item.id !== id && item.width > 0 && item.height > 0 && !inside(item, id));
	const scale = Math.max(0.1, Number.isFinite(zoom) ? zoom : 1); const threshold = 6 / scale; const next = { x: box.x, y: box.y, width: box.width, height: box.height }; const lines: GuideLine[] = [];
	for (const axis of ['x', 'y'] as const) {
		const size = axis === 'x' ? 'width' : 'height'; const low = Math.abs(box[axis] - from[axis]) > 0.01; const high = Math.abs(box[axis] + box[size] - from[axis] - from[size]) > 0.01;
		if (!low && !high) { continue; }
		if (!fixed) {
			const edge = low ? box[axis] : box[axis] + box[size]; const other = low ? box[axis] + box[size] : box[axis]; let best: number | undefined;
			const offer = (at: number) => { if (Math.abs(at - edge) <= threshold && (best === undefined || Math.abs(at - edge) < Math.abs(best - edge))) { best = at; } };
			for (const item of targets) {
				for (const part of [0, 0.5, 1]) { offer(item[axis] + item[size] * part); }
				if (item.parentId === box.parentId) { offer(low ? other - item[size] : other + item[size]); }
			}
			if (best !== undefined && Math.abs(best - other) > 1) { next[size] = Math.abs(other - best); if (low) { next[axis] = best; } }
		}
	}
	for (const axis of ['x', 'y'] as const) {
		const size = axis === 'x' ? 'width' : 'height'; const low = Math.abs(box[axis] - from[axis]) > 0.01; const high = Math.abs(box[axis] + box[size] - from[axis] - from[size]) > 0.01;
		if (low || high) { lines.push(...matchingLines(next, targets, axis, 8 / scale, [...(low ? [0] : []), ...(high ? [1] : [])])); }
		// The same size as a neighbour: a measure across both.
		const twin = (low || high) && targets.filter(item => item.parentId === box.parentId && Math.abs(item[size] - next[size]) < 0.5).sort((a, b) => Math.hypot(a.x - next.x, a.y - next.y) - Math.hypot(b.x - next.x, b.y - next.y))[0];
		if (twin) { for (const item of [next, twin]) { lines.push(axis === 'x' ? { x1: item.x, x2: item.x + item.width, y1: item.y - 8 / scale, y2: item.y - 8 / scale, kind: 'spacing' } : { y1: item.y, y2: item.y + item.height, x1: item.x - 8 / scale, x2: item.x - 8 / scale, kind: 'spacing' }); } }
	}
	return { box: next, lines };
}

/** Presentation geometry only. `fixed` shows what lines up without moving anything, for when the grid decides. A selection moves as one unit; container descendants never snap to themselves. */
export function alignmentGuides(boxes: GuideBox[], ids: string[], zoom: number, fixed = false) {
	const selected = new Set(ids); const byId = new Map(boxes.map(box => [box.id, box]));
	function ancestors(box: GuideBox) {
		const result = new Set<string>(); let parent = box.parentId;
		while (parent && !result.has(parent)) { result.add(parent); parent = byId.get(parent)?.parentId; }
		return result;
	}
	const valid = boxes.filter(box => [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0);
	const moving = valid.filter(box => selected.has(box.id) && ![...ancestors(box)].some(id => selected.has(id)));
	const roots = new Set(moving.map(box => box.id));
	if (!moving.length) { return { dx: 0, dy: 0, roots, lines: [] as GuideLine[] }; }
	const parents = new Set(moving.flatMap(box => [...ancestors(box)]));
	const targets = valid.filter(box => !selected.has(box.id) && !parents.has(box.id) && ![...ancestors(box)].some(id => roots.has(id)));
	const x = Math.min(...moving.map(box => box.x)); const y = Math.min(...moving.map(box => box.y));
	const width = Math.max(...moving.map(box => box.x + box.width)) - x; const height = Math.max(...moving.map(box => box.y + box.height)) - y;
	const scale = Math.max(0.1, Number.isFinite(zoom) ? zoom : 1);
	const threshold = fixed ? 0.5 : 6 / scale;
	let horizontal: { delta: number; at: number; box: GuideBox } | undefined;
	let vertical: { delta: number; at: number; box: GuideBox } | undefined;
	for (const box of targets) {
		for (const from of [x + width / 2, x, x + width]) {
			for (const at of [box.x + box.width / 2, box.x, box.x + box.width]) {
				const delta = at - from;
				if (Math.abs(delta) <= threshold && (!vertical || Math.abs(delta) < Math.abs(vertical.delta))) { vertical = { delta, at, box }; }
			}
		}
		for (const from of [y + height / 2, y, y + height]) {
			for (const at of [box.y + box.height / 2, box.y, box.y + box.height]) {
				const delta = at - from;
				if (Math.abs(delta) <= threshold && (!horizontal || Math.abs(delta) < Math.abs(horizontal.delta))) { horizontal = { delta, at, box }; }
			}
		}
	}
	// Equal spacing competes with edge/centre alignment per axis; the closer snap wins.
	const xSpacing = spacingSnap({ start: x, size: width, cross: y, crossSize: height }, targets.map(box => ({ start: box.x, size: box.width, cross: box.y, crossSize: box.height })), threshold);
	const ySpacing = spacingSnap({ start: y, size: height, cross: x, crossSize: width }, targets.map(box => ({ start: box.y, size: box.height, cross: box.x, crossSize: box.width })), threshold);
	if (xSpacing && (!vertical || Math.abs(xSpacing.delta) < Math.abs(vertical.delta))) { vertical = undefined; } else if (xSpacing) { xSpacing.pairs = []; }
	if (ySpacing && (!horizontal || Math.abs(ySpacing.delta) < Math.abs(horizontal.delta))) { horizontal = undefined; } else if (ySpacing) { ySpacing.pairs = []; }
	const dx = fixed ? 0 : vertical?.delta ?? (xSpacing?.pairs.length ? xSpacing.delta : 0); const dy = fixed ? 0 : horizontal?.delta ?? (ySpacing?.pairs.length ? ySpacing.delta : 0); const padding = 8 / scale;
	const lines: GuideLine[] = [];
	// Gap markers sit midway across the overlap of each pair; the moving span also takes the other axis's snap.
	const markers = (snap: SpacingSnap, crossShift: number, horizontalAxis: boolean) => snap.pairs.map(([a, b]): GuideLine => {
		const cross = (span: Span) => span === snap.shifted ? span.cross + crossShift : span.cross;
		const at = (Math.max(cross(a), cross(b)) + Math.min(cross(a) + a.crossSize, cross(b) + b.crossSize)) / 2;
		return horizontalAxis ? { x1: a.start + a.size, x2: b.start, y1: at, y2: at, kind: 'spacing' } : { y1: a.start + a.size, y2: b.start, x1: at, x2: at, kind: 'spacing' };
	});
	if (xSpacing?.pairs.length) { lines.push(...markers(xSpacing, dy, true)); }
	if (ySpacing?.pairs.length) { lines.push(...markers(ySpacing, dx, false)); }
	const moved = { x: x + dx, y: y + dy, width, height };
	if (vertical) { lines.push(...matchingLines(moved, targets, 'x', padding)); }
	if (horizontal) { lines.push(...matchingLines(moved, targets, 'y', padding)); }
	return { dx, dy, roots, lines };
}
