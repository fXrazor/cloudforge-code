/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/** Original normalized SVG geometry; no third-party stencil assets. */
export const shapeDefinitions = [
	{ id: 'rectangle', label: 'Rectangle', category:'Basic shapes', path: 'M 2 2 H 98 V 98 H 2 Z' },
	{ id: 'ellipse', label: 'Ellipse', category:'Basic shapes', path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' },
	{ id: 'diamond', label: 'Diamond', category:'Basic shapes', path: 'M 50 2 L 98 50 L 50 98 L 2 50 Z' },
	{ id: 'hexagon', label: 'Hexagon', category:'Basic shapes', path: 'M 25 2 H 75 L 98 50 L 75 98 H 25 L 2 50 Z' },
	{ id: 'pentagon', label: 'Pentagon', category:'Basic shapes', path: 'M 50 2 L 98 39 L 80 98 H 20 L 2 39 Z' },
	{ id: 'triangle', label: 'Triangle', category:'Basic shapes', path: 'M 50 2 L 98 98 H 2 Z' },
	{ id: 'rounded', label: 'Rounded rectangle', category:'Basic shapes', path: 'M 14 2 H 86 C 93 2 98 8 98 18 V 82 C 98 92 93 98 86 98 H 14 C 7 98 2 92 2 82 V 18 C 2 8 7 2 14 2 Z' },
	{ id: 'star', label: 'Star', category:'Basic shapes', path: 'M 50 2 L 61.8 36.2 L 98 36.9 L 69.1 58.8 L 79.7 98 L 50 72 L 20.3 98 L 30.9 58.8 L 2 36.9 L 38.2 36.2 Z' },
	{ id: 'speech', label: 'Speech bubble', category:'Basic shapes', path: 'M 10 2 H 90 C 95 2 98 6 98 12 V 66 C 98 72 95 76 90 76 H 42 L 24 98 V 76 H 10 C 5 76 2 72 2 66 V 12 C 2 6 5 2 10 2 Z' },
	{ id: 'cloud', label: 'Cloud', category:'Basic shapes', path: 'M 26 90 C 10 90 2 79 2 66 C 2 54 10 45 20 43 C 20 25 32 12 48 12 C 61 12 71 20 75 33 C 89 33 98 45 98 60 C 98 77 88 90 74 90 Z' },
	{ id: 'plus', label: 'Plus', category:'Basic shapes', path: 'M 35 2 H 65 V 35 H 98 V 65 H 65 V 98 H 35 V 65 H 2 V 35 H 35 Z' },
	{ id: 'arrow-right', label: 'Arrow right', category:'Arrows', path: 'M 2 28 H 60 V 4 L 98 50 L 60 96 V 72 H 2 Z' },
	{ id: 'arrow-both', label: 'Double arrow', category:'Arrows', path: 'M 2 50 L 28 6 V 30 H 72 V 6 L 98 50 L 72 94 V 70 H 28 V 94 Z' },
	{ id: 'chevron', label: 'Chevron', category:'Arrows', path: 'M 2 2 H 74 L 98 50 L 74 98 H 2 L 26 50 Z' },
	{ id: 'block-arrow', label: 'Block arrow', category:'Arrows', solid: true, path: 'M 2 44 L 70 29 L 65 8 C 64 3 67 1 70 4 L 97 46 C 99 49 99 51 97 54 L 70 96 C 67 99 64 97 65 92 L 70 71 L 2 56 C 0 54 0 46 2 44 Z' },
	{ id: 'process', label: 'Process', category:'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z' },
	{ id: 'decision', label: 'Decision', category:'Flowchart', path: 'M 50 2 L 98 50 L 50 98 L 2 50 Z' },
	{ id: 'terminator', label: 'Start / end', category:'Flowchart', path: 'M 25 2 H 75 A 23 48 0 0 1 75 98 H 25 A 23 48 0 0 1 25 2 Z' },
	{ id: 'data', label: 'Input / output', category:'Flowchart', path: 'M 20 2 H 98 L 80 98 H 2 Z' },
	{ id: 'document', label: 'Document', category:'Flowchart', path: 'M 2 2 H 98 V 83 C 65 55 35 110 2 83 Z' },
	{ id: 'database', label: 'Database', category:'Flowchart', path: 'M 2 15 C 2 -2 98 -2 98 15 V 85 C 98 102 2 102 2 85 Z M 2 15 C 2 32 98 32 98 15' },
	{ id: 'subprocess', label: 'Subprocess', category:'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 16 2 V 98 M 84 2 V 98' },
	{ id: 'manual', label: 'Manual operation', category:'Flowchart', path: 'M 2 2 H 98 L 80 98 H 20 Z' },
	{ id: 'preparation', label: 'Preparation', category:'Flowchart', path: 'M 20 2 H 80 L 98 50 L 80 98 H 20 L 2 50 Z' },
	{ id: 'connector', label: 'Connector', category:'Flowchart', path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' }
] as const;

export type ShapeId = typeof shapeDefinitions[number]['id'];
export function shapeStrokeDash(style: 'solid' | 'dashed' | 'dotted' = 'solid', width = 1.5): string | undefined {
	return style === 'solid' ? undefined : style === 'dashed' ? `${width * 4} ${width * 3}` : `${width} ${width * 3}`;
}
export function shapeDefinition(id?: ShapeId) {
	return shapeDefinitions.find(shape => shape.id === id) ?? shapeDefinitions[0];
}

/** Colours a shape has until someone picks one. A solid shape is ink: black on light, light on dark (`ink` is the canvas text colour). */
export function shapeDefaults(id: ShapeId | undefined, ink: string): { fill: string; stroke: string } {
	return 'solid' in shapeDefinition(id) ? { fill: ink, stroke: ink } : { fill: '#eef2ff', stroke: '#7565bd' };
}

export function shapeTextColor(fill: string): string {
	const channels = /^#[0-9a-f]{6}$/i.test(fill) ? fill.slice(1).match(/../g)!.map(value => {
		const channel = parseInt(value, 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) : [1, 1, 1];
	return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 > 0.179 ? '#000000' : '#ffffff';
}
