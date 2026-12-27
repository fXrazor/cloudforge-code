/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Breakable } from './Breakable.tsx';
import { KanbanBoard } from './KanbanBoard.tsx';
import { TableCard } from './TableCard.tsx';
import { tableSpace } from './schema.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { shapeDefaults, shapeDefinition, shapeStrokeDash } from './shapes.ts';
import { inkDefaults } from './ink.ts';
import { NoteTagChips } from './NoteTags.tsx';
import { ContainerStyleSwitch } from './ContainerStyleSwitch.tsx';
import { DrawingText } from './DrawingText.tsx';
import { filledFrame } from './canvasOperations.ts';
import { frameScopeIcon } from './frameScope.ts';
import { drawingIcon, iconUrl } from './ownShapes.ts';
import { DocBadge, DocCard, DrawingPin } from './DocCard.tsx';
import { SwimlaneLayer } from './SwimlaneLayer.tsx';
import { memo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { dragRotation, drawingResizeVisible } from './rotation.ts';
import { mindBorder, mindCorner, mindNodeSize } from './mindMap.ts';
import { LockKeyhole, Minus, MessageSquare, TriangleAlert, Variable } from 'lucide-react';
import { Handle, Position, useViewport, type Node, type NodeProps } from '@xyflow/react';
import type { DesignMode, Resource, BoardItem, Action } from './model.ts';
import type { Diagnostic } from './diagnostics.ts';
import { AboveElements, ElementResizer } from './ElementResizer.tsx';
import { isResourceContainer } from './resourceHierarchy.ts';
import type { Dispatch } from 'react';
import { resourceDefinition } from './fixture.ts';
import { catalogueIconsVersion, subscribeCatalogueIcons } from './catalogue.ts';
import { iconSizeLimits, resourceIconSize } from './resourceGeometry.ts';
import type { VariableDefinition } from './variables.ts';
import { resourceIntelligence } from './providerKnowledge.ts';

/**
 * Everything a resource node shows is computed up front by `designCanvasNodes`, so the data object
 * holds no whole-model references and stays identical when an unrelated part of the diagram changes.
 */
import type { CopiesView } from './copies.ts';
import type { CostBadgeView } from './costBadges.ts';
import type { CommentPinView } from './canvasComments.ts';
import { cloudName, resourceTitle } from './resourceNaming.ts';
export type ResourceNodeType = Node<{ resource: Resource; mode: DesignMode; dispatch: Dispatch<Action>; dependencies: string[]; autoSpacing: boolean; onConnections:(id:string)=>void; findings: Diagnostic[]; childCount:number; onReview:(id:string)=>void; origin: { x:number; y:number }; variables?: VariableDefinition[];
	/** Distinct configured inputs and dependents (from infrastructure relationships). */
	incomingCount: number; outgoingCount: number;
	/** Bound name and region expressions, when a variable or reference sets them. */
	boundName?: string; boundRegion?: string;
	/** Technical mode only: the first settings, as shown (expression, value or 'Sensitive value'). */
	settings: { name: string; text: string }[];
	/** Set for a container shown as just its icon: the space it still keeps for its contents. */
	extent?: { x: number; y: number; width: number; height: number };
	/** Set for a block with `count` or `for_each`: every copy it makes. */
	copies?: CopiesView;
	/** FinOps list-price badge for the saved files, when the host sent an estimate. */
	cost?: CostBadgeView;
	/** AI Studio comments pinned to this resource, and what a click on the pin does. */
	comment?: CommentPinView; onComment?: (commentId: string) => void }, 'resource'>;
/** How much hangs from a mind-map node and which way its branches grow. */
export interface MindNodeView { readonly below: number; readonly side: 'left' | 'right' | 'down'; readonly centre: boolean }
export type BoardNodeType = Node<{ item: BoardItem; mode: DesignMode; dispatch: Dispatch<Action>; editToken?: number; /** Its number in the presentation, for a slide. */ slide?: number; mind?: MindNodeView; onMindAdd?: (of: string, as: 'child' | 'sibling') => void }, 'board'>;
export type CanvasNode = ResourceNodeType | BoardNodeType;

export const ResourceNode = memo(function ResourceNode({ data, selected }: NodeProps<ResourceNodeType>) {
	// Re-render if a later palette load records an icon the bundled map did not know.
	useSyncExternalStore(subscribeCatalogueIcons, catalogueIconsVersion);
	const metadata = resourceDefinition(data.resource);
	const graphic = resourceGraphic(data.resource);
	const technical = data.mode === 'technical';
	const { boundName, boundRegion, incomingCount, outgoingCount } = data;
	const knowledge = resourceIntelligence(metadata.type);
	const costBadge = data.cost ? <span className={'node-cost-badge is-'+data.cost.tone} title={data.cost.title} aria-label={'Estimated cost: '+data.cost.text}>{data.cost.text}</span> : null;
	const commentPin = data.comment ? <button className={'node-comment-pin nodrag nopan is-'+data.comment.severity} aria-label={data.comment.count+' canvas comment'+(data.comment.count===1?'':'s')+' on '+resourceTitle(data.resource, data)} title={data.comment.title} onClick={event=>{event.stopPropagation();data.onComment?.(data.comment!.id);}}><MessageSquare size={11}/><span>{data.comment.count}</span></button> : null;
	const issueButton = data.findings.length ? <button className="node-form-review nodrag nopan" aria-label={'Review '+data.findings.length+' local issues for '+resourceTitle(data.resource, data)} title={data.findings.slice(0,4).map(item=>item.message).join('\n')} onClick={event=>{event.stopPropagation();data.onReview(data.resource.id);}}><TriangleAlert size={12}/><span>{data.findings.length}</span></button> : null;
	const copiesTag = data.copies ? <span className="copies-tag" title={data.copies.title}>{data.copies.text}</span> : null;
	const docBadge = <DocBadge id={data.resource.id} doc={data.resource.doc}/>;
	const styleSwitch = (icon: boolean) => !technical && !data.resource.canvasLocked && <ContainerStyleSwitch id={data.resource.id} name={resourceTitle(data.resource, data)} icon={icon} dispatch={data.dispatch}/>;
	if (data.extent) {
		return <div className={'resource-icon-container' + (selected ? ' is-selected' : '')}>
			{/* Shown while selected or dropped on, so it is clear what is inside. */}
			<span className="icon-container-extent" style={{ left: data.extent.x, top: data.extent.y, width: data.extent.width, height: data.extent.height }} aria-hidden="true"/>
			<Ports label="Infrastructure"/>{selected && !technical && <PortsAbove/>}
			<img src={'./assets/' + graphic.icon} alt="" draggable={false}/>
			<span className="icon-container-name"><strong>{resourceTitle(data.resource, data)}</strong><small>{metadata.label}</small>{copiesTag}{styleSwitch(true)}</span>
			{data.resource.canvasLocked && <LockKeyhole className="icon-container-lock" size={12} aria-label="Canvas locked"/>}{issueButton}{commentPin}{docBadge}
		</div>;
	}
	if(isResourceContainer(data.resource)){
		const { containerFill, containerBorder } = data.resource;
		return <div className={'resource-container '+data.mode+(selected?' is-selected':'')+(containerFill?' has-fill':'')} style={{ ...(containerFill ? { '--container-fill': containerFill } : {}), ...(containerBorder ? { borderColor: containerBorder } : {}) } as CSSProperties}>
			<ContainerBorderHit filled={!!containerFill && !technical && !data.resource.canvasLocked} />
			<ElementResizer isVisible={!technical&&selected&&!data.resource.canvasLocked} minWidth={280} minHeight={180} maxWidth={10000} maxHeight={10000} onResizeEnd={(_,size)=>data.dispatch({type:'resizeContainer',id:data.resource.id,position:{x:size.x+data.origin.x,y:size.y+data.origin.y},width:size.width,height:size.height})}/>
			<Ports label="Infrastructure"/>{selected && !technical && <PortsAbove className="is-container"/>}
			<header className="resource-container-heading"><img src={'./assets/'+graphic.icon} alt="" draggable={false}/><strong>{resourceTitle(data.resource, data)}</strong>{copiesTag}<span>{metadata.label}</span>{data.resource.canvasLocked&&<LockKeyhole size={12}/>}<small>{data.childCount} inside</small>{costBadge}{issueButton}{commentPin}{docBadge}{styleSwitch(false)}</header>
			{technical&&<div className="container-properties"><code title={metadata.type}>{metadata.type}</code>{data.settings.slice(0,1).map(({name,text})=><span className="container-inline-field" key={name}><span>{name}</span><code>{text}</code></span>)}{boundRegion?<span title={boundRegion}><Variable size={11}/>{boundRegion}</span>:<span title={data.resource.region}>{data.resource.region}</span>}</div>}
			{!data.childCount&&<div className="container-empty">Drop resources here</div>}
		</div>;
	}
	const copies = technical ? [] : data.copies?.copies ?? [];
	return (
		<div className={'resource-node ' + data.mode + (selected ? ' is-selected' : '') + (copies.length ? ' has-copies' : '') + (data.copies?.none ? ' is-none' : '')}>
			{!!copies.length && <CopyOutline copies={copies} icon={resourceIconSize(data.resource)} tag={copiesTag}/>}
			<ElementResizer isVisible={!technical && selected && !data.resource.canvasLocked} keepAspectRatio minWidth={iconSizeLimits.min} minHeight={iconSizeLimits.min} maxWidth={iconSizeLimits.max} maxHeight={iconSizeLimits.max}
				onResizeEnd={(_, size) => data.dispatch({type:'resizeResource',id:data.resource.id,iconSize:Math.round(size.width),position:{x:size.x+data.origin.x,y:size.y+data.origin.y}})}/>
			<Ports label="Design link"/>{selected && !technical && <PortsAbove/>}
			<div className="resource-node-heading">
				{data.resource.canvasLocked && <LockKeyhole size={12} aria-label="Canvas locked"/>}
				<img src={'./assets/' + graphic.icon} alt="" draggable={false} />
				{issueButton}
				{commentPin}{docBadge}
				{technical && <span title={metadata.label}>{metadata.label}</span>}{!copies.length && copiesTag}
			</div>
			<strong className={technical ? 'graph-resource-name' : undefined} title={boundName??cloudName(data.resource, data.variables)}><Breakable text={copies[0]?.name ?? resourceTitle(data.resource, data)}/></strong>
			{copies.slice(1).map(copy => <span key={copy.name} className="resource-copy" style={{ left: copy.x, top: copy.y, width: resourceIconSize(data.resource), height: resourceIconSize(data.resource) }}><img src={'./assets/' + graphic.icon} alt="" draggable={false}/><strong title={copy.name}><Breakable text={copy.name}/></strong></span>)}
			<span className="resource-node-caption" title={technical ? metadata.type : metadata.label}>{technical ? metadata.type : metadata.label}</span>
			{costBadge}
			{technical && (
				<div className="node-settings">
					<div><span>Region</span><b title={boundRegion??data.resource.region} className={boundRegion?'node-variable':undefined}>{boundRegion??data.resource.region}</b></div>
					{data.settings.slice(0, 2).map(({ name, text }) => {
						return <div className="node-summary-field" key={name}><span>{name}</span><code title={text}>{text}</code></div>;
					})}
					<div className="technical-node-footer"><button className="nodrag nopan node-relationships" aria-label={'Inspect relationships for ' + resourceTitle(data.resource, data)} onClick={event => { event.stopPropagation(); data.onConnections(data.resource.id); }}><span>{incomingCount} inputs</span><span>{outgoingCount} dependents</span></button><button className={'nodrag nopan '+(data.findings.length?'node-warning':'node-check')} onClick={()=>data.onReview(data.resource.id)}>{data.findings.length?data.findings.length+' local issues · Review':'Local checks clear'}</button><span className="technical-layer" title={knowledge.reviewStatus === 'documented' ? 'Documented infrastructure role; configuration is a draft, not observed cloud state.' : 'Provider semantics have not been reviewed for this type.'}>{knowledge.layer === 'unknown' ? 'Unreviewed type' : knowledge.layer}</span></div></div>
			)}
		</div>
	);
});

/** Around all copies of one block, with their number, so that it is clear they are changed as one. */
function CopyOutline({ copies, icon, tag }: { copies: CopiesView['copies']; icon: number; tag: ReactNode }) {
	const side = (140 - icon) / 2; const right = Math.max(...copies.map(copy => copy.x)); const bottom = Math.max(...copies.map(copy => copy.y));
	return <span className="copies-outline" style={{ left: -side, top: -14, width: right + icon + side * 2, height: bottom + icon + 14 + 44 }}>{tag}</span>;
}

/**
 * The outline is a hit target. An empty interior belongs to the canvas pane, which selects the container on a
 * click and still starts a selection box or a pan on a drag. A filled one is solid: it is also dragged by its colour.
 */
function ContainerBorderHit({ filled = false }: { filled?: boolean }) {
	return <svg className={'container-border-hit' + (filled ? ' is-filled' : '')} width="100%" height="100%" aria-hidden="true">
		<rect width="100%" height="100%" rx="8" fill="none" stroke="transparent" strokeWidth="8" vectorEffect="non-scaling-stroke" />
	</svg>;
}

/** Four connection points per element, as in Miro. In loose connection mode any point can start or end a line. */
function Ports({ label, className }: { label: string; className?: string }) {
	return <>{([['input', Position.Left], ['output', Position.Right], ['top', Position.Top], ['bottom', Position.Bottom]] as const).map(([id, position]) =>
		<Handle key={id} className={className} type="source" position={position} id={id} aria-label={label + ' ' + id}/>)}</>;
}

/** The dots of the selected element once more, above whatever covers it. They start the same connections; the ones inside the element are what lines attach to. */
function PortsAbove({ className = '', rotation = 0 }: { className?: string; rotation?: number }) {
	return <AboveElements className={'ports-above ' + className}><div style={rotation ? { rotate: rotation + 'deg' } : undefined}>{([['input', Position.Left], ['output', Position.Right], ['top', Position.Top], ['bottom', Position.Bottom]] as const).map(([id, position]) =>
		<Handle key={id} type="source" position={position} id={id} aria-hidden="true"/>)}</div></AboveElements>;
}

export const BoardNode = memo(function BoardNode({ data, selected }: NodeProps<BoardNodeType>) {
	const { item, dispatch } = data;
	const [turning, setTurning] = useState<number>();
	const rotation = turning ?? item.rotation ?? 0;
	const scopeIcon = frameScopeIcon(item);
	// While typing, a mind-map node is as big as its text is so far.
	const [draft, setDraft] = useState<string>();
	const live = item.mind && draft !== undefined ? mindNodeSize({ ...item, text: draft }) : undefined;
	const mindStyle: CSSProperties | undefined = item.mind && { ...(live ? { width: live.width, height: live.height, left: data.mind?.side === 'left' ? item.width - live.width : data.mind?.side === 'down' ? (item.width - live.width) / 2 : 0, top: data.mind?.side === 'down' ? 0 : (item.height - live.height) / 2 } : {}),
		...(item.mind.shape ? { background: item.fill ?? 'var(--panel-solid)', borderStyle: item.strokeStyle ?? 'solid', borderColor: item.strokeColor ?? 'var(--text)', borderWidth: item.strokeWidth ?? mindBorder(item), borderRadius: mindCorner(live ? { ...item, height: live.height } : item) } : {}) };
	return (<>
		<ElementResizer cornersOnly={!!item.table} wideLines={item.kind !== 'frame'} maxHeight={item.table ? item.height : undefined} keepAspectRatio={!!item.slide} isVisible={data.mode === 'visual' && !item.mind && drawingResizeVisible(item, selected, rotation)} minWidth={item.kanban ? item.kanban.columns.length * 160 : item.table ? tableSpace.least * 0.7 : item.kind === 'ink' ? 16 : item.kind === 'icon' ? 24 : 140} minHeight={item.kanban ? 220 : item.table ? item.height :  item.kind === 'ink' ? 16 : item.kind === 'icon' ? 24 : 80}
				onResizeEnd={(_, size) => dispatch({ type: 'resizeItem', id: item.id, mode: data.mode, position: { x: size.x, y: size.y }, width: size.width, height: size.height })} />
		<div className={'board-item ' + item.kind + (scopeIcon ? ' has-scope' : '') + (item.kind === 'frame' && item.containerStyle === 'icon' ? ' is-plain' : '') + (item.card ? ' is-card' : '') + (item.slide ? ' is-slide' : '') + (item.table ? ' is-table' : '') + (item.mind ? ' is-mind mind-' + (item.mind.shape ?? 'none') : '') + (selected ? ' is-selected' : '')}
   style={{ rotate: rotation ? rotation + 'deg' : undefined, background: item.kind === 'shape' || item.kind === 'ink' || item.kind === 'icon' ? undefined : item.fill, opacity: item.opacity ?? 1, ...(item.kind !== 'shape' && item.kind !== 'text' && item.kind !== 'ink' && item.kind !== 'icon' ? { borderColor: item.strokeColor, borderWidth: item.strokeWidth, borderStyle: item.strokeStyle } : {}), ...mindStyle }}>
   {item.kind === 'frame' && <ContainerBorderHit filled={filledFrame(item) && !item.canvasLocked && data.mode === 'visual'} />}
   {item.lanes && item.containerStyle !== 'icon' && <SwimlaneLayer item={item} selected={!!selected} editable={data.mode === 'visual' && !item.canvasLocked} dispatch={dispatch}/>}
   {data.slide !== undefined && <span className="slide-number" title={'Slide ' + data.slide + ' in the PowerPoint export. Slides run left to right, then down.'}>{data.slide}</span>}
   {item.kind !== 'frame' && <Ports label="Drawing connection" className="drawing-port"/>}
   {item.kind !== 'frame' && selected && data.mode === 'visual' && !item.mind && !item.table && <PortsAbove rotation={rotation}/>}
   {scopeIcon && <img className="frame-scope-icon" src={'./assets/' + scopeIcon} alt="" title="Subscription" draggable={false}/>}
			{item.kind === 'shape' && !item.card && !item.kanban && !item.table && <svg className="board-shape-geometry" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={shapeDefinition(item.shape).path} style={{ fill: item.fill ?? shapeDefaults(item.shape, 'var(--text)').fill, stroke: item.strokeColor ?? shapeDefaults(item.shape, 'var(--text)').stroke }} strokeWidth={item.strokeWidth ?? 1.5} strokeDasharray={shapeStrokeDash(item.strokeStyle, item.strokeWidth)} strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>}
{drawingIcon(item) && <img className="board-icon-graphic" src={iconUrl(drawingIcon(item)!)} alt="" draggable={false}/>}
{item.kind === 'ink' && <svg className="board-ink-geometry" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={item.path} fill="none" stroke={item.strokeColor ?? 'var(--text)'} strokeWidth={item.strokeWidth ?? inkDefaults.strokeWidth} strokeDasharray={shapeStrokeDash(item.strokeStyle, item.strokeWidth)} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>}
{item.card && item.doc && <DocCard id={item.id} title={item.text} doc={item.doc}/>}
   {item.kanban && <KanbanBoard item={item} editable={data.mode === 'visual' && !item.canvasLocked} selected={!!selected} editToken={data.editToken} dispatch={dispatch}/>}
   {item.table && <TableCard item={item} editable={data.mode === 'visual' && !item.canvasLocked} selected={!!selected} editToken={data.editToken} dispatch={dispatch}/>}
   {!item.card && <DocBadge id={item.id} doc={item.doc}/>}
   <DrawingPin id={item.id}/>
{item.kind !== 'ink' && !item.card && !item.kanban && !item.table && (data.mode === 'technical' ? <span className="drawing-text-readonly">{item.text}</span> : <DrawingText item={item} dispatch={dispatch} editToken={data.editToken} onDraft={item.mind ? setDraft : undefined} keepEmpty={!!data.mind?.below || data.mind?.centre} onAdd={item.mind && data.onMindAdd ? as => data.onMindAdd!(item.id, as) : undefined} after={item.kind === 'frame' && !item.canvasLocked ? <ContainerStyleSwitch id={item.id} name={item.text} icon={item.containerStyle === 'icon'} dispatch={dispatch}/> : undefined}/>)}{item.kind === 'note' && <NoteTagChips item={item}/>}{item.canvasLocked && <span className="drawing-lock"><LockKeyhole size={12}/></span>}
   {data.mode === 'visual' && !!data.mind?.below && !data.mind.centre && !item.canvasLocked && <button type="button" className={'mind-fold nodrag nopan is-' + data.mind.side} data-folded={item.mind?.collapsed || undefined} aria-expanded={!item.mind?.collapsed}
		aria-label={(item.mind?.collapsed ? 'Unfold ' : 'Fold ') + data.mind.below + ' below ' + (item.text || 'node')} title={item.mind?.collapsed ? 'Show ' + data.mind.below + ' hidden' : 'Fold this branch'} style={{ '--mind-colour': item.strokeColor ?? 'var(--text)' } as CSSProperties}
		onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); dispatch({ type: 'canvas', command: { kind: 'mind', edit: { op: 'collapse', id: item.id, on: !item.mind?.collapsed } } }); }}>{item.mind?.collapsed ? data.mind.below : <Minus size={10} strokeWidth={3} aria-hidden="true"/>}</button>}
   {data.mode === 'visual' && selected && !item.mind && !item.kanban && !item.table && !item.canvasLocked && item.kind !== 'frame' && <AboveElements><RotateHandle angle={rotation} onTurn={setTurning} onCommit={angle => { setTurning(undefined); dispatch({ type: 'canvas', command: { kind: 'rotate', ids: [item.id], angle } }); }}/></AboveElements>}
		</div>
	</>);
});

