/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Plan graph for the Deployment Center (design: 1 Dec 2026 mockup v5, project files
 * deployment-center/mockups). Shows only the resources the plan changes plus their immediate
 * neighbours from the architecture graph, laid out dependencies-first, with each resource's live
 * status while the plan applies, and the Plan → Approve → Apply → Result steps.
 *
 * Pure functions: the host builds this view model and the React Flow page only draws it, so the
 * same code is tested here. Nothing in it is sent anywhere; values from the plan are addresses and
 * action kinds only (the service never returns attribute values for review).
 */

import type { AccountRegions, Placement } from './deployPlacements.ts';
import type { DeploymentActionKind, DeploymentProgress, PreparedDeployment } from './deployment.ts';
import type { DiagnosticView, JobStatus, LogEntry, ResourceTiming, StageRow } from './deployObservability.ts';
import { ACTION_LABEL, type DeploymentPhase, type PlanCheck, type RunRecord, type RunStats } from './deploymentCenterModel.ts';

export type StepState = 'done' | 'current' | 'failed' | 'todo';

export interface DeployStep {
	readonly id: 'plan' | 'approve' | 'apply' | 'verify';
	readonly label: string;
	readonly state: StepState;
	readonly detail?: string;
}

/**
 * Where a run is: Plan ready → Approved → Apply → Result (what the engine reported). CloudForge
 * does not re-check the cloud after apply yet, so the last step is not called Verify.
 */
export function deploySteps(phase: DeploymentPhase, progress?: DeploymentProgress, finished?: RunRecord): DeployStep[] {
	const step = (id: DeployStep['id'], label: string, state: StepState, detail?: string): DeployStep => ({ id, label, state, ...(detail ? { detail } : {}) });
	switch (phase) {
		case 'idle':
			return [step('plan', 'Plan', 'todo'), step('approve', 'Approve', 'todo'), step('apply', 'Apply', 'todo'), step('verify', 'Result', 'todo')];
		case 'planning':
			return [step('plan', 'Plan', 'current', 'Planning with refresh and locking'), step('approve', 'Approve', 'todo'), step('apply', 'Apply', 'todo'), step('verify', 'Result', 'todo')];
		case 'planned':
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approve', 'current', 'Review the changes, then Deploy'), step('apply', 'Apply', 'todo'), step('verify', 'Result', 'todo')];
		case 'confirming':
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approve', 'current', 'Waiting for your confirmation'), step('apply', 'Apply', 'todo'), step('verify', 'Result', 'todo')];
		case 'running': {
			const done = progress?.resources.filter(r => r.status === 'complete').length ?? 0;
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Apply', 'current', `${done} done`), step('verify', 'Result', 'todo')];
		}
		case 'finished': {
			const state = finished?.state ?? progress?.state;
			if (state === 'succeeded') {
				return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Applied', 'done'), step('verify', 'Succeeded', 'done', 'Engine reported success')];
			}
			const detail = state === 'interrupted' ? 'Interrupted, outcome unknown' : state === 'failed' ? 'Failed' : 'Outcome unknown';
			return [step('plan', 'Plan ready', 'done'), step('approve', 'Approved', 'done'), step('apply', 'Apply', 'failed', detail), step('verify', 'Result', 'todo', 'Plan again to check the state')];
		}
	}
}

// ---- Graph ---------------------------------------------------------------------------------

export type NodeStatus = 'planned' | 'queued' | 'applying' | 'applied' | 'errored' | 'context';

export interface ArchitectureGraphInput {
	readonly nodes: readonly { readonly id: string; readonly kind: string; readonly resourceType: string | null; readonly name: string; readonly label: string }[];
	readonly edges: readonly { readonly fromId: string; readonly toId: string; readonly kind: string }[];
}

/** How far several resources behind one node are, from what the engine reported. */
export interface PlanTally {
	readonly total: number;
	readonly done: number;
	readonly running: number;
	readonly failed: number;
}

export interface PlanGraphNode {
	readonly id: string;
	/** For copies made with count or for_each: the address without its index. */
	readonly address: string;
	/** Every copy, when the node stands for more than one. */
	readonly addresses?: readonly string[];
	/** For copies and collapsed groups. */
	readonly tally?: PlanTally;
	/** Not on the canvas, so what it needs first is not known: inside a module, or taken out of the design. */
	readonly offCanvas?: 'module' | 'removed';
	readonly resourceType: string;
	readonly label: string;
	readonly action: DeploymentActionKind | 'context' | 'group';
	readonly status: NodeStatus;
	/** Module or service group key, when grouping is on. */
	readonly group?: string;
	/** For a collapsed group: how many resources it stands for, and their actions. */
	readonly members?: number;
	readonly memberActions?: Readonly<Partial<Record<DeploymentActionKind, number>>>;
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
	/** False when the graph has no room for it, or there is no architecture to draw. */
	readonly inGraph: boolean;
	/** The graph node it belongs to. */
	readonly node?: string;
}

