/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * What someone changed in the cloud outside CloudForge, and what the next deployment changes: the
 * strict parsers for the service's `checkCloudDrift` and for `planned` in every plan, and the view the
 * canvas gets. No `vscode` import, so the Studio shares it.
 */

export type DriftScalar = string | number | boolean | null;
export type DriftValue = DriftScalar | readonly DriftScalar[];
export type DriftBlock = Readonly<Record<string, DriftValue>>;

/** One setting with its two values. */
export interface SettingChange {
	/** `['instance_type']`, `['tags', 'env']`, `['root_block_device', 'volume_size']`. */
	readonly path: readonly string[];
	readonly before?: DriftValue;
	readonly after?: DriftValue;
	/** Blocks, such as firewall rules, that are gone or new. */
	readonly removed?: readonly DriftBlock[];
	readonly added?: readonly DriftBlock[];
	/** Changed, but its value is a secret or too long to show. */
	readonly without?: 'secret' | 'long';
}

export interface DriftSetting extends SettingChange {
	/** The next deployment changes it back. Otherwise the files agree, or say nothing about it. */
	readonly undone: boolean;
}

export interface PlannedSetting extends SettingChange {
	/** This setting cannot be changed in place, so the resource is replaced. */
	readonly forces?: true;
	/** The cloud fills it in during the deployment, so its new value is not known yet. */
	readonly later?: true;
}

/** Where a resource is in the cloud. */
export interface CloudPlace {
	/** An Azure resource id, an ARN or a Google resource path. */
	readonly cloudId?: string;
	readonly region?: string;
}

/** What the next deployment does with one resource. `before` is its value now, `after` the one in the files. */
export interface PlannedChange extends CloudPlace {
	readonly address: string;
	readonly typeName: string;
	readonly name: string;
	readonly moduleAddress?: string;
	readonly action: 'create' | 'update' | 'replace' | 'delete';
	/** The engine's own reason for a replacement or a deletion, such as `delete_because_no_resource_config`. */
	readonly reason?: string;
	readonly settings: readonly PlannedSetting[];
}

export interface DriftResource extends CloudPlace {
	readonly address: string;
	readonly typeName: string;
	readonly name: string;
	readonly change: 'changed' | 'deleted';
	/** What the next deployment does with the resource. */
	readonly putBack: 'create' | 'update' | 'replace' | 'delete' | 'none';
	readonly settings: readonly DriftSetting[];
}

export interface CloudDriftView {
	readonly architectureId: string;
	readonly stage: 'checking' | 'checked' | 'failed';
	readonly environment?: string;
	/** Why there is no answer. */
	readonly message?: string;
	readonly checkedAt?: number;
	/** The saved files that were compared. */
	readonly sourceRevision?: string;
	/** Nothing has been deployed yet, so nobody can have changed it. */
	readonly neverDeployed?: true;
	readonly resources: readonly DriftResource[];
	/** Everything the next deployment changes, the changes in the cloud that it undoes included. */
	readonly planned?: readonly PlannedChange[];
	readonly truncated?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const isScalar = (value: unknown): value is DriftScalar => value === null || typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value.length <= 1000);
const isValue = (value: unknown): value is DriftValue => isScalar(value) || (Array.isArray(value) && value.length <= 50 && value.every(isScalar));
const isBlocks = (value: unknown): value is DriftBlock[] => Array.isArray(value) && value.length <= 50 && value.every(item => isRecord(item) && Object.values(item).every(isValue));

function parseChange(value: unknown): SettingChange | undefined {
	if (!isRecord(value) || !Array.isArray(value.path) || !value.path.length || value.path.length > 8 || !value.path.every(part => isName(part, 128))) { return undefined; }
	const setting = { path: value.path as string[] };
	if (value.hidden === true) { return { ...setting, without: 'secret' }; }
	if (value.long === true) { return { ...setting, without: 'long' }; }
	if (value.later === true) { return { ...setting, ...(isValue(value.before) ? { before: value.before } : {}) }; }
	if (isBlocks(value.removed) && isBlocks(value.added)) { return { ...setting, removed: value.removed, added: value.added }; }
	return isValue(value.before) && isValue(value.after) ? { ...setting, before: value.before, after: value.after } : undefined;
}

