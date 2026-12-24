/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { agentRef } from './agentCanvas.ts';
import type { Architecture } from './model.ts';
import { terraformCode } from './terraformProjection.ts';
import type { HostCanvasAgentMark } from './webviewBridge.ts';

/** One block, variable or output that an agent holds or changed, with the design before that and when its mark was last there. */
export interface AgentEdit extends HostCanvasAgentMark { readonly base: Architecture; readonly after: Architecture }
export interface AgentNewsItem { readonly address: string; readonly label: string; /** There is something to open: a removed block has none. */ readonly shown: boolean }
export interface AgentNewsLine { readonly agent: string; readonly colour: number; readonly state: HostCanvasAgentMark['state']; readonly items: readonly AgentNewsItem[]; readonly more: number }

const SHOWN = 3;
const KEPT = 40;

const find = (architecture: Architecture, address: string) => architecture.resources.find(item => agentRef(architecture, item.id) === address);

/** What the design says at an address. Outputs are not part of the drawing, so only the agent's own word counts for them. */
function said(architecture: Architecture, address: string): string {
	if (address.startsWith('var.')) { return JSON.stringify(architecture.variables?.find(item => item.name === address.slice(4)) ?? ''); }
	const resource = find(architecture, address);
	return resource ? terraformCode(architecture, resource.id) : '';
}

/**
 * Follows the marks. A mark on the canvas goes after some seconds, but a change stays on this list until the person
 * closes it. What an agent only held and never changed goes with its mark.
 */
export function followEdits(edits: readonly AgentEdit[], marks: readonly HostCanvasAgentMark[], architecture: Architecture): readonly AgentEdit[] {
	if (!edits.length && !marks.length) { return edits; }
	const known = new Map(edits.map(edit => [edit.address, edit]));
	const marked = new Map(marks.map(mark => [mark.address, mark]));
	const next: AgentEdit[] = [];
	// The marks start with the newest change, this list ends with it.
	for (const address of new Set([...known.keys(), ...[...marked.keys()].reverse()])) {
		const edit = known.get(address); const mark = marked.get(address);
		const base = edit?.base ?? architecture;
		const changed = edit?.state === 'changed' || mark?.state === 'changed' || (base !== architecture && said(base, address) !== said(architecture, address));
		if (!changed && !mark) { continue; }
		next.push({ address, agent: mark?.agent ?? edit!.agent, colour: mark?.colour ?? edit!.colour, state: changed ? 'changed' : 'working', base, after: mark ? architecture : edit!.after });
	}
	const kept = next.slice(-KEPT);
	return kept.length === edits.length && kept.every((edit, i) => edit.address === edits[i].address && edit.agent === edits[i].agent && edit.colour === edits[i].colour && edit.state === edits[i].state && edit.base === edits[i].base && edit.after === edits[i].after) ? edits : kept;
}

/** One line for each agent, changes before work in progress. */
export function agentNews(architecture: Architecture, edits: readonly HostCanvasAgentMark[]): AgentNewsLine[] {
	if (!edits.length) { return []; }
	const blocks = new Set(architecture.resources.map(item => agentRef(architecture, item.id)));
	const lines = new Map<string, HostCanvasAgentMark[]>();
	for (const edit of edits) { const key = edit.state + edit.agent; lines.set(key, [...lines.get(key) ?? [], edit]); }
	// The newest change is the one to see first.
	return [...lines.values()].sort((a, b) => Number(b[0].state === 'changed') - Number(a[0].state === 'changed')).slice(0, 4).map(group => ({
		agent: group[0].agent, colour: group[0].colour, state: group[0].state, more: Math.max(0, group.length - SHOWN),
		items: group.slice(-SHOWN).reverse().map(({ address }) => ({ address, label: /^(?:var|output|local)\./.test(address) ? address : address.split('.').slice(-1)[0], shown: blocks.has(address) || /^(?:var|output)\./.test(address) }))
	}));
}

/** The code of a block before and after an agent changed it. Undefined when the agent added it or did not touch it. */
export function codeBefore(edits: readonly AgentEdit[], architecture: Architecture, id: string | undefined, schemas?: Parameters<typeof terraformCode>[3]): { readonly agent: string; readonly code: string; readonly after: string } | undefined {
	const address = id && agentRef(architecture, id);
	const edit = address ? edits.find(item => item.address === address && item.state === 'changed') : undefined;
	const old = edit && find(edit.base, edit.address);
	const now = edit && find(edit.after, edit.address);
	return old && now && { agent: edit.agent, code: terraformCode(edit.base, old.id, undefined, schemas), after: terraformCode(edit.after, now.id, undefined, schemas) };
}

/** The lines of `after`, counted from 1, that `before` does not have in this order. */
export function changedLines(before: string, after: string): number[] {
	const a = before.split('\n'); const b = after.split('\n');
	if (a.length * b.length > 1_000_000) { return []; }
	const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) { for (let j = b.length - 1; j >= 0; j--) { same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]); } }
	const lines: number[] = [];
	for (let i = 0, j = 0; j < b.length;) {
		if (i < a.length && a[i] === b[j]) { i++; j++; }
		else if (i < a.length && same[i + 1][j] >= same[i][j + 1]) { i++; }
		else { if (b[j].trim()) { lines.push(j + 1); } j++; }
	}
	return lines;
}
