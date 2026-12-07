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

/** File name of a Terraform document, or undefined when the Timeline should ignore the resource. */
export function historyFileName(filePath: string): string | undefined {
	const name = filePath.split(/[/\\]/).pop();
	if (!name || !name.toLowerCase().endsWith('.tf') || name.includes('..')) {
		return undefined;
	}
	return name;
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
