/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio (phase C): panel HTML. Pure, so it is unit-tested with `node --test`.
// Every piece of text is escaped here; the webview only inserts this HTML.

import { escapeHtml, renderMarkdown } from '../agent/agentModel.ts';
import { drawingIn } from '../canvas/drawingRequest.ts';
import { withoutPapers } from './designPapers.ts';
import { CODE_CSS } from '../agent/codeColours.ts';
import { AGENT_COLOURS } from './agentsModel.ts';
import { MAX_CANVAS_TAGS, mentionAt, mentionsFor } from '../canvas/studioAi.ts';
import { TABS_CSS } from './agentsView.ts';
import { PLACES_CSS, PLACES_SCRIPT, renderPlaces, type Places } from './placesView.ts';
import { ASIDE_CSS, ASIDE_SCRIPT } from './contextView.ts';
import { CHOICES_CSS, CHOICES_HTML, CHOICES_SCRIPT } from './chatPickers.ts';
import { STUDY_CSS, STUDY_HTML, STUDY_SCRIPT } from './studyPage.ts';
import { changeWarning, toolLabel, toolSubject, type StudioItem } from './aiStudioModel.ts';

export type EngineStatus =
	| { readonly state: 'starting' }
	| { readonly state: 'ready' }
	| { readonly state: 'recovering' }
	| { readonly state: 'missing'; readonly searched: readonly string[] }
	| { readonly state: 'failed'; readonly message: string };

export interface StudioHeader {
	readonly sharing?: 'graph' | 'comments';
	readonly places?: Places;
	readonly engine: EngineStatus;
	readonly architecture?: { readonly name: string; readonly blocks: number; readonly problems: number };
	readonly agents: readonly { readonly id: string; readonly name: string; readonly description?: string }[];
	readonly agentId?: string;
	readonly models: readonly { readonly key: string; readonly name: string }[];
	readonly modelKey?: string;
}

const ICON = {
	ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.2 11.4 3 8.2l1-1 2.2 2.2L12 3.6l1 1z"/></svg>',
	fail: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 7 3.5-3.5 1 1L9 8l3.5 3.5-1 1L8 9l-3.5 3.5-1-1L7 8 3.5 4.5l1-1z"/></svg>',
	shield: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1 2.5 3v4.2c0 3.4 2.3 6.4 5.5 7.8 3.2-1.4 5.5-4.4 5.5-7.8V3zm0 1.3 4.3 1.6v3.3c0 2.8-1.8 5.3-4.3 6.5-2.5-1.2-4.3-3.7-4.3-6.5V3.9z"/></svg>'
};

const ACTION_TEXT: Readonly<Record<string, string>> = {
	edit: 'change files',
	bash: 'run a command',
	shell: 'run a command',
	webfetch: 'fetch a web page',
	websearch: 'search the web',
	skill: 'read a skill',
	subagent: 'start a helper agent',
	external_directory: 'read outside the architecture folder',
	read: 'read files'
};

/** A tool of a connected server asks under its own name, such as `cloudforge_cloudforge_submit_proposal`. */
function actionText(action: string): string {
	return ACTION_TEXT[action] ?? `use ${action.replace(/^.*cloudforge_/, 'CloudForge: ').replace(/[_-]+/g, ' ')}`;
}