function parseSetting(value: unknown): DriftSetting | undefined {
	const setting = parseChange(value);
	return setting && { ...setting, undone: (value as { undone?: unknown }).undone === true };
}

function parsePlannedSetting(value: unknown): PlannedSetting | undefined {
	const setting = parseChange(value);
	const { forces, later } = value as { forces?: unknown; later?: unknown };
	return setting && { ...setting, ...(forces === true ? { forces } : {}), ...(later === true ? { later } : {}) };
}

/** Only shapes that a cloud portal can be asked for. */
const cloudIds = /^(?:arn:|\/subscriptions\/|projects\/|https:\/\/www\.googleapis\.com\/)[^\s\p{Cc}]+$/u;
function parsePlace(item: Record<string, unknown>): CloudPlace {
	return {
		...(isName(item.cloudId, 1024) && cloudIds.test(item.cloudId) ? { cloudId: item.cloudId } : {}),
		...(isName(item.region, 40) && /^[\w -]+$/.test(item.region) ? { region: item.region } : {}),
	};
}

const plannedActions: ReadonlySet<unknown> = new Set(['create', 'update', 'replace', 'delete']);

/** Strictly parses `planned` of a plan or a check. An older service has none. */
export function parsePlanned(value: unknown): readonly PlannedChange[] | undefined {
	if (!Array.isArray(value)) { return undefined; }
	return value.slice(0, 500).flatMap((item): PlannedChange[] => {
		if (!isRecord(item) || !isName(item.address, 512) || !isName(item.typeName, 128) || !isName(item.name, 128) || !plannedActions.has(item.action)) { return []; }
		return [{
			address: item.address, typeName: item.typeName, name: item.name, action: item.action as PlannedChange['action'],
			...(isName(item.moduleAddress, 512) ? { moduleAddress: item.moduleAddress } : {}),
			...(typeof item.reason === 'string' && /^[a-z_]{1,64}$/.test(item.reason) ? { reason: item.reason } : {}),
			...parsePlace(item),
			settings: Array.isArray(item.settings) ? item.settings.slice(0, 100).map(parsePlannedSetting).filter(setting => setting !== undefined) : [],
		}];
	});
}

const putBacks: ReadonlySet<unknown> = new Set(['create', 'update', 'replace', 'delete']);

/** Strictly parses a `checkCloudDrift` reply. `undefined` when it is not one. */
export function parseCloudDrift(value: unknown): { readonly failed: boolean; readonly problem?: string; readonly resources: readonly DriftResource[]; readonly planned?: readonly PlannedChange[]; readonly truncated: boolean } | undefined {
	if (!isRecord(value) || (value.status !== 'checked' && value.status !== 'failed')) { return undefined; }
	const first = Array.isArray(value.diagnostics) ? value.diagnostics.find(item => isRecord(item) && item.severity === 'error') : undefined;
	const problem = isRecord(first) && isName(first.summary, 1000) ? first.summary : undefined;
	if (value.status === 'failed') { return { failed: true, ...(problem ? { problem } : {}), resources: [], truncated: false }; }
	if (!Array.isArray(value.resources)) { return undefined; }
	let dropped = false;
	const resources = value.resources.slice(0, 500).flatMap((item): DriftResource[] => {
		if (!isRecord(item) || !isName(item.address, 512) || !isName(item.typeName, 128) || !isName(item.name, 128) || (item.change !== 'changed' && item.change !== 'deleted')) { dropped = true; return []; }
		const all = Array.isArray(item.settings) ? item.settings.slice(0, 100).map(parseSetting) : [];
		const settings = all.filter(setting => setting !== undefined);
		dropped ||= settings.length !== all.length;
		return [{ address: item.address, typeName: item.typeName, name: item.name, change: item.change, putBack: putBacks.has(item.putBack) ? item.putBack as DriftResource['putBack'] : 'none', ...parsePlace(item), settings }];
	});
	const planned = parsePlanned(value.planned);
	return { failed: false, resources, ...(planned ? { planned } : {}), truncated: value.truncated === true || dropped };
}

/** Something the next deployment would undo, so a person has to decide about it. */
export function needsDecision(resource: DriftResource): boolean {
	return resource.change === 'deleted' ? resource.putBack === 'create' : resource.settings.some(setting => setting.undone);
}
