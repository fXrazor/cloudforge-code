/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Dedicated Technical Graph renderer (extracted from the authoring canvas).
 *
 * Contract: this component receives the canonical Architecture read-only and a narrow `onEdit`
 * that only forwards configuration edits allowed by `graphEditAllowed` (rename, fields, bindings).
 * Dragging, layout, pins, expansion, lens, routes and selection live in GraphPresentation and can
 * never move, reparent, resize, create or delete project elements, or enter project Undo.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import {
	Background, BackgroundVariant, BaseEdge, EdgeLabelRenderer, Handle, MiniMap, Position as HandlePosition, ReactFlow,
	getBezierPath, getSmoothStepPath, getStraightPath, useViewport,
	type Edge, type EdgeProps, type Node, type NodeProps, type OnNodesChange, type ReactFlowInstance, type Viewport,
} from '@xyflow/react';
import { Activity, Cloud, Eye, GitCompareArrows, GitBranch, Boxes, Layers, LayoutGrid, ShieldAlert, AlertCircle, AlertTriangle, Share2, Rows3, Columns3, Network, Orbit, Earth, ChevronDown, Crosshair, FileCode2, Search, SlidersHorizontal, X, ChevronUp, Maximize2, Minus, Pencil, Pin, PinOff, Plus, RotateCcw, Scan } from 'lucide-react';
import type { Action, Architecture, DesignMode } from './model.ts';
import type { FileResourceValues } from './resourceValues.ts';
import type { HostModuleInspection } from './webviewBridge.ts';
import { applyWaves, downstreamCounts, graphLenses, graphOverlays, indexGraphEdges, layerLabels, lensEdges, matchesQuery, neighbourhood, projectTechnicalGraph, traceNode, traceNodeFromIndex, type NodeOverlay, type PlanAction, type GraphCategory, type GraphEdge, type GraphNode, type GraphPort, type GraphInput, type TechnicalGraphSnapshot } from './technicalGraph.ts';
import { inputSize, layoutTechnicalGraph, placeInputs, treeConnector, treeLinkPath, treeParents, visiblePortCount, type GraphLane } from './technicalGraphLayout.ts';
import { graphEditAllowed, type GraphPresentation, type GraphPresentationAction, type RouteStyle } from './graphPresentation.ts';
import { relationshipNames } from './infrastructureRelationships.ts';
import { bundledGraphSvg, graphIcons, networkGraphSvg, technicalGraphSvg } from './technicalGraphExport.ts';
import { bundleLabelText, bundleLayout } from './technicalGraphBundle.ts';
import { createForceSimulation, forceSettings, hullPath, nodeRadii, orientForce, settleForce, tickForce, type ForceNode, type ForceSimulation, type NetworkOptions } from './technicalGraphForce.ts';
import { shortestSnapshotPath, snapshotTroubleshootingFindings } from './technicalGraphPatterns.ts';
import { resourceIntelligence } from './providerKnowledge.ts';
import { TechnicalGlobe } from './globe/TechnicalGlobe.tsx';
import { actionWords, cardAction, cardLines, changesByCard, lineText, matchesFilter, searchChanges, type CardLine, type ChangeAction, type ChangeFilter, type ResourceChange } from './deployChanges.ts';
import { ChangesPanel, type GraphChanges } from './changes/ChangesPanel.tsx';
import { usePanelWidth } from './changes/panelWidth.tsx';
import { nodeRelationshipEvidenceList, sanitizeEvidenceExpression, summarizeEdgeProvenance } from './graphProvenance.ts';
import { renameResource } from './resourceNaming.ts';

type TracedDependencyPath = NonNullable<ReturnType<typeof shortestSnapshotPath>>;

/** What the next deployment does to a card, shown in place of its inputs. */
type CardChange = { readonly action: ChangeAction; readonly lines: readonly CardLine[]; readonly more: number };
type CardData = { /* why the name cannot be changed here */ renameProblem?: string; /** Only while the graph shows changes: `null` when nothing happens to this card. */ change?: CardChange | null; outside?: boolean; treeToggle?: { collapsed: boolean; count: number }; onToggleTree?: (id: string) => void; node: GraphNode; lens: GraphPresentation['lens']; /* state 'soft' = hover context */ overlay?: NodeOverlay; badge?: { kind: 'plan' | 'order' | 'impact'; text: string; tone: string; title: string }; match: boolean; compact: boolean; expanded: boolean; state: 'normal' | 'focus' | 'trace' | 'dim' | 'soft'; pinned: boolean; tracedPorts: ReadonlySet<string>; onRename: (id: string, label: string) => void; onEdit: (id: string) => void; onToggleRows: (id: string) => void; onUnpin: (id: string) => void };
type LaneData = { lane: GraphLane };
type GhostData = { input: GraphInput; state: 'normal' | 'trace' | 'dim'; onSelectConsumer: (id: string) => void };
type GhostNode = Node<GhostData, 'ghost'>;
type CardNode = Node<CardData, 'card'>;
type LaneNode = Node<LaneData, 'lane'>;
type GraphFlowNode = CardNode | LaneNode | GhostNode;
type EdgeData = { edge?: GraphEdge; tree?: boolean; input?: boolean; /** Precomputed path (tree connectors). */ d?: string; route: RouteStyle; state: 'normal' | 'trace' | 'dim' | 'selected'; animate: boolean; label: string };
type GraphFlowEdge = Edge<EdgeData, 'graph'>;

function graphFallbackIcon(provider: string) {
	if (provider === 'kubernetes') { return './assets/icon-library/thesvg/kubernetes.svg'; }
	const icon = provider === 'aws' ? 'catalog-icons/aws/aws-management-console.svg' : provider === 'gcp' ? 'catalog-icons/gcp/gcp-cloud-generic.svg' : 'catalog-icons/azure/azure-all-resources.svg';
	return './assets/' + icon;
}

export const categoryNames: Record<GraphCategory, string> = relationshipNames;
const graphLayouts = [
	{ id: 'layers', label: 'Layers', short: 'Layers', icon: Rows3, hint: 'rows in reading order: scope, network, security, identity, compute, data, monitoring' },
	{ id: 'scopes', label: 'Scopes', short: 'Scopes', icon: Columns3, hint: 'one column per resource group or other ownership root' },
	{ id: 'tree', label: 'Ownership tree', short: 'Tree', icon: Network, hint: 'configured parentage as a top-down tree' },
	{ id: 'bundled', label: 'Bundled', short: 'Bundled', icon: Orbit, hint: 'radial hierarchical edge bundling' },
	{ id: 'force', label: 'Network', short: 'Network', icon: Share2, hint: 'force-directed graph with resource icons; drag to rearrange (graph only)' },
	{ id: 'globe', label: 'Globe', short: 'Globe', icon: Earth, hint: 'where resources deploy, by cloud region and availability zone; switch provider or region' },
] as const;
const lensIcons = { all: LayoutGrid, dependencies: GitBranch, topology: Boxes, runtime: Activity, observability: Eye, security: ShieldAlert } as const;
const categoryOrder: GraphCategory[] = ['ownership', 'attachment', 'execution', 'reference', 'runtime', 'observability', 'unclassified'];

const GraphCard = memo(function GraphCard({ data, selected }: NodeProps<CardNode>) {
	const { node, compact, expanded, state, pinned } = data;
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(node.label);
	useEffect(() => { if (!editing) { setDraft(node.label); } }, [node.label, editing]);
	const { shown, hidden } = visiblePortCount(node, expanded);
	const commit = () => { setEditing(false); const value = draft.trim(); if (value && value !== node.label) { data.onRename(node.id, value); } };
	return <div className={'tg-card tg-layer-' + node.layer + ' tg-state-' + state + (selected ? ' is-selected' : '') + (compact ? ' is-compact' : '') + (data.match ? '' : ' is-unmatched') + (data.outside ? ' is-outside' : '') + (data.change ? ' is-changed chg-' + data.change.action : data.change === null ? ' is-unchanged' : '')} data-review={node.reviewStatus}>
		<Handle type="target" id="in" position={HandlePosition.Top} className="tg-handle" isConnectable={false} />
		<Handle type="target" id="in-bottom" position={HandlePosition.Bottom} className="tg-handle" isConnectable={false} />
		<Handle type="target" id="in-left" position={HandlePosition.Left} className="tg-handle" isConnectable={false} />
		<Handle type="target" id="in-right" position={HandlePosition.Right} className="tg-handle" isConnectable={false} />
		<Handle type="source" id="out-top" position={HandlePosition.Top} className="tg-handle" isConnectable={false} />
		<Handle type="source" id="out-left" position={HandlePosition.Left} className="tg-handle" isConnectable={false} />
		<Handle type="source" id="out-right" position={HandlePosition.Right} className="tg-handle" isConnectable={false} />
		<div className="tg-card-head">
			<img key={node.provider + ':' + node.icon} src={'./assets/' + node.icon} alt="" className="tg-icon" onError={event => {
				const image = event.currentTarget;
				if (image.dataset.fallback) { image.hidden = true; return; }
				image.dataset.fallback = 'true'; image.src = graphFallbackIcon(node.provider);
			}} />
			<div className="tg-card-title">
				{editing
					? <input className="tg-rename nodrag nopan" aria-label={'Rename ' + node.label} autoFocus value={draft} onChange={event => setDraft(event.target.value)}
						onBlur={commit} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { commit(); } if (event.key === 'Escape') { setDraft(node.label); setEditing(false); } }} />
					: <strong title={node.address + (data.renameProblem ? ' · ' + data.renameProblem : ' · double-click to rename')} onDoubleClick={event => { event.stopPropagation(); if (!data.renameProblem) { setEditing(true); } }}>{node.label}</strong>}
				<span>{node.typeLabel}</span>
			</div>
			<div className="tg-card-actions nodrag">
				{node.inCycle && <span className="tg-badge tg-badge-danger" title="Part of a configured reference cycle"><AlertTriangle size={12} /></span>}
				{pinned && <button className="tg-icon-button" aria-label={'Unpin ' + node.label} title="Unpin (graph only)" onClick={event => { event.stopPropagation(); data.onUnpin(node.id); }}><PinOff size={12} /></button>}
				<button className="tg-icon-button" aria-label={'Rename ' + node.label} title="Rename" onClick={event => { event.stopPropagation(); setEditing(true); }}><Pencil size={12} /></button>
				<button className="tg-icon-button" aria-label={'Edit configuration of ' + node.label} title="Edit configuration" onClick={event => { event.stopPropagation(); data.onEdit(node.id); }}><Maximize2 size={12} /></button>
			</div>
		</div>
		{data.badge && <span className={'tg-overlay-badge tg-tone-' + data.badge.tone} title={data.badge.title}>{data.badge.text}</span>}
		<div className="tg-chips">
			<span className="tg-issues">
				{!!data.overlay?.errors && <span className="tg-badge tg-badge-danger tg-count" title={data.overlay.messages.filter(item => item.severity === 'error').map(item => item.message).join('\n')}><AlertCircle size={11} />{data.overlay.errors}</span>}
				{!data.overlay?.errors && !!data.overlay?.warnings && <span className="tg-badge tg-badge-warning tg-count" title={data.overlay.messages.map(item => item.message).join('\n')}><AlertTriangle size={11} />{data.overlay.warnings}</span>}
			</span>
			{node.region.known ? <span className="tg-chip">{node.region.value}</span> : <span className="tg-chip tg-chip-unknown" title="No region value in this draft">region unknown</span>}
			{compact && node.ports.length > 0 && <span className="tg-chip">{node.ports.length} input{node.ports.length === 1 ? '' : 's'}</span>}
			{node.sourceFile && <span className="tg-chip" title={node.sourceFile + (node.sourceLine ? ':' + node.sourceLine : '')}>{node.sourceFile.split(/[\\/]/).pop()}{node.sourceLine ? ':' + node.sourceLine : ''}</span>}
			{node.module && <span className="tg-chip tg-chip-module" title={'Module call · source ' + (node.module.source || 'unknown')}>module{node.module.source ? ' · ' + (node.module.source.length > 22 ? '…' + node.module.source.slice(-21) : node.module.source) : ''}</span>}
			{node.exposure && (node.exposure.kind !== 'behind-entry' || data.lens === 'security') && <span className={'tg-chip tg-chip-exposure tg-exposure-' + node.exposure.kind} title={node.exposure.reason + ' · configured intent; NSG, firewall and route rules are not evaluated'}>{node.exposure.kind === 'entry' ? 'public entry' : node.exposure.kind === 'public-access' ? 'public access' : 'behind entry'}</span>}
			{node.reviewStatus === 'unreviewed' && <span className="tg-chip tg-chip-unknown" title="No reviewed provider profile; relationships are shown as generic references">unreviewed</span>}
		</div>
		{!compact && data.change && data.change.lines.length > 0 && <ChangeLines change={data.change} />}
		{!compact && data.change === undefined && shown > 0 && <ul className="tg-rows" aria-label={'Configured inputs of ' + node.label}>
			{node.ports.slice(0, shown).map(port => <PortRow key={port.id} port={port} traced={data.tracedPorts.has(port.id)} />)}
			{hidden > 0 && <li className="tg-row tg-row-more"><button className="nodrag" onClick={event => { event.stopPropagation(); data.onToggleRows(node.id); }}><ChevronDown size={12} />{hidden} more input{hidden === 1 ? '' : 's'}</button></li>}
			{expanded && node.ports.length > 5 && <li className="tg-row tg-row-more"><button className="nodrag" onClick={event => { event.stopPropagation(); data.onToggleRows(node.id); }}><ChevronUp size={12} />Show fewer</button></li>}
		</ul>}
		<Handle type="source" id="out" position={HandlePosition.Bottom} className="tg-handle" isConnectable={false} />
		{data.treeToggle && <button className={'tg-tree-toggle nodrag' + (data.treeToggle.collapsed ? ' is-collapsed' : '')} aria-label={(data.treeToggle.collapsed ? 'Expand ' : 'Collapse ') + node.label} aria-expanded={!data.treeToggle.collapsed}
			title={data.treeToggle.collapsed ? 'Show ' + data.treeToggle.count + ' owned resource' + (data.treeToggle.count === 1 ? '' : 's') : 'Fold this branch (graph only)'} onClick={event => { event.stopPropagation(); data.onToggleTree?.(node.id); }}>
			{data.treeToggle.collapsed ? '+' + data.treeToggle.count : '−'}</button>}
	</div>;
});

/** Pixels per line of a change on a card; the layout reserves the same room. */
const changeLine = { row: 38, more: 22, frame: 9 };
const changeHeight = ({ lines, more }: CardChange) => lines.length ? changeLine.frame + lines.length * changeLine.row + (more ? changeLine.more : 0) : 0;

/** The setting, and below it its value now and after the deployment. */
function ChangeLines({ change }: { change: CardChange }) {
	return <ul className="tg-diffs" aria-label="What the deployment changes">
		{change.lines.map(line => {
			const { key, name, action, row } = line;
			const { now, next } = lineText(line);
			return <li key={key} className={'tg-diff chg-' + action} title={now ? name + ': ' + now + ' → ' + next : name + ': ' + next}>
				<span>{row?.cloud && <Cloud size={11} aria-label="Changed in the cloud" />}<code>{name}</code></span>
				<span>{now && <><del>{now}</del><span aria-hidden="true">→</span></>}<ins className={row ? undefined : 'is-word'}>{next}</ins></span>
			</li>;
		})}
		{change.more > 0 && <li className="tg-diff-more">and {change.more} more</li>}
	</ul>;
}

