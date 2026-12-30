/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/** Original normalized SVG geometry; no third-party stencil assets. */
export const shapeDefinitions = [
	{ id: 'rectangle', label: 'Rectangle', category: 'Basic shapes', path: 'M 2 2 H 98 V 98 H 2 Z' },
	{ id: 'ellipse', label: 'Ellipse', category: 'Basic shapes', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' },
	{ id: 'diamond', label: 'Diamond', category: 'Basic shapes', square: true, path: 'M 50 2 L 98 50 L 50 98 L 2 50 Z' },
	{ id: 'hexagon', label: 'Hexagon', category: 'Basic shapes', path: 'M 25 2 H 75 L 98 50 L 75 98 H 25 L 2 50 Z' },
	{ id: 'pentagon', label: 'Pentagon', category: 'Basic shapes', square: true, path: 'M 50 2 L 98 39 L 80 98 H 20 L 2 39 Z' },
	{ id: 'triangle', label: 'Triangle', category: 'Basic shapes', square: true, path: 'M 50 2 L 98 98 H 2 Z' },
	{ id: 'rounded', label: 'Rounded rectangle', category: 'Basic shapes', path: 'M 14 2 H 86 C 93 2 98 8 98 18 V 82 C 98 92 93 98 86 98 H 14 C 7 98 2 92 2 82 V 18 C 2 8 7 2 14 2 Z' },
	{ id: 'star', label: 'Star', category: 'Basic shapes', square: true, path: 'M 50 2 L 61.8 36.2 L 98 36.9 L 69.1 58.8 L 79.7 98 L 50 72 L 20.3 98 L 30.9 58.8 L 2 36.9 L 38.2 36.2 Z' },
	{ id: 'speech', label: 'Speech bubble', category: 'Basic shapes', path: 'M 10 2 H 90 C 95 2 98 6 98 12 V 66 C 98 72 95 76 90 76 H 42 L 24 98 V 76 H 10 C 5 76 2 72 2 66 V 12 C 2 6 5 2 10 2 Z' },
	{ id: 'cloud', label: 'Cloud', category: 'Basic shapes', path: 'M 26 90 C 10 90 2 79 2 66 C 2 54 10 45 20 43 C 20 25 32 12 48 12 C 61 12 71 20 75 33 C 89 33 98 45 98 60 C 98 77 88 90 74 90 Z' },
	{ id: 'plus', label: 'Plus', category: 'Basic shapes', square: true, path: 'M 35 2 H 65 V 35 H 98 V 65 H 65 V 98 H 35 V 65 H 2 V 35 H 35 Z' },
	{ id: 'parallelogram', label: 'Parallelogram', category: 'Basic shapes', path: 'M 24 2 H 98 L 76 98 H 2 Z' },
	{ id: 'trapezoid', label: 'Trapezoid', category: 'Basic shapes', path: 'M 24 2 H 76 L 98 98 H 2 Z' },
	{ id: 'octagon', label: 'Octagon', category: 'Basic shapes', square: true, path: 'M 30 2 H 70 L 98 30 V 70 L 70 98 H 30 L 2 70 V 30 Z' },
	{ id: 'flower', label: 'Flower', category: 'Basic shapes', square: true, path: 'M 36 14 A 17 17 0 0 1 64 14 A 17 17 0 0 1 86 36 A 17 17 0 0 1 86 64 A 17 17 0 0 1 64 86 A 17 17 0 0 1 36 86 A 17 17 0 0 1 14 64 A 17 17 0 0 1 14 36 A 17 17 0 0 1 36 14 Z' },
	{ id: 'brace-left', label: 'Left brace', category: 'Basic shapes', narrow: true, open: true, path: 'M 90 2 C 60 2 55 8 55 22 V 36 C 55 45 45 50 20 50 C 45 50 55 55 55 64 V 78 C 55 92 60 98 90 98' },
	{ id: 'brace-right', label: 'Right brace', category: 'Basic shapes', narrow: true, open: true, path: 'M 10 2 C 40 2 45 8 45 22 V 36 C 45 45 55 50 80 50 C 55 50 45 55 45 64 V 78 C 45 92 40 98 10 98' },
	{ id: 'half-circle', label: 'Half circle', category: 'Basic shapes', path: 'M 2 96 A 48 92 0 0 1 98 96 Z' },
	{ id: 'right-triangle', label: 'Right triangle', category: 'Basic shapes', path: 'M 2 2 L 98 98 H 2 Z' },
	{ id: 'ring', label: 'Ring', category: 'Basic shapes', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z M 74 50 A 24 24 0 1 0 26 50 A 24 24 0 1 0 74 50 Z' },
	{ id: 'heart', label: 'Heart', category: 'Basic shapes', square: true, path: 'M 50 96 C 20 72 2 54 2 31 C 2 14 13 4 27 4 C 37 4 46 10 50 20 C 54 10 63 4 73 4 C 87 4 98 14 98 31 C 98 54 80 72 50 96 Z' },
	{ id: 'arrow-right', label: 'Arrow right', category: 'Arrows', path: 'M 2 28 H 60 V 4 L 98 50 L 60 96 V 72 H 2 Z' },
	{ id: 'arrow-both', label: 'Double arrow', category: 'Arrows', path: 'M 2 50 L 28 6 V 30 H 72 V 6 L 98 50 L 72 94 V 70 H 28 V 94 Z' },
	{ id: 'chevron', label: 'Chevron', category: 'Arrows', path: 'M 2 2 H 74 L 98 50 L 74 98 H 2 L 26 50 Z' },
	{ id: 'arrow-left', label: 'Arrow left', category: 'Arrows', path: 'M 98 28 H 40 V 4 L 2 50 L 40 96 V 72 H 98 Z' },
	{ id: 'arrow-up', label: 'Arrow up', category: 'Arrows', square: true, path: 'M 28 98 V 40 H 4 L 50 2 L 96 40 H 72 V 98 Z' },
	{ id: 'arrow-down', label: 'Arrow down', category: 'Arrows', square: true, path: 'M 28 2 V 60 H 4 L 50 98 L 96 60 H 72 V 2 Z' },
	{ id: 'arrow-tag', label: 'Pentagon arrow', category: 'Arrows', path: 'M 2 2 H 72 L 98 50 L 72 98 H 2 Z' },
	{ id: 'arrow-bent', label: 'Bent arrow', category: 'Arrows', square: true, path: 'M 2 98 V 48 C 2 28 14 18 34 18 H 66 V 2 L 98 32 L 66 62 V 46 H 40 C 33 46 30 49 30 56 V 98 Z' },
	{ id: 'arrow-uturn', label: 'U-turn arrow', category: 'Arrows', square: true, path: 'M 2 98 V 40 C 2 16 16 2 38 2 C 60 2 74 16 74 40 V 58 H 98 L 61 98 L 24 58 H 48 V 42 C 48 32 45 28 38 28 C 31 28 28 32 28 42 V 98 Z' },
	{ id: 'block-arrow', label: 'Block arrow', category: 'Arrows', solid: true, path: 'M 2 44 L 70 29 L 65 8 C 64 3 67 1 70 4 L 97 46 C 99 49 99 51 97 54 L 70 96 C 67 99 64 97 65 92 L 70 71 L 2 56 C 0 54 0 46 2 44 Z' },
	{ id: 'process', label: 'Process', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z' },
	{ id: 'decision', label: 'Decision', category: 'Flowchart', path: 'M 50 2 L 98 50 L 50 98 L 2 50 Z' },
	{ id: 'terminator', label: 'Start / end', category: 'Flowchart', path: 'M 25 2 H 75 A 23 48 0 0 1 75 98 H 25 A 23 48 0 0 1 25 2 Z' },
	{ id: 'data', label: 'Input / output', category: 'Flowchart', path: 'M 20 2 H 98 L 80 98 H 2 Z' },
	{ id: 'document', label: 'Document', category: 'Flowchart', path: 'M 2 2 H 98 V 83 C 65 55 35 110 2 83 Z' },
	{ id: 'database', label: 'Database', category: 'Flowchart', path: 'M 2 15 C 2 -2 98 -2 98 15 V 85 C 98 102 2 102 2 85 Z M 2 15 C 2 32 98 32 98 15' },
	{ id: 'subprocess', label: 'Subprocess', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 16 2 V 98 M 84 2 V 98' },
	{ id: 'manual', label: 'Manual operation', category: 'Flowchart', path: 'M 2 2 H 98 L 80 98 H 20 Z' },
	{ id: 'preparation', label: 'Preparation', category: 'Flowchart', path: 'M 20 2 H 80 L 98 50 L 80 98 H 20 L 2 50 Z' },
	{ id: 'connector', label: 'Connector', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' },
	{ id: 'multi-document', label: 'Multiple documents', category: 'Flowchart', path: 'M 2 18 H 82 V 84 C 56 64 30 104 2 84 Z M 10 18 V 10 H 90 V 76 L 82 78 M 18 10 V 2 H 98 V 68 L 90 70' },
	{ id: 'manual-input', label: 'Manual input', category: 'Flowchart', path: 'M 2 26 L 98 2 V 98 H 2 Z' },
	{ id: 'direct-data', label: 'Direct access storage', category: 'Flowchart', path: 'M 14 2 H 86 C 102 2 102 98 86 98 H 14 C -2 98 -2 2 14 2 Z M 86 2 C 70 2 70 98 86 98' },
	{ id: 'internal-storage', label: 'Internal storage', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 14 2 V 98 M 2 18 H 98' },
	{ id: 'delay', label: 'Delay', category: 'Flowchart', path: 'M 2 2 H 58 C 84 2 98 24 98 50 C 98 76 84 98 58 98 H 2 Z' },
	{ id: 'stored-data', label: 'Stored data', category: 'Flowchart', path: 'M 16 2 H 98 C 82 18 82 82 98 98 H 16 C -3 82 -3 18 16 2 Z' },
	{ id: 'merge', label: 'Merge', category: 'Flowchart', path: 'M 2 2 H 98 L 50 98 Z' },
	{ id: 'extract', label: 'Extract', category: 'Flowchart', path: 'M 50 2 L 98 98 H 2 Z' },
	{ id: 'or', label: 'Or', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z M 50 2 V 98 M 2 50 H 98' },
	{ id: 'summing', label: 'Summing junction', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z M 16 16 L 84 84 M 84 16 L 16 84' },
	{ id: 'display', label: 'Display', category: 'Flowchart', path: 'M 22 2 H 78 C 91 14 98 30 98 50 C 98 70 91 86 78 98 H 22 L 2 50 Z' },
	{ id: 'off-page', label: 'Off-page connector', category: 'Flowchart', square: true, path: 'M 2 2 H 98 V 66 L 50 98 L 2 66 Z' },
	{ id: 'annotation-right', label: 'Annotation right', category: 'Flowchart', open: true, path: 'M 2 2 C 14 2 14 8 14 24 C 14 44 18 50 26 50 C 18 50 14 56 14 76 C 14 92 14 98 2 98 M 38 26 H 98 M 38 50 H 98 M 38 74 H 98' },
	{ id: 'annotation-left', label: 'Annotation left', category: 'Flowchart', open: true, path: 'M 98 2 C 86 2 86 8 86 24 C 86 44 82 50 74 50 C 82 50 86 56 86 76 C 86 92 86 98 98 98 M 2 26 H 62 M 2 50 H 62 M 2 74 H 62' },
	{ id: 'annotation', label: 'Annotation', category: 'Flowchart', open: true, path: 'M 20 2 H 2 V 98 H 20' },
	{ id: 'process-lined', label: 'Lined process', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 2 24 H 98' },
	{ id: 'process-divided', label: 'Divided process', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 2 24 H 98 M 50 24 V 98' },
	{ id: 'sequential', label: 'Sequential access storage', category: 'Flowchart', square: true, path: 'M 98 98 H 50 A 48 48 0 1 1 98 50 C 98 68 90 80 80 88 H 98 Z' },
	{ id: 'multi-process', label: 'Multi process', category: 'Flowchart', path: 'M 7 24 H 77 C 80 24 82 27 82 30 V 92 C 82 96 80 98 77 98 H 7 C 4 98 2 96 2 92 V 30 C 2 27 4 24 7 24 Z M 10 24 V 19 C 10 15 12 13 15 13 H 85 C 88 13 90 15 90 19 V 81 C 90 85 88 87 85 87 H 82 M 18 13 V 8 C 18 4 20 2 23 2 H 93 C 96 2 98 4 98 8 V 70 C 98 74 96 76 93 76 H 90' },
	{ id: 'lined-document', label: 'Lined document', category: 'Flowchart', path: 'M 2 2 H 98 V 83 C 65 55 35 110 2 83 Z M 14 2 V 88' },
	{ id: 'tape', label: 'Paper tape', category: 'Flowchart', path: 'M 2 14 C 34 38 66 -10 98 14 V 86 C 66 62 34 110 2 86 Z' },
	{ id: 'section', label: 'Section', category: 'Flowchart', path: 'M 8 2 H 92 C 96 2 98 5 98 10 V 90 C 98 95 96 98 92 98 H 8 C 4 98 2 95 2 90 V 10 C 2 5 4 2 8 2 Z M 2 26 H 98' },
	{ id: 'loop-start', label: 'Loop limit', category: 'Flowchart', path: 'M 18 2 H 82 L 98 22 V 98 H 2 V 22 Z' },
	{ id: 'loop-end', label: 'Loop end', category: 'Flowchart', path: 'M 2 2 H 98 V 78 L 82 98 H 18 L 2 78 Z' },
	{ id: 'card', label: 'Card', category: 'Flowchart', path: 'M 22 2 H 98 V 98 H 2 V 22 Z' },
	{ id: 'note-fold', label: 'Folded note', category: 'Flowchart', path: 'M 2 2 H 98 V 78 L 78 98 H 2 Z M 98 78 H 78 V 98' },
	{ id: 'start-event', label: 'Start event', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' },
	{ id: 'stop-event', label: 'Stop event', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z M 84 50 A 34 34 0 1 1 16 50 A 34 34 0 1 1 84 50 Z' },
	{ id: 'state-event', label: 'Intermediate event', category: 'Flowchart', square: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z M 58 50 A 8 8 0 1 1 42 50 A 8 8 0 1 1 58 50 Z' },
	{ id: 'junction', label: 'Junction', category: 'Flowchart', square: true, solid: true, path: 'M 98 50 A 48 48 0 1 1 2 50 A 48 48 0 1 1 98 50 Z' },
	{ id: 'collate', label: 'Collate', category: 'Flowchart', square: true, path: 'M 2 2 H 98 L 2 98 H 98 Z' },
	{ id: 'disk', label: 'Disk storage', category: 'Flowchart', path: 'M 2 15 C 2 -2 98 -2 98 15 V 85 C 98 102 2 102 2 85 Z M 2 15 C 2 32 98 32 98 15 M 2 27 C 2 44 98 44 98 27' },
	{ id: 'lightning', label: 'Communication link', category: 'Flowchart', square: true, path: 'M 62 2 L 14 56 H 46 L 34 98 L 86 40 H 54 Z' },
	{ id: 'text-lines', label: 'Text block', category: 'Flowchart', open: true, path: 'M 2 14 H 98 M 2 38 H 98 M 2 62 H 98 M 2 86 H 66' },
	{ id: 'braces', label: 'Braces', category: 'Flowchart', open: true, path: 'M 22 2 C 12 2 10 6 10 18 V 38 C 10 46 8 50 2 50 C 8 50 10 54 10 62 V 82 C 10 94 12 98 22 98 M 78 2 C 88 2 90 6 90 18 V 38 C 90 46 92 50 98 50 C 92 50 90 54 90 62 V 82 C 90 94 88 98 78 98' },
	{ id: 'burst', label: 'Burst', category: 'Flowchart', path: 'M 50 2 L 59 19 L 74 7 L 76 26 L 94 22 L 86 39 L 98 50 L 86 61 L 94 78 L 76 74 L 74 93 L 59 81 L 50 98 L 41 81 L 26 93 L 24 74 L 6 78 L 14 61 L 2 50 L 14 39 L 6 22 L 24 26 L 26 7 L 41 19 Z' },
	{ id: 'folder', label: 'Folder', category: 'Flowchart', path: 'M 2 98 V 8 C 2 4 4 2 7 2 H 36 L 46 18 H 93 C 96 18 98 20 98 24 V 98 Z' },
	{ id: 'bucket', label: 'Bucket', category: 'Flowchart', path: 'M 2 14 C 2 -2 98 -2 98 14 L 84 88 C 82 101 18 101 16 88 Z M 2 14 C 2 30 98 30 98 14' },
	{ id: 'queue', label: 'Queue', category: 'Flowchart', path: 'M 2 2 H 98 V 98 H 2 Z M 26 2 V 98 M 50 2 V 98 M 74 2 V 98' },
	{ id: 'callout-square', label: 'Square callout', category: 'Callouts', path: 'M 2 2 H 98 V 74 H 46 L 26 98 V 74 H 2 Z' },
	{ id: 'callout-oval', label: 'Oval callout', category: 'Callouts', path: 'M 50 2 C 78 2 98 18 98 40 C 98 62 78 78 50 78 C 44 78 39 77 34 76 L 14 98 L 18 69 C 8 62 2 52 2 40 C 2 18 22 2 50 2 Z' },
	{ id: 'callout-thought', label: 'Thought bubble', category: 'Callouts', path: 'M 28 72 C 12 72 2 62 2 48 C 2 37 9 29 19 27 C 20 12 31 2 47 2 C 60 2 70 9 74 20 C 88 20 98 31 98 46 C 98 62 88 72 74 72 Z M 28 82 A 6 6 0 1 1 16 82 A 6 6 0 1 1 28 82 Z M 14 94 A 4 4 0 1 1 6 94 A 4 4 0 1 1 14 94 Z' },
	{ id: 'callout-right', label: 'Callout right', category: 'Callouts', path: 'M 2 2 H 78 V 36 L 98 50 L 78 64 V 98 H 2 Z' },
	{ id: 'callout-left', label: 'Callout left', category: 'Callouts', path: 'M 98 2 H 22 V 36 L 2 50 L 22 64 V 98 H 98 Z' },
	{ id: 'callout-up', label: 'Callout up', category: 'Callouts', path: 'M 2 98 V 24 H 38 L 50 2 L 62 24 H 98 V 98 Z' },
	{ id: 'callout-down', label: 'Callout down', category: 'Callouts', path: 'M 2 2 V 76 H 38 L 50 98 L 62 76 H 98 V 2 Z' },
	{ id: 'banner', label: 'Banner', category: 'Callouts', path: 'M 2 16 H 98 L 88 50 L 98 84 H 2 L 12 50 Z' },
	{ id: 'person', label: 'Person', category: 'People and devices', square: true, path: 'M 71 24 A 21 21 0 1 1 29 24 A 21 21 0 1 1 71 24 Z M 8 98 C 8 70 24 56 50 56 C 76 56 92 70 92 98 Z' },
	{ id: 'actor', label: 'Actor', category: 'People and devices', square: true, path: 'M 64 16 A 14 14 0 1 1 36 16 A 14 14 0 1 1 64 16 Z M 50 30 V 64 M 18 42 H 82 M 50 64 L 22 98 M 50 64 L 78 98' },
	{ id: 'monitor-screen', label: 'Screen', category: 'People and devices', square: true, path: 'M 6 4 H 94 C 97 4 98 6 98 9 V 71 C 98 74 97 76 94 76 H 6 C 3 76 2 74 2 71 V 9 C 2 6 3 4 6 4 Z M 50 76 V 96 M 28 96 H 72' },
	{ id: 'phone-device', label: 'Phone', category: 'People and devices', square: true, path: 'M 32 2 H 68 C 73 2 76 5 76 10 V 90 C 76 95 73 98 68 98 H 32 C 27 98 24 95 24 90 V 10 C 24 5 27 2 32 2 Z M 44 88 H 56' },
	{ id: 'server-rack', label: 'Server', category: 'People and devices', square: true, path: 'M 12 2 H 88 V 98 H 12 Z M 12 34 H 88 M 12 66 H 88 M 22 18 H 34 M 22 50 H 34 M 22 82 H 34' },
	{ id: 'browser', label: 'Browser window', category: 'People and devices', path: 'M 8 2 H 92 C 96 2 98 5 98 10 V 90 C 98 95 96 98 92 98 H 8 C 4 98 2 95 2 90 V 10 C 2 5 4 2 8 2 Z M 2 22 H 98 M 9 12 H 12 M 17 12 H 20 M 25 12 H 28' },
	{ id: 'shield-shape', label: 'Shield', category: 'People and devices', square: true, path: 'M 50 2 C 64 12 80 16 94 16 V 48 C 94 72 76 90 50 98 C 24 90 6 72 6 48 V 16 C 20 16 36 12 50 2 Z' },
	{ id: 'lock-shape', label: 'Lock', category: 'People and devices', square: true, path: 'M 12 44 H 88 V 98 H 12 Z M 26 44 V 28 C 26 12 36 2 50 2 C 64 2 74 12 74 28 V 44' }
] as const;

export type ShapeId = typeof shapeDefinitions[number]['id'];
export const shapeCategories = ['Basic shapes', 'Arrows', 'Flowchart', 'Callouts', 'People and devices'] as const;
type ShapeFlags = { square?: boolean; narrow?: boolean; open?: boolean; solid?: boolean };
/** Outline-only shapes (braces, annotations) have no inside to fill. */
export const isOpenShape = (id?: ShapeId) => !!(shapeDefinition(id) as ShapeFlags).open;
/** The size a shape is added at: figures and event circles are square, braces are tall and thin, the rest are cards. */
export function shapeSize(id?: ShapeId): { width: number; height: number } {
	const flags = shapeDefinition(id) as ShapeFlags;
	return flags.narrow ? { width: 40, height: 180 } : flags.square ? { width: 140, height: 140 } : { width: 220, height: 140 };
}

export function shapeStrokeDash(style: 'solid' | 'dashed' | 'dotted' = 'solid', width = 1.5): string | undefined {
	return style === 'solid' ? undefined : style === 'dashed' ? `${width * 4} ${width * 3}` : `${width} ${width * 3}`;
}
export function shapeDefinition(id?: ShapeId) {
	return shapeDefinitions.find(shape => shape.id === id) ?? shapeDefinitions[0];
}

/** Colours a shape has until someone picks one. A solid shape is ink: black on light, light on dark (`ink` is the canvas text colour). */
export function shapeDefaults(id: ShapeId | undefined, ink: string): { fill: string; stroke: string } {
	return isOpenShape(id) ? { fill: 'transparent', stroke: ink } : 'solid' in shapeDefinition(id) ? { fill: ink, stroke: ink } : { fill: '#eef2ff', stroke: '#7565bd' };
}

function luminance(fill: string): number {
	const channels = /^#[0-9a-f]{6}$/i.test(fill) ? fill.slice(1).match(/../g)!.map(value => {
		const channel = parseInt(value, 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) : [1, 1, 1];
	return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function shapeTextColor(fill: string): string { return luminance(fill) > 0.179 ? '#000000' : '#ffffff'; }

/** Bold text on a coloured bar: white for as long as it can be read there (3:1). */
export function headerTextColor(fill: string): string { return luminance(fill) > 0.3 ? '#1d2233' : '#ffffff'; }

/** Colours new shapes are added with, picked in the shapes panel. White with a dark outline reads on both themes. */
export const shapeLooks = [
	{ id: 'outline', label: 'Black and white', fill: '#ffffff', stroke: '#1d2233' },
	{ id: 'grey', label: 'Grey', fill: '#e9ebf0', stroke: '#4b5468' },
	{ id: 'blue', label: 'Blue', fill: '#dbeafe', stroke: '#1f6feb' },
	{ id: 'teal', label: 'Teal', fill: '#d3f3ee', stroke: '#0f9d8a' },
	{ id: 'green', label: 'Green', fill: '#dcf3de', stroke: '#2e7d32' },
	{ id: 'yellow', label: 'Yellow', fill: '#fff3c4', stroke: '#b7791f' },
	{ id: 'red', label: 'Red', fill: '#ffe0e0', stroke: '#d64545' },
	{ id: 'violet', label: 'Violet', fill: '#eef2ff', stroke: '#7565bd' },
	{ id: 'dark', label: 'Dark', fill: '#1d2233', stroke: '#1d2233' },
] as const;
export type ShapeLookId = typeof shapeLooks[number]['id'];

/** Colour fields for a new shape. Solid and outline-only shapes stay ink, so they follow the theme, unless a colour was picked. */
export function newShapeColours(id: ShapeId | undefined, look: ShapeLookId = 'outline'): { fill?: string; strokeColor?: string } {
	const colours = shapeLooks.find(item => item.id === look) ?? shapeLooks[0];
	if (isOpenShape(id)) { return look === 'outline' || look === 'dark' ? {} : { strokeColor: colours.stroke }; }
	if ('solid' in shapeDefinition(id)) { return look === 'outline' || look === 'dark' ? {} : { fill: colours.stroke, strokeColor: colours.stroke }; }
	return { fill: colours.fill, strokeColor: colours.stroke };
}
