/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Stands in for the editor in the browser preview. It has to run before the documents pages load.
export const bridge: { receive: (message: unknown) => void } = { receive: () => undefined };
let state: unknown; (window as unknown as { acquireVsCodeApi: unknown }).acquireVsCodeApi = () => ({ postMessage: (message: unknown) => { queueMicrotask(() => bridge.receive(message)); }, getState: () => state, setState: (next: unknown) => { state = next; } });
