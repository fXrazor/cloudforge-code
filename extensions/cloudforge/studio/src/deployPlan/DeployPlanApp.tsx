/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Studio (Deployment Center editor tab). Draws the view model the extension host
 * builds in `src/deploy/deployPlanModel.ts`: headline tiles, the Plan → Approve → Apply → Verify
 * gates, a focused React Flow graph of the changed resources, the selected change, run activity
 * and the operations table. Layout follows the 1 Dec v5 mockup; styling follows Dale's control
 * tower reference. Every decision (plan, deploy, discard) goes back to the host, which runs the
 * guarded flow and the native confirmation; this page never sees a token or a value.
 */

import { memo, useEffect, useMemo, useState } from 'react';
import {
	Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow,
	type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import type { ActivityEvent, DeployStep, NodeStatus, PlanGraphNode, PlanGraphPage, PlanOperation, PlanTile } from '../../../src/deploy/deployPlanModel.ts';

type Action = 'plan' | 'confirm' | 'discard' | 'log';
export interface HostApi { post(message: unknown): void }

const ACTION_LABEL: Record<string, string> = { create: 'Create', update: 'Update', replace: 'Replace', delete: 'Destroy', read: 'Read', noOp: 'No change', context: 'Context' };
const STATUS_LABEL: Record<NodeStatus, string> = { planned: 'Planned', queued: 'Queued', applying: 'Applying', applied: 'Done', errored: 'Failed', context: 'Unchanged' };
const CHANGE: Record<string, { prior: string; result: string }> = {
	create: { prior: 'Not present', result: 'New resource' },
	update: { prior: 'Exists', result: 'Changed in place' },
	replace: { prior: 'Exists', result: 'Destroyed, then created again' },
	delete: { prior: 'Exists', result: 'Destroyed' },
	context: { prior: 'Unchanged', result: 'Shown for context' },
};
const PHASE_PILL: Record<PlanGraphPage['phase'], { text: string; tone: string }> = {
	idle: { text: 'No plan', tone: 'neutral' },
	planning: { text: 'Planning', tone: 'running' },
	planned: { text: 'Ready for review', tone: 'review' },
	confirming: { text: 'Confirming', tone: 'review' },
	running: { text: 'Live', tone: 'running' },
	finished: { text: 'Finished', tone: 'done' },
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
		default: return <circle cx="12" cy="12" r="2" className="fill" />;
	}
}
function Ring({ kind, tone }: { kind: string; tone: string }) {
	return <span className={'dp-ring tone-' + tone} aria-hidden="true"><svg viewBox="0 0 24 24"><Glyph kind={kind} /></svg></span>;
}

