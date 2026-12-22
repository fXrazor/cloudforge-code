/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { MakeRealMenu } from './BlockTools.tsx';
import { blocks } from './blocks.ts';
import { ArrowDownToLine, ArrowUpToLine, BookmarkPlus, BoxSelect, BringToFront, ChevronRight, ClipboardPaste, Copy, CopyPlus, Focus, Frame, Group, Layers, LayoutGrid, Lock, LockKeyhole, LockOpen, Maximize2, Network, Paintbrush, SendToBack, Sparkles, Trash2, Ungroup, X, type LucideIcon, SquareDashed, SquareX, Presentation, Component as ComponentIcon, BookOpenText } from 'lucide-react';
import { OpenComments, OpenDoc } from './DocCard.tsx';
import * as ContextMenu from '@radix-ui/react-context-menu';
import { Fragment, useContext, type Dispatch, type ReactNode } from 'react';
import type { Action, Architecture } from './model.ts';
import { canvasElements, resizeTargets } from './canvasOperations.ts';
import { MindTools } from './MindTools.tsx';
import { elementTitle } from './canvasHit.ts';
import { AppearanceStrip, ContainerColours } from './AppearanceStrip.tsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MessageSquarePlus, Check, MoreHorizontal, Pencil, PanelRight, SquareStack } from 'lucide-react';
import { resourceIconSize } from './resourceGeometry.ts';
import { isResourceContainer, visualParentId, visualResourcePlacement } from './resourceHierarchy.ts';
import type { DesignMode } from './model.ts';
import { selectionUnits } from './selectionGeometry.ts';