/** `default_node_pool[0].vnet_subnet_id` → `vnet_subnet_id`; the full path stays in the tooltip. */
const leafField = (field: string) => field.split('.').pop()!.replace(/\[\d+\]$/, '');
function PortRow({ port, traced }: { port: GraphPort; traced: boolean }) {
	return <li className={'tg-row tg-cat-' + port.category + (traced ? ' is-traced' : '')} title={categoryNames[port.category] + ': ' + port.field + ' ← ' + port.peerLabel}>
		<Handle type="target" id={port.id} position={HandlePosition.Left} className="tg-row-handle" isConnectable={false} />
		<span className="tg-row-dot" /><code>{leafField(port.field)}</code><span className="tg-row-peer">{port.peerLabel}</span>
	</li>;
}

const inputKindLabel: Record<GraphInput['kind'], string> = { variable: 'Variable', local: 'Local value', data: 'Data source (read)' };
/** Ghost card: an input Terraform reads but does not manage here. Not editable, not a resource. */
const GhostCard = memo(function GhostCard({ data }: NodeProps<GhostNode>) {
	const { input } = data;
	const readers = input.consumers.length;
	return <div className={'tg-ghost tg-ghost-' + input.kind + ' tg-state-' + data.state} style={{ width: inputSize.width, height: inputSize.height }}
		title={input.address + ' · read by ' + readers + ' field' + (readers === 1 ? '' : 's') + ': ' + input.consumers.slice(0, 6).map(item => item.field).join(', ') + (input.declared || input.kind !== 'variable' ? '' : ' · not declared in project variables')}>
		<code>{input.address.length > 34 ? input.address.slice(0, 33) + '…' : input.address}</code>
		<span>{inputKindLabel[input.kind]}{input.sensitive ? ' · sensitive' : ''}{input.kind === 'variable' && !input.declared ? ' · undeclared' : ''} · {readers} use{readers === 1 ? '' : 's'}</span>
		<Handle type="source" id="out" position={HandlePosition.Bottom} className="tg-handle" isConnectable={false} />
	</div>;
});

const LaneBand = memo(function LaneBand({ data }: NodeProps<LaneNode>) {
	const label = data.lane.label;
	// Scope titles are `type.name`: zoomed out only the name shows, and a title never runs past its box.
	const dot = data.lane.kind === 'scope' ? label.lastIndexOf('.') : -1;
	return <div className={'tg-lane tg-lane-' + data.lane.kind} style={{ width: data.lane.width, height: data.lane.height }}><span title={label}>{dot > 0 ? <><small className="tg-lane-type">{label.slice(0, dot + 1)}</small>{label.slice(dot + 1)}</> : label}</span></div>;
});

function GraphRoute(props: EdgeProps<GraphFlowEdge>) {
	const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd, id } = props;
	const route = data?.route ?? 'curved';
	const under = sourcePosition === HandlePosition.Bottom && targetPosition === HandlePosition.Bottom && Math.abs(sourceY - targetY) < 40;
	const dip = Math.max(sourceY, targetY) + 36 + Math.min(90, Math.abs(targetX - sourceX) * 0.12);
	const [path, labelX, labelY] = data?.d ? [data.d, sourceX, sourceY] as [string, number, number] : under ? [route === 'orthogonal' ? `M ${sourceX} ${sourceY} L ${sourceX} ${dip} L ${targetX} ${dip} L ${targetX} ${targetY}` : `M ${sourceX} ${sourceY} C ${sourceX} ${dip}, ${targetX} ${dip}, ${targetX} ${targetY}`, (sourceX + targetX) / 2, dip - 4] as [string, number, number]
		: route === 'straight' ? getStraightPath({ sourceX, sourceY, targetX, targetY })
		: route === 'orthogonal' ? getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12, offset: 18 })
			: getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.32 });
	const category = data?.tree ? 'tree' : data?.input ? 'input' : data?.edge?.category ?? 'unclassified';
	const state = data?.state ?? 'normal';
	return <>
		{state !== 'dim' && <path d={path} className={'tg-edge-halo tg-edge-halo-' + state} />}
		<BaseEdge id={id} path={path} markerEnd={markerEnd} className={'tg-edge tg-cat-' + category + ' tg-edge-' + state} interactionWidth={18} />
		{data?.animate && state !== 'dim' && <circle r={3.2} className={'tg-pulse tg-cat-' + category}><animateMotion dur="2.4s" repeatCount="indefinite" path={path} /></circle>}
		{state === 'selected' && data?.label && <EdgeLabelRenderer>
			<div className={'tg-edge-label tg-cat-' + category} style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>{data.label}</div>
		</EdgeLabelRenderer>}
	</>;
}

const nodeTypes = { card: GraphCard, lane: LaneBand, ghost: GhostCard };
const edgeTypes = { graph: GraphRoute };
const fitPadding = { top: '84px', right: '40px', bottom: '84px', left: '40px' } as const;

export interface GraphModuleInspectionEntry {
	readonly loading: boolean;
	readonly inspection: HostModuleInspection | null;
	readonly error?: string;
}

export interface TechnicalGraphProps {
	architecture: Architecture;
	/** Optional sanitized file values from Rust `readResourceValues` to enrich source-graph edge provenance. */
	fileValues?: readonly FileResourceValues[];
	theme: 'light' | 'dark';
	presentation: GraphPresentation;
	onPresentation: Dispatch<GraphPresentationAction>;
	selectedId: string;
	onSelect: (id: string) => void;
	onOpenDetails: (id: string) => void;
	/** Narrow configuration-edit channel. Placement actions are refused before reaching the project. */
	onEdit: (action: Action) => void;
	onInit?: (instance: ReactFlowInstance<any, any>) => void;
	/** Local and host diagnostics (already projected to resource ids). */
	diagnostics?: readonly { resourceId: string; severity: 'error' | 'warning'; message: string }[];
	/** Latest engine plan, if one has run. Stale when its source revision differs from the project. */
	plan?: { sourceRevision: string; stale: boolean; changes: readonly { address: string; moduleAddress?: string; mode?: string; actionKind: PlanAction; changedAttributePaths: readonly string[]; hasSensitiveAttributes: boolean }[] };
	/** The old and new value of every setting that the next deployment changes. */
	changes?: GraphChanges;
	onOpenSource?: (id: string) => void;
	hasSource?: Readonly<Record<string, boolean>>;
	/** Host-provided child module inspections keyed by `modulePath.join('.')` (Stage 7 `requestModule`). */
	moduleInspections?: Readonly<Record<string, GraphModuleInspectionEntry>>;
	onInspectModule?: (modulePath: readonly string[]) => void;
	viewports?: RefObject<Partial<Record<DesignMode, Viewport>>>;
	/** Receives a portable SVG of the graph as currently shown; the host decides where it goes. */
	onExportImage?: (svg: string, format: 'svg' | 'png') => void;
	/** Last saved host source revision, for honest provenance freshness cues (presentation-only). */
	sourceRevision?: string;
	/** True when Studio has unsaved canvas edits relative to the last saved host revision (presentation-only). */
	draftModified?: boolean;
	/** Active Stage 14 ephemeral snapshot key when projecting unsaved editor buffers (presentation-only). */
	ephemeralSnapshotKey?: string;
	/** Active live editor-buffer projection freshness state (presentation-only). */
	liveBufferState?: 'live' | 'partial' | 'invalid-stale' | 'stale';
}

/** Refuse any action that could move or restructure the project. */
export function dispatchGraphEdit(onEdit: (action: Action) => void, action: Action): boolean {
	if (!graphEditAllowed(action)) { return false; }
	onEdit(action); return true;
}

