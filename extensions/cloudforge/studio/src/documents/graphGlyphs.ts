/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Small signs inside large dots, so that a dot says what it is without its colour. Lines on a square of 24.
export const glyphs = {
	network: 'M12 4v5M6 20v-4h12v4M12 9v7M9.5 4h5v4h-5zM3.5 17h5v4h-5zM15.5 17h5v4h-5z',
	compute: 'M4 5h16v6H4zM4 13h16v6H4zM7.5 8h.01M7.5 16h.01M11 8h5M11 16h5',
	app: 'M4 5h16v14H4zM4 9.5h16M7 7.2h.01M10 7.2h.01',
	data: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
	security: 'M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6zM9 12l2.2 2.2L15.2 10',
	identity: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.6-3.9 3.6-6 7.5-6s6.9 2.1 7.5 6',
	monitoring: 'M3 12h4l3-7 4 14 3-7h4',
	group: 'M3.5 6h6l2 2.5h9V19h-17z',
	page: 'M5 8h14M5 13h14M5 18h9',
	note: 'M5 7h14M5 12h14M5 17h8',
	file: 'M9 6l-6 6 6 6M15 6l6 6-6 6',
	decision: 'M12 4v16M7.5 20h9M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z',
	runbook: 'M3 6l1.8 1.8L8 4.6M3 12.4l1.8 1.8L8 11M3 18.8l1.8 1.8L8 17.4M12 6.5h9M12 13h9M12 19.3h9',
	incident: 'M12 3.5l9.5 17h-19zM12 10v4.5M12 17.5h.01',
	work: 'M4 12.5l5.5 5.5L20 6.5',
	idea: 'M9 17.5h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9v3.6h7v-3.6A6 6 0 0 0 12 3z',
	meeting: 'M3.5 4.5h17v12H12l-4.5 4v-4h-4z',
	daily: 'M4 6h16v14.5H4zM4 11h16M8.5 3v5M15.5 3v5',
	api: 'M9 4c-3.5 0-1 8-5 8 4 0 1.5 8 5 8M15 4c3.5 0 1 8 5 8-4 0-1.5 8-5 8',
	module: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9'
} as const;
export type Glyph = keyof typeof glyphs;
const made = new Map<Glyph, Path2D>();
export const glyphPath = (glyph: Glyph): Path2D => { let path = made.get(glyph); if (!path) { path = new Path2D(glyphs[glyph]); made.set(glyph, path); } return path; };
