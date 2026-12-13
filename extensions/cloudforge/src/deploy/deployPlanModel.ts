/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Plan graph for the Deployment Center (design: 1 Dec 2026 mockup v5, project files
 * deployment-center/mockups). Shows only the resources the plan changes plus their immediate
 * neighbours from the architecture graph, laid out dependencies-first, with each resource's live
 * status while the plan applies, and the Plan → Approve → Apply → Verify steps.
 *
 * Pure functions: the host builds this view model and the React Flow page only draws it, so the
 * same code is tested here. Nothing in it is sent anywhere; values from the plan are addresses and
 * action kinds only (the service never returns attribute values for review).
 */

import type { DeploymentActionKind, DeploymentProgress, PreparedDeployment } from './deployment.ts';
import { ACTION_LABEL, type DeploymentPhase, type RunRecord } from './deploymentCenterModel.ts';

export type StepState = 'done' | 'current' | 'failed' | 'todo';

export interface DeployStep {
	readonly id: 'plan' | 'approve' | 'apply' | 'verify';
	readonly label: string;
	readonly state: StepState;
	readonly detail?: string;
}

/** Where a run is: Plan ready → Approved → Apply → Verify (the result the engine reported). */
export function deploySteps(phase: DeploymentPhase, progress?: DeploymentProgress, finished?: RunRecord): DeployStep[] {
	const step = (id: DeployStep['id'], label: string, state: StepState, detail?: string): DeployStep => ({ id, label, state, ...(detail ? { detail } : {}) });
	switch (phase) {
		case 'idle':
			return [step('plan', 'Plan', 'todo'), step('approve', 'Approve', 'todo'), step('apply', 'Apply', 'todo'), step('verify', 'Verify', 'todo')];
		case 'planning':
			return [step('plan', 'Plan', 'current', 'Planning with refresh and locking'), step('approve', 'Approve', 'todo'), step('apply', 'Apply', 'todo'), step('verify', 'Verify', 'todo')];
		case 'planned':
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approve', 'current', 'Review the changes, then Deploy'), step('apply', 'Apply', 'todo'), step('verify', 'Verify', 'todo')];
		case 'confirming':
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approve', 'current', 'Waiting for your confirmation'), step('apply', 'Apply', 'todo'), step('verify', 'Verify', 'todo')];
		case 'running': {
			const done = progress?.resources.filter(r => r.status === 'complete').length ?? 0;
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Apply', 'current', `${done} done`), step('verify', 'Verify', 'todo')];
		}
		case 'finished': {
			const state = finished?.state ?? progress?.state;
			if (state === 'succeeded') {
				return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Applied', 'done'), step('verify', 'Verified', 'done', 'Engine reported success')];
			}
			const detail = state === 'interrupted' ? 'Interrupted, outcome unknown' : state === 'failed' ? 'Failed' : 'Outcome unknown';
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Apply', 'failed', detail), step('verify', 'Verify', 'todo', 'Plan again to check the state')];
		}
	}
}

// ---- Graph ---------------------------------------------------------------------------------

export type NodeStatus = 'planned' | 'queued' | 'applying' | 'applied' | 'errored' | 'context';

export interface ArchitectureGraphInput {
	readonly nodes: readonly { readonly id: string; readonly kind: string; readonly resourceType: string | null; readonly name: string; readonly label: string }[];
	readonly edges: readonly { readonly fromId: string; readonly toId: string; readonly kind: string }[];
}

export interface PlanGraphNode {
	readonly id: string;
	readonly address: string;
	readonly resourceType: string;
	readonly label: string;
	readonly action: DeploymentActionKind | 'context';
	readonly status: NodeStatus;
	readonly x: number;
	readonly y: number;
	/** Addresses this resource needs first (its dependencies in view). */
	readonly dependsOn: readonly string[];
	/** Addresses that need this resource. */
	readonly neededBy: readonly string[];
}

export interface PlanGraphEdge {
	readonly id: string;
	readonly source: string;
	readonly target: string;
	/** True while the source is still being created, so the edge animates. */
	readonly active: boolean;
}

export interface PlanOperation {
	readonly address: string;
	readonly action: DeploymentActionKind;
	readonly status: NodeStatus;
	/** True when the graph could not place it (module resource, data source, or not in the canvas). */
	readonly inGraph: boolean;
}

