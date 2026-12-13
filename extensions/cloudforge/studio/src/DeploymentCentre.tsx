/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Deployment Centre: the guarded deploy of this architecture as a left-to-right dependency graph of
 * the changed resources, a stage path, a resource inspector and an activity log. It only shows what
 * the plan, the host and the engine reported (see deploymentCentre.ts); it never edits anything.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, ArrowLeft, Ban, Box, Check, CheckCircle2, ChevronDown, ChevronUp, Circle, CircleDashed, CircleHelp, Clock, Copy, Crosshair, Loader2, Maximize2, Minus, Plus, RotateCcw, Search, X, XCircle } from 'lucide-react';
import type { Architecture } from './model.ts';
import type { HostDeploymentView } from './webviewBridge.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { actionVerb, buildDeploymentModel, formatSeconds, stateLabels, type DeploymentModel, type DeploymentNode, type DeploymentStageRow, type ResourceState, type StageStatus } from './deploymentCentre.ts';

const NODE_WIDTH = 228;
const NODE_HEIGHT = 58;
const GAP_X = 96;
const GAP_Y = 22;
/** Log rows rendered at once; older rows stay in the model. shortcut: no list virtualisation, add it if runs exceed a few thousand events. */
const LOG_LIMIT = 600;

type Filter = 'all' | 'active' | 'failed' | 'done' | 'waiting';
const filterLabels: Record<Filter, string> = { all: 'All', active: 'Running', waiting: 'Pending', done: 'Completed', failed: 'Failed' };
const activeStates: ReadonlySet<ResourceState> = new Set(['creating', 'updating', 'replacing', 'destroying', 'reading']);

function matchesFilter(node: DeploymentNode, filter: Filter): boolean {
	return filter === 'all' || (filter === 'active' && activeStates.has(node.state)) || (filter === 'failed' && node.state === 'failed')
		|| (filter === 'done' && node.state === 'completed') || (filter === 'waiting' && (node.state === 'pending' || node.state === 'planned' || node.state === 'notStarted'));
}

function StateIcon({ state, size = 14 }: { state: ResourceState; size?: number }) {
	if (activeStates.has(state)) { return <Loader2 size={size} className="dc-spin" aria-hidden />; }
	if (state === 'completed') { return <CheckCircle2 size={size} aria-hidden />; }
	if (state === 'failed') { return <XCircle size={size} aria-hidden />; }
	if (state === 'unknown') { return <CircleHelp size={size} aria-hidden />; }
	if (state === 'unchanged') { return <Circle size={size} aria-hidden />; }
	if (state === 'notStarted') { return <Ban size={size} aria-hidden />; }
	return <CircleDashed size={size} aria-hidden />;
}

function StageIcon({ status }: { status: StageStatus }) {
	if (status === 'done') { return <Check size={13} aria-hidden />; }
	if (status === 'running') { return <Loader2 size={13} className="dc-spin" aria-hidden />; }
	if (status === 'waiting') { return <Clock size={13} aria-hidden />; }
	if (status === 'failed') { return <X size={13} aria-hidden />; }
	if (status === 'cancelled') { return <Ban size={13} aria-hidden />; }
	if (status === 'unknown') { return <CircleHelp size={13} aria-hidden />; }
	return <Minus size={13} aria-hidden />;
}

interface NodeData extends Record<string, unknown> { node: DeploymentNode; icon?: string; dimmed: boolean; now: number }
type FlowNode = Node<NodeData, 'resource'>;

/** Seconds an operation has run: the engine's own figure when it reported one, otherwise time since its start. */
function elapsedOf(node: DeploymentNode, now: number): number | undefined {
	if (node.elapsedSeconds !== undefined) { return node.elapsedSeconds; }
	const started = node.startedAt ? Date.parse(node.startedAt) : NaN;
	if (Number.isNaN(started)) { return undefined; }
	const end = node.finishedAt ? Date.parse(node.finishedAt) : activeStates.has(node.state) ? now : NaN;
	return Number.isNaN(end) ? undefined : Math.max(0, (end - started) / 1000);
}

