/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * What the next deployment changes, resource by resource and setting by setting, together with what
 * somebody changed in the cloud since the last one. Read from the newest of the cloud check, the
 * deployment waiting for approval and the preview, so the Technical view shows one answer.
 */
import { needsDecision, type CloudDriftView, type DriftBlock, type DriftResource, type DriftSetting, type DriftValue, type PlannedChange, type PlannedSetting } from '../../src/deploy/cloudDrift.ts';
import type { HostDeploymentView, HostEnginePlanReport } from './webviewBridge.ts';

export type ChangeAction = PlannedChange['action'] | 'none';

export interface ChangeRow {
	/** `tags.env` */
	readonly name: string;
	readonly now?: DriftValue;
	readonly next?: DriftValue;
	readonly removed?: readonly DriftBlock[];
	readonly added?: readonly DriftBlock[];
	readonly without?: 'secret' | 'long';
	/** This setting makes it a replacement. */
	readonly forces?: true;
	/** Set when somebody changed this setting in the cloud. */
	readonly cloud?: DriftSetting;
}

export interface ResourceChange {
	/** The address, or the first one of several copies that change alike. */
	readonly key: string;
	readonly addresses: readonly string[];
	readonly typeName: string;
	readonly name: string;
	/** `module.network`, for a resource inside a module. */
	readonly module?: string;
	readonly action: ChangeAction;
	readonly reason?: string;
	readonly rows: readonly ChangeRow[];
	/** Settings that the cloud fills in during the deployment, such as an id. */
	readonly later: readonly string[];
	/** Changed in the cloud, and a deployment leaves it alone. */
	readonly settled: readonly DriftSetting[];
	/** What somebody did to it in the cloud. */
	readonly cloud?: DriftResource;
	readonly cloudId?: string;
	readonly region?: string;
}

export interface DeployChanges {
	/** `cloud` and `deployment` compare with the cloud itself, `files` with the last deployment. */
	readonly source: 'cloud' | 'deployment' | 'files';
	readonly at?: number;
	/** The saved files that were compared. */
	readonly sourceRevision?: string;
	readonly neverDeployed: boolean;
	readonly destroy: boolean;
	readonly items: readonly ResourceChange[];
	readonly truncated: boolean;
}

const reasons: Readonly<Record<string, string>> = {
	replace_because_tainted: 'An earlier deployment left it damaged, so it is built again.',
	replace_because_cannot_update: 'One of these settings cannot be changed on a running resource, so it is deleted and built again.',
	replace_by_request: 'You asked for it to be built again.',
	replace_by_triggers: 'It is built again together with a resource named in replace_triggered_by.',
	delete_because_no_resource_config: 'It is no longer in your files.',
	delete_because_no_module: 'Its module is no longer in your files.',
	delete_because_wrong_repetition: 'Its count or for_each changed.',
	delete_because_count_index: 'The count is lower than before.',
	delete_because_each_key: 'Its key is no longer in for_each.',
};

