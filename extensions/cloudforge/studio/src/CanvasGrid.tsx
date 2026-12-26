/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useId } from 'react';
import { useViewport } from '@xyflow/react';
import { gridLevels, type GridStyle } from './canvasView.ts';

/** Every line on a whole pixel, so all of them are equally thin at any zoom. The canvas is never larger than the window, and the grid goes on for a window to each side, under the panels. */
function gridLines(offsetX: number, offsetY: number, gap: number, width: number, height: number): string {
	let path = '';
	for (let x = ((offsetX % gap) + gap) % gap - Math.ceil(width / gap) * gap; x < width; x += gap) { path += `M${Math.round(x) + 0.5} 0V${height}`; }
	for (let y = ((offsetY % gap) + gap) % gap; y < height; y += gap) { path += `M${-width} ${Math.round(y) + 0.5}H${width}`; }
	return path;
}

/** The canvas grid. Isolates the live zoom subscription from graph projections and editors. */
export function CanvasGrid({ grid }: { grid: GridStyle }) {
	const { x, y, zoom } = useViewport();
	const id = useId().replace(/[^\w-]/g, '');
	const { minor, major, fade } = gridLevels(zoom, grid === 'dots' ? 2 : 4);
	const levels = [{ name: 'minor', gap: minor * zoom, opacity: fade }, { name: 'major', gap: major * zoom, opacity: 1 }];
	return <svg className="react-flow__background canvas-grid" data-grid={grid} aria-hidden="true">
		{grid === 'lines' && levels.map(({ name, gap, opacity }) => <path key={name} opacity={opacity} d={gridLines(x, y, gap, window.innerWidth, window.innerHeight)}/>)}
		{grid === 'dots' && levels.map(({ name, gap, opacity }) => <g key={name} opacity={opacity}>
			<pattern id={id + name} x={x % gap - gap / 2} y={y % gap - gap / 2} width={gap} height={gap} patternUnits="userSpaceOnUse"><circle cx={gap / 2} cy={gap / 2} r={1.1}/></pattern>
			<rect x="-100%" width="300%" height="100%" fill={`url(#${id + name})`}/>
		</g>)}
	</svg>;
}