const ResourceCard = memo(function ResourceCard({ data, selected }: NodeProps<FlowNode>) {
	const { node, icon, dimmed, now } = data;
	const elapsed = activeStates.has(node.state) || node.state === 'completed' || node.state === 'failed' ? elapsedOf(node, now) : undefined;
	return <div className={`dc-node is-${node.state} action-${node.action}${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`} title={node.id}>
		<Handle type="target" position={Position.Left} isConnectable={false} />
		<span className="dc-node-icon">{icon ? <img src={'./assets/' + icon} alt="" /> : <Box size={18} aria-hidden />}</span>
		<span className="dc-node-text">
			<strong>{node.name}</strong>
			<small>{node.type}</small>
		</span>
		<span className="dc-node-status">
			<StateIcon state={node.state} />
			<span>{node.action === 'context' ? 'Context' : stateLabels[node.state]}{elapsed !== undefined ? ' · ' + formatSeconds(elapsed) : ''}</span>
		</span>
		<Handle type="source" position={Position.Right} isConnectable={false} />
	</div>;
});
const nodeTypes = { resource: ResourceCard };

interface LogEntry { key: string; at?: number; stage: 'plan' | 'approve' | 'apply'; tone: 'info' | 'ok' | 'live' | 'warn' | 'bad'; text: string; address?: string }

function engineTime(at: string | undefined): number | undefined {
	const value = at ? Date.parse(at) : NaN;
	return Number.isNaN(value) ? undefined : value;
}

function logEntries(view: HostDeploymentView): LogEntry[] {
	const entries: LogEntry[] = [{ key: 'plan-start', at: view.times.planStarted, stage: 'plan', tone: 'info', text: (view.destroy ? 'Destroy plan started' : 'Plan started') + (view.engine ? ` with ${view.engine} ${view.engineVersion ?? ''}`.trimEnd() : '') }];
	view.planDiagnostics.forEach((diagnostic, index) => entries.push({ key: 'plan-diag-' + index, at: view.times.planFinished, stage: 'plan', tone: diagnostic.severity === 'error' ? 'bad' : 'warn', text: diagnostic.summary + (diagnostic.detail ? ' — ' + diagnostic.detail : ''), ...(diagnostic.address ? { address: diagnostic.address } : {}) }));
	if (view.times.planFinished && view.stage !== 'planFailed') {
		entries.push({ key: 'plan-done', at: view.times.planFinished, stage: 'plan', tone: 'ok', text: view.stage === 'noChanges' ? 'Plan finished: nothing to change' : `Plan ready: ${view.changes.filter(change => change.actionKind !== 'noOp' && change.actionKind !== 'read').length} changes to review` });
	}
	if (view.stage === 'cancelled') { entries.push({ key: 'cancelled', at: view.times.finished, stage: 'approve', tone: 'warn', text: 'Confirmation cancelled. Nothing was changed.' }); }
	if (view.stage === 'planExpired') { entries.push({ key: 'expired', at: view.times.finished, stage: 'approve', tone: 'warn', text: 'The reviewed plan was no longer valid. Nothing was changed; plan again.' }); }
	if (view.times.applyStarted) { entries.push({ key: 'approved', at: view.times.applyStarted, stage: 'approve', tone: 'ok', text: (view.destroy ? 'Destroy' : 'Apply') + ' confirmed and started' }); }
	for (const event of view.progress?.events ?? []) {
		const at = engineTime(event.at);
		const key = 'event-' + event.seq;
		if (event.kind === 'diagnostic') {
			entries.push({ key, at, stage: 'apply', tone: event.severity === 'error' ? 'bad' : 'warn', text: event.summary ?? 'Engine diagnostic', ...(event.address ? { address: event.address } : {}) });
		} else if (event.kind === 'summary') {
			const summary = view.progress?.changeSummary;
			entries.push({ key, at, stage: 'apply', tone: 'info', text: summary ? `Engine summary: ${summary.add} added, ${summary.change} changed, ${summary.remove} destroyed` : 'Engine summary reported' });
		} else if (event.address) {
			const done = event.kind !== 'running';
			const text = event.kind === 'errored' ? `Failed: ${actionVerb(event.action ?? '', false).toLowerCase()} ${event.address}` : `${actionVerb(event.action ?? '', done)} ${event.address}${event.elapsedSeconds !== undefined ? ` (${formatSeconds(event.elapsedSeconds)})` : ''}`;
			entries.push({ key, at, stage: 'apply', tone: event.kind === 'errored' ? 'bad' : done ? 'ok' : 'live', text, address: event.address });
		}
	}
	if (view.progress?.truncated) { entries.push({ key: 'truncated', stage: 'apply', tone: 'warn', text: 'Some events were left out because the run passed the size limit.' }); }
	const end: Partial<Record<HostDeploymentView['stage'], [LogEntry['tone'], string]>> = {
		succeeded: ['ok', 'The engine reported success.'], failed: ['bad', 'The engine reported a failure. Some resources may have changed; plan again before retrying.'],
		interrupted: ['bad', 'The run was interrupted. Its outcome is unknown; review the state and plan again.'], lost: ['bad', 'CloudForge lost contact with the run. It may still be running; check the cloud before retrying.'],
	};
	const ending = end[view.stage];
	if (ending) { entries.push({ key: 'end', at: view.times.finished, stage: 'apply', tone: ending[0], text: ending[1] }); }
	return entries;
}