export const TechnicalGraph = memo(function TechnicalGraph({ architecture, fileValues, theme, presentation, onPresentation, selectedId, onSelect, onOpenDetails, onEdit, onInit, viewports, diagnostics = [], plan, changes, onOpenSource, hasSource = {}, moduleInspections, onInspectModule, onExportImage, sourceRevision, draftModified, ephemeralSnapshotKey, liveBufferState }: TechnicalGraphProps) {
	const snapshot: TechnicalGraphSnapshot = useMemo(() => projectTechnicalGraph(architecture, fileValues), [architecture, fileValues]);
	const nodesById = useMemo(() => new Map(snapshot.nodes.map(node => [node.id, node])), [snapshot.nodes]);
	const [zoom, setZoom] = useState(1);
	const [miniMapOverride, setMiniMapOverride] = useState<boolean>();
	const showMiniMap = miniMapOverride ?? (snapshot.nodes.length > 40 && snapshot.nodes.length <= 400);
	const [query, setQuery] = useState('');
	const [hoverNode, setHoverNode] = useState('');
	const [hoverEdge, setHoverEdge] = useState('');
	const changing = presentation.overlay === 'plan' && !!changes;
	const report = changing ? changes.report : undefined;
	const plannedChanges = useMemo(() => report ? report.items.flatMap(item => item.action === 'none' ? [] : item.addresses.map(address => ({ address, moduleAddress: item.module, actionKind: item.action as PlanAction, changedAttributePaths: item.rows.map(row => row.name), hasSensitiveAttributes: item.rows.some(row => row.without === 'secret') }))) : plan?.changes, [report, plan]);
	const overlays = useMemo(() => graphOverlays(snapshot, diagnostics, plannedChanges), [snapshot, diagnostics, plannedChanges]);
	const waves = useMemo(() => applyWaves(snapshot), [snapshot]);
	const [selectedEdgeId, setSelectedEdgeId] = useState('');
	const [flow, setFlow] = useState<ReactFlowInstance<GraphFlowNode, GraphFlowEdge>>();
	const reducedMotion = useMemo(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, []);
	const compact = presentation.density === 'compact' || presentation.density === 'auto' && zoom < 0.42;
	// Bundled and Network are drawn by their own SVG renderers instead of React Flow.
	const globe = presentation.layout === 'globe';
	const bundled = presentation.layout === 'bundled' || presentation.layout === 'force' || globe;
	// Resource-group membership pulls the network view into clusters as faint, arrowless links.
	const membershipEdges = useMemo(() => presentation.showMembership ? [] : snapshot.edges.filter(edge => edge.membership), [snapshot.edges, presentation.showMembership]);
	// React Flow unmounts in the bundled view; drop its instance so effects never use a stale one.
	useEffect(() => { if (bundled) { setFlow(undefined); } }, [bundled]);
	const visibleEdges = useMemo(() => lensEdges(snapshot, presentation.lens, presentation.showMembership), [snapshot, presentation.lens, presentation.showMembership]);
	const visibleAdjacency = useMemo(() => indexGraphEdges(visibleEdges), [visibleEdges]);
	const expanded = useMemo(() => new Set(presentation.expanded), [presentation.expanded]);
	const collapsedSet = useMemo(() => new Set(presentation.collapsed), [presentation.collapsed]);
	// Descendant counts for the tree's fold toggles (configured ownership only).
	const treeDescendants = useMemo(() => {
		if (presentation.layout !== 'tree') { return {}; }
		const parents = treeParents(snapshot.nodes); const count: Record<string, number> = {};
		for (const node of snapshot.nodes) { let parent = parents.get(node.id); while (parent) { count[parent] = (count[parent] ?? 0) + 1; parent = parents.get(parent); } }
		return count;
	}, [presentation.layout, snapshot.nodes]);
	const toggleTree = useCallback((id: string) => onPresentation({ type: 'toggleCollapsed', id }), [onPresentation]);
	const focusSet = useMemo(() => presentation.focus && nodesById.has(presentation.focus.id) ? neighbourhood(visibleEdges, presentation.focus.id, presentation.focus.depth) : undefined, [presentation.focus, nodesById, visibleEdges]);
	// Scope spotlight: the chosen scope and everything it owns stay in colour; the rest greys out.
	const spotlight = useMemo(() => presentation.spotlight && nodesById.has(presentation.spotlight) ? new Set(snapshot.nodes.filter(node => node.id === presentation.spotlight || node.scopePath.includes(presentation.spotlight!)).map(node => node.id)) : undefined, [presentation.spotlight, nodesById, snapshot.nodes]);
	const scopeChoices = useMemo(() => {
		const memberCounts = new Map<string, number>();
		for (const node of snapshot.nodes) {
			for (const scope of node.scopePath) { memberCounts.set(scope, (memberCounts.get(scope) ?? 0) + 1); }
		}
		return snapshot.nodes.filter(node => node.isScope && node.scopePath.length <= 1)
			.sort((a, b) => (a.scopePath[0] ?? a.id).localeCompare(b.scopePath[0] ?? b.id) || a.scopePath.length - b.scopePath.length || a.label.localeCompare(b.label))
			.map(node => ({ id: node.id, label: (node.scopePath.length ? '\u2003' : '') + node.label + ' · ' + node.typeLabel, members: memberCounts.get(node.id) ?? 0 }));
	}, [snapshot.nodes]);
	useEffect(() => { if (spotlight && flow) { void flow.fitView({ nodes: [...spotlight].map(id => ({ id })), padding: 0.12, maxZoom: 1, duration: 280 }); } }, [spotlight, flow]);
	const changesOf = useMemo(() => changesByCard(report?.items ?? [], snapshot.nodes).byCard, [report, snapshot.nodes]);
	const cardChanges = useMemo(() => new Map([...changesOf].map(([id, items]): [string, CardChange] => [id, { action: cardAction(items), ...cardLines(items) }])), [changesOf]);
	const [listOpen, setListOpen] = useState(true);
	const [changeFilter, setChangeFilter] = useState<ChangeFilter>('all');
	const [changeQuery, setChangeQuery] = useState('');
	const [activeChange, setActiveChange] = useState('');
	const [allChangesOpen, setAllChangesOpen] = useState(false);
	const listWidth = usePanelWidth();
	const listedChanges = useMemo(() => searchChanges((report?.items ?? []).filter(item => matchesFilter(item, changeFilter)), changeQuery), [report, changeFilter, changeQuery]);
	const listedKeys = useMemo(() => new Set(listedChanges.map(item => item.key)), [listedChanges]);
	// A large design is mostly cards that stay as they are: start with what changes and what that touches.
	const [onlyChanged, setOnlyChanged] = useState<boolean>();
	const onlyChangedNow = onlyChanged ?? snapshot.nodes.length > 40;
	const drawn = useMemo(() => {
		if (!onlyChangedNow || !changesOf.size) { return focusSet; }
		const around = new Set(changesOf.keys());
		for (const edge of visibleEdges) {
			if (changesOf.has(edge.source)) { around.add(edge.target); }
			if (changesOf.has(edge.target)) { around.add(edge.source); }
		}
		return focusSet ? new Set([...around].filter(id => focusSet.has(id))) : around;
	}, [onlyChangedNow, changesOf, visibleEdges, focusSet]);
	const changeBodies = useMemo(() => report && new Map(snapshot.nodes.map(node => { const change = cardChanges.get(node.id); return [node.id, change ? changeHeight(change) : 0]; })), [report, snapshot.nodes, cardChanges]);
	const layout = useMemo(() => layoutTechnicalGraph(snapshot, { layout: presentation.layout, expanded, compact: false, pins: presentation.pins, edges: visibleEdges, visible: drawn, spacing: presentation.spacing, height: presentation.height, collapsed: collapsedSet, bodies: changeBodies }), [changeBodies, collapsedSet, snapshot, presentation.layout, expanded, presentation.pins, visibleEdges, drawn, presentation.spacing, presentation.height]);
	const inputLayout = useMemo(() => presentation.showInputs && presentation.layout !== 'tree' ? placeInputs(snapshot.inputs.map(input => ({ ...input, consumers: input.consumers.filter(consumer => layout.positions[consumer.resourceId]) })), layout) : { positions: {} as Record<string, { x: number; y: number }> }, [presentation.showInputs, presentation.layout, snapshot.inputs, layout]);
	const impact = useMemo(() => presentation.overlay === 'impact'
		? downstreamCounts(visibleEdges.filter(edge => edge.ordering), snapshot.nodes.map(node => node.id))
		: {}, [presentation.overlay, snapshot.nodes, visibleEdges]);
	const badgeFor = useCallback((node: GraphNode): CardData['badge'] => {
		if (changing) {
			const items = changesOf.get(node.id); const affected = overlays.byNode[node.id]?.affectedBy;
			if (!items) { return report && affected?.length ? { kind: 'plan', text: '⚠ affected', tone: 'affected', title: 'It does not change itself, but it uses ' + affected.slice(0, 4).map(id => nodesById.get(id)?.label ?? id).join(', ') + ', which is deleted or rebuilt' } : undefined; }
			const [first] = items; const action = cardAction(items); const tone = action === 'none' ? 'affected' : action;
			const count = items.reduce((sum, item) => sum + item.addresses.length, 0);
			if (first.module) { return { kind: 'plan', text: count === 1 ? '1 change inside' : count + ' changes inside', tone, title: 'Resources inside this module that the deployment changes' }; }
			return { kind: 'plan', text: action === 'none' ? 'Changed in the cloud' : actionWords[action] + (count > 1 ? ' ×' + count : ''), tone, title: first.reason ?? 'What the next deployment does with this resource' };
		}
		if (presentation.overlay === 'plan') {
			const change = overlays.byNode[node.id]?.plan;
			if (!plan) { return undefined; }
			const affected = overlays.byNode[node.id]?.affectedBy;
			const affectedTitle = affected?.length ? ' · depends on planned replace/destroy of ' + affected.slice(0, 4).map(id => nodesById.get(id)?.label ?? id).join(', ') : '';
			const inside = overlays.byNode[node.id]?.inside;
			if (inside && (!change || change.action === 'noOp')) { const parts = [inside.create && '+' + inside.create, inside.update && '~' + inside.update, inside.replace && '±' + inside.replace, inside.delete && '−' + inside.delete].filter(Boolean); return { kind: 'plan', text: 'module ' + parts.join(' '), tone: inside.delete ? 'delete' : inside.replace ? 'replace' : inside.update ? 'update' : 'create', title: 'Planned inside this module: ' + inside.create + ' create, ' + inside.update + ' update, ' + inside.replace + ' replace, ' + inside.delete + ' destroy' + (plan.stale ? ' · plan is older than this draft' : '') }; }
			if (!change || change.action === 'noOp') { return affected?.length ? { kind: 'plan', text: '⚠ affected', tone: 'affected', title: 'No planned change of its own' + affectedTitle + '. Check that its references survive.' } : { kind: 'plan', text: 'no change', tone: 'muted', title: 'Not in the latest plan, or no changes planned' }; }
			const symbol: Record<PlanAction, string> = { create: '+ create', update: '~ update', replace: '± replace', delete: '− destroy', read: '↻ read', import: '→ import', noOp: 'no change' };
			return { kind: 'plan', text: symbol[change.action] + (change.instances > 1 ? ' ×' + change.instances : ''), tone: change.action, title: (change.changed.length ? 'Changed: ' + change.changed.slice(0, 8).join(', ') : 'Planned action') + (change.sensitive ? ' · includes sensitive values' : '') + affectedTitle + (plan.stale ? ' · plan is older than this draft' : '') };
		}
		if (presentation.overlay === 'order') { const wave = waves[node.id]; return wave === undefined ? { kind: 'order', text: 'cycle', tone: 'delete', title: 'In a reference cycle; Terraform cannot order it' } : { kind: 'order', text: 'wave ' + (wave + 1), tone: 'order', title: 'Longest prerequisite chain before this resource. Resources in the same wave can be created in parallel; destroy runs in reverse.' }; }
		if (presentation.overlay === 'impact') { const count = impact[node.id] ?? 0; return { kind: 'impact', text: count ? 'used by ' + count : 'leaf', tone: count >= 8 ? 'replace' : count >= 3 ? 'update' : 'muted', title: 'Configured resources downstream of this one. Not an outage or replacement prediction.' }; }
		return undefined;
	}, [changing, report, changesOf, presentation.overlay, overlays, plan, waves, impact, nodesById]);
	const selectedNode = nodesById.get(selectedId);
	const trace = useMemo(() => selectedNode ? traceNodeFromIndex(visibleAdjacency, selectedNode.id) : undefined, [visibleAdjacency, selectedNode]);
	const selectedEdge = snapshot.edges.find(edge => edge.id === selectedEdgeId);
	useEffect(() => { if (selectedEdgeId && !selectedEdge) { setSelectedEdgeId(''); } }, [selectedEdgeId, selectedEdge]);
	const [pathTargetId, setPathTargetId] = useState('');
	useEffect(() => { setPathTargetId(''); }, [selectedId]);
	useEffect(() => { if (pathTargetId && !snapshot.nodes.some(node => node.id === pathTargetId)) { setPathTargetId(''); } }, [pathTargetId, snapshot.nodes]);
	const tracedPath = useMemo<({ direction: 'downstream' | 'upstream'; path: TracedDependencyPath }) | undefined>(() => {
		if (!selectedNode || !pathTargetId || pathTargetId === selectedNode.id) { return undefined; }
		const forward = shortestSnapshotPath(visibleEdges, selectedNode.id, pathTargetId) ?? shortestSnapshotPath(snapshot.edges, selectedNode.id, pathTargetId);
		if (forward) { return { direction: 'downstream', path: forward }; }
		const reverse = shortestSnapshotPath(visibleEdges, pathTargetId, selectedNode.id) ?? shortestSnapshotPath(snapshot.edges, pathTargetId, selectedNode.id);
		if (reverse) { return { direction: 'upstream', path: reverse }; }
		return undefined;
	}, [selectedNode, pathTargetId, visibleEdges, snapshot.edges]);
	const pathNodes = useMemo(() => tracedPath ? new Set(tracedPath.path.nodeIds) : undefined, [tracedPath]);
	const pathEdges = useMemo(() => tracedPath ? new Set(tracedPath.path.hops.map(hop => hop.edgeId)) : undefined, [tracedPath]);

	const rename = useCallback((id: string, name: string) => {
		const resource = architecture.resources.find(item => item.id === id); const renamed = resource && renameResource(resource, name, architecture, !!hasSource?.[id]);
		if (renamed && 'patch' in renamed) { dispatchGraphEdit(onEdit, { type: 'update', id, patch: renamed.patch }); }
	}, [onEdit, architecture, hasSource]);
	const renameProblems = useMemo(() => new Map(architecture.resources.flatMap(resource => { const renamed = renameResource(resource, 'name', architecture, !!hasSource?.[resource.id]); return 'problem' in renamed ? [[resource.id, renamed.problem] as const] : []; })), [architecture, hasSource]);
	const toggleRows = useCallback((id: string) => onPresentation({ type: 'toggleExpanded', id }), [onPresentation]);
	const unpin = useCallback((id: string) => onPresentation({ type: 'unpin', id }), [onPresentation]);

	const tracedPorts = useMemo(() => new Set(visibleEdges.filter(edge => pathEdges ? pathEdges.has(edge.id) : trace?.edges.has(edge.id)).map(edge => edge.targetPort)), [visibleEdges, trace, pathEdges]);
	const computedNodes = useMemo<GraphFlowNode[]>(() => {
		const lanes: LaneNode[] = [...layout.columns, ...layout.lanes].map(lane => ({ id: lane.id, type: 'lane', position: { x: lane.x, y: lane.y }, data: { lane }, draggable: false, selectable: false, focusable: false, connectable: false, deletable: false, zIndex: -2 }));
		const hoveredEdge = hoverEdge ? visibleEdges.find(edge => edge.id === hoverEdge) : undefined;
		const hoveredInput = hoverNode.startsWith('input:') ? snapshot.inputs.find(input => input.id === hoverNode) : undefined;
		const hoverPeers = hoveredInput ? new Set(hoveredInput.consumers.map(consumer => consumer.resourceId)) : hoverNode ? new Set(visibleEdges.flatMap(edge => edge.source === hoverNode ? [edge.target] : edge.target === hoverNode ? [edge.source] : [])) : undefined;
		const cards: CardNode[] = snapshot.nodes.filter(node => layout.positions[node.id]).map(node => {
			const state: CardData['state'] = hoveredEdge ? (node.id === hoveredEdge.source || node.id === hoveredEdge.target ? 'trace' : 'soft')
				: hoverNode && !selectedNode ? (node.id === hoverNode ? 'focus' : hoverPeers!.has(node.id) ? 'trace' : 'soft')
				: !selectedNode ? 'normal'
				: pathNodes ? (node.id === selectedNode.id || node.id === pathTargetId ? 'focus' : pathNodes.has(node.id) ? 'trace' : 'dim')
				: node.id === selectedNode.id ? 'focus' : trace?.upstream.has(node.id) || trace?.downstream.has(node.id) ? 'trace' : 'dim';
			return { id: node.id, type: 'card', position: layout.positions[node.id], selected: node.id === selectedId, draggable: true, connectable: false, deletable: false,
				ariaLabel: node.label + ', ' + node.typeLabel + ', ' + layerLabels[node.layer],
				data: { change: !report ? undefined : changesOf.get(node.id)?.some(item => listedKeys.has(item.key)) ? cardChanges.get(node.id) : null, treeToggle: presentation.layout === 'tree' && treeDescendants[node.id] ? { collapsed: collapsedSet.has(node.id), count: treeDescendants[node.id] } : undefined, onToggleTree: toggleTree, renameProblem: renameProblems.get(node.id), node, lens: presentation.lens, overlay: overlays.byNode[node.id], badge: badgeFor(node), outside: !!spotlight && !spotlight.has(node.id), match: (!query.trim() || matchesQuery(node, query)) && (presentation.lens !== 'security' || !!node.exposure || node.layer === 'security' || node.layer === 'identity' || visibleEdges.some(edge => edge.source === node.id || edge.target === node.id)), compact, expanded: expanded.has(node.id), state, pinned: !!presentation.pins[node.id], tracedPorts, onRename: rename, onEdit: onOpenDetails, onToggleRows: toggleRows, onUnpin: unpin } };
		});
		const ghosts: GhostNode[] = Object.entries(inputLayout.positions).map(([id, position]) => {
			const input = snapshot.inputs.find(item => item.id === id)!;
			const related = id === hoverNode || input.consumers.some(consumer => consumer.resourceId === (hoverNode || selectedId));
			return { id, type: 'ghost', position, draggable: false, selectable: false, connectable: false, deletable: false, focusable: false, ariaLabel: input.address + ', ' + inputKindLabel[input.kind],
				data: { input, state: !(hoverNode || selectedNode) ? 'normal' : related ? 'trace' : 'dim', onSelectConsumer: onSelect } };
		});
		const inputLanes: LaneNode[] = inputLayout.lane ? [{ id: inputLayout.lane.id, type: 'lane', position: { x: inputLayout.lane.x, y: inputLayout.lane.y }, data: { lane: inputLayout.lane }, draggable: false, selectable: false, focusable: false, connectable: false, deletable: false, zIndex: -2 }] : [];
		return [...lanes, ...inputLanes, ...cards, ...ghosts];
	}, [report, changesOf, listedKeys, cardChanges, treeDescendants, collapsedSet, toggleTree, presentation.layout, presentation.lens, inputLayout, onSelect, layout, snapshot, selectedNode, selectedId, trace, pathNodes, pathTargetId, compact, expanded, presentation.pins, tracedPorts, rename, renameProblems, onOpenDetails, toggleRows, unpin, overlays, badgeFor, query, hoverNode, hoverEdge, visibleEdges, spotlight]);
	// Local copy only so React Flow can show a drag in progress. It is rebuilt from layout + pins.
	const [nodes, setNodes] = useState<GraphFlowNode[]>(computedNodes);
	// Keep React Flow's measurements when presentation changes (hover, selection, overlays), otherwise
	// nodes are hidden until re-measured and the graph flickers or blanks.
	useEffect(() => setNodes(current => { const previous = new Map(current.map(node => [node.id, node])); return computedNodes.map(node => { const old = previous.get(node.id); return old?.measured ? { ...node, measured: old.measured } as GraphFlowNode : node; }); }), [computedNodes]);
	const onNodesChange: OnNodesChange<GraphFlowNode> = useCallback(changes => {
		// Never apply removals, additions or replacements; positions are graph-local until a pin is stored.
		if ([...changes].some(change => change.type === 'remove' || change.type === 'add' || change.type === 'replace')) { return; }
		setNodes(current => changes.applyTo(current));
	}, []);

	const edges = useMemo<GraphFlowEdge[]>(() => {
		const cardIds = new Set(Object.keys(layout.positions));
		const visiblePort = (edge: GraphEdge) => {
			if (compact || report) { return 'in'; }
			const node = nodesById.get(edge.target); if (!node) { return 'in'; }
			const { shown } = visiblePortCount(node, expanded.has(node.id));
			return node.ports.slice(0, shown).some(port => port.id === edge.targetPort) ? edge.targetPort : 'in';
		};
		// Pick sides from relative placement so upward and same-band links do not loop around cards.
		const handles = (edge: GraphEdge): [string, string] => {
			const s = layout.positions[edge.source]; const t = layout.positions[edge.target]; const sh = layout.sizes[edge.source].height; const th = layout.sizes[edge.target].height;
			const row = visiblePort(edge);
			if (t.y >= s.y + sh - 4) { return ['out', row]; }
			if (t.y + th <= s.y + 4) { return ['out-top', row === 'in' ? 'in-bottom' : row]; }
			// Same band: neighbours link side to side; distant cards link underneath so lines never cross cards.
			const adjacent = Math.abs(t.x - s.x) <= layout.sizes[edge.source].width + 80;
			if (!adjacent) { return ['out', 'in-bottom']; }
			return t.x >= s.x ? ['out-right', row === 'in' ? 'in-left' : row] : ['out-left', 'in-right'];
		};
		// The ownership tree shows parent links; evidence lines appear only for the selected trace or relationship.
		const treeMode = presentation.layout === 'tree';
		const graphEdges: GraphFlowEdge[] = visibleEdges.filter(edge => cardIds.has(edge.source) && cardIds.has(edge.target) && (!treeMode || trace?.edges.has(edge.id) || pathEdges?.has(edge.id) || edge.id === selectedEdgeId)).map(edge => {
			const [sourceHandle, targetHandle] = handles(edge);
			const hovered = edge.id === hoverEdge || (!!hoverNode && !selectedNode && (edge.source === hoverNode || edge.target === hoverNode));
			const state: EdgeData['state'] = edge.id === selectedEdgeId || edge.id === hoverEdge ? 'selected'
				: hoverEdge ? 'dim'
				: hoverNode && !selectedNode ? (hovered ? 'trace' : 'dim')
				: pathEdges ? (pathEdges.has(edge.id) ? 'trace' : 'dim')
				: !trace ? 'normal' : trace.edges.has(edge.id) ? 'trace' : 'dim';
			const sourceLabel = nodesById.get(edge.source)?.label ?? edge.source;
			return { id: edge.id, type: 'graph', source: edge.source, target: edge.target, sourceHandle, targetHandle, selectable: true, deletable: false, focusable: true, className: spotlight && !(spotlight.has(edge.source) && spotlight.has(edge.target)) ? 'is-outside' : undefined,
				ariaLabel: categoryNames[edge.category] + ' from ' + sourceLabel + ' to ' + (nodesById.get(edge.target)?.label ?? edge.target),
				markerEnd: { type: 'arrowclosed' as never, width: targetHandle === 'in' || targetHandle.startsWith('in-') ? 16 : 11, height: targetHandle === 'in' || targetHandle.startsWith('in-') ? 16 : 11, color: 'var(--tg-edge-' + edge.category + ')' },
				data: { edge, route: presentation.route, state, animate: !reducedMotion && (!!trace || !!pathEdges) && (state === 'trace' || edge.id === selectedEdgeId), label: sourceLabel + ' → ' + [...new Set(edge.evidence.map(item => item.field))].join(', ') + ' · ' + categoryNames[edge.category] } };
		});
		for (const input of snapshot.inputs) {
			if (!inputLayout.positions[input.id]) { continue; }
			for (const consumerId of new Set(input.consumers.map(consumer => consumer.resourceId))) {
				if (!cardIds.has(consumerId)) { continue; }
				// Input lines appear only for the hovered or selected input/consumer, so they never clutter the graph.
				const related = input.id === hoverNode || consumerId === (hoverNode || selectedId);
				if (!related) { continue; }
				const fields = input.consumers.filter(consumer => consumer.resourceId === consumerId).map(consumer => consumer.field);
				graphEdges.push({ id: 'input:' + input.address + '->' + consumerId, type: 'graph', source: input.id, target: consumerId, sourceHandle: 'out', targetHandle: 'in', selectable: false, focusable: false, deletable: false, zIndex: -1,
					data: { input: true, route: presentation.route, state: 'trace', animate: false, label: input.address + ' → ' + fields.join(', ') } });
			}
		}
		if (presentation.layout === 'tree') {
			for (const node of snapshot.nodes) {
				const parent = [...node.scopePath].reverse().find(id => cardIds.has(id));
				if (parent && cardIds.has(node.id)) { const connector = { d: presentation.pins[parent] || presentation.pins[node.id] ? treeConnector({ ...layout.positions[parent], ...layout.sizes[parent] }, { ...layout.positions[node.id], ...layout.sizes[node.id] }).d : treeLinkPath(layout, parent, node.id) }; graphEdges.push({ id: 'tree:' + parent + ':' + node.id, type: 'graph', source: parent, target: node.id, sourceHandle: 'out-right', targetHandle: 'in-left', selectable: false, focusable: false, deletable: false, zIndex: -1, data: { tree: true, d: connector.d, route: presentation.route, state: trace && !(trace.upstream.has(node.id) || node.id === selectedId) ? 'dim' : 'normal', animate: false, label: 'Configured parent' } }); }
			}
		}
		return graphEdges;
	}, [report, inputLayout, visibleEdges, layout, snapshot, nodesById, compact, expanded, selectedEdgeId, trace, pathEdges, presentation.route, presentation.layout, reducedMotion, selectedId, hoverNode, hoverEdge, selectedNode, spotlight]);

	const [relationshipsOf, setRelationshipsOf] = useState('');
	const whyShown = !globe && !!(selectedEdge || selectedNode && (!changing || !listOpen || relationshipsOf === selectedNode.id));
	const listShown = changing && !globe && listOpen && !whyShown;
	// The list covers the right side of the graph, so the view is centred in what is left.
	const room = useMemo(() => listShown ? { ...fitPadding, right: `${listWidth.value + 40}px` as const } : fitPadding, [listShown, listWidth.value]);
	const bounds = useRef<HTMLDivElement>(null);
	const lastFit = useRef<{ flow: ReactFlowInstance<GraphFlowNode, GraphFlowEdge>; key: string } | undefined>(undefined);
	useEffect(() => {
		// Refit when the layout kind, the resources, or (in the parentage tree) which branches are open changes.
		// Opening or closing a branch reflows the whole tree, so the view follows that new shape.
		if (!flow || bundled) { return; }
		const branches = presentation.layout === 'tree' ? presentation.collapsed.join('\n') : '';
		const key = presentation.layout + ':' + presentation.spacing + ':' + presentation.height + ':' + (presentation.focus ? presentation.focus.id + '/' + presentation.focus.depth : '') + ':' + branches + ':' + (report ? 'changes:' : '') + snapshot.nodes.filter(node => !drawn || drawn.has(node.id)).map(node => node.id).join(',');
		if (lastFit.current?.flow === flow && lastFit.current.key === key) { return; }
		const first = !lastFit.current;
		const saved = first ? viewports?.current?.technical : undefined;
		const frame = requestAnimationFrame(() => { lastFit.current = { flow, key }; if (saved) { void flow.setViewport(saved); } else { void flow.fitView({ padding: room, maxZoom: 1, duration: first ? 0 : 280 }); } });
		return () => cancelAnimationFrame(frame);
	}, [bundled, flow, presentation.layout, presentation.spacing, presentation.height, presentation.focus, presentation.collapsed, snapshot.nodes, viewports, report, drawn, room]);

	const [cycleCursor, setCycleCursor] = useState(0);
	const cycleNodeIds = useMemo(() => [...new Set(snapshot.cycles.flat())], [snapshot.cycles]);
	const jumpToGraphNode = useCallback((id: string) => {
		setSelectedEdgeId('');
		onSelect(id);
		if (flow && layout.positions[id]) { void flow.fitView({ nodes: [{ id }], padding: listShown ? room : 0.6, maxZoom: listShown ? 0.9 : 1.1, duration: 240 }); }
	}, [flow, layout.positions, onSelect, listShown, room]);
	const cardIds = useMemo(() => new Map([...changesOf].flatMap(([id, items]) => items.map((item): [string, string] => [item.key, id]))), [changesOf]);
	const cardOfChange = useCallback((item: ResourceChange) => { const node = nodesById.get(cardIds.get(item.key) ?? ''); return node && { id: node.id, label: node.label, icon: node.icon }; }, [cardIds, nodesById]);
	const usedBy = useCallback((id: string) => [...new Set(snapshot.edges.filter(edge => edge.source === id && edge.ordering && !edge.membership).map(edge => edge.target))].map(target => ({ id: target, label: nodesById.get(target)?.label ?? target })), [snapshot.edges, nodesById]);
	const openChange = useCallback((item: ResourceChange | undefined) => {
		setActiveChange(item?.key ?? '');
		const card = item && cardOfChange(item);
		if (card) { jumpToGraphNode(card.id); } else { setSelectedEdgeId(''); onSelect(''); }
	}, [cardOfChange, jumpToGraphNode, onSelect]);
	// Selecting a card opens its changes in the list, even when the filter had left them out.
	useEffect(() => {
		if (!selectedId) { return; }
		const items = changesOf.get(selectedId);
		setActiveChange(current => items?.some(item => item.key === current) ? current : items?.[0]?.key ?? '');
		if (items && !items.some(item => listedKeys.has(item.key))) { setChangeFilter('all'); setChangeQuery(''); }
	}, [selectedId, changesOf]);

	function handleKeys(event: ReactKeyboardEvent) {
		const target = event.target as HTMLElement;
		if (target.matches('input, textarea, select')) { return; }
		if (event.key === 'Escape') { onSelect(''); setSelectedEdgeId(''); setPathTargetId(''); }
		if (event.key === 'Enter' && selectedId && !target.closest('button')) { onOpenDetails(selectedId); }
		if (event.key === 'F2' && selectedId) { (bounds.current?.querySelector(`[data-id="${CSS.escape(selectedId)}"] .tg-card-actions button[title="Rename"]`) as HTMLButtonElement | null)?.click(); }
		if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey && flow) {
			event.preventDefault();
			if (selectedId && layout.positions[selectedId]) { void flow.fitView({ nodes: [{ id: selectedId }], padding: 0.45, maxZoom: 1.1, duration: 240 }); }
			else { void flow.fitView({ padding: room, maxZoom: 1, duration: 240 }); }
			return;
		}
		if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && selectedNode) {
			const neighbours = event.key === 'ArrowLeft'
				? [...new Set(visibleEdges.filter(edge => edge.target === selectedNode.id).map(edge => edge.source))]
				: [...new Set(visibleEdges.filter(edge => edge.source === selectedNode.id).map(edge => edge.target))];
			if (neighbours.length > 0) { event.preventDefault(); event.stopPropagation(); jumpToGraphNode(neighbours[0]); return; }
		}
		// Graph keys never reach project shortcuts such as Delete, Ctrl+D or Ctrl+Z.
		if (['Delete', 'Backspace'].includes(event.key) || (event.ctrlKey || event.metaKey) && ['z', 'y', 'd', 'v', 'x'].includes(event.key.toLowerCase())) { event.preventDefault(); event.stopPropagation(); }
	}

	const [exporting, setExporting] = useState(false);
	const forceNodesRef = useRef<readonly ForceNode[]>([]);
	const exportImage = useCallback(async (format: 'svg' | 'png') => {
		if (!onExportImage) { return; }
		setExporting(true);
		try {
			const lensName = graphLenses.find(item => item.id === presentation.lens)?.label ?? presentation.lens;
			if (presentation.layout === 'force' && forceNodesRef.current.length > 0) {
				const visibleNodes = snapshot.nodes.filter(node => !drawn || drawn.has(node.id));
				const svg = networkGraphSvg({ snapshot, simNodes: forceNodesRef.current, edges: visibleEdges, membership: membershipEdges, network: presentation.network, theme, title: architecture.name + ' · Network graph · ' + lensName, overlays, icons: await graphIcons(visibleNodes), spotlight });
				onExportImage(svg, format);
				return;
			}
			if (presentation.layout === 'bundled') {
				const svg = bundledGraphSvg({ snapshot, edges: visibleEdges, visible: drawn, theme, title: architecture.name + ' · Bundled graph · ' + lensName, spotlight });
				onExportImage(svg, format);
				return;
			}
			const shown = snapshot.nodes.filter(node => layout.positions[node.id]);
			const badges = Object.fromEntries(shown.flatMap(node => { const badge = badgeFor(node); return badge ? [[node.id, badge.text]] : []; }));
			const svg = technicalGraphSvg({ snapshot, layout, edges: presentation.layout === 'tree' ? [] : visibleEdges, inputs: inputLayout, theme, title: architecture.name + ' · Technical graph · ' + lensName, badges, changes: report && cardChanges, icons: await graphIcons(shown), spotlight });
			onExportImage(svg, format);
		} finally { setExporting(false); }
	}, [onExportImage, snapshot, layout, badgeFor, presentation.lens, presentation.layout, presentation.network, visibleEdges, membershipEdges, overlays, drawn, inputLayout, theme, architecture.name, spotlight, report, cardChanges]);
	const pinCount = Object.keys(presentation.pins).length;
	const categoriesShown = categoryOrder.filter(category => visibleEdges.some(edge => edge.category === category));
	return <main ref={bounds} tabIndex={0} className={'canvas technical-graph theme-' + theme + (compact ? ' is-compact-view' : '') + (globe ? ' is-globe' : '')} data-read-only="true" data-graph="technical" aria-label="Technical graph" onKeyDownCapture={handleKeys}>
		{globe ? <TechnicalGlobe architecture={architecture} snapshot={snapshot} edges={visibleEdges} overlays={overlays.byNode} theme={theme} selectedId={selectedId} onSelect={id => { setSelectedEdgeId(''); onSelect(id); }} onOpenDetails={onOpenDetails} onEdit={action => { dispatchGraphEdit(onEdit, action); }} /> :
		presentation.layout === 'force' ? <ForceGraph spotlight={spotlight} onSpotlight={id => onPresentation({ type: 'set', patch: { spotlight: id || undefined } })} snapshot={snapshot} edges={visibleEdges} membership={membershipEdges} visible={drawn} selectedId={selectedId} pathTargetId={pathTargetId} pathNodes={pathNodes} pathEdges={pathEdges} pathDirection={tracedPath?.direction} query={query} overlays={overlays} network={presentation.network} nodesRef={forceNodesRef} onSelect={id => { setSelectedEdgeId(''); onSelect(id); }} onOpenDetails={onOpenDetails} reducedMotion={reducedMotion} /> :
		bundled ? <BundledGraph spotlight={spotlight} snapshot={snapshot} edges={visibleEdges} visible={drawn} selectedId={selectedId} pathTargetId={pathTargetId} pathNodes={pathNodes} pathEdges={pathEdges} pathDirection={tracedPath?.direction} query={query} onSelect={id => { setSelectedEdgeId(''); onSelect(id); }} onOpenDetails={onOpenDetails} reducedMotion={reducedMotion} /> :
		<ReactFlow<GraphFlowNode, GraphFlowEdge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
			onInit={instance => { setFlow(instance); onInit?.(instance); setZoom(instance.getZoom()); }}
			onNodesChange={onNodesChange}
			onNodeDragStop={(_, node) => { if (node.type === 'card') { onPresentation({ type: 'pin', id: node.id, position: node.position }); } }}
			onNodeClick={(_, node) => { if (node.type === 'card') { setSelectedEdgeId(''); onSelect(node.id); } }}
			onNodeDoubleClick={(_, node) => { if (node.type === 'card') { onOpenDetails(node.id); } }}
			onNodeMouseEnter={(_, node) => { if (node.type === 'card' || node.type === 'ghost') { setHoverNode(node.id); } }} onNodeMouseLeave={() => setHoverNode('')}
			onEdgeMouseEnter={(_, edge) => { if (!edge.id.startsWith('tree:')) { setHoverEdge(edge.id); } }} onEdgeMouseLeave={() => setHoverEdge('')}
			onEdgeClick={(_, edge) => { if (!edge.id.startsWith('tree:')) { setSelectedEdgeId(edge.id); } }}
			onPaneClick={() => { onSelect(''); setSelectedEdgeId(''); }}
			onMove={(_, viewport) => setZoom(current => Math.abs(current - viewport.zoom) > 0.02 ? viewport.zoom : current)}
			onMoveEnd={(_, viewport) => { if (viewports?.current) { viewports.current.technical = viewport; } }}
			nodesConnectable={false} edgesFocusable elementsSelectable deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}
			minZoom={0.08} maxZoom={2.5} proOptions={{ hideAttribution: true }} onlyRenderVisibleElements={snapshot.nodes.length > 300}>
			<LaneRuler lanes={[...(inputLayout.lane ? [inputLayout.lane] : []), ...layout.lanes.filter(lane => lane.kind === 'layer')]} />
			<Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--grid-dot)" bgColor="var(--canvas)" />
			{showMiniMap && <MiniMap pannable zoomable nodeColor={node => node.type === 'lane' ? 'transparent' : 'var(--tg-mini)'} />}
		</ReactFlow>}
		{presentation.layout === 'force' && <div className="tg-spread-float"><SpreadDial value={presentation.network.spread} onChange={spread => onPresentation({ type: 'set', patch: { network: { ...presentation.network, spread } } })} /></div>}
		<div className="tg-toolbar tg-rail" role="toolbar" aria-label="Technical graph view options" aria-orientation="vertical">
			<label className="tg-search" data-tip="Find resource (Enter to jump)"><Search size={15} /><input aria-label="Find resource" placeholder="Find resource, address or file" value={query} onChange={event => setQuery(event.target.value)}
				onKeyDown={event => { if (event.key === 'Enter') { const hit = snapshot.nodes.find(node => layout.positions[node.id] && matchesQuery(node, query)); if (hit) { onSelect(hit.id); void flow?.fitView({ nodes: [{ id: hit.id }], padding: 0.6, maxZoom: 1.1, duration: 260 }); } } if (event.key === 'Escape') { setQuery(''); } }} />
				{query && <button className="tg-icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={12} /></button>}</label>
			<div className="tg-segment" role="radiogroup" aria-label="Lens">
				{graphLenses.map(lens => { const Icon = lensIcons[lens.id]; return <button key={lens.id} role="radio" aria-checked={presentation.lens === lens.id} aria-label={lens.label} data-tip={lens.label + ' · ' + lens.hint} onClick={() => onPresentation({ type: 'set', patch: { lens: lens.id } })}><Icon size={15} strokeWidth={1.8} /></button>; })}
			</div>
			<div className="tg-segment tg-layouts" role="radiogroup" aria-label="Graph layout">
				{graphLayouts.map(item => <button key={item.id} role="radio" aria-checked={presentation.layout === item.id} aria-label={item.label} data-tip={item.label + ' · ' + item.hint} onClick={() => onPresentation({ type: 'set', patch: { layout: item.id } })}><item.icon size={15} strokeWidth={1.8} /><span>{item.short}</span></button>)}
			</div>
			{scopeChoices.length > 1 && <label className={'tg-scope-pick' + (spotlight ? ' is-active' : '')} data-tip={'Spotlight scope: ' + (scopeChoices.find(choice => choice.id === presentation.spotlight)?.label ?? 'all scopes') + ' · everything outside it dims softly'}><Crosshair size={15} /><select aria-label="Spotlight scope" value={presentation.spotlight ?? ''} onChange={event => onPresentation({ type: 'set', patch: { spotlight: event.target.value || undefined } })}>
				<option value="">All scopes</option>{scopeChoices.map(choice => <option key={choice.id} value={choice.id}>{choice.label} ({choice.members})</option>)}</select>{spotlight && <button className="tg-icon-button" aria-label="Show every scope" title="Show every scope" onClick={() => onPresentation({ type: 'set', patch: { spotlight: undefined } })}><X size={12} /></button>}</label>}
			<label className={'tg-overlay-pick' + (presentation.overlay !== 'none' && !changing ? ' is-active' : '')} data-tip={'Card overlay: ' + ({ none: 'none', plan: 'changes before deployment', order: 'apply order', impact: 'dependents' } as Record<string, string>)[presentation.overlay]}><Layers size={15} /><select aria-label="Card overlay" value={presentation.overlay} onChange={event => onPresentation({ type: 'set', patch: { overlay: event.target.value as GraphPresentation['overlay'] } })}>
				<option value="none">No overlay</option><option value="plan">{changes ? 'Changes before deployment' : 'Plan actions' + (plan ? '' : ' (no plan)')}</option><option value="order">Apply order</option><option value="impact">Dependents</option></select></label>
			{changes && <button className="tg-text-button" aria-pressed={changing} aria-label="Changes before deployment" data-tip={changing ? listOpen ? 'Hide the changes' : 'Show the list of changes' : 'Changes before deployment · the old and new value of every setting'} onClick={() => {
				if (changing && !listOpen) { setListOpen(true); setRelationshipsOf(''); return; }
				setListOpen(true);
				onPresentation({ type: 'set', patch: { overlay: changing ? 'none' : 'plan', ...(globe && !changing ? { layout: 'layers' } : {}) } });
			}}><GitCompareArrows size={15} />{!!changes.report?.items.length && <small>{changes.report.items.length}</small>}</button>}
			<details className="tg-view-menu"><summary className="tg-text-button" aria-label="View options" data-tip="View options"><SlidersHorizontal size={15} /></summary>
				<div className="tg-view-panel">
					{presentation.layout === 'force' ? <NetworkControls value={presentation.network} onChange={patch => onPresentation({ type: 'set', patch: { network: { ...presentation.network, ...patch } } })} /> : <>
					<label>Routes<select aria-label="Route style" value={presentation.route} onChange={event => onPresentation({ type: 'set', patch: { route: event.target.value as RouteStyle } })}>
				<option value="curved">Curved</option><option value="orthogonal">Orthogonal</option><option value="straight">Straight</option></select></label>
					<label>Spacing<select aria-label="Graph spacing" value={String(presentation.spacing)} onChange={event => onPresentation({ type: 'set', patch: { spacing: event.target.value === 'auto' ? 'auto' : Number(event.target.value) } })}>
						<option value="auto">Auto (by line density)</option><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option><option value="200">200%</option></select></label>
					<label>Height<select aria-label="Graph height" value={String(presentation.height)} onChange={event => onPresentation({ type: 'set', patch: { height: Number(event.target.value) } })}>
						{[100, 125, 150, 200, 250, 300].map(value => <option key={value} value={value}>{value}%</option>)}</select></label>
					<label>Detail<select aria-label="Card detail" value={presentation.density} onChange={event => onPresentation({ type: 'set', patch: { density: event.target.value as GraphPresentation['density'] } })}>
				<option value="auto">Auto</option><option value="detailed">Detailed</option><option value="compact">Compact</option></select></label>
					</>}
					{!bundled && <button className="tg-text-button" aria-pressed={showMiniMap} onClick={() => setMiniMapOverride(!showMiniMap)}>Minimap</button>}
					<button className="tg-text-button" aria-pressed={presentation.showMembership} title="Show resource group membership as lines (otherwise shown on each card)" onClick={() => onPresentation({ type: 'set', patch: { showMembership: !presentation.showMembership } })}>Membership</button>
					<button className="tg-text-button" aria-pressed={presentation.showInputs} disabled={!snapshot.inputs.length} title={snapshot.inputs.length ? 'Show variables, locals and data sources as ghost cards above the graph' : 'No var., local. or data. references in this draft'} onClick={() => onPresentation({ type: 'set', patch: { showInputs: !presentation.showInputs } })}>Inputs{snapshot.inputs.length ? ' (' + snapshot.inputs.length + ')' : ''}</button>
					{onExportImage && <div className="tg-export-row"><span>Save image</span><button className="tg-text-button" disabled={exporting} onClick={() => void exportImage('svg')}>SVG</button><button className="tg-text-button" disabled={exporting} onClick={() => void exportImage('png')}>PNG</button></div>}
				</div>
			</details>
			{presentation.focus && <button className="tg-text-button" aria-pressed="true" aria-label="Show the whole graph again" data-tip={'Focused on ' + (snapshot.nodes.find(node => node.id === presentation.focus!.id)?.label ?? 'resource') + ' · click to show the whole graph'} onClick={() => onPresentation({ type: 'set', patch: { focus: undefined } })}><Crosshair size={15} /></button>}
			{pinCount > 0 && <button className="tg-text-button" onClick={() => onPresentation({ type: 'clearPins' })} aria-label={'Reset ' + pinCount + ' pin' + (pinCount === 1 ? '' : 's')} data-tip={'Reset ' + pinCount + ' pin' + (pinCount === 1 ? '' : 's') + ' · return pinned cards to the automatic layout'}><RotateCcw size={15} /><small>{pinCount}</small></button>}
		</div>
		<div className="tg-legend" aria-label="Relationship legend">
			{categoriesShown.map(category => <span key={category} className={'tg-legend-item tg-cat-' + category}><i />{categoryNames[category]}</span>)}
			{!bundled && <span className="tg-legend-note"><Pin size={11} />Drag to pin · graph only</span>}
		</div>
		{!bundled && <div className="tg-zoom" role="group" aria-label="Zoom">
			<button aria-label="Zoom out" onClick={() => void flow?.zoomOut({ duration: 160 })}><Minus size={14} /></button>
			<span>{Math.round(zoom * 100)}%</span>
			<button aria-label="Zoom in" onClick={() => void flow?.zoomIn({ duration: 160 })}><Plus size={14} /></button>
			<button aria-label="Fit graph" title="Fit graph" onClick={() => void flow?.fitView({ padding: room, maxZoom: 1, duration: 240 })}><Scan size={14} /></button>
		</div>}
		{listShown && <ChangesPanel changes={changes} width={listWidth} listed={listedChanges} filter={changeFilter} onFilter={setChangeFilter} query={changeQuery} onQuery={setChangeQuery}
			active={activeChange} onActive={openChange} unchanged={selectedNode && !changesOf.has(selectedNode.id) ? { id: selectedNode.id, label: selectedNode.label } : undefined}
			allOpen={allChangesOpen} onAllOpen={setAllChangesOpen} onlyChanged={onlyChangedNow} onOnlyChanged={setOnlyChanged}
			cardOf={cardOfChange} usedBy={usedBy} onJump={jumpToGraphNode} onRelationships={id => { onSelect(id); setRelationshipsOf(id); }} onClose={() => setListOpen(false)} />}
		{whyShown && <WhyPanel snapshot={snapshot} edge={selectedEdge} node={selectedEdge ? undefined : selectedNode} trace={trace} overlay={selectedNode ? overlays.byNode[selectedNode.id] : undefined} wave={selectedNode ? waves[selectedNode.id] : undefined}
			focused={!!selectedNode && presentation.focus?.id === selectedNode.id} onFocus={id => onPresentation({ type: 'set', patch: { focus: presentation.focus?.id === id ? undefined : { id, depth: 2 } } })}
			onOpenSource={onOpenSource} hasSource={hasSource}
			sourceRevision={sourceRevision} draftModified={draftModified} ephemeralSnapshotKey={ephemeralSnapshotKey} liveBufferState={liveBufferState} includeMembership={presentation.showMembership}
			moduleInspections={moduleInspections} onInspectModule={onInspectModule}
			pathTargetId={pathTargetId} onPathTarget={setPathTargetId} tracedPath={tracedPath}
			onEdit={onOpenDetails} onSelect={id => { setSelectedEdgeId(''); onSelect(id); }} onSelectEdge={setSelectedEdgeId} onClose={() => { setSelectedEdgeId(''); setPathTargetId(''); setRelationshipsOf(''); if (!changing || !listOpen) { onSelect(''); } }} />}
		{presentation.overlay === 'plan' && !changes && <div className="tg-banner tg-banner-info" role="status">{!plan ? 'No plan yet. Run Plan from Issues to see create, update, replace and destroy actions.' : (plan.stale ? 'Plan is older than this draft; actions may have changed. ' : 'Latest plan. ') + (overlays.unmatchedPlan ? overlays.unmatchedPlan + ' planned change' + (overlays.unmatchedPlan === 1 ? '' : 's') + ' are in modules or resources not drawn here.' : '')}</div>}
		{snapshot.cycles.length > 0 && <div className="tg-banner" role="status"><AlertTriangle size={14} /><span>{snapshot.cycles.length} configured reference cycle{snapshot.cycles.length === 1 ? '' : 's'} — Terraform cannot order {cycleNodeIds.length} resources.</span>{cycleNodeIds.length > 0 && <button type="button" className="tg-link" onClick={() => { const id = cycleNodeIds[cycleCursor % cycleNodeIds.length]; setCycleCursor(value => value + 1); jumpToGraphNode(id); }}>Inspect cycle</button>}</div>}
	</main>;
});

