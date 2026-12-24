/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Deployment Centre model: turns the host's deployment view (plan changes, engine-reported resource
 * operations and events) plus the architecture's own dependencies into graph nodes, stage rows and
 * counts. Every state comes from something the engine or the host reported; a resource the engine
 * never reported on is `pending` while the apply runs and `notStarted` or `unknown` after it ends.
 */
import type { Architecture } from './model.ts';
import { resourceAddress, visualAncestors } from './resourceHierarchy.ts';
import { layoutPairs } from './autoLayout.ts';
import { inferLayerFromType, type InfrastructureLayer } from './providerKnowledge.ts';
import { layerLabels } from './technicalGraph.ts';
import type { HostDeploymentDiagnostic, HostDeploymentStage, HostDeploymentView } from './webviewBridge.ts';

export type ResourceState = 'planned' | 'pending' | 'creating' | 'updating' | 'replacing' | 'destroying' | 'reading' | 'completed' | 'failed' | 'notStarted' | 'unknown' | 'unchanged';
export type PlannedAction = 'create' | 'update' | 'replace' | 'delete' | 'read' | 'import' | 'noOp' | 'context';

/** Where Terraform deploys a resource: a module call, a containing scope (resource group, network) or the root module. */
export interface DeploymentScope { readonly id: string; readonly label: string; readonly kind: 'module' | 'container' | 'root' }

export interface DeploymentNode {
	/** The Terraform address, stable for the whole deployment. */
	readonly id: string;
	readonly scope: DeploymentScope;
	readonly category: InfrastructureLayer;
	readonly name: string;
	readonly type: string;
	/** The Studio resource this address belongs to, when the architecture has it. */
	readonly resourceId?: string;
	readonly action: PlannedAction;
	readonly state: ResourceState;
	readonly startedAt?: string;
	readonly finishedAt?: string;
	readonly elapsedSeconds?: number;
	readonly dependsOn: readonly string[];
	/** Dependencies not yet complete, for a pending resource. */
	readonly waitingOn: readonly string[];
	readonly diagnostics: readonly HostDeploymentDiagnostic[];
	readonly column: number;
	readonly row: number;
}

export interface DeploymentEdge { readonly id: string; readonly source: string; readonly target: string }

export type StageStatus = 'notStarted' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled' | 'skipped' | 'unknown';
export interface DeploymentStageRow { readonly id: 'plan' | 'approve' | 'apply' | 'verify'; readonly label: string; readonly status: StageStatus; readonly started?: number; readonly finished?: number; readonly note: string }

export interface DeploymentCounts {
	readonly create: number; readonly update: number; readonly replace: number; readonly delete: number; readonly unchanged: number;
	readonly completed: number; readonly running: number; readonly failed: number; readonly pending: number; readonly total: number;
}

export interface DeploymentModel {
	readonly nodes: readonly DeploymentNode[];
	readonly edges: readonly DeploymentEdge[];
	readonly counts: DeploymentCounts;
	readonly stages: readonly DeploymentStageRow[];
	readonly columns: number;
	readonly rows: number;
}

const activeState: Record<string, ResourceState> = { create: 'creating', update: 'updating', replace: 'replacing', delete: 'destroying', read: 'reading' };
const terminal: ReadonlySet<HostDeploymentStage> = new Set(['succeeded', 'failed', 'interrupted', 'lost']);

/** `module.a.azurerm_x.y["k"]` → `azurerm_x.y`; the Studio addresses root resources without instance keys. */
export function baseAddress(address: string): string {
	const parts = address.replace(/\[[^\]]*\]$/, '').split('.');
	return parts.slice(-2).join('.');
}

function stateFor(view: HostDeploymentView, action: PlannedAction, reported: { status: string; action: string } | undefined): ResourceState {
	if (action === 'context') { return 'unchanged'; }
	if (reported) {
		// Still "running" when the engine stopped: it never said how that operation ended.
		if (reported.status === 'running' && terminal.has(view.stage)) { return 'unknown'; }
		return reported.status === 'complete' ? 'completed' : reported.status === 'errored' ? 'failed' : activeState[reported.action] ?? activeState[action] ?? 'unknown';
	}
	if (view.stage === 'applying') { return 'pending'; }
	if (view.stage === 'succeeded') { return action === 'noOp' || action === 'read' ? 'unchanged' : 'unknown'; }
	if (terminal.has(view.stage)) { return view.stage === 'failed' ? 'notStarted' : 'unknown'; }
	return 'planned';
}

