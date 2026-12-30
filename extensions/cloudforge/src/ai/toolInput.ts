/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A piece of a tool call's input, as the model writes it. */
export interface ToolInputPiece { readonly id: string; readonly name: string; readonly text: string }

type Listener = (piece: ToolInputPiece) => void;

/** The model option that carries a listener's key. Only CloudForge's own models get it. */
const OPTION = 'cloudforgeToolInput';
const listeners = new Map<string, Listener>();
let next = 1;

/**
 * Hears a tool call's input while the model writes it. The editor's model API hands over a tool call only once it is
 * complete, and for a whole design that takes the better part of a minute in which nothing would show.
 */
export function listenToToolInput(listener: Listener): { readonly modelOptions: Record<string, unknown>; dispose(): void } {
	const key = `tool-input-${next++}`;
	listeners.set(key, listener);
	return { modelOptions: { [OPTION]: key }, dispose: () => { listeners.delete(key); } };
}

/** Whoever listens to this request, if anyone does. */
export function toolInputListener(modelOptions: Readonly<Record<string, unknown>> | undefined): Listener | undefined {
	const key = modelOptions?.[OPTION];
	return typeof key === 'string' ? listeners.get(key) : undefined;
}

/** Passes on what is new in a tool call, once its name is known. */
export class ToolInputFeed {
	private readonly sent = new Map<string, number>();
	private readonly listener: Listener | undefined;

	constructor(listener: Listener | undefined) { this.listener = listener; }

	grown(call: { readonly id: string; readonly name: string; readonly args: string }): void {
		const from = this.sent.get(call.id) ?? 0;
		if (!this.listener || !call.name || call.args.length <= from) { return; }
		this.sent.set(call.id, call.args.length);
		this.listener({ id: call.id, name: call.name, text: call.args.slice(from) });
	}
}
