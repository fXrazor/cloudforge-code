/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch, type ReactNode } from 'react';
import { BetweenHorizontalStart, ChevronsDownUp, ChevronsUpDown, ListTree, Network, Palette, Spline, WandSparkles } from 'lucide-react';
import type { Action, BoardItem } from './model.ts';
import { StripMenu } from './AppearanceStrip.tsx';
import { branchWidth, maxMindWeight, MindIndex, type MindCommand, type MindLayout, type MindLine, type MindPlace, type MindShape } from './mindMap.ts';

const shapes: readonly { id: MindShape; label: string; drawing: ReactNode }[] = [
	{ id: 'none', label: 'No box', drawing: <path d="M3 16H21M8 6H16M12 6V12"/> },
	{ id: 'pill', label: 'Pill', drawing: <rect x="2" y="7" width="20" height="10" rx="5"/> },
	{ id: 'rounded', label: 'Rounded rectangle', drawing: <rect x="2" y="6" width="20" height="12" rx="3"/> },
	{ id: 'rectangle', label: 'Rectangle', drawing: <rect x="2" y="6" width="20" height="12"/> },
];
const layouts: readonly { id: MindLayout; label: string; drawing: ReactNode }[] = [
	{ id: 'right', label: 'To the right', drawing: <><circle cx="4" cy="12" r="2"/><path d="M6 12C12 12 10 5 20 5M6 12H20M6 12C12 12 10 19 20 19"/></> },
	{ id: 'both', label: 'Both sides', drawing: <><circle cx="12" cy="12" r="2"/><path d="M14 12C18 12 17 6 22 6M14 12C18 12 17 18 22 18M10 12C6 12 7 6 2 6M10 12C6 12 7 18 2 18"/></> },
	{ id: 'down', label: 'Top down', drawing: <><circle cx="12" cy="4" r="2"/><path d="M12 6C12 12 5 10 5 20M12 6V20M12 6C12 12 19 10 19 20"/></> },
];
const lines: readonly { id: MindLine; label: string; drawing: ReactNode }[] = [
	{ id: 'curve', label: 'Curved lines', drawing: <path d="M3 19C14 19 10 5 21 5"/> },
	{ id: 'elbow', label: 'Straight lines', drawing: <path d="M3 19H12V5H21"/> },
];
const Drawing = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">{children}</svg>;

/** Previews its number while it slides and writes once, so a drag is one undo step. */
function Thickness({ label, value, onChange }: { label: string; value: number; onChange: (width: number) => void }) {
	const [sliding, setSliding] = useState<number>();
	const commit = () => { if (sliding !== undefined && sliding !== value) { onChange(sliding); } setSliding(undefined); };
	return <label className="line-type-width mind-thickness"><span>{label}</span><input type="range" aria-label={label} min={1} max={maxMindWeight} step={0.5} value={sliding ?? value} onChange={event => setSliding(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit}/><span>{sliding ?? value} px</span></label>;
}

/** What the edit bar adds for mind-map nodes: the shape of the node, and the direction, lines and colours of the whole map. */
export function MindTools({ items, ids, dispatch, onAdd }: { items: readonly BoardItem[]; ids: string[]; /** Adds an empty node and starts typing in it. */ onAdd?: (of: string, as: MindPlace) => void; dispatch: Dispatch<Action> }) {
	const index = new MindIndex(items); const node = index.byId.get(ids[0]); const root = index.root(ids[0]);
	if (!node || !root) { return null; }
	const edit = (command: MindCommand) => dispatch({ type: 'canvas', command: { kind: 'mind', edit: command } });
	const shape = node.mind?.shape ?? 'none'; const layout = root.mind?.layout ?? 'right'; const line = root.mind?.line ?? 'curve'; const automatic = !root.mind?.free; const centre = node === root; const folded = index.descendants(root.id).some(item => item.mind?.collapsed);
	return <div className="appearance-strip" role="group" aria-label="Mind map">
		<StripMenu label="Node shape" tip="Node shape" trigger={<Drawing>{shapes.find(item => item.id === shape)!.drawing}</Drawing>}>
			<div className="mind-choices">{shapes.map(item => <button key={item.id} type="button" className="strip-button" aria-label={item.label} data-tip={item.label} aria-pressed={item.id === shape} onClick={() => edit({ op: 'shape', ids, shape: item.id })}><Drawing>{item.drawing}</Drawing></button>)}</div>
		</StripMenu>
		<StripMenu label="Direction of the map" tip="Direction" trigger={<ListTree size={16}/>}>
			<div className="mind-choices">{layouts.map(item => <button key={item.id} type="button" className="strip-button" aria-label={item.label} data-tip={item.label} aria-pressed={item.id === layout} onClick={() => edit({ op: 'map', id: root.id, layout: item.id })}><Drawing>{item.drawing}</Drawing></button>)}</div>
		</StripMenu>
		<StripMenu label="Lines of the map" tip="Lines" trigger={<Spline size={16}/>}>
			<div className="mind-choices">{lines.map(item => <button key={item.id} type="button" className="strip-button" aria-label={item.label} data-tip={item.label} aria-pressed={item.id === line} onClick={() => edit({ op: 'map', id: root.id, line: item.id })}><Drawing>{item.drawing}</Drawing></button>)}</div>
			{centre ? <Thickness label="Thickness of every line" value={root.mind?.weight ?? 3} onChange={width => edit({ op: 'weight', ids: [root.id], width })}/>
				: <Thickness label="Thickness of this line" value={branchWidth(node, index.depth(node.id), root.mind?.weight)} onChange={width => edit({ op: 'weight', ids, width })}/>}
		</StripMenu>
		<StripMenu label="Colours of the map" tip="Map colours" trigger={<Palette size={16}/>}>
			<button type="button" className="strip-wide-button" onClick={() => edit({ op: 'map', id: root.id, colours: 'colourful' })}>{root.mind?.colourful ? 'Shuffle colours' : 'A colour for each branch'}</button>
			<button type="button" className="strip-wide-button" aria-pressed={!root.mind?.colourful} onClick={() => edit({ op: 'map', id: root.id, colours: 'plain' })}>One colour</button>
		</StripMenu>
		<button type="button" className="strip-button" aria-label="Automatic layout" aria-pressed={automatic} data-tip={automatic ? 'Automatic layout is on' : 'Automatic layout is off'} onClick={() => edit({ op: 'map', id: root.id, free: automatic, ...(automatic ? {} : { layout }) })}><Network size={16}/></button>
		{centre && index.descendants(root.id).some(item => index.children(item.id).length > 0) && <button type="button" className="strip-button" aria-label={folded ? 'Open every branch' : 'Fold to main branches'} data-tip={folded ? 'Open every branch' : 'Fold to main branches'} onClick={() => edit({ op: 'foldAll', id: root.id, on: !folded })}>{folded ? <ChevronsUpDown size={16}/> : <ChevronsDownUp size={16}/>}</button>}
		{!centre && onAdd && ids.length === 1 && <button type="button" className="strip-button" aria-label="Add a node in between" data-tip="Add a node in between" onClick={() => onAdd(node.id, 'parent')}><BetweenHorizontalStart size={16}/></button>}
		{!automatic && <button type="button" className="strip-button" aria-label="Tidy the map once" data-tip="Tidy up once" onClick={() => edit({ op: 'tidy', id: root.id })}><WandSparkles size={16}/></button>}
		<span className="strip-divider" aria-hidden="true"/>
	</div>;
}
