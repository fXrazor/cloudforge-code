import { slideFrameSize, slideFrames } from './slideFrames.ts';
import { identityPort } from './identityPorts.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { newShapeColours, shapeDefinitions, type ShapeId } from './shapes.ts';
import { DesignEdge, type DesignEdgeType } from './DesignEdge.tsx';
import { designEdgePresentation } from './designEdgePresentation.ts';
import { ConnectionOverlays, labelIsAuthored } from './ConnectionOverlays.tsx';
import { DependencyTools, dependencyStyle } from './DependencyTools.tsx';
import { ConnectionCreate } from './ConnectionCreate.tsx';
import { canConnect, canConnectEndpoints, connectionAnchor } from './designConnections.ts';
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type RefObject, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { applyCanvasCommand, canvasElements, connectedCopyPosition, connectedElementIds, expandGroups, normaliseRotation, resizeSelectionBoxes, selectionFragment, stickyClusterFromText, freeDrawingSpot, type ResizeAnchor, type ConnectedCopyDirection, type TextAppearance } from './canvasOperations.ts';
import { boxAt, elementsAt, nextBeneath } from './canvasHit.ts';
import { applyUniformSpacing, layoutSelection, marqueeHitsContainer, marqueeSkips, type Alignment } from './selectionGeometry.ts';
import { CanvasActionMenu, SelectionControls, resizable, type CanvasAddChoice, type SelectionAction } from './SelectionControls.tsx';
import { ConnectedCopyHandles, SelectionResizeHandle } from './SelectionResizeHandle.tsx';
import { ViewSwitcher } from './ViewSwitcher.tsx';
import type { SavedView } from './savedViews.ts';
import { InkCapture } from './InkCapture.tsx';
import { PenOptions } from './PenOptions.tsx';
import { cutInk } from './ink.ts';
import { penStyle, type PenSettings } from './penSettings.ts';
import { insideLasso, recogniseStroke } from './smartDrawing.ts';
import { storedShapeLook } from './shapeLook.ts';
import { endpointAt } from './ConnectionOverlays.tsx';
import { ConnectorDropMenu } from './ConnectorDropMenu.tsx';
import { droppedItem } from './connectorDrop.ts';
import { elementEndpoint, endpointElementId, endpointPorts, needsConnectionOverlay, pointEndpoint, type EndpointPort } from './connectionEndpoints.ts';
import { bendPatch, connectionPathBounds } from './connectionGeometry.ts';
import { resizeBounds } from './resizeGeometry.ts';
import { iconSizeLimits, resourceIconSize } from './resourceGeometry.ts';
import { alongOneAxis, shiftHeld } from './shiftKey.ts';
import { closedExtent, containerAfterDrag, isIconContainer, inheritedDependencies, isResourceContainer, visualAncestors, visualDescendants, resourceDimensions, visualResourcePlacement, visualParentId, resourceById } from './resourceHierarchy.ts';
import { architectureDiagnostics } from './diagnostics.ts';
import { catalogRevision, subscribeCatalog } from './cloudlab-core/catalog/index.ts';
import { infrastructureRelationships } from './infrastructureRelationships.ts';
import { resourceIntelligence } from './providerKnowledge.ts';
import { dispatchCanvasAction } from './canvasMutationPolicy.ts';
import { SelectionAnchor } from './SelectionAnchor.tsx';
import { alignmentGuides, resizeGuides, type GuideLine } from './alignmentGuides.ts';
import { resizeSnap, type SnappedSize } from './resizeSnap.ts';
import { storedLineWidth } from './lineLook.ts';
import { LineCapture } from './LineCapture.tsx';
import { blockArrowBox, lineToolStyle, type LineTool } from './lineTools.ts';
import { CanvasGrid } from './CanvasGrid.tsx';
import { rememberCanvasView, storedCanvasView, type CanvasViewPreferences, type GridStyle } from './canvasView.ts';
import { canvasFitInsets, canvasFitPadding } from './fitCanvas.ts';
import { isReducedMotion } from './blockAdded.ts';
import { minimapClick, minimapFlowPoint } from './minimapClick.ts';
import { ViewChoice, ViewSection, ViewToggle } from './CanvasViewControls.tsx';
import type { CloudDriftView } from '../../src/deploy/cloudDrift.ts';
import { AgentMarks } from './AgentMarks.tsx';
import { LiveAgentPlayers } from './AgentPlayers.tsx';
import { CloudChangeMarks } from './CloudChanges.tsx';
import { ObjectDimensions } from './ObjectDimensions.tsx';
import { MindBranches } from './MindBranches.tsx';
import { MindMapMenu } from './MindMapMenu.tsx';
import { settleTables } from './schema.ts';
import { dropChanges, hiddenMindIds, mindDrop, MindIndex, mindMapItems, mindNeighbour, mindTemplates, outlineFromText, settleMindMaps, type MindCommand, type MindDrop, type MindPlace, type MindTemplate } from './mindMap.ts';
import { DrawingPins, OpenDoc } from './DocCard.tsx';
import { lineCrossings } from './lineJumps.ts';
import { ShapeMenu } from './ShapeMenu.tsx';
import { BuildDraftView } from './BuildDraftView.tsx';
import { AlignmentGuides } from './AlignmentGuides.tsx';
import type { ModuleRequest } from './ModuleImport.tsx';
import { QuickAdd } from './QuickAdd.tsx';
import { quickAddDefaultProvider, rememberQuickAdd, type QuickAddChoice } from './quickAdd.ts';
import {
	ConnectionMode, getViewportForBounds, MarkerType, MiniMap, ReactFlow, SelectionMode,
	useNodesState, useViewport, type MiniMapNodeProps, type OnNodesChange, type ReactFlowInstance, type Viewport
} from '@xyflow/react';
import { BoardNode, ResourceNode, type CanvasNode } from './ResourceNode.tsx';
import { glideAt, planGlide, shownUnderNewIds } from './glide.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { CanvasNodeCache, designCanvasNodes, keepMeasured } from './canvasProjection.ts';
import type { Action, Architecture, BoardItem, DesignMode, Provider, ResourceKind, Position } from './model.ts';
import { resourceDefinition, resourceTypes, providerNames } from './fixture.ts';
import { costBadgeViews } from './costBadges.ts';
import { commentPinViews, drawingPins } from './canvasComments.ts';
import type { HostCanvasAgentMark, HostCanvasAgentPlayer, HostCanvasComments, HostCostBadges } from './webviewBridge.ts';
import { isLibraryIconPath, libraryIconPath } from './iconLibrary.ts';
import { AlignCenterVertical, Ban, Boxes, Grid3x3, Grip, KeyRound, LayoutGrid, Magnet, Map as MapIcon, MessageSquare, Moon, Palette, Ruler, SquareDashed, Sun, Tag, Workflow, MousePointer2, SquareDashedMousePointer, Hand, Type, StickyNote, Presentation, Component as ComponentIcon, Frame, Minus, Plus, Scan, Cable, PenLine, ChevronLeft, ChevronRight, Lock, Search, ChevronUp, ChevronDown, X, Keyboard, SlidersHorizontal, Square, LayoutTemplate, NotebookPen, Undo2, Redo2, BookOpen, TriangleAlert } from 'lucide-react';
import { resourceTitle } from './resourceNaming.ts';

const nodeTypes = { resource: ResourceNode, board: BoardNode };
const edgeTypes = { design: DesignEdge };
const multiSelectKeys = ['Control', 'Meta'];

function isCanvasContainer(node: CanvasNode): boolean {
	return marqueeSkips(node.type === 'resource' ? node.data.resource : node.data.item, node.data.mode);
}

function minimapNodeClass(node: CanvasNode): string {
	if (node.type === 'resource') { return isResourceContainer(node.data.resource) ? 'minimap-outline' : 'minimap-resource'; }
	return node.data.item.kind === 'frame' ? 'minimap-outline' : 'minimap-drawing';
}

const CanvasMinimapNode = memo(function CanvasMinimapNode({ x, y, width, height, className, selected }: MiniMapNodeProps) {
	if (className === 'minimap-outline') {
		return <rect className={className} x={x} y={y} width={width} height={height} fill="none" stroke="var(--muted)" strokeOpacity={selected ? 0.85 : 0.42} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
	}
	const resource = className === 'minimap-resource';
	const cx = x + width / 2;
	const cy = y + height / 2;
	// A round stroke cap stays filled at minimap scales where an SVG circle becomes subpixel.
	return <line className={className} x1={cx} x2={cx + 1} y1={cy} y2={cy}
		stroke={resource ? 'var(--accent)' : 'var(--muted)'} strokeWidth={selected ? 5 : resource ? 3 : 2}
		strokeLinecap="round" vectorEffect="non-scaling-stroke" />;
});
/**
 * Level of detail for huge diagrams: below these zooms text is a few pixels tall and connection
 * handles are specks, so CSS stops painting them (see `[data-detail]` in styles.css). It writes an
 * attribute on the canvas element instead of React state, so zooming never re-renders a node.
 */
export const canvasDetailZoom = { far: 0.35, mid: 0.6 } as const;
export function canvasDetail(zoom: number): 'far' | 'mid' | 'near' { return zoom < canvasDetailZoom.far ? 'far' : zoom < canvasDetailZoom.mid ? 'mid' : 'near'; }
/** The + handles a mind-map node offers: a branch where its branches grow, and a neighbour. */
function mindSides(items: readonly BoardItem[], id: string): Partial<Record<ConnectedCopyDirection, string>> | undefined {
	const index = new MindIndex(items); const node = index.byId.get(id); const root = index.root(id); if (!node || !root) { return undefined; }
	const branch = 'Add a branch (Tab)'; const beside = 'Add a node beside it (Enter)'; const layout = root.mind?.layout ?? 'right';
	if (layout === 'down') { return { down: branch, ...(node === root ? {} : { right: beside }) }; }
	if (node === root) { return { right: branch, ...(layout === 'both' ? { left: branch } : {}) }; }
	const left = node.positions.visual.x + node.width / 2 < root.positions.visual.x + root.width / 2;
	return { [left ? 'left' : 'right']: branch, down: beside };
}
function CanvasDetail({ target }: { target: RefObject<HTMLElement | null> }) {
	const { zoom } = useViewport();
	const detail = canvasDetail(zoom);
	useEffect(() => { const element = target.current; if (element && element.dataset.detail !== detail) { element.dataset.detail = detail; } }, [detail, target]);
	// Names of frames and containers grow against the zoom, so they can still be read on an overview.
	const scale = Math.round(Math.max(1, Math.min(2.2, 0.9 / zoom)) * 20) / 20;
	useEffect(() => { target.current?.style.setProperty('--label-scale', String(scale)); }, [scale, target]);
	return null;
}
const zoomPresets = [0.1, 0.25, 0.5, 0.7, 1, 2, 4, 12, 20];
const canvasShortcuts = [
	['Quick add a resource or drawing', '/ or double-click'],
	['Find on canvas', 'Ctrl / Cmd + F'],
	['Fit all / selection / 100%', 'Shift + 1 / 2 / 0'],
	['Zoom in / out', '+ / −'],
	['Paste text lines as sticky notes', 'Ctrl / Cmd + V'],
	['Paste Mermaid or SVG as a drawing', 'Ctrl / Cmd + V'],
	['Extend selection', 'Ctrl / Cmd + click'],
	['Select what is underneath', 'Alt + click'],
	['Bring forward / send backward', 'Ctrl / Cmd + ] / ['],
	['Bring to front / send to back', 'Ctrl / Cmd + Shift + ] / ['],
	['Select an area / clone', 'Shift / Alt + drag'],
	['Move in a straight line / keep proportions', 'Shift while dragging / resizing'],
	['Duplicate and repeat last move', 'Ctrl / Cmd + D'],
	['Add a connected shape or note', 'Ctrl / Cmd + arrows'],
	['Copy / paste style', 'Ctrl / Cmd + Alt + C / V'],
	['Wrap selection in a frame', 'Ctrl / Cmd + Alt + F'],
	['Add an adjacent sticky note', 'Tab / Shift + Tab'],
	['Add a mind map', 'M'],
	['Mind map: branch below / beside', 'Tab / Enter'],
	['Mind map: move between nodes', 'Arrows'],
	['Mind map: break a branch off', 'Ctrl / Cmd + drag'],
	['Step between frames', 'Page Up / Page Down'],
	['Move 1 px / 10 px', 'Arrows / Shift + arrows'],
	['Edit / clear selection', 'Enter / Esc'],
	['Select / pan / pen / text / note', 'V / H / P / T / N'],
	['Shapes / connect', 'R, O, D / L'],
	['Rotate drawings 15° / 1°', '[ or ] / Shift + [ or ]'],
	['Focus selection / pan', 'F / Space + drag'],
	['Focus selection toolbar / canvas', 'Alt + F10 / Esc'],
];

/** Keep pointer/viewport state here so dragging never rerenders the parameter editor. */