export interface PlanGraph {
	readonly nodes: readonly PlanGraphNode[];
	readonly edges: readonly PlanGraphEdge[];
	readonly operations: readonly PlanOperation[];
	/** Groups in view (when grouping is on), with member counts and whether collapsed. */
	readonly groups: readonly { readonly key: string; readonly label: string; readonly size: number; readonly collapsed: boolean }[];
	/** Scope blocks, top to bottom (one unlabelled lane when grouping is off). */
	readonly lanes: readonly PlanLane[];
	/** Dependency levels (columns); 0 when every block has columns of its own. */
	readonly levels: number;
	/** Large graphs: small cards, and blocks beside each other instead of below each other. */
	readonly compact: boolean;
	readonly width: number;
}

/**
 * How the graph is split into blocks. `scope` follows how Terraform places resources: a module,
 * else the Azure resource group, AWS VPC or Google project a resource sits in (from the
 * architecture's references), else the provider's account scope.
 */
export type GroupBy = 'scope' | 'none' | 'module' | 'service';

export type LaneKind = 'module' | 'resourceGroup' | 'network' | 'project' | 'provider' | 'service' | 'none';

export interface PlanLane {
	readonly key: string;
	readonly label: string;
	readonly kind: LaneKind;
	/** The block in graph coordinates. */
	readonly x: number;
	readonly width: number;
	readonly y: number;
	readonly height: number;
	readonly size: number;
	readonly collapsed: boolean;
}

const SERVICE_RULES: readonly [string, RegExp][] = [
	['Network', /network|subnet|vnet|vpc|route|nat|gateway|public_ip|_eip|dns|load_?balancer|_lb|firewall|security_group|nsg|peering|private_endpoint|front_?door|cdn/],
	['Data', /sql|database|_db_|postgres|mysql|cosmos|redis|dynamodb|rds|bigquery|spanner|elasticache|data_factory|synapse/],
	['Compute', /virtual_machine|_vm|instance|scale_set|compute|kubernetes|aks|eks|gke|container|function|app_service|web_app|lambda|batch|availability_set/],
	['Storage', /storage|bucket|_s3|disk|blob|file_share|efs|backup/],
	['Identity and security', /role|iam|identity|key_vault|kms|policy|secret|certificate|user_assigned/],
	['Monitoring', /monitor|log_analytics|insights|alarm|diagnostic|cloudwatch|logging|alert/],
	['Resource groups', /resource_group|project$|_folder$/],
];

/** `module.net.module.sub.azurerm_subnet.app` → `module.net.module.sub`; root resources → `root`. */
export function moduleOf(address: string): string {
	const parts = address.replace(/\[[^\]]*\]/g, '').split('.');
	const out: string[] = [];
	for (let i = 0; i + 1 < parts.length && parts[i] === 'module'; i += 2) { out.push(`module.${parts[i + 1]}`); }
	return out.length ? out.join('.') : 'root';
}

/** A broad service family for a resource type, for grouping only. */
export function serviceOf(resourceType: string): string {
	const type = resourceType.replace(/^(azurerm|azuread|aws|google|google-beta|kubernetes|helm)_/, '_').toLowerCase();
	return SERVICE_RULES.find(([, test]) => test.test(type))?.[0] ?? 'Other';
}

const STATUS_WEIGHT: Readonly<Record<NodeStatus, number>> = { errored: 5, applying: 4, queued: 3, planned: 2, applied: 1, context: 0 };

export const COLUMN_WIDTH = 230;
export const ROW_HEIGHT = 132;
export const NODE_WIDTH = 168;
export const LANE_HEADER = 46;
export const LANE_GAP = 26;
export const LANE_INSET = 36;
export const MAX_GRAPH_NODES = 600;
/** With more nodes than this, circles below each other no longer give an overview. */
const COMPACT_FROM = 36;
/** Width to height of the room for the graph in a wide editor. */
const SCREEN_SHAPE = 2.2;
export const COMPACT = { width: 196, height: 44, column: 232, row: 54, inset: 18, least: 320 };

/** `module.net.azurerm_subnet.app[0]` → `azurerm_subnet.app`; data sources are not graph nodes. */
export function resourceKey(address: string): string | undefined {
	const parts = address.replace(/\[[^\]]*\]/g, '').split('.');
	if (parts.length < 2 || parts.includes('data')) { return undefined; }
	return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
}

/** `aws_instance.web[0]` → `aws_instance.web`. */
const withoutIndex = (address: string): string => address.replace(/\[[^\]]*\]$/, '');

type ReportedResources = ReadonlyMap<string, DeploymentProgress['resources'][number]>;

