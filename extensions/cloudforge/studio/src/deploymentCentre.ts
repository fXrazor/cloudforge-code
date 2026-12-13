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
import { resourceAddress } from './resourceHierarchy.ts';
import { layoutPairs } from './autoLayout.ts';
import type { HostDeploymentDiagnostic, HostDeploymentStage, HostDeploymentView } from './webviewBridge.ts';

export type ResourceState = 'planned' | 'pending' | 'creating' | 'updating' | 'replacing' | 'destroying' | 'reading' | 'completed' | 'failed' | 'notStarted' | 'unknown' | 'unchanged';
export type PlannedAction = 'create' | 'update' | 'replace' | 'delete' | 'read' | 'noOp' | 'context';

export interface DeploymentNode {
	/** The Terraform address, stable for the whole deployment. */
	readonly id: string;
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
function layer(ids: readonly string[], edges: readonly DeploymentEdge[]): Map<string, { column: number; row: number }> {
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
	// A resource nothing depends on stays put; one only used by others moves next to its first user.
	for (const id of ids) {
		if ((incoming.get(id) ?? []).length) { continue; }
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
	const placed = layer(ids, edges);
	const diagnostics = [...view.planDiagnostics, ...(view.progress?.diagnostics ?? [])];
	const states = new Map(ids.map(id => [id, stateFor(view, included.get(id)!, reported.get(id))]));
	const nodes = ids.map((id): DeploymentNode => {
		const report = reported.get(id);
		const state = states.get(id)!;
		const deps = dependsOn.get(id) ?? [];
		const [type = id, name = id] = baseAddress(id).split('.');
		const resourceId = byBase.get(baseAddress(id));
		return {
			id, name: id.endsWith(']') ? name + id.slice(id.lastIndexOf('[')) : name, type, ...(resourceId ? { resourceId } : {}),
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