const WHY_WIDTH_KEY = 'cloudforge.technicalGraph.detailsWidth';
const WHY_MIN_WIDTH = 280;
const WHY_MAX_WIDTH = 640;
/** Wider on large screens, where a 320 px card cut long Terraform addresses off. */
const WHY_DEFAULT_WIDTH = typeof window !== 'undefined' && window.innerWidth >= 1600 ? 400 : 340;

function WhyPanel({ snapshot, edge, node, trace, overlay, wave, focused, onFocus, onOpenSource, hasSource, sourceRevision, draftModified, ephemeralSnapshotKey, liveBufferState, includeMembership, moduleInspections, onInspectModule, pathTargetId, onPathTarget, tracedPath, onEdit, onSelect, onSelectEdge, onClose }: { snapshot: TechnicalGraphSnapshot; edge?: GraphEdge; node?: GraphNode; trace?: ReturnType<typeof traceNode>; overlay?: NodeOverlay; wave?: number; focused: boolean; onFocus: (id: string) => void; onOpenSource?: (id: string) => void; hasSource: Readonly<Record<string, boolean>>; sourceRevision?: string; draftModified?: boolean; ephemeralSnapshotKey?: string; liveBufferState?: 'live' | 'partial' | 'invalid-stale' | 'stale'; includeMembership: boolean; moduleInspections?: Readonly<Record<string, GraphModuleInspectionEntry>>; onInspectModule?: (modulePath: readonly string[]) => void; pathTargetId: string; onPathTarget: (id: string) => void; tracedPath?: { direction: 'downstream' | 'upstream'; path: TracedDependencyPath }; onEdit: (id: string) => void; onSelect: (id: string) => void; onSelectEdge: (edgeId: string) => void; onClose: () => void }) {
	// The card can be widened or narrowed by dragging its left edge; the width is remembered per browser.
	const [panelWidth, setPanelWidth] = useState<number>(() => {
		try { const saved = Number(localStorage.getItem(WHY_WIDTH_KEY)); return saved >= WHY_MIN_WIDTH && saved <= WHY_MAX_WIDTH ? saved : WHY_DEFAULT_WIDTH; } catch { return WHY_DEFAULT_WIDTH; }
	});
	const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
		event.preventDefault();
		const startX = event.clientX;
		const startWidth = panelWidth;
		let latest = startWidth;
		const move = (moveEvent: PointerEvent) => { latest = Math.round(Math.min(WHY_MAX_WIDTH, Math.max(WHY_MIN_WIDTH, startWidth + startX - moveEvent.clientX))); setPanelWidth(latest); };
		const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); try { localStorage.setItem(WHY_WIDTH_KEY, String(latest)); } catch { /* storage unavailable */ } };
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
	};
	const nudgeWidth = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const step = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0;
		if (!step) { return; }
		event.preventDefault();
		const next = Math.min(WHY_MAX_WIDTH, Math.max(WHY_MIN_WIDTH, panelWidth + step));
		setPanelWidth(next);
		try { localStorage.setItem(WHY_WIDTH_KEY, String(next)); } catch { /* storage unavailable */ }
	};
	const resizeHandle = <div className="tg-why-resize" role="separator" aria-orientation="vertical" aria-label="Resize details" aria-valuemin={WHY_MIN_WIDTH} aria-valuemax={WHY_MAX_WIDTH} aria-valuenow={panelWidth} tabIndex={0} onPointerDown={startResize} onKeyDown={nudgeWidth} />;
	const panelStyle = { '--tg-why-width': panelWidth + 'px' } as CSSProperties;
	const [modulePath, setModulePath] = useState<readonly string[]>(() => node?.module ? [node.name] : []);
	useEffect(() => { setModulePath(node?.module ? [node.name] : []); }, [node?.id, node?.name, node?.module]);
	const label = (id: string) => snapshot.nodes.find(item => item.id === id)?.label ?? id;
	if (edge) {
		const summary = summarizeEdgeProvenance(edge, { sourceRevision, draftModified, ephemeralSnapshotKey, liveBufferState });
		const canOpenConsumerSource = !!onOpenSource && !!hasSource[edge.target];
		return <aside className="tg-why" aria-label="Why this relationship exists" style={panelStyle}>
			{resizeHandle}
			<header>
				<div className="tg-why-edge-head">
					<span className={'tg-why-kind tg-cat-' + edge.category}>{categoryNames[edge.category]}</span>
					<span className={'tg-why-provenance tg-prov-' + summary.provenanceClass}>{summary.provenanceLabel}</span>
				</div>
				<button className="tg-icon-button" aria-label="Close" onClick={onClose}>×</button>
			</header>
			<p className="tg-why-path"><button type="button" onClick={() => onSelect(edge.source)}>{label(edge.source)}</button><span>→</span><button type="button" onClick={() => onSelect(edge.target)}>{label(edge.target)}</button></p>
			<p className={'tg-why-freshness tg-fresh-' + summary.freshness}>{summary.freshnessNote}</p>
			<p className="tg-why-facet">{edge.ordering ? 'Creates Terraform ordering: the prerequisite is created first.' : 'No ordering facet.'}</p>
			<div className="tg-why-actions">
				<button type="button" onClick={() => onEdit(edge.target)}><Pencil size={13} />Edit consumer</button>
				{canOpenConsumerSource && <button type="button" onClick={() => onOpenSource!(edge.target)}><FileCode2 size={13} />Source</button>}
			</div>
			{summary.evidence.map((item, index) => <div key={item.field + ':' + item.origin + ':' + index} className="tg-why-evidence">
				<code>{item.field}</code>
				{item.expression && <code className={'tg-why-expr' + (item.redacted ? ' is-redacted' : '')}>{item.expression}</code>}
				<p>{item.meaning}</p>
				<small>{item.originLabel}{item.sourceKey ? ' · ' + item.sourceKey : ''}</small>
			</div>)}
			<p className="tg-why-boundary">{summary.boundaryNote}</p>
		</aside>;
	}
	if (!node) { return null; }
	const relationshipEvidence = nodeRelationshipEvidenceList(snapshot, node.id, { includeMembership });
	const canOpenNodeSource = !!onOpenSource && !!hasSource[node.id];
	const activeModulePath = node.module ? (modulePath.length > 0 ? modulePath : [node.name]) : [];
	const activeModuleKey = activeModulePath.join('.');
	const activeModuleState = activeModuleKey ? moduleInspections?.[activeModuleKey] : undefined;
	const activeInspection = activeModuleState?.inspection ?? null;
	const drillModule = (nextPath: readonly string[]) => {
		setModulePath(nextPath);
		const nextKey = nextPath.join('.');
		if (onInspectModule && !moduleInspections?.[nextKey]?.inspection && !moduleInspections?.[nextKey]?.loading) {
			onInspectModule(nextPath);
		}
	};
	const profile = resourceIntelligence(node.type);
	const scope = node.scope ? label(node.scope) : undefined;
	const nodePatterns = snapshot.patterns.filter(pattern => pattern.memberNodeIds.includes(node.id));
	const nodeFindings = snapshotTroubleshootingFindings(snapshot).filter(finding => finding.nodeIds.includes(node.id) && finding.kind !== 'ordering-cycle');
	const nodeCycle = snapshot.cycles.find(cycle => cycle.includes(node.id));
	const directUses = [...new Set(snapshot.edges.filter(item => item.target === node.id && !item.membership).map(item => item.source))];
	const directUsedBy = [...new Set(snapshot.edges.filter(item => item.source === node.id && !item.membership).map(item => item.target))];
	return <aside className="tg-why" aria-label={'Relationships of ' + node.label} style={panelStyle}>
		{resizeHandle}
		<header><div><strong>{node.label}</strong><code>{node.address}</code></div><button className="tg-icon-button" aria-label="Close" onClick={onClose}>×</button></header>
		<dl>
			<dt>Role</dt><dd>{layerLabels[node.layer]}{scope ? ' · in ' + scope : ''}</dd>
			{node.module?.source && <><dt>Module</dt><dd><code>{node.module.source}</code></dd></>}
			<dt>Uses</dt><dd>{trace?.upstream.size ?? 0} prerequisite{trace?.upstream.size === 1 ? '' : 's'}{directUses.length > 0 && <span className="tg-why-peers"> ({directUses.slice(0, 4).map(id => <button key={id} className="tg-link" onClick={() => onSelect(id)}>{label(id)}</button>)}{directUses.length > 4 ? `+${directUses.length - 4}` : ''})</span>}</dd>
			<dt>Used by</dt><dd>{trace?.downstream.size ?? 0} configured dependent{trace?.downstream.size === 1 ? '' : 's'}{directUsedBy.length > 0 && <span className="tg-why-peers"> ({directUsedBy.slice(0, 4).map(id => <button key={id} className="tg-link" onClick={() => onSelect(id)}>{label(id)}</button>)}{directUsedBy.length > 4 ? `+${directUsedBy.length - 4}` : ''})</span>}</dd>
			<dt>Apply wave</dt><dd>{wave === undefined ? 'cycle — cannot be ordered' : wave + 1}</dd>
			<dt>Shared category</dt><dd>{node.blastRadiusCategory}</dd>
			{!!overlay?.affectedBy?.length && <><dt>Affected by</dt><dd>{overlay.affectedBy.map(id => <button key={id} className="tg-link" onClick={() => onSelect(id)}>{snapshot.nodes.find(item => item.id === id)?.label ?? id}</button>)} <span className="tg-muted">(planned replace or destroy upstream)</span></dd></>}
			{overlay?.plan && <><dt>Planned</dt><dd>{overlay.plan.action}{overlay.plan.instances > 1 ? ' ×' + overlay.plan.instances : ''}{overlay.plan.changed.length ? ' · ' + overlay.plan.changed.slice(0, 6).join(', ') : ''}{overlay.plan.sensitive ? ' · sensitive values' : ''}</dd></>}
			{node.sourceFile && <><dt>Source</dt><dd>{node.sourceFile}{node.sourceLine ? ':' + node.sourceLine : ''}</dd></>}
		</dl>
		<div className="tg-why-actions">
			<button onClick={() => onFocus(node.id)} aria-pressed={focused}><Crosshair size={13} />{focused ? 'Show all' : 'Focus 2 hops'}</button>
			<button onClick={() => onEdit(node.id)}><Pencil size={13} />Edit</button>
			{canOpenNodeSource && <button onClick={() => onOpenSource!(node.id)}><FileCode2 size={13} />Source</button>}
		</div>
		{snapshot.nodes.length > 1 && <details className="tg-why-pathfind" key={node.id}>
			<summary>Trace path to…{tracedPath ? ` (${tracedPath.path.length} hop${tracedPath.path.length === 1 ? '' : 's'})` : ''}</summary>
			<div className="tg-why-pathfind-body">
				<div className="tg-why-pathfind-pick">
					<select aria-label="Trace dependency path to resource" value={pathTargetId} onChange={event => onPathTarget(event.target.value)}>
						<option value="">Choose a resource…</option>
						{snapshot.nodes.filter(item => item.id !== node.id).sort((a, b) => a.label.localeCompare(b.label)).map(item => <option key={item.id} value={item.id}>{item.label} · {item.typeLabel}</option>)}
					</select>
					{pathTargetId && <button type="button" className="tg-icon-button" aria-label="Clear traced path" title="Clear traced path" onClick={() => onPathTarget('')}><X size={12} /></button>}
				</div>
				{pathTargetId && !tracedPath && <p className="tg-muted">No directed dependency path between these resources.</p>}
				{tracedPath && <>
					<p className="tg-muted">{tracedPath.path.length} hop{tracedPath.path.length === 1 ? '' : 's'} · {tracedPath.direction === 'downstream' ? label(node.id) + ' → ' + label(pathTargetId) : label(pathTargetId) + ' → ' + label(node.id)}</p>
					<ol className="tg-why-pathfind-hops" aria-label="Shortest dependency path">
						{tracedPath.path.hops.map(hop => {
							const sanitized = sanitizeEvidenceExpression(hop.primaryField, hop.expression);
							return <li key={hop.edgeId}>
								<div className="tg-why-pathfind-step">
									<button type="button" className="tg-link" onClick={() => onSelect(hop.fromId)}>{label(hop.fromId)}</button>
									<span>→</span>
									<button type="button" className="tg-link" onClick={() => onSelect(hop.toId)}>{label(hop.toId)}</button>
								</div>
								<div className="tg-why-pathfind-meta">
									<code>{hop.primaryField}</code>
									<span className={'tg-why-kind tg-cat-' + hop.category}>{categoryNames[hop.category]}</span>
									{sanitized.text && <code className={'tg-why-expr' + (sanitized.redacted ? ' is-redacted' : '')}>{sanitized.text}</code>}
								</div>
							</li>;
						})}
					</ol>
				</>}
			</div>
		</details>}
		<details className="tg-why-edges" key={'edges-' + node.id}>
			<summary>Relationship evidence ({relationshipEvidence.total})</summary>
			<div className="tg-why-edges-body">
				{relationshipEvidence.total === 0 ? (
					<p className="tg-muted">No evidenced relationships in this view{!includeMembership ? ' (enable Membership in View options to include resource-group scope links)' : ''}.</p>
				) : <>
					{relationshipEvidence.uses.length > 0 && <div className="tg-why-edge-group">
						<strong>Uses ({relationshipEvidence.uses.length})</strong>
						<ul>
							{relationshipEvidence.uses.map(item => <li key={item.edgeId}>
								<button type="button" className="tg-why-edge-btn" onClick={() => onSelectEdge(item.edgeId)}>
									<span className="tg-why-edge-peer">{item.peerLabel}</span>
									<span className="tg-why-edge-meta">
										<code>{item.primaryField}</code>
										<span className={'tg-why-provenance tg-prov-' + item.provenanceClass}>{item.provenanceLabel}</span>
									</span>
								</button>
							</li>)}
						</ul>
					</div>}
					{relationshipEvidence.usedBy.length > 0 && <div className="tg-why-edge-group">
						<strong>Used by ({relationshipEvidence.usedBy.length})</strong>
						<ul>
							{relationshipEvidence.usedBy.map(item => <li key={item.edgeId}>
								<button type="button" className="tg-why-edge-btn" onClick={() => onSelectEdge(item.edgeId)}>
									<span className="tg-why-edge-peer">{item.peerLabel}</span>
									<span className="tg-why-edge-meta">
										<code>{item.primaryField}</code>
										<span className={'tg-why-provenance tg-prov-' + item.provenanceClass}>{item.provenanceLabel}</span>
									</span>
								</button>
							</li>)}
						</ul>
					</div>}
				</>}
			</div>
		</details>
		{node.module && onInspectModule && <div className="tg-why-module" aria-label="Module inspection">
			<div className="tg-why-pattern-head">
				<strong>Module drill-down</strong>
				<button type="button" className="tg-link" disabled={!!activeModuleState?.loading} onClick={() => onInspectModule(activeModulePath)}>
					{activeModuleState?.loading ? 'Inspecting…' : activeInspection ? 'Refresh' : 'Inspect module'}
				</button>
			</div>
			{activeModulePath.length > 1 && <p className="tg-why-module-crumb">
				{activeModulePath.map((segment, index) => <span key={segment + index}>{index > 0 ? ' › ' : ''}{index < activeModulePath.length - 1 ? <button type="button" className="tg-link" onClick={() => drillModule(activeModulePath.slice(0, index + 1))}>module.{segment}</button> : <code>module.{segment}</code>}</span>)}
			</p>}
			{activeModuleState?.error && <p className="tg-why-warn"><AlertTriangle size={12} /><span>{activeModuleState.error}</span></p>}
			{activeInspection && <>
				<p className="tg-muted"><code>{activeInspection.sourceKind}</code> · <code>{activeInspection.source}</code> ({activeInspection.status})</p>
				{activeInspection.graph && <div className="tg-why-module-list">
					<strong>Internal resources ({activeInspection.graph.nodes.length}) · {activeInspection.graph.edges.length} link{activeInspection.graph.edges.length === 1 ? '' : 's'}</strong>
					{activeInspection.graph.nodes.length > 0 && <ul>
						{activeInspection.graph.nodes.slice(0, 8).map(item => <li key={item.id}><code>{item.resourceType ? item.resourceType + '.' + item.name : item.kind + '.' + item.name}</code></li>)}
						{activeInspection.graph.nodes.length > 8 && <li className="tg-muted">+{activeInspection.graph.nodes.length - 8} more</li>}
					</ul>}
				</div>}
				{activeInspection.variables.length > 0 && <div className="tg-why-module-list">
					<strong>Inputs ({activeInspection.variables.length})</strong>
					<ul>
						{activeInspection.variables.slice(0, 8).map(item => <li key={item.name}><code>{item.name}</code>{item.typeExpr ? ' · ' + item.typeExpr : ''}{activeInspection.passedInputs.includes(item.name) ? ' · passed' : item.required ? ' · required' : ''}{item.sensitive ? ' · sensitive' : ''}</li>)}
						{activeInspection.variables.length > 8 && <li className="tg-muted">+{activeInspection.variables.length - 8} more</li>}
					</ul>
				</div>}
				{activeInspection.outputs.length > 0 && <div className="tg-why-module-list">
					<strong>Outputs ({activeInspection.outputs.length})</strong>
					<ul>
						{activeInspection.outputs.slice(0, 8).map(item => <li key={item.name}><code>{item.name}</code>{item.sensitive ? ' · sensitive' : ''}</li>)}
						{activeInspection.outputs.length > 8 && <li className="tg-muted">+{activeInspection.outputs.length - 8} more</li>}
					</ul>
				</div>}
				{activeInspection.childModules.length > 0 && <div className="tg-why-module-list">
					<strong>Nested child modules ({activeInspection.childModules.length})</strong>
					<ul>
						{activeInspection.childModules.slice(0, 8).map(child => <li key={child.name}><button type="button" className="tg-link" onClick={() => drillModule([...activeModulePath, child.name])}>module.{child.name}</button> <span className="tg-muted">({child.isLocal ? 'local' : 'external'})</span></li>)}
					</ul>
				</div>}
			</>}
		</div>}
		{nodePatterns.length > 0 && <div className="tg-why-patterns" aria-label="Detected topology patterns">
			{nodePatterns.map(pattern => {
				const peers = pattern.memberNodeIds.filter(id => id !== node.id);
				return <div key={pattern.id} className="tg-why-pattern">
					<div className="tg-why-pattern-head"><strong>{pattern.title}</strong><span className="tg-chip">{pattern.roles[node.id] ?? 'member'}</span></div>
					<p>{pattern.evidenceSummary}</p>
					{peers.length > 0 && <p className="tg-why-pattern-peers">{peers.slice(0, 5).map(id => <button key={id} className="tg-link" onClick={() => onSelect(id)}>{label(id)}</button>)}{peers.length > 5 ? <span className="tg-muted">+{peers.length - 5} more</span> : null}</p>}
					<small className="tg-muted">{pattern.caveat}</small>
				</div>;
			})}
		</div>}
		{overlay?.messages.length ? <ul className="tg-why-issues">{overlay.messages.slice(0, 5).map((item, index) => <li key={index} className={'tg-issue-' + item.severity}>{item.severity === 'error' ? <AlertCircle size={12} /> : <AlertTriangle size={12} />}<span>{item.message}</span></li>)}{overlay.messages.length > 5 && <li>{overlay.messages.length - 5} more in Issues</li>}</ul> : null}
		{node.inCycle && <p className="tg-why-warn"><AlertTriangle size={13} /><span>Part of a reference cycle{nodeCycle ? <> ({nodeCycle.map(id => <button key={id} className="tg-link" onClick={() => onSelect(id)}>{label(id)}</button>)})</> : null}. Break one reference or move a rule into its own resource.</span></p>}
		{nodeFindings.length > 0 && <ul className="tg-why-issues" aria-label="Evidence checks">{nodeFindings.slice(0, 3).map(finding => <li key={finding.id} className={'tg-issue-' + finding.severity}>{finding.severity === 'warning' ? <AlertTriangle size={12} /> : <AlertCircle size={12} />}<span><strong>{finding.title}:</strong> {finding.detail}</span></li>)}</ul>}
		{(snapshot.boundaries.mixedProviders || snapshot.boundaries.multiRegion || snapshot.boundaries.kubernetesAdapterStatus === 'manifest-adapter-required') && <p className="tg-why-boundaries">
			{snapshot.boundaries.mixedProviders && <span className="tg-chip">mixed providers: {snapshot.boundaries.providers.join(', ')}</span>}
			{snapshot.boundaries.multiRegion && <span className="tg-chip">multi-region: {snapshot.boundaries.knownRegions.length}</span>}
			{snapshot.boundaries.kubernetesAdapterStatus === 'manifest-adapter-required' && <span className="tg-chip tg-chip-unknown">K8s adapter required</span>}
		</p>}
		{profile.troubleshooting.slice(0, 2).map(hint => <p key={hint} className="tg-why-hint">{hint}</p>)}
		<p className="tg-why-boundary">Configured relationships only. Not an outage, replacement or reachability prediction; run a plan for action impact.</p>
	</aside>;
}