/** Columns by dependency depth (what a resource uses sits to its left), rows ordered by their inputs. */
function layer(ids: readonly string[], edges: readonly DeploymentEdge[], context: ReadonlySet<string>): Map<string, { column: number; row: number }> {
	const incoming = new Map<string, string[]>(ids.map(id => [id, []]));
	for (const edge of edges) { incoming.get(edge.target)?.push(edge.source); }
	const column = new Map<string, number>(ids.map(id => [id, 0]));
	// Longest path, capped so a dependency cycle cannot loop forever.
	for (let pass = 0; pass < ids.length; pass++) {
		let changed = false;
		for (const edge of edges) {
			const next = (column.get(edge.source) ?? 0) + 1;
			if (next > (column.get(edge.target) ?? 0) && next < ids.length) { column.set(edge.target, next); changed = true; }
		}
		if (!changed) { break; }
	}
	// Columns are the order Terraform can start work in. An unchanged context resource is not
	// deployed, so it sits just before the first changed resource that uses it.
	for (const id of ids) {
		if (!context.has(id) || (incoming.get(id) ?? []).length) { continue; }
		const users = edges.filter(edge => edge.source === id).map(edge => column.get(edge.target) ?? 0);
		if (users.length) { column.set(id, Math.max(0, Math.min(...users) - 1)); }
	}
	const byColumn = new Map<number, string[]>();
	for (const id of ids) { const at = column.get(id) ?? 0; byColumn.set(at, [...(byColumn.get(at) ?? []), id]); }
	const placed = new Map<string, { column: number; row: number }>();
	for (const at of [...byColumn.keys()].sort((a, b) => a - b)) {
		const members = byColumn.get(at)!;
		const weight = (id: string) => {
			const rows = (incoming.get(id) ?? []).map(source => placed.get(source)?.row).filter((row): row is number => row !== undefined);
			return rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : Number.MAX_SAFE_INTEGER;
		};
		members.sort((a, b) => weight(a) - weight(b) || a.localeCompare(b));
		members.forEach((id, row) => placed.set(id, { column: at, row }));
	}
	return placed;
}

function stagesFor(view: HostDeploymentView): DeploymentStageRow[] {
	const { stage, times } = view;
	const skippedAfterPlan = stage === 'planFailed' || stage === 'noChanges';
	const plan: DeploymentStageRow = {
		id: 'plan', label: 'Plan',
		status: stage === 'planning' ? 'running' : stage === 'planFailed' ? 'failed' : 'done',
		started: times.planStarted, finished: times.planFinished,
		note: stage === 'planning' ? 'Initialising and planning' : stage === 'planFailed' ? 'Plan failed' : stage === 'noChanges' ? 'No changes' : `${view.changes.filter(change => change.actionKind !== 'noOp' && change.actionKind !== 'read').length} changes`,
	};
	const approve: DeploymentStageRow = {
		id: 'approve', label: 'Approve',
		status: skippedAfterPlan ? 'skipped' : stage === 'planning' ? 'notStarted' : stage === 'awaitingApproval' ? 'waiting' : stage === 'cancelled' ? 'cancelled' : stage === 'planExpired' ? 'failed' : 'done',
		...(times.planFinished && !skippedAfterPlan && stage !== 'planning' ? { started: times.planFinished } : {}),
		...(times.applyStarted ? { finished: times.applyStarted } : stage === 'cancelled' || stage === 'planExpired' ? { finished: times.finished } : {}),
		note: stage === 'awaitingApproval' ? 'Confirm in the CloudForge dialog' : stage === 'cancelled' ? 'Cancelled, nothing changed' : stage === 'planExpired' ? 'Plan no longer valid, nothing changed' : skippedAfterPlan ? 'Not needed' : stage === 'planning' ? 'After the plan' : 'Confirmed',
	};
	const applyStatus: StageStatus = !times.applyStarted ? (skippedAfterPlan || stage === 'cancelled' || stage === 'planExpired' ? 'skipped' : 'notStarted')
		: stage === 'applying' ? 'running' : stage === 'succeeded' ? 'done' : stage === 'failed' ? 'failed' : 'unknown';
	const apply: DeploymentStageRow = {
		id: 'apply', label: view.destroy ? 'Destroy' : 'Apply', status: applyStatus,
		...(times.applyStarted ? { started: times.applyStarted } : {}),
		...(times.applyStarted && times.finished ? { finished: times.finished } : {}),
		note: applyStatus === 'unknown' ? (stage === 'lost' ? 'Lost contact, outcome unknown' : 'Interrupted, outcome unknown') : applyStatus === 'failed' ? 'Failed, some resources may have changed' : applyStatus === 'done' ? 'Engine reported success' : applyStatus === 'running' ? 'Engine running' : applyStatus === 'skipped' ? 'Not run' : 'After approval',
	};
	const verify: DeploymentStageRow = { id: 'verify', label: 'Verify', status: 'skipped', note: 'Not run by CloudForge yet' };
	return [plan, approve, apply, verify];
}