export function renderStudioItem(item: StudioItem): string {
	switch (item.kind) {
		case 'user':
			return `<div class="msg user"><div class="bubble">${item.tags?.length ? `<div class="about">${item.tags.map(tag => `<span title="${escapeHtml(tag.kind)}">${escapeHtml(tag.name)}</span>`).join('')}</div>` : ''}${escapeHtml(item.text).replace(/\n/g, '<br>')}</div></div>`;
		case 'assistant': {
			const reasoning = item.reasoning.trim()
				? `<details class="reasoning"><summary>Thinking</summary><div>${escapeHtml(item.reasoning.trim()).replace(/\n/g, '<br>')}</div></details>`
				: '';
			const text = withoutPapers(item.text);
			const body = text.trim() ? renderMarkdown(text) : reasoning ? '' : '<p class="muted">Thinking…</p>';
			return `<div class="msg assistant">${reasoning}${body}</div>`;
		}
		case 'tool': {
			const status = item.status === 'running' ? '<span class="spin" aria-label="Running"></span>' : item.status === 'done' ? ICON.ok : ICON.fail;
			const subject = item.status === 'running' && item.note || toolSubject(item.input);
			const output = item.output?.trim()
				? `<details class="tool-output"><summary>Result</summary><pre>${escapeHtml(item.output.trim())}</pre></details>`
				: '';
			return `<div class="tool ${item.status}" title="${escapeHtml(item.name)}"><div class="tool-line"><span class="tool-icon">${status}</span><span class="tool-label">${escapeHtml(toolLabel(item.name, item.status === 'running'))}</span>${subject ? `<code class="tool-subject">${escapeHtml(subject)}</code>` : ''}</div>${output}</div>`;
		}
		case 'permission': {
			const what = actionText(item.action);
			const resources = item.resources.slice(0, 6).map(r => `<li><code>${escapeHtml(r)}</code></li>`).join('');
			const more = item.resources.length > 6 ? `<li class="muted">${item.resources.length - 6} more</li>` : '';
			const answer = item.answer
				? `<div class="actions"><span class="pill ${item.answer === 'reject' ? 'bad' : item.answer === 'over' ? '' : 'ok'}">${item.answer === 'reject' ? 'Denied' : item.answer === 'over' ? 'Not answered' : item.answer === 'always' ? 'Allowed for this chat' : 'Allowed once'}</span></div>`
				: `<div class="actions"><button class="primary" data-action="permission" data-id="${escapeHtml(item.id)}" data-answer="once">Allow once</button><button data-action="permission" data-id="${escapeHtml(item.id)}" data-answer="always">Allow for this chat</button><button data-action="permission" data-id="${escapeHtml(item.id)}" data-answer="reject">Deny</button></div>`;
			return `<section class="card permission" aria-label="Permission request"><header><span class="shield">${ICON.shield}</span><strong>The agent wants to ${escapeHtml(what)}</strong></header>${item.message ? `<p>${escapeHtml(item.message)}</p>` : ''}${resources || more ? `<ul class="resources">${resources}${more}</ul>` : ''}${answer}</section>`;
		}
		case 'question':
			return renderQuestion(item);
		case 'change': {
			const id = escapeHtml(item.id);
			const { title, summary, files, agent, colour } = item.change;
			const list = files.map(file => `<li><button class="link" data-action="changeShow" data-id="${id}" data-answer="${escapeHtml(file)}" title="Compare ${escapeHtml(file)} with your version">${escapeHtml(file)}</button></li>`).join('');
			const warning = item.state === 'waiting' ? changeWarning(item.change) : '';
			const end = item.state === 'waiting'
				? `<p class="ask"><strong>Shall I put this on the canvas?</strong>${warning ? ` ${escapeHtml(warning)}` : ''} <span class="muted small">Answer yes or no below, or choose here.</span></p><div class="actions"><button class="primary" data-action="changeApply" data-id="${id}">Yes, apply it</button><button data-action="changeShow" data-id="${id}">See the change</button><button data-action="changeDiscard" data-id="${id}">No</button></div>`
				: item.state === 'working' ? '<p class="muted" role="status"><span class="spin" aria-hidden="true"></span> Applying…</p>'
					: item.state === 'applied' ? `<div class="actions" role="status"><span class="pill ok">On the canvas</span><button data-action="changeUndo" data-id="${id}">Undo</button><button data-action="changeShow" data-id="${id}">Compare</button></div>`
						: item.state === 'undone' ? '<p role="status"><span class="pill">Undone</span></p>' : item.state === 'discarded' ? '<p role="status"><span class="pill bad">Discarded</span></p>'
							: '<p role="status"><span class="pill bad">Out of date</span> <span class="muted small">Your architecture changed after the agent wrote this. Ask the agent to do it again.</span></p>';
			return `<section class="card change" aria-label="Proposed change"><header><strong>${escapeHtml(title)}</strong>${agent ? `<span class="agent-name colour-${colour ?? 0}" title="The agent that made this change">${escapeHtml(agent)}</span>` : ''}</header>${summary ? `<p>${escapeHtml(summary)}</p>` : ''}<ul class="resources">${list}</ul>${end}</section>`;
		}
		case 'papers': {
			const id = escapeHtml(item.id);
			const list = item.papers.map((paper, index) => {
				const filed = item.filed?.[index];
				const note = filed?.state === 'kept' ? ' <span class="muted small">already there, left as it is</span>' : filed?.state === 'changed' ? ' <span class="muted small">rewritten</span>' : '';
				return `<li>${filed && item.state === 'there' ? `<button class="link" data-action="papersOpen" data-id="${id}:${index}" title="${escapeHtml(filed.path)}">${escapeHtml(paper.title)}</button>${note}` : escapeHtml(paper.title)}</li>`;
			}).join('');
			const end = item.state === 'waiting' ? '<p class="muted small">Added together with the change.</p>'
				: item.state === 'offered' || item.state === 'failed' ? `<div class="actions">${item.state === 'failed' ? '<span class="pill bad">Not added</span>' : ''}<button data-action="papersAdd" data-id="${id}">${item.state === 'failed' ? 'Try again' : 'Add to project'}</button></div>`
					: item.state === 'working' ? '<p class="muted" role="status"><span class="spin" aria-hidden="true"></span> Adding…</p>'
						: item.state === 'there' ? `<p role="status"><span class="pill ok">${item.drawn?.length ? 'In Documents and on the canvas' : 'In Documents'}</span></p>`
							: `<p role="status"><span class="pill">${item.state === 'undone' ? 'Undone' : 'Not added'}</span></p>`;
			return `<section class="card papers" aria-label="Documents for the design"><header><strong>${item.papers.some(paper => drawingIn(paper.body)) ? 'Documents and diagram' : 'Documents'}</strong></header><ul class="resources">${list}</ul>${end}</section>`;
		}
		case 'documents':
			return `<div class="pages"><span class="muted small">From your project documents</span><ul>${item.passages.map((passage, index) => `<li><button class="link" data-action="openDocument" data-id="${escapeHtml(item.id)}:${index}" title="${escapeHtml(passage.path)}">${escapeHtml(passage.title)}${passage.heading && passage.heading !== passage.title ? ' · ' + escapeHtml(passage.heading) : ''}</button></li>`).join('')}</ul></div>`;
		case 'pages':
			return `<div class="pages"><span class="muted small">Official pages</span><ul>${item.pages.map(page => `<li><a href="${escapeHtml(page.url)}" title="${escapeHtml(page.url)}">${escapeHtml(page.title)}</a></li>`).join('')}</ul></div>`;
		case 'ready':
			return `<section class="card" aria-label="Ready-made design"><header><strong>${escapeHtml(item.name)}</strong></header><p class="muted small">Already in your library, ${item.resources} ${item.resources === 1 ? 'resource' : 'resources'}. Use it now, or wait for the AI's own design.</p><div class="actions"><button data-action="readyOpen" data-id="${escapeHtml(item.id)}">Open design</button></div></section>`;
		case 'notice':
			return `<div class="notice ${item.tone}" role="${item.tone === 'error' ? 'alert' : 'status'}">${escapeHtml(item.text)}${item.settings ? ' <button class="small-btn" data-action="configureModels">Open agent settings</button> <button class="small-btn" data-action="chooseModel">Change model</button>' : item.retry ? ' <button class="small-btn retry" data-action="retry">Try again</button> <button class="small-btn" data-action="chooseModel">Change model</button>' : ''}</div>`;
	}
}

