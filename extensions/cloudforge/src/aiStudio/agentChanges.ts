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
	/** Everything that waits for the person now, on every look. What is not in it any more was answered or is out of date. */
	offer(changes: readonly T[]): void;
	/** Puts a change on the canvas that the person said yes to in the chat with its agent. */
	carryOut?(change: T): Promise<void>;
}

export class AgentChanges<T extends { readonly id: string; readonly asked?: string } = WaitingChange> {
	private readonly seen = new Map<string, Set<string>>();
	private readonly carried = new Set<string>();
	private readonly host: AgentChangesHost<T>;

	constructor(host: AgentChangesHost<T>) { this.host = host; }

	/** False until the first look at an architecture. */
	knows(architectureId: string): boolean { return this.seen.has(architectureId); }

	/**
	 * Takes what came in since the last look. What waited already at the first look at an architecture is old: it is offered
	 * and never lands by itself. With `yesOnly` only a yes from the chat counts, because the chat still works on the rest.
	 */
	async look(yesOnly = false): Promise<void> {
		const found = await this.host.waiting();
		if (!found) { return; }
		const waiting: T[] = [];
		for (const change of found.changes) {
			const yes = change.asked && `${change.id} ${change.asked}`;
			if (yes && this.host.carryOut) {
				if (this.carried.has(yes)) { continue; }
				this.carried.add(yes);
				await this.host.carryOut(change);
			} else { waiting.push(change); }
		}
		if (yesOnly) { return; }
		const seen = this.seen.get(found.architectureId);
		this.seen.set(found.architectureId, new Set([...seen ?? [], ...waiting.map(change => change.id)]));
		const left: T[] = [];
		for (const change of waiting) {
			if (this.host.inChat(change.id)) { continue; }
			if (!seen || seen.has(change.id) || !await this.host.land(change)) { left.push(change); }
		}
		this.host.offer(left);
	}
}
