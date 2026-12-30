/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Deployment Centre: the guarded deploy of this architecture, read from the Terraform CLI. Resources
 * are circles laid out left to right in the order Terraform can start them (steps), inside bands
 * for the scope they deploy into (module, resource group or network, root module) or their service.
 * It only shows what the plan, the host and the engine reported (see deploymentCentre.ts).
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, ArrowLeft, Ban, Box, Check, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Circle, CircleDashed, CircleHelp, Clock, Copy, Crosshair, GitCompareArrows, Loader2, Maximize2, Minus, Plus, RotateCcw, Search, X, XCircle } from 'lucide-react';
import type { Architecture } from './model.ts';
import type { HostDeploymentView } from './webviewBridge.ts';
import { plannedItem } from './deployChanges.ts';
import { SettingChanges } from './changes/SettingChanges.tsx';
import { resourceGraphic } from './resourceGraphic.ts';
import { actionVerb, arrangeDeployment, buildDeploymentModel, deploymentGrid, formatSeconds, friendlyType, stateLabels, type DeploymentBand, type DeploymentModel, type DeploymentNode, type GroupBy, type ResourceState, type StageStatus, type StatusTally } from './deploymentCentre.ts';

/** Log rows rendered at once; older rows stay in the model. shortcut: no list virtualisation, add it if runs exceed a few thousand events. */
const LOG_LIMIT = 600;
const ORB = 60;
const readableZoom = 0.7;

type Filter = 'all' | 'active' | 'failed' | 'done' | 'waiting';
const filterLabels: Record<Filter, string> = { all: 'All Resources', active: 'Running', waiting: 'Pending', done: 'Completed', failed: 'Failed' };
const groupLabels: Record<GroupBy, string> = { scope: 'Deployment Scope', service: 'Service', none: 'No Grouping' };
const activeStates: ReadonlySet<ResourceState> = new Set(['creating', 'updating', 'replacing', 'destroying', 'reading']);
const actionMarks: Record<string, string> = { create: '+', update: '~', replace: '±', delete: '−', read: '↻', import: '→' };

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
	if (status === 'done') { return <Check size={14} aria-hidden />; }
	if (status === 'running') { return <Loader2 size={14} className="dc-spin" aria-hidden />; }
	if (status === 'waiting') { return <Clock size={14} aria-hidden />; }
	if (status === 'failed') { return <X size={14} aria-hidden />; }
	if (status === 'cancelled') { return <Ban size={14} aria-hidden />; }
	if (status === 'unknown') { return <CircleHelp size={14} aria-hidden />; }
	return <Minus size={14} aria-hidden />;
}

/** Seconds an operation has run: the engine's own figure when it reported one, otherwise time since its start. */
function elapsedOf(node: DeploymentNode, now: number): number | undefined {
	if (node.elapsedSeconds !== undefined) { return node.elapsedSeconds; }
	const started = node.startedAt ? Date.parse(node.startedAt) : NaN;
	if (Number.isNaN(started)) { return undefined; }
	const end = node.finishedAt ? Date.parse(node.finishedAt) : activeStates.has(node.state) ? now : NaN;
	return Number.isNaN(end) ? undefined : Math.max(0, (end - started) / 1000);
}

function TallyBar({ tally }: { tally: StatusTally }) {
	const share = (value: number) => tally.total ? (value / tally.total) * 100 + '%' : '0';
	return <span className="dc-tally-bar" aria-hidden><span className="done" style={{ width: share(tally.completed) }} /><span className="live" style={{ width: share(tally.running) }} /><span className="bad" style={{ width: share(tally.failed) }} /></span>;
}

function tallyText(tally: StatusTally): string {
	const parts = [`${tally.completed} of ${tally.total} done`];
	if (tally.running) { parts.push(`${tally.running} running`); }
	if (tally.failed) { parts.push(`${tally.failed} failed`); }
	if (tally.unknown) { parts.push(`${tally.unknown} unknown`); }
	return parts.join(' · ');
}

interface ResourceData extends Record<string, unknown> { node: DeploymentNode; icon?: string; dimmed: boolean; now: number }
interface BandData extends Record<string, unknown> { band: DeploymentBand; onToggle: (id: string) => void; grouped: boolean }
interface WaveData extends Record<string, unknown> { index: number; operations: number }

