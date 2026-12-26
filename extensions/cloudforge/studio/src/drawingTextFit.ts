/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { fontStack, fontWidth } from './fonts.ts';
import type { BoardItem } from './model.ts';
import { noteTagLayout } from './noteTags.ts';

export const DRAWING_LINE_HEIGHT = 1.35;
export const DRAWING_MIN_FONT = 8;
/** How small and large text can get when a selection is resized; the font size list has a narrower choice. */
export const fontLimits = { min: 2, max: 512 };
export const DRAWING_PLACEHOLDER = 'Double-click to add text';

/** Sticky notes and shapes keep their text in the middle until someone aligns it, as in Miro; other drawings start top left. */
export const drawingTextAlign = (item: Pick<BoardItem, 'kind' | 'textAlign'>) => item.textAlign ?? (item.kind === 'shape' || item.kind === 'note' || item.kind === 'icon' ? 'center' : 'left');
export const drawingVerticalAlign = (item: Pick<BoardItem, 'kind' | 'verticalAlign'>) => item.verticalAlign ?? (item.kind === 'shape' || item.kind === 'note' ? 'middle' : 'top');

/** Average glyph width factor by font family (slightly conservative so SVG and pre-paint estimates avoid overflow). */
function charWidthRatio(fontFamily: BoardItem['fontFamily'], bold?: boolean): number {
	const base = fontWidth(fontFamily);
	return bold ? base * 1.06 : base;
}

let measuring: { context: CanvasRenderingContext2D; family: string } | null | undefined;

/** How wide one line of text is: measured with the real font in the browser, estimated elsewhere. */
export function textWidth(text: string, size: number, fontFamily?: BoardItem['fontFamily'], bold?: boolean): number {
	if (measuring === undefined) {
		const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
		measuring = context && { context, family: getComputedStyle(document.body).fontFamily };
	}
	if (!measuring) { return text.length * size * charWidthRatio(fontFamily, bold); }
	const family = (fontFamily ?? 'sans') === 'sans' ? measuring.family : fontStack(fontFamily);
	measuring.context.font = `${bold ? 700 : 400} ${size}px ${family}`;
	return measuring.context.measureText(text).width;
}

/** The padding round the text of a mind-map node. */
export const mindPadding = (item: Pick<BoardItem, 'mind'>) => { const scale = mindScale(item); return item.mind?.shape ? { x: 16 * scale, y: 9 * scale } : { x: 6 * scale, y: 5 * scale }; };
/** How much larger than at first a mind-map node was made. */
export const mindScale = (item: Pick<BoardItem, 'mind'>) => item.mind?.scale ?? 1;

/** The text of a mind-map node broken into lines of about 28 characters, whatever the text size. */
export function mindTextLines(item: Pick<BoardItem, 'kind' | 'text' | 'fontSize' | 'fontFamily' | 'bold' | 'width' | 'height'>): string[] {
	const size = drawingTargetFontSize(item); const wide = (text: string) => textWidth(text, size, item.fontFamily, item.bold); const limit = size * 16;
	return item.text.split('\n').flatMap(paragraph => {
		const lines: string[] = []; let current = '';
		for (const word of paragraph.split(/\s+/).filter(Boolean)) {
			if (current && wide(current + ' ' + word) > limit) { lines.push(current); current = ''; }
			let rest = word;
			while (!current && wide(rest) > limit && rest.length > 1) { let cut = rest.length - 1; while (cut > 1 && wide(rest.slice(0, cut)) > limit) { cut--; } lines.push(rest.slice(0, cut)); rest = rest.slice(cut); }
			current = current ? current + ' ' + rest : rest;
		}
		return [...lines, current];
	});
}

