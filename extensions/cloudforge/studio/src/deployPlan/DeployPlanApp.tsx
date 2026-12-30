/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Studio (Deployment Center editor tab), second design (Dale, 13 Dec night: "less
 * cramped, better layout and visibility", circular nodes, blocks for what Terraform deploys
 * into). The graph is the page: a full-height horizontal dependency graph where each column is a
 * dependency level (Terraform starts a resource once everything it needs is done) and each block
 * is a scope Terraform deploys into (module, resource group, VPC, project, provider account).
 * Around it: a slim top bar with the decision buttons, a stage rail with observed times, a
 * floating toolbar, an inspector drawer and a console dock. Everything is drawn from the view
 * model the host builds from Terraform CLI output; nothing here invents status or time.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
	Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
	type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import type { PlannedChange } from '../../../src/deploy/cloudDrift.ts';
import type { NodeStatus, PlanGraphNode, PlanGraphPage, PlanLane, PlanOperation, PlanTile, RiskImpact } from '../../../src/deploy/deployPlanModel.ts';
import type { DiagnosticView, JobStatus, LogEntry, ResourceTiming, StageRow } from '../../../src/deploy/deployObservability.ts';
import { Breakable } from '../Breakable.tsx';
import { catalogueIconFor } from '../catalogue.ts';
import { SettingChanges } from '../changes/SettingChanges.tsx';
import { plainAddress, plannedItems, type ResourceChange } from '../deployChanges.ts';
import { DeployGlobe } from './DeployGlobe.tsx';
import { RunHistory } from './RunHistory.tsx';
import type { RunDetail, RunRow } from '../../../src/deploy/runHistory.ts';

type Action = 'plan' | 'confirm' | 'discard' | 'log' | 'export';
type GroupBy = 'scope' | 'module' | 'service' | 'none';
export interface HostApi { post(message: unknown): void }

/** Must match `NODE_WIDTH`, `COLUMN_WIDTH` and `LANE_INSET` in the host model. */
const NODE_WIDTH = 168;
const COLUMN_WIDTH = 230;
const LANE_INSET = 36;
const NODE_HEIGHT = 132;
const COMPACT_HEIGHT = 44;
/** Below this zoom the text on small cards cannot be read, so a block shows its name and state across itself. */
const FAR_ZOOM = 0.55;

const ACTION_LABEL: Record<string, string> = { create: 'Create', update: 'Update', replace: 'Replace', delete: 'Destroy', read: 'Read', noOp: 'No change', context: 'Unchanged', group: 'Group' };
const STATUS_LABEL: Record<NodeStatus, string> = { planned: 'Planned', queued: 'Queued', applying: 'Applying', applied: 'Done', errored: 'Failed', context: 'Unchanged' };
const CHANGE: Record<string, { prior: string; result: string }> = {
	create: { prior: 'Not present', result: 'New resource' },
	update: { prior: 'Exists', result: 'Changed in place' },
	replace: { prior: 'Exists', result: 'Destroyed, then created again' },
	delete: { prior: 'Exists', result: 'Destroyed' },
	context: { prior: 'Unchanged', result: 'Shown because a change depends on it' },
	group: { prior: 'Several resources', result: 'Collapsed: expand the block to see each change' },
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

// ---- Small pieces --------------------------------------------------------------------------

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
function Icon({ d, className }: { d: string; className?: string }) {
	return <svg viewBox="0 0 24 24" className={'dp-svg ' + (className ?? '')} aria-hidden="true"><path d={d} /></svg>;
}

const clock = (at?: number) => at === undefined ? '' : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function duration(ms?: number): string {
	if (ms === undefined) { return ''; }
	const s = Math.round(ms / 1000);
	return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
const offset = (ms: number) => `+${duration(ms)}`;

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
function friendlyType(type: string): string {
	const words = type.replace(/^(azurerm|azuread|aws|google|kubernetes|helm)_/, '').split('_').filter(Boolean).join(' ');
	return words ? words[0].toUpperCase() + words.slice(1) : type;
}
function cloudOf(type: string): string {
	return type.startsWith('azurerm_') || type.startsWith('azuread_') ? 'Azure' : type.startsWith('aws_') ? 'AWS' : type.startsWith('google_') ? 'Google Cloud' : type.startsWith('kubernetes_') ? 'Kubernetes' : '';
}
function matches(address: string, action: string, query: string, filter: string, status?: NodeStatus): boolean {
	return (filter === 'all' || (filter === 'failed' ? status === 'errored' : action === filter || action === 'context' || action === 'group')) && (!query || address.toLowerCase().includes(query.toLowerCase()));
}

// ---- Top bar and stage rail ----------------------------------------------------------------

function SummaryChips({ tiles }: { tiles: readonly PlanTile[] }) {
	return <div className="dp-chips" role="group" aria-label="Summary">
		{tiles.map(tile => <span key={tile.id} className={'dp-count-chip tone-' + tile.tone + (tile.value ? '' : ' is-zero')} title={tile.hint}>
			<b>{tile.value}</b>{tile.label.toLowerCase()}
		</span>)}
	</div>;
}

const money = (amount: number, currency: string) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: amount < 100 ? 2 : 0 }).format(amount); } catch { return `${amount.toFixed(2)} ${currency}`; } };

/** List-price cost of what the plan creates, from the FinOps estimate of the same saved files. */
function PlanCostChip({ cost }: { cost: NonNullable<PlanGraphPage['cost']> }) {
	const { creates, changes, destroys, currency, delta } = cost;
	if (!creates.count && !changes.count && !destroys) { return null; }
	const signed = (amount: number) => (amount > 0 ? '+' : amount < 0 ? '−' : '±') + money(Math.abs(amount), currency);
	const lines = [
		delta ? `Change since the last deploy (${new Date(delta.since).toLocaleString()}): ${signed(delta.monthly)} a month at list price${delta.unknown ? `, plus ${delta.unknown} change${delta.unknown === 1 ? '' : 's'} that could not be priced` : ''}.` : 'No estimate kept from a previous deploy here, so the change in cost is not known.',
		creates.count ? `Creates ${creates.count} resource${creates.count === 1 ? '' : 's'}: ${money(creates.monthly, currency)} a month at list price${creates.unpriced ? ` plus ${creates.unpriced} not estimated` : ''}.` : '',
		changes.count ? `Replaces or updates ${changes.count}: they cost ${money(changes.monthly, currency)} a month at list price now${changes.unpriced ? ` (${changes.unpriced} not estimated)` : ''}.` : '',
		destroys && !delta ? `Destroys ${destroys}: no longer in the files, so not priced.` : '',
		'From the FinOps estimate of these saved files. Not a bill.',
	].filter(Boolean).join('\n');
	return <span className="dp-cost-chip" title={lines}>
		<Icon d="M12 3v18M16.5 7.5c-.7-1.3-2.4-2-4.5-2-2.6 0-4.3 1.2-4.3 3s1.6 2.6 4.3 3.1c2.8.5 4.5 1.4 4.5 3.3 0 1.9-1.9 3.1-4.5 3.1-2.3 0-4.1-.9-4.8-2.4" />
		{delta ? <><b>{signed(delta.monthly)}</b>/mo{delta.unknown ? <span className="dp-cost-more"> + {delta.unknown} not estimated</span> : null}</> : creates.count ? <><b>+{money(creates.monthly, currency)}</b>/mo{creates.unpriced ? <span className="dp-cost-more"> + {creates.unpriced} not estimated</span> : null}</> : <span>{money(changes.monthly, currency)}/mo changed</span>}
	</span>;
}