function statusFor(address: string, action: DeploymentActionKind, phase: DeploymentPhase, progress: DeploymentProgress | undefined, reports: ReportedResources): NodeStatus {
	const reported = reports.get(address);
	if (reported) {
		return reported.status === 'complete' ? 'applied' : reported.status === 'errored' ? 'errored' : 'applying';
	}
	if (phase === 'running' || (phase === 'finished' && progress)) { return action === 'noOp' || action === 'read' ? 'applied' : 'queued'; }
	return 'planned';
}

interface Block { readonly key: string; readonly columns: readonly (readonly string[])[] }
interface Placed { readonly position: Map<string, { x: number; y: number }>; readonly boxes: { x: number; y: number; width: number; height: number }[]; readonly width: number }

/** Blocks below each other, all as wide as the graph, so a column is the same dependency level everywhere. */
function placeBelow(blocks: readonly Block[], headed: boolean): Placed {
	const position: Placed['position'] = new Map();
	const width = LANE_INSET * 2 + Math.max(0, (blocks[0]?.columns.length ?? 0) - 1) * COLUMN_WIDTH + NODE_WIDTH;
	const header = headed ? LANE_HEADER : 0;
	let y = 0;
	const boxes = blocks.map(({ columns }) => {
		const rows = Math.max(1, ...columns.map(ids => ids.length));
		columns.forEach((ids, column) => {
			const offset = ((rows - ids.length) * ROW_HEIGHT) / 2;
			ids.forEach((id, row) => position.set(id, { x: LANE_INSET + column * COLUMN_WIDTH, y: y + header + 14 + offset + row * ROW_HEIGHT }));
		});
		const box = { x: 0, y, width, height: header + 14 + rows * ROW_HEIGHT };
		y += box.height + LANE_GAP;
		return box;
	});
	return { position, boxes, width };
}

/**
 * Blocks beside each other, in rows as wide as a screen. Inside a block the columns still go from what
 * starts first to what starts last, and a long column continues in the next one.
 */
function placeBeside(blocks: readonly Block[], headed: boolean): Placed {
	const position: Placed['position'] = new Map();
	const header = headed ? LANE_HEADER : 0;
	const shaped = blocks.map(({ columns }) => {
		const longest = Math.max(3, Math.ceil(Math.sqrt(columns.flat().length * 1.7)));
		const wrapped = columns.flatMap(ids => Array.from({ length: Math.ceil(ids.length / longest) }, (_, part) => ids.slice(part * longest, (part + 1) * longest)));
		const rows = Math.max(1, ...wrapped.map(ids => ids.length));
		return { wrapped, width: Math.max(COMPACT.least, COMPACT.inset * 2 + (wrapped.length - 1) * COMPACT.column + COMPACT.width), height: header + 14 + rows * COMPACT.row + 6 };
	});
	const inRows = (limit: number) => {
		let x = 0; let y = 0; let tallest = 0;
		const boxes = shaped.map(block => {
			if (x > 0 && x + block.width > limit) { x = 0; y += tallest + LANE_GAP; tallest = 0; }
			const box = { x, y, width: block.width, height: block.height };
			x += block.width + LANE_GAP;
			tallest = Math.max(tallest, block.height);
			return box;
		});
		return { boxes, width: Math.max(0, ...boxes.map(box => box.x + box.width)), height: y + tallest };
	};
	// The row width that shows the whole graph largest in a wide editor.
	const widest = Math.max(0, ...shaped.map(block => block.width));
	const total = shaped.reduce((sum, block) => sum + block.width + LANE_GAP, 0);
	const tries = Array.from({ length: 24 }, (_, step) => inRows(widest + (total - widest) * (step / 23) ** 2));
	const { boxes, width } = tries.reduce((best, next) => Math.max(next.width / SCREEN_SHAPE, next.height) < Math.max(best.width / SCREEN_SHAPE, best.height) ? next : best);
	shaped.forEach((block, index) => block.wrapped.forEach((ids, column) => ids.forEach((id, row) => position.set(id, { x: boxes[index].x + COMPACT.inset + column * COMPACT.column, y: boxes[index].y + header + 14 + row * COMPACT.row }))));
	return { position, boxes, width };
}

/**
 * Builds the focused graph: changed resources, plus (with `includeContext`) the resources they
 * connect to directly. Edges point from a dependency to the resource that needs it. Layout is a
 * longest-path layering, left to right, rows sorted risk-first then by address, so the picture is
 * stable between refreshes.
 */