export type SelectionAction = 'copy' | 'paste' | 'duplicate' | 'copyStyle' | 'pasteStyle' | 'selectSimilar' | 'selectConnected' | 'frameSelection' | 'fitFrame' | 'delete' | 'lock' | 'unlock' | 'group' | 'ungroup' | 'front' | 'forward' | 'backward' | 'back' | 'fit' | 'edit' | 'selectAll' | 'clear' | 'saveAsTemplate' | 'saveAsComponent' | `align-${string}` | `size-${string}`;
const layerActions: readonly SelectionAction[] = ['front', 'forward', 'backward', 'back'];
type MenuSection = 'edit' | 'clipboard' | 'structure' | 'arrange' | 'view' | 'danger';
export type SelectionMenuAction = { id: SelectionAction; label: string; enabled: boolean; shortcut?: string; section: MenuSection; icon: LucideIcon };
export function selectionActions(architecture: Architecture, ids: string[], hasClipboard: boolean, hasStyleClipboard = false, canSaveTemplate = false): SelectionMenuAction[] {
	const selected = canvasElements(architecture).filter(item => ids.includes(item.id)); const editable = selected.some(item => !item.canvasLocked);
	const drawings = architecture.items.filter(item => ids.includes(item.id));
	const editableDrawings = drawings.some(item => !item.canvasLocked);
	const grouped = architecture.groups?.some(group => group.members.some(id => ids.includes(id)));
	const canWrapFrame = selected.some(item => !item.canvasLocked && !architecture.items.some(frame => frame.id === item.id && frame.kind === 'frame'));
	const singleFrame = selected.length === 1 && architecture.items.some(item => item.id === ids[0] && item.kind === 'frame' && !item.canvasLocked);
	const locked = selected.some(item => item.canvasLocked);
	const units = selectionUnits(architecture, ids).length;
	return [
		{ id: 'edit', label: 'Edit text / configure', enabled: selected.length === 1 && !selected[0].canvasLocked, shortcut: 'Enter', section: 'edit', icon: Pencil },
		{ id: 'copy', label: 'Copy', enabled: !!selected.length, shortcut: 'Ctrl+C', section: 'clipboard', icon: Copy },
		{ id: 'paste', label: 'Paste', enabled: hasClipboard, shortcut: 'Ctrl+V', section: 'clipboard', icon: ClipboardPaste },
		{ id: 'duplicate', label: 'Duplicate', enabled: !!selected.length, shortcut: 'Ctrl+D', section: 'clipboard', icon: CopyPlus },
		{ id: 'copyStyle', label: 'Copy style', enabled: selected.length === 1 && drawings.length === 1, shortcut: 'Ctrl+Alt+C', section: 'clipboard', icon: Paintbrush },
		{ id: 'pasteStyle', label: 'Paste style', enabled: hasStyleClipboard && editableDrawings, shortcut: 'Ctrl+Alt+V', section: 'clipboard', icon: Paintbrush },
		{ id: 'group', label: 'Group', enabled: selected.length > 1 && selected.every(item => !item.canvasLocked), shortcut: 'Ctrl+G', section: 'structure', icon: Group },
		{ id: 'ungroup', label: 'Ungroup', enabled: !!grouped && editable, shortcut: 'Ctrl+Shift+G', section: 'structure', icon: Ungroup },
		{ id: 'frameSelection', label: 'Wrap in frame', enabled: canWrapFrame, shortcut: 'Ctrl+Alt+F', section: 'structure', icon: Frame },
		...(singleFrame ? [{ id: 'fitFrame' as const, label: 'Fit frame to contents', enabled: true, section: 'structure' as const, icon: Maximize2 }] : []),
		{ id: locked ? 'unlock' : 'lock', label: locked ? 'Unlock' : 'Lock', enabled: !!selected.length, shortcut: 'Ctrl+L', section: 'structure', icon: locked ? LockOpen : Lock },
		{ id: 'saveAsComponent', label: 'Save as component', enabled: !!selected.length, section: 'structure', icon: ComponentIcon },
		...(canSaveTemplate ? [{ id: 'saveAsTemplate' as const, label: 'Save selection as template…', enabled: architecture.resources.some(resource => ids.includes(resource.id)), section: 'structure' as const, icon: BookmarkPlus }] : []),
		{ id: 'align-tidy', label: 'Tidy up spacing', enabled: units > 1 && editable, section: 'arrange', icon: LayoutGrid },
		{ id: 'front', label: 'Bring to front', enabled: editable, shortcut: 'Ctrl+Shift+]', section: 'arrange', icon: BringToFront }, { id: 'forward', label: 'Bring forward', enabled: editable, shortcut: 'Ctrl+]', section: 'arrange', icon: ArrowUpToLine },
		{ id: 'backward', label: 'Send backward', enabled: editable, shortcut: 'Ctrl+[', section: 'arrange', icon: ArrowDownToLine }, { id: 'back', label: 'Send to back', enabled: editable, shortcut: 'Ctrl+Shift+[', section: 'arrange', icon: SendToBack },
		{ id: 'fit', label: 'Zoom to selection', enabled: !!selected.length, shortcut: 'Shift+2', section: 'view', icon: Focus },
		{ id: 'selectConnected', label: 'Select connected', enabled: !!selected.length && architecture.connections.length > 0, section: 'view', icon: Network },
		{ id: 'selectSimilar', label: 'Select similar', enabled: !!selected.length, section: 'view', icon: Sparkles },
		{ id: 'selectAll', label: 'Select all', enabled: true, shortcut: 'Ctrl+A', section: 'view', icon: BoxSelect },
		{ id: 'delete', label: 'Delete', enabled: editable, shortcut: 'Del', section: 'danger', icon: Trash2 }
	];
}

type MenuParts = Pick<typeof ContextMenu, 'Item' | 'Separator' | 'Sub' | 'SubTrigger' | 'SubContent' | 'Portal' | 'Label'>;
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
function Shortcut({ keys }: { keys?: string }) {
	if (!keys) { return null; }
	return <span className="menu-shortcut" aria-hidden="true">{keys.split('+').map(key => <kbd key={key}>{key === 'Ctrl' && isMac ? '⌘' : key === 'Shift' && isMac ? '⇧' : key}</kbd>)}</span>;
}

