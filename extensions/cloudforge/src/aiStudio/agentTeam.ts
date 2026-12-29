/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The agents that work for the one in the chat: how a person names them, and the card that says who does what. The
// engine sends them with the tool call that put them to work. No `vscode` import, so the tests run in Node.

import { escapeHtml, renderMarkdown } from '../agent/agentModel.ts';
import { AGENT_TAG, type CanvasTag } from '../canvas/studioAi.ts';
import { AGENT_COLOURS } from './agentsModel.ts';
import { toolLabel, type StudioItem, type TeamMember } from './aiStudioModel.ts';
import { withoutPapers } from './designPapers.ts';

/** An agent that the one in the chat can hand work to. */
export interface Mate { readonly id: string; readonly name: string; readonly description?: string }

type ToolItem = StudioItem & { kind: 'tool' };

/** The tool that hands out parts of the work, and the one that writes a whole project. */
export const ASK_TOOL = 'cloudforge_ask_agents';
export const PROJECT_TOOL = 'cloudforge_project';

const plain = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The agents a message names: "@Reviewer check the network", or one that was picked for it on the canvas. */
export function namedMates(text: string, tags: readonly CanvasTag[], mates: readonly Mate[]): Mate[] {
	return mates.filter(mate => tags.some(tag => tag.ref === AGENT_TAG + mate.id)
		|| [mate.name, mate.id].some(name => new RegExp(String.raw`(?:^|[\s(])@${plain(name)}(?![\w-])`, 'i').test(text)));
}

/** Tells the agent of the chat which of them the person means. */
export function matesNote(named: readonly Mate[]): string | undefined {
	return named.length ? `[The person names ${named.map(mate => `${mate.name} (agent "${mate.id}")`).join(' and ')}. Hand ${named.length > 1 ? 'each its part' : 'it that part'} of the work with ${ASK_TOOL}, with everything it has to know, and do the rest yourself.]` : undefined;
}

/** The labels of tools say what was done. An agent that is still at it is doing it. */
const NOW: Readonly<Record<string, string>> = { Read: 'Reading', Looked: 'Looking', Searched: 'Searching', Checked: 'Checking', Ran: 'Running', Traced: 'Tracing', Wrote: 'Writing', Commented: 'Commenting', Explained: 'Explaining', Listed: 'Listing', Fetched: 'Fetching', Followed: 'Following' };

/** What an agent is doing, in a few words. */
export function memberNow(member: TeamMember, team: readonly TeamMember[]): string {
	if (member.state === 'done') { return 'Done'; }
	if (member.state === 'failed') { return 'Did not finish'; }
	if (member.state === 'waiting') {
		const names = (member.after ?? []).flatMap(at => team[at - 1] && !['done', 'failed'].includes(team[at - 1].state) ? [team[at - 1].name] : []);
		return names.length ? `Waits for ${names.join(' and ')}` : 'Waiting';
	}
	return member.doing ? `${toolLabel(member.doing.tool, true).replace(/^\w+/, word => NOW[word] ?? word)}${member.doing.about ? `: ${member.doing.about}` : ''}` : 'Working';
}

const MEMBER_ICON: Readonly<Record<TeamMember['state'], string>> = {
	waiting: '<span class="member-dot" aria-hidden="true"></span>',
	working: '<span class="spin" aria-hidden="true"></span>',
	done: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 11.4 3 8.2l1-1 2.2 2.2L12 3.6l1 1z"/></svg>',
	failed: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 7 3.5-3.5 1 1L9 8l3.5 3.5-1 1L8 9l-3.5 3.5-1-1L7 8 3.5 4.5l1-1z"/></svg>'
};

function heading(item: ToolItem, team: readonly TeamMember[]): string {
	const project = item.name.endsWith(PROJECT_TOOL);
	if (item.status === 'running') { return project ? 'Building the project together' : team.length > 1 ? `${team.length} agents at work` : `${team[0].name} at work`; }
	const failed = team.filter(member => member.state === 'failed').length;
	if (failed) { return `${failed} of ${team.length} did not finish`; }
	return project ? 'The parts of the project are written' : team.length > 1 ? `${team.length} agents reported` : `${team[0].name} reported`;
}

/** Who does what, live. `small`: for the canvas, which gets the whole conversation with every change, so reports stay out. */
export function renderTeam(item: ToolItem, team: readonly TeamMember[], small: boolean): string {
	const rows = team.map((member, at) => {
		const report = member.report ? withoutPapers(member.report, false).trim() : '';
		// One that waits says for whom already.
		const after = member.after?.length && member.state !== 'waiting' ? ` <span class="muted small">after ${escapeHtml(member.after.map(number => team[number - 1]?.name ?? number).join(' and '))}</span>` : '';
		const task = member.task.replace(/\s+/g, ' ').trim();
		return `<li class="member ${member.state}"><div class="member-line"><span class="member-icon">${MEMBER_ICON[member.state]}</span><span class="agent-name colour-${at % AGENT_COLOURS.length}">${escapeHtml(member.name)}</span><span class="member-now">${escapeHtml(memberNow(member, team))}</span></div>`
			+ `<p class="member-task" title="${escapeHtml(task)}">${escapeHtml(task)}${after}</p>`
			+ (!report || small ? '' : member.state === 'failed' ? `<p class="muted small">${escapeHtml(report)}</p>` : `<details class="report"><summary>Read the report</summary><div>${renderMarkdown(report)}</div></details>`) + '</li>';
	}).join('');
	const note = item.status === 'running' && item.note ? `<code class="tool-subject">${escapeHtml(item.note)}</code>` : '';
	return `<section class="card team" aria-label="Agents that work for this chat"><header><strong>${escapeHtml(heading(item, team))}</strong>${note}</header><ol>${rows}</ol></section>`;
}

/** The pages that agents wrote in their reports. */
export const teamReports = (team: readonly TeamMember[] | undefined): string => (team ?? []).flatMap(member => member.state === 'done' && member.report ? [member.report] : []).join('\n\n');

export interface MemberMove { readonly name: string; /** Nothing when it is done. */ readonly doing?: string; /** The blocks it looks at. */ readonly at: readonly string[] }

/** What the canvas shows of a team: each agent with what it does, at the block that it is about. */
export function teamMoves(before: readonly TeamMember[] | undefined, now: readonly TeamMember[], known: ReadonlySet<string>): MemberMove[] {
	// Two members can be the same agent. It leaves the canvas with the last of them.
	const names = [...new Set(now.map(member => member.name))];
	return names.flatMap((name): MemberMove[] => {
		const working = now.findLast(member => member.name === name && member.state === 'working');
		if (!working) { return before?.some(member => member.name === name && member.state === 'working') ? [{ name, at: [] }] : []; }
		const task = working.task.replace(/\s+/g, ' ').trim();
		const at = [working.doing?.about ?? '', task].map(text => (text.match(/[\w-]+(?:\.[\w-]+)+/g) ?? []).filter(address => known.has(address))).find(found => found.length) ?? [];
		return [{ name, doing: working.doing ? memberNow(working, now) : task.slice(0, 80), at: at.slice(0, 6) }];
	});
}
