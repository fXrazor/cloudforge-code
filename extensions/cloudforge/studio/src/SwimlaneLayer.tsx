/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { PlusHandle } from './PlusHandle.tsx';
import { useRef, useState, type CSSProperties, type Dispatch, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import type { Action, BoardItem } from './model.ts';
import { laneBoxes, laneTitleSize, type LaneEdit } from './swimlanes.ts';

/** The lanes inside a swimlane frame: titles to edit, edges to drag, and lanes to add, move or remove. */
export function SwimlaneLayer({ item, selected, editable, dispatch }: { item: BoardItem; selected: boolean; editable: boolean; dispatch: Dispatch<Action> }) {
	const [naming, setNaming] = useState<number>(); const [sizing, setSizing] = useState<{ at: number; by: number }>(); const drag = useRef<{ from: number; scale: number }>(undefined); const cancelled = useRef(false); const wasSelected = useRef(false);
	const rows = item.lanes!.direction === 'rows'; const lanes = laneBoxes(item); const edit = (change: LaneEdit) => dispatch({ type: 'canvas', command: { kind: 'lanes', id: item.id, edit: change } });
	const finish = (at: number, title: string) => { setNaming(undefined); if (!cancelled.current && title.trim() !== lanes[at].title) { edit({ op: 'title', at, title: title.trim() }); } cancelled.current = false; };
	const Before = rows ? ChevronUp : ChevronLeft; const After = rows ? ChevronDown : ChevronRight;
	return <div className={'swimlanes is-' + item.lanes!.direction} style={{ '--lane-title': laneTitleSize + 'px', '--lane-line': item.strokeColor ?? 'var(--frame-border)' } as CSSProperties}>
		{lanes.map(lane => <div key={lane.index} className="swimlane" style={{ left: lane.x, top: lane.y, width: lane.width, height: lane.height }}>
			<div className="swimlane-title" title={editable ? 'Click to rename' : undefined} onPointerDown={() => { wasSelected.current = selected; }}
				onClick={event => { if (editable && wasSelected.current && !event.shiftKey && !event.ctrlKey && !event.metaKey) { setNaming(lane.index); } }} onDoubleClick={event => { event.stopPropagation(); if (editable) { setNaming(lane.index); } }}>
				{naming === lane.index
					? <input className="nodrag nopan" aria-label="Lane title" autoFocus maxLength={120} defaultValue={lane.title} onFocus={event => event.target.select()} onBlur={event => finish(lane.index, event.target.value)}
						onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.currentTarget.blur(); } else if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur(); } }}/>
					: <span>{lane.title}</span>}
				{editable && selected && naming === undefined && <span className="swimlane-tools nodrag nopan" onDoubleClick={event => event.stopPropagation()}>
					{lane.index > 0 && <button type="button" aria-label={'Move ' + lane.title + (rows ? ' up' : ' left')} title={rows ? 'Move up' : 'Move left'} onClick={event => { event.stopPropagation(); edit({ op: 'move', at: lane.index, by: -1 }); }}><Before size={12}/></button>}
					{lane.index < lanes.length - 1 && <button type="button" aria-label={'Move ' + lane.title + (rows ? ' down' : ' right')} title={rows ? 'Move down' : 'Move right'} onClick={event => { event.stopPropagation(); edit({ op: 'move', at: lane.index, by: 1 }); }}><After size={12}/></button>}
					{lanes.length > 1 && <button type="button" aria-label={'Remove ' + lane.title} title="Remove lane, keep what is in it" onClick={event => { event.stopPropagation(); edit({ op: 'remove', at: lane.index }); }}><X size={12}/></button>}
				</span>}
			</div>
			{editable && <div className="swimlane-edge nodrag nopan" role="separator" aria-label={'Resize ' + lane.title} aria-orientation={rows ? 'horizontal' : 'vertical'} style={sizing?.at === lane.index ? { translate: rows ? `0 ${sizing.by}px` : `${sizing.by}px 0`, opacity: 1 } : undefined}
				onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
					if (event.button !== 0) { return; }
					event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); const box = event.currentTarget.parentElement!.getBoundingClientRect();
					drag.current = { from: rows ? event.clientY : event.clientX, scale: rows ? box.height / lane.height : box.width / lane.width }; setSizing({ at: lane.index, by: 0 });
				}}
				onPointerMove={event => { const state = drag.current; if (state) { setSizing({ at: lane.index, by: ((rows ? event.clientY : event.clientX) - state.from) / state.scale }); } }}
				onPointerUp={() => { if (drag.current && sizing && Math.abs(sizing.by) >= 1) { edit({ op: 'size', at: lane.index, size: Math.round((rows ? lane.height : lane.width) + sizing.by) }); } drag.current = undefined; setSizing(undefined); }}
				onPointerCancel={() => { drag.current = undefined; setSizing(undefined); }}/>}
		</div>)}
		{editable && selected && <PlusHandle className="swimlane-add" size={24} label="Add a lane" onClick={event => { event.stopPropagation(); edit({ op: 'add' }); }}/>}
	</div>;
}