/** What an agent asks. One question with one possible answer needs a single click; anything else has a button to send. */
function renderQuestion(item: StudioItem & { kind: 'question' }): string {
	const id = escapeHtml(item.id);
	if (item.state !== 'waiting') {
		const lines = item.questions.map(question => {
			const given = item.answer?.[question.key];
			const text = given === undefined ? '' : typeof given === 'string' ? given : given.join(', ');
			return `<p>${escapeHtml(question.text)}${text ? ` <strong>${escapeHtml(text)}</strong>` : ''}</p>`;
		}).join('');
		return `<section class="card question" aria-label="Question from the agent">${lines}<p role="status"><span class="pill ${item.state === 'answered' ? 'ok' : ''}">${item.state === 'answered' ? 'Answered' : 'Skipped'}</span></p></section>`;
	}
	const quick = item.questions.length === 1 && !item.questions[0].multiple;
	const body = item.questions.map(question => {
		const key = escapeHtml(question.key);
		const about = (option: { description?: string }) => option.description ? `<span class="muted small">${escapeHtml(option.description)}</span>` : '';
		const options = question.options.map(option => quick
			? `<button class="chip" data-action="question" data-id="${id}" data-answer="${escapeHtml(option.value)}">${escapeHtml(option.label)}${about(option)}</button>`
			: `<label class="option"><input type="${question.multiple ? 'checkbox' : 'radio'}" name="${id}-${key}" data-field="${key}"${question.multiple ? ' data-many' : ''} value="${escapeHtml(option.value)}"><span>${escapeHtml(option.label)}${about(option)}</span></label>`).join('');
		const own = question.options.length ? 'Or write your own answer' : 'Your answer';
		return `<fieldset><legend>${escapeHtml(question.text)}</legend><div class="chips">${options}</div><input type="text" id="own-${id}-${key}" data-field="${key}-own" placeholder="${own}" aria-label="${own}"></fieldset>`;
	}).join('');
	return `<section class="card question" data-form aria-label="Question from the agent"><header><strong>The agent has ${item.questions.length === 1 ? 'a question' : 'some questions'}</strong></header>${body}<div class="actions"><button class="primary" data-action="question" data-id="${id}">Send answer</button><button data-action="questionSkip" data-id="${id}">Skip</button></div></section>`;
}

/** Shown while the model is silent. The page counts the seconds itself, so the Stop button is never redrawn under a click. */
export function renderWaiting(text: string, since: number): string {
	return `<div class="notice waiting"><span class="spin" aria-hidden="true"></span> <span role="status">${escapeHtml(text)}</span> <span class="muted" data-since="${since}" aria-hidden="true"></span> <button class="small-btn" data-action="stop">Stop</button></div>`;
}

/** What to do next with a pasted exam question. */
export function renderExamSteps(steps: readonly { readonly id: string; readonly label: string }[]): string {
	return steps.length ? `<div class="chips" role="group" aria-label="Next with this question">${steps.map(step => `<button class="chip" data-action="examStep" data-id="${escapeHtml(step.id)}">${escapeHtml(step.label)}</button>`).join('')}<button class="chip" data-action="studyPasted">Study it in the Quiz tab</button></div>` : '';
}

export function renderStudioHeader(header: StudioHeader): string {
	const name = header.places ? renderPlaces(header.places) : header.architecture ? `<strong>${escapeHtml(header.architecture.name)}</strong>` : '';
	const arch = header.architecture
		? `<div class="context">${name}<span>${header.architecture.blocks} block${header.architecture.blocks === 1 ? '' : 's'}</span>${header.architecture.problems ? `<span class="warn">${header.architecture.problems} problems</span>` : ''}</div>`
		: `<div class="context muted">${name}<span>No architecture open. The agent can still answer general questions.</span></div>`;
	return arch + (header.sharing
		? `<div class="context" role="status">Sharing ${header.sharing === 'comments' ? 'graph and comments' : 'graph only'}</div><button data-action="revokeContext">Stop sharing architecture</button>`
		: '');
}

/** Shown in a chat when nothing can answer. Connecting and troubleshooting happen in the agent settings, not here. */
export const NO_MODEL = '<div class="empty"><h2>No AI is connected yet</h2><p>CloudForge uses Claude Code or Codex by itself when you are signed in to one of them on this computer.</p><div class="chips"><button class="primary" data-action="configureModels">Open agent settings</button></div></div>';

export function renderEngineState(engine: EngineStatus, hasModels: boolean): string {
	switch (engine.state) {
		case 'starting':
			return '<div class="empty"><span class="spin"></span> Starting the AI…</div>';
		case 'recovering':
			return '<div class="notice" role="status"><span class="spin"></span> Restarting the AI. Your chat is kept.</div>';
		case 'missing':
			return '<div class="empty"><h2>The AI is not installed</h2><p>Your drawing and your files work without it.</p><div class="chips"><button class="chip" data-action="configureModels">Open agent settings</button></div></div>';
		case 'failed':
			return '<div class="empty"><h2>The AI did not start</h2><p>Your chat is kept.</p><div class="chips"><button class="primary" data-action="restart">Try again</button><button class="chip" data-action="configureModels">Open agent settings</button></div></div>';
		case 'ready':
			return hasModels ? '' : NO_MODEL;
	}
}

/** One-click starts. Each picks an agent and sends its prompt. */
export const QUICK_ACTIONS = [
	{ id: 'improve', agent: 'architect', label: 'Improve this architecture', prompt: 'Improve this architecture. Run the CloudForge review first, then take the most important findings one area at a time and say what you would change.' },
	{ id: 'teach', agent: 'teach', label: 'Teach me this architecture', prompt: 'Teach me this architecture, one idea at a time, using its real blocks.' },
	{ id: 'challenge', agent: 'teach', label: 'Give me a challenge', prompt: 'Give me a challenge on this architecture.' },
	{ id: 'review', agent: 'architect', label: 'Security review', prompt: 'Review this architecture for security only. List the findings by severity with file and line.' }
] as const;

