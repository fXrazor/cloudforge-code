/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Studio's board: what an architecture shows that Terraform does not record (sticky notes, shapes,
// text, pen strokes, placed icons, frames, connectors between drawings, connector styling, groups,
// layer order, resized containers and display labels). The webview sends it with its view state and
// the host stores it per architecture, so a reopened canvas shows what the user drew.
// Trust boundary: everything here comes from the webview, so each field is checked and capped, unknown
// keys are dropped, and nothing is ever written to Terraform or used as a path.

export interface CanvasBoardPoint {
	readonly x: number;
	readonly y: number;
}

export interface CanvasBoardItem {
	readonly id: string;
	readonly kind: 'frame' | 'note' | 'text' | 'shape' | 'ink' | 'icon';
	readonly text: string;
	readonly width: number;
	readonly height: number;
	readonly positions: { readonly visual: CanvasBoardPoint; readonly technical: CanvasBoardPoint };
	readonly members: readonly string[];
	readonly [key: string]: unknown;
}

export type CanvasBoardEndpoint =
	| { readonly kind: 'element'; readonly elementId: string; readonly port?: 'input' | 'output' | 'top' | 'bottom'; readonly anchor?: CanvasBoardPoint }
	| { readonly kind: 'point'; readonly position: CanvasBoardPoint };

export interface CanvasBoardConnection {
	readonly id: string;
	readonly source: CanvasBoardEndpoint;
	readonly target: CanvasBoardEndpoint;
	readonly [key: string]: unknown;
}

export interface CanvasBoardResource {
	readonly containerSize?: { readonly width: number; readonly height: number };
	readonly label?: string;
	/** Null keeps a resource on the canvas although Terraform would nest it. */
	readonly visualParentId?: string | null;
	readonly canvasLocked?: boolean;
}

export interface CanvasBoardState {
	readonly items: readonly CanvasBoardItem[];
	readonly connections: readonly CanvasBoardConnection[];
	readonly groups?: readonly { readonly id: string; readonly label: string; readonly members: readonly string[] }[];
	readonly layerOrder?: readonly string[];
	readonly dependencyStyles?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
	/** Keyed by the resource ids of this view state; `addresses` beside it says which resource each id was. */
	readonly resources?: Readonly<Record<string, CanvasBoardResource>>;
}

export const MAX_BOARD_ITEMS = 1000;
export const MAX_BOARD_CONNECTIONS = 4000;
const MAX_BOARD_GROUPS = 256;
const MAX_BOARD_RESOURCES = 2048;
const MAX_MEMBERS = 2048;
/** Whole board, as JSON. The host keeps up to 32 architectures, so this bounds workspace storage too. */
export const MAX_BOARD_CHARS = 768 * 1024;
const MAX_TEXT = 8000;
const MAX_INK_PATH = 24_000;
const COORD_LIMIT = 1_000_000;

const ITEM_KINDS = new Set(['frame', 'note', 'text', 'shape', 'ink', 'icon']);
const PORTS = new Set(['input', 'output', 'top', 'bottom']);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
const isNumber = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isPoint = (value: unknown): value is CanvasBoardPoint => isRecord(value) && isNumber(value.x, -COORD_LIMIT, COORD_LIMIT) && isNumber(value.y, -COORD_LIMIT, COORD_LIMIT);
const point = (value: CanvasBoardPoint): CanvasBoardPoint => ({ x: value.x, y: value.y });
const text = (value: unknown, max: number): string | undefined => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max) : undefined;
/** Hex, a CSS colour name, a theme variable, or rgb()/hsl(); nothing that could close an attribute or a style. */
const isColour = (value: unknown): value is string => typeof value === 'string' && /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,24}|var\(--[A-Za-z0-9-]{1,48}\)|(?:rgb|hsl)a?\([0-9.,%\s/]{1,48}\))$/.test(value);
/** Bundled Icons & Logos library only, as the Studio's own check requires. */
const isLibraryIcon = (value: unknown): value is string => typeof value === 'string' && value.length <= 200 && /^icon-library\/[A-Za-z0-9_][A-Za-z0-9_./-]*\.svg$/.test(value) && !value.includes('..');
/** Pen strokes are M/L/Q commands over numbers in a 0–100 box. */
const isInkPath = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_INK_PATH && /^[MLQCZmlqcz0-9 .,\-]+$/.test(value);
const isShapeId = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(value);
const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => allowed.includes(value as T) ? value as T : undefined;

function ids(value: unknown, max: number): string[] {
	return Array.isArray(value) ? [...new Set(value.filter(isId))].slice(0, max) : [];
}

