/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// PowerPoint export: each slide frame becomes a 16:9 slide made of real shapes, lines, text and
// pictures that can be edited in PowerPoint. Without slide frames the whole design is one slide.
// No DOM here; powerPointFile.ts draws the icons in the browser.

import { withPlainTables } from './schema.ts';
import { officeFont } from './fonts.ts';
import { mindBorder, mindBranches, mindCorner, withoutHiddenNodes } from './mindMap.ts';
import { lineHead, type ArrowHeadId, type LinePattern } from './arrowHeads.ts';
import { sceneOrder } from './canvasOperations.ts';
import { connectionPath } from './connectionGeometry.ts';
import { connectionEnds } from './designConnections.ts';
import { DRAWING_LINE_HEIGHT, captionsBelow, drawingTextAlign, drawingTextBox, drawingVerticalAlign, resolveDrawingTypography } from './drawingTextFit.ts';
import { resourceDefinition } from './fixture.ts';
import { frameScopeIcon } from './frameScope.ts';
import { withCardText } from './elementDocs.ts';
import { drawingIcon } from './ownShapes.ts';
import { laneBoxes, laneTitleSize } from './swimlanes.ts';
import { lineCrossings, withJumps } from './lineJumps.ts';
import { inkDefaults } from './ink.ts';
import type { Architecture, BoardItem, DesignConnection, Resource } from './model.ts';
import { NOTE_TAG_FONT, NOTE_TAG_TEXT, chipText, noteTagLayout } from './noteTags.ts';
import { copiesReach, copiesView } from './copies.ts';
import { containerIconSize, resourceIconSize } from './resourceGeometry.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { isIconContainer, isResourceContainer, resourceDimensions } from './resourceHierarchy.ts';
import { isOpenShape, shapeDefaults, shapeDefinition, shapeTextColor } from './shapes.ts';
import { slideFrames } from './slideFrames.ts';
import { writeZip, type ZipEntry } from './zipArchive.ts';
import { resourceTitle } from './resourceNaming.ts';

const SLIDE = { width: 12192000, height: 6858000 };
const INK = '#1d2233';
const TEXT = '#203049';

type Box = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type Segment = { type: 'M' | 'L' | 'Q' | 'C'; points: Point[] } | { type: 'Z'; points: Point[] };

const xml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);

/** An SVG arc as cubic curves (the W3C endpoint-to-centre conversion). */
function arcToCurves(from: Point, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, to: Point): Segment[] {
	if (!rx || !ry || (from.x === to.x && from.y === to.y)) { return [{ type: 'L', points: [to] }]; }
	const phi = turn * Math.PI / 180; const cos = Math.cos(phi); const sin = Math.sin(phi);
	const dx = (from.x - to.x) / 2; const dy = (from.y - to.y) / 2;
	const x1 = cos * dx + sin * dy; const y1 = -sin * dx + cos * dy;
	let a = Math.abs(rx); let b = Math.abs(ry);
	const grow = Math.sqrt((x1 / a) ** 2 + (y1 / b) ** 2);
	if (grow > 1) { a *= grow; b *= grow; }
	const under = Math.max(0, (a * a * b * b - a * a * y1 * y1 - b * b * x1 * x1) / (a * a * y1 * y1 + b * b * x1 * x1));
	const k = (large === sweep ? -1 : 1) * Math.sqrt(under);
	const cx1 = k * a * y1 / b; const cy1 = -k * b * x1 / a;
	const centre = { x: cos * cx1 - sin * cy1 + (from.x + to.x) / 2, y: sin * cx1 + cos * cy1 + (from.y + to.y) / 2 };
	const start = Math.atan2((y1 - cy1) / b, (x1 - cx1) / a);
	let sweepAngle = Math.atan2((-y1 - cy1) / b, (-x1 - cx1) / a) - start;
	if (sweep && sweepAngle < 0) { sweepAngle += Math.PI * 2; }
	if (!sweep && sweepAngle > 0) { sweepAngle -= Math.PI * 2; }
	const pieces = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2) - 1e-9));
	const step = sweepAngle / pieces; const reach = 4 / 3 * Math.tan(step / 4);
	const at = (px: number, py: number): Point => ({ x: centre.x + cos * a * px - sin * b * py, y: centre.y + sin * a * px + cos * b * py });
	return Array.from({ length: pieces }, (_, index) => {
		const t0 = start + index * step; const t1 = t0 + step;
		return {
			type: 'C' as const, points: [
				at(Math.cos(t0) - reach * Math.sin(t0), Math.sin(t0) + reach * Math.cos(t0)),
				at(Math.cos(t1) + reach * Math.sin(t1), Math.sin(t1) - reach * Math.cos(t1)),
				index === pieces - 1 ? to : at(Math.cos(t1), Math.sin(t1)),
			]
		};
	});
}

