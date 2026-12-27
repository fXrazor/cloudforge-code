/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useSyncExternalStore } from 'react';
import { firstChoice, type FromGraphView, type GraphChoice, type ProjectGraph, type ToGraphView } from '../../../src/projectGraph/projectGraphModel.ts';

declare const acquireVsCodeApi: undefined | (() => { postMessage(message: unknown): void });
let held: ReturnType<NonNullable<typeof acquireVsCodeApi>> | undefined;
/** Asked for on first use: the browser preview puts its own in place first. */
const api = () => held ??= typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
export const post = (message: FromGraphView) => { api()?.postMessage(message); };

interface Shown { readonly state: 'reading' | 'none' | 'failed' | 'graph'; readonly graph?: ProjectGraph; readonly open?: string; readonly choice: GraphChoice }
let shown: Shown = { state: 'reading', choice: firstChoice }; const listeners = new Set<() => void>();
const set = (next: Partial<Shown>) => { shown = { ...shown, ...next }; for (const listener of listeners) { listener(); } };
window.addEventListener('message', (event: MessageEvent<ToGraphView>) => {
	const message = event.data;
	switch (message?.type) {
		case 'graph': set({ state: 'graph', graph: message.graph.stamp === shown.graph?.stamp ? shown.graph : message.graph, open: message.open }); return;
		case 'choice': set({ choice: message.choice }); return;
		case 'none': case 'failed': case 'reading': set({ state: message.type, graph: undefined }); return;
	}
});
export const useShown = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => shown);
export function choose(next: Partial<GraphChoice>): void { const choice = { ...shown.choice, ...next }; set({ choice }); post({ type: 'choice', choice }); }