/** `aws_instance.web[0]` → `aws_instance.web`; the copies made with count or for_each share a card. */
export const plainAddress = (address: string): string => address.replace(/\[(?:\d+|"[^"]*")\]$/, '');
const nameOf = (path: readonly string[]): string => path.join('.');
/** One path is the other, or is inside it: the two readings of a plan can stop at different depths. */
const covers = (a: readonly string[], b: readonly string[]): boolean => a.slice(0, b.length).every((part, index) => part === b[index]);

function toRow(setting: PlannedSetting, cloud: DriftSetting | undefined): ChangeRow {
	return {
		name: nameOf(setting.path),
		...(setting.without ? { without: setting.without } : setting.removed || setting.added ? { removed: setting.removed ?? [], added: setting.added ?? [] } : { now: setting.before ?? null, next: setting.after ?? null }),
		...(setting.forces ? { forces: setting.forces } : {}),
		...(cloud ? { cloud } : {}),
	};
}

/** Without a plan of its own, a change in the cloud is read the other way round: back to what was deployed. */
function undoRow(setting: DriftSetting): ChangeRow {
	return {
		name: nameOf(setting.path), cloud: setting,
		...(setting.without ? { without: setting.without } : setting.removed || setting.added ? { removed: setting.added ?? [], added: setting.removed ?? [] } : { now: setting.after ?? null, next: setting.before ?? null }),
	};
}

function toItem(planned: PlannedChange | undefined, drift: DriftResource | undefined): ResourceChange {
	const { address, typeName, name } = (planned ?? drift)!;
	const undone = drift?.settings.filter(setting => setting.undone) ?? [];
	const known = planned?.settings.filter(setting => !setting.later) ?? [];
	const matched = new Set<DriftSetting>();
	const rows = known.map(setting => {
		const cloud = undone.find(item => covers(setting.path, item.path));
		if (cloud) { matched.add(cloud); }
		return toRow(setting, cloud);
	});
	const rest = undone.filter(item => !matched.has(item) && !known.some(setting => covers(setting.path, item.path)));
	const module = /^module\.[\w-]+/.exec(address)?.[0];
	const cloudId = planned?.cloudId ?? drift?.cloudId;
	const region = planned?.region ?? drift?.region;
	const reason = planned?.reason && reasons[planned.reason];
	return {
		key: address, addresses: [address], typeName, name,
		...(module ? { module } : {}),
		action: planned?.action ?? 'none',
		...(reason ? { reason } : {}),
		rows: [...rows, ...rest.map(undoRow)].sort((a, b) => Number(!!b.forces) - Number(!!a.forces) || Number(!!b.cloud) - Number(!!a.cloud)),
		later: planned?.settings.filter(setting => setting.later).map(setting => nameOf(setting.path)) ?? [],
		settled: drift?.settings.filter(setting => !setting.undone) ?? [],
		...(drift ? { cloud: drift } : {}),
		...(cloudId ? { cloudId } : {}),
		...(region ? { region } : {}),
	};
}

/** The changes of a plan, without what is known about the cloud. Copies that change alike are one. */
export const plannedItems = (planned: readonly PlannedChange[]): readonly ResourceChange[] => arrange(planned.map(plannedItem));

/** One planned change on its own, without what is known about the cloud. */
export const plannedItem = (planned: PlannedChange): ResourceChange => toItem(planned, undefined);

const actionOrder: readonly ChangeAction[] = ['delete', 'replace', 'update', 'create', 'none'];

/** Copies that change alike are one line. Risky changes come first. */
function arrange(items: readonly ResourceChange[]): ResourceChange[] {
	const result = new Map<string, ResourceChange>();
	for (const item of items) {
		const plain = plainAddress(item.key);
		const same = plain === item.key || item.cloud ? item.key : JSON.stringify([plain, item.action, item.reason, item.rows]);
		const first = result.get(same);
		result.set(same, first ? { ...first, addresses: [...first.addresses, ...item.addresses] } : item);
	}
	return [...result.values()].sort((a, b) => actionOrder.indexOf(a.action) - actionOrder.indexOf(b.action) || Number(!!b.cloud) - Number(!!a.cloud) || a.key.localeCompare(b.key));
}

export interface ChangeSources {
	readonly drift?: CloudDriftView;
	readonly deployment?: Pick<HostDeploymentView, 'planned' | 'changes' | 'sourceRevision' | 'times' | 'destroy' | 'stage'> | null;
	readonly preview?: (Pick<HostEnginePlanReport, 'planned' | 'summary' | 'sourceRevision' | 'truncated'> & { readonly at?: number }) | null;
}

/** The newest answer. `undefined` when nothing was compared yet, or the last deployment has been carried out since. */
export function deployChanges({ drift, deployment, preview }: ChangeSources): DeployChanges | undefined {
	const checked = drift?.stage === 'checked' ? drift : undefined;
	const answers: (Omit<DeployChanges, 'items'> & { readonly planned: readonly PlannedChange[] })[] = [];
	if (checked?.planned) {
		answers.push({ source: 'cloud', planned: checked.planned, neverDeployed: !!checked.neverDeployed, destroy: false, truncated: !!checked.truncated, ...(checked.checkedAt ? { at: checked.checkedAt } : {}), ...(checked.sourceRevision ? { sourceRevision: checked.sourceRevision } : {}) });
	}
	if (deployment?.planned && deployment.stage !== 'succeeded') {
		answers.push({ source: 'deployment', planned: deployment.planned, neverDeployed: false, destroy: deployment.destroy, truncated: deployment.changes.filter(change => change.actionKind !== 'read' && change.actionKind !== 'noOp').length > deployment.planned.length, ...(deployment.times.planFinished ? { at: deployment.times.planFinished } : {}), ...(deployment.sourceRevision ? { sourceRevision: deployment.sourceRevision } : {}) });
	}
	if (preview?.planned && !(deployment?.stage === 'succeeded' && (deployment.times.finished ?? 0) > (preview.at ?? 0))) {
		const { create, update, replace, delete: remove } = preview.summary;
		answers.push({ source: 'files', planned: preview.planned, neverDeployed: false, destroy: false, truncated: preview.truncated || create + update + replace + remove > preview.planned.length, ...(preview.at ? { at: preview.at } : {}), sourceRevision: preview.sourceRevision });
	}
	const newest = answers.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
	if (!newest) { return undefined; }
	const { planned, ...answer } = newest;
	// What was found in the cloud stays true for a preview or a deployment made after it.
	const changed = new Map((checked?.resources ?? []).map(resource => [resource.address, resource]));
	const items = planned.map(change => { const found = changed.get(change.address); changed.delete(change.address); return toItem(change, found); });
	return { ...answer, items: arrange([...items, ...[...changed.values()].map(resource => toItem(undefined, resource))]) };
}

/** The filters above the list. `cloud` is what somebody changed there and nobody decided on in the files yet. */
export type ChangeFilter = 'all' | PlannedChange['action'] | 'cloud';

export function matchesFilter(item: ResourceChange, filter: ChangeFilter): boolean {
	return filter === 'all' || (filter === 'cloud' ? !!item.cloud : item.action === filter);
}

export function countChanges(items: readonly ResourceChange[]): Readonly<Record<ChangeFilter, number>> {
	const counts: Record<ChangeFilter, number> = { all: 0, create: 0, update: 0, replace: 0, delete: 0, cloud: 0 };
	for (const item of items) {
		counts.all += item.addresses.length;
		if (item.action !== 'none') { counts[item.action] += item.addresses.length; }
		if (item.cloud) { counts.cloud += item.addresses.length; }
	}
	return counts;
}

export function searchChanges(items: readonly ResourceChange[], query: string): readonly ResourceChange[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) { return items; }
	return items.filter(item => {
		const text = [...item.addresses, item.region ?? '', ...item.rows.flatMap(row => [row.name, String(row.now ?? ''), String(row.next ?? '')])].join(' ').toLowerCase();
		return words.every(word => text.includes(word));
	});
}

/** The changes behind every card of the graph: a resource by its address, a module by everything inside it. */
export function changesByCard(items: readonly ResourceChange[], cards: readonly { readonly id: string; readonly address: string }[]): { readonly byCard: ReadonlyMap<string, readonly ResourceChange[]>; readonly undrawn: readonly ResourceChange[] } {
	const ids = new Map(cards.map(card => [card.address, card.id]));
	const byCard = new Map<string, ResourceChange[]>();
	const undrawn: ResourceChange[] = [];
	for (const item of items) {
		const id = ids.get(item.module ?? plainAddress(item.key));
		if (!id) { undrawn.push(item); continue; }
		const list = byCard.get(id);
		if (list) { list.push(item); } else { byCard.set(id, [item]); }
	}
	return { byCard, undrawn };
}

/** One line on a card: a setting, or a whole resource when the card stands for several. */
export interface CardLine {
	readonly key: string;
	readonly name: string;
	readonly action: ChangeAction;
	readonly row?: ChangeRow;
}

export const actionWords: Readonly<Record<ChangeAction, string>> = { create: 'New', update: 'Changed', replace: 'Rebuilt', delete: 'Deleted', none: 'Left alone' };

export const isUnset = (value: DriftValue | undefined): boolean => value === undefined || value === null || value === '' || Array.isArray(value) && !value.length;

export function valueText(value: DriftValue | undefined): string {
	return isUnset(value) ? 'not set' : Array.isArray(value) ? value.map(String).join(', ') : String(value);
}

/** What a line says: the value now, where there is one to compare with, and what comes after it. */
export function lineText({ action, row }: CardLine): { readonly now: string; readonly next: string } {
	if (!row) { return { now: '', next: actionWords[action] }; }
	if (row.without) { return { now: '', next: row.without === 'secret' ? 'changes (secret)' : 'changes (too long to show)' }; }
	if (row.removed || row.added) {
		return { now: '', next: [row.removed?.length && row.removed.length + ' removed', row.added?.length && row.added.length + ' added'].filter(Boolean).join(', ') };
	}
	return { now: valueText(row.now), next: valueText(row.next) };
}

/** At most this many lines, so that a card stays a card. The list beside the graph has the rest. */
export const CARD_LINES = 3;

export function cardLines(items: readonly ResourceChange[]): { readonly lines: readonly CardLine[]; readonly more: number } {
	const [only] = items;
	// Something new or removed has no old and new value to compare: its mark on the card says it all.
	const lines: CardLine[] = items.length === 1 && !only.module
		? only.action === 'create' || only.action === 'delete' ? [] : only.rows.map(row => ({ key: row.name, name: row.name, action: only.action, row }))
		: items.map(item => ({ key: item.key, name: item.module ? item.name + ' (' + item.typeName.replace(/^[a-z0-9]+_/, '') + ')' : item.addresses.map(address => address.slice(plainAddress(address).length) || address).join(', '), action: item.action }));
	const shown = lines.length === CARD_LINES + 1 ? lines : lines.slice(0, CARD_LINES);
	return { lines: shown, more: lines.length - shown.length };
}

/** The most far-reaching thing that happens to a card. */
export const cardAction = (items: readonly ResourceChange[]): ChangeAction => items.reduce<ChangeAction>((worst, item) => actionOrder.indexOf(item.action) < actionOrder.indexOf(worst) ? item.action : worst, 'none');

/** Whether a person still has to decide about what somebody did in the cloud. */
export const waitsForDecision = (item: ResourceChange): boolean => !!item.cloud && needsDecision(item.cloud);