/** Reads the absolute SVG path commands the Studio draws with. */
export function readPath(path: string): Segment[] {
	const out: Segment[] = []; let at: Point = { x: 0, y: 0 }; let start = at;
	for (const [, command, rest] of path.matchAll(/([MLHVCQAZ])([^MLHVCQAZ]*)/g)) {
		const n = (rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []).map(Number);
		const size = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7, Z: 0 }[command]!;
		if (command === 'Z') { out.push({ type: 'Z', points: [] }); at = start; continue; }
		for (let i = 0; i + size <= n.length; i += size) {
			if (command === 'A') {
				const to = { x: n[i + 5], y: n[i + 6] };
				out.push(...arcToCurves(at, n[i], n[i + 1], n[i + 2], !!n[i + 3], !!n[i + 4], to)); at = to; continue;
			}
			const points = command === 'H' ? [{ x: n[i], y: at.y }] : command === 'V' ? [{ x: at.x, y: n[i] }]
				: Array.from({ length: size / 2 }, (_, index) => ({ x: n[i + index * 2], y: n[i + index * 2 + 1] }));
			const type = command === 'M' && i === 0 ? 'M' : command === 'C' || command === 'Q' ? command : 'L';
			out.push({ type, points }); at = points[points.length - 1];
			if (type === 'M') { start = at; }
		}
	}
	return out;
}

/** Points along a path, close enough together to see where a line runs. */
function alongPath(segments: readonly Segment[]): Point[] {
	const out: Point[] = []; let from: Point = { x: 0, y: 0 };
	for (const { points } of segments) {
		if (!points.length) { continue; }
		const all = [from, ...points];
		if (out.length) {
			for (let step = 1; step <= 16; step++) {
				let line = all; const t = step / 16;
				while (line.length > 1) { line = line.slice(1).map((point, index) => ({ x: line[index].x + (point.x - line[index].x) * t, y: line[index].y + (point.y - line[index].y) * t })); }
				out.push(line[0]);
			}
		} else { out.push(points[0]); }
		from = points[points.length - 1];
	}
	return out;
}

function colourXml(value: string | undefined, fallback: string, opacity = 1): string {
	const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
	let text = (value ?? fallback).trim().toLowerCase(); text = named[text] ?? text;
	if (text === 'transparent' || text === 'none') { return ''; }
	let alpha = opacity; let hex = '';
	const rgb = /^rgba?\(([^)]+)\)$/.exec(text);
	if (rgb) {
		const parts = rgb[1].split(/[,\s/]+/).filter(Boolean);
		hex = parts.slice(0, 3).map(part => Math.max(0, Math.min(255, Math.round(Number(part) || 0))).toString(16).padStart(2, '0')).join('');
		if (parts[3]) { alpha *= Number(parts[3]) || 0; }
	} else if (/^#[0-9a-f]{3,4}$/.test(text)) { hex = [...text.slice(1)].map(digit => digit + digit).join(''); } else if (/^#([0-9a-f]{6}|[0-9a-f]{8})$/.test(text)) { hex = text.slice(1); } else {
		return value === fallback ? '' : colourXml(fallback, fallback, opacity);
	}
	if (hex.length === 8) { alpha *= parseInt(hex.slice(6), 16) / 255; hex = hex.slice(0, 6); }
	return `<a:solidFill><a:srgbClr val="${hex.toUpperCase()}">${alpha < 1 ? `<a:alpha val="${Math.round(Math.max(0, alpha) * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`;
}

const DASHES: Record<LinePattern, string> = { solid: 'solid', dashed: 'dash', dotted: 'sysDot', 'long-dash': 'lgDash', 'dash-dot': 'dashDot', 'dash-dot-dot': 'lgDashDotDot' };
const HEADS: Record<ArrowHeadId, string> = {
	'triangle': 'triangle', 'open': 'arrow', 'triangle-hollow': 'triangle', 'circle': 'oval', 'circle-hollow': 'oval', 'diamond': 'diamond', 'diamond-hollow': 'diamond', 'bar': 'none', 'many': 'none',
	'stealth': 'stealth', 'stealth-hollow': 'stealth', 'needle': 'triangle', 'double': 'triangle', 'open-double': 'arrow', 'half-top': 'arrow', 'half-bottom': 'arrow', 'tail': 'none', 'stop': 'triangle', 'square': 'diamond', 'square-hollow': 'diamond', 'target': 'oval', 'socket': 'none', 'cross': 'none', 'slash': 'none', 'only-one': 'none', 'zero-one': 'none', 'one-many': 'none', 'zero-many': 'none',
};