export function buildPlanGraph(plan: PreparedDeployment, graph: ArchitectureGraphInput | undefined, options: { includeContext: boolean; phase: DeploymentPhase; progress?: DeploymentProgress; groupBy?: GroupBy; collapsed?: ReadonlySet<string> }): PlanGraph {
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

	const reports: ReportedResources = new Map((options.progress?.resources ?? []).map(resource => [resource.address, resource]));
	const rank: Record<string, number> = { delete: 0, replace: 1, create: 2, update: 3, group: 4, context: 5 };
	interface Included { address: string; resourceType: string; label: string; action: DeploymentActionKind | 'context'; status: NodeStatus; copies: { address: string; status: NodeStatus }[]; offCanvas?: 'module' | 'removed' }
	const included = new Map<string, Included>();
	const operations: PlanOperation[] = [];
	// When not everything fits, what is destroyed or replaced is drawn first.
	for (const change of changes.length > MAX_GRAPH_NODES ? [...changes].sort((a, b) => rank[a.actionKind] - rank[b.actionKind]) : changes) {
		const status = statusFor(change.address, change.actionKind, options.phase, options.progress, reports);
		const key = resourceKey(change.address);
		const inModule = moduleOf(change.address) !== 'root';
		const node = key && !inModule ? byKey.get(key) : undefined;
		// A resource inside a module, or one that is no longer in the files, has no node of its own on the canvas.
		const id = node?.id ?? (graph && key ? 'change:' + withoutIndex(change.address) : undefined);
		const known = id ? included.get(id) : undefined;
		if (known) {
			known.copies.push({ address: change.address, status });
			known.address = withoutIndex(change.address);
			if (rank[change.actionKind] < rank[known.action]) { known.action = change.actionKind; }
			if (STATUS_WEIGHT[status] > STATUS_WEIGHT[known.status]) { known.status = status; }
		} else if (id && included.size < MAX_GRAPH_NODES) {
			const [resourceType, name] = key!.split('.');
			included.set(id, { address: change.address, resourceType, label: node?.label || name, action: change.actionKind, status, copies: [{ address: change.address, status }], ...(node ? {} : { offCanvas: inModule ? 'module' as const : 'removed' as const }) });
		}
		const placed = !!id && included.has(id);
		operations.push({ address: change.address, action: change.actionKind, status, inGraph: placed, ...(placed ? { node: id } : {}) });
	}
	if (options.includeContext) {
		const changedIds = new Set(included.keys());
		for (const { from, to } of deps) {
			for (const [mine, other] of [[from, to], [to, from]] as const) {
				if (changedIds.has(mine) && !included.has(other) && included.size < MAX_GRAPH_NODES) {
					const node = graph!.nodes.find(n => n.id === other);
					if (node?.resourceType) {
						included.set(other, { address: `${node.resourceType}.${node.name}`, resourceType: node.resourceType, label: node.label || node.name, action: 'context', status: 'context', copies: [] });
					}
				}
			}
		}
	}

	const groupBy = options.groupBy ?? 'scope';
	const nodeById = new Map((graph?.nodes ?? []).map(n => [n.id, n]));
	const providerScope = (type: string): { key: string; label: string; kind: LaneKind } =>
		type.startsWith('azurerm_') || type.startsWith('azuread_') ? { key: 'provider:azure', label: 'Azure · subscription', kind: 'provider' }
			: type.startsWith('aws_') ? { key: 'provider:aws', label: 'AWS · account', kind: 'provider' }
				: type.startsWith('google_') ? { key: 'provider:google', label: 'Google Cloud · project', kind: 'provider' }
					: { key: 'provider:other', label: 'Other providers', kind: 'provider' };
	const CONTAINERS: readonly [string, string, LaneKind][] = [['azurerm_resource_group', 'Resource group', 'resourceGroup'], ['aws_vpc', 'VPC', 'network'], ['google_project', 'Project', 'project']];
	const laneInfo = new Map<string, { label: string; kind: LaneKind }>();
	const isContainer = (id: string) => CONTAINERS.some(([type]) => type === nodeById.get(id)?.resourceType);
	// The container a resource deploys into: the nearest resource group, VPC or project among what
	// it depends on (most Terraform resources name their resource group directly). When two
	// different containers are equally near, there is no single answer, so it stays in the
	// provider block rather than guessing.
	const needs = new Map<string, string[]>();
	for (const d of deps) { needs.set(d.to, [...(needs.get(d.to) ?? []), d.from]); }
	const nearestContainer = (id: string): string | undefined => {
		let frontier = [id];
		const seen = new Set(frontier);
		while (frontier.length) {
			const next: string[] = [];
			for (const at of frontier) {
				for (const from of needs.get(at) ?? []) {
					if (!seen.has(from)) { seen.add(from); next.push(from); }
				}
			}
			const found = [...new Set(next.filter(isContainer))];
			if (found.length) { return found.length === 1 ? found[0] : undefined; }
			frontier = next;
		}
		return undefined;
	};
	const scopeOf = (id: string): string => {
		const item = included.get(id)!;
		const mod = moduleOf(item.address);
		if (mod !== 'root') {
			laneInfo.set(mod, { label: `Module · ${mod.replace(/module\./g, '').replace(/\./g, ' › ')}`, kind: 'module' });
			return mod;
		}
		const container = CONTAINERS.find(([type]) => type === item.resourceType);
		const owner = container ? id : nearestContainer(id);
		if (owner) {
			const node = nodeById.get(owner)!;
			const [, word, kind] = CONTAINERS.find(([type]) => type === node.resourceType)!;
			laneInfo.set(`scope:${owner}`, { label: `${word} · ${node.label || node.name}`, kind });
			return `scope:${owner}`;
		}
		const provider = providerScope(item.resourceType);
		laneInfo.set(provider.key, provider);
		return provider.key;
	};
	const groupKey = new Map<string, string | undefined>();
	for (const [id, item] of included) {
		const key = groupBy === 'scope' ? scopeOf(id) : groupBy === 'module' ? moduleOf(item.address) : groupBy === 'service' ? serviceOf(item.resourceType) : undefined;
		if (key && !laneInfo.has(key)) { laneInfo.set(key, { label: key === 'root' ? 'Root module' : key, kind: groupBy === 'service' ? 'service' : 'module' }); }
		groupKey.set(id, key);
	}
	const groupOf = (id: string) => groupKey.get(id);
	const tallyOf = (copies: Included['copies']): PlanTally => {
		const count = (status: NodeStatus) => copies.filter(copy => copy.status === status).length;
		return { total: copies.length, done: count('applied'), running: count('applying'), failed: count('errored') };
	};

	// Collapse: every member of a collapsed group becomes one summary node.
	const groupSizes = new Map<string, number>();
	for (const id of included.keys()) {
		const key = groupOf(id);
		if (key) { groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1); }
	}
	const collapsed = new Set([...(options.collapsed ?? [])].filter(key => groupSizes.has(key)));
	const visibleId = (id: string) => {
		const key = groupOf(id);
		return key && collapsed.has(key) ? `group:${key}` : id;
	};
	interface Item { address: string; resourceType: string; label: string; action: DeploymentActionKind | 'context' | 'group'; status: NodeStatus; group?: string; members?: number; memberActions?: Partial<Record<DeploymentActionKind, number>>; copies: Included['copies']; offCanvas?: 'module' | 'removed' }
	const items = new Map<string, Item>();
	for (const [id, item] of included) {
		const key = groupOf(id);
		const vid = visibleId(id);
		if (vid === id) {
			items.set(id, { ...item, ...(key ? { group: key } : {}) });
			continue;
		}
		const existing: Item = items.get(vid) ?? { address: vid, resourceType: '', label: laneInfo.get(key!)?.label ?? key!, action: 'group', status: 'context', group: key!, members: 0, memberActions: {}, copies: [] };
		existing.members = (existing.members ?? 0) + 1;
		existing.copies.push(...item.copies);
		if (item.action !== 'context') { existing.memberActions![item.action] = (existing.memberActions![item.action] ?? 0) + item.copies.length; }
		if (STATUS_WEIGHT[item.status] > STATUS_WEIGHT[existing.status]) { existing.status = item.status; }
		items.set(vid, existing);
	}

	const seen = new Set<string>();
	const edgesInView: { from: string; to: string }[] = [];
	for (const d of deps) {
		if (!included.has(d.from) || !included.has(d.to)) { continue; }
		const from = visibleId(d.from);
		const to = visibleId(d.to);
		const k = `${from}>${to}`;
		if (from === to || seen.has(k)) { continue; }
		seen.add(k);
		edgesInView.push({ from, to });
	}

	// Longest-path layers with a pass limit, so a cycle cannot loop forever.
	const layer = new Map<string, number>([...items.keys()].map(id => [id, 0]));
	for (let pass = 0; pass < items.size; pass++) {
		let changed = false;
		for (const { from, to } of edgesInView) {
			const next = (layer.get(from) ?? 0) + 1;
			if (next > (layer.get(to) ?? 0) && next < items.size) { layer.set(to, next); changed = true; }
		}
		if (!changed) { break; }
	}
	const columns = new Map<number, string[]>();
	for (const id of items.keys()) {
		const l = layer.get(id) ?? 0;
		columns.set(l, [...(columns.get(l) ?? []), id]);
	}
	const order = [...columns.keys()].sort((a, b) => a - b);
	// Lanes (scope blocks) top to bottom: the one whose resources start earliest first.
	const laneOf = (id: string) => items.get(id)!.group ?? '';
	const laneKeys = [...new Set([...items.keys()].map(laneOf))];
	const firstLevel = (key: string) => Math.min(...[...items.keys()].filter(id => laneOf(id) === key).map(id => layer.get(id) ?? 0));
	laneKeys.sort((a, b) => (firstLevel(a) - firstLevel(b)) || (laneInfo.get(a)?.label ?? a).localeCompare(laneInfo.get(b)?.label ?? b));
	const laneIndex = new Map(laneKeys.map((key, i) => [key, i]));
	// Start risk-first within each lane, then reduce crossings with barycenter sweeps
	// (Sugiyama): each node moves towards the mean row of its neighbours in the column it was
	// compared against, without leaving its lane. Ties keep the earlier order, so the picture is
	// stable between refreshes.
	for (const l of order) {
		columns.get(l)!.sort((a, b) => (laneIndex.get(laneOf(a))! - laneIndex.get(laneOf(b))!) || (rank[items.get(a)!.action] - rank[items.get(b)!.action]) || items.get(a)!.address.localeCompare(items.get(b)!.address));
	}
	const rowOf = new Map<string, number>();
	for (const ids of columns.values()) { ids.forEach((id, row) => rowOf.set(id, row)); }
	const neighbours = (id: string, dir: 'in' | 'out') => edgesInView.filter(e => (dir === 'in' ? e.to === id : e.from === id)).map(e => (dir === 'in' ? e.from : e.to));
	for (let sweep = 0; sweep < 4; sweep++) {
		const forward = sweep % 2 === 0;
		const sequence = forward ? order.slice(1) : order.slice(0, -1).reverse();
		for (const l of sequence) {
			const ids = columns.get(l)!;
			const score = new Map(ids.map(id => {
				const near = neighbours(id, forward ? 'in' : 'out').map(n => rowOf.get(n)!).filter(n => n !== undefined);
				return [id, near.length ? near.reduce((a, b) => a + b, 0) / near.length : rowOf.get(id)!] as const;
			}));
			const before = new Map(ids.map((id, i) => [id, i]));
			ids.sort((a, b) => (laneIndex.get(laneOf(a))! - laneIndex.get(laneOf(b))!) || (score.get(a)! - score.get(b)!) || (before.get(a)! - before.get(b)!));
			ids.forEach((id, row) => rowOf.set(id, row));
		}
	}
	const headed = groupBy !== 'none';
	const compact = items.size > COMPACT_FROM;
	const blocks = laneKeys.map(key => ({ key, columns: order.map(l => columns.get(l)!.filter(id => laneOf(id) === key)) }));
	const { position, boxes, width } = compact ? placeBeside(blocks, headed) : placeBelow(blocks, headed);
	const lanes: PlanLane[] = laneKeys.map((key, index) => {
		const info = laneInfo.get(key);
		return { key, label: info?.label ?? '', kind: headed ? info?.kind ?? 'service' : 'none', ...boxes[index], size: groupSizes.get(key) ?? blocks[index].columns.flat().length, collapsed: collapsed.has(key) };
	});

	const addressOf = (id: string) => items.get(id)!.address;
	const nodes: PlanGraphNode[] = [...items.entries()].map(([id, item]) => ({
		id,
		address: item.address,
		resourceType: item.resourceType,
		label: item.label,
		action: item.action,
		status: item.status,
		...(item.group ? { group: item.group } : {}),
		...(item.members !== undefined ? { members: item.members, memberActions: item.memberActions ?? {} } : {}),
		...(item.action !== 'group' && item.copies.length > 1 ? { addresses: item.copies.map(copy => copy.address) } : {}),
		...(item.copies.length > 1 || item.action === 'group' ? { tally: tallyOf(item.copies) } : {}),
		...(item.offCanvas ? { offCanvas: item.offCanvas } : {}),
		...position.get(id)!,
		dependsOn: edgesInView.filter(d => d.to === id).map(d => addressOf(d.from)).sort(),
		neededBy: edgesInView.filter(d => d.from === id).map(d => addressOf(d.to)).sort(),
	}));
	const statusById = new Map(nodes.map(n => [n.id, n.status]));
	const edges: PlanGraphEdge[] = edgesInView.map(d => ({ id: `${d.from}>${d.to}`, source: d.from, target: d.to, active: statusById.get(d.from) === 'applying' }));
	const groups = [...groupSizes.entries()].sort((a, b) => (laneIndex.get(a[0]) ?? 0) - (laneIndex.get(b[0]) ?? 0)).map(([key, size]) => ({ key, label: laneInfo.get(key)?.label ?? key, size, collapsed: collapsed.has(key) }));
	return { nodes, edges, operations, groups, lanes, levels: compact ? 0 : order.length, compact, width };
}