function StageRail({ stages, page }: { stages: readonly StageRow[]; page: PlanGraphPage }) {
	const tone = (s: StageRow['status']) => s === 'done' ? 'done' : s === 'failed' ? 'error' : s === 'current' ? 'running' : 'neutral';
	const ops = page.graph?.operations.length ?? 0;
	const done = page.tiles.find(t => t.id === 'applied')?.value ?? 0;
	const failed = page.tiles.find(t => t.id === 'errored')?.value ?? 0;
	const live = page.phase === 'running' || page.phase === 'finished';
	return <section className="dp-rail" aria-label="Stages">
		<ol className="dp-rail-steps">
			{stages.map(stage => <li key={stage.id} className={'dp-rail-step is-' + stage.status} aria-current={stage.status === 'current' ? 'step' : undefined}
				title={[stage.note, stage.startedAt ? `Started ${clock(stage.startedAt)}` : '', stage.endedAt ? `Ended ${clock(stage.endedAt)}` : ''].filter(Boolean).join('\n')}>
				<Ring kind={stage.status === 'notRun' ? 'todo' : stage.status} tone={tone(stage.status)} />
				<div className="dp-rail-text">
					<span className="dp-rail-top"><b>{stage.label}</b>{stage.durationMs !== undefined ? <span className="dp-rail-dur">{duration(stage.durationMs)}</span> : null}</span>
					<span className="dp-rail-sub">
						{stage.errors ? <span className="dp-mini tone-error">{stage.errors} error{stage.errors === 1 ? '' : 's'}</span> : null}
						{stage.warnings ? <span className="dp-mini tone-update">{stage.warnings} warning{stage.warnings === 1 ? '' : 's'}</span> : null}
						{stage.startedAt ? `Started ${clock(stage.startedAt)}` : stage.note ?? (stage.status === 'notRun' ? 'Not started' : '')}
					</span>
				</div>
			</li>)}
		</ol>
		{(live && ops) || page.cost || page.tiles.length ? <div className="dp-rail-facts">
		{live && ops ? <div className="dp-rail-progress" title="Operations the engine reported finished, out of the operations in the plan. Not a time estimate.">
			<span className="dp-muted">{done + failed} of {ops} changes finished</span>
			<span className="dp-bar" aria-hidden="true"><span className="is-done" style={{ width: `${(done / ops) * 100}%` }} /><span className="is-failed" style={{ width: `${(failed / ops) * 100}%` }} /></span>
		</div> : null}
		{page.cost ? <PlanCostChip cost={page.cost} /> : null}
		{page.tiles.length ? <SummaryChips tiles={page.tiles} /> : null}
		</div> : null}
	</section>;
}

// ---- Graph ---------------------------------------------------------------------------------

type ResourceNodeData = { node: PlanGraphNode; compact: boolean; dimmed: boolean; onPath: boolean; live: boolean; phase: PlanGraphPage['phase']; timing?: ResourceTiming; onToggleGroup(key: string): void };
type LaneStats = { total: number; done: number; running: number; failed: number; actions: Partial<Record<string, number>> };
type LaneNodeData = { lane: PlanLane; compact: boolean; live: boolean; stats: LaneStats; onToggle(key: string): void; onGo(key: string): void };
type LevelNodeData = { index: number; last: boolean };
type ResourceFlowNode = Node<ResourceNodeData, 'resource'>;
type LaneFlowNode = Node<LaneNodeData, 'lane'>;
type LevelFlowNode = Node<LevelNodeData, 'level'>;
type FlowNode = ResourceFlowNode | LaneFlowNode | LevelFlowNode;

const ACTION_BADGE: ReadonlySet<string> = new Set(['create', 'update', 'replace', 'delete']);

const ResourceNode = memo(function ResourceNode({ data, selected }: NodeProps<ResourceFlowNode>) {
	const { node, compact, dimmed, onPath, live, phase, timing } = data;
	const isGroup = node.action === 'group';
	const tone = toneOf(node);
	const bare = node.address.replace(/\[[^\]]*\]$/, '');
	const name = isGroup ? node.label.replace(/^[^·]+·\s*/, '') : bare.slice(bare.lastIndexOf('.') + 1);
	const copies = node.addresses?.length;
	const type = isGroup ? `${node.members} resources` : friendlyType(node.resourceType) + (copies ? ` ×${copies}` : '');
	const icon = !isGroup && node.resourceType ? catalogueIconFor(node.resourceType) : undefined;
	const moving = phase === 'running' || phase === 'finished';
	const statusText = node.action === 'context' ? '' : moving && node.tally && node.tally.total > 1 ? (node.tally.failed ? `${node.tally.failed} failed, ` : '') + `${node.tally.done} of ${node.tally.total} done` : node.status === 'planned' ? ACTION_LABEL[node.action] : statusLabel(node.status, phase);
	const elapsed = timing?.elapsedSeconds !== undefined && (node.status === 'applying' || node.status === 'applied' || node.status === 'errored') ? ` · ${timing.elapsedSeconds} s` : '';
	return <div className={'dp-node' + (compact ? ' is-small' : '') + ' tone-' + tone + ' status-' + node.status + ' action-' + node.action + (selected ? ' is-selected' : '') + (dimmed ? ' is-dimmed' : '') + (onPath ? ' is-path' : '') + (live && node.status === 'applying' ? ' is-live' : '')}
		title={isGroup ? `${node.label} (double-click to expand)` : node.address}
		onDoubleClick={isGroup ? () => data.onToggleGroup(node.group!) : undefined}>
		<Handle type="target" position={Position.Left} isConnectable={false} className="dp-handle dp-handle-in" />
		<Handle type="source" position={Position.Right} isConnectable={false} className="dp-handle dp-handle-out" />
		<div className="dp-orb">
			{live && node.status === 'applying' ? <svg className="dp-orb-spin" viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r="32" /></svg> : null}
			{isGroup ? <span className="dp-orb-count">{node.members}</span>
				: icon ? <img src={'./assets/' + icon} alt="" draggable={false} /> : <span className="dp-orb-blank" aria-hidden="true" />}
			{ACTION_BADGE.has(node.action) && node.status === 'planned' ? <span className={'dp-badge tone-' + node.action} aria-hidden="true"><svg viewBox="0 0 24 24"><Glyph kind={node.action} /></svg></span> : null}
			{node.status === 'applied' || node.status === 'errored' ? <span className={'dp-badge tone-' + tone} aria-hidden="true"><svg viewBox="0 0 24 24"><Glyph kind={node.status} /></svg></span> : null}
		</div>
		{compact ? <div className="dp-small-text">
			<span className="dp-node-name">{name}</span>
			<span className="dp-node-type">{statusText ? <b className={'tone-' + tone}>{statusText}{elapsed}</b> : null}{statusText ? ' · ' : ''}{type}</span>
		</div> : <>
			<span className="dp-node-name">{name}</span>
			<span className="dp-node-type">{type}</span>
			{statusText ? <span className={'dp-node-status tone-' + tone}>{statusText}{elapsed}</span> : null}
		</>}
	</div>;
});

const LANE_ICON: Record<PlanLane['kind'], string> = {
	module: 'M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 0v18M4 7.5l8 4.5 8-4.5',
	resourceGroup: 'M3.5 7.5A1.5 1.5 0 0 1 5 6h4.2l1.8 2H19a1.5 1.5 0 0 1 1.5 1.5V17A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17Z',
	network: 'M4 7h16M4 12h16M4 17h16M8 4v16M16 4v16',
	project: 'M4 6h16v12H4zM4 10h16',
	provider: 'M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6-1.5A4.5 4.5 0 0 1 17 18Z',
	service: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z',
	none: '',
};
const LANE_KIND: Record<PlanLane['kind'], string> = { module: 'Module', resourceGroup: 'Resource group', network: 'Network', project: 'Project', provider: 'Provider scope', service: 'Service', none: '' };

/** Counts for a block's header, from the node statuses the engine reported (never estimated). */
function laneStats(graph: NonNullable<PlanGraphPage['graph']>, key: string): LaneStats {
	const stats: LaneStats = { total: 0, done: 0, running: 0, failed: 0, actions: {} };
	for (const node of graph.nodes) {
		if (node.group !== key || node.action === 'context') { continue; }
		const members: Partial<Record<string, number>> = node.action === 'group' ? node.memberActions ?? {} : { [node.action]: node.tally?.total ?? 1 };
		for (const [action, n] of Object.entries(members)) { stats.actions[action] = (stats.actions[action] ?? 0) + (n ?? 0); stats.total += n ?? 0; }
		if (node.tally) { stats.done += node.tally.done; stats.running += node.tally.running; stats.failed += node.tally.failed; continue; }
		if (node.status === 'applied') { stats.done++; } else if (node.status === 'applying') { stats.running++; } else if (node.status === 'errored') { stats.failed++; }
	}
	return stats;
}