/** One menu body for right-click and the More button: grouped sections, icons, key hints, Arrange as a submenu. */
function SelectionMenuBody({ parts: M, actions, run, container, labelFor }: { parts: MenuParts; actions: SelectionMenuAction[]; run: (action: SelectionAction) => void; container: HTMLElement | null; labelFor?: (action: SelectionMenuAction) => string }) {
	const sections = [...new Set(actions.map(action => action.section))];
	const item = (action: SelectionMenuAction) => { const Icon = action.icon; return <M.Item key={action.id} disabled={!action.enabled} className="canvas-context-item" data-danger={action.section === 'danger' || undefined} onSelect={() => run(action.id)}>
		<Icon size={15} aria-hidden="true"/><span className="menu-label">{labelFor?.(action) ?? action.label}</span><Shortcut keys={action.shortcut}/>
	</M.Item>; };
	return <>{sections.map((section, index) => {
		const rows = actions.filter(action => action.section === section);
		const body = section === 'arrange' ? <M.Sub key={section}><M.SubTrigger className="canvas-context-item" disabled={rows.every(action => !action.enabled)}><Layers size={15} aria-hidden="true"/><span className="menu-label">Arrange</span><ChevronRight size={14} className="menu-chevron" aria-hidden="true"/></M.SubTrigger>
			<M.Portal container={container}><M.SubContent className="canvas-context-menu" sideOffset={6} alignOffset={-5} collisionPadding={8}>{rows.map(item)}</M.SubContent></M.Portal></M.Sub> : rows.map(item);
		return <Fragment key={section}>{index > 0 && <M.Separator className="canvas-context-separator"/>}{body}</Fragment>;
	})}</>;
}

/** Something to add at the right-clicked point of empty canvas. */
export type CanvasAddChoice = { id: string; label: string; shortcut?: string; icon: LucideIcon; run: () => void };

export function CanvasActionMenu({ children, architecture, ids, hasClipboard, hasStyleClipboard = false, canSaveTemplate = false, run, container, readOnly = false, addHere = [], under = [], onPick }: { children: ReactNode; architecture: Architecture; ids: string[]; hasClipboard: boolean; hasStyleClipboard?: boolean; canSaveTemplate?: boolean; run: (action: SelectionAction) => void; container: HTMLElement | null; readOnly?: boolean; addHere?: readonly CanvasAddChoice[];
	/** Everything at the right-clicked point, topmost first, to select one that another covers. */
	under?: readonly string[]; onPick?: (id: string) => void }) {
	const actions = selectionActions(architecture, ids, hasClipboard, hasStyleClipboard, canSaveTemplate).filter(action => !readOnly || ['edit', 'fit', 'selectAll'].includes(action.id));
	const count = canvasElements(architecture).filter(item => ids.includes(item.id)).length;
	return <ContextMenu.Root><ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger><ContextMenu.Portal container={container}><ContextMenu.Content className="canvas-context-menu" aria-label="Canvas actions" collisionPadding={8} onCloseAutoFocus={event => { event.preventDefault(); container?.focus(); }}>
		{count > 0 && <ContextMenu.Label className="canvas-context-heading">{count === 1 ? '1 element selected' : count + ' elements selected'}</ContextMenu.Label>}
		{count === 0 && addHere.length > 0 && <>
			<ContextMenu.Label className="canvas-context-heading">Add here</ContextMenu.Label>
			{addHere.map(choice => { const Icon = choice.icon; return <ContextMenu.Item key={choice.id} className="canvas-context-item" onSelect={choice.run}><Icon size={15} aria-hidden="true"/><span className="menu-label">{choice.label}</span><Shortcut keys={choice.shortcut}/></ContextMenu.Item>; })}
			<ContextMenu.Separator className="canvas-context-separator"/>
		</>}
		{onPick && under.length > (count ? 1 : 0) && <>
			<ContextMenu.Sub><ContextMenu.SubTrigger className="canvas-context-item"><SquareStack size={15} aria-hidden="true"/><span className="menu-label">Select here</span><ChevronRight size={14} className="menu-chevron" aria-hidden="true"/></ContextMenu.SubTrigger>
				<ContextMenu.Portal container={container}><ContextMenu.SubContent className="canvas-context-menu" sideOffset={6} alignOffset={-5} collisionPadding={8}>
					{under.slice(0, 14).map(id => { const title = elementTitle(architecture, id); return <ContextMenu.CheckboxItem key={id} className="canvas-context-item" checked={ids.includes(id)} onSelect={() => onPick(id)}><Check size={15} aria-hidden="true" style={{ visibility: ids.includes(id) ? undefined : 'hidden' }}/><span className="menu-label">{title.name}</span>{title.kind !== title.name && <span className="menu-kind">{title.kind}</span>}</ContextMenu.CheckboxItem>; })}
				</ContextMenu.SubContent></ContextMenu.Portal></ContextMenu.Sub>
			<ContextMenu.Separator className="canvas-context-separator"/>
		</>}
		<SelectionMenuBody parts={ContextMenu} actions={count === 0 ? actions.filter(action => ['paste', 'selectAll'].includes(action.id)) : actions} run={run} container={container} labelFor={action => readOnly && action.id === 'edit' ? 'Inspect resource' : action.label}/>
	</ContextMenu.Content></ContextMenu.Portal></ContextMenu.Root>;
}