const ResourceOrb = memo(function ResourceOrb({ data, selected }: NodeProps<Node<ResourceData, 'resource'>>) {
	const { node, icon, dimmed, now } = data;
	const elapsed = activeStates.has(node.state) || node.state === 'completed' || node.state === 'failed' ? elapsedOf(node, now) : undefined;
	const inset = (deploymentGrid.nodeWidth - ORB) / 2;
	return <div className={`dc-node is-${node.state} action-${node.action}${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`} title={node.id}>
		<Handle type="target" position={Position.Left} isConnectable={false} style={{ top: ORB / 2, left: inset }} />
		<span className="dc-orb">
			{icon ? <img src={'./assets/' + icon} alt="" /> : <Box size={22} aria-hidden />}
			{actionMarks[node.action] ? <span className="dc-action-mark" aria-hidden>{actionMarks[node.action]}</span> : null}
			<span className="dc-state-mark"><StateIcon state={node.state} size={13} /></span>
		</span>
		<strong>{node.name}</strong>
		<small>{friendlyType(node.type)}</small>
		<span className="dc-node-state">{node.action === 'context' ? 'Unchanged' : stateLabels[node.state]}{elapsed !== undefined ? ' · ' + formatSeconds(elapsed) : ''}</span>
		<Handle type="source" position={Position.Right} isConnectable={false} style={{ top: ORB / 2, right: inset }} />
	</div>;
});

const kindLabels: Record<DeploymentBand['kind'], string> = { module: 'Module', container: 'Scope', root: 'Root', service: 'Service', all: '' };

const ScopeBand = memo(function ScopeBand({ data }: NodeProps<Node<BandData, 'band'>>) {
	const { band, onToggle, grouped } = data;
	return <div className={`dc-band kind-${band.kind}${band.collapsed ? ' is-collapsed' : ''}${grouped ? '' : ' is-plain'}`}>
		<Handle type="target" position={Position.Left} isConnectable={false} style={{ top: deploymentGrid.collapsedHeight / 2 }} />
		{grouped ? <header>
			<button type="button" className="dc-band-toggle nodrag" aria-expanded={!band.collapsed} aria-label={(band.collapsed ? 'Expand ' : 'Collapse ') + band.label} onClick={() => onToggle(band.id)}>
				{band.collapsed ? <ChevronRight size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
			</button>
			{kindLabels[band.kind] ? <span className="dc-band-kind">{kindLabels[band.kind]}</span> : null}
			<strong className={band.kind === 'service' ? '' : 'dc-mono'}>{band.label}</strong>
			<span className="dc-band-tally">{tallyText(band.tally)}</span>
			<TallyBar tally={band.tally} />
		</header> : null}
		<Handle type="source" position={Position.Right} isConnectable={false} style={{ top: deploymentGrid.collapsedHeight / 2 }} />
	</div>;
});

const WaveHeader = memo(function WaveHeader({ data }: NodeProps<Node<WaveData, 'wave'>>) {
	return <div className="dc-wave" title="Terraform starts a resource as soon as everything it depends on is done, so each step can start after the steps to its left. Operations in one step run in parallel (up to 10 by default).">
		<strong>Step {data.index + 1}</strong>
		<small>{data.operations ? `${data.operations} ${data.operations === 1 ? 'operation' : 'operations'}` : 'Context only'}</small>
	</div>;
});

const nodeTypes = { resource: ResourceOrb, band: ScopeBand, wave: WaveHeader };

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
		succeeded: ['ok', 'The engine reported success.'], failed: ['bad', 'This apply stopped before everything was created. Plan again from the saved files. You do not have to destroy what already exists.'],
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
	/** Opens the Technical view with the old and new value of every setting. */
	readonly onShowChanges?: () => void;
	readonly onShowInDesign?: (resourceId: string) => void;
}

export function DeploymentCentre(props: DeploymentCentreProps) {
	return <ReactFlowProvider><DeploymentCentreView {...props} /></ReactFlowProvider>;
}

