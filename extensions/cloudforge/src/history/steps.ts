/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Photoshop-style history for one architecture.
// A small save is one step. A template import or multi-file save is one step.
// Undo reverts only the chosen step. Other steps stay.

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

/** One row in the inspector History tab. File names only. No contents and no snapshot ids. */
export interface HistoryPanelRow {
	readonly id: string;
	readonly at: number;
	readonly label: string;
	readonly detail: string;
	readonly added: readonly string[];
	readonly changed: readonly string[];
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

/** File names on one step. Added files come from the operation. Changed files come from the snapshot metadata. */
export function filesOnStep(step: HistoryStep, snapshots: readonly RecoverySnapshot[]): { readonly added: readonly string[]; readonly changed: readonly string[] } {
	const added = step.createdFiles.filter(isSafeHistoryFile);
	const addedNames = new Set(added.map(name => name.toLowerCase()));
	const byId = new Map(snapshots.map(snapshot => [snapshot.snapshotId, snapshot.fileName]));
	const changed: string[] = [];
	for (const id of step.snapshotIds) {
		const name = byId.get(id);
		if (!name || !isSafeHistoryFile(name) || addedNames.has(name.toLowerCase())) {
			continue;
		}
		if (!changed.some(existing => existing.toLowerCase() === name.toLowerCase())) {
			changed.push(name);
		}
	}
	return { added, changed };
}

/** The inspector shows the same steps as the Timeline, without the file copies. */
export function historyPanelRows(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[] = []): readonly HistoryPanelRow[] {
	return steps.map(step => {
		const files = filesOnStep(step, snapshots);
		return { id: step.id, at: step.at, label: step.label, detail: step.detail, added: files.added, changed: files.changed };
	});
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

export type HistoryCompareTarget =
	| { readonly kind: 'current' }
	| { readonly kind: 'added' }
	| { readonly kind: 'saved'; readonly snapshotId: string }
	| { readonly kind: 'missing' };

/**
 * Which saved copy a file click should show.
 * No step means the current file. A step that only added the file has no older bytes.
 * Absent step never falls through to the newest snapshot.
 */
export function historyCompareTarget(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[], stepId: string | undefined, fileName: string): HistoryCompareTarget {
	if (!stepId) {
		return { kind: 'current' };
	}
	const step = steps.find(item => item.id === stepId);
	if (!step) {
		return { kind: 'missing' };
	}
	const wanted = fileName.toLowerCase();
	const matches = snapshots.filter(snapshot => step.snapshotIds.includes(snapshot.snapshotId) && snapshot.fileName.toLowerCase() === wanted);
	if (matches.length > 0) {
		const oldest = matches.reduce((best, snapshot) => snapshot.createdAt < best.createdAt ? snapshot : best);
		return { kind: 'saved', snapshotId: oldest.snapshotId };
	}
	if (step.createdFiles.some(name => name.toLowerCase() === wanted)) {
		return { kind: 'added' };
	}
	return { kind: 'missing' };
}

/** One file of a step as a before/after pair. No `before` means the step added it. No `after` means the file on disk. */
export interface HistoryFileChange {
	readonly fileName: string;
	readonly before?: string;
	readonly after?: string;
}

/**
 * What one step changed, file by file, for a changes editor. Before is the copy the step kept.
 * After is the next copy of that file kept by a later save or restore, else the current file.
 */
export function historyStepChanges(steps: readonly HistoryStep[], snapshots: readonly RecoverySnapshot[], stepId: string): readonly HistoryFileChange[] | undefined {
	const step = steps.find(item => item.id === stepId);
	if (!step) {
		return undefined;
	}
	const { added, changed } = filesOnStep(step, snapshots);
	return [...added, ...changed].map(fileName => {
		const wanted = fileName.toLowerCase();
		const ofFile = snapshots.filter(snapshot => snapshot.fileName.toLowerCase() === wanted);
		const own = ofFile.filter(snapshot => step.snapshotIds.includes(snapshot.snapshotId));
		const before = own.reduce<RecoverySnapshot | undefined>((best, snapshot) => !best || snapshot.createdAt < best.createdAt ? snapshot : best, undefined);
		const since = Math.max(step.at, ...own.map(snapshot => snapshot.createdAt));
		const after = ofFile
			.filter(snapshot => !step.snapshotIds.includes(snapshot.snapshotId) && snapshot.createdAt > since)
			.reduce<RecoverySnapshot | undefined>((best, snapshot) => !best || snapshot.createdAt < best.createdAt ? snapshot : best, undefined);
		return { fileName, before: added.includes(fileName) ? undefined : before?.snapshotId, after: after?.snapshotId };
	});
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

/** Grouped steps kept per architecture. Stage 16 keeps 200 file copies per architecture. */
export const MAX_OPERATIONS_PER_ARCHITECTURE = 80;
/** Ceiling across the project, so the workspace record stays small. */
export const MAX_OPERATIONS_TOTAL = 400;

/**
 * Newest first, at most {@link MAX_OPERATIONS_PER_ARCHITECTURE} per architecture. A cap shared by every
 * architecture would let a busy architecture push another architecture's grouped steps out.
 */
export function keepOperations(operations: readonly HistoryOperation[]): readonly HistoryOperation[] {
	const counts = new Map<string, number>();
	const kept: HistoryOperation[] = [];
	for (const operation of [...operations].sort((left, right) => right.at - left.at)) {
		const key = operation.architectureName.toLowerCase();
		const count = counts.get(key) ?? 0;
		if (count >= MAX_OPERATIONS_PER_ARCHITECTURE) {
			continue;
		}
		counts.set(key, count + 1);
		kept.push(operation);
		if (kept.length >= MAX_OPERATIONS_TOTAL) {
			break;
		}
	}
	return kept;
}

export function parseHistoryOperations(value: unknown): readonly HistoryOperation[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const operations: HistoryOperation[] = [];
	for (const item of value.slice(0, MAX_OPERATIONS_TOTAL)) {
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