/** Counts edge crossings between adjacent columns (for tests and layout checks). */
export function countCrossings(graph: Pick<PlanGraph, 'nodes' | 'edges'>): number {
	const at = new Map(graph.nodes.map(n => [n.id, n]));
	const segments = graph.edges.map(e => [at.get(e.source)!, at.get(e.target)!] as const).filter(([a, b]) => a && b && b.x - a.x === COLUMN_WIDTH);
	let crossings = 0;
	for (let i = 0; i < segments.length; i++) {
		for (let j = i + 1; j < segments.length; j++) {
			const [a1, b1] = segments[i];
			const [a2, b2] = segments[j];
			if (a1.x === a2.x && (a1.y - a2.y) * (b1.y - b2.y) < 0) { crossings++; }
		}
	}
	return crossings;
}

/** What the change does, in words, for the detail panel. */
export function describeChange(action: DeploymentActionKind | 'context' | 'group'): { prior: string; result: string } {
	switch (action) {
		case 'create': return { prior: 'Not present', result: 'New resource' };
		case 'update': return { prior: 'Exists', result: 'Changed in place' };
		case 'replace': return { prior: 'Exists', result: 'Destroyed, then created again' };
		case 'delete': return { prior: 'Exists', result: 'Destroyed' };
		case 'read': return { prior: 'Exists', result: 'Read only' };
		case 'import': return { prior: 'Exists', result: 'Joins this architecture. Nothing in the cloud changes' };
		case 'noOp': return { prior: 'Exists', result: 'No change' };
		case 'group': return { prior: 'Several resources', result: 'Collapsed group: expand it to see each change' };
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
		...(plan.summary.import ? [{ id: 'import', label: 'To import', value: plan.summary.import, tone: 'neutral' as const, hint: 'already in the cloud' }] : []),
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
	/** The run's lifecycle status (absent when nothing has started). */
	readonly job?: JobStatus;
	readonly stages: readonly StageRow[];
	/** Per-resource reported times, by address. */
	readonly timings: Readonly<Record<string, ResourceTiming>>;
	readonly log: { readonly entries: readonly LogEntry[]; readonly raw: readonly string[]; readonly diagnostics: readonly DiagnosticView[]; readonly gap: boolean };
	/** Wall clock apply start, to turn event offsets into times. */
	readonly applyStartedAt?: number;
	readonly history: readonly HistoryItem[];
	/** Set when the page shows a stored past run instead of the live one. */
	readonly viewingHistory?: string;
	/** True when the page has a run worth exporting. */
	readonly canExport: boolean;
	/** List-price cost from the FinOps estimate of the same saved files, when one exists. */
	readonly cost?: PlanCost;
	/** The engine summary re-counted from the listed operations. */
	readonly check?: PlanCheck;
	/** Replaced or destroyed resources and which of them are marked reviewed. Deploy waits for all. */
	readonly review?: { readonly total: number; readonly reviewed: number; readonly pending: readonly string[]; readonly acknowledged: readonly string[] };
	/** What depends on each replaced or destroyed resource in the design. */
	readonly impact?: readonly RiskImpact[];
	/** Recorded runs for this architecture. */
	readonly stats?: RunStats;
	/** Where each resource deploys, by config address (no `[index]`), for the globe view. */
	readonly placements?: Readonly<Record<string, Placement>>;
	/** Regions on the linked AWS and Google accounts (their resources take the region from the provider). */
	readonly accountRegions?: AccountRegions;
}

export interface HistoryItem {
	readonly id: string;
	readonly title: string;
	readonly state: RunRecord['state'];
	readonly startedAt: number;
	readonly durationMs: number;
	readonly counts: string;
	readonly detailed: boolean;
}

/** What the plan's resources cost at list price, from the FinOps estimate (never billed cost). */
export interface PlanCost {
	readonly currency: string;
	readonly perAddress: Readonly<Record<string, { readonly monthly?: number; readonly partial: boolean; readonly free: boolean }>>;
	/** Resources this plan creates: their priced monthly total and how many could not be priced. */
	readonly creates: { readonly monthly: number; readonly count: number; readonly unpriced: number };
	/** Resources it replaces or updates in place: their current list price (it does not change by planning). */
	readonly changes: { readonly monthly: number; readonly count: number; readonly unpriced: number };
	/** Resources it destroys are no longer in the files, so the estimate has no price for them. */
	readonly destroys: number;
	/**
	 * Change in monthly list price against the estimate kept from the last successful deploy:
	 * creates add their price, destroys take off what they cost then, updates and replaces add the
	 * difference. `unknown` counts resources with a side that has no price. Absent without a baseline
	 * in the same currency.
	 */
	readonly delta?: { readonly monthly: number; readonly unknown: number; readonly since: number };
}

/** `module.a.aws_instance.web[0]` → `module.a.aws_instance.web`: the estimate keys resources without the index. */
function baseAddress(address: string): string {
	return address.replace(/\[[^\]]*\]$/, '');
}

