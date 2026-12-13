/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Studio (Deployment Center editor tab). Draws the view model the extension host
 * builds in `src/deploy/deployPlanModel.ts` and `deployObservability.ts`: the run status, the
 * stage timeline, a horizontal dependency graph of the changed resources (groups, search, fit,
 * minimap), a collapsible inspector on the right and a collapsible console below (operations,
 * structured log, raw redacted events, diagnostics). Every decision (plan, deploy, discard,
 * export) goes back to the host, which runs the guarded flow and the native confirmation; this
 * page never sees a token or a value. Nothing here invents progress: statuses, times and elapsed
 * seconds come from the events the service reported.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
	Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
	type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import type { HistoryItem, NodeStatus, PlanGraphNode, PlanGraphPage, PlanOperation, PlanTile } from '../../../src/deploy/deployPlanModel.ts';
import type { DiagnosticView, JobStatus, LogEntry, ResourceTiming, StageRow } from '../../../src/deploy/deployObservability.ts';
import { catalogueIconFor } from '../catalogue.ts';

type Action = 'plan' | 'confirm' | 'discard' | 'log' | 'export';
export interface HostApi { post(message: unknown): void }

const ACTION_LABEL: Record<string, string> = { create: 'Create', update: 'Update', replace: 'Replace', delete: 'Destroy', read: 'Read', noOp: 'No change', context: 'Context', group: 'Group' };
const STATUS_LABEL: Record<NodeStatus, string> = { planned: 'Planned', queued: 'Queued', applying: 'Applying', applied: 'Done', errored: 'Failed', context: 'Unchanged' };
const CHANGE: Record<string, { prior: string; result: string }> = {
	create: { prior: 'Not present', result: 'New resource' },
	update: { prior: 'Exists', result: 'Changed in place' },
	replace: { prior: 'Exists', result: 'Destroyed, then created again' },
	delete: { prior: 'Exists', result: 'Destroyed' },
	context: { prior: 'Unchanged', result: 'Shown for context' },
	group: { prior: 'Several resources', result: 'Collapsed: expand the group to see each change' },
};
const JOB_LABEL: Record<JobStatus, string> = {
	queued: 'Queued', initialising: 'Initialising', validating: 'Validating', planning: 'Planning', awaitingApproval: 'Awaiting approval',
	applying: 'Applying', verifying: 'Verifying', completed: 'Completed', failed: 'Failed', cancellationRequested: 'Cancellation requested',
	cancelled: 'Cancelled', interrupted: 'Interrupted',
};
const JOB_TONE: Record<JobStatus, string> = {
	queued: 'neutral', initialising: 'running', validating: 'running', planning: 'running', awaitingApproval: 'review', applying: 'running',
	verifying: 'running', completed: 'done', failed: 'error', cancellationRequested: 'update', cancelled: 'neutral', interrupted: 'error',
};

/** Glyph inside a status ring: what the step or resource is doing. Authored SVG, no text glyphs. */
function Glyph({ kind }: { kind: string }) {
	switch (kind) {
		case 'done': case 'applied': return <path d="m6.2 12.2 3.6 3.6 8-8" />;
		case 'failed': case 'errored': return <path d="m7.5 7.5 9 9m0-9-9 9" />;
		case 'current': case 'applying': return <circle cx="12" cy="12" r="3.6" className="fill" />;
		case 'create': return <path d="M12 6.5v11M6.5 12h11" />;
		case 'update': return <path d="M7 17l2.2-.5 7.6-7.6a1.4 1.4 0 0 0-2-2L7.2 14.5Z" />;
		case 'replace': return <path d="M17 9.5a5.2 5.2 0 0 0-9.4-1.5M7 14.5a5.2 5.2 0 0 0 9.4 1.5M7.6 5.8V8h2.2M16.4 18.2V16h-2.2" />;
		case 'delete': return <path d="M6.5 12h11" />;
		case 'queued': return <path d="M12 7.5V12l3 1.8" />;
		case 'cancelled': return <path d="M7 17 17 7" />;
		default: return <circle cx="12" cy="12" r="2" className="fill" />;
	}
}
function Ring({ kind, tone }: { kind: string; tone: string }) {
	return <span className={'dp-ring tone-' + tone} aria-hidden="true"><svg viewBox="0 0 24 24"><Glyph kind={kind} /></svg></span>;
}