/** Fractional [top, right, bottom, left] safe-text insets per flowchart/basic shape outline. */
export function shapeTextInsets(shape?: BoardItem['shape']): readonly [number, number, number, number] {
	switch (shape) {
		case 'diamond':
		case 'decision':
			return [0.25, 0.25, 0.25, 0.25];
		case 'triangle':
			return [0.38, 0.24, 0.12, 0.24];
		case 'pentagon':
			return [0.24, 0.22, 0.14, 0.22];
		case 'hexagon':
		case 'preparation':
		case 'data':
		case 'manual':
			return [0.16, 0.22, 0.16, 0.22];
		case 'database':
			return [0.28, 0.14, 0.14, 0.14];
		case 'star':
			return [0.38, 0.3, 0.3, 0.3];
		case 'speech':
			return [0.1, 0.1, 0.32, 0.1];
		case 'cloud':
			return [0.32, 0.18, 0.18, 0.18];
		case 'arrow-right':
			return [0.3, 0.2, 0.3, 0.08];
		case 'arrow-both':
			return [0.32, 0.18, 0.32, 0.18];
		case 'chevron':
			return [0.12, 0.24, 0.12, 0.26];
		case 'document':
			return [0.14, 0.14, 0.24, 0.14];
		case 'rectangle':
		case 'process':
			return [0.12, 0.12, 0.12, 0.12];
		case 'subprocess':
			return [0.12, 0.2, 0.12, 0.2];
		case 'multi-document':
			return [0.24, 0.24, 0.26, 0.08];
		case 'multi-process':
			return [0.3, 0.24, 0.08, 0.08];
		case 'process-lined':
		case 'process-divided':
		case 'section':
		case 'browser':
			return [0.3, 0.1, 0.1, 0.1];
		case 'arrow-left':
			return [0.3, 0.08, 0.3, 0.2];
		case 'annotation-right':
			return [0.12, 0.02, 0.12, 0.38];
		case 'annotation-left':
			return [0.12, 0.38, 0.12, 0.02];
		case 'annotation':
			return [0.08, 0.04, 0.08, 0.1];
		case 'right-triangle':
			return [0.48, 0.44, 0.08, 0.08];
		case 'merge':
		case 'collate':
			return [0.1, 0.26, 0.5, 0.26];
		case 'extract':
			return [0.42, 0.26, 0.1, 0.26];
		case 'disk':
			return [0.42, 0.1, 0.12, 0.1];
		case 'bucket':
			return [0.3, 0.2, 0.12, 0.2];
		case 'callout-square':
			return [0.1, 0.1, 0.32, 0.1];
		case 'callout-oval':
			return [0.16, 0.18, 0.36, 0.18];
		case 'callout-thought':
			return [0.24, 0.2, 0.36, 0.16];
		case 'callout-right':
			return [0.1, 0.28, 0.1, 0.1];
		case 'callout-left':
			return [0.1, 0.1, 0.1, 0.28];
		case 'callout-up':
			return [0.32, 0.1, 0.1, 0.1];
		case 'callout-down':
			return [0.1, 0.1, 0.32, 0.1];
		case 'monitor-screen':
			return [0.1, 0.1, 0.32, 0.1];
		case 'person':
		case 'actor':
		case 'server-rack':
		case 'lock-shape':
			// The figure fills the box, so its caption sits underneath.
			return [1.02, 0, -0.3, 0];
		default:
			return [0.18, 0.18, 0.18, 0.18];
	}
}

/** Figures (person, server, lock) carry their caption underneath, on the canvas itself. */
export const captionsBelow = (shape?: BoardItem['shape']) => shapeTextInsets(shape)[0] > 1;

/** Inner content box dimensions available for drawing text, matching CSS `.drawing-content` insets. */
export function drawingTextBox(item: Pick<BoardItem, 'kind' | 'shape' | 'width' | 'height' | 'tags' | 'mind'>): {
	width: number; height: number; insetX: number; insetY: number;
	insetTop: number; insetRight: number; insetBottom: number; insetLeft: number;
} {
	if (item.kind === 'shape') {
		const [topFrac, rightFrac, bottomFrac, leftFrac] = shapeTextInsets(item.shape);
		const insetTop = item.height * topFrac;
		const insetRight = item.width * rightFrac;
		const insetBottom = item.height * bottomFrac;
		const insetLeft = item.width * leftFrac;
		return {
			width: Math.max(16, item.width - insetLeft - insetRight),
			height: Math.max(16, item.height - insetTop - insetBottom),
			insetX: (insetLeft + insetRight) / 2,
			insetY: (insetTop + insetBottom) / 2,
			insetTop, insetRight, insetBottom, insetLeft,
		};
	}
	if (item.kind === 'frame') {
		return { width: Math.max(16, item.width), height: Math.max(16, item.height), insetX: 0, insetY: 0, insetTop: 0, insetRight: 0, insetBottom: 0, insetLeft: 0 };
	}
	if (item.mind) {
		const { x, y } = mindPadding(item);
		return { width: Math.max(16, item.width - x * 2), height: Math.max(8, item.height - y * 2), insetX: x, insetY: y, insetTop: y, insetRight: x, insetBottom: y, insetLeft: x };
	}
	const inset = 16;
	const insetBottom = inset + noteTagLayout(item).reserved;
	return { width: Math.max(16, item.width - inset * 2), height: Math.max(16, item.height - inset - insetBottom), insetX: inset, insetY: (inset + insetBottom) / 2, insetTop: inset, insetRight: inset, insetBottom, insetLeft: inset };
}

/**
 * Target upper-bound font size before box-fitting:
 * - Sticky notes (`note`) default to Miro-style `Auto` scaling when `fontSize` is unset:
 *   calm 16px for empty placeholder text, or proportionally scaled up to ~42% of inner height for authored text.
 * - Explicit `fontSize` acts as the desired / ceiling font size so text fits at the exact chosen size when it fits,
 *   and scales down cleanly rather than spilling outside the sticky note or shape when the box is too small.
 */
