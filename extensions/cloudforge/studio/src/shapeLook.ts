/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { shapeLooks, type ShapeLookId } from './shapes.ts';

const key = 'cloudforge.shapeLook';

/** The colours last picked in the shapes panel; black and white until someone picks. */
export function storedShapeLook(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ShapeLookId {
	try { const value = storage?.getItem(key); return shapeLooks.find(look => look.id === value)?.id ?? 'outline'; } catch { return 'outline'; }
}

export function rememberShapeLook(look: ShapeLookId, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
	try { storage?.setItem(key, look); } catch { /* The choice still applies to this panel. */ }
}