const clock = (at?: number) => at === undefined ? '' : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function duration(ms?: number): string {
	if (ms === undefined) { return ''; }
	const s = Math.round(ms / 1000);
	return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
const offset = (ms: number) => `+${duration(ms)}`;

/** Plan → Approve → Apply → Result with observed start, end and duration. */
function StageTimeline({ stages }: { stages: readonly StageRow[] }) {
	const tone = (s: StageRow['status']) => s === 'done' ? 'done' : s === 'failed' ? 'error' : s === 'current' ? 'running' : 'neutral';
	return <ol className="dp-stage-line" aria-label="Stage timeline">
		{stages.map(stage => <li key={stage.id} className={'dp-stage is-' + stage.status} aria-current={stage.status === 'current' ? 'step' : undefined}>
			<Ring kind={stage.status === 'notRun' ? 'todo' : stage.status} tone={tone(stage.status)} />
			<div className="dp-stage-body">
				<div className="dp-stage-top"><b>{stage.label}</b>{stage.durationMs !== undefined ? <span className="dp-stage-dur">{duration(stage.durationMs)}</span> : null}</div>
				<div className="dp-stage-times dp-muted">
					{stage.startedAt ? <span>Start {clock(stage.startedAt)}</span> : null}
					{stage.endedAt ? <span>End {clock(stage.endedAt)}</span> : null}
					{!stage.startedAt && !stage.endedAt && stage.id !== 'result' ? <span>{stage.status === 'notRun' ? 'Not started' : 'Time not observed'}</span> : null}
				</div>
				{stage.note ? <div className="dp-stage-note">{stage.note}</div> : null}
				{stage.warnings || stage.errors ? <div className="dp-stage-counts">
					{stage.errors ? <span className="dp-pill tone-error">{stage.errors} error{stage.errors === 1 ? '' : 's'}</span> : null}
					{stage.warnings ? <span className="dp-pill tone-update">{stage.warnings} warning{stage.warnings === 1 ? '' : 's'}</span> : null}
				</div> : null}
			</div>
		</li>)}
	</ol>;
}

function Tiles({ tiles }: { tiles: readonly PlanTile[] }) {
	return <div className="dp-tiles" role="group" aria-label="Summary">
		{tiles.map(tile => <div key={tile.id} className={'dp-tile tone-' + tile.tone + (tile.value ? '' : ' is-zero')}>
			<span className="dp-tile-label">{tile.label}</span>
			<span className="dp-tile-value">{tile.value}</span>
			{tile.hint ? <span className="dp-tile-hint">{tile.hint}</span> : null}
		</div>)}
	</div>;
}

type ResourceNodeData = { node: PlanGraphNode; dimmed: boolean; related: boolean; live: boolean; phase: PlanGraphPage['phase']; onToggleGroup(key: string): void };
type ResourceFlowNode = Node<ResourceNodeData, 'resource'>;

/** After a run ends, a resource the engine never reached is "Not run", not still queued. */
function statusLabel(status: NodeStatus, phase: PlanGraphPage['phase']): string {
	return status === 'queued' && phase === 'finished' ? 'Not run' : STATUS_LABEL[status];
}

function toneOf(node: { action: string; status: NodeStatus }): string {
	if (node.status === 'applied') { return 'done'; }
	if (node.status === 'errored') { return 'error'; }
	if (node.status === 'applying') { return 'running'; }
	if (node.status === 'queued') { return 'neutral'; }
	return node.action;
}

/** `azurerm_linux_web_app` → `Linux web app`: the provider prefix is noise on a card. */
function friendlyType(type: string): string {
	const words = type.replace(/^(azurerm|azuread|aws|google|kubernetes|helm)_/, '').split('_').filter(Boolean).join(' ');
	return words ? words[0].toUpperCase() + words.slice(1) : type;
}

function cloudOf(type: string): string {
	return type.startsWith('azurerm_') || type.startsWith('azuread_') ? 'Azure' : type.startsWith('aws_') ? 'AWS' : type.startsWith('google_') ? 'Google Cloud' : type.startsWith('kubernetes_') ? 'Kubernetes' : '';
}

function ResourceIcon({ type }: { type: string }) {
	const icon = type ? catalogueIconFor(type) : undefined;
	return icon ? <img className="dp-node-icon" src={'./assets/' + icon} alt="" draggable={false} /> : <span className="dp-node-icon is-blank" aria-hidden="true" />;
}

const ResourceNode = memo(function ResourceNode({ data, selected }: NodeProps<ResourceFlowNode>) {
	const { node, dimmed, related, live } = data;
	const kind = node.status === 'planned' || node.status === 'context' ? node.action : node.status;
	const isGroup = node.action === 'group';
	const name = isGroup ? node.label : node.address.slice(node.address.lastIndexOf('.') + 1);
	const type = isGroup ? `${node.members} resources` : friendlyType(node.resourceType);
	const pill = node.action === 'context' ? null : node.status === 'planned' ? ACTION_LABEL[node.action] : statusLabel(node.status, data.phase);
	return <div className={'dp-node tone-' + toneOf(node) + ' status-' + node.status + (isGroup ? ' is-group' : '') + (selected ? ' is-selected' : '') + (dimmed ? ' is-dimmed' : '') + (related ? ' is-related' : '') + (live ? ' is-live' : '')}
		title={isGroup ? `${node.label}: double-click to expand` : node.address}
		onDoubleClick={isGroup ? () => data.onToggleGroup(node.group!) : undefined}>
		<Handle type="target" position={Position.Left} isConnectable={false} className="dp-handle" />
		<Handle type="source" position={Position.Right} isConnectable={false} className="dp-handle" />
		<span className="dp-node-status" aria-hidden="true"><Ring kind={kind} tone={toneOf(node)} /></span>
		{isGroup ? <span className="dp-node-icon is-group" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="3" /><path d="M4 10h16" /></svg></span> : <ResourceIcon type={node.resourceType} />}
		<span className="dp-node-text">
			<span className="dp-node-name">{name}</span>
			<span className="dp-node-type">{type}</span>
		</span>
		{pill ? <span className={'dp-pill tone-' + toneOf(node)}>{pill}</span> : null}
	</div>;
});
const nodeTypes = { resource: ResourceNode };

/** Height that fits the drawn rows (96 px apart) without empty bands. */
function graphHeight(nodes: readonly PlanGraphNode[]): number {
	const rows = nodes.length ? Math.round(Math.max(...nodes.map(n => n.y)) / 96) + 1 : 1;
	return Math.min(680, Math.max(320, 170 + rows * 92));
}

function matches(address: string, action: string, query: string, filter: string): boolean {
	return (filter === 'all' || action === filter || action === 'context' || action === 'group') && (!query || address.toLowerCase().includes(query.toLowerCase()));
}

/** Everything upstream and downstream of the selection, for dependency highlighting. */
function relatedIds(graph: NonNullable<PlanGraphPage['graph']>, selected: string): Set<string> {
	const out = new Set<string>();
	if (!selected) { return out; }
	const walk = (start: string, forward: boolean) => {
		const stack = [start];
		while (stack.length) {
			const id = stack.pop()!;
			for (const e of graph.edges) {
				const next = forward ? (e.source === id ? e.target : undefined) : (e.target === id ? e.source : undefined);
				if (next && !out.has(next)) { out.add(next); stack.push(next); }
			}
		}
	};
	walk(selected, true);
	walk(selected, false);
	return out;
}

function Graph({ page, selected, onSelect, query, filter, onToggleGroup, fitSignal }: { page: PlanGraphPage; selected: string; onSelect(id: string): void; query: string; filter: string; onToggleGroup(key: string): void; fitSignal: number }) {
	const flow = useReactFlow();
	const graph = page.graph!;
	const live = page.job === 'applying';
	const related = useMemo(() => relatedIds(graph, selected), [graph, selected]);
	const nodes = useMemo<ResourceFlowNode[]>(() => graph.nodes
		.filter(node => page.includeContext || node.action !== 'context')
		.map(node => ({
			id: node.id, type: 'resource', position: { x: node.x, y: node.y }, selected: node.id === selected, draggable: false,
			data: { node, live, phase: page.phase, onToggleGroup, related: related.has(node.id), dimmed: !matches(node.address, node.action, query, filter) || (!!selected && node.id !== selected && !related.has(node.id)) },
		})), [graph, selected, query, filter, page.includeContext, related, live, onToggleGroup]);
	const edges = useMemo<Edge[]>(() => {
		const ids = new Set(nodes.map(n => n.id));
		return graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => {
			const onPath = !!selected && (e.source === selected || e.target === selected || (related.has(e.source) && related.has(e.target)) || (related.has(e.source) && e.target === selected) || (e.source === selected && related.has(e.target)));
			// Animate only while the engine reports the source as applying.
			const active = live && e.active;
			return {
				id: e.id, source: e.source, target: e.target, type: 'smoothstep', animated: active,
				className: 'dp-edge' + (active ? ' is-active' : '') + (onPath ? ' is-path' : '') + (selected && !onPath ? ' is-faded' : ''),
				markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
			};
		});
	}, [graph, nodes, selected, related, live]);
	// Fit only when the set of nodes changes (or on request); live status updates keep the viewport.
	const shape = graph.nodes.map(n => n.id).join('|') + page.includeContext;
	useEffect(() => { const t = setTimeout(() => void flow.fitView({ padding: 0.18, maxZoom: 1.05, duration: 200 }), 40); return () => clearTimeout(t); }, [shape, fitSignal]);
	if (!nodes.length) {
		return <div className="dp-empty">None of the changed resources are on the canvas (module or data resources). They are listed under Operations.</div>;
	}
	return <ReactFlow<ResourceFlowNode, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.15} maxZoom={1.6}
		nodesConnectable={false} nodesDraggable={false} elementsSelectable deleteKeyCode={null} proOptions={{ hideAttribution: true }}
		onNodeClick={(_, node) => onSelect(node.id)} onPaneClick={() => onSelect('')}>
		<Background variant={BackgroundVariant.Dots} gap={20} size={1.1} color="var(--dp-grid)" />
		<Controls showInteractive={false} position="bottom-left" />
		{nodes.length > 8 ? <MiniMap pannable zoomable position="bottom-right" className="dp-minimap" nodeStrokeWidth={2} nodeColor={n => `var(--dp-${toneOf((n.data as ResourceNodeData).node) === 'done' ? 'done' : toneOf((n.data as ResourceNodeData).node) === 'error' ? 'error' : toneOf((n.data as ResourceNodeData).node) === 'running' ? 'running' : 'neutral'})`} maskColor="color-mix(in srgb, var(--dp-bg) 70%, transparent)" /> : null}
	</ReactFlow>;
}