export interface PlanGraph {
	readonly nodes: readonly PlanGraphNode[];
	readonly edges: readonly PlanGraphEdge[];
	readonly operations: readonly PlanOperation[];
}

export const COLUMN_WIDTH = 270;
export const ROW_HEIGHT = 96;
export const MAX_GRAPH_NODES = 160;

/** `module.net.azurerm_subnet.app[0]` → `azurerm_subnet.app`; data sources are not graph nodes. */
export function resourceKey(address: string): string | undefined {
	const parts = address.replace(/\[[^\]]*\]/g, '').split('.');
	if (parts.length < 2 || parts.includes('data')) { return undefined; }
	return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
}

function statusFor(address: string, action: DeploymentActionKind, phase: DeploymentPhase, progress?: DeploymentProgress): NodeStatus {
	const reported = progress?.resources.find(r => r.address === address);
	if (reported) {
		return reported.status === 'complete' ? 'applied' : reported.status === 'errored' ? 'errored' : 'applying';
	}
	if (phase === 'running' || (phase === 'finished' && progress)) { return action === 'noOp' || action === 'read' ? 'applied' : 'queued'; }
	return 'planned';
}

/**
 * Builds the focused graph: changed resources, plus (with `includeContext`) the resources they
 * connect to directly. Edges point from a dependency to the resource that needs it. Layout is a
 * longest-path layering, left to right, rows sorted risk-first then by address, so the picture is
 * stable between refreshes.
 */
export function buildPlanGraph(plan: PreparedDeployment, graph: ArchitectureGraphInput | undefined, options: { includeContext: boolean; phase: DeploymentPhase; progress?: DeploymentProgress }): PlanGraph {
	const changes = plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read');
	// Graph nodes by `type.name`.
	const byKey = new Map<string, ArchitectureGraphInput['nodes'][number]>();
	for (const node of graph?.nodes ?? []) {
		if (node.resourceType && node.kind !== 'data' && !byKey.has(`${node.resourceType}.${node.name}`)) {
			byKey.set(`${node.resourceType}.${node.name}`, node);
		}
	}
	// Dependency edges between graph node ids: dependency → dependent.
	const deps: { from: string; to: string }[] = [];
	for (const edge of graph?.edges ?? []) {
		const kind = edge.kind.toLowerCase();
		const reference = kind === 'reference' || kind === 'explicit' || kind === 'depends_on' || kind === 'dependson';
		if (edge.fromId === edge.toId) { continue; }
		deps.push(reference ? { from: edge.toId, to: edge.fromId } : { from: edge.fromId, to: edge.toId });
	}

	const included = new Map<string, { address: string; resourceType: string; label: string; action: DeploymentActionKind | 'context' }>();
	const operations: PlanOperation[] = [];
	for (const change of changes) {
		const key = resourceKey(change.address);
		const node = key ? byKey.get(key) : undefined;
		const canPlace = !!node && (included.has(node.id) || included.size < MAX_GRAPH_NODES);
		if (node && canPlace && !included.has(node.id)) {
			included.set(node.id, { address: change.address, resourceType: node.resourceType ?? '', label: node.label || node.name, action: change.actionKind });
		}
		operations.push({ address: change.address, action: change.actionKind, status: statusFor(change.address, change.actionKind, options.phase, options.progress), inGraph: canPlace });
	}
	if (options.includeContext) {
		const changedIds = new Set(included.keys());
		for (const { from, to } of deps) {
			for (const [mine, other] of [[from, to], [to, from]] as const) {
				if (changedIds.has(mine) && !included.has(other) && included.size < MAX_GRAPH_NODES) {
					const node = graph!.nodes.find(n => n.id === other);
					if (node?.resourceType) {
						included.set(other, { address: `${node.resourceType}.${node.name}`, resourceType: node.resourceType, label: node.label || node.name, action: 'context' });
					}
				}
			}
		}
	}

	const inView = deps.filter(d => included.has(d.from) && included.has(d.to));
	const seen = new Set<string>();
	const edgesInView = inView.filter(d => { const k = `${d.from}>${d.to}`; if (seen.has(k)) { return false; } seen.add(k); return true; });

	// Longest-path layers with a pass limit, so a cycle cannot loop forever.
	const layer = new Map<string, number>([...included.keys()].map(id => [id, 0]));
	for (let pass = 0; pass < included.size; pass++) {
		let changed = false;
		for (const { from, to } of edgesInView) {
			const next = (layer.get(from) ?? 0) + 1;
			if (next > (layer.get(to) ?? 0) && next < included.size) { layer.set(to, next); changed = true; }
		}
		if (!changed) { break; }
	}
	const rank: Record<string, number> = { delete: 0, replace: 1, create: 2, update: 3, context: 4 };
	const columns = new Map<number, string[]>();
	for (const id of included.keys()) {
		const l = layer.get(id) ?? 0;
		columns.set(l, [...(columns.get(l) ?? []), id]);
	}
	const position = new Map<string, { x: number; y: number }>();
	const tallest = Math.max(1, ...[...columns.values()].map(c => c.length));
	for (const [l, ids] of columns) {
		ids.sort((a, b) => (rank[included.get(a)!.action] - rank[included.get(b)!.action]) || included.get(a)!.address.localeCompare(included.get(b)!.address));
		const offset = ((tallest - ids.length) * ROW_HEIGHT) / 2;
		ids.forEach((id, row) => position.set(id, { x: l * COLUMN_WIDTH, y: offset + row * ROW_HEIGHT }));
	}

	const addressOf = (id: string) => included.get(id)!.address;
	const nodes: PlanGraphNode[] = [...included.entries()].map(([id, item]) => ({
		id,
		address: item.address,
		resourceType: item.resourceType,
		label: item.label,
		action: item.action,
		status: item.action === 'context' ? 'context' : statusFor(item.address, item.action, options.phase, options.progress),
		...position.get(id)!,
		dependsOn: edgesInView.filter(d => d.to === id).map(d => addressOf(d.from)).sort(),
		neededBy: edgesInView.filter(d => d.from === id).map(d => addressOf(d.to)).sort(),
	}));
	const statusById = new Map(nodes.map(n => [n.id, n.status]));
	const edges: PlanGraphEdge[] = edgesInView.map(d => ({ id: `${d.from}>${d.to}`, source: d.from, target: d.to, active: statusById.get(d.from) === 'applying' }));
	return { nodes, edges, operations };
}