/** How many selected elements a multi-object resize changes: drawings, plus visual-view resource icons. */
export function resizable(architecture: Architecture, ids: string[], mode: DesignMode): number {
	const { items, icons } = resizeTargets(architecture, ids, mode);
	return items.length + icons.length;
}

export function SelectionControls({ architecture, ids, dispatch, run, hasClipboard, hasStyleClipboard = false, canSaveTemplate = false, mode, onInspect, container }: {
 architecture: Architecture; ids: string[]; dispatch: Dispatch<Action>; run: (action: SelectionAction) => void; hasClipboard: boolean; hasStyleClipboard?: boolean; canSaveTemplate?: boolean;
 mode: DesignMode; onInspect: (id: string) => void; container: HTMLElement | null;
}) {
 const openDoc = useContext(OpenDoc); const openComments = useContext(OpenComments);
 const selected = canvasElements(architecture).filter(item => ids.includes(item.id));
 if (!selected.length) { return null; }
 const drawings = architecture.items.filter(item => ids.includes(item.id)); const first = drawings[0];
 const allDrawings = drawings.length === selected.length; const locked = selected.some(item => item.canvasLocked);
 const resource = selected.length === 1 ? architecture.resources.find(item => item.id === ids[0]) : undefined;
 const realBoxes = architecture.resources.filter(item => ids.includes(item.id) && isResourceContainer(item) && item.containerStyle !== 'icon');
 const boxes = [...architecture.resources.filter(item => ids.includes(item.id) && isResourceContainer(item)), ...drawings.filter(item => item.kind === 'frame')]; const plain = boxes.length > 0 && boxes.every(item => item.containerStyle === 'icon');
 const frames = drawings.filter(item => item.kind === 'frame'); const slides = frames.length > 0 && frames.every(item => item.slide);
 const grouped = architecture.groups?.find(group => group.members.some(id => ids.includes(id)));
 const units = selectionUnits(architecture, ids).length;
 const label = grouped?.label ?? (selected.length > 1 ? selected.length + ' elements' : first ? first.kind === 'note' ? 'Sticky note' : first.kind === 'frame' ? (first.slide ? 'Slide' : 'Frame') : first.block ? blocks[first.block].label : first.card ? 'Documentation' : first.kind === 'shape' ? 'Shape' : first.kind === 'ink' ? 'Drawing' : first.kind === 'icon' ? 'Icon' : 'Text' : resource?.label || resource?.name || 'Resource');
 return <section className="selection-controls nodrag nopan" aria-label="Selection controls" aria-keyshortcuts="Alt+F10"
  onKeyDown={event => { if (event.key === 'Escape' && !(event.target as HTMLElement).closest('[role="menu"]')) { event.preventDefault(); event.stopPropagation(); container?.focus(); } }}>
  {!(allDrawings && !locked && selected.length === 1 && (first?.kind === 'note' || (first?.kind === 'shape' && !first.card) || first?.kind === 'text')) && <span className="selection-caption" title={label + ' · Alt+F10 to reach these controls from the canvas'}>{label}</span>}
  <div className="selection-quick-actions" role="toolbar" aria-label="Selection actions">
   {!locked && resource && <button onClick={() => run('edit')} title="Configure resource"><Pencil size={14}/>Configure</button>}
   {!locked && mode === 'visual' && <MakeRealMenu architecture={architecture} ids={ids} container={container}/>}
   {!locked && allDrawings && drawings.every(item => item.mind) && mode === 'visual' && <MindTools items={architecture.items} ids={ids} dispatch={dispatch}/>}
   {!locked && allDrawings && !drawings.every(item => item.card) && <AppearanceStrip item={first} items={architecture.items} ids={ids} dispatch={dispatch}/>}
   {!locked && mode === 'visual' && realBoxes.length > 0 && realBoxes.length === selected.length && <ContainerColours boxes={realBoxes} dispatch={dispatch}/>}
   {allDrawings && !locked && <button className="strip-button" aria-label="Duplicate" data-tip="Duplicate (Ctrl+D)" onClick={() => run('duplicate')}><CopyPlus size={16}/></button>}
   {resource && <button aria-label="Open resource inspector" title="Quick edit in inspector" onClick={() => onInspect(resource.id)}><PanelRight size={15}/></button>}
   {mode === 'visual' && !locked && boxes.length > 0 && <button className="strip-button" aria-label={plain ? 'Show box' : 'Show just the icon'} aria-pressed={plain} data-tip={plain ? 'Show the box' : 'Just the icon, no box'} onClick={() => dispatch({ type: 'canvas', command: { kind: 'containerStyle', ids: boxes.map(item => item.id), icon: !plain } })}>{plain ? <SquareDashed size={16}/> : <SquareX size={16}/>}</button>}
   {mode === 'visual' && !locked && frames.length > 0 && frames.length === selected.length && <button className="strip-button" aria-label={slides ? 'Use as a plain frame' : 'Use as a slide'} aria-pressed={slides} data-tip={slides ? 'Slide in the PowerPoint export; click for a plain frame' : 'Make it a presentation slide (16:9)'} onClick={() => dispatch({ type: 'canvas', command: { kind: 'slide', ids: frames.map(item => item.id), on: !slides } })}><Presentation size={16}/></button>}
   {resource && !isResourceContainer(resource) && mode === 'visual' && !locked && <select aria-label="Resource icon size" title="Icon size" value={resourceIconSize(resource)} onChange={event => dispatch({type:'resizeResource',id:resource.id,position:resource.positions.visual,iconSize:Number(event.target.value)})}>
    {![24,32,48,64,96,128,160].includes(resourceIconSize(resource)) && <option value={resourceIconSize(resource)}>{resourceIconSize(resource)} px</option>}{[24,32,48,64,96,128,160].map(size=><option key={size} value={size}>{size} px</option>)}
   </select>}
   {units > 1 && !locked && <select aria-label="Align or distribute selection" value="" onChange={event => run(('align-' + event.target.value) as SelectionAction)}><option value="">Align</option><option value="left">Left</option><option value="center">Horizontal centres</option><option value="right">Right</option><option value="top">Top</option><option value="middle">Vertical centres</option><option value="bottom">Bottom</option><option value="horizontal" disabled={units<3}>Equal horizontal gaps</option><option value="vertical" disabled={units<3}>Equal vertical gaps</option><option value="tidy">Tidy up (row / grid)</option><option value="flip-h">Flip horizontally</option><option value="flip-v">Flip vertically</option></select>}
   {selected.length > 1 && !locked && resizable(architecture, ids, mode) > 0 && <select aria-label="Resize selection" title="Resize selection" value="" onChange={event => run(('size-' + event.target.value) as SelectionAction)}><option value="">Size</option>{resizable(architecture, ids, mode) > 1 && <><option value="width">Match widths</option><option value="height">Match heights</option><option value="size">Match sizes</option></>}<option value="0.5">Scale 50%</option><option value="0.75">Scale 75%</option><option value="1.25">Scale 125%</option><option value="1.5">Scale 150%</option><option value="2">Scale 200%</option></select>}
   {selected.length > 1 && !locked && <button onClick={() => run(grouped?'ungroup':'group')}>{grouped?<Ungroup size={14}/>:<Group size={14}/>} {grouped?'Ungroup':'Group'}</button>}
   {(selected.length > 1 || resource) && mode === 'visual' && <button className="strip-button" aria-label="Save as component" data-tip="Save as a reusable component" onClick={() => run('saveAsComponent')}><ComponentIcon size={16}/></button>}
   {selected.length === 1 && mode === 'visual' && !(first?.kind === 'ink') && <button className="strip-button" aria-label="Documentation" data-tip={selected[0].doc ? 'Open its page' : 'Write documentation'} aria-pressed={!!selected[0].doc} onClick={() => openDoc(selected[0].id)}><BookOpenText size={16}/></button>}
   {selected.length === 1 && mode === 'visual' && openComments && <button className="strip-button" aria-label="Comment or ask AI" data-tip="Comment, or ask the AI to change it" onClick={() => openComments(selected[0].id)}><MessageSquarePlus size={16}/></button>}
   {!locked && mode === 'visual' && <DropdownMenu.Root modal={false}><DropdownMenu.Trigger className="strip-button" aria-label="Arrange" data-tip="Bring to front or send to back"><Layers size={16}/></DropdownMenu.Trigger><DropdownMenu.Portal container={container}>
    <DropdownMenu.Content className="canvas-context-menu" aria-label="Arrange" sideOffset={8} collisionPadding={12}>{selectionActions(architecture, ids, false).filter(action => layerActions.includes(action.id)).map(action => { const Icon = action.icon; return <DropdownMenu.Item key={action.id} className="canvas-context-item" disabled={!action.enabled} onSelect={() => run(action.id)}><Icon size={15} aria-hidden="true"/><span className="menu-label">{action.label}</span><Shortcut keys={action.shortcut}/></DropdownMenu.Item>; })}</DropdownMenu.Content>
   </DropdownMenu.Portal></DropdownMenu.Root>}
   {locked && <button aria-label="Unlock selection" onClick={() => run('unlock')}><LockKeyhole size={14}/>Unlock</button>}
   <DropdownMenu.Root modal={false}><DropdownMenu.Trigger aria-label="More selection actions" title="More actions"><MoreHorizontal size={17}/></DropdownMenu.Trigger><DropdownMenu.Portal container={container}>
    <DropdownMenu.Content className="canvas-context-menu" aria-label="Selection menu" sideOffset={8} collisionPadding={12}>
		{resource && mode === 'visual' && !locked && <DropdownMenu.Sub>
			<DropdownMenu.SubTrigger className="canvas-context-item"><Layers size={15} aria-hidden="true"/><span className="menu-label">Move to container</span><ChevronRight size={14} className="menu-chevron" aria-hidden="true"/></DropdownMenu.SubTrigger>
			<DropdownMenu.Portal container={container}>
				<DropdownMenu.SubContent className="canvas-context-menu" sideOffset={6} collisionPadding={8}>
					<DropdownMenu.Item className="canvas-context-item" disabled={!visualParentId(resource)} onSelect={() => dispatch({ type: 'placeResource', id: resource.id, visualParentId: null, mode: 'visual' })}>Canvas</DropdownMenu.Item>
					{architecture.resources.filter(parent => parent.id !== resource.id && isResourceContainer(parent)).map(parent =>
						<DropdownMenu.Item key={parent.id} className="canvas-context-item" disabled={visualParentId(resource) === parent.id || !visualResourcePlacement(architecture, resource, parent.id).ok}
							onSelect={() => dispatch({ type: 'placeResource', id: resource.id, visualParentId: parent.id, mode: 'visual' })}>{parent.label || parent.name}</DropdownMenu.Item>)}
				</DropdownMenu.SubContent>
			</DropdownMenu.Portal>
		</DropdownMenu.Sub>}
		<SelectionMenuBody parts={DropdownMenu as unknown as MenuParts} actions={selectionActions(architecture,ids,hasClipboard,hasStyleClipboard,canSaveTemplate)} run={run} container={container}/></DropdownMenu.Content>
   </DropdownMenu.Portal></DropdownMenu.Root>
   <button aria-label="Clear canvas selection" title="Clear selection (Escape)" onClick={() => run('clear')}><X size={14}/></button>
  </div>
 </section>;
}