const clock = (at: number | undefined) => at === undefined ? '' : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const stageTitles: Record<HostDeploymentView['stage'], string> = {
	planning: 'Planning', planFailed: 'Plan failed', noChanges: 'No changes', awaitingApproval: 'Awaiting approval', cancelled: 'Cancelled', planExpired: 'Plan expired',
	applying: 'Applying', succeeded: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', lost: 'Outcome unknown',
};
const stageTone: Record<HostDeploymentView['stage'], string> = {
	planning: 'live', planFailed: 'bad', noChanges: 'muted', awaitingApproval: 'warn', cancelled: 'muted', planExpired: 'warn', applying: 'live', succeeded: 'ok', failed: 'bad', interrupted: 'bad', lost: 'bad',
};

export interface DeploymentCentreProps {
	readonly deployment: HostDeploymentView;
	readonly architecture?: Architecture;
	readonly theme: 'light' | 'dark';
	readonly onClose: () => void;
	readonly onPlanAgain?: () => void;
	readonly onShowInDesign?: (resourceId: string) => void;
}

export function DeploymentCentre(props: DeploymentCentreProps) {
	return <ReactFlowProvider><DeploymentCentreView {...props} /></ReactFlowProvider>;
}

function DeploymentCentreView({ deployment, architecture, theme, onClose, onPlanAgain, onShowInDesign }: DeploymentCentreProps) {
	const flow = useReactFlow();
	const [now, setNow] = useState(() => Date.now());
	const live = deployment.stage === 'planning' || deployment.stage === 'applying';
	useEffect(() => {
		setNow(Date.now());
		if (!live) { return; }
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [live, deployment]);
	const model: DeploymentModel = useMemo(() => buildDeploymentModel(deployment, architecture), [deployment, architecture]);
	const [selectedId, setSelectedId] = useState<string>();
	const [filter, setFilter] = useState<Filter>('all');
	const [query, setQuery] = useState('');
	const [logOpen, setLogOpen] = useState(false);
	const [logScope, setLogScope] = useState<'all' | 'problems' | 'selected'>('all');
	const [stageFilter, setStageFilter] = useState<LogEntry['stage']>();
	const selected = model.nodes.find(node => node.id === selectedId);
	const icons = useMemo(() => {
		const map = new Map<string, string>();
		for (const resource of architecture?.resources ?? []) { map.set(resource.id, resourceGraphic(resource).icon); }
		return map;
	}, [architecture]);
	// Positions depend only on which resources are in the plan (column and row), so live updates never move a card.
	const positions = useMemo(() => {
		const heights = new Map<number, number>();
		for (const node of model.nodes) { heights.set(node.column, (heights.get(node.column) ?? 0) + 1); }
		const tallest = Math.max(1, ...heights.values());
		return new Map(model.nodes.map(node => [node.id, {
			x: node.column * (NODE_WIDTH + GAP_X),
			y: node.row * (NODE_HEIGHT + GAP_Y) + ((tallest - (heights.get(node.column) ?? 1)) * (NODE_HEIGHT + GAP_Y)) / 2,
		}]));
	}, [model.nodes]);
	const needle = query.trim().toLowerCase();
	const related = useMemo(() => {
		if (!selected) { return undefined; }
		const ids = new Set([selected.id, ...selected.dependsOn]);
		for (const node of model.nodes) { if (node.dependsOn.includes(selected.id)) { ids.add(node.id); } }
		return ids;
	}, [selected, model.nodes]);
	const nodes: FlowNode[] = useMemo(() => model.nodes.map(node => ({
		id: node.id, type: 'resource' as const, position: positions.get(node.id) ?? { x: 0, y: 0 }, width: NODE_WIDTH, height: NODE_HEIGHT,
		selected: node.id === selectedId, draggable: false, connectable: false,
		data: {
			node, now, icon: node.resourceId ? icons.get(node.resourceId) : undefined,
			dimmed: !matchesFilter(node, filter) || (needle !== '' && !(node.id.toLowerCase().includes(needle))) || (related !== undefined && !related.has(node.id)),
		},
	})), [model.nodes, positions, selectedId, icons, filter, needle, related, now]);
	const stateById = useMemo(() => new Map(model.nodes.map(node => [node.id, node.state])), [model.nodes]);
	const edges: Edge[] = useMemo(() => model.edges.map(edge => {
		const target = stateById.get(edge.target);
		const sourceReady = stateById.get(edge.source) === 'completed' || stateById.get(edge.source) === 'unchanged';
		const active = !!target && activeStates.has(target) && sourceReady;
		const onPath = related?.has(edge.source) && related.has(edge.target) && (edge.source === selectedId || edge.target === selectedId);
		return {
			id: edge.id, source: edge.source, target: edge.target, type: 'default', animated: active, focusable: false,
			className: `dc-edge${active ? ' is-active' : ''}${target === 'completed' && sourceReady ? ' is-done' : ''}${onPath ? ' is-path' : ''}${related && !onPath ? ' is-dimmed' : ''}`,
			markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
		};
	}), [model.edges, stateById, related, selectedId]);
	const entries = useMemo(() => logEntries(deployment), [deployment]);
	const shownEntries = entries.filter(entry => (logScope !== 'problems' || entry.tone === 'bad' || entry.tone === 'warn')
		&& (logScope !== 'selected' || (selected && entry.address === selected.id))
		&& (!stageFilter || entry.stage === stageFilter)
		&& (needle === '' || entry.text.toLowerCase().includes(needle))).slice(-LOG_LIMIT);
	const logRef = useRef<HTMLOListElement>(null);
	const pinned = useRef(true);
	useEffect(() => {
		const list = logRef.current;
		if (list && pinned.current) { list.scrollTop = list.scrollHeight; }
	}, [shownEntries.length, logOpen]);
	const { counts } = model;
	const started = deployment.times.applyStarted ?? deployment.times.planStarted;
	const elapsedMs = (deployment.times.finished ?? now) - started;
	const latest = entries[entries.length - 1];
	const problems = entries.filter(entry => entry.tone === 'bad').length;
	const terminalStage = deployment.stage !== 'planning' && deployment.stage !== 'applying' && deployment.stage !== 'awaitingApproval';
	const selectEntry = (address: string | undefined) => { if (address && model.nodes.some(node => node.id === address)) { setSelectedId(address); void flow.fitView({ nodes: [{ id: address }], maxZoom: 1.1, duration: 200, padding: 0.6 }); } };
	const copyLog = () => { void navigator.clipboard?.writeText(shownEntries.map(entry => `${clock(entry.at)}\t${entry.text}`).join('\n')); };

	return <section className={`deployment-centre theme-${theme}`} aria-label="Deployment Centre">
		<header className="dc-header">
			<button type="button" className="quiet-button dc-back" onClick={onClose} title="Back to the design canvas"><ArrowLeft size={14} /><span>Design</span></button>
			<div className="dc-title">
				<h2>{deployment.destroy ? 'Destroy' : 'Deployment'} · {deployment.architectureName}</h2>
				<p>
					{deployment.engine ? <span>{deployment.engine} {deployment.engineVersion}</span> : null}
					{deployment.targets.map(target => <span key={target.provider + (target.alias ?? '')}>{target.provider}{target.alias ? ` (${target.alias})` : ''}: {target.targetName ?? 'unknown target'}</span>)}
					{deployment.targets.length === 0 && deployment.stage !== 'planning' ? <span>No linked cloud account</span> : null}
					{deployment.deploymentId ? <span className="dc-mono" title="Deployment id">{deployment.deploymentId.slice(0, 8)}</span> : null}
				</p>
			</div>
			<span className={`dc-pill tone-${stageTone[deployment.stage]}`}>{live ? <Loader2 size={12} className="dc-spin" aria-hidden /> : null}{stageTitles[deployment.stage]}</span>
			<span className="dc-elapsed" title={deployment.times.applyStarted ? 'Time since the apply started' : 'Time since planning started'}><Clock size={13} aria-hidden />{formatSeconds(elapsedMs / 1000)}</span>
			{terminalStage && onPlanAgain ? <button type="button" className="primary-button" onClick={onPlanAgain} title="Plan again from the saved Terraform, review, then confirm"><RotateCcw size={14} /><span>Plan Again…</span></button> : null}
		</header>

		<div className="dc-summary" role="group" aria-label="Deployment summary">
			<div className="dc-stages" role="list">
				{model.stages.map((stage: DeploymentStageRow, index) => <button key={stage.id} type="button" role="listitem" className={`dc-stage is-${stage.status}${stageFilter === stage.id ? ' is-filtered' : ''}`} disabled={stage.id === 'verify'}
					title={stage.id === 'verify' ? 'Post-deployment verification is not run by CloudForge yet' : 'Show this stage in the log'}
					onClick={() => { if (stage.id !== 'verify') { setStageFilter(current => current === stage.id ? undefined : stage.id as LogEntry['stage']); setLogOpen(true); } }}>
					<span className="dc-stage-mark"><StageIcon status={stage.status} /></span>
					<span className="dc-stage-text"><strong>{stage.label}</strong><small title={stage.note}>{stage.note}</small>{stage.started ? <small>{clock(stage.started)}{stage.finished ? ' · ' + formatSeconds((stage.finished - stage.started) / 1000) : ''}</small> : null}</span>
					{index < model.stages.length - 1 ? <span className="dc-stage-line" aria-hidden /> : null}
				</button>)}
			</div>
			<dl className="dc-counts">
				<div><dt>Planned</dt><dd><span className="add">+{counts.create}</span> <span className="change">~{counts.update}</span> <span className="replace">±{counts.replace}</span> <span className="remove">−{counts.delete}</span></dd></div>
				<div><dt>Completed</dt><dd>{counts.completed} of {counts.total}</dd></div>
				<div><dt>Running</dt><dd>{counts.running}</dd></div>
				<div><dt>Pending</dt><dd>{counts.pending}</dd></div>
				<div className={counts.failed ? 'is-bad' : ''}><dt>Failed</dt><dd>{counts.failed}</dd></div>
			</dl>
			<div className="dc-progress" role="progressbar" aria-label="Resource operations completed" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.completed} title="Completed operations out of planned changes. Not a time estimate.">
				<span className="done" style={{ width: counts.total ? (counts.completed / counts.total) * 100 + '%' : 0 }} />
				<span className="bad" style={{ width: counts.total ? (counts.failed / counts.total) * 100 + '%' : 0 }} />
			</div>
		</div>

		<div className={`dc-body${selected ? ' has-inspector' : ''}`}>
			<div className="dc-graph">
				<div className="dc-toolbar" role="toolbar" aria-label="Graph tools">
					<label className="dc-search"><Search size={13} aria-hidden /><input type="search" placeholder="Search resources" aria-label="Search resources" value={query} onChange={event => setQuery(event.target.value)} /></label>
					<div className="dc-segment" role="group" aria-label="Show">
						{(Object.keys(filterLabels) as Filter[]).map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{filterLabels[key]}</button>)}
					</div>
				</div>
				{model.nodes.length === 0
					? <div className="dc-empty">{deployment.stage === 'planning' ? 'Planning… resources appear when the plan is ready.' : deployment.stage === 'noChanges' ? 'Nothing to change: the cloud already matches the Terraform.' : 'No resource changes to show.'}</div>
					: <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }} minZoom={0.2} maxZoom={1.8}
						nodesDraggable={false} nodesConnectable={false} elementsSelectable proOptions={{ hideAttribution: true }}
						onNodeClick={(_, node) => setSelectedId(current => current === node.id ? undefined : node.id)} onPaneClick={() => setSelectedId(undefined)}>
						<Background variant={BackgroundVariant.Dots} gap={18} size={1} />
						{model.nodes.length > 30 ? <MiniMap pannable zoomable ariaLabel="Deployment graph overview" /> : null}
					</ReactFlow>}
				<div className="dc-zoom" role="group" aria-label="Zoom">
					<button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })}><Plus size={14} /></button>
					<button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })}><Minus size={14} /></button>
					<button type="button" aria-label="Fit to view" title="Fit to view" onClick={() => void flow.fitView({ padding: 0.2, maxZoom: 1.1, duration: 200 })}><Maximize2 size={14} /></button>
				</div>
				<ul className="dc-legend" aria-label="Legend">
					<li className="is-completed"><CheckCircle2 size={12} aria-hidden />Completed</li>
					<li className="is-creating"><Loader2 size={12} aria-hidden />Running</li>
					<li className="is-pending"><CircleDashed size={12} aria-hidden />Pending</li>
					<li className="is-failed"><XCircle size={12} aria-hidden />Failed</li>
					<li className="is-unchanged"><Circle size={12} aria-hidden />Unchanged context</li>
				</ul>
			</div>

			{selected ? <aside className="dc-inspector" aria-label="Selected resource">
				<header>
					<div><h3>{selected.name}</h3><p>{selected.type}</p></div>
					<button type="button" className="dc-icon-button" aria-label="Close resource details" onClick={() => setSelectedId(undefined)}><X size={14} /></button>
				</header>
				<span className={`dc-pill is-${selected.state}`}><StateIcon state={selected.state} size={12} />{selected.action === 'context' ? 'Unchanged (context)' : stateLabels[selected.state]}</span>
				{selected.waitingOn.length ? <p className="dc-note"><Clock size={13} aria-hidden />Waiting on {selected.waitingOn.join(', ')}</p> : null}
				<dl className="dc-kv">
					<div><dt>Address</dt><dd className="dc-mono">{selected.id}</dd></div>
					<div><dt>Planned action</dt><dd>{selected.action === 'context' ? 'None (dependency shown for context)' : selected.action}</dd></div>
					<div><dt>Started</dt><dd>{selected.startedAt ? clock(engineTime(selected.startedAt)) : 'Not reported'}</dd></div>
					<div><dt>Finished</dt><dd>{selected.finishedAt ? clock(engineTime(selected.finishedAt)) : activeStates.has(selected.state) ? 'Running' : 'Not reported'}</dd></div>
					<div><dt>Elapsed</dt><dd>{(() => { const seconds = elapsedOf(selected, now); return seconds === undefined ? '—' : formatSeconds(seconds) + (activeStates.has(selected.state) ? ' so far' : ''); })()}</dd></div>
				</dl>
				<h4>Depends on</h4>
				{selected.dependsOn.length ? <ul className="dc-links">{selected.dependsOn.map(id => <li key={id}><button type="button" onClick={() => selectEntry(id)}><StateIcon state={model.nodes.find(node => node.id === id)?.state ?? 'unknown'} size={12} /><span className="dc-mono">{id}</span></button></li>)}</ul> : <p className="dc-muted">No dependencies in this architecture.</p>}
				{selected.diagnostics.length ? <><h4>Diagnostics</h4><ul className="dc-diagnostics">{selected.diagnostics.map((diagnostic, index) => <li key={index} className={diagnostic.severity === 'error' ? 'is-bad' : 'is-warn'}><AlertTriangle size={13} aria-hidden /><span><strong>{diagnostic.summary}</strong>{diagnostic.detail ? <small>{diagnostic.detail}</small> : null}</span></li>)}</ul><p className="dc-muted">Reported by the engine. CloudForge does not guess a cause.</p></> : null}
				<h4>Activity</h4>
				<ol className="dc-mini-log">{entries.filter(entry => entry.address === selected.id).map(entry => <li key={entry.key} className={'tone-' + entry.tone}><time>{clock(entry.at)}</time><span>{entry.text}</span></li>)}</ol>
				{selected.resourceId && onShowInDesign ? <button type="button" className="quiet-button" onClick={() => onShowInDesign(selected.resourceId!)}><Crosshair size={14} /><span>Show in Design</span></button> : null}
			</aside> : null}
		</div>

		<section className={`dc-log${logOpen ? ' is-open' : ''}`} aria-label="Deployment activity">
			<header>
				<button type="button" className="dc-log-toggle" aria-expanded={logOpen} onClick={() => setLogOpen(open => !open)}>
					{logOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronUp size={14} aria-hidden />}<strong>Activity</strong>
					<span className="dc-muted">{entries.length} events{problems ? ` · ${problems} problems` : ''}</span>
					{!logOpen && latest ? <span className={'dc-latest tone-' + latest.tone}>{latest.text}</span> : null}
				</button>
				{logOpen ? <div className="dc-log-tools">
					<div className="dc-segment" role="group" aria-label="Log scope">
						<button type="button" aria-pressed={logScope === 'all'} onClick={() => setLogScope('all')}>All</button>
						<button type="button" aria-pressed={logScope === 'problems'} onClick={() => setLogScope('problems')}>Problems</button>
						<button type="button" aria-pressed={logScope === 'selected'} disabled={!selected} onClick={() => setLogScope('selected')}>Selected Resource</button>
					</div>
					{stageFilter ? <button type="button" className="dc-chip" onClick={() => setStageFilter(undefined)}>Stage: {stageFilter}<X size={12} aria-hidden /></button> : null}
					<button type="button" className="dc-icon-button" aria-label="Copy shown log lines" title="Copy shown log lines" onClick={copyLog}><Copy size={14} /></button>
				</div> : null}
			</header>
			{logOpen ? <ol ref={logRef} className="dc-log-list" onScroll={event => { const list = event.currentTarget; pinned.current = list.scrollHeight - list.scrollTop - list.clientHeight < 24; }}>
				{shownEntries.length === 0 ? <li className="dc-muted">No matching events.</li> : shownEntries.map(entry => <li key={entry.key} className={'tone-' + entry.tone}>
					<time>{clock(entry.at)}</time>
					<span className="dc-log-text">{entry.address ? <button type="button" className="dc-link" onClick={() => selectEntry(entry.address)}>{entry.text}</button> : entry.text}</span>
				</li>)}
			</ol> : null}
		</section>
	</section>;
}
