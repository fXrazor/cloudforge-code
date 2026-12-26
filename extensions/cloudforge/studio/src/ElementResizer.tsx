/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, type ReactNode } from 'react';
import { NodeResizer, useInternalNode, useNodeId, ViewportPortal, type NodeResizerProps } from '@xyflow/react';
import { resizeSnap } from './resizeSnap.ts';
import { useShiftHeld } from './shiftKey.ts';

/** Resize handles that keep the element's proportions while Shift is held, also when it is pressed halfway. */
export function ElementResizer(props: NodeResizerProps & { wideLines?: boolean; /** Only the corners resize; what lies on the sides stays free. */ cornersOnly?: boolean }) {
	return props.isVisible ? <ShiftResizer {...props}/> : null;
}
/** The node's box again, drawn above every element: an element's own handles stay reachable under one stacked over it. */
export function AboveElements({ className = '', children }: { className?: string; children: ReactNode }) {
	const node = useInternalNode(useNodeId() ?? '');
	if (!node) { return null; }
	const { x, y } = node.internals.positionAbsolute;
	return <ViewportPortal><div className={'above-elements nopan ' + className} style={{ translate: `${x}px ${y}px`, width: node.measured.width, height: node.measured.height }}>{children}</div></ViewportPortal>;
}
function ShiftResizer({ wideLines, cornersOnly, ...props }: NodeResizerProps & { wideLines?: boolean; /** Only the corners resize; what lies on the sides stays free. */ cornersOnly?: boolean }) {
	const shift = useShiftHeld(); const id = useNodeId(); const locked = props.keepAspectRatio || shift;
	useEffect(() => { if (resizeSnap.id === id) { resizeSnap.locked = locked; } }, [locked, id]);
	// The marker stays inside the node, where the styles look for it.
	return <><i className="has-resizer" hidden/><AboveElements className={cornersOnly ? 'corners-only' : wideLines ? 'wide-lines' : ''}><NodeResizer {...props} nodeId={id ?? undefined} keepAspectRatio={locked}
		onResizeStart={(event, size) => { Object.assign(resizeSnap, { id: id ?? undefined, locked, size: undefined }); props.onResizeStart?.(event, size); }}
		onResizeEnd={(event, size) => { const snapped = resizeSnap.id === id ? resizeSnap.size : undefined; Object.assign(resizeSnap, { id: undefined, size: undefined }); props.onResizeEnd?.(event, snapped ? { ...size, ...snapped } : size); }}/></AboveElements></>;
}