function DeploymentCentreView({ deployment, architecture, theme, onClose, onPlanAgain, onShowChanges, onShowInDesign }: DeploymentCentreProps) {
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
	const [groupBy, setGroupBy] = useState<GroupBy>('scope');
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
	const [query, setQuery] = useState('');
	const [logOpen, setLogOpen] = useState(false);
	const [logScope, setLogScope] = useState<'all' | 'problems' | 'selected'>('all');
	const [stageFilter, setStageFilter] = useState<LogEntry['stage']>();
	const selected = model.nodes.find(node => node.id === selectedId);
	const selectedChange = useMemo(() => { const planned = deployment.planned?.find(change => change.address === selectedId); return planned && plannedItem(planned); }, [deployment.planned, selectedId]);
	const icons = useMemo(() => new Map((architecture?.resources ?? []).map(resource => [resource.id, resourceGraphic(resource).icon])), [architecture]);
	const arrangement = useMemo(() => arrangeDeployment(model, groupBy, collapsed), [model, groupBy, collapsed]);
	const toggleBand = useMemo(() => (id: string) => setCollapsed(current => { const next = new Set(current); if (next.has(id)) { next.delete(id); } else { next.add(id); } return next; }), []);
	const needle = query.trim().toLowerCase();
	const related = useMemo(() => {
		if (!selected) { return undefined; }
		const ids = new Set([selected.id, ...selected.dependsOn]);
		for (const node of model.nodes) { if (node.dependsOn.includes(selected.id)) { ids.add(node.id); } }
		return ids;
	}, [selected, model.nodes]);
	const grid = deploymentGrid;
	const nodes: Node[] = useMemo(() => {
		const bandNodes: Node[] = arrangement.bands.map(band => ({
			id: 'band:' + band.id, type: 'band', position: { x: -grid.gutter, y: band.y }, width: arrangement.width + grid.gutter * 2, height: band.height,
			selectable: false, draggable: false, connectable: false, focusable: false, zIndex: 0,
			data: { band, onToggle: toggleBand, grouped: groupBy !== 'none' },
		}));
		const waveNodes: Node[] = arrangement.waves.map(wave => ({
			id: 'wave:' + wave.index, type: 'wave', position: { x: wave.x, y: -64 }, width: wave.width, height: 44,
			selectable: false, draggable: false, connectable: false, focusable: false, data: { index: wave.index, operations: wave.operations },
		}));
		const resourceNodes: Node[] = model.nodes.map(node => ({
			id: node.id, type: 'resource', position: arrangement.positions.get(node.id) ?? { x: 0, y: 0 }, width: grid.nodeWidth, height: grid.nodeHeight,
			hidden: arrangement.hiddenIn.has(node.id), selected: node.id === selectedId, draggable: false, connectable: false, zIndex: 2,
			data: {
				node, now, icon: node.resourceId ? icons.get(node.resourceId) : undefined,
				dimmed: !matchesFilter(node, filter) || (needle !== '' && !node.id.toLowerCase().includes(needle)) || (related !== undefined && !related.has(node.id)),
			},
		}));
		return [...bandNodes, ...waveNodes, ...resourceNodes];
	}, [arrangement, model.nodes, selectedId, icons, filter, needle, related, now, groupBy, toggleBand, grid]);
	const stateById = useMemo(() => new Map(model.nodes.map(node => [node.id, node.state])), [model.nodes]);
	const edges: Edge[] = useMemo(() => {
		const seen = new Set<string>();
		const result: Edge[] = [];
		for (const edge of model.edges) {
			const sourceBand = arrangement.hiddenIn.get(edge.source); const targetBand = arrangement.hiddenIn.get(edge.target);
			const source = sourceBand ? 'band:' + sourceBand : edge.source; const target = targetBand ? 'band:' + targetBand : edge.target;
			const id = source + '->' + target;
			if (source === target || seen.has(id)) { continue; }
			seen.add(id);
			const targetState = stateById.get(edge.target);
			const sourceReady = stateById.get(edge.source) === 'completed' || stateById.get(edge.source) === 'unchanged';
			const active = !targetBand && !!targetState && activeStates.has(targetState) && sourceReady;
			const onPath = !sourceBand && !targetBand && related?.has(edge.source) && related.has(edge.target) && (edge.source === selectedId || edge.target === selectedId);
			result.push({
				id, source, target, type: 'default', animated: active, focusable: false, zIndex: 1,
				className: `dc-edge${active ? ' is-active' : ''}${targetState === 'completed' && sourceReady ? ' is-done' : ''}${targetState === 'failed' ? ' is-failed' : ''}${onPath ? ' is-path' : ''}${related && !onPath ? ' is-dimmed' : ''}${sourceBand || targetBand ? ' is-grouped' : ''}`,
				markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12 },
			});
		}
		return result;
	}, [model.edges, arrangement.hiddenIn, stateById, related, selectedId]);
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
	// Fit once when the set of resources or the grouping changes; live updates keep the user's view.
	const fitKey = model.nodes.map(node => node.id).join('|') + groupBy;
	useEffect(() => {
		const timer = setTimeout(async () => {
			await flow.fitView({ padding: 0.12, maxZoom: 1 });
			// A tall graph fitted whole is unreadable: keep labels legible and start at the first step instead.
			if (flow.getZoom() < readableZoom) { await flow.setViewport({ x: 64 + deploymentGrid.gutter * readableZoom, y: 20 + 64 * readableZoom, zoom: readableZoom }); }
		}, 60);
		return () => clearTimeout(timer);
	}, [fitKey, flow]);
	const { counts } = model;
	const started = deployment.times.applyStarted ?? deployment.times.planStarted;
	const elapsedMs = (deployment.times.finished ?? now) - started;
	const latest = entries[entries.length - 1];
	const problems = entries.filter(entry => entry.tone === 'bad').length;
	const terminalStage = deployment.stage !== 'planning' && deployment.stage !== 'applying' && deployment.stage !== 'awaitingApproval';
	const selectEntry = (address: string | undefined) => {
		const node = model.nodes.find(item => item.id === address);
		if (!node) { return; }
		const band = arrangement.hiddenIn.get(node.id);
		if (band) { toggleBand(band); }
		setSelectedId(node.id);
		void flow.fitView({ nodes: [{ id: node.id }], maxZoom: 1, duration: 200, padding: 1.2 });
	};
	const copyLog = () => { void navigator.clipboard?.writeText(shownEntries.map(entry => `${clock(entry.at)}\t${entry.text}`).join('\n')); };
	const overall: StatusTally = { total: counts.total, completed: counts.completed, running: counts.running, failed: counts.failed, pending: counts.pending, unchanged: counts.unchanged, unknown: 0 };

	return <section className={`deployment-centre theme-${theme}`} aria-label="Deployment Centre">
		<header className="dc-header">
			<button type="button" className="dc-back" onClick={onClose} title="Back to the design canvas"><ArrowLeft size={15} /><span>Design</span></button>
			<div className="dc-title">
				<h2>{deployment.architectureName}<span>{deployment.destroy ? 'Destroy' : 'Deployment'}</span></h2>
				<p>
					{deployment.engine ? <span>{deployment.engine} {deployment.engineVersion}</span> : null}
					{deployment.targets.map(target => <span key={target.provider + (target.alias ?? '')}>{target.provider}{target.alias ? ` (${target.alias})` : ''} · {target.targetName ?? 'unknown target'}</span>)}
					{deployment.targets.length === 0 && deployment.stage !== 'planning' ? <span>No linked cloud account</span> : null}
					{deployment.deploymentId ? <span className="dc-mono" title={'Deployment ' + deployment.deploymentId}>#{deployment.deploymentId.slice(0, 8)}</span> : null}
				</p>
			</div>
			<span className={`dc-pill tone-${stageTone[deployment.stage]}`}>{live ? <Loader2 size={13} className="dc-spin" aria-hidden /> : null}{stageTitles[deployment.stage]}</span>
			<span className="dc-elapsed" title={deployment.times.applyStarted ? 'Time since the apply started' : 'Time since planning started'}><Clock size={14} aria-hidden />{formatSeconds(elapsedMs / 1000)}</span>
			{onShowChanges ? <button type="button" className="dc-ghost" onClick={onShowChanges} title="Shows the old and new value of every setting in the Technical view"><GitCompareArrows size={14} /><span>See the changes</span></button> : null}
			{terminalStage && onPlanAgain ? <button type="button" className="dc-primary" onClick={onPlanAgain} title="Plan again from the saved Terraform, review, then confirm"><RotateCcw size={14} /><span>Plan Again…</span></button> : null}
		</header>

		<ol className="dc-steps" aria-label="Deployment stages">
			{model.stages.map(stage => <li key={stage.id} className={`is-${stage.status}`}>
				<button type="button" className={stageFilter === stage.id ? 'is-filtered' : ''} disabled={stage.id === 'verify'}
					title={stage.id === 'verify' ? 'Post-deployment verification is not run by CloudForge yet' : 'Show this stage in the activity log'}
					onClick={() => { if (stage.id !== 'verify') { setStageFilter(current => current === stage.id ? undefined : stage.id as LogEntry['stage']); setLogOpen(true); } }}>
					<span className="dc-step-mark"><StageIcon status={stage.status} /></span>
					<span className="dc-step-text">
						<strong>{stage.label}</strong>
						<small>{stage.note}</small>
						<small className="dc-step-time">{stage.started ? clock(stage.started) + (stage.finished ? ' · ' + formatSeconds((stage.finished - stage.started) / 1000) : '') : ' '}</small>
					</span>
				</button>
			</li>)}
		</ol>

		<div className="dc-bar">
			<div className="dc-overview" role="group" aria-label="Deployment summary">
				<div className="dc-overview-progress" title="Completed operations out of planned changes. Not a time estimate.">
					<strong>{counts.completed}<span> / {counts.total}</span></strong>
					<small>operations complete</small>
					<TallyBar tally={overall} />
				</div>
				<dl>
					<div className="is-live"><dt>Running</dt><dd>{counts.running}</dd></div>
					<div><dt>Pending</dt><dd>{counts.pending}</dd></div>
					<div className={counts.failed ? 'is-bad' : ''}><dt>Failed</dt><dd>{counts.failed}</dd></div>
					<div><dt>Planned</dt><dd className="dc-plan"><span className="add">+{counts.create}</span><span className="change">~{counts.update}</span><span className="replace">±{counts.replace}</span><span className="remove">−{counts.delete}</span></dd></div>
				</dl>
			</div>
			<div className="dc-tools" role="toolbar" aria-label="Graph tools">
				<label className="dc-search"><Search size={14} aria-hidden /><input type="search" placeholder="Search resources" aria-label="Search resources" value={query} onChange={event => setQuery(event.target.value)} /></label>
				<label className="dc-select"><span>Show</span><select value={filter} onChange={event => setFilter(event.target.value as Filter)}>{(Object.keys(filterLabels) as Filter[]).map(key => <option key={key} value={key}>{filterLabels[key]}</option>)}</select></label>
				<label className="dc-select"><span>Group by</span><select value={groupBy} onChange={event => { setGroupBy(event.target.value as GroupBy); setCollapsed(new Set()); }}>{(Object.keys(groupLabels) as GroupBy[]).map(key => <option key={key} value={key}>{groupLabels[key]}</option>)}</select></label>
				{groupBy !== 'none' ? <button type="button" className="dc-ghost" onClick={() => setCollapsed(current => current.size ? new Set() : new Set(arrangement.bands.map(band => band.id)))}>{collapsed.size ? 'Expand All' : 'Collapse All'}</button> : null}
			</div>
		</div>

		<div className="dc-stage-area">
			{model.nodes.length === 0
				? <div className="dc-empty">{deployment.stage === 'planning' ? <><Loader2 size={20} className="dc-spin" aria-hidden /><p>Planning… resources appear when the plan is ready.</p></> : <p>{deployment.stage === 'noChanges' ? 'Nothing to change: the cloud already matches the Terraform.' : 'No resource changes to show.'}</p>}</div>
				: <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} minZoom={0.15} maxZoom={1.8}
					nodesDraggable={false} nodesConnectable={false} elementsSelectable proOptions={{ hideAttribution: true }}
					onNodeClick={(_, node) => { if (node.type === 'resource') { setSelectedId(current => current === node.id ? undefined : node.id); } }} onPaneClick={() => setSelectedId(undefined)}>
					<Background variant={BackgroundVariant.Dots} gap={20} size={1} />
					{model.nodes.length > 30 ? <MiniMap pannable zoomable ariaLabel="Deployment graph overview" /> : null}
				</ReactFlow>}
			<div className="dc-zoom" role="group" aria-label="Zoom">
				<button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })}><Plus size={15} /></button>
				<button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })}><Minus size={15} /></button>
				<button type="button" aria-label="Fit to view" title="Fit to view" onClick={() => void flow.fitView({ padding: 0.12, maxZoom: 1, duration: 200 })}><Maximize2 size={15} /></button>
			</div>
			<ul className="dc-legend" aria-label="Legend">
				<li className="is-completed"><CheckCircle2 size={13} aria-hidden />Completed</li>
				<li className="is-live"><Loader2 size={13} aria-hidden />Running</li>
				<li><CircleDashed size={13} aria-hidden />Pending</li>
				<li className="is-failed"><XCircle size={13} aria-hidden />Failed</li>
				<li><Circle size={13} aria-hidden />Unchanged</li>
				<li className="dc-legend-marks"><span className="add">+</span>create <span className="change">~</span>update <span className="replace">±</span>replace <span className="remove">−</span>destroy</li>
			</ul>

			{selected ? <aside className="dc-inspector" aria-label="Selected resource">
				<header>
					<span className={`dc-orb is-${selected.state}`}>{selected.resourceId && icons.get(selected.resourceId) ? <img src={'./assets/' + icons.get(selected.resourceId)} alt="" /> : <Box size={20} aria-hidden />}</span>
					<div><h3>{selected.name}</h3><p className="dc-mono">{selected.type}</p></div>
					<button type="button" className="dc-icon-button" aria-label="Close resource details" onClick={() => setSelectedId(undefined)}><X size={15} /></button>
				</header>
				<span className={`dc-pill is-${selected.state}`}><StateIcon state={selected.state} size={13} />{selected.action === 'context' ? 'Unchanged (shown for context)' : stateLabels[selected.state]}</span>
				{selected.waitingOn.length ? <p className="dc-note"><Clock size={14} aria-hidden /><span>Waiting for {selected.waitingOn.join(', ')}</span></p> : null}
				<section>
					<h4>Operation</h4>
					<dl className="dc-kv">
						<div><dt>Planned</dt><dd>{selected.action === 'context' ? 'No change' : selected.action}</dd></div>
						<div><dt>Started</dt><dd>{selected.startedAt ? clock(engineTime(selected.startedAt)) : 'Not reported'}</dd></div>
						<div><dt>Finished</dt><dd>{selected.finishedAt ? clock(engineTime(selected.finishedAt)) : activeStates.has(selected.state) ? 'Running' : 'Not reported'}</dd></div>
						<div><dt>Elapsed</dt><dd>{(() => { const seconds = elapsedOf(selected, now); return seconds === undefined ? '—' : formatSeconds(seconds) + (activeStates.has(selected.state) ? ' so far' : ''); })()}</dd></div>
						<div><dt>Scope</dt><dd className="dc-mono">{selected.scope.label}</dd></div>
						<div><dt>Address</dt><dd className="dc-mono">{selected.id}</dd></div>
					</dl>
				</section>
				{selectedChange && (selectedChange.rows.length || selectedChange.later.length) ? <section><h4>Changes</h4><SettingChanges item={selectedChange} source="deployment"/></section> : null}
				{selected.diagnostics.length ? <section><h4>Diagnostics</h4><ul className="dc-diagnostics">{selected.diagnostics.map((diagnostic, index) => <li key={index} className={diagnostic.severity === 'error' ? 'is-bad' : 'is-warn'}><AlertTriangle size={14} aria-hidden /><span><strong>{diagnostic.summary}</strong>{diagnostic.detail ? <small>{diagnostic.detail}</small> : null}</span></li>)}</ul><p className="dc-muted">Reported by Terraform. CloudForge does not guess a cause.</p></section> : null}
				<section>
					<h4>Depends on</h4>
					{selected.dependsOn.length ? <ul className="dc-links">{selected.dependsOn.map(id => <li key={id}><button type="button" onClick={() => selectEntry(id)}><StateIcon state={stateById.get(id) ?? 'unknown'} size={13} /><span className="dc-mono">{id}</span></button></li>)}</ul> : <p className="dc-muted">Nothing in this architecture.</p>}
				</section>
				<section>
					<h4>Activity</h4>
					<ol className="dc-mini-log">{entries.filter(entry => entry.address === selected.id).map(entry => <li key={entry.key} className={'tone-' + entry.tone}><time>{clock(entry.at)}</time><span>{entry.text}</span></li>)}</ol>
				</section>
				{selected.resourceId && onShowInDesign ? <button type="button" className="dc-ghost dc-wide" onClick={() => onShowInDesign(selected.resourceId!)}><Crosshair size={14} /><span>Show in Design</span></button> : null}
			</aside> : null}
		</div>

		<section className={`dc-log${logOpen ? ' is-open' : ''}`} aria-label="Deployment activity">
			<header>
				<button type="button" className="dc-log-toggle" aria-expanded={logOpen} onClick={() => setLogOpen(open => !open)}>
					{logOpen ? <ChevronDown size={15} aria-hidden /> : <ChevronUp size={15} aria-hidden />}<strong>Activity</strong>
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
