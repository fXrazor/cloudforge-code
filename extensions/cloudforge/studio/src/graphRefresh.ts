/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** What one graph message may change while Studio is open. */
export interface OpenGraphRefresh {
	/** Drop schemas, forms, modules and the sketch. Only a different architecture does this. */
	readonly rebuild: boolean;
	/** Put back the saved camera, theme and inspector. A file update keeps the screen where it is. */
	readonly restoreView: boolean;
	/** Say "Loaded" in the status line. */
	readonly announce: boolean;
}

/**
 * A save, including the autosave after a delete, sends a new graph for the same architecture.
 * That update keeps the open studio. Opening another architecture rebuilds it.
 */
export function openGraphRefresh(openArchitectureId: string | undefined, nextArchitectureId: string): OpenGraphRefresh {
	const same = openArchitectureId !== undefined && openArchitectureId === nextArchitectureId;
	return { rebuild: !same, restoreView: !same, announce: !same };
}
