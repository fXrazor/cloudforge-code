/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Database tables of a text as a picture for a page, in the colours of the theme around it.

import { coversLine, headFit, headScale, lineHead, trimPath } from './arrowHeads.ts';
import { connectionPath, connectionPathBounds } from './connectionGeometry.ts';
import { connectionEnds } from './designConnections.ts';
import { textWidth } from './drawingTextFit.ts';
import type { Architecture } from './model.ts';
import { keyColumns, tableColours, tableSpace } from './schema.ts';
import { headerTextColor } from './shapes.ts';
import { drawSchemaText } from './schemaDrawing.ts';

const escape = (text: string) => text.replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!);
const fitted = (text: string, size: number, most: number) => { if (textWidth(text, size) <= most) { return escape(text); } let end = text.length; while (end > 1 && textWidth(text.slice(0, end) + '…', size) > most) { end--; } return escape(text.slice(0, end)) + '…'; };

/** `name` keeps the arrow heads of several pictures on one page apart. */
export function schemaPicture(text: string, name: string): { svg: string; notes: readonly string[] } | undefined {
	let count = 0; const made = drawSchemaText(text, { x: 0, y: 0 }, () => name + '-' + ++count); if (!made) { return undefined; }
	const architecture = { name: '', resources: [], ...made.drawing } as unknown as Architecture; const keys = keyColumns(architecture.connections); const boxes: { x: number; y: number; width: number; height: number }[] = architecture.items.map(item => ({ ...item.positions.visual, width: item.width, height: item.height }));
	const lines = architecture.connections.flatMap((line, at) => {
		const ends = connectionEnds(architecture, line, 'visual'); if (!ends) { return []; } const points = [ends.source.x, ends.source.y, ends.target.x, ends.target.y] as const; boxes.push(connectionPathBounds(line, ...points, ends.sides)); const [path] = connectionPath(line, ...points, ends.sides); const size = headScale(1.5);
		const heads = (['start', 'end'] as const).map(end => lineHead(line, end)); const markers = heads.map((head, index) => head ? `<marker id="${name}-${at}-${index}" viewBox="-1 -1 12 12" refX="${headFit(head, 1.5).refX}" refY="5" markerWidth="${size}" markerHeight="${size}" orient="auto-start-reverse"><path d="${head.d}" fill="${head.hollow || coversLine(head) ? 'var(--panel-solid, #fff)' : 'none'}" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></marker>` : '').join('');
		return [`<defs>${markers}</defs><path d="${trimPath(path, heads[0] ? headFit(heads[0], 1.5).trim : 0, heads[1] ? headFit(heads[1], 1.5).trim : 0)}" fill="none" stroke="currentColor" stroke-width="1.5"${heads[0] ? ` marker-start="url(#${name}-${at}-0)"` : ''}${heads[1] ? ` marker-end="url(#${name}-${at}-1)"` : ''}/>`];
	}).join('');
	const cards = architecture.items.map(item => {
		const { x, y } = item.positions.visual; const { width, height, table } = item; if (!table) { return `<g transform="translate(${x},${y})"><rect width="${width}" height="${height}" rx="12" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="5 4"/><text x="16" y="28" font-size="13" font-weight="650" fill="currentColor">${fitted(item.text, 13, width - 32)}</text></g>`; }
		const colour = table.colour ?? tableColours[0]; const rows = table.columns.map((column, at) => {
			const middle = tableSpace.head + at * tableSpace.row + tableSpace.row / 2; const type = column.type ? column.type + (column.required || column.pk ? '' : '?') : ''; const typeWide = Math.min(textWidth(type, 12), width * 0.5); const mark = column.pk ? 'PK' : keys.get(item.id)?.has(column.id) ? 'FK' : '';
			return `${at ? `<path d="M0 ${middle - tableSpace.row / 2}H${width}" stroke="currentColor" stroke-opacity=".12"/>` : ''}${mark ? `<text x="9" y="${middle}" font-size="9.5" font-weight="700" fill="${colour}" dominant-baseline="central">${mark}</text>` : ''}<text x="31" y="${middle}" font-size="13"${column.pk ? ' font-weight="650"' : ''} fill="currentColor" dominant-baseline="central">${fitted(column.name, 13, width - typeWide - 56)}</text>${type ? `<text x="${width - 12}" y="${middle}" font-size="12" text-anchor="end" fill="currentColor" fill-opacity=".62" dominant-baseline="central">${fitted(type, 12, width * 0.5)}</text>` : ''}`;
		}).join('');
		return `<g transform="translate(${x},${y})">${table.note ? `<title>${escape(table.note)}</title>` : ''}<rect width="${width}" height="${height}" rx="10" fill="var(--panel-solid, #fff)"/><path d="M0 ${tableSpace.head}V10a10 10 0 0 1 10-10H${width - 10}a10 10 0 0 1 10 10V${tableSpace.head}Z" fill="${colour}"/><text x="14" y="${tableSpace.head / 2}" font-size="14" font-weight="650" fill="${headerTextColor(colour)}" dominant-baseline="central">${fitted(item.text, 14, width - 28)}</text>${rows}<rect width="${width}" height="${height}" rx="10" fill="none" stroke="${colour}" stroke-opacity=".5"/></g>`;
	}).join('');
	const left = Math.min(...boxes.map(box => box.x)) - 8; const top = Math.min(...boxes.map(box => box.y)) - 8; const width = Math.max(...boxes.map(box => box.x + box.width)) + 8 - left; const height = Math.max(...boxes.map(box => box.y + box.height)) + 8 - top;
	const names = architecture.items.filter(item => item.table).map(item => item.text).join(', ');
	return { svg: `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Database diagram: ${escape(names)}" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}" font-family="Inter, system-ui, sans-serif">${lines}${cards}</svg>`, notes: made.notes };
}