interface TextStyle { size: number; colour: string; bold?: boolean; italic?: boolean; underline?: boolean; font?: BoardItem['fontFamily']; align?: 'left' | 'center' | 'right'; anchor?: 'top' | 'middle' | 'bottom'; opacity?: number; insets?: readonly [number, number, number, number]; wrap?: boolean }

/** Writes one slide's elements, mapping canvas positions onto the slide. */
class SlideWriter {
	readonly body: string[] = [];
	readonly pictures: string[] = [];
	private id = 1;
	private readonly scale: number;
	private readonly left: number;
	private readonly top: number;
	constructor(view: Box) {
		this.scale = Math.min(SLIDE.width / view.width, SLIDE.height / view.height);
		this.left = view.x - (SLIDE.width / this.scale - view.width) / 2;
		this.top = view.y - (SLIDE.height / this.scale - view.height) / 2;
	}
	private size(value: number) { return Math.max(0, Math.round(value * this.scale)); }
	private points(value: number) { return Math.max(100, Math.min(400000, Math.round(value * this.scale / 127))); }
	private place(box: Box, rotation = 0, extra = '') {
		return `<a:xfrm${rotation ? ` rot="${Math.round(((rotation % 360) + 360) % 360 * 60000)}"` : ''}${extra}><a:off x="${Math.round((box.x - this.left) * this.scale)}" y="${Math.round((box.y - this.top) * this.scale)}"/><a:ext cx="${this.size(box.width)}" cy="${this.size(box.height)}"/></a:xfrm>`;
	}
	private named(name: string, description = '') { return `<p:cNvPr id="${++this.id}" name="${xml(name.slice(0, 120) || 'Element')}"${description ? ` descr="${xml(description)}"` : ''}/>`; }
	private line(colour: string, width: number, style: LinePattern = 'solid', ends = '', round = true) {
		if (!colour) { return '<a:ln><a:noFill/></a:ln>'; }
		return `<a:ln w="${Math.max(1, Math.min(20116800, this.size(width)))}"${round ? ' cap="rnd"' : ''}>${colour}<a:prstDash val="${DASHES[style]}"/><a:round/>${ends}</a:ln>`;
	}
	/** The outline of a path given in a 0-`units` square, stretched to its element. */
	private geometry(segments: readonly Segment[], width: number, height: number, factor: (point: Point) => Point, open: boolean) {
		const names = { M: 'moveTo', L: 'lnTo', Q: 'quadBezTo', C: 'cubicBezTo' } as const;
		const write = (part: readonly Segment[]) => part.map(segment => segment.type === 'Z' ? '<a:close/>' : `<a:${names[segment.type]}>${segment.points.map(factor).map(point => `<a:pt x="${Math.round(point.x)}" y="${Math.round(point.y)}"/>`).join('')}</a:${names[segment.type]}>`).join('');
		const path = (part: readonly Segment[], paint = '') => `<a:path w="${Math.max(1, Math.round(width))}" h="${Math.max(1, Math.round(height))}"${paint}>${write(part)}</a:path>`;
		const pieces: Segment[][] = [];
		for (const segment of segments) { if (segment.type === 'M' || !pieces.length) { pieces.push([]); } pieces[pieces.length - 1].push(segment); }
		const closed = pieces.filter(piece => piece[piece.length - 1].type === 'Z'); const loose = pieces.filter(piece => !closed.includes(piece));
		// PowerPoint cuts a hole where two outlines of one path overlap. That is right for a ring, but not
		// for a detail line across a shape, so detail lines are filled apart and the outline goes on top.
		const paths = open ? path(segments, ' fill="none"') : !loose.length || pieces.length === 1 ? path(segments)
			: [...(closed.length ? [closed.flat()] : []), ...loose].map(part => path(part, ' stroke="0"')).join('') + path(segments, ' fill="none"');
		return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${paths}</a:pathLst></a:custGeom>`;
	}
	private textBody(text: string, style: TextStyle) {
		const [top, right, bottom, left] = (style.insets ?? [0, 0, 0, 0]).map(value => this.size(value));
		const font = officeFont(style.font);
		const run = `lang="en-GB" sz="${this.points(style.size)}" b="${style.bold ? 1 : 0}" i="${style.italic ? 1 : 0}"${style.underline ? ' u="sng"' : ''}`;
		const look = `${colourXml(style.colour, TEXT, style.opacity)}<a:latin typeface="${font}"/><a:cs typeface="${font}"/>`;
		const align = { left: 'l', center: 'ctr', right: 'r' }[style.align ?? 'left'];
		const paragraphs = text.split('\n').map(line => `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:pPr>${line ? `<a:r><a:rPr ${run}>${look}</a:rPr><a:t>${xml(line)}</a:t></a:r>` : ''}<a:endParaRPr ${run}/></a:p>`).join('');
		return `<p:txBody><a:bodyPr wrap="${style.wrap === false ? 'none' : 'square'}" lIns="${left}" tIns="${top}" rIns="${right}" bIns="${bottom}" anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[style.anchor ?? 'top']}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody>`;
	}
	private emptyText = '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-GB"/></a:p></p:txBody>';
	text(name: string, text: string, box: Box, style: TextStyle, rotation = 0) {
		this.body.push(`<p:sp><p:nvSpPr>${this.named(name)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${this.place(box, rotation)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>${this.textBody(text, style)}</p:sp>`);
	}
	/** A rectangle, or any drawn outline when `path` is given (in the 0-100 square shapes are drawn in). */
	shape(name: string, box: Box, look: { fill: string; stroke: string; width: number; dash?: BoardItem['strokeStyle']; corner?: number; path?: string; open?: boolean }, rotation = 0, text?: { value: string; style: TextStyle }) {
		const outline = look.path !== undefined
			? this.geometry(readPath(look.path), 100000, 100000, point => ({ x: point.x * 1000, y: point.y * 1000 }), !!look.open)
			: look.corner ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(0.5, look.corner / Math.max(1, Math.min(box.width, box.height))) * 100000)}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
		this.body.push(`<p:sp><p:nvSpPr>${this.named(name)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${this.place(box, rotation)}${outline}${look.fill || '<a:noFill/>'}${this.line(look.stroke, look.width, look.dash)}</p:spPr>${text ? this.textBody(text.value, text.style) : this.emptyText}</p:sp>`);
	}
	picture(name: string, icon: string, box: Box, rotation = 0, opacity = 1) {
		let index = this.pictures.indexOf(icon);
		if (index < 0) { index = this.pictures.push(icon) - 1; }
		this.body.push(`<p:pic><p:nvPicPr>${this.named(name, name)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId${index + 2}">${opacity < 1 ? `<a:alphaModFix amt="${Math.round(opacity * 100000)}"/>` : ''}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${this.place(box, rotation)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
	}
	connection(connection: DesignConnection, segments: readonly Segment[]) {
		const points = segments.flatMap(segment => segment.points); if (points.length < 2) { return; }
		const x = Math.min(...points.map(point => point.x)); const y = Math.min(...points.map(point => point.y));
		const box = { x, y, width: Math.max(...points.map(point => point.x)) - x, height: Math.max(...points.map(point => point.y)) - y };
		const ends = (['start', 'end'] as const).map(end => { const head = lineHead(connection, end); const type = head ? HEADS[head.id] : 'none'; return `<a:${end === 'start' ? 'headEnd' : 'tailEnd'} type="${type}"${type === 'none' ? '' : ' w="med" len="med"'}/>`; }).join('');
		const straight = segments.length === 2 && segments[1].type === 'L';
		const flip = straight ? `${points[1].x < points[0].x ? ' flipH="1"' : ''}${points[1].y < points[0].y ? ' flipV="1"' : ''}` : '';
		const outline = straight ? '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>'
			: this.geometry(segments, this.size(box.width), this.size(box.height), point => ({ x: (point.x - x) * this.scale, y: (point.y - y) * this.scale }), true);
		const look = `<p:spPr>${this.place(box, 0, flip)}${outline}<a:noFill/>${this.line(colourXml(connection.stroke, INK), connection.width ?? 1.5, connection.pattern, ends)}</p:spPr>`;
		// Bent and curved lines are freeforms: apps other than PowerPoint route a connector again and lose the bends.
		this.body.push(straight ? `<p:cxnSp><p:nvCxnSpPr>${this.named(connection.label || 'Line')}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>${look}</p:cxnSp>`
			: `<p:sp><p:nvSpPr>${this.named(connection.label || 'Line')}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>${look}${this.emptyText}</p:sp>`);
	}
}

function turned(box: Box, around: Box, rotation: number): Box {
	if (!rotation) { return box; }
	const angle = rotation * Math.PI / 180; const cx = around.x + around.width / 2; const cy = around.y + around.height / 2;
	const dx = box.x + box.width / 2 - cx; const dy = box.y + box.height / 2 - cy;
	return { ...box, x: cx + dx * Math.cos(angle) - dy * Math.sin(angle) - box.width / 2, y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) - box.height / 2 };
}

const itemIcon = (item: BoardItem) => item.kind === 'icon' ? drawingIcon(item) : frameScopeIcon(item);

function writeItem(slide: SlideWriter, item: BoardItem) {
	const box: Box = { ...item.positions.visual, width: item.width, height: item.height }; const turn = item.rotation ?? 0; const opacity = item.opacity ?? 1;
	const icon = itemIcon(item);
	if (item.kind === 'ink') {
		slide.shape('Drawing', box, { fill: '', stroke: colourXml(item.strokeColor, INK, opacity), width: item.strokeWidth ?? inkDefaults.strokeWidth, dash: item.strokeStyle, path: item.path ?? '', open: true }, turn);
		return;
	}
	if (item.kind === 'icon') {
		if (icon) { slide.picture(item.text || 'Icon', icon, box, turn, opacity); }
		if (item.text) {
			const size = item.fontSize ?? 12; const width = Math.max(160, item.width);
			slide.text(item.text, item.text, turned({ x: box.x + (box.width - width) / 2, y: box.y + box.height + 4, width, height: size * 1.6 }, box, turn), { size, colour: item.textColor ?? TEXT, bold: item.bold, italic: item.italic, align: 'center', opacity }, turn);
		}
		return;
	}
	const fill = item.fill ?? (item.kind === 'note' ? '#fff0b5' : item.kind === 'shape' ? shapeDefaults(item.shape, INK).fill : item.mind?.shape ? '#ffffff' : 'transparent');
	const stroke = item.kind === 'text' && !item.mind?.shape ? '' : colourXml(item.strokeColor, item.kind === 'shape' ? shapeDefaults(item.shape, INK).stroke : item.mind ? INK : '#b8c6dc', opacity);
	const style: TextStyle = {
		size: resolveDrawingTypography(item).fontSize, bold: item.bold, italic: item.italic, underline: item.underline, font: item.fontFamily, opacity,
		colour: item.textColor ?? (item.kind === 'text' || item.kind === 'frame' || (item.kind === 'shape' && (isOpenShape(item.shape) || captionsBelow(item.shape))) ? TEXT : shapeTextColor(fill)),
		align: drawingTextAlign(item), anchor: drawingVerticalAlign(item),
	};
	if (item.kind === 'frame') {
		if (item.containerStyle !== 'icon') { slide.shape(item.text || 'Frame', box, { fill: colourXml(fill, 'transparent', opacity), stroke, width: item.strokeWidth ?? 1, dash: item.strokeStyle ?? 'dashed', corner: 8 }); }
		for (const lane of (item.containerStyle === 'icon' ? [] : laneBoxes(item))) {
			const rows = item.lanes!.direction === 'rows'; const at = { x: box.x + lane.x, y: box.y + lane.y, width: lane.width, height: lane.height }; const line = colourXml(item.strokeColor, '#b8c6dc', opacity);
			slide.shape(lane.title || 'Lane', at, { fill: '', stroke: line, width: item.strokeWidth ?? 1 });
			slide.shape(lane.title + ' heading', rows ? { ...at, width: laneTitleSize } : { ...at, height: laneTitleSize }, { fill: colourXml('#eef0f6', '#eef0f6', opacity), stroke: line, width: item.strokeWidth ?? 1 });
			// A box turned about its middle: as long as the lane is high, as high as the heading is wide.
			const heading = rows ? { x: at.x + (laneTitleSize - at.height) / 2, y: at.y + (at.height - laneTitleSize) / 2, width: at.height, height: laneTitleSize } : { ...at, height: laneTitleSize };
			if (lane.title) { slide.text(lane.title, lane.title, heading, { size: 13, colour: TEXT, bold: true, align: 'center', anchor: 'middle', opacity }, rows ? 270 : 0); }
		}
		const height = style.size * 1.6; const y = box.y - height - 4;
		if (icon) { slide.picture(item.text || 'Subscription', icon, { x: box.x, y: y + (height - 20) / 2, width: 20, height: 20 }); }
		if (item.text) { slide.text(item.text, item.text, { x: box.x + (icon ? 26 : 0), y, width: Math.max(160, box.width - (icon ? 26 : 0)), height }, { ...style, anchor: 'middle' }); }
		return;
	}
	const inner = drawingTextBox(item);
	const below = item.kind === 'shape' && captionsBelow(item.shape);
	const inside: TextStyle = { ...style, insets: [inner.insetTop, inner.insetRight, inner.insetBottom, inner.insetLeft] };
	slide.shape(item.text.split('\n')[0] || { note: 'Sticky note', shape: 'Shape', text: 'Text' }[item.kind], box, {
		fill: isOpenShape(item.shape) && item.kind === 'shape' ? '' : colourXml(fill, 'transparent', opacity), stroke, width: item.strokeWidth ?? (item.mind ? mindBorder(item) : item.kind === 'shape' ? 1.5 : 1), dash: item.strokeStyle, ...(mindCorner(item) ? { corner: mindCorner(item) } : {}),
		...(item.kind === 'shape' ? { path: shapeDefinition(item.shape).path, open: isOpenShape(item.shape) } : {}),
	}, turn, item.text && !below ? { value: item.text, style: inside } : undefined);
	if (item.text && below) {
		const caption = { x: box.x + inner.insetLeft, y: box.y + inner.insetTop, width: inner.width, height: Math.max(inner.height, style.size * DRAWING_LINE_HEIGHT) };
		slide.text(item.text, item.text, turned(caption, box, turn), style, turn);
	}
	for (const chip of noteTagLayout(item).chips) {
		slide.shape('Tag ' + chipText(chip), turned({ x: box.x + chip.x, y: box.y + chip.y, width: chip.width, height: chip.height }, box, turn), { fill: colourXml(chip.color, '#ffffff', opacity), stroke: '', width: 0, corner: 4 }, turn,
			{ value: chipText(chip), style: { size: NOTE_TAG_FONT, colour: NOTE_TAG_TEXT, align: 'center', anchor: 'middle', opacity, wrap: false } });
	}
}

function writeResource(slide: SlideWriter, architecture: Architecture, resource: Resource) {
	const { x, y } = resource.positions.visual; const icon = resourceGraphic(resource).icon; const name = resourceTitle(resource, architecture); const kind = resourceDefinition(resource).label;
	if (isIconContainer(resource)) {
		slide.picture(name, icon, { x, y, width: containerIconSize, height: containerIconSize });
		slide.text(name, name, { x: x + containerIconSize + 8, y: y + 2, width: 260, height: 20 }, { size: 13, colour: TEXT, bold: true, anchor: 'middle' });
		slide.text(kind, kind, { x: x + containerIconSize + 8, y: y + 20, width: 260, height: 18 }, { size: 11, colour: '#5b6478', anchor: 'middle' });
		return;
	}
	if (isResourceContainer(resource)) {
		const { width, height } = resourceDimensions(architecture, resource, 'visual');
		slide.shape(name, { x, y, width, height }, { fill: colourXml(resource.containerFill, '#f8faff', 0.3), stroke: colourXml(resource.containerBorder, '#b8c6dc'), width: 1, corner: 8 });
		slide.shape(name + ' heading', { x, y, width, height: 44 }, { fill: colourXml('#ffffff', '#ffffff'), stroke: colourXml(resource.containerBorder, '#b8c6dc'), width: 1, corner: 8 }, 0,
			{ value: name + ' · ' + kind, style: { size: 12, colour: TEXT, anchor: 'middle', insets: [0, 8, 0, 42] } });
		slide.picture(name, icon, { x: x + 12, y: y + 11, width: 22, height: 22 });
		return;
	}
	const size = resourceIconSize(resource);
	const view = copiesView(resource, architecture, size);
	const one = (label: string, left: number, top: number) => {
		slide.picture(label, icon, { x: left, y: top, width: size, height: size });
		slide.text(label, label, { x: left + size / 2 - 80, y: top + size + 6, width: 160, height: 34 }, { size: 11, colour: TEXT, align: 'center' });
	};
	if (view?.copies.length) { for (const copy of view.copies) { one(copy.name, x + copy.x, y + copy.y); } } else { one(name, x, y); }
	if (view) {
		slide.shape(name + ' copies', { x: view.copies.length ? x + size / 2 - 60 : x + size - 8, y: view.copies.length ? y - 23 : y + size - 12, width: view.text.length * 6 + 16, height: 18 }, { fill: colourXml('#ffffff', '#ffffff'), stroke: colourXml('#7565bd', '#7565bd'), width: 1, corner: 9 }, 0,
			{ value: view.text, style: { size: 10, colour: '#5b4ba3', bold: true, align: 'center', anchor: 'middle', insets: [0, 0, 0, 0], wrap: false } });
	}
}

function elementBox(architecture: Architecture, id: string): Box | undefined {
	const item = architecture.items.find(entry => entry.id === id);
	if (item) { return { ...item.positions.visual, width: item.width, height: item.height }; }
	const resource = architecture.resources.find(entry => entry.id === id);
	if (!resource) { return undefined; }
	if (isResourceContainer(resource)) { return { ...resource.positions.visual, ...resourceDimensions(architecture, resource, 'visual') }; }
	const size = resourceIconSize(resource); const reach = copiesReach(resource, architecture, size);
	return { ...resource.positions.visual, width: size + reach.x, height: size + reach.y };
}

const middleInside = (box: Box, view: Box) => { const x = box.x + box.width / 2; const y = box.y + box.height / 2; return x >= view.x && x <= view.x + view.width && y >= view.y && y <= view.y + view.height; };

function lineRoute(architecture: Architecture, connection: DesignConnection, jumps?: ReadonlyMap<string, readonly Point[]>) {
	const ends = connectionEnds(architecture, connection, 'visual');
	if (!ends) { return undefined; }
	const [path, labelX, labelY] = connectionPath(connection, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides);
	const segments = readPath(withJumps(path, jumps?.get(connection.id)));
	return { segments, label: { x: labelX, y: labelY }, points: alongPath(segments) };
}

function writeSlide(architecture: Architecture, view: Box, frame?: BoardItem): { xml: string; pictures: readonly string[] } {
	const slide = new SlideWriter(view);
	const slides = new Set(architecture.items.filter(item => item.slide).map(item => item.id));
	// What sits on a slide is what has its middle there, so nothing is repeated on a neighbouring slide.
	const shown = sceneOrder(architecture).filter(id => { const box = elementBox(architecture, id); return !!box && !slides.has(id) && (!frame || middleInside(box, view)); });
	const items = new Map(architecture.items.map(item => [item.id, item])); const resources = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const behind = (id: string) => items.get(id)?.kind === 'frame' || (resources.has(id) && isResourceContainer(resources.get(id)!));
	const write = (id: string) => { const item = items.get(id); const resource = resources.get(id); if (item) { writeItem(slide, item); } else if (resource) { writeResource(slide, architecture, resource); } };
	shown.filter(behind).forEach(write);
	const jumps = lineCrossings(architecture); const labels: (() => void)[] = [];
	for (const connection of architecture.connections) {
		// Terraform dependencies are hidden on the design until selected, so they stay out here too.
		const route = connection.origin?.kind === 'service' ? undefined : lineRoute(architecture, connection, jumps);
		if (!route || (frame && !route.points.some(point => middleInside({ ...point, width: 0, height: 0 }, view)))) { continue; }
		slide.connection(connection, route.segments);
		if (connection.label) {
			const size = connection.labelFontSize ?? 11; const width = Math.max(24, connection.label.length * size * 0.62 + 10); const height = size * 1.6;
			const y = route.label.y + (connection.labelPosition === 'above' ? -18 : connection.labelPosition === 'below' ? 18 : 0);
			const box = { x: route.label.x - width / 2, y: y - height / 2, width, height };
			labels.push(() => slide.shape(connection.label!, box, { fill: colourXml('#ffffff', '#ffffff'), stroke: '', width: 0 }, 0, { value: connection.label!, style: { size, colour: connection.labelColor ?? TEXT, align: 'center', anchor: 'middle', wrap: false } }));
		}
	}
	labels.forEach(label => label());
	const loose = { kind: 'point' as const, position: { x: 0, y: 0 } };
	for (const branch of mindBranches(architecture.items)) {
		const segments = readPath(branch.path);
		if (frame && !alongPath(segments).some(point => middleInside({ ...point, width: 0, height: 0 }, view))) { continue; }
		slide.connection({ id: branch.id, source: loose, target: loose, label: 'Branch', stroke: branch.colour, width: branch.width, pattern: branch.dash, endArrow: false }, segments);
	}
	shown.filter(id => !behind(id)).forEach(write);
	const background = colourXml(frame?.fill, '#ffffff') || colourXml('#ffffff', '#ffffff');
	return {
		pictures: slide.pictures,
		xml: `${HEAD}<p:sld ${NAMESPACES}><p:cSld name="${xml((frame?.text ?? architecture.name) || 'Slide')}"><p:bg><p:bgPr>${background}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${slide.body.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
	};
}

/** Everything drawn, with a margin, for a design that has no slide frames. */
function wholeDesign(architecture: Architecture): Box {
	const boxes = sceneOrder(architecture).flatMap(id => { const box = elementBox(architecture, id); return !box ? [] : architecture.resources.some(resource => resource.id === id) ? [box, { x: box.x - 46, y: box.y, width: box.width + 92, height: box.height + 40 }] : [box]; });
	for (const connection of architecture.connections) {
		if (connection.origin?.kind !== 'service') { for (const point of lineRoute(architecture, connection)?.points ?? []) { boxes.push({ ...point, width: 0, height: 0 }); } }
	}
	if (!boxes.length) { return { x: 0, y: 0, width: 960, height: 540 }; }
	const x = Math.min(...boxes.map(box => box.x)) - 40; const y = Math.min(...boxes.map(box => box.y)) - 50;
	return { x, y, width: Math.max(480, Math.max(...boxes.map(box => box.x + box.width)) - x + 40), height: Math.max(270, Math.max(...boxes.map(box => box.y + box.height)) - y + 40) };
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NAMESPACES = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.';
const relations = (targets: readonly (readonly [string, string])[]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets.map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${REL + type}" Target="${target}"/>`).join('')}</Relationships>`;

function themeXml(): string {
	const colours = { dk1: '1D2233', lt1: 'FFFFFF', dk2: '203049', lt2: 'F4F5F8', accent1: '6D5BD0', accent2: '2F7DE1', accent3: '1F9D74', accent4: 'E0A21B', accent5: 'D9486A', accent6: '1AA3B8', hlink: '2F7DE1', folHlink: '6D5BD0' };
	const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'; const line = `<a:ln w="9525">${fill}</a:ln>`; const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
	const font = '<a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/>';
	return `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="CloudForge"><a:themeElements><a:clrScheme name="CloudForge">${Object.entries(colours).map(([key, value]) => `<a:${key}><a:srgbClr val="${value}"/></a:${key}>`).join('')}</a:clrScheme><a:fontScheme name="CloudForge"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="CloudForge"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

/** The slides in order and the icons they use, before the icons have been drawn. */
export function powerPointSlides(whole: Architecture): { xml: string; pictures: readonly string[] }[] {
	const architecture = withPlainTables(withCardText(withoutHiddenNodes(whole)));
	const frames = slideFrames(architecture);
	return frames.length ? frames.map(frame => writeSlide(architecture, { ...frame.positions.visual, width: frame.width, height: frame.height }, frame)) : [writeSlide(architecture, wholeDesign(architecture))];
}

/** Assembles the .pptx; `draw` turns an icon path into a square PNG. */
export async function buildPowerPoint(architecture: Architecture, draw: (icon: string) => Promise<Uint8Array>): Promise<Uint8Array> {
	const slides = powerPointSlides(architecture);
	const icons = [...new Set(slides.flatMap(slide => slide.pictures))];
	const drawn = await Promise.all(icons.map(draw));
	const encoder = new TextEncoder(); const entries: ZipEntry[] = [];
	const add = (path: string, text: string) => entries.push({ path, data: encoder.encode(text) });
	add('[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="${TYPE}presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${TYPE}slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${TYPE}slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${slides.map((_, index) => `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="${TYPE}slide+xml"/>`).join('')}</Types>`);
	add('_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
	add('docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(architecture.name)}</dc:title><dc:creator>CloudForge</dc:creator></cp:coreProperties>`);
	add('ppt/presentation.xml', `${HEAD}<p:presentation ${NAMESPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${SLIDE.width}" cy="${SLIDE.height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
	add('ppt/_rels/presentation.xml.rels', relations([['slideMaster', 'slideMasters/slideMaster1.xml'], ['theme', 'theme/theme1.xml'], ...slides.map((_, index) => ['slide', `slides/slide${index + 1}.xml`] as const)]));
	add('ppt/theme/theme1.xml', themeXml());
	const white = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
	add('ppt/slideMasters/slideMaster1.xml', `${HEAD}<p:sldMaster ${NAMESPACES}><p:cSld>${white}<p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
	add('ppt/slideMasters/_rels/slideMaster1.xml.rels', relations([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]));
	add('ppt/slideLayouts/slideLayout1.xml', `${HEAD}<p:sldLayout ${NAMESPACES} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
	add('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relations([['slideMaster', '../slideMasters/slideMaster1.xml']]));
	slides.forEach((slide, index) => {
		add(`ppt/slides/slide${index + 1}.xml`, slide.xml);
		add(`ppt/slides/_rels/slide${index + 1}.xml.rels`, relations([['slideLayout', '../slideLayouts/slideLayout1.xml'], ...slide.pictures.map(icon => ['image', `../media/image${icons.indexOf(icon) + 1}.png`] as const)]));
	});
	drawn.forEach((data, index) => entries.push({ path: `ppt/media/image${index + 1}.png`, data }));
	return writeZip(entries);
}
