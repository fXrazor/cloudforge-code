/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forge History is scoped to the architecture that is open. The Timeline must not mix
// snapshots from another architecture in the same project, even when file names match.

import type { RecoverySnapshot } from '../project/architectureWorkflows';

/** A path belongs to an architecture only when it sits in `architectures/<name>/`. */
export function fileBelongsToArchitecture(filePath: string, architectureName: string): boolean {
	if (!architectureName || /[\\/]/.test(architectureName)) {
		return false;
	}
	const parts = filePath.split(/[/\\]/);
	const index = parts.findIndex(part => part.toLowerCase() === 'architectures');
	const folder = index >= 0 ? parts[index + 1] : undefined;
	return folder !== undefined && folder.toLowerCase() === architectureName.toLowerCase();
}

/** The folder under `architectures/`, which is the architecture's display name. */
export function architectureFolderName(filePath: string): string | undefined {
	const parts = filePath.split(/[/\\]/);
	const index = parts.findIndex(part => part.toLowerCase() === 'architectures');
	const folder = index >= 0 ? parts[index + 1] : undefined;
	if (!folder || folder === '.' || folder === '..') {
		return undefined;
	}
	return folder;
}

export type WorkingCopyTone = 'work' | 'warning';

/**
 * The same words the canvas uses for a live projection.
 * `saved` is not a working-copy row. A warning is still that one row.
 */
export function workingCopyStatus(
	status: 'saved' | 'live' | 'partial' | 'invalid' | 'stale' | 'unavailable',
	incomplete: boolean,
): { readonly detail: string; readonly tone: WorkingCopyTone } | undefined {
	switch (status) {
		case 'saved':
			return undefined;
		case 'live':
			return { detail: 'Live unsaved', tone: 'work' };
		case 'partial':
			return { detail: incomplete ? 'Partial live (incomplete)' : 'Partial live', tone: 'work' };
		case 'invalid':
			return { detail: 'Stale · syntax error', tone: 'warning' };
		case 'stale':
			return { detail: 'Stale · refreshing', tone: 'warning' };
		case 'unavailable':
			return { detail: 'Live sync unavailable', tone: 'warning' };
		default: {
			const unreachable: never = status;
			return unreachable;
		}
	}
}

/** Dirty Terraform files inside one architecture. Names only, in editor order. */
export function workingCopyFiles(architectureName: string, documents: readonly { readonly path: string; readonly dirty: boolean }[]): readonly string[] {
	const names: string[] = [];
	for (const document of documents) {
		if (!document.dirty || !fileBelongsToArchitecture(document.path, architectureName)) {
			continue;
		}
		const fileName = historyFileName(document.path);
		if (!fileName || names.some(name => name.toLowerCase() === fileName.toLowerCase())) {
			continue;
		}
		names.push(fileName);
	}
	return names;
}

/** File name of a Terraform document, or undefined when the Timeline should ignore the resource. */
export function historyFileName(filePath: string): string | undefined {
	const name = filePath.split(/[/\\]/).pop();
	if (!name || name.includes('..')) {
		return undefined;
	}
	const lower = name.toLowerCase();
	if (lower.endsWith('.tf.json') || lower.endsWith('.tf') || lower.endsWith('.tofu') || lower.endsWith('.tfvars')) {
		return name;
	}
	return undefined;
}

/** The Timeline row menu only receives the item. The click command already carries the architecture. */
export function revertTargetFromTimelineItem(item: unknown): { readonly id?: string; readonly architectureId?: string; readonly architectureName?: string } {
	if (!item || typeof item !== 'object') {
		return {};
	}
	const record = item as { id?: unknown; command?: { arguments?: unknown[] } };
	const args = record.command?.arguments;
	if (Array.isArray(args) && typeof args[0] === 'string') {
		return {
			id: args[0],
			architectureId: typeof args[1] === 'string' ? args[1] : undefined,
			architectureName: typeof args[2] === 'string' ? args[2] : undefined,
		};
	}
	return { id: typeof record.id === 'string' ? record.id : undefined };
}

export interface HistoryViewScope {
	readonly kind: 'architecture' | 'file';
	readonly title: string;
	readonly fileName?: string;
	readonly restore: string;
}

/** The open architecture, narrowed to the active editor when that file is inside it. */
export function historyViewScope(architectureName: string, activeFilePath?: string): HistoryViewScope {
	const fileName = activeFilePath ? historyFileName(activeFilePath) : undefined;
	if (architectureName && fileName && activeFilePath && fileBelongsToArchitecture(activeFilePath, architectureName)) {
		return {
			kind: 'file',
			title: fileName,
			fileName,
			restore: `Undo puts ${fileName} back. Other files in ${architectureName} stay.`,
		};
	}
	const title = architectureName || 'This architecture';
	return {
		kind: 'architecture',
		title,
		restore: `Undo puts that save back in ${title}. Other saves stay.`,
	};
}

/**
 * Snapshots for one file in the active architecture. `fileName` undefined keeps the whole
 * architecture list, which the service already returns newest first.
 */
export function historyItemsForFile(snapshots: readonly RecoverySnapshot[], fileName: string | undefined): readonly RecoverySnapshot[] {
	if (!fileName) {
		return snapshots;
	}
	const wanted = fileName.toLowerCase();
	return snapshots.filter(snapshot => snapshot.fileName.toLowerCase() === wanted);
}
