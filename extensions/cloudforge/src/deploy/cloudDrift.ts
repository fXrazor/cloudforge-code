/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * What someone changed in the cloud outside CloudForge: the strict parser for the service's
 * `checkCloudDrift`, and the view the canvas gets. No `vscode` import, so the Studio shares it.
 */

export type DriftScalar = string | number | boolean | null;
export type DriftValue = DriftScalar | readonly DriftScalar[];
export type DriftBlock = Readonly<Record<string, DriftValue>>;

export interface DriftSetting {
	/** `['instance_type']`, `['tags', 'env']`, `['root_block_device', 'volume_size']`. */
	readonly path: readonly string[];
	/** The next deployment changes it back. Otherwise the files agree, or say nothing about it. */
	readonly undone: boolean;
	readonly before?: DriftValue;
	readonly after?: DriftValue;
	/** Blocks, such as firewall rules, that are gone or new. */
	readonly removed?: readonly DriftBlock[];
	readonly added?: readonly DriftBlock[];
	/** Changed, but its value is a secret or too long to show. */
	readonly without?: 'secret' | 'long';
}

export interface DriftResource {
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
	readonly resources: readonly DriftResource[];
	readonly truncated?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const isScalar = (value: unknown): value is DriftScalar => value === null || typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value.length <= 1000);
const isValue = (value: unknown): value is DriftValue => isScalar(value) || (Array.isArray(value) && value.length <= 50 && value.every(isScalar));
const isBlocks = (value: unknown): value is DriftBlock[] => Array.isArray(value) && value.length <= 50 && value.every(item => isRecord(item) && Object.values(item).every(isValue));

function parseSetting(value: unknown): DriftSetting | undefined {
	if (!isRecord(value) || !Array.isArray(value.path) || !value.path.length || value.path.length > 8 || !value.path.every(part => isName(part, 128))) { return undefined; }
	const setting = { path: value.path as string[], undone: value.undone === true };
	if (value.hidden === true) { return { ...setting, without: 'secret' }; }
	if (value.long === true) { return { ...setting, without: 'long' }; }
	if (isBlocks(value.removed) && isBlocks(value.added)) { return { ...setting, removed: value.removed, added: value.added }; }
	return isValue(value.before) && isValue(value.after) ? { ...setting, before: value.before, after: value.after } : undefined;
}

const putBacks: ReadonlySet<unknown> = new Set(['create', 'update', 'replace', 'delete']);

/** Strictly parses a `checkCloudDrift` reply. `undefined` when it is not one. */
export function parseCloudDrift(value: unknown): { readonly failed: boolean; readonly problem?: string; readonly resources: readonly DriftResource[]; readonly truncated: boolean } | undefined {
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
		return [{ address: item.address, typeName: item.typeName, name: item.name, change: item.change, putBack: putBacks.has(item.putBack) ? item.putBack as DriftResource['putBack'] : 'none', settings }];
	});
	return { failed: false, resources, truncated: value.truncated === true || dropped };
}

/** Something the next deployment would undo, so a person has to decide about it. */
export function needsDecision(resource: DriftResource): boolean {
	return resource.change === 'deleted' ? resource.putBack === 'create' : resource.settings.some(setting => setting.undone);
}