type AddressCost = { monthly?: number; partial: boolean; free: boolean };

/** A side of the delta: the monthly amount, or undefined when it has no complete price. */
function known(cost: AddressCost | undefined): number | undefined {
	if (!cost) { return undefined; }
	if (cost.partial) { return undefined; }
	if (cost.monthly !== undefined) { return cost.monthly; }
	return cost.free ? 0 : undefined;
}

export function planCost(operations: readonly PlanOperation[], costs: ReadonlyMap<string, AddressCost>, currency: string, before?: { readonly currency: string; readonly recordedAt: number; readonly items: Readonly<Record<string, AddressCost>> }): PlanCost {
	const result = planCostWithoutDelta(operations, costs, currency);
	if (!before || before.currency !== currency) { return result; }
	let monthly = 0; let unknown = 0;
	const seen = new Set<string>();
	for (const op of operations) {
		if (op.action !== 'create' && op.action !== 'delete' && op.action !== 'update' && op.action !== 'replace') { continue; }
		const base = baseAddress(op.address);
		if (seen.has(base)) { continue; }
		seen.add(base);
		const after = op.action === 'delete' ? 0 : known(costs.get(op.address) ?? costs.get(base));
		const was = op.action === 'create' ? 0 : known(before.items[op.address] ?? before.items[base]);
		if (after === undefined || was === undefined) { unknown++; continue; }
		monthly += after - was;
	}
	return { ...result, delta: { monthly, unknown, since: before.recordedAt } };
}