const LaneNode = memo(function LaneNode({ data }: NodeProps<LaneFlowNode>) {
	const { lane, compact, stats } = data;
	const { width, height } = lane;
	if (lane.kind === 'none') { return <div className="dp-lane is-plain" style={{ width, height }} />; }
	const [, name] = lane.label.includes(' · ') ? lane.label.split(' · ') : ['', lane.label];
	return <div className={'dp-lane kind-' + lane.kind + (lane.collapsed ? ' is-collapsed' : '') + (compact ? ' is-small' : '')} style={{ width, height }}>
		{compact ? <button type="button" className="dp-lane-far nodrag" style={{ '--fits': Math.floor(width / Math.max(8, name.length * .62)) + 'px' } as CSSProperties} title={'Show ' + name + ' up close'} onClick={() => data.onGo(lane.key)}>
			<span className="dp-far-text"><b>{name}</b><span>{stats.failed ? <i className="tone-error">{stats.failed} failed</i> : null}{stats.running ? <i className="tone-running">{stats.running} running</i> : null}{data.live && stats.total ? <i className="tone-done">{stats.done} of {stats.total} done</i> : Object.entries(stats.actions).map(([action, n]) => <i key={action} className={'tone-' + action}>{n} {ACTION_LABEL[action]?.toLowerCase()}</i>)}</span></span>
		</button> : null}
		<div className="dp-lane-head">
			<button type="button" className="dp-lane-toggle nodrag" onClick={() => data.onToggle(lane.key)} aria-expanded={!lane.collapsed} title={lane.collapsed ? 'Expand this block' : 'Collapse this block into one node'}>
				<Icon d={lane.collapsed ? 'm9 6 6 6-6 6' : 'm6 9 6 6 6-6'} />
			</button>
			<span className="dp-lane-badge" title={LANE_KIND[lane.kind]}><Icon d={LANE_ICON[lane.kind]} />{compact ? null : LANE_KIND[lane.kind]}</span>
			<span className="dp-lane-label">{name}</span>
			{compact ? null : <span className="dp-lane-size">{lane.size} resource{lane.size === 1 ? '' : 's'}</span>}
			{data.live && data.stats.total && !lane.collapsed ? <span className="dp-lane-progress" title="Changes in this block that the engine reported finished">
				<span className="dp-bar" aria-hidden="true"><span className="is-done" style={{ width: `${(data.stats.done / data.stats.total) * 100}%` }} /><span className="is-failed" style={{ width: `${(data.stats.failed / data.stats.total) * 100}%` }} /></span>
				{data.stats.done} of {data.stats.total} done{data.stats.running ? ` · ${data.stats.running} running` : ''}{data.stats.failed ? <b className="tone-error"> · {data.stats.failed} failed</b> : null}
			</span> : data.stats.total ? <span className="dp-lane-actions">
				{Object.entries(data.stats.actions).map(([action, n]) => <span key={action}><i className={'tone-' + action} />{n} {ACTION_LABEL[action]?.toLowerCase()}</span>)}
			</span> : <span className="dp-lane-actions dp-muted">No changes, shown for context</span>}
		</div>
	</div>;
});

const LevelNode = memo(function LevelNode({ data }: NodeProps<LevelFlowNode>) {
	return <div className="dp-level" style={{ width: NODE_WIDTH }}>
		<span className="dp-level-num">{data.index + 1}</span>{data.index === 0 ? 'Starts first' : data.last ? 'Starts last' : 'Then'}
	</div>;
});

const nodeTypes = { resource: ResourceNode, lane: LaneNode, level: LevelNode };

function relatedIds(graph: NonNullable<PlanGraphPage['graph']>, selected: string): Set<string> {
	const out = new Set<string>();
	if (!selected) { return out; }
	const walk = (forward: boolean) => {
		const stack = [selected];
		while (stack.length) {
			const id = stack.pop()!;
			for (const e of graph.edges) {
				const next = forward ? (e.source === id ? e.target : undefined) : (e.target === id ? e.source : undefined);
				if (next && !out.has(next)) { out.add(next); stack.push(next); }
			}
		}
	};
	walk(true);
	walk(false);
	return out;
}

/**
 * Fits the graph, but never so small that names cannot be read: when the whole graph would need
 * less than READABLE_ZOOM, it fits the width instead (down to that zoom) and starts at the top, and
 * the rest is a scroll or the minimap away. Leaves room for the floating toolbar, legend and drawer.
 */
const READABLE_ZOOM = 0.9;
function fitReadable(flow: ReturnType<typeof useReactFlow>, graph: NonNullable<PlanGraphPage['graph']>) {
	const box = document.querySelector('.dp-canvas')?.getBoundingClientRect();
	if (!box) { return; }
	// The toolbar wraps to two rows on a narrow tab, so the graph starts below its real height.
	const toolbar = document.querySelector<HTMLElement>('.dp-toolbar')?.offsetHeight ?? 44;
	const drawer = document.querySelector<HTMLElement>('.dp-drawer')?.offsetWidth ?? 0;
	const pad = { top: toolbar + 28, right: 28 + drawer, bottom: 56, left: 64 };
	const top = graph.levels > 1 ? -50 : 0;
	const height = Math.max(0, ...graph.lanes.map(l => l.y + l.height), ...graph.nodes.map(n => n.y + (graph.compact ? COMPACT_HEIGHT : NODE_HEIGHT))) - top;
	const width = graph.width;
	const availW = Math.max(120, box.width - pad.left - pad.right);
	const availH = Math.max(120, box.height - pad.top - pad.bottom);
	const zx = availW / width;
	const zy = availH / height;
	let zoom = Math.min(zx, zy, 1.05);
	// The blocks of a large graph name themselves when they are small, so all of it is shown.
	if (zoom < READABLE_ZOOM && !graph.compact) { zoom = Math.max(zoom, Math.min(zx, READABLE_ZOOM)); }
	const x = pad.left + Math.max(0, (availW - width * zoom) / 2);
	const y = height * zoom <= availH ? pad.top + (availH - height * zoom) / 2 - top * zoom : pad.top - top * zoom;
	void flow.setViewport({ x, y, zoom }, { duration: 220 });
}

/** Where the graph should move to; `at` makes asking for the same place twice count. */
interface Goal { readonly node?: string; readonly lane?: string; readonly at: number }