/** Turn handle above a drawing: drag to rotate about the centre, Shift snaps to 15°, right angles are sticky. */
function RotateHandle({ angle, onTurn, onCommit }: { angle: number; onTurn: (angle: number) => void; onCommit: (angle: number) => void }) {
	// Screen-sized at every zoom; scaled with the canvas it would slide under the bottom + handle when zoomed in.
	const { zoom } = useViewport();
	const drag = useRef<{ centre: { x: number; y: number }; from: { x: number; y: number }; start: number }>(undefined); const last = useRef(angle);
	const turn = (event: ReactPointerEvent<HTMLButtonElement>) => {
		const state = drag.current; if (!state) { return; }
		last.current = dragRotation(state.start, state.centre, state.from, { x: event.clientX, y: event.clientY }, event.shiftKey); onTurn(last.current);
	};
	return <button type="button" className="rotate-handle nodrag nopan" aria-label={'Rotate drawing, ' + Math.round(angle) + ' degrees'} title="Drag to rotate · Shift snaps to 15° · [ and ] turn by 15°"
		style={{ top: `calc(100% + ${16 / zoom}px)`, transform: `scale(${1 / zoom})`, transformOrigin: '50% 0' }}
		onPointerDown={event => {
			event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
			const box = event.currentTarget.parentElement!.getBoundingClientRect();
			drag.current = { centre: { x: box.left + box.width / 2, y: box.top + box.height / 2 }, from: { x: event.clientX, y: event.clientY }, start: angle }; last.current = angle;
		}}
		onPointerMove={turn}
		onPointerUp={() => { if (drag.current) { drag.current = undefined; onCommit(last.current); } }}
		onPointerCancel={() => { const state = drag.current; drag.current = undefined; if (state) { onCommit(state.start); } }}>
		{drag.current && <span className="rotate-readout" style={{ rotate: -angle + "deg" }}>{Math.round(angle)}°</span>}
	</button>;
}
