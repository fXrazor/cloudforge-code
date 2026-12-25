/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Changes that agents hand in from the CloudForge Agents window. Most models there answer without passing CloudForge, so
// nothing said a change had come in, and the person had to press Refresh to see it. Pure, tested with `node --test`.

import type { WaitingChange } from './aiStudioModel.ts';

export interface AgentChangesHost<T> {
	/** The changes that wait in the open architecture. */
	waiting(): Promise<{ readonly architectureId: string; readonly changes: readonly T[] } | undefined>;
	/** The chat shows its own changes in the conversation. */
	inChat(id: string): boolean;
	/** Puts the change on the canvas. False when a person has to look at it first. */
	land(change: T): Promise<boolean>;
	/** Tells the person that a change waits for them. */
	offer(change: T): void;
}

export class AgentChanges<T extends { readonly id: string } = WaitingChange> {
	private readonly seen = new Map<string, Set<string>>();
	private readonly host: AgentChangesHost<T>;

	constructor(host: AgentChangesHost<T>) { this.host = host; }

	/** Takes what came in since the last look. What waited already at the first look at an architecture is old. */
	async look(): Promise<void> {
		const found = await this.host.waiting();
		if (!found) { return; }
		const seen = this.seen.get(found.architectureId);
		this.seen.set(found.architectureId, new Set([...seen ?? [], ...found.changes.map(change => change.id)]));
		if (!seen) { return; }
		for (const change of found.changes) {
			if (seen.has(change.id) || this.host.inChat(change.id)) { continue; }
			if (!await this.host.land(change)) { this.host.offer(change); }
		}
	}
}