function DiagnosticList({ items }: { items: readonly DiagnosticView[] }) {
	if (!items.length) { return <p className="dp-muted">No diagnostics reported.</p>; }
	return <ul className="dp-diags">
		{items.map((d, i) => <li key={i} className={'is-' + d.severity}>
			<div className="dp-diag-head"><span className={'dp-pill tone-' + (d.severity === 'error' ? 'error' : 'update')}>{d.severity === 'error' ? 'Error' : 'Warning'}</span>{d.address ? <code>{d.address}</code> : null}</div>
			<div className="dp-diag-confirmed"><span className="dp-label">Reported by the engine</span><b>{d.summary}</b>{d.detail ? <span>{d.detail}</span> : null}</div>
			{d.suggestion ? <div className="dp-diag-suggestion"><span className="dp-label">Suggestion from CloudForge (not confirmed)</span>{d.suggestion}</div> : null}
		</li>)}
	</ul>;
}

function Inspector({ page, node, operation, timing, onClose }: { page: PlanGraphPage; node?: PlanGraphNode; operation?: PlanOperation; timing?: ResourceTiming; onClose(): void }) {
	const live = page.phase === 'running' || page.phase === 'finished';
	const head = <div className="dp-inspector-head"><h2>{node || operation ? 'Resource' : 'Run'}</h2><button type="button" className="dp-icon-button" aria-label="Hide inspector" title="Hide inspector" onClick={onClose}><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></button></div>;
	if (!node && !operation) {
		return <aside className="dp-inspector" aria-label="Inspector">
			{head}
			<dl className="dp-facts">
				<div><dt>Status</dt><dd>{page.job ? <span className={'dp-pill tone-' + JOB_TONE[page.job]}>{JOB_LABEL[page.job]}</span> : <span className="dp-muted">Nothing running</span>}</dd></div>
				{page.engine ? <div><dt>Engine</dt><dd>{page.engine}</dd></div> : null}
				{page.target ? <div><dt>Target</dt><dd>{page.target}</dd></div> : null}
				{page.applyStartedAt ? <div><dt>Apply started</dt><dd>{new Date(page.applyStartedAt).toLocaleString()}</dd></div> : null}
				{page.durationMs !== undefined && live ? <div><dt>{page.phase === 'running' ? 'Elapsed' : 'Took'}</dt><dd>{duration(page.durationMs)}</dd></div> : null}
				{page.expiresInSeconds !== undefined ? <div><dt>Plan valid for</dt><dd>about {Math.ceil(page.expiresInSeconds / 60)} min</dd></div> : null}
			</dl>
			<p className="dp-muted dp-small">Select a resource in the graph or under Operations to see what the plan does to it, what it depends on, and what the engine reported for it.</p>
		</aside>;
	}
	const address = node?.address ?? operation!.address;
	const action = node?.action ?? operation!.action;
	const status = node?.status ?? operation!.status;
	const change = CHANGE[action] ?? { prior: 'Exists', result: ACTION_LABEL[action] ?? action };
	const diagnostics = page.log.diagnostics.filter(d => d.address && (d.address === address || d.address.startsWith(address + '[') || d.address.startsWith(address + '.')));
	return <aside className="dp-inspector" aria-label="Inspector">
		{head}
		<code className="dp-address">{address}</code>
		<div className="dp-inspector-pills">
			<span className={'dp-pill tone-' + action}>{ACTION_LABEL[action]}</span>
			{live && action !== 'group' ? <span className={'dp-pill tone-' + toneOf({ action, status })}>{statusLabel(status, page.phase)}</span> : null}
			{node?.resourceType && cloudOf(node.resourceType) ? <span className="dp-pill tone-neutral">{cloudOf(node.resourceType)}</span> : null}
		</div>
		<dl className="dp-facts">
			{node?.resourceType ? <div><dt>Type</dt><dd><code>{node.resourceType}</code></dd></div> : null}
			{node?.group ? <div><dt>Group</dt><dd>{node.group}</dd></div> : null}
			<div><dt>Before</dt><dd>{change.prior}</dd></div>
			<div><dt>After</dt><dd>{change.result}</dd></div>
			{node?.memberActions ? <div><dt>Members</dt><dd>{Object.entries(node.memberActions).map(([a, n]) => <span key={a}>{n} {ACTION_LABEL[a]?.toLowerCase()}</span>)}</dd></div> : null}
			{timing?.startedAtMs !== undefined ? <div><dt>Started</dt><dd>{page.applyStartedAt ? clock(page.applyStartedAt + timing.startedAtMs) : offset(timing.startedAtMs)}</dd></div> : null}
			{timing?.endedAtMs !== undefined ? <div><dt>{timing.status === 'errored' ? 'Failed' : 'Finished'}</dt><dd>{page.applyStartedAt ? clock(page.applyStartedAt + timing.endedAtMs) : offset(timing.endedAtMs)}</dd></div> : null}
			{timing?.elapsedSeconds !== undefined ? <div><dt>Engine elapsed</dt><dd>{timing.elapsedSeconds} s</dd></div> : null}
			{timing?.provisioners.length ? <div><dt>Provisioners</dt><dd>{timing.provisioners.map(p => <span key={p.name}>{p.name}: {p.status}</span>)}</dd></div> : null}
			{node ? <div><dt>Needs first</dt><dd>{node.dependsOn.length ? node.dependsOn.map(a => <code key={a}>{a}</code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
			{node ? <div><dt>Needed by</dt><dd>{node.neededBy.length ? node.neededBy.map(a => <code key={a}>{a}</code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
		</dl>
		{live && !timing && action !== 'group' && action !== 'context' ? <p className="dp-muted dp-small">The engine has not reported anything for this resource yet.</p> : null}
		{!node ? <p className="dp-muted dp-small">Not on the canvas (module or data resource), so its dependencies are not drawn.</p> : null}
		{action === 'replace' || action === 'delete' ? <p className="dp-alert">This removes the existing resource. Data held in it is lost unless it is backed up.</p> : null}
		{diagnostics.length ? <><h3>Diagnostics</h3><DiagnosticList items={diagnostics} /></> : null}
		<p className="dp-muted dp-small">Values are not shown. Sensitive and unknown values stay hidden; the review is bound to this plan and revision.</p>
	</aside>;
}

type ConsoleTab = 'operations' | 'log' | 'raw' | 'diagnostics';

function Console({ page, selected, onSelect, query, filter, open, onOpen, tab, onTab, onExport }: { page: PlanGraphPage; selected: string; onSelect(id: string): void; query: string; filter: string; open: boolean; onOpen(open: boolean): void; tab: ConsoleTab; onTab(tab: ConsoleTab): void; onExport(): void }) {
	const [search, setSearch] = useState('');
	const [level, setLevel] = useState<'all' | 'warn' | 'error'>('all');
	const [paused, setPaused] = useState(false);
	const [autoscroll, setAutoscroll] = useState(true);
	const frozen = useRef<{ entries: readonly LogEntry[]; raw: readonly string[] } | undefined>(undefined);
	if (!paused) { frozen.current = undefined; } else if (!frozen.current) { frozen.current = { entries: page.log.entries, raw: page.log.raw }; }
	const entries = (frozen.current?.entries ?? page.log.entries).filter(e => (level === 'all' || (level === 'error' ? e.level === 'error' : e.level !== 'info')) && (!search || e.text.toLowerCase().includes(search.toLowerCase())));
	const raw = (frozen.current?.raw ?? page.log.raw).filter(line => !search || line.toLowerCase().includes(search.toLowerCase()));
	const body = useRef<HTMLDivElement>(null);
	useEffect(() => { if (open && autoscroll && !paused && body.current && (tab === 'log' || tab === 'raw')) { body.current.scrollTop = body.current.scrollHeight; } }, [page.log.entries.length, open, autoscroll, paused, tab]);
	const graph = page.graph;
	const operations = (graph?.operations ?? []).filter(op => matches(op.address, op.action, query, filter));
	const live = page.phase === 'running' || page.phase === 'finished';
	const errors = page.log.diagnostics.filter(d => d.severity === 'error').length;
	const tabs: { id: ConsoleTab; label: string; count?: number }[] = [
		{ id: 'operations', label: live ? 'Resource progress' : 'Operations', count: graph?.operations.length ?? 0 },
		{ id: 'log', label: 'Log', count: page.log.entries.length },
		{ id: 'raw', label: 'Raw (redacted)' },
		{ id: 'diagnostics', label: 'Diagnostics', count: page.log.diagnostics.length },
	];
	const time = (e: LogEntry) => page.applyStartedAt ? clock(page.applyStartedAt + e.atMs) : offset(e.atMs);
	return <section className={'dp-console' + (open ? ' is-open' : '')} aria-label="Console">
		<div className="dp-console-bar">
			<div className="dp-tabs" role="tablist">
				{tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={open && tab === t.id} className={open && tab === t.id ? 'is-active' : ''} onClick={() => { onTab(t.id); onOpen(true); }}>
					{t.label}{t.count !== undefined ? <span className={'dp-count' + (t.id === 'diagnostics' && errors ? ' tone-error' : '')}>{t.count}</span> : null}
				</button>)}
			</div>
			<div className="dp-console-tools">
				{open && (tab === 'log' || tab === 'raw') ? <>
					<input type="search" placeholder="Search log" aria-label="Search log" value={search} onChange={e => setSearch(e.target.value)} />
					{tab === 'log' ? <select aria-label="Level" value={level} onChange={e => setLevel(e.target.value as typeof level)}><option value="all">All levels</option><option value="warn">Warnings and errors</option><option value="error">Errors</option></select> : null}
					<label className="dp-switch"><input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)} /> Pause</label>
					<label className="dp-switch"><input type="checkbox" checked={autoscroll} onChange={e => setAutoscroll(e.target.checked)} /> Autoscroll</label>
				</> : null}
				{page.canExport ? <button type="button" className="dp-secondary dp-small-button" onClick={onExport} title="Save a sanitized JSON record of this run">Export</button> : null}
				<button type="button" className="dp-icon-button" aria-label={open ? 'Collapse console' : 'Expand console'} aria-expanded={open} onClick={() => onOpen(!open)}>
					<svg viewBox="0 0 24 24"><path d={open ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'} /></svg>
				</button>
			</div>
		</div>
		{open ? <div className="dp-console-body" ref={body} role="tabpanel">
			{tab === 'operations' ? (graph ? <table className="dp-ops">
				<thead><tr><th scope="col">Resource</th><th scope="col">Action</th><th scope="col">{live ? 'Status' : 'On canvas'}</th>{live ? <th scope="col">Engine elapsed</th> : null}</tr></thead>
				<tbody>
					{operations.map(op => {
						const id = graph.nodes.find(n => n.address === op.address)?.id ?? op.address;
						const timing = page.timings[op.address];
						return <tr key={op.address} className={selected === id ? 'is-selected' : ''} onClick={() => onSelect(id)}>
							<td><button type="button" className="dp-row-button" onClick={() => onSelect(id)}><code>{op.address}</code></button></td>
							<td><span className={'dp-pill tone-' + op.action}>{ACTION_LABEL[op.action]}</span></td>
							<td>{live ? <span className={'dp-pill tone-' + toneOf(op)}>{statusLabel(op.status, page.phase)}</span> : <span className="dp-muted">{op.inGraph ? 'Yes' : 'No'}</span>}</td>
							{live ? <td className="dp-muted">{timing?.elapsedSeconds !== undefined ? `${timing.elapsedSeconds} s` : ''}</td> : null}
						</tr>;
					})}
					{!operations.length ? <tr><td colSpan={4} className="dp-muted">No operations match.</td></tr> : null}
				</tbody>
			</table> : <p className="dp-muted">No plan yet.</p>) : null}
			{tab === 'log' ? (entries.length ? <ol className="dp-log">
				{page.log.gap ? <li className="dp-log-gap">Older events were dropped by the service; resource statuses above are still complete.</li> : null}
				{entries.map(e => <li key={e.seq} className={'is-' + e.level}>
					<time>{time(e)}</time><span className={'dp-level is-' + e.level}>{e.level === 'error' ? 'ERR' : e.level === 'warn' ? 'WRN' : 'INF'}</span>
					<span className="dp-log-text">{e.address ? <button type="button" className="dp-row-button" onClick={() => onSelect(graph?.nodes.find(n => n.address === e.address)?.id ?? e.address!)}>{e.text}</button> : e.text}</span>
				</li>)}
			</ol> : <p className="dp-muted">{page.phase === 'running' ? 'Waiting for the engine to report…' : 'No events yet. Events appear here while a deployment applies.'}</p>) : null}
			{tab === 'raw' ? (raw.length ? <pre className="dp-raw">{raw.join('\n')}</pre> : <p className="dp-muted">No events yet. The service sends addresses, actions, statuses and sanitized messages only; values are never read.</p>) : null}
			{tab === 'diagnostics' ? <DiagnosticList items={page.log.diagnostics} /> : null}
		</div> : null}
	</section>;
}

function History({ items, viewing, onPick, onClose }: { items: readonly HistoryItem[]; viewing?: string; onPick(id: string | null): void; onClose(): void }) {
	const tone = (state: HistoryItem['state']) => state === 'succeeded' ? 'done' : state === 'cancelled' ? 'neutral' : state === 'running' ? 'running' : 'error';
	return <aside className="dp-history" aria-label="Deployment history">
		<div className="dp-inspector-head"><h2>History</h2><button type="button" className="dp-icon-button" aria-label="Close history" onClick={onClose}><svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17" /></svg></button></div>
		{viewing ? <button type="button" className="dp-secondary dp-small-button dp-back" onClick={() => onPick(null)}>Back to the current run</button> : null}
		{items.length ? <ol>
			{items.map(item => <li key={item.id}>
				<button type="button" className={'dp-history-item' + (viewing === item.id ? ' is-active' : '')} disabled={!item.detailed} onClick={() => onPick(item.id)} title={item.detailed ? 'Open this run' : 'Only the summary was kept for this older run'}>
					<span className={'dp-history-dot tone-' + tone(item.state)} aria-hidden="true" />
					<span><b>{item.title}</b><small>{new Date(item.startedAt).toLocaleString()}</small><small className="dp-muted">{item.counts}</small></span>
				</button>
			</li>)}
		</ol> : <p className="dp-muted">No runs yet for this architecture.</p>}
	</aside>;
}

export function DeployPlanApp({ host, initial }: { host: HostApi; initial?: PlanGraphPage }) {
	const [page, setPage] = useState<PlanGraphPage | undefined>(initial);
	const [selected, setSelected] = useState('');
	const [query, setQuery] = useState('');
	const [filter, setFilter] = useState('all');
	const [inspectorOpen, setInspectorOpen] = useState(true);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [consoleOpen, setConsoleOpen] = useState(true);
	const [consoleTab, setConsoleTab] = useState<ConsoleTab>('operations');
	const [groupBy, setGroupBy] = useState<'none' | 'module' | 'service'>('none');
	const [collapsed, setCollapsed] = useState<string[]>([]);
	const [fitSignal, setFitSignal] = useState(0);
	useEffect(() => {
		const listener = (event: MessageEvent) => { if (event.data?.type === 'state') { setPage(event.data.page as PlanGraphPage); } };
		window.addEventListener('message', listener);
		host.post({ type: 'ready' });
		return () => window.removeEventListener('message', listener);
	}, [host]);
	// Show the log once the run starts applying: that is where new information appears.
	const job = page?.job;
	useEffect(() => { if (job === 'applying') { setConsoleTab('log'); setConsoleOpen(true); } }, [job]);
	const toggleGroup = useMemo(() => (key: string) => setCollapsed(current => {
		const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
		host.post({ type: 'layout', action: groupBy, value: next });
		return next;
	}), [host, groupBy]);
	if (!page) { return <div className="dp-skeleton" aria-busy="true"><span /><span /><span /></div>; }
	const act = (action: Action) => host.post({ type: 'action', action });
	const setGrouping = (value: typeof groupBy) => { setGroupBy(value); setCollapsed([]); host.post({ type: 'layout', action: value, value: [] }); };
	const graph = page.graph;
	const node = graph?.nodes.find(n => n.id === selected);
	const operation = graph?.operations.find(op => op.address === (node?.address ?? selected));
	const timing = page.timings[node?.address ?? operation?.address ?? ''];
	const s = page.summary;
	const busy = page.phase === 'planning' || page.phase === 'confirming' || page.phase === 'running';
	const destructive = page.destroy || !!(s && (s.delete || s.replace));
	const minutes = page.expiresInSeconds !== undefined ? Math.ceil(page.expiresInSeconds / 60) : undefined;
	const offGraph = graph ? graph.operations.filter(op => !op.inGraph).length : 0;
	const viewingPast = !!page.viewingHistory;
	return <div className="dp-app">
		<header className="dp-header">
			<div className="dp-title">
				<span className="dp-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3c3.2 2.2 4.8 5.4 4.6 9.6l2.1 2.6-2.9 1.2-1.6-1.9h-4.4l-1.6 1.9-2.9-1.2 2.1-2.6C7.2 8.4 8.8 5.2 12 3Z" /><circle cx="12" cy="9.6" r="1.6" className="fill" /><path d="M10.6 17.4 12 21l1.4-3.6" /></svg></span>
				<div>
					<h1>{viewingPast ? 'Past run' : page.destroy ? 'Destroy plan' : 'Deployment Studio'}<span className="dp-arch">{page.architectureName}</span></h1>
					<p className="dp-muted">{[page.engine, page.target].filter(Boolean).join(' · ') || 'Plan a deployment to review every change before anything happens.'}</p>
				</div>
			</div>
			<div className="dp-header-tools">
				{page.job ? <span className={'dp-live tone-' + JOB_TONE[page.job]} role="status"><span className="dp-live-dot" aria-hidden="true" />{JOB_LABEL[page.job]}{page.phase === 'running' && page.durationMs !== undefined ? <span className="dp-live-time">{duration(page.durationMs)}</span> : null}</span> : <span className="dp-live tone-neutral" role="status"><span className="dp-live-dot" aria-hidden="true" />No plan</span>}
				<button type="button" className={'dp-secondary dp-small-button' + (historyOpen ? ' is-on' : '')} aria-pressed={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>History{page.history.length ? ` (${page.history.length})` : ''}</button>
			</div>
		</header>
		{page.tiles.length ? <Tiles tiles={page.tiles} /> : null}
		<section className="dp-card dp-stages" aria-label="Stages"><StageTimeline stages={page.stages} /></section>
		{page.notice ? <p className={'dp-notice tone-' + page.notice.tone} role="status">{page.notice.text}</p> : null}
		{destructive && page.phase === 'planned' ? <p className="dp-alert dp-wide" role="note"><b>{page.destroy ? 'This removes every resource in the state.' : 'This plan destroys or replaces resources.'}</b> Check them in the graph before you deploy.</p> : null}
		<div className={'dp-workspace' + (inspectorOpen || historyOpen ? ' has-side' : '')}>
			<section className="dp-card dp-graph-card" aria-label="Changed resources">
				<div className="dp-card-head">
					<h2>Changed resources <span className="dp-muted">{graph ? `${graph.nodes.filter(n => n.action !== 'context').length} in view` : ''}</span></h2>
					{graph ? <div className="dp-controls">
						<input type="search" placeholder="Search resources" aria-label="Search resources" value={query} onChange={e => setQuery(e.target.value)} />
						<select aria-label="Filter by action" value={filter} onChange={e => setFilter(e.target.value)}>
							<option value="all">All changes</option><option value="create">Create</option><option value="update">Update</option><option value="replace">Replace</option><option value="delete">Destroy</option>
						</select>
						<select aria-label="Group by" value={groupBy} onChange={e => setGrouping(e.target.value as typeof groupBy)}>
							<option value="none">No groups</option><option value="module">Group by module</option><option value="service">Group by service</option>
						</select>
						<label className="dp-switch"><input type="checkbox" checked={page.includeContext} onChange={e => host.post({ type: 'context', value: e.target.checked })} /> Connected</label>
						<button type="button" className="dp-secondary dp-small-button" onClick={() => setFitSignal(n => n + 1)} title="Fit the graph to the view">Fit</button>
						<button type="button" className="dp-secondary dp-small-button" onClick={() => { setQuery(''); setFilter('all'); setSelected(''); setFitSignal(n => n + 1); }} title="Clear search, filter and selection">Reset</button>
						{!inspectorOpen && !historyOpen ? <button type="button" className="dp-secondary dp-small-button" onClick={() => setInspectorOpen(true)}>Inspector</button> : null}
					</div> : null}
				</div>
				{graph && graph.groups.length && groupBy !== 'none' ? <div className="dp-groups" role="group" aria-label="Groups">
					{graph.groups.map(g => <button key={g.key} type="button" className={'dp-chip' + (g.collapsed ? ' is-collapsed' : '')} aria-pressed={g.collapsed} onClick={() => toggleGroup(g.key)} title={g.collapsed ? 'Expand' : 'Collapse'}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d={g.collapsed ? 'm9 6 6 6-6 6' : 'm6 9 6 6 6-6'} /></svg>{g.label}<span className="dp-count">{g.size}</span>
					</button>)}
				</div> : null}
				<div className="dp-graph" role="group" aria-label="Changed resources graph" style={graph ? { height: graphHeight(graph.nodes) } : undefined}>
					{graph ? <ReactFlowProvider><Graph page={page} selected={selected} onSelect={setSelected} query={query} filter={filter} onToggleGroup={toggleGroup} fitSignal={fitSignal} /></ReactFlowProvider>
						: <div className="dp-empty">{page.phase === 'planning' ? 'Planning with refresh and state locking…' : 'No plan yet. Plan a deployment to see what would change.'}</div>}
				</div>
				<p className="dp-caption dp-muted">{offGraph ? `${offGraph} change${offGraph === 1 ? ' is' : 's are'} not on the canvas and listed under Operations. ` : ''}Dependencies run left to right. Only changed resources and their direct connections are drawn; the full topology stays in the canvas.</p>
			</section>
			{historyOpen ? <History items={page.history} viewing={page.viewingHistory} onPick={id => { setSelected(''); host.post({ type: 'history', value: id }); }} onClose={() => setHistoryOpen(false)} />
				: inspectorOpen ? <Inspector page={page} node={node} operation={operation} timing={timing} onClose={() => setInspectorOpen(false)} /> : null}
		</div>
		<Console page={page} selected={selected} onSelect={id => { setSelected(id); if (!inspectorOpen && !historyOpen) { setInspectorOpen(true); } }} query={query} filter={filter} open={consoleOpen} onOpen={setConsoleOpen} tab={consoleTab} onTab={setConsoleTab} onExport={() => act('export')} />
		<footer className="dp-footer">
			<span className="dp-muted">{viewingPast ? 'A past run. Nothing here can change the cloud.' : page.phase === 'planned' && minutes !== undefined ? `Plan valid for about ${minutes} min. Deploy applies exactly this plan.` : page.phase === 'running' ? 'Keep this window open. Stopping an apply part-way is not supported, so there is no cancel.' : 'Plans use refresh and state locking. Nothing changes until you confirm. A retry always plans again.'}</span>
			<span className="dp-actions">
				<button type="button" className="dp-secondary" onClick={() => act('log')}>Open log</button>
				{page.phase === 'planned' && !viewingPast ? <button type="button" className="dp-secondary" onClick={() => act('discard')}>Discard plan</button> : null}
				{!viewingPast ? <button type="button" className="dp-secondary" disabled={busy} onClick={() => act('plan')}>{graph ? 'Plan again' : 'Plan deployment'}</button> : null}
				{page.phase === 'planned' && !viewingPast ? <button type="button" className={destructive ? 'dp-danger' : 'dp-primary'} disabled={!page.canApprove} onClick={() => act('confirm')}>{page.destroy ? 'Destroy…' : 'Approve and deploy…'}</button> : null}
			</span>
		</footer>
	</div>;
}