export function buildDeploymentModel(view: HostDeploymentView, architecture: Architecture | undefined): DeploymentModel {
	const byBase = new Map<string, string>();
	const dependsOnBase = new Map<string, string[]>();
	if (architecture) {
		const addressOf = new Map(architecture.resources.map(resource => [resource.id, resourceAddress(resource)]));
		for (const [id, address] of addressOf) { byBase.set(address, id); }
		for (const [used, user] of layoutPairs(architecture)) {
			const usedAddress = addressOf.get(used); const userAddress = addressOf.get(user);
			if (usedAddress && userAddress) { dependsOnBase.set(userAddress, [...(dependsOnBase.get(userAddress) ?? []), usedAddress]); }
		}
	}
	const reported = new Map((view.progress?.resources ?? []).map(resource => [resource.address, resource]));
	const planned = new Map<string, PlannedAction>(view.changes.map(change => [change.address, change.actionKind]));
	for (const resource of reported.values()) { if (!planned.has(resource.address)) { planned.set(resource.address, (resource.action === 'delete' || resource.action === 'create' || resource.action === 'update' || resource.action === 'replace' || resource.action === 'read') ? resource.action : 'update'); } }
	// Unchanged resources stay out unless a changed one depends on them (one level of context).
	const changed = [...planned].filter(([, action]) => action !== 'noOp').map(([address]) => address);
	const byBaseAddress = new Map<string, string[]>();
	for (const address of planned.keys()) { const base = baseAddress(address); byBaseAddress.set(base, [...(byBaseAddress.get(base) ?? []), address]); }
	const included = new Map<string, PlannedAction>(changed.map(address => [address, planned.get(address)!]));
	const dependsOn = new Map<string, string[]>();
	for (const address of changed) {
		const deps: string[] = [];
		for (const base of dependsOnBase.get(baseAddress(address)) ?? []) {
			const instances = byBaseAddress.get(base) ?? [base];
			for (const instance of instances) {
				if (!included.has(instance)) { included.set(instance, planned.get(instance) === 'noOp' || !planned.has(instance) ? 'context' : planned.get(instance)!); }
				deps.push(instance);
			}
		}
		dependsOn.set(address, deps);
	}
	const ids = [...included.keys()];
	const edges: DeploymentEdge[] = [];
	for (const [target, sources] of dependsOn) { for (const source of sources) { if (source !== target) { edges.push({ id: source + '->' + target, source, target }); } } }
	const placed = layer(ids, edges, new Set(ids.filter(id => included.get(id) === 'context')));
	const resources = new Map((architecture?.resources ?? []).map(resource => [resource.id, resource]));
	const scopeOf = (address: string, resourceId: string | undefined): DeploymentScope => {
		const modules = /^((?:module\.[^.]+\.)+)/.exec(address)?.[1];
		if (modules) { const path = modules.slice(0, -1); return { id: 'module:' + path, label: path, kind: 'module' }; }
		const resource = resourceId ? resources.get(resourceId) : undefined;
		if (architecture && resource) {
			const outer = visualAncestors(architecture, resource).at(-1);
			const scope = outer ?? (architecture.resources.some(other => other.id !== resource.id && visualAncestors(architecture, other).includes(resource)) ? resource : undefined);
			if (scope) { return { id: 'container:' + scope.id, label: resourceAddress(scope), kind: 'container' }; }
		}
		return { id: 'root', label: 'Root module', kind: 'root' };
	};
	const diagnostics = [...view.planDiagnostics, ...(view.progress?.diagnostics ?? [])];
	const states = new Map(ids.map(id => [id, stateFor(view, included.get(id)!, reported.get(id))]));
	const nodes = ids.map((id): DeploymentNode => {
		const report = reported.get(id);
		const state = states.get(id)!;
		const deps = dependsOn.get(id) ?? [];
		const [type = id, name = id] = baseAddress(id).split('.');
		const resourceId = byBase.get(baseAddress(id));
		return {
			id, scope: scopeOf(id, resourceId), category: inferLayerFromType(type),
			name: id.endsWith(']') ? name + id.slice(id.lastIndexOf('[')) : name, type, ...(resourceId ? { resourceId } : {}),
			action: included.get(id)!, state,
			...(report?.startedAt ? { startedAt: report.startedAt } : {}),
			...(report?.finishedAt ? { finishedAt: report.finishedAt } : {}),
			...(report?.elapsedSeconds !== undefined ? { elapsedSeconds: report.elapsedSeconds } : {}),
			dependsOn: deps,
			waitingOn: state === 'pending' ? deps.filter(dep => { const depState = states.get(dep); return depState !== 'completed' && depState !== 'unchanged'; }) : [],
			diagnostics: diagnostics.filter(diagnostic => diagnostic.address === id),
			column: placed.get(id)?.column ?? 0,
			row: placed.get(id)?.row ?? 0,
		};
	});
	const changedNodes = nodes.filter(node => node.action !== 'context' && node.action !== 'noOp' && node.action !== 'read');
	const count = (action: PlannedAction) => view.changes.filter(change => change.actionKind === action).length;
	const counts: DeploymentCounts = {
		create: count('create'), update: count('update'), replace: count('replace'), delete: count('delete'),
		unchanged: nodes.filter(node => node.state === 'unchanged').length,
		completed: changedNodes.filter(node => node.state === 'completed').length,
		running: changedNodes.filter(node => activeState[node.action] === node.state).length,
		failed: changedNodes.filter(node => node.state === 'failed').length,
		pending: changedNodes.filter(node => node.state === 'pending' || node.state === 'planned').length,
		total: changedNodes.length,
	};
	return {
		nodes, edges, counts, stages: stagesFor(view),
		columns: Math.max(0, ...nodes.map(node => node.column + 1)),
		rows: Math.max(0, ...[...new Set(nodes.map(node => node.column))].map(column => nodes.filter(node => node.column === column).length)),
	};
}

