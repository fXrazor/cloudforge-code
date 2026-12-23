/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const key = 'cloudforge.lineWidth';
export const newLineWidth = 2;

/** The thickness last picked for a line; new lines start with it. */
export function storedLineWidth(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
	try { const value = Number(storage?.getItem(key)); return value >= 1 && value <= 12 ? value : newLineWidth; } catch { return newLineWidth; }
}

export function rememberLineWidth(width: number, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
	try { storage?.setItem(key, String(width)); } catch { /* The choice still applies to this line. */ }
}
