/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface SnappedSize { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/**
 * The one resize that is going on. React Flow reports the pointer's own size when it ends, so the size
 * the guides settled on is kept here for the resizer to hand over instead.
 */
export const resizeSnap: { id?: string; /** Proportions are kept, so no edge can snap by itself. */ locked?: boolean; size?: SnappedSize } = {};