/** Present tense while running, past tense when done, for the log and the inspector. */
export function actionVerb(action: string, done: boolean): string {
	const verbs: Record<string, [string, string]> = { create: ['Creating', 'Created'], update: ['Updating', 'Updated'], replace: ['Replacing', 'Replaced'], delete: ['Destroying', 'Destroyed'], read: ['Reading', 'Read'] };
	return (verbs[action] ?? ['Changing', 'Changed'])[done ? 1 : 0];
}

export const stateLabels: Record<ResourceState, string> = {
	planned: 'Planned', pending: 'Pending', creating: 'Creating', updating: 'Updating', replacing: 'Replacing', destroying: 'Destroying', reading: 'Reading',
	completed: 'Completed', failed: 'Failed', notStarted: 'Not started', unknown: 'Unknown', unchanged: 'Unchanged',
};

/** `135` → `2m 15s`. */
export function formatSeconds(seconds: number): string {
	const whole = Math.max(0, Math.round(seconds));
	const hours = Math.floor(whole / 3600); const minutes = Math.floor((whole % 3600) / 60); const rest = whole % 60;
	return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${rest}s` : `${rest}s`;
}

export type GroupBy = 'scope' | 'service' | 'none';

/** Card and grid sizes for the banded layout, shared with the component. */
export const deploymentGrid = { nodeWidth: 150, nodeHeight: 116, column: 172, stepGap: 72, row: 124, maxRows: 2, bandHeader: 46, bandPadding: 14, collapsedHeight: 58, bandGap: 18, gutter: 28 };

export interface StatusTally { readonly total: number; readonly completed: number; readonly running: number; readonly failed: number; readonly pending: number; readonly unchanged: number; readonly unknown: number }
export interface DeploymentBand { readonly id: string; readonly label: string; readonly kind: DeploymentScope['kind'] | 'service' | 'all'; readonly y: number; readonly height: number; readonly collapsed: boolean; readonly memberIds: readonly string[]; readonly tally: StatusTally }
export interface DeploymentWave { readonly index: number; readonly x: number; readonly width: number; readonly operations: number }
export interface DeploymentArrangement {
	readonly positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
	readonly bands: readonly DeploymentBand[];
	readonly waves: readonly DeploymentWave[];
	/** Resource id → band id, for resources inside a collapsed band. */
	readonly hiddenIn: ReadonlyMap<string, string>;
	readonly width: number;
}

export function tally(nodes: readonly DeploymentNode[]): StatusTally {
	const count = (test: (node: DeploymentNode) => boolean) => nodes.filter(test).length;
	return {
		total: count(node => node.action !== 'context'), completed: count(node => node.state === 'completed'), running: count(node => Object.values(activeState).includes(node.state)),
		failed: count(node => node.state === 'failed'), pending: count(node => node.state === 'pending' || node.state === 'planned' || node.state === 'notStarted'),
		unchanged: count(node => node.state === 'unchanged'), unknown: count(node => node.state === 'unknown'),
	};
}

/**
 * Lays the graph out as horizontal bands (one per scope or service, or one for everything) over
 * shared columns: column N holds what Terraform can start once everything to its left that it
 * depends on is done. Positions depend only on membership, never on state.
 */
export function arrangeDeployment(model: DeploymentModel, groupBy: GroupBy, collapsed: ReadonlySet<string>): DeploymentArrangement {
	const grid = deploymentGrid;
	const groups = new Map<string, { label: string; kind: DeploymentBand['kind']; members: DeploymentNode[] }>();
	for (const node of model.nodes) {
		const key = groupBy === 'scope' ? node.scope.id : groupBy === 'service' ? 'service:' + node.category : 'all';
		const label = groupBy === 'scope' ? node.scope.label : groupBy === 'service' ? layerLabels[node.category] : 'All changes';
		const kind: DeploymentBand['kind'] = groupBy === 'scope' ? node.scope.kind : groupBy === 'service' ? 'service' : 'all';
		const group = groups.get(key) ?? { label, kind, members: [] };
		group.members.push(node);
		groups.set(key, group);
	}
	const ordered = [...groups].sort(([a, left], [b, right]) => (a === 'root' ? 1 : 0) - (b === 'root' ? 1 : 0)
		|| Math.min(...left.members.map(node => node.column)) - Math.min(...right.members.map(node => node.column)) || left.label.localeCompare(right.label));
	// Parallel operations in one step wrap into extra lanes inside that step, so a busy step grows
	// sideways like the rest of the flow instead of making the graph tall and narrow.
	const plan = ordered.map(([id, group]) => {
		const byColumn = new Map<number, DeploymentNode[]>();
		for (const node of group.members) { byColumn.set(node.column, [...(byColumn.get(node.column) ?? []), node]); }
		for (const column of byColumn.values()) { column.sort((a, b) => a.row - b.row || a.id.localeCompare(b.id)); }
		const rows = Math.min(grid.maxRows, Math.max(1, ...[...byColumn.values()].map(column => column.length)));
		return { id, group, byColumn, rows };
	});
	const lanes = Array.from({ length: model.columns }, (_, column) => Math.max(1, ...plan.map(band => Math.ceil((band.byColumn.get(column)?.length ?? 0) / band.rows))));
	const columnX: number[] = [];
	lanes.reduce((x, count, column) => { columnX[column] = x; return x + count * grid.column + grid.stepGap; }, 0);
	const positions = new Map<string, { x: number; y: number }>();
	const hiddenIn = new Map<string, string>();
	const bands: DeploymentBand[] = [];
	const header = groupBy === 'none' ? 0 : grid.bandHeader;
	let y = 0;
	for (const { id, group, byColumn, rows } of plan) {
		const isCollapsed = groupBy !== 'none' && collapsed.has(id);
		for (const [column, members] of byColumn) {
			members.forEach((node, index) => {
				positions.set(node.id, { x: columnX[column] + Math.floor(index / rows) * grid.column, y: y + header + grid.bandPadding + (index % rows) * grid.row });
				if (isCollapsed) { hiddenIn.set(node.id, id); }
			});
		}
		const height = isCollapsed ? grid.collapsedHeight : header + grid.bandPadding * 2 + (rows - 1) * grid.row + grid.nodeHeight;
		bands.push({ id, label: group.label, kind: group.kind, y, height, collapsed: isCollapsed, memberIds: group.members.map(node => node.id), tally: tally(group.members) });
		y += height + grid.bandGap;
	}
	const waves = lanes.map((count, index) => ({ index, x: columnX[index], width: count * grid.column - (grid.column - grid.nodeWidth), operations: model.nodes.filter(node => node.column === index && node.action !== 'context').length }));
	const last = waves.at(-1);
	return { positions, bands, waves, hiddenIn, width: last ? last.x + last.width : grid.nodeWidth };
}

/** `azurerm_linux_web_app` → `linux web app`, for the line under a resource name. */
export function friendlyType(type: string): string {
	return type.replace(/^(azurerm|azuread|azapi|aws|awscc|google|google-beta|kubernetes|helm)_/, '').replace(/_/g, ' ');
}