function Graph({ page, selected, onSelect, query, filter, onToggleGroup, fitSignal, goal, onGo }: { page: PlanGraphPage; selected: string; onSelect(id: string): void; query: string; filter: string; onToggleGroup(key: string): void; fitSignal: number; goal?: Goal; onGo(goal: Omit<Goal, 'at'>): void }) {
	const flow = useReactFlow();
	const graph = page.graph!;
	const live = page.job === 'applying';
	const related = useMemo(() => relatedIds(graph, selected), [graph, selected]);
	const { compact } = graph;
	const surface = useRef<HTMLDivElement>(null);
	const [far, setFar] = useState(false);
	const nodes = useMemo<FlowNode[]>(() => {
		const visible = graph.nodes.filter(node => page.includeContext || node.action !== 'context');
		const lanes: LaneFlowNode[] = graph.lanes.map(lane => ({
			id: 'lane:' + lane.key, type: 'lane', position: { x: lane.x, y: lane.y }, draggable: false, selectable: false, focusable: false, zIndex: -1, width: lane.width, height: lane.height,
			data: { lane, compact, live: page.phase === 'running' || page.phase === 'finished', stats: laneStats(graph, lane.key), onToggle: onToggleGroup, onGo: key => onGo({ lane: key }) },
		}));
		const levels: LevelFlowNode[] = Array.from({ length: graph.levels }, (_, i) => ({
			id: 'level:' + i, type: 'level', position: { x: LANE_INSET + i * COLUMN_WIDTH, y: -44 }, draggable: false, selectable: false, focusable: false,
			data: { index: i, last: i === graph.levels - 1 },
		}));
		const resources: ResourceFlowNode[] = visible.map(node => ({
			id: node.id, type: 'resource', position: { x: node.x, y: node.y }, selected: node.id === selected, draggable: false, width: compact ? 196 : NODE_WIDTH, height: compact ? COMPACT_HEIGHT : 118,
			data: {
				node, compact, live, phase: page.phase, onToggleGroup, timing: page.timings[node.address], onPath: related.has(node.id),
				dimmed: !matches(node.address, node.action, query, filter, node.status) || (!!selected && node.id !== selected && !related.has(node.id)),
			},
		}));
		return [...lanes, ...(graph.levels > 1 ? levels : []), ...resources];
	}, [graph, selected, query, filter, page.includeContext, page.phase, page.timings, related, live, onToggleGroup, compact, onGo]);
	const edges = useMemo<Edge[]>(() => {
		const ids = new Set(nodes.filter(n => n.type === 'resource').map(n => n.id));
		const touches = (id: string) => id === selected || related.has(id);
		const groupOf = new Map(graph.nodes.map(n => [n.id, n.group]));
		// In a scope block the block already says "deploys into this resource group", so the
		// container's own edges to its members are drawn only when the container is selected.
		const implied = (e: { source: string; target: string }) => groupOf.get(e.target) === 'scope:' + e.source && selected !== e.source;
		// Between the blocks of a large graph, lines are drawn for the selected resource only.
		const across = (e: { source: string; target: string }) => compact && groupOf.get(e.source) !== groupOf.get(e.target);
		const isPath = (e: { source: string; target: string }) => !!selected && touches(e.source) && touches(e.target);
		return graph.edges.filter(e => ids.has(e.source) && ids.has(e.target) && !implied(e) && (!across(e) || isPath(e))).map(e => {
			const onPath = isPath(e);
			const active = live && e.active;
			return {
				id: e.id, source: e.source, target: e.target, type: 'default', animated: active,
				className: 'dp-edge' + (active ? ' is-active' : '') + (onPath ? ' is-path' : '') + (selected && !onPath ? ' is-faded' : ''),
				markerEnd: { type: MarkerType.ArrowClosed, width: 13, height: 13 },
			};
		});
	}, [graph, nodes, selected, related, live, compact]);
	// Fit only when the set of nodes changes or on request; live updates keep the viewport.
	const shape = graph.nodes.map(n => n.id).join('|') + page.includeContext + graph.lanes.map(l => l.key + l.collapsed).join('|');
	useEffect(() => { const t = setTimeout(() => fitReadable(flow, graph), 40); return () => clearTimeout(t); }, [shape, fitSignal]);
	// A block or a resource that was asked for, next to the open drawer instead of behind it.
	useEffect(() => {
		if (!goal) { return; }
		const lane = goal.lane !== undefined ? graph.lanes.find(item => item.key === goal.lane) : undefined;
		const node = goal.node !== undefined ? graph.nodes.find(item => item.id === goal.node) : undefined;
		const height = compact ? COMPACT_HEIGHT : NODE_HEIGHT;
		const box = lane ?? (node && { x: node.x - 260, y: node.y - 160, width: 520 + NODE_WIDTH, height: 320 + height });
		const view = surface.current?.getBoundingClientRect();
		if (!box || !view) { return; }
		const drawer = document.querySelector<HTMLElement>('.dp-drawer')?.offsetWidth ?? 0;
		const top = (document.querySelector<HTMLElement>('.dp-toolbar')?.offsetHeight ?? 44) + 28;
		const room = { width: Math.max(160, view.width - drawer - 60), height: Math.max(160, view.height - top - 56) };
		const zoom = Math.min(1.1, room.width / box.width, room.height / box.height);
		void flow.setViewport({ x: 30 + (room.width - box.width * zoom) / 2 - box.x * zoom, y: top + (room.height - box.height * zoom) / 2 - box.y * zoom, zoom }, { duration: 260 });
	}, [goal]);
	const TONE_VAR: Record<string, string> = { done: 'done', error: 'error', running: 'running', create: 'create', update: 'update', replace: 'replace', delete: 'delete' };
	const tone = (n: FlowNode) => n.type !== 'resource' ? 'transparent' : `var(--dp-${TONE_VAR[toneOf(n.data.node)] ?? 'neutral'})`;
	return <div ref={surface} className={'dp-surface' + (compact && far ? ' is-far' : '')}><ReactFlow<FlowNode, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} minZoom={0.08} onlyRenderVisibleElements={graph.nodes.length > 200}
		onViewportChange={({ zoom }) => { surface.current?.style.setProperty('--dp-zoom', String(zoom)); setFar(zoom < FAR_ZOOM); }} maxZoom={1.8}
		nodesConnectable={false} nodesDraggable={false} elementsSelectable elevateNodesOnSelect={false} deleteKeyCode={null} proOptions={{ hideAttribution: true }}
		onNodeClick={(_, node) => { if (node.type === 'resource') { onSelect(node.id); } }} onPaneClick={() => onSelect('')}>
		<Background variant={BackgroundVariant.Dots} gap={22} size={1.1} color="var(--dp-grid)" />
		<Controls showInteractive={false} position="bottom-left" />
		{graph.nodes.length > 10 ? <MiniMap pannable zoomable position="bottom-right" className="dp-minimap" nodeColor={tone} nodeStrokeWidth={0} nodeBorderRadius={20} maskColor="color-mix(in srgb, var(--dp-bg) 72%, transparent)" /> : null}
	</ReactFlow></div>;
}

// ---- Inspector, console --------------------------------------------------------------------

function DiagnosticList({ items }: { items: readonly DiagnosticView[] }) {
	if (!items.length) { return <p className="dp-muted">No errors or warnings.</p>; }
	return <ul className="dp-diags">
		{items.map((d, i) => <li key={i} className={'is-' + d.severity}>
			<div className="dp-diag-head"><span className={'dp-pill tone-' + (d.severity === 'error' ? 'error' : 'update')}>{d.severity === 'error' ? 'Error' : 'Warning'}</span>{d.address ? <code>{d.address}</code> : null}</div>
			<div className="dp-diag-confirmed"><span className="dp-label">Reported by the engine</span><b>{d.summary}</b>{d.detail ? <span>{d.detail}</span> : null}</div>
			{d.suggestion ? <div className="dp-diag-suggestion"><span className="dp-label">Suggestion from CloudForge, not confirmed</span>{d.suggestion}</div> : null}
		</li>)}
	</ul>;
}