export const DesignCanvas = memo(function DesignCanvas({
	onModule, buildDraft, canvasComments, agentMarks, agentPlayers, cloudDrift, onOpenCloudChanges, onCanvasComment, onOpenPatterns, onAddReady, presenting, onStopPresenting, canUndo, canRedo, onPlaceDrawing, onDiagrams, costBadges, costRevision, architecture: saved, design, activeView, onOpenView, mode, theme, onThemeChange, selectedId, selectedIds, onSelectionChange, dispatch: editArchitecture, onSelect, onOpen, onOpenDetails, onInit, viewports, onViewMoved, onSaveComponent, onMakePage, onOpenComponents, onPlaceComponent, onAddItem, onAddResource, onAddCatalogue, onOpenShapes, penSettings, onPenSettings, onSaveSelectionAsTemplate, addedPulse, onAddProblem
}: {
	/** What the canvas shows: all of the design, or the part a saved view picks. */
	architecture: Architecture;
	/** The whole design. Checks run on it, so a hidden resource never looks like a missing one. */
	design: Architecture; activeView?: SavedView; onOpenView: (id: string) => void;
	mode: DesignMode;
	theme: 'light' | 'dark';
	onThemeChange: (theme: 'light' | 'dark') => void;
	selectedId: string;
	selectedIds: string[];
	onSelectionChange: (ids: string[]) => void;
	dispatch: Dispatch<Action>;
	onSelect: (id: string) => void;
	onOpen: (id: string) => void;
	onOpenDetails: (id: string) => void;
	onInit: (instance: ReactFlowInstance<CanvasNode, DesignEdgeType>) => void;
	viewports: RefObject<Partial<Record<DesignMode, Viewport>>>;
	/** The person panned or zoomed, and stopped. */
	onViewMoved?: () => void;
 onOpenShapes: () => void;
	/** Writes one documentation page out of these elements. */
	onMakePage: (ids: string[]) => void;
	onSaveComponent: (ids: string[]) => void; onOpenComponents: () => void; onPlaceComponent: (id: string, position: { x: number; y: number }) => void;
	onAddItem: (kind: BoardItem['kind'], position: { x: number; y: number }, caption?: string, shape?: ShapeId, icon?: string, slide?: boolean) => string | undefined;
	onModule?: (request: ModuleRequest) => void;
	onAddResource: (kind: ResourceKind, provider: Provider, position?: Position, parentId?: string) => void;
 onAddCatalogue: (type:string, provider:Provider, position:Position, parentId?: string) => void;
	/** Pen preset lives in App so it survives the Configuration view unmounting this canvas. */
	penSettings: PenSettings;
	onPenSettings: (pen: PenSettings) => void;
	/** Hosted only: save the selected resources to My Library as a template. */
	onSaveSelectionAsTemplate?: (ids: string[]) => void;
	/** FinOps list-price badges for the saved files, and the revision the canvas shows. */
	costBadges?: HostCostBadges | null;
	costRevision?: string;
	/** AI Studio comment pins (presentation only), and what a click on one does. */
	canvasComments?: HostCanvasComments | null;
	/** What the AI is writing, drawn over the canvas until the person applies it. */
	buildDraft?: import('../../src/canvas/studioAi.ts').BuildDraft;
	agentMarks?: readonly HostCanvasAgentMark[];
	agentPlayers?: readonly HostCanvasAgentPlayer[];
	cloudDrift?: CloudDriftView;
	onOpenCloudChanges?: () => void;
	onCanvasComment?: (commentId: string) => void;
	onOpenPatterns: () => void; onAddReady: (id: string, at?: Position) => void;
	/** Slides, or frames when there are none, one at a time without the tools. */
	presenting: boolean; onStopPresenting: () => void; canUndo: boolean; canRedo: boolean;
	/** Draws pasted or dropped Mermaid or SVG text; false when it is neither. */
	onPlaceDrawing: (text: string, at: Position) => boolean;
	/** Opens the library's diagrams. */
	onDiagrams?: () => void;
	/** Newly added element ids to highlight with a calm entrance and fading outline (no node re-renders). */
	addedPulse?: { readonly ids: readonly string[]; readonly token: number };
	/** Called when a block could not be added on the canvas (shown in the same status place). */
	onAddProblem?: (reason: string) => void;
}) {
	const dispatch = useCallback((action: Action) => {
		// A line someone draws is as thick as the last one they set.
		const drawn = action.type === 'connect' || action.type === 'connectEndpoints' ? { ...action, style: { width: storedLineWidth(), ...('style' in action ? action.style : {}) } } : action;
		return dispatchCanvasAction(mode, editArchitecture, drawn);
	}, [mode, editArchitecture]);
	/** While a corner of the selection is dragged, the canvas shows the design as it would be when let go. */
	const [resizePreview, setResizePreview] = useState<{ scale: number; anchor: ResizeAnchor }>(); const resizing = useRef(false); if (resizePreview) { resizing.current = true; }
	const architecture = useMemo(() => {
		if (!resizePreview) { return saved; }
		return settleTables(saved, settleMindMaps(saved, applyCanvasCommand(saved, { kind: 'resize', ids: selectedIds, mode, ...resizePreview })));
	}, [saved, resizePreview, selectedIds, mode]);
	const [nodes, setNodes] = useNodesState<CanvasNode>([]);
	const openDoc = useContext(OpenDoc);
	const [flow, setFlow] = useState<ReactFlowInstance<CanvasNode, DesignEdgeType>>();
	const [viewOpen, setViewOpen] = useState(false);
	const viewDismissedByTouch = useRef(false);
	const [view, setView] = useState(storedCanvasView);
	const { grid, snap, guides, minimap, dimensions } = view;
	const changeView = (patch: Partial<CanvasViewPreferences>) => { const next = { ...view, ...patch }; setView(next); rememberCanvasView(next); };
	const [slideAt, setSlideAt] = useState(0); const show = useMemo(() => { const slides = slideFrames(architecture); return slides.length ? slides : architecture.items.filter(item => item.kind === 'frame' && !architecture.items.some(outer => outer.kind === 'frame' && outer.members.includes(item.id))).sort((a, b) => Math.round(a.positions.visual.y / 200) - Math.round(b.positions.visual.y / 200) || a.positions.visual.x - b.positions.visual.x); }, [architecture]);
	const step = (by: number) => setSlideAt(now => Math.max(0, Math.min(show.length - 1, now + by)));
	const beforeShow = useRef<Viewport>(undefined);
	useEffect(() => {
		if (!presenting || !flow) { return undefined; }
		beforeShow.current = flow.getViewport(); setSlideAt(0); onSelectionChange([]); bounds.current?.focus();
		return () => { if (beforeShow.current) { void flow.setViewport(beforeShow.current); } };
	}, [presenting, flow]);
	useEffect(() => {
		if (!presenting || !flow) { return undefined; }
		// Wait for the tools to go, so the frame fills the room they leave.
		const wait = requestAnimationFrame(() => requestAnimationFrame(() => { const frame = show[slideAt]; if (frame) { void flow.fitBounds({ ...frame.positions[mode], width: frame.width, height: frame.height }, { padding: 0.04, duration: 260 }); } else { void flow.fitView({ padding: 0.06, duration: 260 }); } }));
		return () => cancelAnimationFrame(wait);
	}, [presenting, slideAt, flow, show, mode]);
	const [guideLines, setGuideLines] = useState<GuideLine[]>([]);
	const altCloneDrag = useRef(false);
	const [hand, setHand] = useState(false);
	const [penOn, setPenOn] = useState(false);
	const [lineTool, setLineTool] = useState<LineTool>();
	// Pen and the line tools are one mode at a time.
	const pen = penOn && !lineTool;
	const setPen = (next: boolean | ((value: boolean) => boolean)) => { setLineTool(undefined); setPenOn(typeof next === 'function' ? next(pen) : next); };
	const resizeBoxes = resizeSelectionBoxes(architecture, selectedIds, mode);
	const [connectorDrop, setConnectorDrop] = useState<{ source: string; sourcePort?: EndpointPort; point: Position; left: number; top: number }>();
	const [additiveSelection, setAdditiveSelection] = useState(false);
	const [zoom, setZoom] = useState(1);
	const [selectedConnectionId, setSelectedConnectionId] = useState('');
	const [dependencyPick, setDependencyPick] = useState<{ id: string; left: number; top: number }>();
	const [showConnections, setShowConnections] = useState(true);
	const [showIdentityLinks,setShowIdentityLinks] = useState(true);
	const [allDependencies, setAllDependencies] = useState(true);
	const [dropFeedback, setDropFeedback] = useState<{target?:string;/** The container it would drop out of. */leaves?:string;ok:boolean;reason:string}>();
	const [showLabels, setShowLabels] = useState(false);
	const [creatingConnection, setCreatingConnection] = useState(false);
	const [connectionSourceId, setConnectionSourceId] = useState('');
	const clipboard = useRef<Architecture | null>(null);
	const [hasClipboard, setHasClipboard] = useState(false);
	const styleClipboard = useRef<Partial<TextAppearance> | null>(null);
	const [hasStyleClipboard, setHasStyleClipboard] = useState(false);
	/** Miro/Figma smart duplicate: tracks last clone+move delta so repeating Ctrl+D stamps evenly. */
	const repeatStep = useRef<{ ids: string[]; dx: number; dy: number } | null>(null);
	const [findOpen, setFindOpen] = useState(false);
	const [findQuery, setFindQuery] = useState('');
	const [findIndex, setFindIndex] = useState(-1);
	const findInput = useRef<HTMLInputElement>(null);
	const [editRequest, setEditRequest] = useState({ id: '', token: 0 });
	const selectedConnection = architecture.connections.find(connection => connection.id === selectedConnectionId);
	const bounds = useRef<HTMLDivElement>(null);
	// Ctrl / Cmd held while drawing a connector turns off snapping to elements.
	const freeDrop = useRef(false);
	const lastPointer = useRef<{ x: number; y: number } | undefined>(undefined);
	const rightPress = useRef<{ x: number; y: number } | undefined>(undefined);
	const contextPoint = useRef<{ x: number; y: number } | undefined>(undefined);
	const [underPointer, setUnderPointer] = useState<readonly string[]>([]);
	useEffect(() => {
		// While Shift (select an area) or Space (pan) is held, a filled container lets the pointer through to the canvas.
		const held = new Set<string>();
		const show = () => { const element = bounds.current; if (element) { if (held.size) { element.dataset.through = ''; } else { delete element.dataset.through; } } };
		const track = (event: KeyboardEvent) => {
			const typing = event.target instanceof Element && !!event.target.closest('input, textarea, select, [contenteditable="true"]');
			for (const [key, on] of [['Shift', event.shiftKey], ['Space', event.code === 'Space' ? event.type === 'keydown' : held.has('Space')]] as const) { if (on && !typing) { held.add(key); } else { held.delete(key); } }
			show();
		};
		const release = () => { held.clear(); show(); };
		window.addEventListener('keydown', track, true); window.addEventListener('keyup', track, true); window.addEventListener('blur', release);
		return () => { window.removeEventListener('keydown', track, true); window.removeEventListener('keyup', track, true); window.removeEventListener('blur', release); };
	}, []);
	const [quickAdd, setQuickAdd] = useState<{ left: number; top: number; point: Position; containerId?: string }>();
	useEffect(() => {
		const track = (event: KeyboardEvent | PointerEvent) => { freeDrop.current = event.ctrlKey || event.metaKey; if ('clientX' in event) { lastPointer.current = { x: event.clientX, y: event.clientY }; } };
		window.addEventListener('keydown', track, true); window.addEventListener('keyup', track, true); window.addEventListener('pointermove', track, true);
		return () => { window.removeEventListener('keydown', track, true); window.removeEventListener('keyup', track, true); window.removeEventListener('pointermove', track, true); };
	}, []);
	// An automatic first fit is redone when panels settle (e.g. the inspector opens on load), until the user moves the view.
	const autoFit = useRef<{ mode?: DesignMode; at: number }>({ at: 0 });
	const minimapPress = useRef<{ x: number; y: number; at: { x: number; y: number } } | null>(null);
	useEffect(() => {
		const element = bounds.current; if (!element || !flow) { return; }
		let frame = 0;
		const observer = new ResizeObserver(() => {
			if (autoFit.current.mode !== mode || performance.now() - autoFit.current.at > 2500) { return; }
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				if (autoFit.current.mode !== mode) { return; }
				void flow.fitView({ padding: canvasFitPadding, maxZoom: 1 }).then(() => { viewports.current[mode] = flow.getViewport(); setZoom(flow.getZoom()); });
			});
		});
		observer.observe(element);
		return () => { cancelAnimationFrame(frame); observer.disconnect(); };
	}, [flow, mode, viewports]);
	useEffect(() => { if (selectedIds.length) { setSelectedConnectionId(''); } }, [selectedIds]);
	const frames = useMemo(() => architecture.items.filter(item => item.kind === 'frame'), [architecture.items]);
	const [activeFrameIndex, setActiveFrameIndex] = useState(0);
	const jumpToFrame = useCallback((frame: BoardItem, index: number) => {
		if (!flow) { return; }
		autoFit.current = { at: 0 };
		setActiveFrameIndex(index);
		setSelectedConnectionId('');
		onSelectionChange([frame.id]);
		const pos = frame.positions[mode];
		void flow.fitBounds({ x: pos.x, y: pos.y, width: Math.max(1, frame.width), height: Math.max(1, frame.height) }, { padding: 0.16, duration: 240 });
	}, [flow, mode, onSelectionChange]);
	const stepFrame = useCallback((delta: number) => {
		if (!frames.length) { return; }
		const currentIdx = frames.findIndex(item => selectedIds.includes(item.id));
		const baseIdx = currentIdx >= 0 ? currentIdx : activeFrameIndex % frames.length;
		const nextIdx = (baseIdx + delta + frames.length) % frames.length;
		jumpToFrame(frames[nextIdx], nextIdx);
	}, [frames, selectedIds, activeFrameIndex, jumpToFrame]);

	const findMatches = useMemo(() => {
		const needle = findQuery.trim().toLowerCase();
		if (!needle) { return [] as { kind: 'element' | 'connection'; id: string; label: string }[]; }
		return [
			...architecture.resources.filter(resource => {
				const hay = [resourceTitle(resource, architecture), resource.label, resource.name, resource.terraformName, resource.catalogue?.type, resource.catalogue?.label, resource.kind].filter(Boolean).join(' ').toLowerCase();
				return hay.includes(needle);
			}).map(resource => ({ kind: 'element' as const, id: resource.id, label: resourceTitle(resource, architecture) })),
			...architecture.items.filter(item => item.text.toLowerCase().includes(needle)).map(item => ({ kind: 'element' as const, id: item.id, label: item.text })),
			...architecture.connections.filter(link => (link.label ?? '').toLowerCase().includes(needle)).map(link => ({ kind: 'connection' as const, id: link.id, label: link.label ?? '' })),
		];
	}, [architecture.resources, architecture.items, architecture.connections, findQuery]);
	const focusMatch = useCallback((match: { kind: 'element' | 'connection'; id: string }) => {
		if (!flow) { return; }
		autoFit.current = { at: 0 };
		if (match.kind === 'connection') {
			onSelectionChange([]); setSelectedConnectionId(match.id);
			fitConnectionsAndNodes(match.id);
		} else {
			setSelectedConnectionId(''); onSelectionChange([match.id]);
			void flow.fitView({ nodes: [{ id: match.id }], padding: 0.45, maxZoom: 1.4, duration: 220 });
		}
	}, [flow, onSelectionChange]);
	const stepFind = useCallback((delta: number) => {
		if (!findMatches.length) { return; }
		const current = findIndex >= findMatches.length ? -1 : findIndex;
		const next = current < 0 ? (delta < 0 ? findMatches.length - 1 : 0) : (current + delta + findMatches.length) % findMatches.length;
		setFindIndex(next);
		focusMatch(findMatches[next]);
	}, [findMatches, findIndex, focusMatch]);
	// Provider rules load after the project opens; check again when they arrive, or badges stay low until an edit.
	const providerRulesRevision = useSyncExternalStore(subscribeCatalog, catalogRevision);
	const diagnostics = useMemo(() => architectureDiagnostics(design), [design, providerRulesRevision]);
	const dependencies = useMemo(() => {
		const types = new Map(architecture.resources.map(r => [r.id,resourceDefinition(r).type]));
		return inheritedDependencies(architecture).map(edge => {
			const type = types.get(edge.target) ?? '';
			const relations = new Set(edge.fields.map(path => identityPort(type,path.split('.').at(-1)!)?.relation).filter(Boolean));
			return {...edge, relationship:[...relations].join(' / ')};
		});
	}, [architecture]);
	const relationships = useMemo(() => infrastructureRelationships(architecture), [architecture]);
	const selectedDependency = dependencyPick && dependencies.find(dependency => dependency.id === dependencyPick.id);
	// The Technical Graph is a separate renderer (TechnicalGraph.tsx); this canvas only authors the design.
	const resourcePosition = (id: string): Position => resourceById(architecture, id)?.positions[mode] ?? { x: 0, y: 0 };

	// One pass over the model with map lookups; unchanged nodes keep their object, so they skip re-rendering.
	const nodeCache = useRef(new CanvasNodeCache());
	// Per-resource prices are no longer drawn on the canvas (Dale, 14 Dec); costs live in the FinOps view.
	const costs = useMemo(() => new Map<string, ReturnType<typeof costBadgeViews> extends ReadonlyMap<string, infer V> ? V : never>(), []);
	void costBadges; void costRevision;
	const pins = useMemo(() => drawingPins(view.comments ? canvasComments : null), [canvasComments, view.comments]);
	const comments = useMemo(() => commentPinViews(architecture, view.comments ? canvasComments : null), [architecture, canvasComments, view.comments]);
	/** The latest canvas, for handlers that must not change with every edit. */
	const live = useRef({ onSelectionChange, flow }); live.current = { onSelectionChange, flow };
	const reveal = useCallback((id: string) => { requestAnimationFrame(() => requestAnimationFrame(() => {
		const canvas = live.current.flow; const node = canvas?.getInternalNode(id); const area = bounds.current; if (!canvas || !node || !area) { return; }
		const { x, y, zoom } = canvas.getViewport(); const { x: left, y: top } = node.internals.positionAbsolute; const width = node.measured.width ?? 120; const height = node.measured.height ?? 40; const edge = 70;
		const dx = Math.max(edge - (left * zoom + x), Math.min(0, area.clientWidth - edge - ((left + width) * zoom + x))); const dy = Math.max(edge - (top * zoom + y), Math.min(0, area.clientHeight - edge - ((top + height) * zoom + y)));
		if (dx || dy) { void canvas.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: isReducedMotion() ? 0 : 160 }); }
	})); }, []);
	/** Add a mind-map node and start typing in it, as in Miro. */
	const onMindAdd = useCallback((of: string, as: MindPlace, side?: 'left' | 'right') => {
		const id = crypto.randomUUID(); dispatch({ type: 'canvas', command: { kind: 'mind', edit: { op: 'add', id, of, as, side } } });
		live.current.onSelectionChange([id]); requestAnimationFrame(() => setEditRequest(request => ({ id, token: request.token + 1 }))); reveal(id);
	}, [dispatch, reveal]);
	/** The branch being dragged, where everything in it started, and where it would land. */
	const mindStart = useRef<{ id: string; from: Position; below: Map<string, Position> }>(undefined);
	const [mindDrag, setMindDrag] = useState<{ id: string; drop?: MindDrop }>();
	const displayNodes = useMemo(() => designCanvasNodes(architecture, mode, selectedIds, { dependencies, diagnostics, relationships, dispatch, onOpen, onOpenDetails, editRequest, costs, comments, onComment: onCanvasComment, onMindAdd, cache: nodeCache.current }),
		[architecture, mode, selectedIds, dependencies, diagnostics, relationships, dispatch, onOpen, onOpenDetails, editRequest, costs, comments, onCanvasComment, onMindAdd]);
	useEffect(() => { nodeCache.current.remember(displayNodes); }, [displayNodes]);

	// Synchronise committed edits while React Flow owns transient drag positions.
	// A node that did not change keeps React Flow's current object (with its measured size), so a large
	// diagram is not re-measured and re-laid out after every edit.
	const pushedNodes = useRef(new Map<string, CanvasNode>());
	const shownNodes = useRef(nodes); shownNodes.current = nodes;
	const addresses = useMemo(() => new Map(architecture.resources.map(resource => [resource.id, resourceIdentity(resource)])), [architecture.resources]);
	const shownAddresses = useRef<ReadonlyMap<string, string>>(addresses);
	useEffect(() => {
		const pushed = pushedNodes.current; const shown = shownUnderNewIds(shownNodes.current, shownAddresses.current, addresses); shownAddresses.current = addresses;
		const glide = !resizing.current && shown[0]?.data.mode === displayNodes[0]?.data.mode && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches ? planGlide(shown, displayNodes) : undefined;
		const put = (elapsed: number) => (node: CanvasNode) => { const position = glide && !node.dragging && glideAt(glide, node.id, elapsed); return position ? { ...node, position } : node; };
		setNodes(current => {
			const live = new Map(current.map(node => [node.id, node]));
			return displayNodes.map(node => pushed.get(node.id) === node ? live.get(node.id) ?? node : keepMeasured(node, live.get(node.id))).map(put(0));
		});
		pushedNodes.current = new Map(displayNodes.map(node => [node.id, node]));
		// The size it was let go at is already on the canvas, so that change does not glide either.
		if (!resizePreview) { resizing.current = false; }
		if (!glide) { return; }
		let frame = 0; let from: number | undefined;
		const step = (now: number) => { from ??= now; const elapsed = now - from; setNodes(current => current.map(put(elapsed))); if (elapsed < glide.ms) { frame = requestAnimationFrame(step); } else { frame = 0; } };
		frame = requestAnimationFrame(step);
		// The next change starts from where things belong, not from halfway.
		return () => { if (frame) { cancelAnimationFrame(frame); setNodes(current => current.map(put(glide.ms))); } };
	}, [displayNodes, setNodes, addresses]);
	// Highlight newly added blocks directly on their DOM nodes so 2,000-block diagrams pay zero React re-renders.
	useEffect(() => {
		if (!addedPulse?.ids.length || isReducedMotion()) { return undefined; }
		const root = bounds.current;
		if (!root) { return undefined; }
		const marked: HTMLElement[] = [];
		let timer: ReturnType<typeof setTimeout> | undefined;
		const frame = requestAnimationFrame(() => {
			for (const id of addedPulse.ids) {
				const element = root.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
				if (!element) { continue; }
				element.classList.remove('is-just-added');
				void element.offsetWidth;
				element.classList.add('is-just-added');
				marked.push(element);
			}
			timer = setTimeout(() => { for (const element of marked) { element.classList.remove('is-just-added'); } }, 2050);
		});
		return () => { cancelAnimationFrame(frame); if (timer) { clearTimeout(timer); } for (const element of marked) { element.classList.remove('is-just-added'); } };
	}, [addedPulse]);
	// Only the drop-target container gets a new object; every other node keeps its identity, so React Flow
	// does not rebuild 1,000 internal nodes on each drag step.
	const flowNodes = useMemo(() => {
		const source = nodes[0]?.data.mode === mode ? nodes : displayNodes;
		const marked = dropFeedback?.target ?? dropFeedback?.leaves; const dropClass = marked ? 'container-drop-' + (dropFeedback!.ok && !dropFeedback!.leaves ? 'valid' : 'invalid') : undefined;
		return source.map(node => {
			const className = node.id === marked ? dropClass : undefined;
			return node.className === className ? node : { ...node, className };
		});
	}, [nodes, displayNodes, mode, dropFeedback]);
	/** Every node where it is on the canvas, whatever it sits in. */
	function guideBoxes(next: CanvasNode[]) {
		const current = new Map(next.map(node => [node.id, node]));
		return next.map(node => {
			let x = node.position.x; let y = node.position.y; let parent = node.parentId; const seen = new Set<string>();
			while (parent && !seen.has(parent)) { seen.add(parent); const ancestor = current.get(parent); if (!ancestor) { break; } x += ancestor.position.x; y += ancestor.position.y; parent = ancestor.parentId; }
			return { id: node.id, parentId: node.parentId, x, y, width: node.measured?.width ?? (Number(node.style?.width) || 48), height: node.measured?.height ?? (Number(node.style?.height) || 48) };
		});
	}
	function guidedNodes(next: CanvasNode[], movingIds: string[]) {
		// A mind-map branch lands in its map's own layout, so there is nothing to line up with.
		if (movingIds.some(id => architecture.items.some(item => item.id === id && item.mind?.parent))) { return { nodes: next, lines: [] }; }
		const boxes = guideBoxes(next);
		const result = alignmentGuides(boxes, movingIds, flow?.getZoom() ?? 1, snap);
		return { nodes: next.map(node => result.roots.has(node.id) ? { ...node, position: { x: node.position.x + result.dx, y: node.position.y + result.dy } } : node), lines: result.lines };
	}
	/** Snaps the edge being dragged to its neighbours, and remembers the size it settled on for when the drag ends. */
	function guidedResize(next: CanvasNode[], id: string, going: boolean): CanvasNode[] {
		const put = (size: SnappedSize) => next.map(node => node.id === id ? { ...node, position: { x: size.x, y: size.y }, width: size.width, height: size.height, measured: { width: size.width, height: size.height } } : node);
		if (!going) { setGuideLines([]); return resizeSnap.size ? put(resizeSnap.size) : next; }
		const node = next.find(item => item.id === id); const from = guideBoxes(displayNodes).find(box => box.id === id); if (!node || !from) { return next; }
		const boxes = guideBoxes(next); const now = boxes.find(box => box.id === id)!;
		const { box, lines } = resizeGuides(boxes, id, from, flow?.getZoom() ?? 1, snap || !!resizeSnap.locked); setGuideLines(lines);
		if (box.x === now.x && box.y === now.y && box.width === now.width && box.height === now.height) { resizeSnap.size = undefined; return next; }
		resizeSnap.size = { x: node.position.x + box.x - now.x, y: node.position.y + box.y - now.y, width: box.width, height: box.height };
		return put(resizeSnap.size);
	}
	const marqueeActive = useRef(false);
	const marqueeOrigin = useRef<Position | undefined>(undefined);
	/** Where everything was when a drag began, for Shift to keep it on a straight line. */
	const dragFrom = useRef<Map<string, Position>>(undefined);
	const straighten = (next: CanvasNode[], ids: string[]) => shiftHeld() && dragFrom.current && !mindStart.current ? alongOneAxis(next, ids, dragFrom.current) : next;
	const onNodesChange: OnNodesChange<CanvasNode> = changes => {
		let next = changes.applyTo(nodes);
		if (marqueeActive.current) {
			next = next.map(node => node.selected && isCanvasContainer(node) ? { ...node, selected: false } : node);
		} else if (shiftHeld()) {
			// React Flow would outline only the element that was pressed. Shift+click adds to the selection, which `pick` does.
			const before = new Map(nodes.map(node => [node.id, !!node.selected]));
			next = next.map(node => before.has(node.id) && !!node.selected !== before.get(node.id) ? { ...node, selected: before.get(node.id) } : node);
		}
		const positions = [...changes].filter(change => change.type === 'position' && change.position && change.dragging !== undefined);
		const sizing = guides && [...changes].find(change => change.type === 'dimensions' && change.resizing !== undefined);
		if (sizing && sizing.type === 'dimensions') { next = guidedResize(next, sizing.id, !!sizing.resizing); }
		if (positions.length && guides) {
			const result = guidedNodes(next, positions.map(change => change.id)); next = result.nodes;
			setGuideLines(positions.some(change => change.type === 'position' && change.dragging) ? result.lines : []);
		}
		if (positions.length) { next = straighten(next, positions.map(change => change.id)); }
		setNodes(next);
	};

	const edgePresentation = useMemo(() => {
		const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
		const ancestors = new Map(architecture.resources.map(resource => [resource.id, new Set(visualAncestors(architecture, resource).map(item => item.id))]));
		const nested = (a: string, b: string) => !!ancestors.get(a)?.has(b) || !!ancestors.get(b)?.has(a);
		const fieldFor = (a: string, b: string) => {
			const typeA = byId.get(a) && resourceDefinition(byId.get(a)!).type; const typeB = byId.get(b) && resourceDefinition(byId.get(b)!).type;
			if (!typeA || !typeB) { return undefined; }
			return resourceIntelligence(typeA).rules.find(rule => rule.targets.includes(typeB))?.field ?? resourceIntelligence(typeB).rules.find(rule => rule.targets.includes(typeA))?.field;
		};
		const isContainer = (id: string) => { const item = byId.get(id); return !!item && isResourceContainer(item); };
		return designEdgePresentation(architecture, dependencies, { selectedIds, showConnections, allDependencies, selectedDependencyId: selectedDependency?.id, nested, fieldFor, isContainer });
	}, [architecture, dependencies, selectedIds, showConnections, allDependencies, selectedDependency]);
	const jumps = useMemo(() => lineCrossings(architecture), [architecture]);
	const edges = useMemo<DesignEdgeType[]>(() => [...architecture.connections.filter(connection => !needsConnectionOverlay(connection) && connection.id !== selectedConnectionId).map(connection => {
		const look = edgePresentation.connections.get(connection.id);
		const arrow = (show: boolean) => show ? { type: MarkerType.ArrowClosed, color: connection.stroke ?? (look?.dependency ? (theme === 'dark' ? '#d3d7e2' : '#4b5468') : theme === 'dark' ? '#f3f1fa' : '#212529'), width: 15, height: 15 } : undefined;
		return {
			...connection, source: endpointElementId(connection.source)!, target: endpointElementId(connection.target)!,
			sourceHandle: connection.source.kind === 'element' ? connection.source.port ?? 'output' : 'output', targetHandle: connection.target.kind === 'element' ? connection.target.port ?? 'input' : 'input',
			type: 'design' as const, selected: connection.id === selectedConnectionId, hidden: !look?.visible,
			className: [look?.dependency ? 'infrastructure-dependency' : '', look?.flowing ? 'is-flowing' : '', look?.faded ? 'is-faded' : ''].filter(Boolean).join(' ') || undefined,
			markerStart: arrow(!!connection.startArrow),
			markerEnd: arrow(connection.endArrow !== false && (!look?.dependency || !!look.flowing)),
			data: {
				connection: look?.dependency ? { ...connection, label: look.label, routing: connection.routing ?? 'curve' } : connection,
				showLabel: showLabels || labelIsAuthored(connection) || !!look?.flowing, dependency: look?.dependency, floating: look?.floating, flowing: look?.flowing, jumps: jumps.get(connection.id),
			},
			ariaLabel: (look?.dependency ? 'Terraform dependency: ' : 'Design connection: ') + (connection.label || look?.label || endpointElementId(connection.source) + ' to ' + endpointElementId(connection.target)),
		};
	}), ...dependencies.flatMap(dependency => {
		const look = edgePresentation.dependencies.get(dependency.id);
		if (!look || (dependency.relationship && !showIdentityLinks)) { return []; }
		const label = (dependency.relationship ? dependency.relationship + ' · ' : '') + dependency.fields.join(', ');
		return [{...dependency,sourceHandle:'output',targetHandle:'input',type:'design' as const,hidden:!look.visible,animated:false,className:'infrastructure-dependency'+(look.flowing?' is-flowing':'')+(look.faded?' is-faded':''),selected:dependency.id===selectedDependency?.id,data:{connection:{...dependency,source:elementEndpoint(dependency.source),target:elementEndpoint(dependency.target),routing:'curve' as const,...dependencyStyle(architecture,dependency.id),...(dependency.relationship ? {pattern:'dashed' as const}:{}),label,endArrow:!!dependency.relationship},showLabel:!!dependency.relationship||showLabels||look.flowing,dependency:true,floating:true,flowing:look.flowing},ariaLabel:dependency.relationship ? label : 'Inherited dependency: '+label}];
		})], [architecture, selectedConnectionId, showLabels, showIdentityLinks, dependencies, edgePresentation, selectedDependency, theme, jumps]);

	/** One entry per container or frame: does it show its box? */
	const containerBoxes = [...architecture.resources.filter(isResourceContainer), ...architecture.items.filter(item => item.kind === 'frame')].map(item => item.containerStyle !== 'icon');

	function addMindMap(template: MindTemplate, at?: Position) {
		const area = bounds.current?.getBoundingClientRect(); if (mode !== 'visual' || !flow || !area) { return; }
		const items = mindMapItems(template, at ?? flow.screenToFlowPosition({ x: area.x + area.width / 2, y: area.y + area.height / 2 }), () => crypto.randomUUID());
		dispatch({ type: 'canvas', command: { kind: 'addItems', items } }); setHand(false); setPen(false); onSelectionChange([items[0].id]);
		requestAnimationFrame(() => bounds.current?.focus({ preventScroll: true }));
	}

	/** Lets go of a dragged branch: it joins the node it was dropped on or near, breaks off with Ctrl, or goes back. */
	function dropMindBranch(moved: CanvasNode[], positions: Record<string, Position>, breakOff: boolean): boolean {
		const index = new MindIndex(architecture.items); const ids = moved.map(node => node.id);
		if (!ids.every(id => index.byId.has(id))) { return false; }
		const tops = ids.filter(id => !ids.some(other => other !== id && index.descendants(other).some(item => item.id === id)));
		const item = index.byId.get(tops[0])!; const free = !!index.root(item.id)?.mind?.free; const at = positions[item.id]; const mind = (edit: MindCommand) => dispatch({ type: 'canvas', command: { kind: 'mind', edit } });
		if (breakOff) { if (free || !item.mind?.parent || tops.length > 1) { return false; } setNodes(displayNodes); mind({ op: 'detach', id: item.id, position: at }); return true; }
		const drop = mindDrop(architecture.items, item.id, { ...at, width: item.width, height: item.height });
		if (drop && (tops.length > 1 || dropChanges(architecture.items, item.id, drop)) && !(free && drop.to === item.mind?.parent)) { setNodes(displayNodes); mind({ op: 'reparent', ids: tops, ...drop }); return true; }
		if (free || !item.mind?.parent) { return false; }
		setNodes(displayNodes); return true;
	}

	function createItem(kind: BoardItem['kind'], shape?: ShapeId) {
		if (mode !== 'visual') { return; }
		const rectangle = bounds.current?.getBoundingClientRect();
		if (flow && rectangle) {
			const def = shape ? shapeDefinitions.find(item => item.id === shape) : undefined;
			const id = onAddItem(kind, flow.screenToFlowPosition({ x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 }), def?.label, shape);
			editNew(id, kind);
		}
	}

	/** A 16:9 slide: the first one in the middle of the view, later ones to the right of the last. */
	function createSlide() {
		const rectangle = bounds.current?.getBoundingClientRect();
		if (mode !== 'visual' || !flow || !rectangle) { return; }
		const last = slideFrames(architecture).at(-1);
		const middle = flow.screenToFlowPosition({ x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 });
		const at = last ? { x: last.positions.visual.x + last.width + 80, y: last.positions.visual.y } : { x: middle.x - slideFrameSize.width / 2, y: middle.y - slideFrameSize.height / 2 };
		const id = onAddItem('frame', at, 'Slide ' + (slideFrames(architecture).length + 1), undefined, undefined, true);
		if (id) { void flow.fitBounds({ ...at, ...slideFrameSize }, { padding: 0.15, duration: 250 }); }
	}

	/** Opens Quick add at a screen point inside the canvas, or at the centre when the point is outside it. */
	function openQuickAdd(client?: { x: number; y: number }) {
		const rectangle = bounds.current?.getBoundingClientRect();
		if (mode !== 'visual' || !flow || !rectangle) { return; }
		const inside = client && client.x >= rectangle.left && client.x <= rectangle.right && client.y >= rectangle.top && client.y <= rectangle.bottom;
		const at = inside ? client : { x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 };
		const point = flow.screenToFlowPosition(at);
		setPen(false); setHand(false);
		setQuickAdd({ left: Math.max(8, Math.min(at.x - rectangle.left, rectangle.width - 388)), top: Math.max(8, Math.min(at.y - rectangle.top, rectangle.height - 420)), point, containerId: containerAt(point)?.id });
	}
	function pickQuickAdd(choice: QuickAddChoice) {
		const target = quickAdd; setQuickAdd(undefined);
		if (!target) { return; }
		if (choice.kind === 'resource') {
			rememberQuickAdd(choice.key);
			// Resources sit centred on the chosen point, like a palette drop.
			const size = iconSizeLimits.default;
			onAddCatalogue(choice.type, choice.provider, { x: target.point.x - size / 2, y: target.point.y - size / 2 }, target.containerId);
		} else {
			const caption = choice.shape ? shapeDefinitions.find(item => item.id === choice.shape)?.label : undefined;
			editNew(onAddItem(choice.item, target.point, caption, choice.shape), choice.item);
		}
		requestAnimationFrame(() => bounds.current?.focus({ preventScroll: true }));
	}

	/** Ctrl+Arrow or a + handle: add a connected copy, open it for typing, and pan just enough to keep both in view. */
	function spawnConnected(source: BoardItem, direction: ConnectedCopyDirection) {
		if (source.mind) {
			const down = new MindIndex(architecture.items).root(source.id)?.mind?.layout === 'down'; const across = down ? direction === 'left' || direction === 'right' : direction === 'up' || direction === 'down';
			onMindAdd(source.id, across && source.mind.parent ? 'sibling' : 'child', direction === 'left' ? 'left' : 'right'); return;
		}
		const id = crypto.randomUUID();
		dispatch({ type: 'canvas', command: { kind: 'spawnConnected', sourceId: source.id, id, connectionId: crypto.randomUUID(), direction, mode } });
		editNew(id, source.kind);
		onSelectionChange([id]);
		setShowConnections(true);
		if (!flow || !bounds.current) { return; }
		const { clientWidth, clientHeight } = bounds.current;
		const size = { width: source.width, height: source.height };
		const pair = resizeBounds([{ ...source.positions[mode], ...size }, { ...connectedCopyPosition(source, direction, mode, architecture.items), ...size }]);
		if (!pair) { return; }
		const viewport = flow.getViewport();
		const minX = canvasFitInsets.left - pair.x * viewport.zoom;
		const maxX = clientWidth - canvasFitInsets.right - (pair.x + pair.width) * viewport.zoom;
		const minY = canvasFitInsets.top - pair.y * viewport.zoom;
		const maxY = clientHeight - canvasFitInsets.bottom - (pair.y + pair.height) * viewport.zoom;
		const duration = isReducedMotion() ? 0 : 180;
		if (minX > maxX || minY > maxY) {
			void flow.setViewport(getViewportForBounds(pair, clientWidth, clientHeight, 0.1, viewport.zoom, canvasFitPadding), { duration });
			return;
		}
		const x = Math.max(minX, Math.min(maxX, viewport.x));
		const y = Math.max(minY, Math.min(maxY, viewport.y));
		if (x !== viewport.x || y !== viewport.y) { void flow.setViewport({ x, y, zoom: viewport.zoom }, { duration }); }
	}

	/** A new sticky note or text box opens straight into typing, as in Miro. */
	function editNew(id: string | undefined, kind: BoardItem['kind']) {
		if (!id || (kind !== 'note' && kind !== 'text')) { return; }
		requestAnimationFrame(() => setEditRequest(request => ({ id, token: request.token + 1 })));
	}

	function copySelection() {
		if (!selectedIds.length && !selectedConnectionId) { return; }
		clipboard.current = selectionFragment(architecture, selectedIds, selectedConnectionId ? [selectedConnectionId] : [], mode); setHasClipboard(true);
	}
	function insertCopy(fragment: Architecture, dx = 30, dy = 30, trackRepeat = false) {
		const idMap = Object.fromEntries([...canvasElements(fragment), ...(fragment.groups ?? []), ...fragment.connections].map(item => [item.id, crypto.randomUUID()]));
		dispatch({ type: 'canvas', command: { kind: 'duplicate', fragment, idMap, offset: dx, offsetY: dy } });
		const newIds = canvasElements(fragment).map(item => idMap[item.id]);
		onSelectionChange(newIds);
		repeatStep.current = trackRepeat && newIds.length ? { ids: newIds, dx, dy } : null;
		if (!canvasElements(fragment).length && fragment.connections.length === 1) { setSelectedConnectionId(idMap[fragment.connections[0].id]); }
	}
	function sameSelection(a: readonly string[], b: readonly string[]) { return a.length === b.length && a.every(id => b.includes(id)); }
	function nodeSizes() { return Object.fromEntries((flow?.getNodes() ?? []).map(node => [node.id, { width: node.measured?.width ?? 112, height: node.measured?.height ?? 92 }])); }
	/** A click on the minimap puts that point in the middle of the screen. Dragging still pans, and the zoom stays. */
	function goToMinimapPoint(point: { x: number; y: number }) {
		if (!flow) { return; }
		autoFit.current = { at: 0 };
		// Left out, setCenter jumps to the maximum zoom.
		void flow.setCenter(point.x, point.y, { zoom: flow.getZoom(), duration: isReducedMotion() ? 0 : 180 });
	}
	function rememberMinimapPress(event: ReactPointerEvent<HTMLDivElement>) {
		if (event.button !== 0) { return; }
		const svg = event.currentTarget.querySelector('svg');
		const inverse = svg instanceof SVGSVGElement ? svg.getScreenCTM()?.inverse() : undefined;
		minimapPress.current = inverse ? { x: event.clientX, y: event.clientY, at: minimapFlowPoint(inverse, event.clientX, event.clientY) } : null;
	}
	function finishMinimapPress(event: ReactPointerEvent<HTMLDivElement>) {
		const press = minimapPress.current;
		minimapPress.current = null;
		if (!press || event.button !== 0 || !minimapClick(event.clientX - press.x, event.clientY - press.y)) { return; }
		goToMinimapPoint(press.at);
	}
	function fitConnectionsAndNodes(connectionId?: string) {
		if (!flow) { return; }
		const links = architecture.connections.filter(link => connectionId ? link.id === connectionId : needsConnectionOverlay(link));
		const linkBounds = links.flatMap(link => {
			const source = connectionAnchor(architecture, link.source, 'source', mode); const target = connectionAnchor(architecture, link.target, 'target', mode);
			return source && target ? [connectionPathBounds(link, source.x, source.y, target.x, target.y)] : [];
		});
		if (!linkBounds.length) { void flow.fitView({ padding: canvasFitPadding, maxZoom: 1 }); return; }
		const current = new Map(flow.getNodes().map(node => [node.id, node]));
		const boxes = connectionId ? linkBounds : [...linkBounds, ...[...current.values()].map(node => ({ ...absolutePosition(node, current), width: node.measured?.width ?? (Number(node.style?.width) || 48), height: node.measured?.height ?? (Number(node.style?.height) || 48) }))];
		const box = resizeBounds(boxes);
		if (box) { void flow.fitBounds({ ...box, width: Math.max(1, box.width), height: Math.max(1, box.height) }, { padding: canvasFitPadding }); }
	}
	function run(action: SelectionAction) {
		const ids = expandGroups(architecture, selectedIds);
		if (action === 'saveAsComponent') { onSaveComponent(ids); }
		else if (action === 'makePage') { onMakePage(selectedIds); }
		else if (action === 'saveAsTemplate') { onSaveSelectionAsTemplate?.(ids); }
		else if (action === 'clear') { repeatStep.current = null; onSelectionChange([]); setSelectedConnectionId(''); setDependencyPick(undefined); setCreatingConnection(false); setAdditiveSelection(false); bounds.current?.focus(); }
		else if (action === 'selectAll') { repeatStep.current = null; const folded = hiddenMindIds(architecture.items); onSelectionChange(canvasElements(architecture).filter(item => !folded.has(item.id)).map(item => item.id)); }
		else if (action === 'selectConnected') {
			const connected = connectedElementIds(architecture, ids);
			if (connected.length) { repeatStep.current = null; onSelectionChange(connected); }
		}
		else if (action === 'selectSimilar') {
			const boardKinds = new Set(architecture.items.filter(item => ids.includes(item.id)).map(item => item.kind));
			const resourceKeys = new Set(architecture.resources.filter(item => ids.includes(item.id)).map(item => item.catalogue?.type ?? item.kind));
			const matching = [
				...architecture.items.filter(item => boardKinds.has(item.kind)).map(item => item.id),
				...architecture.resources.filter(item => resourceKeys.has(item.catalogue?.type ?? item.kind)).map(item => item.id),
			];
			if (matching.length) { repeatStep.current = null; onSelectionChange(expandGroups(architecture, matching)); }
		}
		else if (action === 'copy') { copySelection(); }
		else if (action === 'paste') { if (clipboard.current) { insertCopy(clipboard.current); } }
		else if (action === 'duplicate') {
			if (ids.length || selectedConnectionId) {
				const repeat = repeatStep.current && sameSelection(repeatStep.current.ids, ids) ? repeatStep.current : undefined;
				// Drawings are copied beside the original, as in Miro; anything with a resource keeps the small offset so it stays in its container.
				const drawings = architecture.items.filter(item => ids.includes(item.id));
				const beside = drawings.length > 0 && drawings.length === ids.length ? resizeBounds(drawings.map(item => ({ ...item.positions[mode], width: item.width, height: item.height }))) : undefined;
				insertCopy(selectionFragment(architecture, ids, selectedConnectionId ? [selectedConnectionId] : [], mode), repeat?.dx ?? (beside ? Math.round(beside.width) + 24 : 30), repeat?.dy ?? (beside ? 0 : 30), true);
			}
		}
		else if (action === 'copyStyle') {
			if (ids.length !== 1) { return; }
			const item = architecture.items.find(candidate => candidate.id === ids[0]);
			if (!item) { return; }
			const keys: (keyof TextAppearance)[] = ['fontSize', 'bold', 'italic', 'underline', 'textColor', 'fontFamily', 'textAlign', 'verticalAlign', 'fill', 'opacity', 'strokeColor', 'strokeWidth', 'strokeStyle'];
			const patch: Partial<TextAppearance> = {};
			for (const key of keys) { if (item[key] !== undefined) { (patch as Record<string, unknown>)[key] = item[key]; } }
			styleClipboard.current = patch; setHasStyleClipboard(true);
		}
		else if (action === 'pasteStyle') {
			if (!styleClipboard.current || !ids.length) { return; }
			dispatch({ type: 'canvas', command: { kind: 'style', ids, patch: styleClipboard.current } });
		}
		else if (action === 'delete') { repeatStep.current = null; dispatch({ type: 'canvas', command: { kind: 'delete', ids } }); }
		else if (action === 'lock' || action === 'unlock') { dispatch({ type: 'canvas', command: { kind: 'lock', ids, locked: action === 'lock' } }); }
		else if (action === 'layOut') { dispatch({ type: 'canvas', command: { kind: 'layOut', ids } }); }
		else if (action === 'makeRoom') { dispatch({ type: 'canvas', command: { kind: 'makeRoom' } }); }
		else if (action === 'group') { dispatch({ type: 'canvas', command: { kind: 'group', ids, id: crypto.randomUUID() } }); }
		else if (action === 'ungroup') { dispatch({ type: 'canvas', command: { kind: 'ungroup', ids } }); }
		else if (action === 'frameSelection') {
			const frameId = crypto.randomUUID();
			dispatch({ type: 'canvas', command: { kind: 'frameSelection', ids, id: frameId, mode, sizes: nodeSizes() } });
			onSelectionChange([frameId]);
		}
		else if (action === 'fitFrame') {
			if (ids.length === 1) { dispatch({ type: 'canvas', command: { kind: 'fitFrame', id: ids[0], mode, sizes: nodeSizes() } }); }
		}
		else if (action === 'front' || action === 'forward' || action === 'backward' || action === 'back') { dispatch({ type: 'canvas', command: { kind: 'arrange', ids, direction: action } }); }
		else if (action === 'fit') { if (selectedConnectionId) { fitConnectionsAndNodes(selectedConnectionId); } else if (ids.length) { void flow?.fitView({ nodes: ids.map(id => ({ id })), padding: 0.25, maxZoom: 2 }); } }
		else if (action === 'edit' && ids.length === 1 && architecture.items.some(item => item.id === ids[0] && item.card)) { openDoc(ids[0]); }
		else if (action === 'edit') {
			if (ids.length !== 1 || canvasElements(architecture).find(item => item.id === ids[0])?.canvasLocked) { return; }
			if (architecture.resources.some(item => item.id === ids[0])) { onOpenDetails(ids[0]); }
			else { setEditRequest(request => ({ id: ids[0], token: request.token + 1 })); }
		} else if (action.startsWith('align-')) {
			dispatch({ type: 'canvas', command: { kind: 'move', mode, positions: layoutSelection(architecture, ids, mode, action.slice(6) as Alignment, nodeSizes(), undefined) } });
		} else if (action.startsWith('size-')) {
			const value = action.slice(5);
			dispatch({ type: 'canvas', command: value === 'width' || value === 'height' || value === 'size' ? { kind: 'resize', ids, mode, match: value } : { kind: 'resize', ids, mode, scale: Number(value) } });
		}
	}

	function absolutePosition(node:CanvasNode,current:Map<string,CanvasNode>):Position {
		let {x,y}=node.position; let parent=node.parentId; const seen=new Set([node.id]);
		while(parent&&!seen.has(parent)){seen.add(parent);const ancestor=current.get(parent);if(!ancestor){break;}x+=ancestor.position.x;y+=ancestor.position.y;parent=ancestor.parentId;}
		return {x,y};
	}
	/**
	 * React Flow pans by right-drag from the pane only. A filled container covers much of the pane, so it pans too;
	 * a right click that does not move still opens the menu.
	 */
	function panByRightDrag(press: { clientX: number; clientY: number }) {
		if (!flow) { return; }
		const from = flow.getViewport(); let moved = false;
		const move = (event: PointerEvent) => {
			const dx = event.clientX - press.clientX; const dy = event.clientY - press.clientY; moved ||= Math.hypot(dx, dy) > 4;
			if (moved) { autoFit.current = { at: 0 }; void flow.setViewport({ x: from.x + dx, y: from.y + dy, zoom: from.zoom }); }
		};
		const noMenu = (event: Event) => { if (moved) { event.preventDefault(); event.stopPropagation(); } };
		const end = () => {
			window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
			// On Windows the menu event follows the release.
			setTimeout(() => window.removeEventListener('contextmenu', noMenu, true), 50);
		};
		window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('contextmenu', noMenu, true);
	}
	/** What is drawn under a screen point, topmost first. */
	function underScreenPoint(client: { x: number; y: number }): string[] {
		if (!flow) { return []; }
		const current = new Map(nodes.map(node => [node.id, node]));
		const boxes = new Map(nodes.map(node => [node.id, { ...absolutePosition(node, current), width: node.measured?.width ?? (Number(node.style?.width) || 48), height: node.measured?.height ?? (Number(node.style?.height) || 48) }]));
		return elementsAt(architecture, boxes, flow.screenToFlowPosition(client, { snapToGrid: false }));
	}
	/** Selects by click, as the click on a node does: with its group, added to the selection when asked. */
	function pick(id: string, extend: boolean, open: boolean) {
		const group = expandGroups(architecture, [id]);
		if (extend) { onSelectionChange(selectedIds.includes(id) ? selectedIds.filter(entry => !group.includes(entry)) : [...new Set([...selectedIds, ...group])]); return; }
		onSelectionChange(group); if (open && group.length === 1 && architecture.resources.some(item => item.id === id)) { onOpen(id); }
	}
	function containerAt(point:Position, movingId?:string) {
		const excluded=new Set(movingId?[movingId,...visualDescendants(architecture,movingId).map(item=>item.id)]:[]);
		return architecture.resources.filter(item=>isResourceContainer(item)&&!excluded.has(item.id)).filter(item=>{const pos=resourcePosition(item.id);const size=isIconContainer(item,mode)?closedExtent(architecture,item):{x:0,y:0,...resourceDimensions(architecture,item,mode)};return point.x>=pos.x+size.x&&point.y>=pos.y+size.y&&point.x<=pos.x+size.x+size.width&&point.y<=pos.y+size.y+size.height;}).sort((a,b)=>visualAncestors(architecture,b).length-visualAncestors(architecture,a).length)[0];
	}
	function placementAt(node:CanvasNode,client:{clientX:number;clientY:number}) {
		if(node.type!=='resource'||!flow){return undefined;}
		const excluded=new Set([node.id,...visualDescendants(architecture,node.id).map(item=>item.id)]);
		// Hit-test current rendered bounds: opening a panel or a viewport move can change
		// screen geometry during a drag. The domain model still validates the candidate.
		// One DOM query per drag step rather than one per container.
		const rendered=new Map<string,HTMLElement>();bounds.current?.querySelectorAll<HTMLElement>('.react-flow__node[data-id]').forEach(element=>rendered.set(element.dataset.id!,element));
		const target=architecture.resources.filter(item=>isResourceContainer(item)&&!excluded.has(item.id)).filter(item=>{
			const rectangle=rendered.get(item.id)?.getBoundingClientRect();
			const near=isIconContainer(item,mode)?12:0;
			return rectangle&&client.clientX>=rectangle.left-near&&client.clientX<=rectangle.right+near&&client.clientY>=rectangle.top-near&&client.clientY<=rectangle.bottom+near;
		}).sort((a,b)=>visualAncestors(architecture,b).length-visualAncestors(architecture,a).length)[0];
		const resource=architecture.resources.find(item=>item.id===node.id)??node.data.resource;
		const into=containerAfterDrag(architecture,resource,target?.id);const from=visualAncestors(architecture,resource)[0];
		// Referenced from outside its container: moving it about must not drop the reference.
		if(!into&&resource.parentId&&resource.visualParentId===null){return undefined;}
		const placement=visualResourcePlacement(architecture,resource,into);const leaves=!into&&from?from.id:undefined;
		const reason=!placement.ok?placement.reason:from&&into===from.id?'Stays in '+(resourceTitle(from, architecture)):leaves?'Leaves '+(resourceTitle(from!, architecture)):placement.reason;
		return {...placement,reason,target:into,leaves,visualParentId:into??null};
	}
	function commitDrag(moved: CanvasNode[], event?:{clientX:number;clientY:number;altKey?:boolean;ctrlKey?:boolean;metaKey?:boolean}) {
		const altClone = altCloneDrag.current || !!event?.altKey;
		altCloneDrag.current = false;
		if (mode !== 'visual') { setNodes(displayNodes); return; }
		const current = new Map((flow?.getNodes() ?? nodes).map(node => [node.id, node]));
		moved.forEach(node => current.set(node.id, node));
		if (guides) { guidedNodes([...current.values()], moved.map(node=>node.id)).nodes.forEach(node=>current.set(node.id,node)); }
		const straight = shiftHeld() && !!dragFrom.current && !mindStart.current;
		if (straight) { straighten([...current.values()], moved.map(node => node.id)).forEach(node => current.set(node.id, node)); }
		dragFrom.current = undefined;
		setGuideLines([]); mindStart.current = undefined; setMindDrag(undefined);
		const positions = Object.fromEntries(moved.map(node => [node.id, absolutePosition(current.get(node.id)!, current)]));
		setDropFeedback(undefined);
		if (!altClone && moved.length && dropMindBranch(moved, positions, !!(event?.ctrlKey || event?.metaKey))) { return; }
		const boardAt = !altClone && event && moved.length && moved.every(node => architecture.items.some(item => item.id === node.id && item.kind === 'note')) ? document.elementsFromPoint(event.clientX, event.clientY).find(element => element.closest('.kanban-column'))?.closest<HTMLElement>('.kanban-column') : undefined;
		const board = boardAt?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
		if (board && !architecture.items.find(item => item.id === board)?.canvasLocked) {
			dispatch({ type: 'canvas', command: { kind: 'kanbanTake', id: board, notes: moved.map(node => node.id), column: boardAt!.dataset.column! } }); onSelectionChange([board]); return;
		}
		if (altClone && moved.length > 0) {
			const lead = moved[0];
			const original = canvasElements(architecture).find(item => item.id === lead.id);
			const nextPos = positions[lead.id];
			if (original && nextPos) {
				const dx = Math.round((nextPos.x - original.positions[mode].x) * 10) / 10;
				const dy = Math.round((nextPos.y - original.positions[mode].y) * 10) / 10;
				setNodes(displayNodes);
				if (Math.hypot(dx, dy) >= 2) {
					const fragment = selectionFragment(architecture, moved.map(node => node.id), [], mode);
					const idMap = Object.fromEntries([...canvasElements(fragment), ...(fragment.groups ?? []), ...fragment.connections].map(item => [item.id, crypto.randomUUID()]));
					dispatch({ type: 'canvas', command: { kind: 'duplicate', fragment, idMap, offset: dx, offsetY: dy } });
					const newIds = canvasElements(fragment).map(item => idMap[item.id]);
					onSelectionChange(newIds);
					repeatStep.current = { ids: newIds, dx, dy };
				}
				return;
			}
		}
		if (repeatStep.current && moved.length > 0 && sameSelection(repeatStep.current.ids, moved.map(node => node.id))) {
			const lead = moved[0];
			const original = canvasElements(architecture).find(item => item.id === lead.id);
			const nextPos = positions[lead.id];
			if (original && nextPos) {
				repeatStep.current = { ids: repeatStep.current.ids, dx: repeatStep.current.dx + Math.round((nextPos.x - original.positions[mode].x) * 10) / 10, dy: repeatStep.current.dy + Math.round((nextPos.y - original.positions[mode].y) * 10) / 10 };
			}
		}
		// On a straight line the element is not under the pointer, so its own middle decides where it lands.
		const lead = moved.length === 1 ? current.get(moved[0].id) : undefined; const at = lead && straight ? absolutePosition(lead, current) : undefined;
		const middle = at && flow?.flowToScreenPosition({ x: at.x + (lead!.measured?.width ?? 48) / 2, y: at.y + (lead!.measured?.height ?? 48) / 2 });
		const placement=moved.length===1&&event?placementAt(moved[0],middle?{clientX:middle.x,clientY:middle.y}:event):undefined;
		if(placement&&!placement.ok){setNodes(displayNodes);setDropFeedback(placement);return;}
		if(placement){dispatch({type:'placeResource',id:moved[0].id,parentId:placement.parentId,visualParentId:placement.visualParentId,mode,positions});}
		else{dispatch({ type: 'canvas', command: { kind: 'move', mode, positions } });}
	}

	function handleKeys(event: ReactKeyboardEvent<HTMLElement>) {
		const target = event.target as HTMLElement;
		const mod = event.ctrlKey || event.metaKey; const key = event.key.toLowerCase(); let action: SelectionAction | undefined;
		if (target.closest('input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]')) { return; }
		// Escape leaves pen mode even while focus is still on the Pen button.
		if ((pen || lineTool) && key === 'escape') { event.preventDefault(); event.stopPropagation(); setPen(false); return; }
		if (!mod && target.closest('button, summary')) { return; }
		const edgeId = target.closest<SVGElement>('.react-flow__edge')?.dataset.id;
		const dependency = [...dependencies, ...relationships].find(item=>item.id===edgeId);
		if(dependency){if(key==='enter'||key===' '){event.preventDefault();onOpen(dependency.target);}else if(key==='delete'||key==='backspace'){event.preventDefault();}return;}
		if (edgeId && (key === 'enter' || key === ' ')) {
			event.preventDefault(); event.stopPropagation(); setCreatingConnection(false); onSelectionChange([]); setSelectedConnectionId(edgeId);
			// Opened from the keyboard: move focus into the connection tools so Tab continues there.
			requestAnimationFrame(() => requestAnimationFrame(() => bounds.current?.querySelector<HTMLElement>('.connection-tools input, .connection-tools select, .connection-tools button')?.focus()));
			return;
		}
		if ((edgeId || selectedConnectionId) && (key === 'delete' || key === 'backspace')) {
			event.preventDefault(); event.stopPropagation(); dispatch({ type: 'deleteConnection', id: edgeId ?? selectedConnectionId }); setSelectedConnectionId(''); return;
		}
		if (event.altKey && key === 'f10') {
			// Standard toolbar shortcut: move focus into the selection toolbar.
			const first = bounds.current?.querySelector<HTMLElement>('.selection-controls button, .selection-controls select');
			if (first) { event.preventDefault(); event.stopPropagation(); first.focus(); }
			return;
		}
		const mindNode = mode === 'visual' && selectedIds.length === 1 ? architecture.items.find(item => item.id === selectedIds[0] && item.mind && !item.canvasLocked) : undefined;
		if (mod) {
			if (key === 'a') { action = 'selectAll'; } else if (key === 'c') { action = event.altKey ? 'copyStyle' : 'copy'; } else if (key === 'v') {
				if (event.altKey) { action = 'pasteStyle'; }
				else if (clipboard.current) { action = 'paste'; }
				// When no internal canvas copy is buffered, let native onPaste turn external text lines into Miro sticky notes!
			}
			else if (key === '0') { event.preventDefault(); event.stopPropagation(); autoFit.current = { at: 0 }; void flow?.zoomTo(1, { duration: 180 }); return; }
			else if (event.code === 'BracketRight' || event.code === 'BracketLeft' || key === ']' || key === '[') { const up = event.code === 'BracketRight' || key === ']'; action = event.shiftKey ? up ? 'front' : 'back' : up ? 'forward' : 'backward'; }
			else if (key === 'd') { action = 'duplicate'; } else if (key === 'g') { action = event.shiftKey ? 'ungroup' : 'group'; }
			else if (key === 'f' && event.altKey) { action = 'frameSelection'; }
			else if (key === 'f' && !event.altKey) {
				event.preventDefault(); event.stopPropagation();
				setFindOpen(true);
				requestAnimationFrame(() => findInput.current?.focus());
				return;
			}
			else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key) && mode === 'visual' && selectedIds.length === 1) {
				const source = architecture.items.find(item => item.id === selectedIds[0] && !item.canvasLocked && (item.kind === 'note' || item.kind === 'shape' || item.kind === 'text'));
				if (source) {
					event.preventDefault(); event.stopPropagation();
					spawnConnected(source, key === 'arrowright' ? 'right' : key === 'arrowleft' ? 'left' : key === 'arrowdown' ? 'down' : 'up');
					return;
				}
			}
			else if (key === 'l') { action = canvasElements(architecture).some(item => selectedIds.includes(item.id) && item.canvasLocked) ? 'unlock' : 'lock'; }
		} else if (mindNode && (key === 'tab' || key === 'enter' || key === 'f2' || key.startsWith('arrow'))) {
			event.preventDefault(); event.stopPropagation();
			if (key === 'f2') { run('edit'); return; }
			if (key === 'enter' || (key === 'tab' && !event.shiftKey)) { onMindAdd(mindNode.id, key === 'tab' ? 'child' : event.shiftKey ? 'before' : 'sibling'); return; }
			if (event.altKey && key.startsWith('arrow')) {
				// Along the row of its neighbours: up and down, or left and right in a map that grows down.
				const down = new MindIndex(architecture.items).root(mindNode.id)?.mind?.layout === 'down'; const back = down ? 'arrowleft' : 'arrowup';
				if (key === back || key === (down ? 'arrowright' : 'arrowdown')) { dispatch({ type: 'canvas', command: { kind: 'mind', edit: { op: 'step', id: mindNode.id, by: key === back ? -1 : 1 } } }); }
				return;
			}
			const next = key === 'tab' ? mindNode.mind!.parent : mindNeighbour(architecture.items, mindNode.id, key.slice(5) as 'left' | 'right' | 'up' | 'down');
			if (next) { onSelectionChange([next]); reveal(next); }
			return;
		} else if (key === 'tab' && mode === 'visual' && selectedIds.length === 1) {
			const note = architecture.items.find(item => item.id === selectedIds[0] && item.kind === 'note' && !item.canvasLocked);
			if (note) {
				// Miro rapid sticky-note cluster authoring: Tab adds a matching note to the right, Shift+Tab below.
				event.preventDefault(); event.stopPropagation();
				const nextId = crypto.randomUUID();
				const { x, y } = note.positions[mode];
				const pos = freeDrawingSpot(architecture.items, event.shiftKey ? { x, y: y + note.height + 24 } : { x: x + note.width + 24, y }, note, event.shiftKey ? 'x' : 'y', mode);
				dispatch({ type: 'addItem', item: { ...note, id: nextId, text: '', positions: { visual: pos, technical: pos }, members: [], canvasLocked: false } });
				onSelectionChange([nextId]);
				return;
			}
		} else if (key === 'delete' || key === 'backspace') { action = 'delete'; }
		else if ((key === 'pageup' || key === 'pagedown') && frames.length > 0) {
			event.preventDefault(); event.stopPropagation(); stepFrame(key === 'pagedown' ? 1 : -1); return;
		}
		else if (key === 'enter') { action = 'edit'; } else if (key === 'f') { action = 'fit'; }
		else if (key === 'escape') { action = 'clear'; }
		else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key) && selectedIds.length) {
			const step = event.shiftKey ? 10 : 1; const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0; const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
			const ids = expandGroups(architecture, selectedIds);
			const positions = Object.fromEntries(canvasElements(architecture).filter(item => ids.includes(item.id)).map(item => [item.id, { x: item.positions[mode].x + dx, y: item.positions[mode].y + dy }]));
			if (repeatStep.current && sameSelection(repeatStep.current.ids, ids)) { repeatStep.current = { ids: repeatStep.current.ids, dx: repeatStep.current.dx + dx, dy: repeatStep.current.dy + dy }; }
			event.preventDefault(); event.stopPropagation(); dispatch({ type: 'canvas', command: { kind: 'move', mode, positions } }); return;
		} else if (key === 'm' && mode === 'visual') { addMindMap(mindTemplates[0]); } else if (key === 'v') { setHand(false); setPen(false); } else if (key === 'h') { setPen(false); setHand(true); } else if (key === 'p') { setHand(false); setPen(value => !value); }
		else if ((event.key === '[' || event.key === ']') && selectedIds.length) {
			// Turn selected drawings by 15° (Shift: 1°). Resources and frames stay upright.
			const step = (event.shiftKey ? 1 : 15) * (event.key === ']' ? 1 : -1);
			event.preventDefault(); event.stopPropagation(); dispatch({ type: 'canvas', command: { kind: 'rotate', ids: selectedIds, by: step } }); return;
		}
		else if (event.shiftKey && event.code === 'Digit1') { event.preventDefault(); event.stopPropagation(); autoFit.current = { at: 0 }; fitConnectionsAndNodes(); return; }
		else if (event.shiftKey && event.code === 'Digit2') { action = 'fit'; }
		else if (event.shiftKey && event.code === 'Digit0') { event.preventDefault(); event.stopPropagation(); autoFit.current = { at: 0 }; void flow?.zoomTo(1, { duration: 180 }); return; }
		else if (event.key === '+' || event.key === '=') { event.preventDefault(); event.stopPropagation(); autoFit.current = { at: 0 }; void flow?.zoomIn({ duration: 140 }); return; }
		else if (event.key === '-') { event.preventDefault(); event.stopPropagation(); autoFit.current = { at: 0 }; void flow?.zoomOut({ duration: 140 }); return; }
		else if (key === 'r' && !event.shiftKey && !event.altKey) { createItem('shape', 'rectangle'); }
		else if (key === 'o' && !event.shiftKey && !event.altKey) { createItem('shape', 'ellipse'); }
		else if (key === 'd' && !event.shiftKey && !event.altKey) { createItem('shape', 'diamond'); }
		else if (key === 'l' && !event.shiftKey && !event.altKey && mode === 'visual') { setSelectedConnectionId(''); setConnectionSourceId(selectedId); onSelect(''); setCreatingConnection(value => !value); }
		else if (key === 't') { createItem('text'); } else if (key === 'n') { createItem('note'); }
		else if (event.key === '/' && mode === 'visual') { event.preventDefault(); event.stopPropagation(); openQuickAdd(lastPointer.current); return; }
		if (action) { event.preventDefault(); event.stopPropagation(); run(action); }
	}

	const addAt = (kind: BoardItem['kind'], shape?: ShapeId) => {
		const point = contextPoint.current; if (!flow || !point) { return; }
		editNew(onAddItem(kind, flow.screenToFlowPosition(point), undefined, shape), kind);
	};
	const addHere: CanvasAddChoice[] = mode !== 'visual' ? [] : [
		{ id: 'quick', label: 'Resource or drawing…', shortcut: '/', icon: Plus, run: () => openQuickAdd(contextPoint.current) },
		{ id: 'note', label: 'Sticky note', shortcut: 'N', icon: StickyNote, run: () => addAt('note') },
		{ id: 'text', label: 'Text', shortcut: 'T', icon: Type, run: () => addAt('text') },
		{ id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square, run: () => addAt('shape', 'rectangle') },
		{ id: 'frame', label: 'Frame', icon: Frame, run: () => addAt('frame') },
	];
	// Miro-style "+" handles on every side of one selected note, shape or text box.
	const copyHandles = mode === 'visual' && !hand && !pen && !creatingConnection && selectedIds.length === 1 && architecture.items.some(item => item.id === selectedIds[0] && !item.canvasLocked && !item.rotation && !item.table && (item.kind === 'note' || item.kind === 'shape' || item.kind === 'text'));
	// The <main> must stay the direct child of the menu: its right-click handler goes to that child.
	return (
		<DrawingPins.Provider value={pins}><CanvasActionMenu addHere={addHere} under={underPointer} onPick={id => { setSelectedConnectionId(''); pick(id, false, false); }} architecture={architecture} ids={selectedIds} hasClipboard={hasClipboard} hasStyleClipboard={hasStyleClipboard} canSaveTemplate={!!onSaveSelectionAsTemplate} run={run} container={bounds.current} readOnly={false}>
		<main ref={bounds} tabIndex={0} className="canvas" aria-label="Visual design canvas" data-doc-icons={view.docIcons ? undefined : 'off'} data-counters={view.counters ? undefined : 'off'} onKeyDownCapture={event => {
			if (!presenting) { handleKeys(event); return; }
			const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[event.key];
			if ((event.key === 'Enter' || event.key === ' ') && (event.target as Element).closest('button')) { return; }
			event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onStopPresenting(); } else if (by) { event.preventDefault(); step(by); }
		}}
			onPointerUpCapture={event => {
				// Right-drag pans, so React Flow swallows the pane's contextmenu event. A right click
				// that did not move opens the canvas menu here instead (Add here, Paste, Select all).
				const start = rightPress.current; rightPress.current = undefined;
				if (event.button !== 2 || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) { return; }
				const surface = bounds.current; const { clientX, clientY } = event;
				setTimeout(() => surface?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 })), 0);
			}}
			onPointerDownCapture={event => {
				// React Flow starts an area selection for any Shift press, also on an element. It skips what is marked `nokey`, so
				// Shift can move and resize the element. Only for this press: a lasting mark also hides Shift from its key tracking.
				const pressed = event.shiftKey && event.button === 0 ? (event.target as Element).closest?.('.react-flow__node, .react-flow__nodesselection') : undefined;
				if (pressed) { pressed.classList.add('nokey'); queueMicrotask(() => pressed.classList.remove('nokey')); }
				if (event.button === 2 && (event.target as Element).closest?.('.container-border-hit.is-filled')) { panByRightDrag(event); }
				rightPress.current = event.button === 2 && (event.target as Element).classList?.contains('react-flow__pane') ? { x: event.clientX, y: event.clientY } : undefined;
				// The canvas handles touch gestures directly and may suppress the click used for dismissal.
				marqueeOrigin.current = event.isPrimary && event.button === 0 ? flow?.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false }) : undefined;
				if (viewOpen && event.pointerType === 'touch' && event.target instanceof Element && event.target.closest('.react-flow')) {
					viewDismissedByTouch.current = true;
					setViewOpen(false);
				}
			}}
			onDoubleClick={event => {
				// Double-click on empty canvas opens Quick add there (instead of zooming in).
				if (mode !== 'visual' || pen || hand || !(event.target instanceof Element) || !event.target.closest('.react-flow__pane, .container-border-hit.is-filled') || event.target.closest('.react-flow__node') && !event.target.closest('.container-border-hit.is-filled')) { return; }
				openQuickAdd({ x: event.clientX, y: event.clientY });
			}}
			onPaste={event => {
				const target = event.target as HTMLElement;
				if (mode !== 'visual' || target.closest('input, textarea, select, [contenteditable="true"]')) { return; }
				const text = event.clipboardData?.getData('text/plain');
				const rectangle = bounds.current?.getBoundingClientRect();
				if (!text?.trim() || !flow || !rectangle) { return; }
				const origin = flow.screenToFlowPosition({ x: rectangle.x + rectangle.width / 2, y: rectangle.y + rectangle.height / 2 });
				if (onPlaceDrawing(text, origin)) { event.preventDefault(); return; }
				const node = selectedIds.length === 1 ? architecture.items.find(item => item.id === selectedIds[0] && item.mind) : undefined;
				if (node) {
					event.preventDefault(); const lines = outlineFromText(text, () => crypto.randomUUID());
					dispatch({ type: 'canvas', command: { kind: 'mind', edit: { op: 'outline', to: node.id, lines } } }); return;
				}
				const created = stickyClusterFromText(text, origin, () => crypto.randomUUID());
				if (!created.length) { return; }
				event.preventDefault();
				dispatch({ type: 'canvas', command: { kind: 'addItems', items: created } });
				onSelectionChange(created.map(item => item.id));
			}}
			onContextMenuCapture={event => {
				const node = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node');
				// Right-click on empty canvas: the menu offers things to add at that point (Miro).
				contextPoint.current = { x: event.clientX, y: event.clientY };
				const under = mode === 'visual' ? underScreenPoint(contextPoint.current) : []; setUnderPointer(under);
				if (!node && (event.target === bounds.current || (event.target as Element).classList?.contains('react-flow__pane')) && selectedIds.length && !under.some(id => selectedIds.includes(id))) { onSelectionChange([]); }
				if (node?.dataset.id && !selectedIds.includes(node.dataset.id)) { onSelectionChange(expandGroups(architecture, [node.dataset.id])); }
			}}
			onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
			onDrop={event => {
				event.preventDefault(); if (mode !== 'visual') { onAddProblem?.('Switch to Architecture to add blocks.'); return; }
    const file = [...event.dataTransfer.files].find(entry => entry.type === 'image/svg+xml' || /\.(?:svg|drawio|dio|html?|sql|dbml|mmd)$/i.test(entry.name));
    if (file && flow) { const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }); void file.text().then(text => onPlaceDrawing(text, point)); return; }
    const ready = event.dataTransfer.getData('application/x-cloudforge-ready');
    if (ready && ready.length < 80 && flow) { onAddReady(ready, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })); return; }
    const template = mindTemplates.find(candidate => candidate.id === event.dataTransfer.getData('application/x-cloudforge-mind'));
    if (template && flow) { addMindMap(template, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })); return; }
    const shape = shapeDefinitions.find(candidate => candidate.id === event.dataTransfer.getData('application/x-cloudforge-shape'));
    if (shape && flow) { onAddItem('shape', flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), shape.label, shape.id); return; }
    const component = event.dataTransfer.getData('application/x-cloudforge-component');
    if (component && flow) { onPlaceComponent(component, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })); return; }
    const libraryIcon = event.dataTransfer.getData('application/x-cloudforge-icon');
    if (libraryIcon && libraryIcon.length < 512 && flow) {
     try { const data = JSON.parse(libraryIcon); const path = typeof data.slug === 'string' ? libraryIconPath(data.slug) : ''; if (isLibraryIconPath(path)) { onAddItem('icon', flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), typeof data.title === 'string' ? data.title.slice(0, 120) : '', undefined, path); } } catch { /* Foreign payload. */ }
     return;
    }
				const catalogue = event.dataTransfer.getData('application/x-cloudforge-catalogue');
    if (catalogue && catalogue.length < 512 && flow) {
     try { const data=JSON.parse(catalogue); if(typeof data.type === 'string' && Object.hasOwn(providerNames,data.provider)) { const point=flow.screenToFlowPosition({x:event.clientX,y:event.clientY}); onAddCatalogue(data.type,data.provider,point,containerAt(point)?.id); } } catch { /* Foreign payload. */ }
     return;
    }
    const value = event.dataTransfer.getData('application/x-cloudforge-resource');
				if (!flow || !value || value.length > 256) { return; }
				try {
					const data = JSON.parse(value);
					if (Object.hasOwn(resourceTypes, data.kind) && Object.hasOwn(providerNames, data.provider)) {
						const point=flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }); onAddResource(data.kind, data.provider, point, containerAt(point)?.id);
					}
				} catch { /* Ignore foreign drag payloads. */ }
			}}>
			<div className="canvas-tools" role="toolbar" aria-label={mode === 'visual' ? 'Canvas creation tools' : 'Graph navigation tools'}>
				<button aria-label="Select tool" title="Select tool" aria-pressed={!hand && !pen && !lineTool} onClick={() => { setHand(false); setPen(false); }}><MousePointer2 /></button>
				<button aria-label="Pan tool" title="Pan tool (hold Space)" aria-pressed={hand} onClick={() => { setPen(false); setHand(true); }}><Hand /></button>
				<button aria-label="Extend selection" title="Select multiple elements (Ctrl / Cmd + click)" aria-pressed={additiveSelection} onClick={() => { setHand(false); setAdditiveSelection(value => !value); }}><SquareDashedMousePointer /></button>
				{mode === 'visual' && <>
				<span className="tool-divider" />
				<button aria-label="Add text" title="Add text" onClick={() => createItem('text')}><Type /></button>
				<div className="pen-tool"><button aria-label="Draw freehand" title="Pen (P) · draw freehand, Escape to stop" aria-pressed={pen} onClick={() => { setHand(false); setPen(value => !value); }}><PenLine /></button>{pen && <PenOptions pen={penSettings} onChange={onPenSettings}/>}</div>
				<button aria-label="Add sticky note" title="Add sticky note" onClick={() => createItem('note')}><StickyNote /></button>
				<ShapeMenu active={lineTool} onLine={tool => { setHand(false); setCreatingConnection(false); onSelectionChange([]); setSelectedConnectionId(''); setPenOn(false); setLineTool(tool); }} onShape={shape => createItem('shape', shape)} onMore={onOpenShapes}/>
				<MindMapMenu onAdd={template => addMindMap(template)} onDiagrams={onDiagrams}/>
				<button aria-label="Add frame" title="Add frame" onClick={() => createItem('frame')}><Frame /></button>
				<button aria-label="Add presentation slide" title="Add a presentation slide (16:9). Export ▸ PowerPoint turns each one into a slide" onClick={createSlide}><Presentation /></button>
				<button aria-label="Templates" title="Templates · cloud patterns and documents" onClick={onOpenPatterns}><LayoutTemplate /></button>
				<button aria-label="Add documentation card" title="Add a Markdown note card" onClick={() => onAddReady('card:note')}><NotebookPen /></button>
				<button aria-label="Components" title="Components · this project’s saved selections" onClick={onOpenComponents}><ComponentIcon /></button>
				<button aria-label="Quick add" title="Quick add a resource or drawing (/ or double-click the canvas)" aria-expanded={!!quickAdd} onClick={() => openQuickAdd()}><Plus /></button>
				<button aria-label="Connect elements" title="Connect elements" aria-expanded={creatingConnection} onClick={() => { setSelectedConnectionId(''); if (!creatingConnection) { setConnectionSourceId(selectedId); onSelect(''); } setCreatingConnection(value => !value); }}><Cable /></button>
				<span className="tool-divider" />
				<button aria-label="Undo" title="Undo (Ctrl / Cmd + Z)" disabled={!canUndo} onClick={() => editArchitecture({ type: 'undo' })}><Undo2 /></button>
				<button aria-label="Redo" title="Redo (Ctrl / Cmd + Y)" disabled={!canRedo} onClick={() => editArchitecture({ type: 'redo' })}><Redo2 /></button>
				</>}
			</div>
			<ReactFlow<CanvasNode, DesignEdgeType>
				key={mode} defaultViewport={viewports.current[mode]} fitView={!viewports.current[mode]} fitViewOptions={{padding:canvasFitPadding,maxZoom:1}}
				forceColorMode={theme}
				zIndexMode="manual"
				nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
				onInit={instance => { setFlow(instance); setZoom(instance.getZoom()); onInit(instance); if(!viewports.current[mode]){autoFit.current={mode,at:performance.now()};requestAnimationFrame(()=>{if(autoFit.current.mode!==mode){return;}void instance.fitView({padding:canvasFitPadding,maxZoom:1}).then(()=>{viewports.current[mode]=instance.getViewport();setZoom(instance.getZoom());});});} }}
				onMoveStart={event => { if (event) { autoFit.current = { at: 0 }; } }}
				onConnect={connection => {
					// Default sides keep the compact form; any other side (top, bottom, a reversed side) is stored on the endpoint.
					const from = connection.sourceHandle ?? 'output'; const to = connection.targetHandle ?? 'input';
					if (from === 'output' && to === 'input') { dispatch({ type: 'connect', source: connection.source, target: connection.target }); return; }
					dispatch({ type: 'connectEndpoints', id: crypto.randomUUID(), source: elementEndpoint(connection.source, from as EndpointPort), target: elementEndpoint(connection.target, to as EndpointPort) });
				}}
				connectionMode={ConnectionMode.Loose}
				onConnectEnd={(event, state) => {
					// A connector released on empty canvas offers to create the element it points at.
					const client = 'changedTouches' in event ? event.changedTouches[0] : event; const area = bounds.current?.getBoundingClientRect();
					const rawPort = state.fromHandle?.id;
					const sourcePort = rawPort && endpointPorts.includes(rawPort as EndpointPort) && rawPort !== 'output' ? rawPort as EndpointPort : undefined;
					// Holding Ctrl / Cmd drops a free end where the pointer is, even over another element (no snapping).
					if (freeDrop.current && mode === 'visual' && state.fromNode && state.fromHandle?.type === 'source' && flow && client) {
						const id = crypto.randomUUID(); dispatch({ type: 'connectEndpoints', id, source: elementEndpoint(state.fromNode.id, sourcePort), target: pointEndpoint(flow.screenToFlowPosition({ x: client.clientX, y: client.clientY })) });
						onSelectionChange([]); setSelectedConnectionId(id); setShowConnections(true); return;
					}
					if (mode !== 'visual' || state.isValid || state.toNode || !state.fromNode || state.fromHandle?.type !== 'source' || !flow || !area || !(client && (event.target as Element | null)?.closest?.('.react-flow__pane, .container-border-hit.is-filled'))) { return; }
					// Released on the middle of an element, away from its dots: connect to that element. A container counts by its heading only, a frame is canvas.
					const hit = event.target as Element; const over = hit.closest<HTMLElement>('.react-flow__node');
					const inFrame = architecture.items.some(item => item.id === over?.dataset.id && item.kind === 'frame');
					if (over?.dataset.id && !inFrame && (!over.querySelector('.resource-container') || hit.closest('.resource-container-heading'))) {
						const target = over.dataset.id;
						if (canConnect(architecture, state.fromNode.id, target)) {
							dispatch(sourcePort ? { type: 'connectEndpoints', id: crypto.randomUUID(), source: elementEndpoint(state.fromNode.id, sourcePort), target: elementEndpoint(target) } : { type: 'connect', source: state.fromNode.id, target });
						}
						return;
					}
					setConnectorDrop({ source: state.fromNode.id, sourcePort, point: flow.screenToFlowPosition({ x: client.clientX, y: client.clientY }), left: Math.min(client.clientX - area.left + 8, area.width - 196), top: Math.min(client.clientY - area.top - 12, area.height - 236) });
				}}
				isValidConnection={connection => mode === 'visual' && !freeDrop.current && canConnect(architecture, connection.source, connection.target)}
				minZoom={0.1} maxZoom={20}
				onSelectionStart={() => { marqueeActive.current = true; }}
				onSelectionEnd={event => {
					marqueeActive.current = false;
					const start = marqueeOrigin.current && flow?.flowToScreenPosition(marqueeOrigin.current);
					const end = { x: event.clientX, y: event.clientY };
					const containers: string[] = [];
					if (start && bounds.current) {
						for (const outline of bounds.current.querySelectorAll('.container-border-hit')) {
							const node = outline.closest<HTMLElement>('.react-flow__node');
							const header = node?.querySelector('.resource-container-heading, .frame-label');
							if (node?.dataset.id && marqueeHitsContainer(start, end, outline.getBoundingClientRect(), header?.getBoundingClientRect())) {
								containers.push(node.dataset.id);
							}
						}
					}
					requestAnimationFrame(() => onSelectionChange(expandGroups(architecture, [...(flow?.getNodes() ?? []).filter(node => node.selected && !isCanvasContainer(node)).map(node => node.id), ...containers])));
				}}
				onNodeClick={(event, node) => {
					autoFit.current = { at: 0 };
					if (!creatingConnection) {
						setSelectedConnectionId('');
						const extend = additiveSelection || event.ctrlKey || event.metaKey || event.shiftKey;
						// Alt+click goes one deeper each time, to reach what another element covers.
						const beneath = event.altKey && !extend ? nextBeneath(underScreenPoint({ x: event.clientX, y: event.clientY }), selectedIds[0]) : undefined;
						pick(beneath ?? node.id, extend, true);
					}
				}}
				onPaneClick={event => {
					setSelectedConnectionId(''); setDependencyPick(undefined);
					// Clicking inside a container or frame selects it, whether it has a colour or not.
					const under = mode === 'visual' && !hand && !creatingConnection ? underScreenPoint({ x: event.clientX, y: event.clientY }) : [];
					const extend = additiveSelection || event.ctrlKey || event.metaKey || event.shiftKey;
					const box = event.altKey && !extend ? nextBeneath(under, selectedIds[0]) : boxAt(architecture, under);
					if (box) { pick(box, extend, true); } else if (!extend) { onSelect(''); }
				}}
				onEdgeClick={(event, edge) => { setCreatingConnection(false); if(edge.data?.dependency){
					// A dependency line is selected for its appearance tools; Enter or the tools open its target.
					const area = bounds.current?.getBoundingClientRect(); if (!area) { return; }
					setSelectedConnectionId(''); setDependencyPick({ id: edge.id, left: Math.max(12, Math.min(event.clientX - area.left + 12, area.width - 372)), top: Math.max(12, Math.min(event.clientY - area.top + 12, area.height - 236)) });
				}else{setDependencyPick(undefined); setSelectedConnectionId(edge.id); onSelect('');} }}
				onNodeDoubleClick={(_, node) => { if (node.type === 'resource') { onOpenDetails(node.id); } }}
				onNodeDragStart={(event, node, moved) => { autoFit.current = { at: 0 }; dragFrom.current = new Map(nodes.map(item => [item.id, item.position])); altCloneDrag.current = 'altKey' in event && !!event.altKey; onSelectionChange(expandGroups(architecture, (moved.length ? moved : [node]).map(item=>item.id)));
					const index = new MindIndex(architecture.items); const own = new Set(moved.map(item => item.id));
					mindStart.current = index.byId.has(node.id) && !altCloneDrag.current ? { id: node.id, from: { ...node.position }, below: new Map(index.descendants(node.id).filter(item => !own.has(item.id)).map(item => [item.id, item.positions[mode]])) } : undefined; }}
				onNodeDrag={(event,node,moved)=>{
					const branch = mindStart.current;
					if (branch && branch.id === node.id) {
						// What hangs from a node travels with it, and a line shows where it would land.
						const dx = node.position.x - branch.from.x; const dy = node.position.y - branch.from.y; const item = architecture.items.find(entry => entry.id === node.id);
						if (branch.below.size) { setNodes(current => current.map(entry => { const from = branch.below.get(entry.id); return from ? { ...entry, position: { x: from.x + dx, y: from.y + dy } } : entry; })); }
						const drop = item && !event.ctrlKey && !event.metaKey ? mindDrop(architecture.items, node.id, { ...node.position, width: item.width, height: item.height }) : undefined;
						setMindDrag(now => now?.id === node.id && now.drop?.to === drop?.to ? now : { id: node.id, drop });
					}
					if(!altCloneDrag.current&&moved.length<=1&&'clientX' in event){const next=placementAt(node,event);setDropFeedback(current=>current&&next&&current.target===next.target&&current.leaves===next.leaves&&current.ok===next.ok&&current.reason===next.reason?current:next);}}}
				onNodeDragStop={(event, node, moved) => commitDrag(moved.length ? moved : [node], 'clientX' in event ? event : undefined)}
				onSelectionDragStart={event => { dragFrom.current = new Map(nodes.map(item => [item.id, item.position])); altCloneDrag.current = 'altKey' in event && !!event.altKey; }}
				onSelectionDragStop={(event, moved) => commitDrag(moved,'clientX' in event?event:undefined)}
				onMoveEnd={(_, next) => { viewports.current[mode] = next; setZoom(next.zoom); onViewMoved?.(); }}
				onViewportChange={next => { setZoom(next.zoom); }}
				panOnDrag={hand ? true : [1, 2]} panActivationKeyCode="Space"
				nodesDraggable={mode === 'visual' && !hand} nodesConnectable={mode === 'visual'} selectionOnDrag={!hand} selectionMode={SelectionMode.Partial}
				elevateNodesOnSelect={false}
				multiSelectionKeyCode={multiSelectKeys} selectionKeyCode="Shift"
				deleteKeyCode={null} zoomOnDoubleClick={mode !== 'visual'} snapToGrid={snap} snapGrid={[20, 20]} onlyRenderVisibleElements={flowNodes.length > 200}
			>
				<CanvasDetail target={bounds} /><CanvasGrid grid={grid} />{dimensions && mode === 'visual' && selectedIds.length > 0 && <ObjectDimensions ids={selectedIds}/>}{!!agentMarks?.length && !presenting && <AgentMarks architecture={architecture} marks={agentMarks} players={mode === 'visual' ? agentPlayers : undefined}/>}{!!agentPlayers?.length && mode === 'visual' && !presenting && !buildDraft?.team && <LiveAgentPlayers architecture={architecture} players={agentPlayers}/>}{!!cloudDrift?.resources.length && onOpenCloudChanges && !presenting && <CloudChangeMarks architecture={architecture} drift={cloudDrift} onOpen={onOpenCloudChanges}/>}
				{buildDraft && mode === 'visual' && !presenting && <BuildDraftView draft={buildDraft} architecture={architecture}/>}
				<AlignmentGuides lines={guideLines}/>
				{mode === 'visual' && <MindBranches items={architecture.items} drag={mindDrag} onPick={hand || pen || presenting ? undefined : (id, add) => { setSelectedConnectionId(''); onSelectionChange(add ? [...new Set([...selectedIds, id])] : [id]); bounds.current?.focus({ preventScroll: true }); }}/>}
				{mode === 'visual' && flow && showConnections && <ConnectionOverlays architecture={architecture} mode={mode} selectedId={selectedConnectionId} showLabels={showLabels} onDuplicate={() => run('duplicate')} canvas={bounds} flow={flow} dispatch={dispatch} onSelect={id => { setCreatingConnection(false); onSelectionChange([]); setSelectedConnectionId(id); }} onClose={() => { setSelectedConnectionId(''); bounds.current?.focus(); }}/>}
				{mode === 'visual' && !hand && !pen && !creatingConnection && selectedIds.length > 1 && <SelectionResizeHandle architecture={architecture} ids={selectedIds} mode={mode} boxes={resizeBoxes} onPreview={setResizePreview} onScale={(scale, anchor) => dispatch({ type: 'canvas', command: { kind: 'resize', ids: selectedIds, mode, scale, anchor } })} onApplySpacing={(axis, gap) => dispatch({ type: 'canvas', command: { kind: 'move', mode, positions: applyUniformSpacing(architecture, selectedIds, mode, axis, gap, nodeSizes()) } })} onTidy={() => run('align-tidy')}/>}
				{copyHandles && !mindDrag && <ConnectedCopyHandles id={selectedIds[0]} only={mindSides(architecture.items, selectedIds[0])} onSpawn={direction => {
					const source = architecture.items.find(item => item.id === selectedIds[0]);
					if (source) { spawnConnected(source, direction); }
				}}/>}
				{minimap && <div className="canvas-minimap-hit" onPointerDown={rememberMinimapPress} onPointerUp={finishMinimapPress}><MiniMap<CanvasNode> pannable zoomable ariaLabel="Canvas minimap. Click to move the view there." style={{ width: 176, height: 112 }} nodeComponent={CanvasMinimapNode}
					nodeClassName={minimapNodeClass} maskColor="color-mix(in srgb, var(--canvas) 45%, transparent)" maskStrokeColor="var(--muted)" /></div>}
				{!creatingConnection && !selectedConnection && selectedIds.some(id=>canvasElements(architecture).some(item=>item.id===id)) && <SelectionAnchor ids={selectedIds.filter(id=>canvasElements(architecture).some(item=>item.id===id))} canvas={bounds} offset={copyHandles ? 46 : 14}>{mode === 'visual' ? <SelectionControls onMindAdd={onMindAdd} architecture={architecture} ids={selectedIds} dispatch={dispatch} run={run} hasClipboard={hasClipboard} hasStyleClipboard={hasStyleClipboard} canSaveTemplate={!!onSaveSelectionAsTemplate} mode={mode} onInspect={onOpen} container={bounds.current}/> : <section className="selection-controls" aria-label="Graph inspection controls">{selectedIds.length === 1 && architecture.resources.some(resource => resource.id === selectedIds[0]) && <button onClick={() => onOpenDetails(selectedIds[0])}>Inspect resource</button>}<button onClick={() => run('fit')}>Focus selection</button><button onClick={() => run('clear')}>Clear selection</button></section>}</SelectionAnchor>}
			</ReactFlow>
			{selectedDependency && dependencyPick && mode === 'visual' && <DependencyTools architecture={architecture} dependency={selectedDependency} at={dependencyPick} dispatch={dispatch} onOpen={id => { setDependencyPick(undefined); onOpen(id); }} onClose={() => { setDependencyPick(undefined); bounds.current?.focus(); }}/>}
			{connectorDrop && <ConnectorDropMenu at={connectorDrop} onClose={() => { setConnectorDrop(undefined); bounds.current?.focus(); }} onKeepLooseEnd={() => {
				const id = crypto.randomUUID(); dispatch({ type: 'connectEndpoints', id, source: elementEndpoint(connectorDrop.source, connectorDrop.sourcePort), target: pointEndpoint(connectorDrop.point) });
				setConnectorDrop(undefined); onSelectionChange([]); setSelectedConnectionId(id); setShowConnections(true); bounds.current?.focus();
			}} onPick={choice => {
				const id = crypto.randomUUID(); dispatch({ type: 'addConnectedItem', source: connectorDrop.source, sourcePort: connectorDrop.sourcePort, item: droppedItem(choice, id, connectorDrop.point) });
				setConnectorDrop(undefined); onSelectionChange([id]); bounds.current?.focus();
			}}/>}
			{lineTool && flow && mode === 'visual' && <LineCapture tool={lineTool} flow={flow} architecture={architecture} mode={mode} onCancel={() => setLineTool(undefined)}
				onLine={(source, target, bends) => {
					const id = crypto.randomUUID(); setLineTool(undefined);
					if (lineTool === 'block-arrow' || !canConnectEndpoints(architecture, source, target)) { return; }
					dispatch({ type: 'connectEndpoints', id, source, target, style: { ...lineToolStyle[lineTool], ...(bends.length ? bendPatch(bends) : {}) } });
					onSelectionChange([]); setSelectedConnectionId(id); setShowConnections(true);
				}}
				onBlockArrow={(from, to) => {
					const id = crypto.randomUUID(); const { position, width, height, rotation } = blockArrowBox(from, to); setLineTool(undefined);
					dispatch({ type: 'addItem', item: { id, kind: 'shape', shape: 'block-arrow', text: '', positions: { visual: position, technical: position }, width, height, rotation: normaliseRotation(rotation), members: [] } });
					onSelectionChange([id]);
				}}/>}
			{pen && flow && <InkCapture flow={flow} zoom={zoom} pen={penSettings} items={architecture.items}
				onStroke={({ position, width, height, path }) => { dispatch({ type: 'addItem', item: { id: crypto.randomUUID(), kind: 'ink', text: '', path, ...penStyle(penSettings), positions: { visual: position, technical: position }, width, height, members: [] } }); }}
				onSmart={(points, client) => {
					const found = recogniseStroke(points, 1 / zoom); const id = crypto.randomUUID();
					if (!found) { return false; }
					if (found.kind === 'shape') {
						dispatch({ type: 'addItem', item: { id, kind: 'shape', shape: found.shape, text: '', ...newShapeColours(found.shape, storedShapeLook()), positions: { visual: found.position, technical: found.position }, width: found.width, height: found.height, members: [] } });
						return true;
					}
					const tip = found.arrow ? flow.flowToScreenPosition(found.to) : client.to;
					const source = endpointAt(architecture, flow, mode, client.from, 'source'); const target = endpointAt(architecture, flow, mode, tip, 'target');
					if (!canConnectEndpoints(architecture, source, target)) { return false; }
					const { strokeColor, strokeWidth } = penStyle(penSettings);
					dispatch({ type: 'connectEndpoints', id, source, target, style: { routing: 'straight', ...(found.arrow ? {} : { endArrow: false }), ...(strokeColor ? { stroke: strokeColor } : {}), width: Math.min(8, strokeWidth) } });
					return true;
				}}
				onErase={ids => { dispatch({ type: 'canvas', command: { kind: 'delete', ids } }); }}
				onCut={(trail, radius) => {
					const pieces = Object.fromEntries(architecture.items.filter(item => item.kind === 'ink' && !item.canvasLocked).flatMap(item => { const left = cutInk(item, trail, radius, () => crypto.randomUUID()); return left ? [[item.id, left]] : []; }));
					if (Object.keys(pieces).length) { dispatch({ type: 'canvas', command: { kind: 'cutInk', pieces } }); }
				}}
				onLasso={loop => {
					// Containers and frames join only when all of them is inside; everything else by its centre.
					const inside = [...bounds.current?.querySelectorAll<HTMLElement>('.react-flow__node[data-id]') ?? []].filter(node => {
						const box = node.getBoundingClientRect(); const whole = !!node.querySelector('.resource-container, .board-item.frame');
						const at = whole ? [{ x: box.left, y: box.top }, { x: box.right, y: box.top }, { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }] : [{ x: box.left + box.width / 2, y: box.top + box.height / 2 }];
						return at.every(point => insideLasso(point, loop));
					}).map(node => node.dataset.id!);
					if (inside.length) { setPen(false); setSelectedConnectionId(''); onSelectionChange(expandGroups(architecture, inside)); }
				}}/>}
			{creatingConnection ? <ConnectionCreate architecture={architecture} selectedId={connectionSourceId} dispatch={dispatch} onClose={() => { setCreatingConnection(false); bounds.current?.querySelector<HTMLButtonElement>('[aria-label="Connect elements"]')?.focus(); }}/> : null}
			{quickAdd && <QuickAdd onModule={onModule ? request => { onModule({ ...request, position: quickAdd.point }); setQuickAdd(undefined); } : undefined} at={quickAdd} containerName={architecture.resources.find(item => item.id === quickAdd.containerId)?.name} defaultProvider={quickAddDefaultProvider(architecture.resources.map(item => item.provider))} onPick={pickQuickAdd} onClose={() => { setQuickAdd(undefined); bounds.current?.focus({ preventScroll: true }); }} />}
			{findOpen && <div className="canvas-find-bar nodrag nopan" role="search" aria-label="Find on canvas">
				<Search size={14} aria-hidden="true" />
				<input ref={findInput} aria-label="Find on canvas" placeholder="Find resource, note, shape or frame…" value={findQuery}
					onChange={event => { const next = event.target.value; setFindQuery(next); setFindIndex(-1); }}
					onKeyDown={event => {
						if (event.key === 'Escape') { event.preventDefault(); setFindOpen(false); bounds.current?.focus(); }
						else if (event.key === 'Enter') { event.preventDefault(); if (findMatches.length) { stepFind(event.shiftKey ? -1 : 1); } }
					}} />
				<span className="canvas-find-count" aria-live="polite">{findQuery.trim() ? (findMatches.length ? `${findIndex >= 0 && findIndex < findMatches.length ? findIndex + 1 : 0}/${findMatches.length}` : '0/0') : ''}</span>
				<button type="button" aria-label="Previous match" disabled={!findMatches.length} onClick={() => stepFind(-1)}><ChevronUp size={14} /></button>
				<button type="button" aria-label="Next match" disabled={!findMatches.length} onClick={() => stepFind(1)}><ChevronDown size={14} /></button>
				<button type="button" aria-label="Close find" onClick={() => { setFindOpen(false); bounds.current?.focus(); }}><X size={14} /></button>
			</div>}
			<div className="canvas-options">
				{mode === 'visual' && <ViewSwitcher design={design} active={activeView} selectedIds={selectedIds} onOpen={onOpenView} onChange={views => dispatch({ type: 'setViews', views })}/>}
				<Dialog.Root modal={false} open={viewOpen} onOpenChange={setViewOpen}>
					<Dialog.Trigger type="button" className="canvas-view-trigger"><SlidersHorizontal size={15} aria-hidden="true" />View<ChevronDown size={13} aria-hidden="true" /></Dialog.Trigger>
					<Dialog.Content className="canvas-view-panel" aria-describedby={undefined} onPaste={event => event.stopPropagation()} onCloseAutoFocus={event => {
						if (!viewDismissedByTouch.current) { return; }
						viewDismissedByTouch.current = false;
						event.preventDefault();
						if (document.activeElement === document.body) { bounds.current?.focus({ preventScroll: true }); }
					}}>
						<header><Dialog.Title>View</Dialog.Title><Dialog.Close type="button" aria-label="Close canvas view"><X size={16} aria-hidden="true" /></Dialog.Close></header>
						<ViewSection title="Canvas">
							<ViewChoice icon={Palette} label="Theme" value={theme} options={[{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }]} onChange={onThemeChange}/>
							<ViewChoice<GridStyle> icon={LayoutGrid} label="Grid" value={grid} options={[{ value: 'none', label: 'No grid', icon: Ban }, { value: 'lines', label: 'Line grid', icon: Grid3x3 }, { value: 'dots', label: 'Dot grid', icon: Grip }]} onChange={next => changeView({ grid: next })}/>
							<ViewToggle icon={Magnet} label="Snap to grid" checked={snap} onChange={next => changeView({ snap: next })}/>
							<ViewToggle icon={AlignCenterVertical} label="Alignment guides" hint="Lines that show when edges, centres, sizes or spacing match." checked={guides} onChange={next => { changeView({ guides: next }); setGuideLines([]); }}/>
						</ViewSection>
						<ViewSection title="Lines">
							<ViewToggle icon={Cable} label="Connections" checked={showConnections} onChange={setShowConnections}/>
							<ViewToggle icon={Tag} label="Connection labels" hint="Labels on automatic and Terraform dependency lines." checked={showLabels} onChange={setShowLabels}/>
							<ViewToggle icon={Workflow} label="Terraform dependencies" hint="When off, they appear only for what you select." checked={allDependencies} onChange={setAllDependencies}/>
							<ViewToggle icon={KeyRound} label="Identity relationships" checked={showIdentityLinks} onChange={setShowIdentityLinks}/>
						</ViewSection>
						<ViewSection title="Show">
							{mode === 'visual' && containerBoxes.length > 0 && <ViewChoice icon={Boxes} label="All containers" value={containerBoxes.every(Boolean) ? 'box' : containerBoxes.some(Boolean) ? undefined : 'icon'} options={[{ value: 'box', label: 'All as boxes', icon: Square }, { value: 'icon', label: 'All as just icons', icon: SquareDashed }]} onChange={next => dispatch({ type: 'canvas', command: { kind: 'containerStyle', icon: next === 'icon' } })}/>}
							<ViewToggle icon={Ruler} label="Object dimensions" checked={dimensions} onChange={next => changeView({ dimensions: next })}/>
							<ViewToggle icon={MessageSquare} label="Comments" checked={view.comments} onChange={next => changeView({ comments: next })}/>
							<ViewToggle icon={BookOpen} label="Page icons" hint="The page badge on resources and drawings." checked={view.docIcons} onChange={next => changeView({ docIcons: next })}/>
							<ViewToggle icon={TriangleAlert} label="Issue counters" hint="The warning counts on resources. Checks still run." checked={view.counters} onChange={next => changeView({ counters: next })}/>
							<ViewToggle icon={MapIcon} label="Minimap" checked={minimap} onChange={next => changeView({ minimap: next })}/>
						</ViewSection>
						<details className="canvas-shortcuts">
							<summary><Keyboard size={15} aria-hidden="true" />Keyboard shortcuts<ChevronDown size={13} aria-hidden="true" /></summary>
							<dl>{canvasShortcuts.map(([action, keys]) => <div key={action}><dt>{action}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>
						</details>
					</Dialog.Content>
				</Dialog.Root>
			</div>
			{dropFeedback&&<div className={'container-drop-status '+(dropFeedback.ok&&!dropFeedback.leaves?'valid':'invalid')} role="status">{dropFeedback.reason}</div>}
			{presenting && <div className="present-bar" role="group" aria-label="Presentation"><button type="button" aria-label="Previous" title="Previous (←)" disabled={!slideAt} onClick={() => step(-1)}><ChevronLeft size={17}/></button><span aria-live="polite">{show.length ? `${slideAt + 1} / ${show.length}` : 'Whole canvas'}</span><button type="button" aria-label="Next" title="Next (→)" disabled={slideAt >= show.length - 1} onClick={() => step(1)}><ChevronRight size={17}/></button><button type="button" aria-label="Stop presenting" title="Stop (Esc)" onClick={onStopPresenting}><X size={16}/></button></div>}
			<div className="canvas-navigation" role="group" aria-label="Zoom and navigation">
				{frames.length > 0 && <details className="canvas-frames-nav">
					<summary aria-label={'Frames navigator (' + frames.length + ')'} title="Jump between frames (PageUp / PageDown)"><Frame size={14} aria-hidden="true" /><span>{frames.length}</span></summary>
					<div className="canvas-frames-panel" role="region" aria-label="Frames list">
						<header>
							<strong>Frames ({frames.length})</strong>
							<div className="canvas-frames-step">
								<button type="button" aria-label="Previous frame" title="Previous frame (PageUp)" onClick={() => stepFrame(-1)}><ChevronLeft size={14} /></button>
								<button type="button" aria-label="Next frame" title="Next frame (PageDown)" onClick={() => stepFrame(1)}><ChevronRight size={14} /></button>
							</div>
						</header>
						<ul>
							{frames.map((frame, index) => <li key={frame.id}>
								<button type="button" aria-current={selectedIds.includes(frame.id) ? 'true' : undefined} onClick={() => jumpToFrame(frame, index)}>
									<span className="canvas-frame-name">{frame.text.trim() || 'Frame ' + (index + 1)}</span>
									<small>{frame.slide ? 'slide' : frame.members.length > 0 ? frame.members.length + ' item' + (frame.members.length === 1 ? '' : 's') : 'frame'}</small>
									{frame.canvasLocked && <Lock size={11} aria-label="Locked" />}
								</button>
							</li>)}
						</ul>
						{mode === 'visual' && <button type="button" className="canvas-frames-add" onClick={() => createItem('frame')}><Plus size={13} />New frame</button>}
						{mode === 'visual' && <button type="button" className="canvas-frames-add" onClick={createSlide}><Presentation size={13} />New slide</button>}
					</div>
				</details>}
				<button aria-label="Minimap" title="Minimap" aria-pressed={minimap} onClick={() => changeView({ minimap: !minimap })}><MapIcon /></button>
				<button aria-label="Zoom out" title="Zoom out" onClick={() => { autoFit.current = { at: 0 }; void flow?.zoomOut(); }}><Minus /></button>
				<select aria-label="Canvas zoom" value={zoom.toFixed(3)} onChange={event => { autoFit.current = { at: 0 }; void flow?.zoomTo(Number(event.target.value)); }}>
					{!zoomPresets.some(value => value.toFixed(3) === zoom.toFixed(3)) && <option value={zoom.toFixed(3)}>{Math.round(zoom * 100)}%</option>}
					{zoomPresets.map(value => <option key={value} value={value.toFixed(3)}>{Math.round(value * 100)}%</option>)}
				</select>
				<button aria-label="Zoom in" title="Zoom in" onClick={() => { autoFit.current = { at: 0 }; void flow?.zoomIn(); }}><Plus /></button>
				<button aria-label="Fit architecture to view" title="Fit architecture to view" onClick={() => { autoFit.current = { at: 0 }; fitConnectionsAndNodes(); }}><Scan /></button>
			</div>
		</main>
		</CanvasActionMenu></DrawingPins.Provider>
	);
});
