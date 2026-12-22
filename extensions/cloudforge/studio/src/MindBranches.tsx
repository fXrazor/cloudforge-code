/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';
import type { BoardItem } from './model.ts';
import { mindBranches, type MindBox, type MindDrop } from './mindMap.ts';
import { shapeStrokeDash } from './shapes.ts';

/** The lines of every mind map, following nodes while they are dragged, and where a dragged branch would land. */
export function MindBranches({ items, drag }: { items: readonly BoardItem[]; drag?: { id: string; drop?: MindDrop } }) {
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
			{branches.map(branch => <path key={branch.id} d={branch.path} data-moving={drag?.id === branch.id && !!drag.drop || undefined} stroke={branch.colour ?? 'var(--text)'} strokeWidth={branch.width} strokeDasharray={shapeStrokeDash(branch.dash, branch.width)}/>)}
			{to && from && <>
				<rect className="mind-drop-target" x={to.x - 4} y={to.y - 4} width={to.width + 8} height={to.height + 8} rx={12} strokeWidth={2 / zoom}/>
				<path className="mind-drop-line" d={`M${to.x + to.width / 2} ${to.y + to.height / 2}L${from.x + from.width / 2} ${from.y + from.height / 2}`} strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${5 / zoom}`}/>
			</>}
		</svg>
	</ViewportPortal>;
}
