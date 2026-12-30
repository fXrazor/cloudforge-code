/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// draw.io files (.drawio, .drawio.svg, plain or compressed) to a drawing that can be edited here. Shapes keep their
// place, size, colours and text; containers become frames, lines keep their bends and heads, and cloud icons are
// matched by name to the bundled library. Zero React/DOM imports; tested directly in Node.

import type { ArrowHeadId } from './arrowHeads.ts';
import { elementEndpoint, projectPerimeterAnchor, type DesignEndpoint } from './connectionEndpoints.ts';
import type { LibraryIcon } from './iconLibrary.ts';
import { libraryIconPath } from './iconLibrary.ts';
import type { Architecture, BoardItem, DesignConnection, Position } from './model.ts';
import { ownShape } from './ownShapes.ts';
import type { ShapeId } from './shapes.ts';

/** More than this is not a drawing anyone can work on here. */
export const drawioLimit = 1500;
export const maxDrawioChars = 20_000_000;

export const isDrawio = (text: string) => /<mxfile\b|<mxGraphModel\b|&lt;mxfile\b|&lt;mxGraphModel\b/.test(text.slice(0, 4000)) || /<svg\b[^>]*\scontent\s*=/.test(text.slice(0, 4000));

interface Element { name: string; attributes: Record<string, string>; children: Element[]; text: string }

const entities: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,6}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
	if (name) { return entities[name.toLowerCase()] ?? whole; }
	const code = decimal ? Number(decimal) : parseInt(hex!, 16); return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
});