/** What the change does, in words, for the detail panel. */
export function describeChange(action: DeploymentActionKind | 'context'): { prior: string; result: string } {
	switch (action) {
		case 'create': return { prior: 'Not present', result: 'New resource' };
		case 'update': return { prior: 'Exists', result: 'Changed in place' };
		case 'replace': return { prior: 'Exists', result: 'Destroyed, then created again' };
		case 'delete': return { prior: 'Exists', result: 'Destroyed' };
		case 'read': return { prior: 'Exists', result: 'Read only' };
		case 'noOp': return { prior: 'Exists', result: 'No change' };
		default: return { prior: 'Unchanged', result: 'Shown for context' };
	}
}

export const NODE_STATUS_LABEL: Readonly<Record<NodeStatus, string>> = {
	planned: 'Planned', queued: 'Queued', applying: 'Applying', applied: 'Done', errored: 'Failed', context: 'Context',
};

export { ACTION_LABEL };

// ---- Tiles and activity --------------------------------------------------------------------

export interface PlanTile {
	readonly id: string;
	readonly label: string;
	readonly value: number;
	readonly tone: 'create' | 'update' | 'replace' | 'delete' | 'running' | 'done' | 'error' | 'neutral';
	readonly hint?: string;
}

/** Headline numbers: the plan's changes while reviewing, live operation counts while applying. */
export function planTiles(plan: PreparedDeployment, phase: DeploymentPhase, operations: readonly PlanOperation[]): PlanTile[] {
	if (phase === 'running' || phase === 'finished') {
		const count = (status: NodeStatus) => operations.filter(op => op.status === status).length;
		return [
			{ id: 'applied', label: 'Done', value: count('applied'), tone: 'done', hint: `of ${operations.length} operations` },
			{ id: 'applying', label: 'In progress', value: count('applying'), tone: 'running' },
			{ id: 'queued', label: 'Queued', value: count('queued'), tone: 'neutral', hint: phase === 'finished' ? 'not reported by the engine' : 'start when their dependencies finish' },
			{ id: 'errored', label: 'Failed', value: count('errored'), tone: count('errored') ? 'error' : 'neutral' },
		];
	}
	return [
		{ id: 'create', label: 'To create', value: plan.summary.create, tone: 'create' },
		{ id: 'update', label: 'To update', value: plan.summary.update, tone: 'update', hint: 'changed in place' },
		{ id: 'replace', label: 'To replace', value: plan.summary.replace, tone: 'replace', hint: 'destroyed, then created' },
		{ id: 'delete', label: 'To destroy', value: plan.summary.delete, tone: 'delete' },
	];
}