export function drawingTargetFontSize(item: Pick<BoardItem, 'kind' | 'fontSize' | 'text' | 'width' | 'height' | 'tags'>): number {
	if (item.fontSize !== undefined) { return item.fontSize; }
	if (item.kind === 'text') { return 20; }
	if (item.kind === 'frame' || item.kind === 'icon') { return 12; }
	if (item.kind === 'note') {
		if (!item.text.trim()) { return 16; }
		const { height } = drawingTextBox(item);
		return Math.max(16, Math.min(128, Math.round(height * 0.42)));
	}
	return 16;
}

/** Word-aware line wrapping; only breaks mid-word when a single token exceeds `maxChars`. */
export function wrapTextLines(text: string, maxChars: number): { lines: string[]; forcedBreak: boolean } {
	const limit = Math.max(1, maxChars);
	const lines: string[] = [];
	let forcedBreak = false;
	for (const paragraph of text.split('\n')) {
		if (!paragraph) { lines.push(''); continue; }
		const words = paragraph.split(/(\s+)/);
		let current = '';
		for (const token of words) {
			if (!token) { continue; }
			if (/^\s+$/.test(token)) {
				if (current && current.length + token.length <= limit) { current += token; }
				continue;
			}
			if (!current) {
				if (token.length <= limit) {
					current = token;
				} else {
					forcedBreak = true;
					let rest = token;
					while (rest.length > limit) { lines.push(rest.slice(0, limit)); rest = rest.slice(limit); }
					current = rest;
				}
			} else if (current.length + token.length <= limit) {
				current += token;
			} else {
				lines.push(current.trimEnd());
				if (token.length <= limit) {
					current = token;
				} else {
					forcedBreak = true;
					let rest = token;
					while (rest.length > limit) { lines.push(rest.slice(0, limit)); rest = rest.slice(limit); }
					current = rest;
				}
			}
		}
		lines.push(current.trimEnd());
	}
	return { lines: lines.length ? lines : [''], forcedBreak };
}

/**
 * Deterministic font-size fit inside `(innerWidth, innerHeight)` for sticky notes and shapes.
 * Used both as the zero-flash initial size in `DrawingText` and for portable SVG/PNG/PDF exports.
 */
export function fitDrawingFontSize(
	text: string,
	innerWidth: number,
	innerHeight: number,
	options: { maxFont: number; minFont?: number; lineHeight?: number; fontFamily?: BoardItem['fontFamily']; bold?: boolean }
): { fontSize: number; lines: string[] } {
	const minFont = Math.min(options.minFont ?? DRAWING_MIN_FONT, options.maxFont);
	const maxFont = Math.max(minFont, options.maxFont);
	const lineHeight = options.lineHeight ?? DRAWING_LINE_HEIGHT;
	const ratio = charWidthRatio(options.fontFamily, options.bold);
	const sample = text || DRAWING_PLACEHOLDER;

	const fitsAt = (size: number): { ok: boolean; lines: string[] } => {
		const maxChars = Math.max(1, Math.floor(innerWidth / (size * ratio)));
		const { lines, forcedBreak } = wrapTextLines(sample, maxChars);
		const totalHeight = lines.length * size * lineHeight;
		return { ok: !forcedBreak && totalHeight <= innerHeight + 0.5, lines };
	};

	const atMax = fitsAt(maxFont);
	if (atMax.ok) { return { fontSize: maxFont, lines: atMax.lines }; }

	let lo = minFont;
	let hi = maxFont;
	let best = minFont;
	while (lo <= hi) {
		const mid = Math.floor((lo + hi) / 2);
		if (fitsAt(mid).ok) {
			best = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	const maxChars = Math.max(1, Math.floor(innerWidth / (best * ratio)));
	return { fontSize: best, lines: wrapTextLines(sample, maxChars).lines };
}

/** Resolve fitted font size and wrapped lines for any `BoardItem` (notes and shapes auto-fit; text and frame keep exact size). */
export function resolveDrawingTypography(item: Pick<BoardItem, 'kind' | 'tags' | 'shape' | 'text' | 'fontSize' | 'fontFamily' | 'bold' | 'width' | 'height' | 'mind'>): { fontSize: number; lines: string[] } {
	const maxFont = drawingTargetFontSize(item);
	if (item.mind) { return { fontSize: maxFont, lines: mindTextLines(item) }; }
	const box = drawingTextBox(item);
	if (item.kind === 'note' || item.kind === 'shape') {
		return fitDrawingFontSize(item.text, box.width, box.height, { maxFont, fontFamily: item.fontFamily, bold: item.bold });
	}
	const ratio = charWidthRatio(item.fontFamily, item.bold);
	const maxChars = Math.max(1, Math.floor(box.width / (maxFont * ratio)));
	return { fontSize: maxFont, lines: wrapTextLines(item.text, maxChars).lines };
}