/** Just enough XML for draw.io: elements, attributes and text. Undefined when a tag never closes. */
function parseXml(source: string): Element | undefined {
	const root: Element = { name: '', attributes: {}, children: [], text: '' }; const open = [root];
	const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
	for (const match of source.matchAll(token)) {
		const top = open[open.length - 1];
		if (match[1] !== undefined) { top.text += match[1]; } else if (match[6] !== undefined) { top.text += decode(match[6]); }
		else if (match[2]) { if (open.length === 1 || top.name !== match[2]) { return undefined; } open.pop(); }
		else if (match[3]) {
			const attributes: Record<string, string> = {};
			for (const [, name, double, single] of (match[4] ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { attributes[name] = decode(double ?? single ?? ''); }
			const element = { name: match[3], attributes, children: [], text: '' }; top.children.push(element); if (!match[5]) { open.push(element); }
		}
	}
	return open.length === 1 ? root : undefined;
}
const find = (element: Element | undefined, name: string): Element | undefined => {
	for (const child of element?.children ?? []) { const found = child.name === name ? child : find(child, name); if (found) { return found; } }
	return undefined;
};

/** The pages of a file. A compressed page is URI-encoded, deflated and Base64, as draw.io writes it. */
async function readPages(source: string): Promise<{ name: string; model: Element }[]> {
	let document = parseXml(source.replace(/^\uFEFF/, ''));
	// draw.io keeps the whole diagram in the `content` of an SVG export.
	const embedded = find(document, 'svg')?.attributes.content; if (embedded) { document = parseXml(embedded.startsWith('%') ? decodeURIComponent(embedded) : embedded); }
	const file = find(document, 'mxfile'); const pages: { name: string; model: Element }[] = [];
	if (!file) { const model = find(document, 'mxGraphModel'); return model ? [{ name: '', model }] : []; }
	for (const page of file.children.filter(child => child.name === 'diagram')) {
		let model = find(page, 'mxGraphModel');
		if (!model && page.text.trim()) { model = find(parseXml(await inflate(page.text.trim())), 'mxGraphModel'); }
		if (model) { pages.push({ name: page.attributes.name ?? '', model }); }
	}
	return pages;
}
async function inflate(text: string): Promise<string> {
	const bytes = Uint8Array.from(atob(text.replace(/\s+/g, '')), char => char.charCodeAt(0));
	const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); const parts: Uint8Array[] = []; let size = 0;
	for (;;) {
		const { done, value } = await reader.read(); if (done) { break; }
		// A small file can unpack into a huge one; stop before it fills the memory.
		size += value.length; if (size > maxDrawioChars * 3) { await reader.cancel(); throw new Error('too large'); } parts.push(value);
	}
	return decodeURIComponent(await new Blob(parts as BlobPart[]).text());
}

type Style = Readonly<Record<string, string>>;
function readStyle(text = ''): Style {
	const style: Record<string, string> = {};
	for (const part of text.split(';')) { const at = part.indexOf('='); if (at > 0) { style[part.slice(0, at).trim()] = part.slice(at + 1).trim(); } else if (part.trim()) { style.name ??= part.trim(); style[part.trim()] ??= '1'; } }
	return style;
}
const number = (value: string | undefined, other = 0) => { const parsed = Number(value); return value !== undefined && value !== '' && Number.isFinite(parsed) ? parsed : other; };

/** Labels are HTML. Line breaks stay, everything else becomes plain words. */
export function plainLabel(value: string): string {
	if (!/[<&]/.test(value)) { return value.trim(); }
	return decode(value.replace(/\r?\n/g, ' ').replace(/<(?:br|hr)\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(?:p|div|h[1-6]|tr|ul|ol)>\s*(?=\S)/gi, '\n').replace(/(?<=[^\s>])<(?:div|p|h[1-6])\b[^>]*>/gi, '\n').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, ''))
		.split('\n').map(line => line.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const names: Readonly<Record<string, string>> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', purple: '#800080' };
/** `#rrggbb`, 'transparent' for "none", or undefined for draw.io's own default. */
function colour(value: string | undefined): string | undefined {
	const text = value?.trim().toLowerCase().replace(/^light-dark\(\s*(#?\w+|rgb\([^)]*\)).*$/, '$1'); if (!text || text === 'default' || text === 'inherit') { return undefined; }
	if (text === 'none' || text === 'transparent') { return 'transparent'; }
	if (/^#[0-9a-f]{6}/.test(text)) { return text.slice(0, 7); }
	if (/^#[0-9a-f]{3}$/.test(text)) { return '#' + [...text.slice(1)].map(digit => digit + digit).join(''); }
	const rgb = /^rgb\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(text); return rgb ? '#' + rgb.slice(1, 4).map(part => Math.min(255, Number(part)).toString(16).padStart(2, '0')).join('') : names[text];
}

const shapes: Readonly<Record<string, ShapeId>> = {
	ellipse: 'ellipse', rhombus: 'diamond', triangle: 'triangle', hexagon: 'hexagon', parallelogram: 'parallelogram', trapezoid: 'trapezoid', cloud: 'cloud', cylinder: 'database', cylinder2: 'database', cylinder3: 'database', datastore: 'database',
	process: 'subprocess', process2: 'subprocess', document: 'document', note: 'note-fold', note2: 'note-fold', card: 'card', callout: 'callout-square', actor: 'person', umlActor: 'actor', step: 'chevron', doubleEllipse: 'stop-event', dataStorage: 'stored-data',
	manualInput: 'manual-input', internalStorage: 'internal-storage', offPageConnector: 'off-page', loopLimit: 'loop-start', delay: 'delay', display: 'display', tape: 'tape', folder: 'folder', or: 'delay', orEllipse: 'or', sumEllipse: 'summing', cross: 'plus',
	singleArrow: 'arrow-right', doubleArrow: 'arrow-both', curlyBracket: 'brace-left', message: 'process', component: 'subprocess', umlFrame: 'rectangle', partialRectangle: 'rectangle', waypoint: 'junction', isoCube: 'rectangle', cube: 'rectangle',
	decision: 'decision', database: 'database', terminator: 'terminator', data: 'data', predefined_process: 'subprocess', multi_document: 'multi-document', manual_input: 'manual-input', manual_operation: 'manual', preparation: 'preparation', stored_data: 'stored-data',
	direct_data: 'direct-data', sequential_data: 'sequential', internal_storage: 'internal-storage', summing_function: 'summing', merge_or_storage: 'merge', extract_or_measurement: 'extract', collate: 'collate', start_1: 'start-event', start_2: 'start-event', on_page_reference: 'connector', off_page_reference: 'off-page', paper_tape: 'tape', loop_limit: 'loop-start', annotation_1: 'annotation'
};
const heads: Readonly<Record<string, readonly [ArrowHeadId, ArrowHeadId]>> = {
	classic: ['triangle', 'triangle-hollow'], classicThin: ['triangle', 'triangle-hollow'], block: ['triangle', 'triangle-hollow'], blockThin: ['triangle', 'triangle-hollow'], async: ['triangle', 'triangle-hollow'], open: ['open', 'open'], openThin: ['open', 'open'], openAsync: ['open', 'open'],
	oval: ['circle', 'circle-hollow'], circle: ['circle-hollow', 'circle-hollow'], diamond: ['diamond', 'diamond-hollow'], diamondThin: ['diamond', 'diamond-hollow'], dash: ['bar', 'bar'], cross: ['cross', 'cross'], box: ['square', 'square-hollow'], halfCircle: ['socket', 'socket'], doubleBlock: ['double', 'double'],
	ERone: ['bar', 'bar'], ERmandOne: ['only-one', 'only-one'], ERmany: ['many', 'many'], ERoneToMany: ['one-many', 'one-many'], ERzeroToMany: ['zero-many', 'zero-many'], ERzeroToOne: ['zero-one', 'zero-one']
};

interface Cell { id: string; label: string; style: Style; parent: string; vertex: boolean; edge: boolean; source?: string; target?: string; hidden: boolean; geometry?: Element }

/** Cells in drawing order. `object` and `UserObject` wrap a cell to give it a label and data of its own. */
function readCells(model: Element): Cell[] {
	const out: Cell[] = [];
	for (const element of find(model, 'root')?.children ?? []) {
		const cell = element.name === 'mxCell' ? element : find(element, 'mxCell'); if (!cell) { continue; }
		const own = element.attributes; const { attributes } = cell; const style = readStyle(attributes.style); const id = own.id ?? attributes.id; if (!id) { continue; }
		const label = (own.label ?? attributes.value ?? '').replace(/%([\w-]+)%/g, (whole, key: string) => own.placeholders === '1' ? own[key] ?? whole : whole);
		out.push({ id, label: style.noLabel === '1' ? '' : plainLabel(label), style, parent: attributes.parent ?? '', vertex: attributes.vertex === '1', edge: attributes.edge === '1', source: attributes.source, target: attributes.target, hidden: attributes.visible === '0', geometry: cell.children.find(child => child.name === 'mxGeometry') });
	}
	return out;
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(word => word && !/^(?:the|of|for|and|icon|service|services|amazon|aws|azure|microsoft|google|cloud|gcp|classic|instance|instances|2)$/.test(word)).map(word => word.length > 3 ? word.replace(/(?<=[^s])s$/, '') : word);
/** draw.io uses the short names, the icon set the long ones. */
const longNames: Readonly<Record<string, string>> = {
	s3: 'simple storage', eks: 'elastic kubernetes', ecs: 'elastic container', ecr: 'elastic container registry', sqs: 'simple queue', sns: 'simple notification', ses: 'simple email', rds: 'rds', ebs: 'elastic block store', efs: 'elastic file system',
	iam: 'identity access management', kms: 'key management', elb: 'elastic load balancing', vpc: 'virtual private', msk: 'managed streaming apache kafka', acm: 'certificate manager'
};
/** Finds the bundled icon for a draw.io cloud shape by its name, or none when it would be a guess. */
export function iconMatcher(icons: readonly LibraryIcon[]): (cloud: 'azure' | 'aws' | 'gcp', name: string) => string | undefined {
	const known = new Map<string, { icon: LibraryIcon; own: string[]; extra: string[] }[]>();
	for (const icon of icons) { const list = known.get(icon.collection) ?? []; list.push({ icon, own: words(icon.title), extra: words([icon.slug, ...icon.aliases ?? []].join(' ')) }); known.set(icon.collection, list); }
	const cache = new Map<string, string | undefined>();
	return (cloud, name) => {
		const key = cloud + ':' + name; if (cache.has(key)) { return cache.get(key); }
		const short = words(name); let wanted = [...new Set(words(cloud === 'aws' && longNames[short[0]] ? longNames[short[0]] + ' ' + short.slice(1).join(' ') : name))]; const least = cloud === 'aws' && longNames[short[0]] ? words(longNames[short[0]]).length : wanted.length; let best: string | undefined;
		// "rds postgresql" has no icon of its own; "rds" does. Only the end is dropped, because the service comes first.
		for (; wanted.length && wanted.length >= least && !best; wanted = wanted.slice(0, -1)) {
			const found = (known.get(cloud) ?? []).filter(entry => wanted.every(word => entry.own.includes(word) || entry.extra.includes(word)))
				// "internet" is not "internet of things for sites": a much longer name is another thing.
				.filter(entry => new Set(entry.own).size <= (wanted.length > 1 ? wanted.length * 2 : 1))
				.sort((a, b) => a.own.length - b.own.length || (a.icon.kind === 'service' ? 0 : 1) - (b.icon.kind === 'service' ? 0 : 1) || a.icon.title.length - b.icon.title.length)[0];
			if (found) { best = libraryIconPath(found.icon.slug); }
		}
		cache.set(key, best); return best;
	};
}

/** Which cloud icon a style asks for. */
function cloudIcon(style: Style): { cloud: 'azure' | 'aws' | 'gcp'; name: string } | undefined {
	const image = /img\/lib\/(?:mscae|azure2?|aws[34]?|gcp2?|google)\/(?:.*\/)?([\w-]+)\.\w+$/i.exec(style.image ?? '');
	if (image) { return { cloud: /\/(?:mscae|azure2?)\//i.test(style.image) ? 'azure' : /\/aws/i.test(style.image) ? 'aws' : 'gcp', name: image[1] }; }
	const stencil = /^mxgraph\.(aws[234]?|azure2?|mscae|gcp2?)\.(?:.*\.)?(\w+)$/.exec(style.resIcon || style.prIcon || style.shape || ''); if (!stencil || /^group/.test(stencil[2])) { return undefined; }
	return { cloud: stencil[1].startsWith('aws') ? 'aws' : stencil[1].startsWith('gcp') ? 'gcp' : 'azure', name: stencil[2] };
}

export interface DrawioDrawing { readonly drawing: Pick<Architecture, 'items' | 'connections'>; readonly pages: number; /** Icons and pictures that became a plain labelled shape. */ readonly plain: number }

/** Reads a draw.io file. Returns what is wrong with it when nothing can be drawn. */
export async function drawingFromDrawio(source: string, makeId: () => string, findIcon: ReturnType<typeof iconMatcher>): Promise<DrawioDrawing | { readonly problem: string }> {
	if (source.length > maxDrawioChars) { return { problem: 'That draw.io file is too large.' }; }
	let pages: Awaited<ReturnType<typeof readPages>>;
	try { pages = await readPages(source); } catch { return { problem: 'That draw.io file is damaged and could not be read.' }; }
	const items: BoardItem[] = []; const connections: DesignConnection[] = []; let plain = 0; let right = 0; let drawn = 0;
	for (const page of pages) {
		const part = drawPage(readCells(page.model), makeId, findIcon); if (!part.items.length && !part.connections.length) { continue; }
		drawn++; plain += part.plain;
		const box = bounds(part); const shift = (at: Position) => ({ x: round(at.x - box.x + right), y: round(at.y - box.y) });
		const moved = part.items.map(item => { const at = shift(item.positions.visual); return { ...item, positions: { visual: at, technical: { ...at } } }; });
		// Several pages lie side by side, each in a frame with the page's name.
		if (pages.length > 1) { const at = { x: right - 40, y: -60 }; items.push({ id: makeId(), kind: 'frame', text: page.name || 'Page ' + drawn, width: round(box.width) + 80, height: round(box.height) + 100, positions: { visual: at, technical: { ...at } }, members: [] }); }
		items.push(...moved);
		connections.push(...part.connections.map(line => ({ ...line, source: end(line.source, shift), target: end(line.target, shift), ...(line.waypoint ? { waypoint: shift(line.waypoint) } : {}), ...(line.points ? { points: line.points.map(shift) } : {}) })));
		right += box.width + 200;
	}
	if (!drawn) { return { problem: 'There is nothing to draw in that draw.io file.' }; }
	if (items.length + connections.length > drawioLimit) { return { problem: `That draw.io file has ${items.length + connections.length} elements. The most that can be added at once is ${drawioLimit}.` }; }
	return { drawing: { items, connections }, pages: drawn, plain };
}
const round = (value: number) => Math.round(value * 10) / 10;
const end = (endpoint: DesignEndpoint, shift: (at: Position) => Position): DesignEndpoint => endpoint.kind === 'point' ? { kind: 'point', position: shift(endpoint.position) } : endpoint;
function bounds(part: Pick<Architecture, 'items' | 'connections'>) {
	const points = [...part.items.flatMap(item => { const { x, y } = item.positions.visual; return [{ x, y }, { x: x + item.width, y: y + item.height }]; }), ...part.connections.flatMap(line => [line.source, line.target].flatMap(side => side.kind === 'point' ? [side.position] : []))];
	const x = Math.min(...points.map(point => point.x)); const y = Math.min(...points.map(point => point.y)); return { x, y, width: Math.max(...points.map(point => point.x)) - x, height: Math.max(...points.map(point => point.y)) - y };
}

function drawPage(cells: readonly Cell[], makeId: () => string, findIcon: ReturnType<typeof iconMatcher>): Pick<Architecture, 'items' | 'connections'> & { plain: number } {
	const byId = new Map(cells.map(cell => [cell.id, cell])); const places = new Map<string, Position | undefined>(); let plain = 0;
	/** Where the inside of a cell starts, or undefined when it, its layer or a folded container hides it. */
	const origin = (id: string, depth = 0): Position | undefined => {
		if (places.has(id)) { return places.get(id); }
		const cell = byId.get(id); let at: Position | undefined = { x: 0, y: 0 };
		if (cell?.hidden || depth > 100) { at = undefined; } else if (cell && byId.has(cell.parent)) {
			const outer = origin(cell.parent, depth + 1); const { x, y } = cell.geometry?.attributes ?? {}; at = outer && { x: outer.x + (cell.vertex ? number(x) : 0), y: outer.y + (cell.vertex ? number(y) : 0) };
		}
		places.set(id, at); return at;
	};
	const folded = (cell: Cell): boolean => { for (let up = byId.get(cell.parent), depth = 0; up && depth < 100; up = byId.get(up.parent), depth++) { const { attributes } = up.geometry ?? {}; if (attributes && find(up.geometry, 'mxRectangle') && (up.style.collapsed === '1')) { return true; } } return false; };
	const parents = new Set(cells.filter(cell => cell.vertex && byId.get(cell.parent)?.vertex).map(cell => cell.parent)); const joined = new Set(cells.filter(cell => cell.edge).flatMap(cell => [cell.source, cell.target]));
	const items: BoardItem[] = []; const boxes = new Map<string, { id: string; x: number; y: number; width: number; height: number }>();
	for (const cell of cells) {
		const place = cell.vertex && !byId.get(cell.parent)?.edge ? origin(cell.id) : undefined; if (!place || folded(cell)) { continue; }
		const { style } = cell; const { width: w, height: h } = cell.geometry?.attributes ?? {}; const width = Math.max(4, number(w)); const height = Math.max(4, number(h));
		const fill = colour(style.fillColor); const stroke = colour(style.strokeColor); const bare = (fill ?? '') === 'transparent' && (stroke ?? '') === 'transparent';
		const kind = style.shape ?? style.name ?? ''; const holds = parents.has(cell.id);
		// An invisible group only holds its children together.
		if ((style.group === '1' || bare && holds) && !cell.label && !joined.has(cell.id)) { continue; }
		const item: BoardItem = { id: makeId(), kind: 'shape', text: cell.label, width: round(width), height: round(height), positions: { visual: { ...place }, technical: { ...place } }, members: [] };
		boxes.set(cell.id, { id: item.id, ...place, width, height }); items.push(item);
		const icon = cloudIcon(style); const picture = /^data:image\/svg\+xml(?:;base64)?,(.+)$/.exec(style.image ?? '');
		if (icon && !holds) { const path = findIcon(icon.cloud, icon.name); if (path) { drawIcon(item, path, style); continue; } plain++; item.shape = 'rounded'; item.fill = '#ffffff'; item.strokeColor = '#8a90a2'; dressText(item, style); continue; }
		else if (picture) { const own = readPicture(picture[1]); if (own) { drawIcon(item, own, style); continue; } plain++; }
		else if (style.image && style.image !== 'none') { plain++; }
		const lane = kind === 'swimlane'; const group = /\.group\w*$/.test(style.shape ?? '');
		const text = style.text === '1' || kind === 'text' || (bare && !holds && !joined.has(cell.id) && !!cell.label);
		// Lines cannot end on a frame, so a container that has a line stays a box.
		if (!text && (lane || holds || group || style.container === '1') && !joined.has(cell.id)) { item.kind = 'frame'; if (fill && fill !== 'transparent') { item.fill = fill; } }
		else if (text) { item.kind = 'text'; item.fill = fill ?? 'transparent'; }
		else {
			const named = kind.split('.').pop()!; const known = shapes[kind] ?? (/^mxgraph\.flowchart\./.test(kind) ? shapes[named] : undefined);
			if (!known && /^mxgraph\.|^stencil\(/.test(kind) && !icon && !group) { plain++; }
			item.shape = known ?? (style.ellipse === '1' ? 'ellipse' : style.rounded === '1' ? 'rounded' : 'rectangle'); item.fill = fill ?? '#ffffff';
			// With things inside it, the name belongs at the top.
			if (holds || group) { item.verticalAlign = 'top'; }
		}
		if (item.kind !== 'text') { item.strokeColor = stroke !== 'transparent' ? stroke ?? '#000000' : item.fill?.startsWith('#') ? item.fill : '#c7ced9'; item.strokeWidth = Math.min(12, Math.max(1, number(style.strokeWidth, 1))); if (style.dashed === '1') { item.strokeStyle = /^1 /.test(style.dashPattern ?? '') ? 'dotted' : 'dashed'; } }
		dressText(item, style);
		if (style.verticalAlign && !item.verticalAlign && item.kind !== 'frame') { item.verticalAlign = style.verticalAlign === 'top' ? 'top' : style.verticalAlign === 'bottom' ? 'bottom' : 'middle'; }
		const turn = number(style.rotation) % 360; if (turn && item.kind !== 'frame') { item.rotation = (turn + 360) % 360; }
		const opacity = number(style.opacity, 100); if (opacity < 100) { item.opacity = Math.max(0.1, opacity / 100); }
	}
	const connections: DesignConnection[] = [];
	for (const cell of cells) {
		const place = cell.edge ? origin(cell.parent) ?? undefined : undefined; if (!place || cell.hidden || folded(cell)) { continue; }
		const { style, geometry } = cell; const offset = (point: Element): Position => ({ x: place.x + number(point.attributes.x), y: place.y + number(point.attributes.y) });
		const loose = (name: string) => { const point = geometry?.children.find(child => child.name === 'mxPoint' && child.attributes.as === name); return point && offset(point); };
		const bends = (geometry?.children.find(child => child.name === 'Array' && child.attributes.as === 'points')?.children ?? []).filter(child => child.name === 'mxPoint').slice(0, 40).map(offset);
		const a = boxes.get(cell.source ?? ''); const b = boxes.get(cell.target ?? ''); const startAt = loose('sourcePoint'); const endAt = loose('targetPoint');
		const middle = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
		const attach = (box: typeof a, point: Position | undefined, fixed: readonly [string | undefined, string | undefined], towards: Position | undefined): DesignEndpoint | undefined => {
			if (!box) { return point && { kind: 'point', position: point }; }
			const spot = fixed[0] !== undefined && fixed[1] !== undefined ? { x: box.x + number(fixed[0]) * box.width, y: box.y + number(fixed[1]) * box.height } : side(box, towards ?? middle(box));
			const { port, anchor } = projectPerimeterAnchor(box, spot); return elementEndpoint(box.id, port, anchor);
		};
		const from = attach(a, startAt, [style.exitX, style.exitY], bends[0] ?? (b ? middle(b) : endAt)); const to = attach(b, endAt, [style.entryX, style.entryY], bends.at(-1) ?? (a ? middle(a) : startAt));
		if (!from || !to || a && a === b) { continue; }
		const stroke = colour(style.strokeColor); if (stroke === 'transparent') { continue; }
		const line: DesignConnection = { id: makeId(), source: from, target: to, routing: style.curved === '1' || style.edgeStyle === 'entityRelationEdgeStyle' ? 'curve' : style.edgeStyle && style.edgeStyle !== 'none' ? 'elbow' : 'straight', stroke: stroke ?? '#000000', width: Math.min(12, Math.max(1, number(style.strokeWidth, 1))) };
		if (bends.length === 1) { line.waypoint = bends[0]; } else if (bends.length) { line.points = bends; }
		if (style.dashed === '1') { const dashes = (style.dashPattern ?? '').trim().split(/\s+/); line.pattern = dashes.length >= 6 ? 'dash-dot-dot' : dashes.length >= 4 ? 'dash-dot' : dashes[0] === '1' ? 'dotted' : Number(dashes[0]) >= 8 ? 'long-dash' : 'dashed'; }
		const start = heads[style.startArrow ?? 'none']; const finish = heads[style.endArrow ?? 'classic']; line.startArrow = !!start; line.endArrow = !!finish;
		if (start) { line.startHead = start[style.startFill === '0' ? 1 : 0]; } if (finish) { line.endHead = finish[style.endFill === '0' ? 1 : 0]; }
		const label = [cell.label, ...cells.filter(child => child.parent === cell.id && child.vertex).map(child => child.label)].filter(Boolean).join('\n'); if (label) { line.label = label.slice(0, 500); line.labelFontSize = Math.min(48, Math.max(8, number(style.fontSize, 11))); }
		connections.push(line);
	}
	// Frames lie below everything else, the outer ones first.
	return { items: [...items.filter(item => item.kind === 'frame'), ...items.filter(item => item.kind !== 'frame')], connections, plain };
}

/** The middle of the side of a box that faces a point. */
function side(box: { x: number; y: number; width: number; height: number }, towards: Position): Position {
	const cx = box.x + box.width / 2; const cy = box.y + box.height / 2; const dx = (towards.x - cx) / box.width; const dy = (towards.y - cy) / box.height;
	return Math.abs(dx) >= Math.abs(dy) ? { x: dx < 0 ? box.x : box.x + box.width, y: cy } : { x: cx, y: dy < 0 ? box.y : box.y + box.height };
}
function dressText(item: BoardItem, style: Style): void {
	item.fontSize = Math.min(120, Math.max(6, Math.round(number(style.fontSize, 12)))); const look = number(style.fontStyle);
	if (look & 1) { item.bold = true; } if (look & 2) { item.italic = true; } if (look & 4) { item.underline = true; }
	const ink = colour(style.fontColor); if (ink && ink !== 'transparent') { item.textColor = ink; }
	if (style.align === 'left' || style.align === 'right') { item.textAlign = style.align; } if (/mono|courier|consolas/i.test(style.fontFamily ?? '')) { item.fontFamily = 'mono'; }
}
function drawIcon(item: BoardItem, icon: string, style: Style): void {
	item.kind = 'icon'; item.icon = icon; dressText(item, style); delete item.textAlign;
}
function readPicture(data: string): string | undefined {
	try {
		const text = /^[A-Za-z0-9+/\s]+={0,2}$/.test(data) ? new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\s/g, '')), char => char.charCodeAt(0))) : decodeURIComponent(data);
		const shape = ownShape(text); return 'icon' in shape ? shape.icon : undefined;
	} catch { return undefined; }
}
