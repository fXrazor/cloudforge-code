/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Photoshop-style history for one architecture.
// A small save is one step. A template import or multi-file save is one step.
// Choosing an earlier step undoes every later step, which is the one-step revert
// of a large change when that change is the step directly above.

import type { RecoverySnapshot } from '../project/architectureWorkflows';

export interface HistoryOperation {
	readonly id: string;
	readonly architectureName: string;
	readonly at: number;
	readonly label: string;
	/** Files this step added. Reverting the step removes them. */
	readonly createdFiles: readonly string[];
	/** Stage 16 snapshots of files this step replaced. Restoring them undoes the replacement. */
	readonly snapshotIds: readonly string[];
}

/** One row in the inspector History tab. No file contents and no snapshot ids. */
export interface HistoryPanelRow {
	readonly id: string;
	readonly at: number;
	readonly label: string;
	readonly detail: string;
}

export interface HistoryStep {
	readonly id: string;
	readonly at: number;
	readonly kind: 'edit' | 'operation';
	readonly label: string;
	readonly detail: string;
	readonly snapshotIds: readonly string[];
	readonly createdFiles: readonly string[];
}

export interface RevertPlan {
	readonly restores: readonly string[];
	readonly deletes: readonly string[];
}

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** A file name that may be deleted as part of reverting a step. */
export function isSafeHistoryFile(name: string): boolean {
	if (!FILE_NAME.test(name) || name.includes('..')) {
		return false;
	}
	const lower = name.toLowerCase();
	if (lower.includes('.tfstate') || lower.endsWith('.lock.hcl')) {
		return false;
	}
	return lower.endsWith('.tf') || lower.endsWith('.tf.json') || lower.endsWith('.tofu') || lower.endsWith('.tfvars');
}

/** Snapshots taken for this save, so a multi-file save can be one step instead of many rows. */
export function snapshotsSince(snapshots: readonly RecoverySnapshot[], startedAt: number, fileNames: readonly string[]): readonly string[] {
	const wanted = new Set(fileNames.map(name => name.toLowerCase()));
	const floor = startedAt - 1_500;
	return snapshots
		.filter(snapshot => snapshot.createdAt >= floor && wanted.has(snapshot.fileName.toLowerCase()))
		.map(snapshot => snapshot.snapshotId);
}

export function stepDetail(created: number, changed: number): string {
	if (created > 0 && changed > 0) {
		return `+${created} ~${changed}`;
	}
	if (created > 0) {
		return `+${created}`;
	}
	if (changed > 0) {
		return `~${changed}`;
	}
	return '1 file';
}

/** Newest first. Snapshots claimed by an operation are not also listed as small edits. */
export function buildHistorySteps(snapshots: readonly RecoverySnapshot[], operations: readonly HistoryOperation[], architectureName: string): readonly HistoryStep[] {
	const mine = operations.filter(operation => operation.architectureName === architectureName);
	const claimed = new Set(mine.flatMap(operation => operation.snapshotIds));
	const edits: HistoryStep[] = snapshots.filter(snapshot => !claimed.has(snapshot.snapshotId)).map(snapshot => ({
		id: snapshot.snapshotId,
		at: snapshot.createdAt,
		kind: 'edit',
		label: `Saved ${snapshot.fileName}`,
		detail: '1 file',
		snapshotIds: [snapshot.snapshotId],
		createdFiles: [],
	}));
	const grouped: HistoryStep[] = mine.map(operation => {
		const createdFiles = operation.createdFiles.filter(isSafeHistoryFile);
		return {
			id: operation.id,
			at: operation.at,
			kind: 'operation' as const,
			label: operation.label,
			detail: stepDetail(createdFiles.length, operation.snapshotIds.length),
			snapshotIds: operation.snapshotIds,
			createdFiles,
		};
	});
	return [...edits, ...grouped].sort((left, right) => right.at - left.at || (left.kind === 'operation' ? -1 : 1));
}

/** The inspector shows the same steps as the Timeline, without the file copies. */
export function historyPanelRows(steps: readonly HistoryStep[]): readonly HistoryPanelRow[] {
	return steps.map(step => ({ id: step.id, at: step.at, label: step.label, detail: step.detail }));
}

export function stepsForFile(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[], fileName: string): readonly HistoryStep[] {
	const wanted = fileName.toLowerCase();
	const names = new Map(snapshots.map(snapshot => [snapshot.snapshotId, snapshot.fileName.toLowerCase()]));
	return steps.filter(step => step.createdFiles.some(name => name.toLowerCase() === wanted)
		|| step.snapshotIds.some(id => names.get(id) === wanted));
}

function planFor(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[]): RevertPlan {
	const ids = new Set(steps.flatMap(step => step.snapshotIds));
	const oldest = new Map<string, RecoverySnapshot>();
	for (const snapshot of snapshots) {
		if (!ids.has(snapshot.snapshotId)) {
			continue;
		}
		const key = snapshot.fileName.toLowerCase();
		const previous = oldest.get(key);
		if (!previous || snapshot.createdAt < previous.createdAt) {
			oldest.set(key, snapshot);
		}
	}
	const deletes: string[] = [];
	for (const step of steps) {
		for (const name of step.createdFiles) {
			if (isSafeHistoryFile(name) && !deletes.includes(name)) {
				deletes.push(name);
			}
		}
	}
	return { restores: [...oldest.values()].map(snapshot => snapshot.snapshotId), deletes };
}

/** Undo every step newer than the one the user clicked. The clicked step stays. */
export function planJump(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[], targetId: string): RevertPlan | undefined {
	const target = steps.find(step => step.id === targetId);
	if (!target) {
		return undefined;
	}
	return planFor(steps.filter(step => step.at > target.at), snapshots);
}

/** Undo only this step. Used from the row menu on a large change. */
export function planUndoOne(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[], targetId: string): RevertPlan | undefined {
	const target = steps.find(step => step.id === targetId);
	if (!target) {
		return undefined;
	}
	return planFor([target], snapshots);
}

/** A rename moves the architecture folder. Steps stay with it under the new name. */
export function renameHistoryOperations(operations: readonly HistoryOperation[], from: string, to: string): readonly HistoryOperation[] {
	if (!from || !to || from === to) {
		return operations;
	}
	let changed = false;
	const next = operations.map(operation => {
		if (operation.architectureName !== from) {
			return operation;
		}
		changed = true;
		return { ...operation, architectureName: to };
	});
	return changed ? next : operations;
}

export function parseHistoryOperations(value: unknown): readonly HistoryOperation[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const operations: HistoryOperation[] = [];
	for (const item of value.slice(0, 80)) {
		if (
			typeof item !== 'object' || item === null
			|| typeof (item as HistoryOperation).id !== 'string'
			|| typeof (item as HistoryOperation).architectureName !== 'string'
			|| typeof (item as HistoryOperation).at !== 'number'
			|| typeof (item as HistoryOperation).label !== 'string'
			|| !Array.isArray((item as HistoryOperation).createdFiles)
			|| !Array.isArray((item as HistoryOperation).snapshotIds)
		) {
			continue;
		}
		const operation = item as HistoryOperation;
		operations.push({
			id: operation.id.slice(0, 80),
			architectureName: operation.architectureName.slice(0, 120),
			at: operation.at,
			label: operation.label.slice(0, 160),
			createdFiles: operation.createdFiles.filter(isSafeHistoryFile).slice(0, 64),
			snapshotIds: operation.snapshotIds.filter(id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)).slice(0, 64),
		});
	}
	return operations;
}