/**
 * Radial hierarchical edge bundling view. Hover or select a resource: its prerequisites ("uses")
 * and configured dependents ("used by") light up in two colours; everything else fades.
 */
function BundledGraph({ spotlight, snapshot, edges, visible, selectedId, pathTargetId, pathNodes, pathEdges, pathDirection, query, onSelect, onOpenDetails, reducedMotion }: { spotlight?: ReadonlySet<string>; snapshot: TechnicalGraphSnapshot; edges: readonly GraphEdge[]; visible?: ReadonlySet<string>; selectedId: string; pathTargetId?: string; pathNodes?: ReadonlySet<string>; pathEdges?: ReadonlySet<string>; pathDirection?: 'downstream' | 'upstream'; query: string; onSelect: (id: string) => void; onOpenDetails: (id: string) => void; reducedMotion: boolean }) {
	const bundle = useMemo(() => bundleLayout(snapshot, edges, { visible }), [snapshot, edges, visible]);
	const [hover, setHover] = useState('');
	const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
	const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
	const focus = hover || selectedId;
	const activePath = !hover && pathNodes && pathEdges ? { nodes: pathNodes, edges: pathEdges, flow: pathDirection === 'upstream' ? ' is-uses' : ' is-used-by' } : undefined;
	const related = useMemo(() => new Set(bundle.paths.flatMap(path => path.source === focus ? [path.target] : path.target === focus ? [path.source] : [])), [bundle, focus]);
	const { frame } = bundle; const size = (bundle.radius + frame.margin) * 2;
	const arc = (start: number, end: number, r: number) => { const a = start - 0.02; const b = end + 0.02; const [x0, y0] = [Math.cos(a - Math.PI / 2) * r, Math.sin(a - Math.PI / 2) * r]; const [x1, y1] = [Math.cos(b - Math.PI / 2) * r, Math.sin(b - Math.PI / 2) * r]; return `M ${x0} ${y0} A ${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x1} ${y1}`; };
	return <div className="tg-bundle" aria-label="Bundled relationship view"
		onWheel={event => { const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1; setView(current => ({ ...current, scale: Math.min(4, Math.max(0.4, current.scale * factor)) })); }}
		onPointerDown={event => { if ((event.target as Element).closest('.tg-bundle-leaf')) { return; } drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); }}
		onPointerMove={event => { const start = drag.current; if (start) { setView(current => ({ ...current, x: start.vx + (event.clientX - start.x), y: start.vy + (event.clientY - start.y) })); } }}
		onPointerUp={() => { drag.current = null; }}>
		<svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} onClick={event => { if (event.target === event.currentTarget) { onSelect(''); } }}>
			{bundle.groups.map(group => <g key={group.layer} className={'tg-bundle-group tg-layer-' + group.layer}>
				<path d={arc(group.start, group.end, frame.ringRadius)} />
				<text><textPath href={'#tg-arc-' + group.layer} startOffset="50%" textAnchor="middle">{group.label}</textPath></text>
				<path id={'tg-arc-' + group.layer} d={arc(Math.min(group.start, (group.start + group.end) / 2 - 0.3), Math.max(group.end, (group.start + group.end) / 2 + 0.3), frame.ringLabelRadius)} fill="none" stroke="none" />
			</g>)}
			<g className="tg-bundle-paths">
				{bundle.paths.map(path => {
					const state = activePath ? (activePath.edges.has(path.edgeId) ? activePath.flow : ' is-dim') : !focus ? '' : path.target === focus ? ' is-uses' : path.source === focus ? ' is-used-by' : ' is-dim';
					return <path key={path.edgeId} d={path.d} className={'tg-bundle-path tg-cat-' + path.category + state + (reducedMotion ? '' : ' can-animate') + (spotlight && !(spotlight.has(path.source) && spotlight.has(path.target)) ? ' is-outside' : '')} />;
				})}
			</g>
			{bundle.leaves.map(leaf => {
				const degrees = leaf.angle * 180 / Math.PI - 90; const flip = leaf.angle > Math.PI;
				const state = activePath ? (leaf.id === selectedId || leaf.id === pathTargetId ? ' is-focus' : activePath.nodes.has(leaf.id) ? ' is-related' : ' is-dim') : !focus ? '' : leaf.id === focus ? ' is-focus' : related.has(leaf.id) ? ' is-related' : ' is-dim';
				const match = !query.trim() || leaf.label.toLowerCase().includes(query.trim().toLowerCase());
				return <g key={leaf.id} className={'tg-bundle-leaf tg-layer-' + leaf.layer + state + (match ? '' : ' is-unmatched') + (spotlight && !spotlight.has(leaf.id) ? ' is-outside' : '') + (leaf.id === selectedId ? ' is-selected' : '')} transform={`rotate(${degrees}) translate(${bundle.radius + frame.leafOffset},0)${flip ? ' rotate(180)' : ''}`}
					role="button" tabIndex={0} aria-label={leaf.label} onMouseEnter={() => setHover(leaf.id)} onMouseLeave={() => setHover('')}
					onClick={event => { event.stopPropagation(); onSelect(leaf.id); }} onDoubleClick={() => onOpenDetails(leaf.id)} onKeyDown={event => { if (event.key === 'Enter') { onSelect(leaf.id); } }}>
					<circle cx={flip ? 4 : -4} r={3.5} />
					<text x={flip ? -frame.labelInset : frame.labelInset} dy="0.32em" textAnchor={flip ? 'end' : 'start'}>{bundleLabelText(leaf.label)}</text>
				</g>;
			})}
		</svg>
		<div className="tg-bundle-key" aria-hidden="true"><span className="is-uses">uses (prerequisite)</span><span className="is-used-by">used by (dependent)</span><span>scroll to zoom · drag to pan</span></div>
	</div>;
}