function sanitizeItem(raw: unknown): CanvasBoardItem | undefined {
	if (!isRecord(raw) || !isId(raw.id) || !ITEM_KINDS.has(raw.kind as string) || !isRecord(raw.positions) || !isPoint(raw.positions.visual) || !isPoint(raw.positions.technical)) {
		return undefined;
	}
	if (!isNumber(raw.width, 1, 20_000) || !isNumber(raw.height, 1, 20_000)) {
		return undefined;
	}
	const out: Record<string, unknown> = {
		id: raw.id,
		kind: raw.kind,
		text: text(raw.text, MAX_TEXT) ?? '',
		width: raw.width,
		height: raw.height,
		positions: { visual: point(raw.positions.visual), technical: point(raw.positions.technical) },
		members: ids(raw.members, MAX_MEMBERS),
	};
	for (const key of ['canvasLocked', 'italic', 'underline', 'bold'] as const) {
		if (typeof raw[key] === 'boolean') { out[key] = raw[key]; }
	}
	for (const key of ['textColor', 'strokeColor', 'fill'] as const) {
		if (isColour(raw[key])) { out[key] = raw[key]; }
	}
	const fontFamily = pick(raw.fontFamily, ['sans', 'serif', 'mono'] as const);
	if (fontFamily) { out.fontFamily = fontFamily; }
	const textAlign = pick(raw.textAlign, ['left', 'center', 'right'] as const);
	if (textAlign) { out.textAlign = textAlign; }
	const verticalAlign = pick(raw.verticalAlign, ['top', 'middle', 'bottom'] as const);
	if (verticalAlign) { out.verticalAlign = verticalAlign; }
	const strokeStyle = pick(raw.strokeStyle, ['solid', 'dashed', 'dotted'] as const);
	if (strokeStyle) { out.strokeStyle = strokeStyle; }
	if (raw.scope === 'subscription') { out.scope = 'subscription'; }
	if (isNumber(raw.opacity, 0, 1)) { out.opacity = raw.opacity; }
	if (isNumber(raw.rotation, -360, 360)) { out.rotation = raw.rotation; }
	if (isNumber(raw.strokeWidth, 0, 64)) { out.strokeWidth = raw.strokeWidth; }
	if (isNumber(raw.fontSize, 4, 400)) { out.fontSize = raw.fontSize; }
	if (isShapeId(raw.shape)) { out.shape = raw.shape; }
	if (isLibraryIcon(raw.icon)) { out.icon = raw.icon; }
	if (isInkPath(raw.path)) { out.path = raw.path; }
	if (raw.kind === 'icon' && !out.icon) { return undefined; }
	if (raw.kind === 'ink' && !out.path) { return undefined; }
	return out as unknown as CanvasBoardItem;
}

function sanitizeEndpoint(raw: unknown): CanvasBoardEndpoint | undefined {
	if (!isRecord(raw)) { return undefined; }
	if (raw.kind === 'point') {
		return isPoint(raw.position) ? { kind: 'point', position: point(raw.position) } : undefined;
	}
	if (raw.kind !== 'element' || !isId(raw.elementId)) { return undefined; }
	const port = PORTS.has(raw.port as string) ? raw.port as 'input' | 'output' | 'top' | 'bottom' : undefined;
	const anchor = isRecord(raw.anchor) && isNumber(raw.anchor.x, 0, 1) && isNumber(raw.anchor.y, 0, 1) ? point(raw.anchor as unknown as CanvasBoardPoint) : undefined;
	return { kind: 'element', elementId: raw.elementId, ...(port ? { port } : {}), ...(anchor ? { anchor } : {}) };
}

/** Connector appearance shared by connectors and derived dependency lines. */
function sanitizeStyle(raw: Record<string, unknown>, out: Record<string, unknown>): void {
	const routing = pick(raw.routing, ['straight', 'elbow', 'curve'] as const);
	if (routing) { out.routing = routing; }
	const pattern = pick(raw.pattern, ['solid', 'dashed', 'dotted'] as const);
	if (pattern) { out.pattern = pattern; }
	if (isNumber(raw.width, 0.5, 32)) { out.width = raw.width; }
	if (isColour(raw.stroke)) { out.stroke = raw.stroke; }
}

