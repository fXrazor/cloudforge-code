/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useLayoutEffect, useRef, useState } from 'react';
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';

/** Width × height under each selected element, live while it is resized. */
export function ObjectDimensions({ ids }: { ids: string[] }) {
	const { zoom } = useViewport();
	const nodes = useInternalNodes(ids);
	return <ViewportPortal>{nodes.map(node => {
		const width = node?.measured.width; const height = node?.measured.height;
		if (!node || !width || !height) { return null; }
		const { x, y } = node.internals.positionAbsolute;
		return <Dimensions key={node.id} id={node.id} x={x} y={y} width={width} height={height} zoom={zoom}/>;
	})}</ViewportPortal>;
}

/** A name written under an element: the size goes below it, however many lines the name takes. */
const nameBelow = '.resource-node.visual > strong, .icon-container-name';

function Dimensions({ id, x, y, width, height, zoom }: { id: string; x: number; y: number; width: number; height: number; zoom: number }) {
	const badge = useRef<HTMLSpanElement>(null); const [below, setBelow] = useState(0);
	useLayoutEffect(() => {
		const element = badge.current?.closest('.react-flow')?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`); const name = element?.querySelector<HTMLElement>(nameBelow);
		if (!element || !name) { setBelow(0); return; }
		// Both are drawn at the zoom of the canvas, so their own proportions give the distance at 100%.
		const measure = () => { const box = element.getBoundingClientRect(); const text = name.getBoundingClientRect(); setBelow(text.height && box.width ? Math.max(0, Math.round((text.bottom - box.bottom) * element.offsetWidth / box.width)) : 0); };
		measure(); const observer = new ResizeObserver(measure); observer.observe(name); return () => observer.disconnect();
	}, [id]);
	return <span ref={badge} className="object-dimensions" style={{ transform: `translate(${x + width / 2}px, ${y + height + below + (below ? 5 : 10) / zoom}px) scale(${1 / zoom}) translateX(-50%)` }}>{Math.round(width)} × {Math.round(height)}</span>;
}
