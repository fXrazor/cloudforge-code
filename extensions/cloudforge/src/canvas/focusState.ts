/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** `CloudForgeFocusState` of cloudForgeCanvas.contribution.ts in the workbench, which is the only place that decides it. */
export interface FocusState {
	/** Zen Mode of the main window, however it was turned on. */
	readonly zen: boolean;
	/** Turned on from the canvas, which also hides the tabs. */
	readonly fromCanvas: boolean;
	/** The editor columns that have their whole window. */
	readonly columns: readonly number[];
}

export function parseFocusState(value: unknown): FocusState {
	const { zen, fromCanvas, columns } = (value ?? {}) as Partial<Record<keyof FocusState, unknown>>;
	return {
		zen: zen === true,
		fromCanvas: zen === true && fromCanvas === true,
		columns: Array.isArray(columns) ? columns.filter((column): column is number => typeof column === 'number') : [],
	};
}

/** A canvas that is not open yet will open in the main window. */
export function hasFocusMode(state: FocusState, column: number | undefined): boolean {
	return column === undefined ? state.zen : state.columns.includes(column);
}