/**
 * Screen-space lane labels. In-canvas labels shrink with zoom and become unreadable at fit; these
 * stay 11px, stick to the top of their lane while it scrolls, and never overlap cards.
 */
function LaneRuler({ lanes }: { lanes: readonly GraphLane[] }) {
	const { x, y, zoom } = useViewport();
	const top = 64; const bottom = 56;
	return <div className="tg-ruler" aria-hidden="true">
		{lanes.map(lane => {
			const laneTop = lane.y * zoom + y; const laneBottom = (lane.y + lane.height) * zoom + y;
			// Sits on the lane's top border like a tab (the gap there is empty), then sticks below the toolbar.
			const labelTop = Math.min(Math.max(laneTop - 10, top), laneBottom - 26);
			if (laneBottom < top + 10 || laneTop > (typeof window === 'undefined' ? 2000 : window.innerHeight) - bottom || labelTop < laneTop - 11) { return null; }
			const kind = lane.kind === 'inputs' ? 'inputs' : lane.id.replace(/^lane:/, '');
			return <span key={lane.id} className={'tg-ruler-label tg-layer-' + kind} style={{ top: labelTop, left: Math.max(12, lane.x * zoom + x + 8) }}>{lane.label}{lane.members?.length ? <em>{lane.members.length}</em> : null}</span>;
		})}
	</div>;
}

