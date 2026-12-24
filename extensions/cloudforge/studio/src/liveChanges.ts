/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { agentRef } from './agentCanvas.ts';
import type { Architecture } from './model.ts';
import type { HostCanvasAgentMark } from './webviewBridge.ts';

export interface AgentNewsItem { readonly address: string; readonly label: string; /** There is something to open: a removed block has none. */ readonly shown: boolean }
export interface AgentNewsLine { readonly agent: string; readonly colour: number; readonly state: HostCanvasAgentMark['state']; readonly items: readonly AgentNewsItem[]; readonly more: number }

const SHOWN = 3;

/** One line for each agent, changes before work in progress. */
export function agentNews(architecture: Architecture, marks: readonly HostCanvasAgentMark[]): AgentNewsLine[] {
	if (!marks.length) { return []; }
	const blocks = new Set(architecture.resources.map(item => agentRef(architecture, item.id)));
	const lines = new Map<string, HostCanvasAgentMark[]>();
	for (const mark of marks) { const key = mark.state + mark.agent; lines.set(key, [...lines.get(key) ?? [], mark]); }
	return [...lines.values()].sort((a, b) => Number(b[0].state === 'changed') - Number(a[0].state === 'changed')).slice(0, 4).map(group => ({
		agent: group[0].agent, colour: group[0].colour, state: group[0].state, more: Math.max(0, group.length - SHOWN),
		items: group.slice(0, SHOWN).map(({ address }) => ({ address, label: /^(?:var|output|local)\./.test(address) ? address : address.split('.').slice(-1)[0], shown: blocks.has(address) || /^(?:var|output)\./.test(address) }))
	}));
}