function Drawer({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
	return <aside className="dp-drawer" aria-label={title}>
		<div className="dp-drawer-head"><h2>{title}</h2><button type="button" className="dp-icon-button" aria-label={'Close ' + title.toLowerCase()} onClick={onClose}><Icon d="m7 7 10 10M17 7 7 17" /></button></div>
		<div className="dp-drawer-body">{children}</div>
	</aside>;
}

function Inspector({ page, values, node, operation, timing, onClose, onReveal, onAck }: { page: PlanGraphPage; values: readonly ResourceChange[]; node?: PlanGraphNode; operation?: PlanOperation; timing?: ResourceTiming; onClose(): void; onReveal(id: string): void; onAck(address: string, on: boolean): void }) {
	const live = page.phase === 'running' || page.phase === 'finished';
	if (!node && !operation) {
		return <Drawer title="Run" onClose={onClose}>
			<dl className="dp-facts">
				<div><dt>Status</dt><dd>{page.job ? <span className={'dp-pill tone-' + JOB_TONE[page.job]}>{JOB_LABEL[page.job]}</span> : <span className="dp-muted">Nothing running</span>}</dd></div>
				{page.engine ? <div><dt>Engine</dt><dd>{page.engine}</dd></div> : null}
				{page.target ? <div><dt>Target</dt><dd>{page.target}</dd></div> : null}
				{page.applyStartedAt ? <div><dt>Apply started</dt><dd>{new Date(page.applyStartedAt).toLocaleString()}</dd></div> : null}
				{page.durationMs !== undefined && live ? <div><dt>{page.phase === 'running' ? 'Elapsed' : 'Took'}</dt><dd>{duration(page.durationMs)}</dd></div> : null}
				{page.expiresInSeconds !== undefined ? <div><dt>Plan valid for</dt><dd>about {Math.ceil(page.expiresInSeconds / 60)} min</dd></div> : null}
				{page.check ? <div><dt>Plan check</dt><dd>{page.check.matches ? <span className="dp-ok">✓ Listed changes match the engine's own count</span> : <span className="dp-warn">{page.check.note}</span>}</dd></div> : null}
				{page.stats && page.stats.runs ? <div><dt>Recent runs</dt><dd>{page.stats.succeeded} succeeded · {page.stats.failed} failed{page.stats.cancelled ? ` · ${page.stats.cancelled} discarded` : ''}{page.stats.medianMs !== undefined ? ` · typically ${duration(page.stats.medianMs)}` : ''}</dd></div> : null}
			</dl>
			<h3>Reading the graph</h3>
			<ul className="dp-guide">
				<li><b>Columns</b> are dependency levels. Terraform starts a resource once everything it needs is done, up to 10 at a time.</li>
				<li>In a large plan every block has its own columns, and lines between blocks appear when you select a resource.</li>
				<li><b>Blocks</b> are where Terraform deploys: a module, a resource group, VPC or project, or the provider account.</li>
				<li><b>Arrows</b> point from what is needed to what needs it. Faded circles are unchanged resources a change depends on.</li>
				<li>Statuses and times come only from what the engine reported.</li>
			</ul>
		</Drawer>;
	}
	const address = node?.address ?? operation!.address;
	const action = node?.action ?? operation!.action;
	const status = node?.status ?? operation!.status;
	const addresses = node?.addresses ?? [address];
	const changed = action === 'group' || action === 'context' ? [] : values.filter(item => item.addresses.some(one => addresses.includes(one)) && (item.rows.length || item.later.length));
	const risky = addresses.filter(one => page.review?.pending.includes(one) || page.review?.acknowledged.includes(one));
	const change = CHANGE[action] ?? { prior: 'Exists', result: ACTION_LABEL[action] ?? action };
	const diagnostics = page.log.diagnostics.filter(d => d.address && (d.address === address || d.address.startsWith(address + '[') || d.address.startsWith(address + '.')));
	const icon = node?.resourceType ? catalogueIconFor(node.resourceType) : undefined;
	const scope = page.graph?.lanes.find(l => l.key === node?.group);
	return <Drawer title={action === 'group' ? 'Block' : 'Resource'} onClose={onClose}>
		<div className="dp-insp-title">
			{icon ? <img src={'./assets/' + icon} alt="" /> : null}
			<div><b>{node && action !== 'group' ? node.label : address}</b><code>{address}</code></div>
		</div>
		<div className="dp-inspector-pills">
			<span className={'dp-pill tone-' + action}>{ACTION_LABEL[action]}</span>
			{live && action !== 'group' && action !== 'context' ? <span className={'dp-pill tone-' + toneOf({ action, status })}>{statusLabel(status, page.phase)}</span> : null}
			{node?.resourceType && cloudOf(node.resourceType) ? <span className="dp-pill tone-neutral">{cloudOf(node.resourceType)}</span> : null}
		</div>
		<dl className="dp-facts">
			{node?.resourceType ? <div><dt>Type</dt><dd><code>{node.resourceType}</code></dd></div> : null}
			{scope && scope.kind !== 'none' ? <div><dt>Block</dt><dd>{scope.label}</dd></div> : null}
			{page.cost && action !== 'group' && action !== 'context' && action !== 'delete' ? <div><dt>List price</dt><dd>{(() => {
				const c = page.cost!.perAddress[address];
				if (!c) { return <span className="dp-muted">Not estimated</span>; }
				if (c.free) { return 'Free'; }
				if (c.monthly === undefined) { return <span className="dp-muted">Not estimated</span>; }
				return <span title="For every instance of this resource, at list price. Not a bill.">{money(c.monthly, page.cost!.currency)} / month{c.partial ? ' or more' : ''}</span>;
			})()}</dd></div> : null}
			<div><dt>Before</dt><dd>{change.prior}</dd></div>
			<div><dt>After</dt><dd>{change.result}</dd></div>
			{node?.memberActions ? <div><dt>Members</dt><dd>{Object.entries(node.memberActions).map(([a, n]) => <span key={a}>{n} to {ACTION_LABEL[a]?.toLowerCase()}</span>)}</dd></div> : null}
			{timing?.startedAtMs !== undefined ? <div><dt>Started</dt><dd>{page.applyStartedAt ? clock(page.applyStartedAt + timing.startedAtMs) : offset(timing.startedAtMs)}</dd></div> : null}
			{timing?.endedAtMs !== undefined ? <div><dt>{timing.status === 'errored' ? 'Failed' : 'Finished'}</dt><dd>{page.applyStartedAt ? clock(page.applyStartedAt + timing.endedAtMs) : offset(timing.endedAtMs)}</dd></div> : null}
			{timing?.elapsedSeconds !== undefined ? <div><dt>Engine elapsed</dt><dd>{timing.elapsedSeconds} s</dd></div> : null}
			{timing?.provisioners.length ? <div><dt>Provisioners</dt><dd>{timing.provisioners.map(p => <span key={p.name}>{p.name}: {p.status}</span>)}</dd></div> : null}
			{node && !node.offCanvas ? <div><dt>Needs first</dt><dd>{node.dependsOn.length ? node.dependsOn.map(a => <code key={a}><Breakable text={a}/></code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
			{node && !node.offCanvas ? <div><dt>Needed by</dt><dd>{node.neededBy.length ? node.neededBy.map(a => <code key={a}><Breakable text={a}/></code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
		</dl>
		{live && !timing && action !== 'group' && action !== 'context' ? <p className="dp-muted dp-small">The engine has not reported anything for this resource yet.</p> : null}
		{!node ? <p className="dp-muted dp-small">There was no room for it in the graph, so its dependencies are not drawn.</p> : node.offCanvas ? <p className="dp-muted dp-small">{node.offCanvas === 'module' ? 'It is inside a module, so what it needs first is not known here.' : 'It is no longer in your design, so what it needs first is not known here.'}</p> : null}
		{changed.length ? <section className="dp-values"><h3>Changes</h3>{changed.map(item => <div key={item.key}>{changed.length > 1 ? <p className="dp-small"><code><Breakable text={item.addresses.join(', ')} /></code></p> : null}<SettingChanges item={item} source="deployment" /></div>)}</section> : null}
		{action === 'replace' || action === 'delete' ? <p className="dp-alert">This removes the existing resource. Data held in it is lost unless it is backed up.</p> : null}
		{(action === 'replace' || action === 'delete') && page.review && page.phase === 'planned' ? <div className="dp-insp-review">
			<h3>Depends on it in the design</h3><ImpactList impact={page.impact?.find(i => addresses.includes(i.address))} />
			{risky.map(item => <div key={item}>{risky.length > 1 ? <code>{item}</code> : null}<ReviewToggle page={page} address={item} onAck={onAck} /></div>)}
		</div> : null}
		{diagnostics.length ? <><h3>Errors and warnings</h3><DiagnosticList items={diagnostics} /></> : null}
		{node && action !== 'group' && !node.offCanvas ? <button type="button" className="dp-btn dp-reveal" onClick={() => onReveal(node.id)} title="Select this resource on the architecture canvas">Show in design</button> : null}
		<p className="dp-muted dp-small">Secret values are never shown. The review is bound to this plan and revision.</p>
	</Drawer>;
}

function ReviewToggle({ page, address, onAck }: { page: PlanGraphPage; address: string; onAck(address: string, on: boolean): void }) {
	const on = !!page.review?.acknowledged.includes(address);
	return <button type="button" className={'dp-ack' + (on ? ' is-on' : '')} aria-pressed={on} onClick={() => onAck(address, !on)}>
		<span className="dp-ack-box" aria-hidden="true">{on ? <svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.6" /></svg> : null}</span>{on ? 'Reviewed' : 'Mark reviewed'}
	</button>;
}

function ImpactList({ impact }: { impact?: RiskImpact }) {
	if (!impact) { return <span className="dp-muted">Not on the canvas, so its dependents are not known here.</span>; }
	if (!impact.dependents.length) { return <span className="dp-muted">Nothing in the design depends on it.</span>; }
	const untouched = new Set(impact.untouched);
	return <span className="dp-impact">{impact.dependents.map(a => <code key={a} className={untouched.has(a) ? 'is-untouched' : ''} title={untouched.has(a) ? 'Not changed by this plan. Check it still works after the change.' : 'Also changed by this plan'}>{a}</code>)}</span>;
}

/** Replaced or destroyed resources, one card each: what depends on it, list price, and a reviewed toggle. Deploy waits for all. */
function Review({ page, onAck, onSelect, onClose }: { page: PlanGraphPage; onAck(address: string, on: boolean): void; onSelect(id: string): void; onClose(): void }) {
	const review = page.review;
	const impacts = page.impact ?? [];
	const risky = review ? [...review.pending, ...review.acknowledged].sort() : [];
	const nodeFor = (address: string) => { const id = page.graph?.operations.find(op => op.address === address)?.node; return page.graph?.nodes.find(n => n.id === id); };
	return <Drawer title="Review risky changes" onClose={onClose}>
		{review && review.total ? <div className={'dp-gate' + (review.pending.length ? '' : ' is-done')}>
			<div className="dp-gate-head"><b>{review.pending.length ? `${review.pending.length} left to review` : 'All reviewed'}</b><span className="dp-muted">{review.reviewed} of {review.total}</span></div>
			<span className="dp-gate-bar" aria-hidden="true"><span style={{ width: Math.round(review.reviewed / review.total * 100) + '%' }} /></span>
			<p className="dp-muted dp-small">Deploy unlocks when each one is marked. You still confirm in a window that names the account.</p>
		</div> : <p className="dp-muted">This plan does not replace or destroy anything.</p>}
		<ul className="dp-review-list">
			{risky.map(address => {
				const action = page.graph?.operations.find(op => op.address === address)?.action ?? 'replace';
				const impact = impacts.find(i => i.address === address);
				const node = nodeFor(address);
				return <li key={address} className={review?.acknowledged.includes(address) ? 'is-on' : ''}>
					<div className="dp-review-head">
						<span className={'dp-pill tone-' + action}>{ACTION_LABEL[action]}</span>
						<button type="button" className="dp-linkish" onClick={() => node && onSelect(node.id)} disabled={!node} title={node ? 'Select it in the graph' : 'Not drawn in the graph'}><code>{address}</code></button>
					</div>
					<p className="dp-small">{action === 'delete' ? 'Destroyed. Data in it is lost unless backed up.' : 'Destroyed and created again. Data in it is lost unless backed up, and its IDs change.'}</p>
					<div className="dp-review-deps"><span className="dp-muted dp-small">Depends on it in the design</span><ImpactList impact={impact} /></div>
					{impact?.untouched.length ? <p className="dp-small dp-warn">{impact.untouched.length} of these {impact.untouched.length === 1 ? 'is' : 'are'} not in this plan. Check {impact.untouched.length === 1 ? 'it' : 'they'} still work after the change.</p> : null}
					<ReviewToggle page={page} address={address} onAck={onAck} />
				</li>;
			})}
		</ul>
	</Drawer>;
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
		{ id: 'operations', label: live ? 'Resource progress' : 'Changes', count: graph?.operations.length ?? 0 },
		{ id: 'log', label: 'Log', count: page.log.entries.length },
		{ id: 'raw', label: 'Raw log' },
		{ id: 'diagnostics', label: 'Errors and warnings', count: page.log.diagnostics.length },
	];
	const time = (e: LogEntry) => page.applyStartedAt ? clock(page.applyStartedAt + e.atMs) : offset(e.atMs);
	return <section className={'dp-console' + (open ? ' is-open' : '')} aria-label="Console">
		<div className="dp-console-bar">
			<div className="dp-tabs" role="tablist">
				{tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={open && tab === t.id} className={open && tab === t.id ? 'is-active' : ''} onClick={() => { if (open && tab === t.id) { onOpen(false); } else { onTab(t.id); onOpen(true); } }}>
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
				{page.canExport ? <button type="button" className="dp-btn" onClick={onExport} title="Save a sanitized JSON record of this run">Export</button> : null}
				<button type="button" className="dp-icon-button" aria-label={open ? 'Collapse console' : 'Expand console'} aria-expanded={open} onClick={() => onOpen(!open)}>
					<Icon d={open ? 'm6 9 6 6 6-6' : 'm6 15 6-6 6 6'} />
				</button>
			</div>
		</div>
		{open ? <div className="dp-console-body" ref={body} role="tabpanel">
			{tab === 'operations' ? (graph ? <table className="dp-ops">
				<thead><tr><th scope="col">Resource</th><th scope="col">Action</th><th scope="col">{live ? 'Status' : 'On the graph'}</th>{live ? <th scope="col">Engine elapsed</th> : null}</tr></thead>
				<tbody>
					{operations.map(op => {
						const id = op.node ?? op.address;
						const timing = page.timings[op.address];
						return <tr key={op.address} className={selected === id ? 'is-selected' : ''} onClick={() => onSelect(id)}>
							<td><button type="button" className="dp-row-button" onClick={() => onSelect(id)}><code>{op.address}</code></button></td>
							<td><span className={'dp-pill tone-' + op.action}>{ACTION_LABEL[op.action]}</span></td>
							<td>{live ? <span className={'dp-pill tone-' + toneOf(op)}>{statusLabel(op.status, page.phase)}</span> : <span className="dp-muted">{op.inGraph ? 'Yes' : 'No'}</span>}</td>
							{live ? <td className="dp-muted">{timing?.elapsedSeconds !== undefined ? `${timing.elapsedSeconds} s` : ''}</td> : null}
						</tr>;
					})}
					{!operations.length ? <tr><td colSpan={4} className="dp-muted">No changes match.</td></tr> : null}
				</tbody>
			</table> : <p className="dp-muted">No plan yet.</p>) : null}
			{tab === 'log' ? (entries.length ? <ol className="dp-log">
				{page.log.gap ? <li className="dp-log-gap">Older events were dropped by the service; resource statuses are still complete.</li> : null}
				{entries.map(e => <li key={e.seq} className={'is-' + e.level}>
					<time>{time(e)}</time><span className={'dp-level is-' + e.level}>{e.level === 'error' ? 'ERR' : e.level === 'warn' ? 'WRN' : 'INF'}</span>
					<span className="dp-log-text">{e.address ? <button type="button" className="dp-row-button" onClick={() => onSelect(graph?.operations.find(op => op.address === e.address)?.node ?? e.address!)}>{e.text}</button> : e.text}</span>
				</li>)}
			</ol> : <p className="dp-muted">{page.phase === 'running' ? 'Waiting for the engine to report…' : 'No events yet. Events appear here while a deployment applies.'}</p>) : null}
			{tab === 'raw' ? (raw.length ? <pre className="dp-raw">{raw.join('\n')}</pre> : <p className="dp-muted">No events yet. The service sends addresses, actions, statuses and sanitized messages only; values are never read.</p>) : null}
			{tab === 'diagnostics' ? <DiagnosticList items={page.log.diagnostics} /> : null}
		</div> : null}
	</section>;
}

// ---- Page ----------------------------------------------------------------------------------

export function DeployPlanApp({ host, initial }: { host: HostApi; initial?: PlanGraphPage }) {
	const [page, setPage] = useState<PlanGraphPage | undefined>(initial);
	const [planned, setPlanned] = useState<readonly PlannedChange[]>([]);
	const values = useMemo(() => plannedItems(planned), [planned]);
	const [goal, setGoal] = useState<Goal>();
	/** Only the graph: the header, the steps and the console are out of the way. */
	const [full, setFull] = useState(false);
	const [selected, setSelected] = useState('');
	const [query, setQuery] = useState('');
	const [filter, setFilter] = useState('all');
	const [drawer, setDrawer] = useState<'inspector' | 'review' | undefined>(undefined);
	/** The list of past runs takes the page over from the graph. */
	const [showRuns, setShowRuns] = useState(false);
	const [runs, setRuns] = useState<readonly RunRow[]>([]);
	const [pickedRun, setPickedRun] = useState('');
	const [runDetail, setRunDetail] = useState<{ readonly key: string; readonly detail?: RunDetail }>();
	const [consoleOpen, setConsoleOpen] = useState(false);
	const [consoleTab, setConsoleTab] = useState<ConsoleTab>('operations');
	const [groupBy, setGroupBy] = useState<GroupBy>('scope');
	const [collapsed, setCollapsed] = useState<string[]>([]);
	const [fitSignal, setFitSignal] = useState(0);
	// Graph or globe; the choice lasts while the tab is open.
	const [view, setView] = useState<'graph' | 'globe'>('graph');
	useEffect(() => {
		const listener = (event: MessageEvent) => { if (event.data?.type === 'state') { setPage(event.data.page as PlanGraphPage); } if (event.data?.type === 'runs') { setRuns(event.data.runs as RunRow[]); }
			if (event.data?.type === 'runDetail') { setRunDetail({ key: event.data.key as string, detail: event.data.detail as RunDetail | undefined }); }
			if (event.data?.type === 'openHistory') { setShowRuns(true); }
			if (event.data?.type === 'values') { setPlanned(event.data.values as PlannedChange[]); } };
		window.addEventListener('message', listener);
		host.post({ type: 'ready' });
		return () => window.removeEventListener('message', listener);
	}, [host]);
	const job = page?.job;
	const hasDiagnostics = !!page?.log.diagnostics.length;
	useEffect(() => {
		if (job === 'applying') { setConsoleTab('log'); setConsoleOpen(true); }
		// A failed run opens on what the engine said, so the reason is on the page.
		if (job === 'failed' && hasDiagnostics) { setConsoleTab('diagnostics'); setConsoleOpen(true); }
	}, [job, hasDiagnostics]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (showRuns) { if (pickedRun) { setPickedRun(''); } else { setShowRuns(false); } } else if (selected) { setSelected(''); } else if (drawer) { setDrawer(undefined); } else { setFull(false); } } };
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [selected, drawer, showRuns, pickedRun]);
	// Asked again when the run itself changes, so the details of a run that finishes are not old.
	const pickedState = runs.find(row => row.key === pickedRun)?.outcome;
	useEffect(() => { if (pickedState) { host.post({ type: 'runDetail', value: pickedRun }); } }, [host, pickedRun, pickedState]);
	const toggleGroup = useCallback((key: string) => setCollapsed(current => {
		const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
		host.post({ type: 'layout', action: groupBy, value: next });
		return next;
	}), [host, groupBy]);
	const setAllCollapsed = (keys: string[]) => { setCollapsed(keys); host.post({ type: 'layout', action: groupBy, value: keys }); };
	const select = useCallback((id: string) => { setSelected(id); if (id) { setDrawer('inspector'); } }, []);
	const goTo = useCallback((to: Omit<Goal, 'at'>) => setGoal({ ...to, at: Date.now() }), []);
	const visit = useCallback((id: string) => { select(id); goTo({ node: id }); }, [select, goTo]);
	if (!page) { return <div className="dp-skeleton" aria-busy="true"><span /><span /><span /></div>; }
	const act = (action: Action) => host.post({ type: 'action', action });
	const ack = (address: string, on: boolean) => host.post({ type: 'ack', value: address, on });
	const setGrouping = (value: GroupBy) => { setGroupBy(value); setCollapsed([]); host.post({ type: 'layout', action: value, value: [] }); };
	const graph = page.graph;
	const node = graph?.nodes.find(n => n.id === selected);
	const operation = graph?.operations.find(op => op.address === (node?.address ?? selected));
	// What the arrows step through: the matches of a search or filter, else what failed, else what is risky.
	const looking = !!query || filter !== 'all';
	const drawn = graph?.nodes.filter(n => n.action !== 'context' && n.action !== 'group') ?? [];
	const failed = drawn.filter(n => n.status === 'errored');
	const [stops, stopName] = looking ? [drawn.filter(n => matches(n.address, n.action, query, filter, n.status)), 'match'] as const : failed.length ? [failed, 'failed'] as const : [drawn.filter(n => n.action === 'delete' || n.action === 'replace'), 'risky'] as const;
	const stop = stops.findIndex(n => n.id === selected);
	const step = (by: number) => visit(stops[(stop < 0 ? by > 0 ? 0 : stops.length - 1 : stop + by + stops.length) % stops.length].id);
	const timing = page.timings[node?.address ?? operation?.address ?? ''];
	const s = page.summary;
	const busy = page.phase === 'planning' || page.phase === 'confirming' || page.phase === 'running';
	const unlisted = page.phase === 'planned' ? page.check?.note : undefined;
	const destructive = page.destroy || !!(s && (s.delete || s.replace));
	const viewingPast = !!page.viewingHistory;
	const offGraph = graph ? graph.operations.filter(op => !op.inGraph).length : 0;
	const hint = viewingPast ? 'A past run. Nothing here can change the cloud.'
		: page.phase === 'planned' && page.expiresInSeconds !== undefined ? `Plan valid for about ${Math.ceil(page.expiresInSeconds / 60)} min`
			: page.phase === 'running' ? 'Keep this window open'
				: '';
	return <div className={'dp-app' + (full ? ' is-full' : '')}>
		<header className="dp-top">
			<div className="dp-title">
				<span className="dp-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3c3.2 2.2 4.8 5.4 4.6 9.6l2.1 2.6-2.9 1.2-1.6-1.9h-4.4l-1.6 1.9-2.9-1.2 2.1-2.6C7.2 8.4 8.8 5.2 12 3Z" /><circle cx="12" cy="9.6" r="1.6" className="fill" /><path d="M10.6 17.4 12 21l1.4-3.6" /></svg></span>
				<div className="dp-title-text">
					<h1>{viewingPast ? 'Past run' : page.destroy ? 'Destroy plan' : 'Deployment Studio'}<span className="dp-arch">{page.architectureName}</span></h1>
					<p className="dp-muted">{[page.engine, page.target].filter(Boolean).join(' · ') || 'Plan a deployment to review every change before anything happens.'}</p>
				</div>
				{page.job ? <span className={'dp-live tone-' + JOB_TONE[page.job]} role="status"><span className="dp-live-dot" aria-hidden="true" />{JOB_LABEL[page.job]}{page.phase === 'running' && page.durationMs !== undefined ? <span className="dp-live-time">{duration(page.durationMs)}</span> : null}</span> : null}
				{hint ? <span className="dp-hint dp-muted">{hint}</span> : null}
			</div>
			<div className="dp-top-actions">
				<div className="dp-view-switch" role="radiogroup" aria-label="View">
					<button type="button" role="radio" aria-checked={!showRuns && view === 'graph'} onClick={() => { setShowRuns(false); setView('graph'); }} title="Dependency graph: what changes, in apply order">Graph</button>
					<button type="button" role="radio" aria-checked={!showRuns && view === 'globe'} onClick={() => { setShowRuns(false); setView('globe'); }} title="Globe: where each resource deploys, by region and zone, live while it applies">Globe</button>
					<button type="button" role="radio" aria-checked={showRuns} onClick={() => setShowRuns(true)} title="Every past run of this project: look into one or delete it">Run history{runs.length ? ` · ${runs.length}` : ''}</button>
				</div>
				{viewingPast && !showRuns ? <button type="button" className="dp-btn" onClick={() => { setSelected(''); host.post({ type: 'history', value: null }); }}>Back to the current run</button> : null}
				{page.phase === 'planned' && !viewingPast ? <button type="button" className="dp-btn" onClick={() => act('discard')}>Discard</button> : null}
				{!viewingPast ? <button type="button" className="dp-btn" disabled={busy} title={busy ? 'This apply holds the state lock. Plan again when it finishes.' : 'Plan from the saved files. A failed apply does not have to be destroyed first.'} onClick={() => act('plan')}>{graph ? 'Plan again' : 'Plan deployment'}</button> : null}
				{page.phase === 'planned' && !viewingPast && page.review?.pending.length ? <button type="button" className="dp-btn dp-danger" onClick={() => setDrawer('review')} title="Deploy unlocks when each replaced or destroyed resource is marked reviewed">Review {page.review.pending.length} risky change{page.review.pending.length === 1 ? '' : 's'}…</button>
					: page.phase === 'planned' && !viewingPast ? <button type="button" className={destructive ? 'dp-btn dp-danger' : 'dp-btn dp-primary'} disabled={!page.canApprove} onClick={() => act('confirm')}>{page.destroy ? 'Destroy…' : 'Approve and deploy…'}</button> : null}
			</div>
		</header>
		{showRuns ? <main className="dp-main"><RunHistory rows={runs} picked={pickedRun} onPick={setPickedRun} duration={duration}
			detail={runDetail?.key === pickedRun ? runDetail.detail ?? null : undefined}
			onOpenGraph={id => { setSelected(''); setView('graph'); setShowRuns(false); host.post({ type: 'history', value: id }); }}
			onDelete={keys => host.post({ type: 'deleteRuns', value: keys })}
			problems={detail => <DiagnosticList items={detail.problems} />} /></main> : <>
		<StageRail stages={page.stages} page={page} />
		<main className="dp-main">
			{page.notice || unlisted || (destructive && page.phase === 'planned') ? <div className="dp-banners">
				{page.notice ? <p className={'dp-banner tone-' + page.notice.tone} role="status">{page.notice.text}</p> : null}
				{unlisted ? <p className="dp-banner tone-warn" role="note">{unlisted}</p> : null}
				{destructive && page.phase === 'planned' ? <p className="dp-banner tone-delete" role="note"><b>{page.destroy ? 'This removes every resource in the state.' : 'This plan destroys or replaces resources.'}</b>{page.review?.total ? <> <button type="button" className="dp-linkish dp-banner-link" onClick={() => setDrawer('review')}>{page.review.pending.length ? `Review ${page.review.pending.length} of ${page.review.total}` : `All ${page.review.total} reviewed`}</button></> : null}</p> : null}
			</div> : null}
			<div className={'dp-canvas' + (drawer ? ' has-drawer' : '')}>
				{view === 'globe' ? <DeployGlobe page={page} selected={selected} onSelect={select} />
					: graph ? <ReactFlowProvider><Graph page={page} selected={selected} onSelect={select} query={query} filter={filter} onToggleGroup={toggleGroup} fitSignal={fitSignal} goal={goal} onGo={goTo} /></ReactFlowProvider>
					: <div className="dp-empty">
						<div className="dp-empty-orb" aria-hidden="true"><Icon d="M12 3c3.2 2.2 4.8 5.4 4.6 9.6l2.1 2.6-2.9 1.2-1.6-1.9h-4.4l-1.6 1.9-2.9-1.2 2.1-2.6C7.2 8.4 8.8 5.2 12 3Z" /></div>
						<b>{page.phase === 'planning' ? 'Planning. Comparing your files with the cloud…' : 'No plan yet'}</b>
						<span className="dp-muted">{page.phase === 'planning' ? 'One apply runs at a time. The graph appears when the plan is ready.' : 'Plan a deployment to see what would change, where it is deployed, and in what order. A failed apply can be planned again after you change the files. You do not have to destroy what was already created.'}</span>
						{page.phase !== 'planning' && !viewingPast ? <button type="button" className="dp-btn dp-primary" onClick={() => act('plan')}>Plan deployment</button> : null}
					</div>}
				{graph && view === 'graph' ? <div className="dp-toolbar" role="toolbar" aria-label="Graph tools">
					<span className="dp-search"><Icon d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm9 3-4.5-4.5" /><input type="search" placeholder="Find a resource" aria-label="Find a resource" value={query} onChange={e => setQuery(e.target.value)} /></span>
					<select aria-label="Filter by action" value={filter} onChange={e => setFilter(e.target.value)}>
						<option value="all">All changes</option><option value="create">Create</option><option value="update">Update</option><option value="replace">Replace</option><option value="delete">Destroy</option>{page.phase === 'running' || page.phase === 'finished' ? <option value="failed">Failed</option> : null}
					</select>
					{stops.length ? <span className="dp-stepper" role="group" aria-label={looking ? 'Matches' : failed.length ? 'Failed resources' : 'Risky changes'}>
						<button type="button" className="dp-icon-button" aria-label="Previous" title="Previous" onClick={() => step(-1)}><Icon d="m15 6-6 6 6 6" /></button>
						<span>{stop < 0 ? stops.length : `${stop + 1} of ${stops.length}`} {stopName === 'match' ? (stops.length === 1 ? 'match' : 'matches') : stopName}</span>
						<button type="button" className="dp-icon-button" aria-label="Next" title="Next" onClick={() => step(1)}><Icon d="m9 6 6 6-6 6" /></button>
					</span> : looking ? <span className="dp-muted dp-small">No matches</span> : null}
					{graph.lanes.length > 3 ? <select aria-label="Go to a block" value="" onChange={e => goTo({ lane: e.target.value })}>
						<option value="">Go to a block</option>{graph.lanes.map(lane => <option key={lane.key} value={lane.key}>{lane.label} ({lane.size})</option>)}
					</select> : null}
					<select aria-label="Blocks" title="What the blocks stand for" value={groupBy} onChange={e => setGrouping(e.target.value as GroupBy)}>
						<option value="scope">By deploy scope</option><option value="module">By module</option><option value="service">By service</option><option value="none">No blocks</option>
					</select>
					{groupBy !== 'none' && graph.lanes.length > 1 ? (collapsed.length ? <button type="button" className="dp-icon-button" onClick={() => setAllCollapsed([])} aria-label="Expand every block" title="Expand every block"><Icon d="m8 9 4-4 4 4M8 15l4 4 4-4" /></button>
						: <button type="button" className="dp-icon-button" onClick={() => setAllCollapsed(graph.lanes.filter(l => l.kind !== 'none').map(l => l.key))} aria-label="Collapse every block" title="Collapse every block into one node"><Icon d="m8 4 4 4 4-4M8 20l4-4 4 4" /></button>) : null}
					<label className="dp-switch" title="Show unchanged resources that a change depends on"><input type="checkbox" checked={page.includeContext} onChange={e => host.post({ type: 'context', value: e.target.checked })} /> Dependencies</label>
					<span className="dp-toolbar-sep" />
					<button type="button" className={'dp-icon-button' + (full ? ' is-on' : '')} aria-label={full ? 'Leave full view' : 'Full view'} aria-pressed={full} onClick={() => { setFull(!full); setFitSignal(n => n + 1); }} title={full ? 'Bring back the steps and the console (Esc)' : 'Give the graph the whole tab'}><Icon d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} /></button>
					<button type="button" className="dp-icon-button" aria-label="Open in its own window" title="Open in its own window, for example on a second screen" onClick={() => host.post({ type: 'ownWindow' })}><Icon d="M13 5h6v6M19 5l-8 8M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19h11a1.5 1.5 0 0 0 1.5-1.5V14" /></button>
					{query || filter !== 'all' || selected ? <button type="button" className="dp-btn" onClick={() => { setQuery(''); setFilter('all'); setSelected(''); setFitSignal(n => n + 1); }} title="Clear find, filter and selection">Reset</button> : null}
					{drawer === undefined ? <button type="button" className="dp-btn" onClick={() => setDrawer('inspector')}>Details</button> : null}
				</div> : null}
				{graph && view === 'graph' ? <div className="dp-legend" aria-label="Legend">
					{page.phase === 'running' || page.phase === 'finished'
						? <><span><i className="tone-neutral" />{statusLabel('queued', page.phase)}</span>{page.phase === 'running' ? <span><i className="tone-running" />Applying</span> : null}<span><i className="tone-done" />Done</span><span><i className="tone-error" />Failed</span></>
						: <><span><i className="tone-create" />Create</span><span><i className="tone-update" />Update</span><span><i className="tone-replace" />Replace</span><span><i className="tone-delete" />Destroy</span></>}
					{offGraph ? <button type="button" className="dp-linkish dp-legend-note" title="The graph has room for 600 resources. Open the full list of changes." onClick={() => { setConsoleTab('operations'); setConsoleOpen(true); }}>{offGraph} not drawn</button> : null}
				</div> : null}
				{drawer === 'review' ? <Review page={page} onAck={ack} onSelect={visit} onClose={() => setDrawer(undefined)} />
					: drawer === 'inspector' ? <Inspector page={page} values={values} node={node} operation={operation} timing={timing} onClose={() => { setDrawer(undefined); setSelected(''); }} onReveal={id => host.post({ type: 'reveal', value: id })} onAck={ack} /> : null}			</div>
			<Console page={page} selected={selected} onSelect={visit} query={query} filter={filter} open={consoleOpen} onOpen={setConsoleOpen} tab={consoleTab} onTab={setConsoleTab} onExport={() => act('export')} />
		</main></>}
	</div>;
}