function planCostWithoutDelta(operations: readonly PlanOperation[], costs: ReadonlyMap<string, AddressCost>, currency: string): PlanCost {
	const perAddress: Record<string, { monthly?: number; partial: boolean; free: boolean }> = {};
	const creates = { monthly: 0, count: 0, unpriced: 0 };
	const changes = { monthly: 0, count: 0, unpriced: 0 };
	let destroys = 0;
	// The estimate prices a resource block once for all its instances (count × size), so
	// `web[0]`, `web[1]` share one price and are summed once.
	const counted = new Set<string>();
	for (const op of operations) {
		if (op.action === 'delete') { destroys++; continue; }
		const bucket = op.action === 'create' ? creates : op.action === 'replace' || op.action === 'update' ? changes : undefined;
		if (!bucket) { continue; }
		const base = baseAddress(op.address);
		const cost = costs.get(op.address) ?? costs.get(base);
		if (cost) { perAddress[op.address] = cost; }
		if (counted.has(base)) { continue; }
		counted.add(base);
		bucket.count++;
		if (!cost) { bucket.unpriced++; continue; }
		if (cost.monthly !== undefined) { bucket.monthly += cost.monthly; }
		if (cost.partial || (cost.monthly === undefined && !cost.free)) { bucket.unpriced++; }
	}
	return { currency, perAddress, creates, changes, destroys };
}

