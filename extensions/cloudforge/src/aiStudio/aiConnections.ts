/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentParts } from './agentParts.ts';
import type { StudioAccount } from './aiStudioModel.ts';
import type { EngineStatus } from './aiStudioView.ts';

/** What the agent settings show about the AI. AI Studio keeps it up to date; no key or token is ever in it. */
export interface AiConnections {
	readonly engine: EngineStatus | { readonly state: 'off' };
	readonly accounts: readonly StudioAccount[];
	/** The setting that lets AI Studio use Claude and ChatGPT subscriptions. */
	readonly subscriptions: boolean;
	/** The model the chat uses now. */
	readonly model?: string;
	/** The model that writes the parts of a project, when it is another one than the chat's. */
	readonly helper?: string;
	/** Names of the agents the person added. */
	readonly ownAgents?: readonly string[];
	/** The skills and tools, which of them are off, and what a message costs. */
	readonly parts?: AgentParts;
}

let current: AiConnections = { engine: { state: 'off' }, accounts: [], subscriptions: true };
const listeners = new Set<() => void>();

export const aiConnections = {
	get current(): AiConnections { return current; },
	update(next: AiConnections): void {
		if (JSON.stringify(next) === JSON.stringify(current)) { return; }
		current = next;
		for (const listener of listeners) { listener(); }
	},
	onDidChange(listener: () => void): { dispose(): void } {
		listeners.add(listener);
		return { dispose: () => { listeners.delete(listener); } };
	}
};

/** The buttons of the agent settings that AI Studio carries out. */
export const AI_CONNECTION_ACTIONS = ['check', 'claudeLogin', 'signInChatGPT', 'restart', 'copyProblem', 'openSettings', 'helperModel', 'addAgent', 'agentsFolder'] as const;
export type AiConnectionAction = typeof AI_CONNECTION_ACTIONS[number];
