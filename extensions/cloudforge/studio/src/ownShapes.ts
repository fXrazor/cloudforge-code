/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Your own SVG shapes: an uploaded file is cleaned and kept inside the drawing itself, so it travels
// with the project, components and exports. It is only ever shown as an image, where scripts cannot run.

import type { BoardItem } from './model.ts';
import { isLibraryIconPath } from './iconLibrary.ts';

const limit = 60_000;
/** All uploaded shapes of one design together, so a project always stays small enough to save. */
export const ownShapesLimit = 500_000;
const pattern = /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/;

export const isOwnShape = (icon: unknown): icon is string => typeof icon === 'string' && icon.length <= limit * 1.4 && pattern.test(icon);
/** The picture of an icon drawing, when it is one that may be shown. */
export const drawingIcon = (item: Pick<BoardItem, 'kind' | 'icon'>): string | undefined => item.kind === 'icon' && (isLibraryIconPath(item.icon) || isOwnShape(item.icon)) ? item.icon : undefined;
/** Where the picture of an icon is loaded from. */
export const iconUrl = (icon: string) => isOwnShape(icon) ? icon : './assets/' + icon;

/** Takes scripts, event handlers, embedded pages and links to other files out of an SVG. */
export function cleanSvg(text: string): string {
	return text.replace(/^\uFEFF/, '').replace(/<\?xml[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>|<!--[\s\S]*?-->/gi, '')
		.replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[\s\S]*?(?:<\/\1\s*>|\/>)/gi, '')
		.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
		.replace(/\s(?:xlink:)?href\s*=\s*(?:"(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '')
		.replace(/@import[^;]+;?/gi, '').replace(/url\(\s*(["']?)(?!#|data:)[^)]*\)/gi, 'none').trim();
}

/** The picture and its natural size, at most 240 wide or high. */
export function ownShape(text: string): { icon: string; width: number; height: number } | { problem: string } {
	const svg = cleanSvg(text); const open = /^<svg\b[^>]*>/i.exec(svg)?.[0];
	if (!open || !/<\/svg\s*>$/i.test(svg)) { return { problem: 'That file is not an SVG drawing.' }; }
	if (svg.length > limit) { return { problem: 'That SVG is too big. Use one under 60 KB.' }; }
	const number = (name: string) => { const value = new RegExp('\\s' + name + '\\s*=\\s*["\']\\s*([\\d.]+)(?:px)?\\s*["\']', 'i').exec(open)?.[1]; return value ? Number(value) : undefined; };
	const box = /\sviewBox\s*=\s*["']([^"']+)["']/i.exec(open)?.[1].trim().split(/[\s,]+/).map(Number);
	const width = box?.[2] || number('width') || 100; const height = box?.[3] || number('height') || 100;
	if (!Number.isFinite(width / height) || width <= 0 || height <= 0) { return { problem: 'That SVG has no size.' }; }
	// An image needs the SVG namespace and a size of its own; without a viewBox it would not scale.
	const rest = open.replace(/\s(?:width|height|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
	const head = rest.replace(/^<svg/i, `<svg${/\sxmlns\s*=/.test(rest) ? '' : ' xmlns="http://www.w3.org/2000/svg"'}${box ? '' : ` viewBox="0 0 ${width} ${height}"`} width="${width}" height="${height}"`);
	const bytes = new TextEncoder().encode(head + svg.slice(open.length)); let binary = ''; for (const byte of bytes) { binary += String.fromCharCode(byte); }
	const scale = Math.min(1, 240 / Math.max(width, height)) * Math.max(1, 48 / Math.max(width, height));
	return { icon: 'data:image/svg+xml;base64,' + btoa(binary), width: Math.max(24, Math.round(width * scale)), height: Math.max(24, Math.round(height * scale)) };
}