/**
 * Force-directed network (after d3's force-directed graph). Nodes are the resources' own icons in a
 * layer-coloured ring. Dragging moves a node only inside this view and reheats the simulation; it
 * never pins, moves or edits the project. Hover or select lights up uses and used-by.
 */
function ForceGraph({ spotlight, onSpotlight, snapshot, edges, membership, visible, selectedId, pathTargetId, pathNodes, pathEdges, pathDirection, query, overlays, network, nodesRef, onSelect, onOpenDetails, reducedMotion }: { spotlight?: ReadonlySet<string>; onSpotlight: (id: string) => void; snapshot: TechnicalGraphSnapshot; edges: readonly GraphEdge[]; membership: readonly GraphEdge[]; visible?: ReadonlySet<string>; selectedId: string; pathTargetId?: string; pathNodes?: ReadonlySet<string>; pathEdges?: ReadonlySet<string>; pathDirection?: 'downstream' | 'upstream'; query: string; overlays: { byNode: Record<string, NodeOverlay> }; network: NetworkOptions; nodesRef?: RefObject<readonly ForceNode[]>; onSelect: (id: string) => void; onOpenDetails: (id: string) => void; reducedMotion: boolean }) {
	const nodes = useMemo(() => snapshot.nodes.filter(node => !visible || visible.has(node.id)), [snapshot.nodes, visible]);
	const sim = useRef<ForceSimulation | null>(null);
	const [, setFrame] = useState(0);
	const [view, setView] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
	const [hover, setHover] = useState('');
	const svg = useRef<SVGSVGElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const lastClusters = useRef(network.clusters);
	const lastSpread = useRef(network.spread);
	const running = useRef(false);
	const fit = useCallback((only?: ReadonlySet<string>) => {
		const all = sim.current?.nodes ?? []; const chosen = only ? all.filter(node => only.has(node.id)) : all; if (!chosen.length) { return; }
		const xs = chosen.map(node => node.x); const ys = chosen.map(node => node.y); const big = Math.max(...chosen.map(node => node.r)); const pad = 70 + big;
		const box = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 + 70 };
		const element = host.current; const aspect = element?.clientWidth ? element.clientWidth / Math.max(1, element.clientHeight) : 1.6;
		if (box.w / box.h < aspect) { const w = box.h * aspect; box.x -= (w - box.w) / 2; box.w = w; } else { const h = box.w / aspect; box.y -= (h - box.h) / 2; box.h = h; }
		// Never zoom out past a readable size: a widely spread graph stays spread on screen and pans instead.
		const width = element?.clientWidth || 1200; const minScale = chosen.length > 60 ? 0.22 : 0.62;
		if (width / box.w < minScale) { const w = width / minScale; const h = w / aspect; box.x += (box.w - w) / 2; box.y += (box.h - h) / 2; box.w = w; box.h = h; }
		setView(box);
	}, []);
	// Size counts every relationship, including group membership, whether or not membership lines are drawn.
	const sizing = useMemo(() => lensEdges(snapshot, 'all', true), [snapshot]);
	const radii = useMemo(() => nodeRadii(nodes, [...edges, ...membership, ...sizing.filter(edge => edge.membership)], network.sizeBy, network.sizeCount), [nodes, edges, membership, sizing, network.sizeBy, network.sizeCount]);
	useEffect(() => {
		const previous = new Map((sim.current?.nodes ?? []).map(node => [node.id, node]));
		const next = createForceSimulation(nodes, [...edges, ...membership], { radii, network });
		// A new grouping starts fresh so clusters separate; other changes keep the reader's mental map.
		const regroup = lastClusters.current !== network.clusters; lastClusters.current = network.clusters;
		let reused = 0; if (!regroup) { for (const node of next.nodes) { const old = previous.get(node.id); if (old) { node.x = old.x; node.y = old.y; reused++; } } }
		if (reused) { next.alpha = 0.5; }
		const settled = settleForce(next, nodes.length > 600 ? 120 : 300);
		const spreadOnly = lastSpread.current !== network.spread && reused > 0; lastSpread.current = network.spread;
		const element = host.current; sim.current = reused ? settled : orientForce(settled, element?.clientWidth ? element.clientWidth / Math.max(1, element.clientHeight) : 1.6);
		// A spread change keeps the zoom, so the graph visibly opens out; anything else re-fits.
		if (spreadOnly) { const all = settled.nodes; const mx = all.reduce((sum, node) => sum + node.x, 0) / all.length; const my = all.reduce((sum, node) => sum + node.y, 0) / all.length; setView(current => current ? { ...current, x: mx - current.w / 2, y: my - current.h / 2 } : current); } else { fit(); }
		setFrame(frame => frame + 1);
	}, [nodes, edges, membership, radii, network, fit]);
	// Keep the selected resource in view (for example after Find → Enter) without changing the zoom.
	useEffect(() => {
		const node = sim.current?.nodes.find(item => item.id === selectedId);
		setView(current => !node || !current || (node.x > current.x + 60 && node.x < current.x + current.w - 60 && node.y > current.y + 60 && node.y < current.y + current.h - 120) ? current : { ...current, x: node.x - current.w / 2, y: node.y - current.h / 2 });
	}, [selectedId]);
	useEffect(() => { if (spotlight) { fit(spotlight); } }, [spotlight, fit]);
	const animate = useCallback(() => {
		if (running.current || reducedMotion) { return; }
		running.current = true;
		const step = () => { const current = sim.current; if (!current) { running.current = false; return; } let moving = false; for (let i = 0; i < 2; i++) { moving = tickForce(current) || moving; } setFrame(frame => frame + 1); if (moving) { requestAnimationFrame(step); } else { running.current = false; } };
		requestAnimationFrame(step);
	}, [reducedMotion]);
	const toLocal = (event: { clientX: number; clientY: number }) => { const element = svg.current; const matrix = element?.getScreenCTM(); if (!element || !matrix) { return { x: 0, y: 0 }; } const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()); return { x: point.x, y: point.y }; };
	const lastTap = useRef({ id: '', at: 0 });
	const drag = useRef<{ id?: string; startX: number; startY: number; moved: boolean; view?: { x: number; y: number; w: number; h: number } } | null>(null);
	const simNodes = sim.current?.nodes ?? [];
	if (nodesRef) { nodesRef.current = simNodes; }
	const byId = new Map(simNodes.map(node => [node.id, node]));
	const info = new Map(nodes.map(node => [node.id, node]));
	const focus = hover || selectedId;
	const activePath = !hover && pathNodes && pathEdges ? { nodes: pathNodes, edges: pathEdges, flow: pathDirection === 'upstream' ? ' is-uses' : ' is-used-by' } : undefined;
	const related = new Set(sim.current?.links.flatMap(link => link.source === focus ? [link.target] : link.target === focus ? [link.source] : []) ?? []);
	const visibleEdges = edges.filter(edge => byId.has(edge.source) && byId.has(edge.target) && edge.source !== edge.target);
	const categories = [...new Set(visibleEdges.map(edge => edge.category))];
	// Screen pixels per graph unit, for zoom-aware labels.
	const scale = view && svg.current ? svg.current.clientWidth / view.w : 1;
	const base = forceSettings.radius;
	const hubRadius = base * (1 + network.sizeBy / 100 * 0.55);
	const showLabel = (id: string, r: number) => network.labels === 'all' || id === focus || related.has(id) || id === selectedId || !!activePath?.nodes.has(id) || (network.labels === 'auto' && (nodes.length <= 36 || (!!spotlight && spotlight.size <= 60 && spotlight.has(id)) || scale >= 0.9 || r >= hubRadius || (!!query.trim() && matchesQuery(info.get(id)!, query))));
	// Soft cluster hulls behind everything, labelled with the scope or layer they gather.
	const hulls = network.clusters === 'none' ? [] : [...simNodes.reduce((groups, node) => { if (node.group) { groups.set(node.group, [...(groups.get(node.group) ?? []), node]); } return groups; }, new Map<string, ForceNode[]>())].filter(([, members]) => members.length > 1).map(([group, members]) => {
		const label = network.clusters === 'layer' ? layerLabels[members[0].layer] : info.get(group)?.label ?? snapshot.nodes.find(node => node.id === group)?.label ?? group;
		const top = members.reduce((best, node) => node.y - node.r < best.y - best.r ? node : best, members[0]);
		const cx = members.reduce((sum, node) => sum + node.x, 0) / members.length;
		return { group, label, d: hullPath(members), x: cx, y: top.y - top.r - 30, layer: members[0].layer, dim: !!focus && !members.some(node => node.id === focus), outside: !!spotlight && !members.some(node => spotlight.has(node.id)), lit: !!spotlight && network.clusters === 'scope' && spotlight.has(group) };
	});
	// Scope names stay about 11–12 px on screen at any zoom, so large estates remain labelled.
	const hullFont = { fontSize: Math.min(64, Math.max(11, 11.5 / Math.max(scale, 0.01))) + 'px', strokeWidth: Math.max(4, 4 / Math.max(scale, 0.01)) + 'px' };
	const linkPath = (a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }, endGap: number) => {
		const dx = b.x - a.x; const dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1; const ux = dx / l; const uy = dy / l;
		if (network.links === 'straight') { return `M ${a.x + ux * (a.r + 2)} ${a.y + uy * (a.r + 2)} L ${b.x - ux * (b.r + endGap)} ${b.y - uy * (b.r + endGap)}`; }
		// Gentle arc: rotate the start and end off the chord so arrows meet the disc edge on the curve.
		const bend = 0.18; const sx = a.x + (ux * Math.cos(bend) - uy * Math.sin(bend)) * (a.r + 2); const sy = a.y + (uy * Math.cos(bend) + ux * Math.sin(bend)) * (a.r + 2);
		const ex = b.x - (ux * Math.cos(-bend) - uy * Math.sin(-bend)) * (b.r + endGap); const ey = b.y - (uy * Math.cos(-bend) + ux * Math.sin(-bend)) * (b.r + endGap);
		const mx = (sx + ex) / 2 - uy * l * 0.12; const my = (sy + ey) / 2 + ux * l * 0.12;
		return `M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`;
	};
	return <div ref={host} className={'tg-force' + (reducedMotion ? ' is-still' : '')} aria-label="Network view" data-size-by={network.sizeBy}
		onWheel={event => { if (!view) { return; } const at = toLocal(event); const factor = event.deltaY < 0 ? 1 / 1.12 : 1.12; setView({ x: at.x - (at.x - view.x) * factor, y: at.y - (at.y - view.y) * factor, w: view.w * factor, h: view.h * factor }); }}>
		{view && <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
			onPointerDown={event => { const target = (event.target as Element).closest('[data-node]'); drag.current = { id: target?.getAttribute('data-node') ?? undefined, startX: event.clientX, startY: event.clientY, moved: false, view }; (event.currentTarget as Element).setPointerCapture(event.pointerId); }}
			onPointerMove={event => {
				const state = drag.current; if (!state) { return; }
				if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) > 3) { state.moved = true; }
				if (!state.moved) { return; }
				if (state.id && sim.current) { const node = sim.current.nodes.find(item => item.id === state.id); if (node) { const at = toLocal(event); node.fx = at.x; node.fy = at.y; sim.current.alphaTarget = 0.3; if (sim.current.alpha < 0.3) { sim.current.alpha = 0.3; } if (reducedMotion) { node.x = at.x; node.y = at.y; setFrame(frame => frame + 1); } else { animate(); } } }
				else if (state.view && svg.current) { const factor = state.view.w / svg.current.clientWidth; setView({ ...state.view, x: state.view.x - (event.clientX - state.startX) * factor, y: state.view.y - (event.clientY - state.startY) * factor }); }
			}}
			onPointerUp={() => {
				const state = drag.current; drag.current = null; if (!state) { return; }
				if (state.id && sim.current) { const node = sim.current.nodes.find(item => item.id === state.id); if (node) { delete node.fx; delete node.fy; } sim.current.alphaTarget = 0; }
				if (!state.moved) {
					// Pointer capture retargets the browser's dblclick to the svg, so a second click on the same node within 450 ms opens its details here.
					const now = performance.now(); const last = lastTap.current;
					if (state.id && last.id === state.id && now - last.at < 450) { lastTap.current = { id: '', at: 0 }; onOpenDetails(state.id); return; }
					lastTap.current = { id: state.id ?? '', at: now }; onSelect(state.id ?? '');
				}
			}}>
			<defs>{['uses', 'used-by'].map(kind => <marker key={kind} id={'tg-force-arrow-' + kind} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className={'tg-force-arrow is-' + kind} /></marker>)}{categories.map(category => <marker key={category} id={'tg-force-arrow-' + category} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className={'tg-force-arrow tg-cat-' + category} /></marker>)}</defs>
			<g className="tg-force-hulls">{hulls.map(hull => <g key={hull.group} className={'tg-force-hull tg-layer-' + hull.layer + (hull.dim ? ' is-dim' : '') + (hull.outside ? ' is-outside' : '') + (hull.lit ? ' is-lit' : '')}><path d={hull.d} />{network.clusters === 'scope'
				? <text x={hull.x} y={hull.y} textAnchor="middle" style={hullFont} className="is-clickable" role="button" tabIndex={0} aria-label={(hull.lit ? 'Show every scope' : 'Spotlight ' + hull.label)} onPointerDown={event => event.stopPropagation()} onClick={() => onSpotlight(hull.lit ? '' : hull.group)} onKeyDown={event => { if (event.key === 'Enter') { onSpotlight(hull.lit ? '' : hull.group); } }}>{hull.label}</text>
				: <text x={hull.x} y={hull.y} textAnchor="middle" style={hullFont}>{hull.label}</text>}</g>)}</g>
			<g className="tg-force-links">
				{membership.filter(edge => byId.has(edge.source) && byId.has(edge.target)).map(edge => { const a = byId.get(edge.source)!; const b = byId.get(edge.target)!; const state = activePath ? (activePath.edges.has(edge.id) ? activePath.flow + ' is-flow' : ' is-dim') : (focus && edge.source !== focus && edge.target !== focus ? ' is-dim' : ''); return <line key={edge.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={'tg-force-link is-membership' + state} />; })}
				{visibleEdges.map(edge => {
					const a = byId.get(edge.source)!; const b = byId.get(edge.target)!;
					const state = activePath ? (activePath.edges.has(edge.id) ? activePath.flow : ' is-dim') : !focus ? '' : edge.target === focus ? ' is-uses' : edge.source === focus ? ' is-used-by' : ' is-dim';
					return <path key={edge.id} d={linkPath(a, b, 5)} className={'tg-force-link tg-cat-' + edge.category + state + (state === ' is-uses' || state === ' is-used-by' ? ' is-flow' : '') + (spotlight && !(spotlight.has(edge.source) && spotlight.has(edge.target)) ? ' is-outside' : '')} markerEnd={'url(#tg-force-arrow-' + (state === ' is-uses' ? 'uses' : state === ' is-used-by' ? 'used-by' : edge.category) + ')'} />;
				})}
			</g>
			{[...simNodes].sort((a, b) => a.r - b.r).map(simNode => {
				const node = info.get(simNode.id); if (!node) { return null; }
				const r = simNode.r; const icon = Math.round(r * 1.25);
				const overlay = overlays.byNode[node.id]; const issues = (overlay?.errors ?? 0) + (overlay?.warnings ?? 0);
				const state = activePath ? (node.id === selectedId || node.id === pathTargetId ? ' is-focus' : activePath.nodes.has(node.id) ? ' is-related' : ' is-dim') : !focus ? '' : node.id === focus ? ' is-focus' : related.has(node.id) ? ' is-related' : ' is-dim';
				const match = !query.trim() || matchesQuery(node, query);
				return <g key={node.id} data-node={node.id} data-r={r} className={'tg-force-node tg-layer-' + node.layer + state + (match ? '' : ' is-unmatched') + (spotlight && !spotlight.has(node.id) ? ' is-outside' : '') + (node.id === selectedId ? ' is-selected' : '') + (r >= hubRadius ? ' is-hub' : '')} transform={`translate(${simNode.x} ${simNode.y})`}
					role="button" tabIndex={0} aria-label={node.label + ', ' + node.typeLabel} onPointerEnter={() => setHover(node.id)} onPointerLeave={() => setHover('')} onKeyDown={event => { if (event.key === 'Enter') { onSelect(node.id); } }}>
					<title>{node.address}</title>
					{node.exposure && node.exposure.kind !== 'behind-entry' && <circle r={r + 7} className="tg-force-exposed" />}
					<circle r={r + 4} className="tg-force-halo" />
					<circle r={r} className="tg-force-disc" />
					<image key={node.provider + ':' + node.icon} href={'./assets/' + node.icon} x={-icon / 2} y={-icon / 2} width={icon} height={icon} onError={event => {
						const image = event.currentTarget;
						if (image.getAttribute('data-fallback')) { image.setAttribute('visibility', 'hidden'); return; }
						image.setAttribute('data-fallback', 'true'); image.setAttribute('href', graphFallbackIcon(node.provider));
					}} />
					{issues > 0 && <g transform={`translate(${r * 0.72} ${-r * 0.72})`} className={overlay?.errors ? 'tg-force-issue is-error' : 'tg-force-issue'}><circle r={7.5} /><text dy="0.35em" textAnchor="middle">{issues > 9 ? '9+' : issues}</text></g>}
					{showLabel(node.id, r) && <text y={r + 15} textAnchor="middle" className="tg-force-label" style={{ fontSize: Math.min(15, 11.5 + (r - base) * 0.12) + 'px' }}>{node.label.length > 24 ? node.label.slice(0, 23) + '…' : node.label}</text>}
				</g>;
			})}
		</svg>}
		<div className="tg-bundle-key" aria-hidden="true"><span className="is-uses">uses (prerequisite)</span><span className="is-used-by">used by (dependent)</span>{network.sizeBy > 0 && <span className="tg-force-size-key"><i /><i /><i />size = connections</span>}<span>drag a node to rearrange · scroll to zoom · drag the background to pan</span></div>
		<button className="tg-force-fit tg-text-button" onClick={() => { fit(spotlight); if (sim.current) { sim.current.alpha = 0.6; animate(); } }}><Scan size={13} />Re-run layout</button>
	</div>;
}