export function renderStudioEmpty(hasArchitecture: boolean, labs: readonly { readonly id: string; readonly name: string }[] = [], last?: string): string {
	const resume = last ? `<div class="chips"><button class="chip" data-action="continue">Continue: ${escapeHtml(last)}</button></div>` : '';
	const quiz = labs.length ? `<div class="chips">${labs.map(lab => `<button class="chip" data-action="quizLab" data-id="${escapeHtml(lab.id)}">Quiz me on ${escapeHtml(lab.name)}</button>`).join('')}</div>` : '';
	const quick = hasArchitecture
		? `<div class="chips">${QUICK_ACTIONS.map(a => `<button class="chip" data-action="quick" data-id="${a.id}">${escapeHtml(a.label)}</button>`).join('')}</div>`
		: '';
	const suggestions = hasArchitecture ? [] : ['What is a hub and spoke network?', 'When should I use a NAT gateway?'];
	const more = `<p class="muted small"><a href="#" data-action="chooseAssistant">Use GitHub Copilot too</a> · <a href="#" data-action="contextTools">Agent Host context</a></p>`;
	return `<div class="empty start"><h2>What shall we work on today?</h2><p>${hasArchitecture ? 'Ask a question, or say what to change and watch it appear on the canvas. Nothing is deployed from here.' : 'Ask anything about cloud design. Open an architecture to build in it.'}</p>${resume}${quick}${quiz}${suggestions.length ? `<div class="chips">${suggestions.map(s => `<button class="chip" data-action="suggest" data-text="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}</div>` : ''}${more}</div>`;
}

const START_ICONS = {
	build: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12"/></svg>',
	ask: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3h11v8H7l-3 2.5V11H2.5z"/></svg>',
	check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8 13 3.7v3.7c0 3-2 5.5-5 6.7-3-1.2-5-3.7-5-6.7V3.7zM5.8 7.8l1.6 1.6 3-3"/></svg>',
	edit: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 13 .6-3L10.5 3l2.5 2.5L6 12.4z"/></svg>'
};

/** The first page of the conversation when it is open on the canvas: a place for questions and quick edits. */
export function renderCanvasEmpty(last: string | undefined, blank: boolean): string {
	const ideas: readonly (readonly [keyof typeof START_ICONS, string])[] = blank
		? [['build', 'Build a simple web app with a database on Azure'], ['build', 'Build a hub and spoke network on Azure'], ['ask', 'Which cloud services do I need for a small web shop?']]
		: [['ask', 'Explain this architecture to me'], ['check', 'What is wrong or missing here?'], ['ask', 'What would break if I remove the selected block?'], ['edit', 'Add a private subnet with a virtual machine']];
	return `<div class="empty"><h2>What shall we work on today?</h2><p class="muted">Ask anything. The design only changes when you ask for a change, and you can undo it.</p><div class="starts">${last ? `<button data-action="continue">${START_ICONS.ask}Continue: ${escapeHtml(last)}</button>` : ''}${ideas.map(([icon, idea]) => `<button data-action="suggest" data-text="${escapeHtml(idea)}">${START_ICONS[icon]}${escapeHtml(idea)}</button>`).join('')}</div><p class="muted small"><a href="#" data-action="guide">Design step by step</a> · <a href="#" data-action="openSide">Open in AI Studio</a></p></div>`;
}

export interface StudioComment {
	readonly id: string;
	readonly target: string;
	readonly file?: string;
	readonly line?: number;
	readonly text: string;
	readonly severity: string;
	readonly author: string;
	readonly replies: readonly { readonly author: string; readonly text: string }[];
}

/** Open canvas comments above the conversation: agents' and the user's, with resolve, reply and ask. */
export function renderComments(comments: readonly StudioComment[], focused?: string): string {
	if (!comments.length) {
		return '';
	}
	const open = focused && comments.some(c => c.id === focused) ? ' open' : comments.length <= 3 ? ' open' : '';
	const items = comments.map(c => {
		const where = c.file && c.line ? ` <span class="muted">${escapeHtml(c.file)}:${c.line}</span>` : '';
		const replies = c.replies.map(r => `<div class="reply"><strong>${escapeHtml(r.author)}</strong> ${escapeHtml(r.text)}</div>`).join('');
		const id = escapeHtml(c.id);
		return `<li class="comment sev-${escapeHtml(c.severity)}${c.id === focused ? ' focused' : ''}" data-comment="${id}"><div><code>${escapeHtml(c.target)}</code>${where} <span class="pill">${escapeHtml(c.severity)}</span> <span class="muted">${escapeHtml(c.author)}</span></div><div>${escapeHtml(c.text)}</div>${replies}<div class="actions"><button data-action="commentAsk" data-id="${id}">Ask agent</button><button data-action="commentReply" data-id="${id}">Reply</button><button data-action="commentResolve" data-id="${id}">Resolve</button></div></li>`;
	}).join('');
	return `<details class="comments"${open}><summary>Canvas comments (${comments.length})</summary><ul>${items}</ul><button class="chip" data-action="commentAdd">Add a comment…</button></details>`;
}

export function buildStudioHtml(nonce: string, cspSource: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:; ">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${nonce}">
:root { --violet: #8B5CF6; }
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); display: flex; flex-direction: column; height: 100vh; }
.row { display: flex; gap: 4px; align-items: center; }
select { min-width: 0; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border, transparent); padding: 2px 4px; border-radius: 3px; }
.context { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.context strong { color: var(--vscode-foreground); }
.context .warn { color: var(--vscode-editorWarning-foreground); }
#chat { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#thread { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
.msg.user { display: flex; justify-content: flex-end; }
.about { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; }
.about span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 6px; border: 1px solid var(--vscode-widget-border, var(--vscode-input-border, transparent)); border-radius: 6px; font-size: 11px; }
.bubble { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 8px; padding: 6px 10px; max-width: 90%; }
.msg.assistant { line-height: 1.5; }
.msg.assistant p { margin: 0 0 6px; }
.msg.assistant ul, .msg.assistant ol { margin: 0 0 6px; padding-left: 18px; }
.reasoning { font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 4px; }
pre { background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px; overflow-x: auto; white-space: pre-wrap; }
code { font-family: var(--vscode-editor-font-family); font-size: 0.92em; background: var(--vscode-textCodeBlock-background); padding: 0 3px; border-radius: 3px; }
pre code { background: none; padding: 0; }
.tool { font-size: 11px; color: var(--vscode-descriptionForeground); }
.tool-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tool-subject { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tool-output { padding-left: 20px; }
.tool-output pre { max-height: 220px; overflow: auto; font-size: 11px; }
.tool svg, .shield svg { width: 14px; height: 14px; fill: currentColor; vertical-align: middle; }
.tool.done .tool-icon { color: var(--vscode-testing-iconPassed, #3fb950); }
.tool.failed .tool-icon { color: var(--vscode-errorForeground); }
.link { border: 0; background: none; color: var(--vscode-textLink-foreground); padding: 0; cursor: pointer; font-family: var(--vscode-editor-font-family); }
.link:hover { text-decoration: underline; background: none; }
.spin { display: inline-block; width: 10px; height: 10px; border: 2px solid var(--violet); border-right-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
.card { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-left: 3px solid var(--violet); border-radius: 6px; padding: 8px 10px; background: var(--vscode-editor-background); }
.card header { display: flex; gap: 6px; align-items: center; }
.card p { margin: 4px 0; }
.question fieldset { border: 0; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.question legend { padding: 0; margin-bottom: 6px; line-height: 1.45; }
.question .chips { flex-direction: column; }
.question .chip, .question .option span { display: flex; flex-direction: column; gap: 1px; }
.question .chip .small, .question .option .small { margin-top: 0 !important; }
.question .option { display: flex; gap: 6px; align-items: flex-start; cursor: pointer; }
.question input[type=text] { font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; padding: 4px 6px; }
.question input:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.resources { list-style: none; margin: 4px 0; padding: 0; font-size: 11px; }
.pill { font-size: 10px; padding: 1px 6px; border-radius: 8px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.agent-name { margin-left: auto; padding: 1px 7px; border-radius: 8px; background: #6d4bd8; color: #fff; font-size: 11px; white-space: nowrap; }
${AGENT_COLOURS.map((colour, index) => `.agent-name.colour-${index} { background: ${colour}; }`).join('\n')}
.pill.ok { background: var(--vscode-testing-iconPassed, #3fb950); color: #fff; }
.pill.bad { background: var(--vscode-errorForeground); color: #fff; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; align-items: center; }
button { font: inherit; cursor: pointer; border-radius: 6px; border: 1px solid var(--vscode-button-border, transparent); background: color-mix(in srgb, var(--vscode-button-background) 28%, transparent); color: var(--vscode-foreground); padding: 4px 10px; }
button:hover:not(:disabled):not(.chip):not(.primary):not([aria-pressed]) { background: color-mix(in srgb, var(--vscode-button-background) 45%, transparent); }
button:focus-visible, textarea:focus-visible, select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
button:disabled { opacity: 0.5; cursor: default; }
.notice { font-size: 12px; padding: 6px 8px; border-radius: 4px; background: var(--vscode-inputValidation-infoBackground, transparent); color: var(--vscode-inputValidation-infoForeground, inherit); }
.notice.warning { background: var(--vscode-inputValidation-warningBackground, transparent); color: var(--vscode-inputValidation-warningForeground, inherit); }
.notice.error { background: var(--vscode-inputValidation-errorBackground, transparent); color: var(--vscode-inputValidation-errorForeground, inherit); }
.muted { color: var(--vscode-descriptionForeground); }
.empty { padding: 16px 4px; }
.empty h2 { font-size: 14px; margin: 0 0 6px; }
.empty p { color: var(--vscode-descriptionForeground); margin: 0 0 12px; line-height: 1.5; }
.empty.start { margin: auto 0; display: flex; flex-direction: column; gap: 6px; }
.empty.start h2 { font-size: 17px; }
.pages ul { margin: 4px 0 0; padding-left: 18px; }
.chips { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.small { font-size: 11px; margin-top: 10px !important; }
.chip { background: transparent; color: var(--vscode-foreground); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 18%, transparent); border-radius: 8px; padding: 6px 10px; text-align: left; }
.chip:hover:not(:disabled) { border-color: var(--violet); background: var(--vscode-list-hoverBackground); }
.start .chips, .start .chip { width: 100%; }
.composer { padding: 6px 10px 10px; display: flex; flex-direction: column; gap: 6px; }
.composer .grow { flex: 1; }
.box { display: flex; flex-direction: column; gap: 4px; padding: 8px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 26%, transparent); border-radius: 12px; background: var(--vscode-input-background); }
.box { position: relative; }
.mentions { position: absolute; right: -1px; bottom: calc(100% + 6px); left: -1px; z-index: 5; max-height: 280px; padding: 4px; overflow: auto; border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border)); border-radius: 8px; background: var(--vscode-editorWidget-background); box-shadow: 0 4px 16px var(--vscode-widget-shadow); }
.mentions button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; border: 0; border-radius: 5px; background: none; color: inherit; font: inherit; text-align: left; white-space: nowrap; }
.mentions button[aria-selected=true] { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
.mentions small { flex: 1; min-width: 0; overflow: hidden; opacity: .7; text-align: right; text-overflow: ellipsis; }
.added { display: flex; flex-wrap: wrap; gap: 4px; }
.added span { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; padding: 1px 2px 1px 8px; border-radius: 6px; background: color-mix(in srgb, var(--violet) 18%, transparent); font-size: 12px; }
.added button { padding: 0 5px; border: 0; background: none; color: inherit; }
.meter { position: relative; flex: none; font-size: 12px; color: var(--vscode-descriptionForeground); }
.meter summary { display: flex; align-items: center; gap: 5px; padding: 4px 6px; border-radius: 6px; list-style: none; cursor: pointer; }
.meter summary:hover { background: var(--vscode-toolbar-hoverBackground); }
.meter svg { width: 14px; height: 14px; }
.meter circle { fill: none; stroke: color-mix(in srgb, currentColor 30%, transparent); stroke-width: 2.4; }
.meter circle + circle { stroke: var(--violet); }
.meter.near { color: var(--vscode-editorWarning-foreground); }
.meter.near circle + circle { stroke: currentColor; }
.meter > div { position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 6; width: 250px; padding: 10px; border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border)); border-radius: 8px; background: var(--vscode-editorWidget-background); box-shadow: 0 4px 16px var(--vscode-widget-shadow); color: var(--vscode-foreground); }
.meter p { margin: 0 0 8px; }
.meter div button { margin: 0 6px 6px 0; }
.box:focus-within { border-color: var(--violet); }
textarea { width: 100%; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; padding: 6px; }
#input { min-height: 44px; max-height: 40vh; padding: 2px 4px; border: 0; field-sizing: content; resize: none; outline: none; background: transparent; }
.pick { min-width: 0; max-width: 60%; display: inline-flex; align-items: center; gap: 4px; padding: 3px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--vscode-descriptionForeground); font: inherit; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.pick:hover:not(:disabled) { color: var(--vscode-foreground); background: var(--vscode-toolbar-hoverBackground); }
select.pick { appearance: none; flex: 0 1 auto; }
select.pick option { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
#modelName, #agentName { overflow: hidden; text-overflow: ellipsis; }
.pick svg { width: 10px; height: 10px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; }
a { color: var(--vscode-textLink-foreground); }
.tabs .icon-btn, .box .icon-btn { width: 28px; height: 28px; flex: none; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--vscode-icon-foreground, var(--vscode-foreground)); }
.tabs .icon-btn:hover:not(:disabled), .box .icon-btn:hover:not(:disabled) { background: var(--vscode-toolbar-hoverBackground); }
.icon-btn svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.box .icon-btn.primary, .box .icon-btn.primary:hover:not(:disabled) { border-radius: 50%; background: var(--violet); color: #fff; }
details.comments { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 6px; padding: 6px 8px; background: var(--vscode-editor-background); }
details.comments summary { cursor: pointer; font-weight: 600; }
details.comments ul { list-style: none; margin: 6px 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.comment { border-left: 3px solid var(--violet, #8b5cf6); padding: 2px 0 2px 8px; }
.comment.sev-suggestion { border-left-color: var(--violet); }
.comment.sev-warning { border-left-color: var(--vscode-editorWarning-foreground, #d29922); }
.comment.sev-risk { border-left-color: var(--vscode-errorForeground, #f85149); }
.comment.focused { background: var(--vscode-list-inactiveSelectionBackground); }
.comment .actions { margin-top: 4px; }
.comment .actions button { padding: 1px 8px; font-size: 11px; }
.accounts { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.account { font-size: 11px; display: inline-flex; gap: 4px; align-items: center; }
.account svg { width: 12px; height: 12px; fill: currentColor; }
.account.ok { color: var(--vscode-testing-iconPassed, #3fb950); }
.account.warn { color: var(--vscode-editorWarning-foreground); }
.small-btn { padding: 0 6px; font-size: 11px; }
.reply { font-size: 12px; padding-left: 8px; color: var(--vscode-descriptionForeground); }

[hidden] { display:none !important; }
.guide { padding: 12px 3px; overflow-wrap:anywhere; }
.guide .reply { white-space:pre-wrap; }
.guide progress { width:100%; height:5px; display:block; accent-color:var(--violet); margin:8px 0 18px; }
.guide small { color:var(--vscode-descriptionForeground); letter-spacing:.07em; }
.guide h2 { font-size:17px; line-height:1.3; }
.guide button { margin:3px 4px 3px 0; white-space:normal; }
.guide p { line-height:1.55; }
.guide details { padding:6px 0; }
.guide summary { cursor:pointer; }
.guide hr { border:0; border-top:1px solid var(--vscode-panel-border); margin:18px 0; }
.guide [role=alert] { color:var(--vscode-errorForeground); }
.part { min-width: 0; }
.part:not(:last-child) .retry { display: none; }
${TABS_CSS}${CODE_CSS}${STUDY_CSS}${PLACES_CSS}${ASIDE_CSS}${CHOICES_CSS}</style>
</head>
<body>
<div class="tabs" role="tablist" aria-label="AI Studio">
	<button role="tab" id="tab-chat" data-tab="chat" aria-controls="chat">Chat</button>
	<button role="tab" id="tab-study" data-tab="study" aria-controls="study">Quiz</button>
	<span class="grow"></span>
	<button id="new" class="icon-btn" data-action="new" title="New chat" aria-label="New chat"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg></button>
	<button id="history" class="icon-btn" data-action="history" title="Earlier chats" aria-label="Earlier chats"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1L2.5 5.5M2.5 2.5v3h3M8 5v3.2l2 1.3"/></svg></button>
	<button class="icon-btn" data-action="agentsWindow" title="CloudForge Agents: several agents side by side, in a window of their own" aria-label="Open CloudForge Agents"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z"/></svg></button>
	<button class="icon-btn" data-action="more" title="More" aria-label="More"><svg viewBox="0 0 16 16" aria-hidden="true"><path stroke-width="2.4" d="M3.5 8h.01M8 8h.01M12.5 8h.01"/></svg></button>
	<button id="tutorToggle" aria-pressed="false" hidden>Tutor</button>
</div>
<div class="panes">
${STUDY_HTML}
<div id="chat" role="tabpanel" aria-labelledby="tab-chat">
<div class="middle"><main id="thread" aria-live="polite"></main><section id="aside" hidden></section></div>
<div class="composer">
	<div id="header"></div>
	<div class="box">
		<div id="mentions" class="mentions" role="listbox" aria-label="Pages, notes and resources" hidden></div>
		${CHOICES_HTML}
		<div id="added" class="added" role="group" aria-label="Added to the message" hidden></div>
		<textarea id="input" aria-autocomplete="list" placeholder="Ask a question or describe a change" aria-label="Message CloudForge AI Studio"></textarea>
		<div class="row">
			<button id="agent" class="pick" aria-haspopup="dialog" aria-expanded="false" title="Choose an agent"><span id="agentName">Agent</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
			<button id="model" class="pick" aria-haspopup="dialog" aria-expanded="false" title="Choose a model, or connect OpenRouter and others"><span id="modelName">Model</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
			<select id="level" class="pick" aria-label="How much the model thinks" title="How much the model thinks before it answers" hidden></select>
			<span class="grow"></span>
			<details id="meter" class="meter" hidden><summary><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle id="meterRing" cx="8" cy="8" r="6" pathLength="100" transform="rotate(-90 8 8)"/></svg><span id="meterText"></span></summary><div><p id="meterAbout"></p><button data-action="showContext">See what fills it</button><button data-action="compactChat">Sum up now</button><button data-action="new">Start a new chat</button></div></details>
			<button id="stop" class="icon-btn" data-action="stop" title="Stop" aria-label="Stop" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5h7v7h-7z"/></svg></button>
			<button id="send" class="icon-btn primary" data-action="send" title="Send (Enter)" aria-label="Send"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg></button>
		</div>
	</div>
</div>
</div>
</div>
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const thread = document.getElementById('thread');
	const header = document.getElementById('header');
	const input = document.getElementById('input');
	const send = document.getElementById('send');
	const agent = document.getElementById('agent');
	const model = document.getElementById('model');
	const level = document.getElementById('level');
	let shownHeader;
	let agentNow = '', hasModels = false;
	let busy = false, guiding = false, chat, targetState = {}, canSend = false;
	/** Replaces only the parts that changed, so selected text, open details, what was typed and scrolling survive. */
	function pane(place) {
		const parts = new Map();
		return (order, changed) => {
			const root = place();
			for (const [key, node] of parts) { if (!order.includes(key)) { node.remove(); parts.delete(key); } }
			order.forEach((key, i) => {
				let node = parts.get(key);
				if (!node) { node = document.createElement('div'); node.className = 'part'; node.dataset.part = key; parts.set(key, node); }
				if (changed[key] !== undefined) {
					const held = node.contains(document.activeElement) ? document.activeElement : undefined;
					const same = held && (held.id ? '#' + CSS.escape(held.id) : held.dataset.action ? '[data-action="' + held.dataset.action + '"]' + (held.dataset.id ? '[data-id="' + CSS.escape(held.dataset.id) + '"]' : '') : '');
					const typed = held && /^(text|search|textarea)$/.test(held.type) ? [held.value, held.selectionStart, held.selectionEnd] : undefined;
					node.innerHTML = changed[key];
					const next = same && node.querySelector(same + ':not(:disabled)');
					if (next) {
						if (typed && next.type === held.type) { next.value = typed[0]; next.setSelectionRange(typed[1], typed[2]); }
						next.focus({ preventScroll: true });
					}
				}
				if (root.children[i] !== node) { root.insertBefore(node, root.children[i] || null); }
			});
		};
	}
${PLACES_SCRIPT}	const draw = pane(() => thread);
	function countSeconds() {
		for (const node of thread.querySelectorAll('[data-since]')) {
			const s = Math.max(0, Math.round((Date.now() - Number(node.dataset.since)) / 1000));
			node.textContent = s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + s % 60 + ' s';
		}
	}
	setInterval(countSeconds, 1000);
	let commentsOpen;
	let stick = true;
	const saved = vscode.getState();
	if (saved && typeof saved.draft === 'string') { input.value = saved.draft; }
	const remember = change => vscode.setState({ ...vscode.getState(), ...change });

	// Tabs. Each place that shows AI Studio has its own, so the chat can stay in the side bar while a quiz has an editor.
	const tabs = [...document.querySelectorAll('[role=tab]')];
	let tab = saved && saved.tab === 'study' ? 'study' : 'chat';
	function showTab(next, focus) {
		tab = next;
		for (const item of tabs) {
			const on = item.dataset.tab === tab;
			item.setAttribute('aria-selected', String(on));
			item.tabIndex = on ? 0 : -1;
			document.getElementById(item.dataset.tab).hidden = !on;
			if (on && focus) { item.focus(); }
		}
		placeStudy(tab === 'study');
		remember({ tab });
		vscode.postMessage({ type: 'tab', text: tab });
	}
	for (const item of tabs) {
		item.addEventListener('click', () => showTab(item.dataset.tab));
		item.addEventListener('keydown', e => {
			const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
			if (step) { e.preventDefault(); showTab(tabs[(tabs.indexOf(item) + step + tabs.length) % tabs.length].dataset.tab, true); }
		});
	}

${ASIDE_SCRIPT}
${STUDY_SCRIPT}
	thread.addEventListener('scroll', () => { stick = thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 24; });
	// "@" adds a page, a note or a resource to the message.
	const mentions = document.getElementById('mentions'), addedRow = document.getElementById('added'), meter = document.getElementById('meter');
	const mentionAt = ${mentionAt.toString()};
	const mentionsFor = ${mentionsFor.toString()};
	let known = [], added = [], choices = [], pick = 0, dismissed = -1, asked = false;
	function drawAdded() {
		addedRow.hidden = !added.length; addedRow.textContent = '';
		for (const tag of added) {
			const chip = document.createElement('span'); chip.title = tag.kind; chip.append(tag.name);
			const off = document.createElement('button'); off.type = 'button'; off.textContent = '×'; off.setAttribute('aria-label', 'Remove ' + tag.name); off.addEventListener('click', () => { added = added.filter(item => item !== tag); drawAdded(); input.focus(); });
			chip.append(off); addedRow.append(chip);
		}
	}
	function look() {
		const found = guiding || document.activeElement !== input ? undefined : mentionAt(input.value, input.selectionStart); const looking = found && found.from !== dismissed ? found : undefined;
		if (!looking) { asked = false; mentions.hidden = true; choices = []; input.removeAttribute('aria-activedescendant'); return; }
		if (!asked) { asked = true; vscode.postMessage({ type: 'mentions' }); }
		const before = choices[pick]; choices = added.length < ${MAX_CANVAS_TAGS} ? mentionsFor(known.filter(tag => !added.some(item => item.ref === tag.ref)), looking.words) : []; pick = Math.max(0, choices.indexOf(before));
		mentions.textContent = ''; mentions.hidden = !choices.length;
		choices.forEach((tag, index) => {
			const row = document.createElement('button'); row.type = 'button'; row.id = 'mention-' + index; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(index === pick));
			const kind = document.createElement('small'); kind.textContent = tag.kind; row.append(tag.name, kind); row.addEventListener('mousedown', e => { e.preventDefault(); choose(tag); }); mentions.append(row);
		});
		if (choices.length) { input.setAttribute('aria-activedescendant', 'mention-' + pick); mentions.children[pick].scrollIntoView({ block: 'nearest' }); }
	}
	function choose(tag) {
		const at = mentionAt(input.value, input.selectionStart); if (!at) { return; }
		const end = input.selectionStart; input.value = input.value.slice(0, at.from) + input.value.slice(end); input.setSelectionRange(at.from, at.from); added = [...added, tag]; remember({ draft: input.value, chat }); drawAdded(); look();
	}
	input.addEventListener('keydown', e => {
		if (mentions.hidden || e.isComposing) { return; }
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { pick = (pick + (e.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length; look(); }
		else if (e.key === 'Enter' || e.key === 'Tab') { choose(choices[pick]); }
		else if (e.key === 'Escape') { dismissed = mentionAt(input.value, input.selectionStart).from; look(); }
		else { return; }
		e.preventDefault(); e.stopImmediatePropagation();
	});
	input.addEventListener('input', () => { dismissed = -1; look(); });
	input.addEventListener('click', look); input.addEventListener('blur', look); input.addEventListener('keyup', e => { if (/^(Arrow(Left|Right)|Home|End)$/.test(e.key)) { look(); } });
	document.addEventListener('click', e => { if (meter.open && !meter.contains(e.target)) { meter.open = false; } });
	/** With 'now' the message goes to an agent that is still at work, instead of keeping it until the answer is done. */
	function submit(now) {
		if (!canSend || (guiding && busy)) { return; }
		const text = input.value.trim();
		if (!text) { return; }
		vscode.postMessage({ ...targetState, type: 'send', text, tags: added, now: !!now });
		added = []; drawAdded();
		input.value = '';
		remember({ draft: '', chat });
		stick = true;
	}
	function fill(select, items, value, empty) {
		select.innerHTML = '';
		if (!items.length) { const o = document.createElement('option'); o.value = ''; o.textContent = empty; select.appendChild(o); }
		for (const item of items) { const o = document.createElement('option'); o.value = item.value; o.textContent = item.label; if (item.title) { o.title = item.title; } select.appendChild(o); }
		select.value = value || (items[0] && items[0].value) || '';
	}
	input.addEventListener('input', () => remember({ draft: input.value, chat }));
	input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(e.ctrlKey || e.metaKey); } });
	level.addEventListener('change', () => vscode.postMessage({ ...targetState, type: 'level', id: level.value }));
${CHOICES_SCRIPT}
	document.body.addEventListener('click', e => {
		const target = e.target instanceof Element ? e.target.closest('[data-action]') : null;
		if (!target) { return; }
		const action = target.getAttribute('data-action');
		e.preventDefault();
		if (action === 'stop') { vscode.postMessage({...targetState,type:'stop'}); return; }
		if (action === 'send') { submit(); return; }
		if (meter.contains(target)) { meter.open = false; }
		if (action === 'new' || action === 'history') { showTab('chat'); }
		if (action === 'suggest') { input.value = target.getAttribute('data-text') || ''; input.focus(); return; }
		if (action === 'studySubmit') { clearTimeout(typing); act(action, undefined, picked()); return; }
		if (action === 'studyAsk') { openTutor(); }
		const fields = action.startsWith('study') || action === 'question' ? fieldsOf(target.closest('[data-form]')) : undefined;
		vscode.postMessage({ ...targetState, type: 'action', action, fields, id: target.getAttribute('data-id') || undefined, answer: target.getAttribute('data-answer') || undefined });
	});
	// Enter in a question's own field sends that answer, as it does in the message box.
	thread.addEventListener('keydown', e => {
		const form = e.key === 'Enter' && !e.isComposing && e.target instanceof HTMLInputElement && e.target.type === 'text' && e.target.closest('.question');
		if (form) { e.preventDefault(); form.querySelector('button.primary').click(); }
	});
	window.addEventListener('message', event => {
		const m = event.data;
		if (!m) { return; }
		if (m.type === 'tab') { showTab(m.tab); return; }
		if (m.type === 'tutor') { openTutor(); return; }
		if (m.type === 'focus') { showTab('chat'); input.focus(); return; }
		if (m.type === 'prefill') { if (!input.value.trim()) { input.value = m.text || ''; remember({ draft: input.value, chat }); } input.focus(); return; }
		if (m.type === 'mentions') { known = m.items; look(); return; }
		if (m.type !== 'render') { return; }
		meter.hidden = !m.context;
		if (m.context) {
			meter.classList.toggle('near', m.context.near); document.getElementById('meterRing').setAttribute('stroke-dasharray', m.context.percent + ' 100');
			document.getElementById('meterText').textContent = m.context.working ? 'Summing up…' : m.context.percent + '%'; document.getElementById('meterAbout').textContent = m.context.text; meter.querySelector('summary').title = m.context.text;
			for (const button of meter.querySelectorAll('button:not([data-action="showContext"])')) { button.disabled = !!m.busy || !!m.context.working; }
		}
		if (m.study) { drawStudy(m.study); }
		drawAside(m.aside);
		level.hidden = !m.levels.length || !!m.guiding; level.disabled = !!m.busy;
		if (m.levels.length) { fill(level, m.levels, m.level, ''); }
		busy = !!m.busy;
		guiding = m.guiding;
		// A draft belongs to one architecture. Saving that architecture must not clear it.
		if ((chat !== undefined && chat !== m.chat) || (saved && saved.chat !== m.chat && chat === undefined)) { input.value = ''; remember({ draft: '', chat: m.chat }); }
		chat = m.chat;
		targetState = {scope: m.scope, modelKey:m.modelKey, session:m.sessionId};
		canSend = m.canSend;
		input.disabled = guiding && (!canSend || busy);
		input.placeholder = m.chatting ? 'Ask about your architecture' : guiding ? 'Describe your idea or answer here' : 'Ask a question or describe a change';
		send.title = busy && !guiding ? 'Send after this answer (Enter), or tell the agent now (Ctrl+Enter)' : 'Send (Enter)';
		document.getElementById('stop').hidden = !busy;
		document.getElementById('history').hidden = guiding || busy;
		document.getElementById('new').hidden = guiding;
		agent.hidden = guiding;
		model.disabled = busy;
		agent.disabled = busy;
		send.disabled = !canSend || (guiding && busy);
		// Only when it changed: the list in it may be open.
		if (m.headerHtml !== shownHeader) { header.innerHTML = shownHeader = m.headerHtml; }
		const previous = document.activeElement;
		const restoreFocus = thread.contains(previous) || (previous === input && input.disabled);
		const follow = stick;
		draw(m.order, m.changed);
		countSeconds();
		if (restoreFocus && guiding && !busy) {
			const next = thread.querySelector('h2');
			if (next) { next.tabIndex = -1; next.focus({preventScroll:true}); }
		}
		const comments = thread.querySelector('details.comments');
		if (comments) {
			if (commentsOpen !== undefined && !comments.querySelector('.focused')) { comments.open = commentsOpen; }
			comments.addEventListener('toggle', () => { commentsOpen = comments.open; });
		}
		const agentIs = m.agents.find(item => item.value === m.agentId) || m.agents[0]; agentNow = agentIs ? agentIs.value : ''; hasModels = !!m.models.length;
		document.getElementById('agentName').textContent = agentIs ? agentIs.label : 'No agents'; agent.title = agentIs && agentIs.title || 'Choose an agent';
		if (busy || guiding) { closeChoices(); }
		document.getElementById('modelName').textContent = (m.models.find(item => item.value === m.modelKey) || { label: m.models.length ? 'Choose a model' : 'Connect a model' }).label;
		if (guiding) { thread.scrollTop = m.chatting ? thread.scrollHeight : 0; } else if (follow) { thread.scrollTop = thread.scrollHeight; }
	});
	showTab(tab);
	vscode.postMessage({ ...targetState, type: 'ready' });
}());
</script>
</body>
</html>`;
}
