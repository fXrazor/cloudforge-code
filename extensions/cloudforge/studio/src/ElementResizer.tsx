/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { NodeResizer, type NodeResizerProps } from '@xyflow/react';
import { useShiftHeld } from './shiftKey.ts';

/** Resize handles that keep the element's proportions while Shift is held, also when it is pressed halfway. */
export function ElementResizer(props: NodeResizerProps) {
	return props.isVisible ? <ShiftResizer {...props}/> : null;
}
function ShiftResizer(props: NodeResizerProps) {
	const shift = useShiftHeld();
	return <NodeResizer {...props} keepAspectRatio={props.keepAspectRatio || shift}/>;
}