export interface ActivityEvent {
	readonly id: string;
	readonly title: string;
	readonly detail?: string;
	readonly state: 'done' | 'current' | 'failed';
	readonly at?: number;
}

/**
 * Run activity, newest last: plan ready, approval, each resource the engine reported, and the
 * result. Only events the service reported; no made-up percentages or time estimates.
 */
export function runActivity(input: { phase: DeploymentPhase; preparedAt?: number; startedAt?: number; progress?: DeploymentProgress; finished?: RunRecord; engine?: string }): ActivityEvent[] {
	const events: ActivityEvent[] = [];
	if (input.phase === 'planning') {
		events.push({ id: 'planning', title: 'Planning', detail: 'Refresh and state locking are on', state: 'current' });
		return events;
	}
	if (input.preparedAt !== undefined) {
		events.push({ id: 'plan', title: 'Plan ready', detail: input.engine, state: 'done', at: input.preparedAt });
	}
	if (input.phase === 'planned') {
		events.push({ id: 'review', title: 'Waiting for review', detail: 'Deploy asks you to confirm in a dialog that names the account', state: 'current' });
	} else if (input.phase === 'confirming') {
		events.push({ id: 'confirm', title: 'Waiting for your confirmation', state: 'current' });
	}
	if (input.phase === 'running' || input.phase === 'finished') {
		events.push({ id: 'approved', title: 'Approved, apply started', detail: 'Applies exactly the reviewed plan', state: 'done', ...(input.startedAt !== undefined ? { at: input.startedAt } : {}) });
		for (const resource of input.progress?.resources ?? []) {
			events.push({
				id: `r:${resource.address}`,
				title: resource.status === 'complete' ? `${verbFor(resource.action, true)} ${resource.address}` : resource.status === 'errored' ? `Failed: ${resource.address}` : `${verbFor(resource.action, false)} ${resource.address}`,
				state: resource.status === 'complete' ? 'done' : resource.status === 'errored' ? 'failed' : 'current',
			});
		}
	}
	if (input.phase === 'finished') {
		const state = input.finished?.state ?? input.progress?.state;
		events.push(state === 'succeeded'
			? { id: 'result', title: 'Finished', detail: 'The engine reported success', state: 'done' }
			: { id: 'result', title: state === 'interrupted' ? 'Interrupted' : state === 'failed' ? 'Failed' : 'Outcome unknown', detail: 'Plan again before retrying', state: 'failed' });
	}
	return events;
}

function verbFor(action: string, done: boolean): string {
	switch (action) {
		case 'create': return done ? 'Created' : 'Creating';
		case 'update': return done ? 'Updated' : 'Updating';
		case 'replace': return done ? 'Replaced' : 'Replacing';
		case 'delete': return done ? 'Destroyed' : 'Destroying';
		default: return done ? 'Finished' : 'Working on';
	}
}

// ---- Page state ----------------------------------------------------------------------------

/** Everything the plan graph page draws; posted from the host on each change. */
export interface PlanGraphPage {
	readonly architectureName: string;
	readonly phase: DeploymentPhase;
	readonly destroy: boolean;
	readonly engine?: string;
	readonly summary?: PreparedDeployment['summary'];
	readonly steps: readonly DeployStep[];
	readonly graph?: PlanGraph;
	readonly expiresInSeconds?: number;
	readonly canApprove: boolean;
	readonly durationMs?: number;
	readonly notice?: { readonly tone: 'info' | 'warn' | 'error'; readonly text: string };
	readonly includeContext: boolean;
	readonly tiles: readonly PlanTile[];
	readonly activity: readonly ActivityEvent[];
	/** Account display names the run targets (never the signed-in user). */
	readonly target?: string;
}
