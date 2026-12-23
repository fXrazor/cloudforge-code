/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect } from 'react';
import { NodeResizer, useNodeId, type NodeResizerProps } from '@xyflow/react';
import { resizeSnap } from './resizeSnap.ts';
import { useShiftHeld } from './shiftKey.ts';

/** Resize handles that keep the element's proportions while Shift is held, also when it is pressed halfway. */
export function ElementResizer(props: NodeResizerProps) {
	return props.isVisible ? <ShiftResizer {...props}/> : null;
}
function ShiftResizer(props: NodeResizerProps) {
	const shift = useShiftHeld(); const id = useNodeId(); const locked = props.keepAspectRatio || shift;
	useEffect(() => { if (resizeSnap.id === id) { resizeSnap.locked = locked; } }, [locked, id]);
	return <NodeResizer {...props} keepAspectRatio={locked}
		onResizeStart={(event, size) => { Object.assign(resizeSnap, { id: id ?? undefined, locked, size: undefined }); props.onResizeStart?.(event, size); }}
		onResizeEnd={(event, size) => { const snapped = resizeSnap.id === id ? resizeSnap.size : undefined; Object.assign(resizeSnap, { id: undefined, size: undefined }); props.onResizeEnd?.(event, snapped ? { ...size, ...snapped } : size); }}/>;
}