// ---- Impact of risky changes -----------------------------------------------------------------

export interface RiskImpact {
	readonly address: string;
	readonly action: 'replace' | 'delete';
	/** Resources in the design that depend on it, directly or through others (`type.name`). */
	readonly dependents: readonly string[];
	/** Of those, the ones this plan does not already change. */
	readonly untouched: readonly string[];
}

/**
 * For each replaced or destroyed resource, the design resources that depend on it, from the
 * architecture's own references. This is what the design says, not a prediction: Terraform decides
 * whether a dependent changes, and the plan already lists those that do.
 */
export function riskImpact(plan: PreparedDeployment, graph: ArchitectureGraphInput | undefined, limit = 40): RiskImpact[] {
	if (!graph || plan.destroy) { return []; }
	const byKey = new Map<string, string>();
	const keyById = new Map<string, string>();
	for (const node of graph.nodes) {
		if (!node.resourceType || node.kind === 'data') { continue; }
		const key = `${node.resourceType}.${node.name}`;
		if (!byKey.has(key)) { byKey.set(key, node.id); }
		keyById.set(node.id, key);
	}
	const dependents = new Map<string, string[]>();
	for (const edge of graph.edges) {
		if (edge.fromId === edge.toId) { continue; }
		const kind = edge.kind.toLowerCase();
		const reference = kind === 'reference' || kind === 'explicit' || kind === 'depends_on' || kind === 'dependson';
		const [from, to] = reference ? [edge.toId, edge.fromId] : [edge.fromId, edge.toId];
		dependents.set(from, [...(dependents.get(from) ?? []), to]);
	}
	const changed = new Set(plan.changes.filter(c => c.actionKind !== 'noOp' && c.actionKind !== 'read').map(c => resourceKey(c.address)).filter((k): k is string => !!k));
	const out: RiskImpact[] = [];
	for (const change of plan.changes) {
		if (change.actionKind !== 'replace' && change.actionKind !== 'delete') { continue; }
		const key = resourceKey(change.address);
		const start = key ? byKey.get(key) : undefined;
		const found: string[] = [];
		if (start) {
			const seen = new Set([start]);
			let frontier = [start];
			while (frontier.length && found.length < limit) {
				const next: string[] = [];
				for (const id of frontier) {
					for (const dep of dependents.get(id) ?? []) {
						if (seen.has(dep)) { continue; }
						seen.add(dep);
						const k = keyById.get(dep);
						if (k && found.length < limit) { found.push(k); }
						next.push(dep);
					}
				}
				frontier = next;
			}
		}
		out.push({ address: change.address, action: change.actionKind, dependents: found, untouched: found.filter(k => !changed.has(k)) });
	}
	return out;
}