function sanitizeConnection(raw: unknown): CanvasBoardConnection | undefined {
	if (!isRecord(raw) || !isId(raw.id)) { return undefined; }
	const source = sanitizeEndpoint(raw.source);
	const target = sanitizeEndpoint(raw.target);
	if (!source || !target) { return undefined; }
	const out: Record<string, unknown> = { id: raw.id, source, target };
	if (isRecord(raw.origin) && raw.origin.kind === 'service' && typeof raw.origin.edgeKind === 'string' && /^[A-Za-z_-]{1,40}$/.test(raw.origin.edgeKind)) {
		out.origin = { kind: 'service', edgeKind: raw.origin.edgeKind };
	}
	const label = text(raw.label, 400);
	if (label) { out.label = label; }
	if (isNumber(raw.labelFontSize, 4, 200)) { out.labelFontSize = raw.labelFontSize; }
	if (isColour(raw.labelColor)) { out.labelColor = raw.labelColor; }
	const labelPosition = pick(raw.labelPosition, ['above', 'center', 'below'] as const);
	if (labelPosition) { out.labelPosition = labelPosition; }
	if (isPoint(raw.waypoint)) { out.waypoint = point(raw.waypoint); }
	if (typeof raw.startArrow === 'boolean') { out.startArrow = raw.startArrow; }
	if (typeof raw.endArrow === 'boolean') { out.endArrow = raw.endArrow; }
	sanitizeStyle(raw, out);
	return out as unknown as CanvasBoardConnection;
}

function sanitizeResource(raw: unknown): CanvasBoardResource | undefined {
	if (!isRecord(raw)) { return undefined; }
	const out: { -readonly [K in keyof CanvasBoardResource]: CanvasBoardResource[K] } = {};
	if (isRecord(raw.containerSize) && isNumber(raw.containerSize.width, 1, 40_000) && isNumber(raw.containerSize.height, 1, 40_000)) {
		out.containerSize = { width: raw.containerSize.width, height: raw.containerSize.height };
	}
	const label = text(raw.label, 200);
	if (label) { out.label = label; }
	if (raw.visualParentId === null || isId(raw.visualParentId)) { out.visualParentId = raw.visualParentId; }
	if (typeof raw.canvasLocked === 'boolean') { out.canvasLocked = raw.canvasLocked; }
	return Object.keys(out).length ? out : undefined;
}

/**
 * Checks a board from the webview. Items, connectors and groups are kept in order until a cap is reached;
 * a board that is still too large once checked is dropped whole rather than stored half-written.
 */
export function sanitizeBoardState(value: unknown): CanvasBoardState | undefined {
	if (!isRecord(value)) { return undefined; }
	const items: CanvasBoardItem[] = [];
	const seen = new Set<string>();
	for (const raw of Array.isArray(value.items) ? value.items : []) {
		if (items.length >= MAX_BOARD_ITEMS) { break; }
		const item = sanitizeItem(raw);
		if (item && !seen.has(item.id)) {
			seen.add(item.id);
			items.push(item);
		}
	}
	const connections: CanvasBoardConnection[] = [];
	const seenConnections = new Set<string>();
	for (const raw of Array.isArray(value.connections) ? value.connections : []) {
		if (connections.length >= MAX_BOARD_CONNECTIONS) { break; }
		const connection = sanitizeConnection(raw);
		if (connection && !seenConnections.has(connection.id)) {
			seenConnections.add(connection.id);
			connections.push(connection);
		}
	}
	const groups = Array.isArray(value.groups)
		? value.groups.filter(isRecord).filter(group => isId(group.id)).slice(0, MAX_BOARD_GROUPS)
			.map(group => ({ id: group.id as string, label: text(group.label, 120) ?? '', members: ids(group.members, MAX_MEMBERS) }))
			.filter(group => group.members.length > 1)
		: [];
	const layerOrder = ids(value.layerOrder, MAX_BOARD_ITEMS + MAX_BOARD_RESOURCES);
	const dependencyStyles: Record<string, Record<string, unknown>> = {};
	if (isRecord(value.dependencyStyles)) {
		for (const [key, raw] of Object.entries(value.dependencyStyles).slice(0, MAX_BOARD_CONNECTIONS)) {
			if (!isId(key) || !isRecord(raw)) { continue; }
			const style: Record<string, unknown> = {};
			sanitizeStyle(raw, style);
			if (Object.keys(style).length) { dependencyStyles[key] = style; }
		}
	}
	const resources: Record<string, CanvasBoardResource> = {};
	if (isRecord(value.resources)) {
		let count = 0;
		for (const [id, raw] of Object.entries(value.resources)) {
			if (count >= MAX_BOARD_RESOURCES) { break; }
			const resource = isId(id) ? sanitizeResource(raw) : undefined;
			if (resource) {
				resources[id] = resource;
				count++;
			}
		}
	}
	const board: CanvasBoardState = {
		items,
		connections,
		...(groups.length ? { groups } : {}),
		...(layerOrder.length ? { layerOrder } : {}),
		...(Object.keys(dependencyStyles).length ? { dependencyStyles } : {}),
		...(Object.keys(resources).length ? { resources } : {}),
	};
	if (!items.length && !connections.length && Object.keys(board).length === 2) { return undefined; }
	return JSON.stringify(board).length <= MAX_BOARD_CHARS ? board : undefined;
}
