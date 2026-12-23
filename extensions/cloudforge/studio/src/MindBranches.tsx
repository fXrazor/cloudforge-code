/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { CSSProperties } from 'react';
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';
import type { BoardItem } from './model.ts';
import { mindBranches, type MindBox, type MindDrop } from './mindMap.ts';
import { shapeStrokeDash } from './shapes.ts';

/** The lines of every mind map, following nodes while they are dragged, and where a dragged branch would land. */
export function MindBranches({ items, drag, onPick }: { items: readonly BoardItem[]; drag?: { id: string; drop?: MindDrop }; /** A line was clicked: the node it leads to is the one to edit. */ onPick?: (id: string, add: boolean) => void }) {
	const { zoom } = useViewport();
	const nodes = new Map(useInternalNodes(items.filter(item => item.mind).map(item => item.id)).filter(node => !!node).map(node => [node.id, node]));
	const boxOf = (item: BoardItem): MindBox => {
		const node = nodes.get(item.id);
		return { ...(node?.internals.positionAbsolute ?? item.positions.visual), width: item.width, height: item.height };
	};
	const branches = mindBranches(items, boxOf);
	const target = drag?.drop && items.find(item => item.id === drag.drop!.to); const moving = drag && items.find(item => item.id === drag.id);
	const to = target && boxOf(target); const from = moving && boxOf(moving);
	if (!branches.length && !to) { return null; }
	return <ViewportPortal>
		<svg className="mind-branches" aria-hidden="true">
			{branches.map(branch => <g key={branch.id} data-moving={drag?.id === branch.id && !!drag.drop || undefined}>
				<path className="mind-branch-line" d={branch.path} stroke={branch.colour ?? 'var(--text)'} style={{ '--line-width': branch.width + 'px'} as CSSProperties} strokeWidth={branch.width} strokeDasharray={shapeStrokeDash(branch.dash, branch.width)}/>
				{onPick && !drag && <path className="mind-branch-hit nopan" d={branch.path} onPointerDown={event => { if (event.button === 0) { event.stopPropagation(); } }} onClick={event => { event.stopPropagation(); onPick(branch.id, event.shiftKey || event.ctrlKey || event.metaKey); }}/>}
			</g>)}
			{to && from && <>
				<rect className="mind-drop-target" x={to.x - 4} y={to.y - 4} width={to.width + 8} height={to.height + 8} rx={12} strokeWidth={2 / zoom}/>
				<path className="mind-drop-line" d={`M${to.x + to.width / 2} ${to.y + to.height / 2}L${from.x + from.width / 2} ${from.y + from.height / 2}`} strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${5 / zoom}`}/>
			</>}
		</svg>
	</ViewportPortal>;
}