function Gates({ steps }: { steps: readonly DeployStep[] }) {
	return <ol className="dp-gates" aria-label="Deployment stages">
		{steps.map(step => <li key={step.id} className={'dp-gate is-' + step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
			<Ring kind={step.state === 'todo' ? 'todo' : step.state} tone={step.state === 'done' ? 'done' : step.state === 'failed' ? 'error' : step.state === 'current' ? 'running' : 'neutral'} />
			<span className="dp-gate-text"><b>{step.label}</b><small>{step.detail ?? (step.state === 'done' ? 'Complete' : step.state === 'todo' ? 'Not started' : '')}</small></span>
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

type ResourceNodeData = { node: PlanGraphNode; dimmed: boolean };
type ResourceFlowNode = Node<ResourceNodeData, 'resource'>;

function toneOf(node: { action: string; status: NodeStatus }): string {
	if (node.status === 'applied') { return 'done'; }
	if (node.status === 'errored') { return 'error'; }
	if (node.status === 'applying') { return 'running'; }
	return node.action;
}

/** `azurerm_linux_web_app` → `Linux web app`: the provider prefix is noise on a card. */
function friendlyType(type: string): string {
	const words = type.replace(/^(azurerm|azuread|aws|google|kubernetes|helm)_/, '').split('_').filter(Boolean).join(' ');
	return words ? words[0].toUpperCase() + words.slice(1) : type;
}

const ResourceNode = memo(function ResourceNode({ data, selected }: NodeProps<ResourceFlowNode>) {
	const { node, dimmed } = data;
	const kind = node.status === 'planned' || node.status === 'context' ? node.action : node.status;
	const name = node.address.slice(node.address.lastIndexOf('.') + 1);
	const type = friendlyType(node.resourceType);
	return <div className={'dp-node tone-' + toneOf(node) + ' status-' + node.status + (selected ? ' is-selected' : '') + (dimmed ? ' is-dimmed' : '')}>
		<Handle type="target" position={Position.Left} isConnectable={false} className="dp-handle" />
		<Handle type="source" position={Position.Right} isConnectable={false} className="dp-handle" />
		<Ring kind={kind} tone={toneOf(node)} />
		<span className="dp-node-text">
			<span className="dp-node-name" title={node.address}>{name}</span>
			<span className="dp-node-type" title={node.resourceType}>{type}</span>
		</span>
		{node.action === 'context' ? null : <span className={'dp-pill tone-' + toneOf(node)}>{node.status === 'planned' ? ACTION_LABEL[node.action] : STATUS_LABEL[node.status]}</span>}
	</div>;
});
const nodeTypes = { resource: ResourceNode };

/** Height that fits the drawn rows (the layout puts rows 96 px apart) without empty bands. */
function graphHeight(nodes: readonly PlanGraphNode[]): number {
	const rows = nodes.length ? Math.round(Math.max(...nodes.map(n => n.y)) / 96) + 1 : 1;
	return Math.min(560, Math.max(280, 150 + rows * 84));
}

function matches(address: string, action: string, query: string, filter: string): boolean {
	return (filter === 'all' || action === filter || action === 'context') && (!query || address.toLowerCase().includes(query.toLowerCase()));
}

function Graph({ page, selected, onSelect, query, filter }: { page: PlanGraphPage; selected: string; onSelect(id: string): void; query: string; filter: string }) {
	const flow = useReactFlow();
	const graph = page.graph!;
	const nodes = useMemo<ResourceFlowNode[]>(() => graph.nodes
		.filter(node => page.includeContext || node.action !== 'context')
		.map(node => ({ id: node.id, type: 'resource', position: { x: node.x, y: node.y }, selected: node.id === selected, draggable: false, data: { node, dimmed: !matches(node.address, node.action, query, filter) } })), [graph, selected, query, filter, page.includeContext]);
	const edges = useMemo<Edge[]>(() => {
		const ids = new Set(nodes.map(n => n.id));
		return graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => ({
			id: e.id, source: e.source, target: e.target, type: 'smoothstep', animated: e.active,
			className: e.active ? 'dp-edge is-active' : 'dp-edge', markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
		}));
	}, [graph, nodes]);
	const shape = graph.nodes.map(n => n.id).join('|') + page.includeContext;
	useEffect(() => { const t = setTimeout(() => void flow.fitView({ padding: 0.2, maxZoom: 1.05, duration: 200 }), 40); return () => clearTimeout(t); }, [shape]);
	if (!nodes.length) {
		return <div className="dp-empty">None of the changed resources are on the canvas (module or data resources). They are in the table below.</div>;
	}
	return <ReactFlow<ResourceFlowNode, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.2} maxZoom={1.6}
		nodesConnectable={false} nodesDraggable={false} elementsSelectable deleteKeyCode={null} proOptions={{ hideAttribution: true }}
		onNodeClick={(_, node) => onSelect(node.id)} onPaneClick={() => onSelect('')}>
		<Background variant={BackgroundVariant.Dots} gap={20} size={1.1} color="var(--dp-grid)" />
		<Controls showInteractive={false} position="bottom-left" />
	</ReactFlow>;
}

function Detail({ page, node, operation }: { page: PlanGraphPage; node?: PlanGraphNode; operation?: PlanOperation }) {
	if (!node && !operation) {
		return <section className="dp-card dp-detail" aria-label="Selected change">
			<h2>Selected change</h2>
			<p className="dp-muted">Select a resource in the graph or the table to see what the plan does to it and what it depends on.</p>
		</section>;
	}
	const address = node?.address ?? operation!.address;
	const action = node?.action ?? operation!.action;
	const status = node?.status ?? operation!.status;
	const change = CHANGE[action] ?? { prior: 'Exists', result: ACTION_LABEL[action] ?? action };
	const live = page.phase === 'running' || page.phase === 'finished';
	return <section className="dp-card dp-detail" aria-label="Selected change">
		<h2>Selected change</h2>
		<code className="dp-address">{address}</code>
		<span className={'dp-pill tone-' + action}>{ACTION_LABEL[action]}</span>
		<dl className="dp-facts">
			<div><dt>Before</dt><dd>{change.prior}</dd></div>
			<div><dt>After</dt><dd>{change.result}</dd></div>
			{live ? <div><dt>Status</dt><dd><span className={'dp-pill tone-' + toneOf({ action, status })}>{STATUS_LABEL[status]}</span></dd></div> : null}
			{node ? <div><dt>Needs first</dt><dd>{node.dependsOn.length ? node.dependsOn.map(a => <code key={a}>{a}</code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
			{node ? <div><dt>Needed by</dt><dd>{node.neededBy.length ? node.neededBy.map(a => <code key={a}>{a}</code>) : <span className="dp-muted">Nothing in view</span>}</dd></div> : null}
		</dl>
		{!node ? <p className="dp-muted dp-small">Not on the canvas (module or data resource), so its dependencies are not drawn.</p> : null}
		{action === 'replace' || action === 'delete' ? <p className="dp-alert">This removes the existing resource. Data held in it is lost unless it is backed up.</p> : null}
		<p className="dp-muted dp-small">Values are not shown. Sensitive and unknown values stay hidden; the review is bound to this plan and revision.</p>
	</section>;
}

function Activity({ events }: { events: readonly ActivityEvent[] }) {
	const time = (at?: number) => at === undefined ? '' : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	return <section className="dp-card dp-activity" aria-label="Run activity">
		<h2>Run activity</h2>
		{events.length ? <ol className="dp-timeline">
			{events.map(event => <li key={event.id} className={'is-' + event.state}>
				<span className="dp-dot" aria-hidden="true" />
				<b>{event.title}</b>
				{event.detail ? <span className="dp-muted">{event.detail}</span> : null}
				{event.at !== undefined ? <time>{time(event.at)}</time> : null}
			</li>)}
		</ol> : <p className="dp-muted">Nothing has run yet.</p>}
	</section>;
}

export function DeployPlanApp({ host, initial }: { host: HostApi; initial?: PlanGraphPage }) {
	const [page, setPage] = useState<PlanGraphPage | undefined>(initial);
	const [selected, setSelected] = useState('');
	const [query, setQuery] = useState('');
	const [filter, setFilter] = useState('all');
	useEffect(() => {
		const listener = (event: MessageEvent) => { if (event.data?.type === 'state') { setPage(event.data.page as PlanGraphPage); } };
		window.addEventListener('message', listener);
		host.post({ type: 'ready' });
		return () => window.removeEventListener('message', listener);
	}, [host]);
	if (!page) { return <div className="dp-skeleton" aria-busy="true"><span /><span /><span /></div>; }
	const act = (action: Action) => host.post({ type: 'action', action });
	const graph = page.graph;
	const operations = (graph?.operations ?? []).filter(op => matches(op.address, op.action, query, filter));
	const node = graph?.nodes.find(n => n.id === selected);
	const operation = graph?.operations.find(op => op.address === (node?.address ?? selected));
	const s = page.summary;
	const busy = page.phase === 'planning' || page.phase === 'confirming' || page.phase === 'running';
	const destructive = page.destroy || !!(s && (s.delete || s.replace));
	const minutes = page.expiresInSeconds !== undefined ? Math.ceil(page.expiresInSeconds / 60) : undefined;
	const offGraph = graph ? graph.operations.filter(op => !op.inGraph).length : 0;
	const pill = PHASE_PILL[page.phase];
	const live = page.phase === 'running' || page.phase === 'finished';
	return <div className="dp-app">
		<header className="dp-header">
			<div className="dp-title">
				<span className="dp-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3c3.2 2.2 4.8 5.4 4.6 9.6l2.1 2.6-2.9 1.2-1.6-1.9h-4.4l-1.6 1.9-2.9-1.2 2.1-2.6C7.2 8.4 8.8 5.2 12 3Z" /><circle cx="12" cy="9.6" r="1.6" className="fill" /><path d="M10.6 17.4 12 21l1.4-3.6" /></svg></span>
				<div>
					<h1>{page.destroy ? 'Destroy plan' : 'Deployment Studio'}<span className="dp-arch">{page.architectureName}</span></h1>
					<p className="dp-muted">{[page.engine, page.target].filter(Boolean).join(' · ') || 'Plan a deployment to review every change before anything happens.'}</p>
				</div>
			</div>
			<span className={'dp-live tone-' + pill.tone} role="status"><span className="dp-live-dot" aria-hidden="true" />{pill.text}</span>
		</header>
		{page.tiles.length ? <Tiles tiles={page.tiles} /> : null}
		<section className="dp-card dp-stages" aria-label="Stages"><Gates steps={page.steps} /></section>
		{page.notice ? <p className={'dp-notice tone-' + page.notice.tone} role="status">{page.notice.text}</p> : null}
		{destructive && page.phase === 'planned' ? <p className="dp-alert dp-wide" role="note"><b>{page.destroy ? 'This removes every resource in the state.' : 'This plan destroys or replaces resources.'}</b> Check them in the graph before you deploy.</p> : null}
		<div className="dp-grid">
			<section className="dp-card dp-graph-card" aria-label="Changed resources">
				<div className="dp-card-head">
					<h2>Changed resources <span className="dp-muted">{graph ? `${graph.nodes.filter(n => n.action !== 'context').length} in view` : ''}</span></h2>
					{graph ? <div className="dp-controls">
						<input type="search" placeholder="Search resources" aria-label="Search resources" value={query} onChange={e => setQuery(e.target.value)} />
						<select aria-label="Filter by action" value={filter} onChange={e => setFilter(e.target.value)}>
							<option value="all">All changes</option><option value="create">Create</option><option value="update">Update</option><option value="replace">Replace</option><option value="delete">Destroy</option>
						</select>
						<label className="dp-switch"><input type="checkbox" checked={page.includeContext} onChange={e => host.post({ type: 'context', value: e.target.checked })} /> Connected</label>
					</div> : null}
				</div>
				<div className="dp-graph" role="group" aria-label="Changed resources graph" style={graph ? { height: graphHeight(graph.nodes) } : undefined}>
					{graph ? <ReactFlowProvider><Graph page={page} selected={selected} onSelect={setSelected} query={query} filter={filter} /></ReactFlowProvider>
						: <div className="dp-empty">{page.phase === 'planning' ? 'Planning with refresh and state locking…' : 'No plan yet. Plan a deployment to see what would change.'}</div>}
				</div>
				<p className="dp-caption dp-muted">{offGraph ? `${offGraph} change${offGraph === 1 ? ' is' : 's are'} not on the canvas and listed below. ` : ''}Only changed resources and their direct connections are drawn. The full topology stays in the canvas.</p>
			</section>
			<div className="dp-side">
				<Detail page={page} node={node} operation={operation} />
				<Activity events={page.activity} />
			</div>
		</div>
		{graph ? <section className="dp-card dp-ops" aria-label="Operations">
			<div className="dp-card-head"><h2>{live ? 'Resource progress' : 'Planned operations'} <span className="dp-muted">{operations.length} of {graph.operations.length}</span></h2></div>
			<table>
				<thead><tr><th scope="col">Resource</th><th scope="col">Action</th><th scope="col">{live ? 'Status' : 'On canvas'}</th></tr></thead>
				<tbody>
					{operations.map(op => {
						const id = graph.nodes.find(n => n.address === op.address)?.id ?? op.address;
						return <tr key={op.address} className={selected === id ? 'is-selected' : ''} onClick={() => setSelected(id)}>
							<td><button type="button" className="dp-row-button" onClick={() => setSelected(id)}><code>{op.address}</code></button></td>
							<td><span className={'dp-pill tone-' + op.action}>{ACTION_LABEL[op.action]}</span></td>
							<td>{live ? <span className={'dp-pill tone-' + toneOf(op)}>{STATUS_LABEL[op.status]}</span> : <span className="dp-muted">{op.inGraph ? 'Yes' : 'No'}</span>}</td>
						</tr>;
					})}
					{!operations.length ? <tr><td colSpan={3} className="dp-muted">No operations match.</td></tr> : null}
				</tbody>
			</table>
		</section> : null}
		<footer className="dp-footer">
			<span className="dp-muted">{page.phase === 'planned' && minutes !== undefined ? `Plan valid for about ${minutes} min. Deploy applies exactly this plan.` : page.phase === 'running' ? 'Keep this window open. Cancelling does not roll back changes already applied.' : 'Plans use refresh and state locking. Nothing changes until you confirm.'}</span>
			<span className="dp-actions">
				<button type="button" className="dp-secondary" onClick={() => act('log')}>Open log</button>
				{page.phase === 'planned' ? <button type="button" className="dp-secondary" onClick={() => act('discard')}>Discard plan</button> : null}
				<button type="button" className="dp-secondary" disabled={busy} onClick={() => act('plan')}>{graph ? 'Plan again' : 'Plan deployment'}</button>
				{page.phase === 'planned' ? <button type="button" className={destructive ? 'dp-danger' : 'dp-primary'} disabled={!page.canApprove} onClick={() => act('confirm')}>{page.destroy ? 'Destroy…' : 'Approve and deploy…'}</button> : null}
			</span>
		</footer>
	</div>;
}
