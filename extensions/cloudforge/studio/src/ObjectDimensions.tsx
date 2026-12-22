/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';

/** Width × height under each selected element, live while it is resized. */
export function ObjectDimensions({ ids }: { ids: string[] }) {
	const { zoom } = useViewport();
	const nodes = useInternalNodes(ids);
	return <ViewportPortal>{nodes.map(node => {
		const width = node?.measured.width; const height = node?.measured.height;
		if (!node || !width || !height) { return null; }
		const { x, y } = node.internals.positionAbsolute;
		return <span key={node.id} className="object-dimensions" style={{ transform: `translate(${x + width / 2}px, ${y + height + 10 / zoom}px) scale(${1 / zoom}) translateX(-50%)` }}>{Math.round(width)} × {Math.round(height)}</span>;
	})}</ViewportPortal>;
}