const percentOptions = (values: readonly number[]) => values.map(value => <option key={value} value={value}>{value}%</option>);
/** Network view options. Presentation-only: every value lands in viewState.graph.network. */
function NetworkControls({ value, onChange }: { value: NetworkOptions; onChange: (patch: Partial<NetworkOptions>) => void }) {
	return <div className="tg-network-options" role="group" aria-label="Network options">
		<label title="How much bigger the most-connected resource is than one with no links">Size by connections<select aria-label="Size by connections" value={value.sizeBy} onChange={event => onChange({ sizeBy: Number(event.target.value) })}>
			<option value={0}>Off (all equal)</option>{percentOptions([50, 100, 150, 200, 300])}</select></label>
		<label title="Which lines make a resource bigger">Count<select aria-label="Size counts" value={value.sizeCount} onChange={event => onChange({ sizeCount: event.target.value as NetworkOptions['sizeCount'] })}>
			<option value="all">All connections</option><option value="dependents">Used by others</option><option value="dependencies">Uses others</option></select></label>
		<label>Link length<select aria-label="Link length" value={value.linkLength} onChange={event => onChange({ linkLength: Number(event.target.value) })}>{percentOptions([60, 80, 100, 130, 170, 220])}</select></label>
		<label title="Repulsion between resources">Spacing<select aria-label="Network spacing" value={value.spacing} onChange={event => onChange({ spacing: Number(event.target.value) })}>{percentOptions([60, 80, 100, 130, 170, 220])}</select></label>
		<label title="Pull resources together and draw a soft outline around each group">Clusters<select aria-label="Clusters" value={value.clusters} onChange={event => onChange({ clusters: event.target.value as NetworkOptions['clusters'] })}>
			<option value="scope">By scope</option><option value="layer">By layer</option><option value="none">None</option></select></label>
		<label>Labels<select aria-label="Labels" value={value.labels} onChange={event => onChange({ labels: event.target.value as NetworkOptions['labels'] })}>
			<option value="auto">Auto (hubs, hover, zoom)</option><option value="all">All</option><option value="none">On hover only</option></select></label>
		<label>Links<select aria-label="Link shape" value={value.links} onChange={event => onChange({ links: event.target.value as NetworkOptions['links'] })}>
			<option value="curved">Curved</option><option value="straight">Straight</option></select></label>
	</div>;
}

/** Toolbar dial for the Network spread. Drags preview locally and commit on release, so one drag is one relayout. */
function SpreadDial({ value, onChange }: { value: number; onChange: (value: number) => void }) {
	const [draft, setDraft] = useState(value);
	useEffect(() => setDraft(value), [value]);
	const commit = () => { if (draft !== value) { onChange(draft); } };
	return <label className="tg-spread" title={'Spread: ' + draft + '% · spread the network out or pull it together'}>Spread
		<input type="range" aria-label="Network spread" min={50} max={400} step={10} value={draft} onChange={event => setDraft(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
		<output>{draft}%</output></label>;
}
