/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * A 1-based line or column that the caller may leave out. Command arguments cross from the extension
 * host as JSON, where an argument left `undefined` arrives as `null`, so both mean "not given".
 */
export function isOptionalSourcePosition(value: unknown): value is number | undefined | null {
	return value === undefined || value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1);
}
