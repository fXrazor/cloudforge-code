/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio (phase C): panel HTML. Pure, so it is unit-tested with `node --test`.
// Every piece of text is escaped here; the webview only inserts this HTML.

import { escapeHtml, renderMarkdown } from '../agent/agentModel.ts';
import { CODE_CSS } from '../agent/codeColours.ts';
import { AGENTS_CSS } from './agentsView.ts';
import { STUDY_CSS, STUDY_HTML, STUDY_SCRIPT } from './studyPage.ts';
import { toolLabel, toolSubject, type StudioAccount, type StudioItem } from './aiStudioModel.ts';

export type EngineStatus =
	| { readonly state: 'starting' }
	| { readonly state: 'ready' }
	| { readonly state: 'recovering' }
	| { readonly state: 'missing'; readonly searched: readonly string[] }
	| { readonly state: 'failed'; readonly message: string };

export interface StudioHeader {
	readonly sharing?: 'graph' | 'comments';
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
			return `<div class="msg user"><div class="bubble">${escapeHtml(item.text).replace(/\n/g, '<br>')}</div></div>`;
		case 'assistant': {
			const reasoning = item.reasoning.trim()
				? `<details class="reasoning"><summary>Thinking</summary><div>${escapeHtml(item.reasoning.trim()).replace(/\n/g, '<br>')}</div></details>`
				: '';
			const body = item.text.trim() ? renderMarkdown(item.text) : reasoning ? '' : '<p class="muted">Thinking…</p>';
			return `<div class="msg assistant">${reasoning}${body}</div>`;
		}
		case 'tool': {
			const status = item.status === 'running' ? '<span class="spin" aria-label="Running"></span>' : item.status === 'done' ? ICON.ok : ICON.fail;
			const subject = toolSubject(item.input);
			const output = item.output?.trim()
				? `<details class="tool-output"><summary>Result</summary><pre>${escapeHtml(item.output.trim())}</pre></details>`
				: '';
			return `<div class="tool ${item.status}" title="${escapeHtml(item.name)}"><div class="tool-line"><span class="tool-icon">${status}</span><span class="tool-label">${escapeHtml(toolLabel(item.name))}</span>${subject ? `<code class="tool-subject">${escapeHtml(subject)}</code>` : ''}</div>${output}</div>`;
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
			const { title, summary, files } = item.change;
			const list = files.map(file => `<li><button class="link" data-action="changeShow" data-id="${id}" data-answer="${escapeHtml(file)}" title="Compare ${escapeHtml(file)} with your version">${escapeHtml(file)}</button></li>`).join('');
			const end = item.state === 'waiting'
				? `<div class="actions"><button class="primary" data-action="changeApply" data-id="${id}">Apply to architecture</button><button data-action="changeShow" data-id="${id}">Compare</button><button data-action="changeDiscard" data-id="${id}">Discard</button></div>`
				: item.state === 'working' ? '<p class="muted" role="status"><span class="spin" aria-hidden="true"></span> Applying…</p>'
					: item.state === 'applied' ? '<p role="status"><span class="pill ok">Applied</span> <span class="muted small">You can undo it in <a href="#" data-action="restoreCenter">Restore Center</a>.</span></p>'
						: item.state === 'discarded' ? '<p role="status"><span class="pill bad">Discarded</span></p>'
							: '<p role="status"><span class="pill bad">Out of date</span> <span class="muted small">Your architecture changed after the agent wrote this. Ask the agent to do it again.</span></p>';
			return `<section class="card change" aria-label="Proposed change"><header><strong>${escapeHtml(title)}</strong></header>${summary ? `<p>${escapeHtml(summary)}</p>` : ''}<ul class="resources">${list}</ul>${end}</section>`;
		}
		case 'pages':
			return `<div class="pages"><span class="muted small">Official pages</span><ul>${item.pages.map(page => `<li><a href="${escapeHtml(page.url)}" title="${escapeHtml(page.url)}">${escapeHtml(page.title)}</a></li>`).join('')}</ul></div>`;
		case 'notice':
			return `<div class="notice ${item.tone}" role="${item.tone === 'error' ? 'alert' : 'status'}">${escapeHtml(item.text)}${item.retry ? ' <button class="small-btn retry" data-action="retry">Try again</button>' : ''}</div>`;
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
	const arch = header.architecture
		? `<div class="context"><strong>${escapeHtml(header.architecture.name)}</strong><span>${header.architecture.blocks} block${header.architecture.blocks === 1 ? '' : 's'}</span>${header.architecture.problems ? `<span class="warn">${header.architecture.problems} problems</span>` : ''}</div>`
		: '<div class="context muted">No architecture open. The agent can still answer general questions.</div>';
	return arch + (header.sharing
		? `<div class="context" role="status">Sharing ${header.sharing === 'comments' ? 'graph and comments' : 'graph only'}</div><button data-action="revokeContext">Stop sharing architecture</button>`
		: '');
}

/** Claude and ChatGPT subscriptions: connect, sign in, or what is wrong. */
export function renderAccounts(accounts: readonly StudioAccount[]): string {
	if (!accounts.length) {
		return '';
	}
	const items = accounts.map(a => {
		if (a.connected && !a.problem) {
			return `<span class="account ok">${ICON.ok} ${escapeHtml(a.name)}</span>`;
		}
		if (a.connected && a.problem) {
			return `<span class="account warn">${escapeHtml(a.name)}: ${escapeHtml(a.problem.message)} <button class="small-btn" data-action="${a.id === 'claude' ? 'claudeLogin' : 'signInChatGPT'}">${a.id === 'claude' ? 'Sign in' : 'Sign in again'}</button></span>`;
		}
		return a.id === 'claude'
			? '<button class="chip" data-action="connectClaude" title="Uses the Claude Code login on this computer">Use my Claude subscription</button>'
			: '<button class="chip" data-action="signInChatGPT" title="Sign in with ChatGPT for the Codex models">Sign in with ChatGPT (Codex)</button>';
	}).join('');
	return `<div class="accounts">${items}</div>`;
}

export function renderEngineState(engine: EngineStatus, hasModels: boolean, accountsHtml = ''): string {
	switch (engine.state) {
		case 'starting':
			return '<div class="empty"><span class="spin"></span> Starting the AI engine…</div>';
		case 'recovering':
			return '<div class="notice" role="status"><span class="spin"></span> Restarting the AI engine. Your chat is kept.</div>';
		case 'missing':
			return `<div class="empty"><h2>AI engine not installed</h2><p>CloudForge AI Studio needs the CloudForge agent engine. It ships with the CloudForge installer. For a development build, set <code>cloudforge.aiStudio.enginePath</code> to the engine's <code>dist</code> folder.</p><p class="muted">Looked in: ${engine.searched.map(s => `<code>${escapeHtml(s)}</code>`).join(', ')}</p><div class="chips"><button class="chip" data-action="openSettings">Open settings</button></div></div>`;
		case 'failed':
			return `<div class="empty"><h2>The AI engine did not start</h2><p>${escapeHtml(engine.message)}</p><div class="chips"><button class="chip" data-action="restart">Try again</button><button class="chip" data-action="copyProblem">Copy the details</button></div></div>`;
		case 'ready':
			return hasModels
				? ''
				: `<div class="empty"><h2>Connect a model</h2><p>Use your Claude or ChatGPT subscription, or a model from CloudForge AI Providers: Anthropic, OpenAI, Gemini, OpenRouter, GitHub Models, or local Ollama and LM Studio. Provider keys stay in CloudForge; the engine never sees them. Whichever model you use, the same CloudForge agents, tools and safety rules apply.</p><div class="chips">${accountsHtml}<button class="chip" data-action="scanLocalModels">Scan local models</button><button class="chip" data-action="configureModels">Connect a model in AI Providers</button></div></div>`;
	}
}

/** One-click starts. Each picks an agent and sends its prompt. */
export const QUICK_ACTIONS = [
	{ id: 'improve', agent: 'architect', label: 'Improve this architecture', prompt: 'Improve this architecture. Run the CloudForge review first, then take the most important findings one area at a time and say what you would change.' },
	{ id: 'teach', agent: 'teach', label: 'Teach me this architecture', prompt: 'Teach me this architecture, one idea at a time, using its real blocks.' },
	{ id: 'challenge', agent: 'teach', label: 'Give me a challenge', prompt: 'Give me a challenge on this architecture.' },
	{ id: 'review', agent: 'architect', label: 'Security review', prompt: 'Review this architecture for security only. List the findings by severity with file and line.' }
] as const;

export function renderStudioEmpty(hasArchitecture: boolean, accountsHtml = '', labs: readonly { readonly id: string; readonly name: string }[] = [], last?: string): string {
	const resume = last ? `<div class="chips"><button class="chip" data-action="continue">Continue: ${escapeHtml(last)}</button></div>` : '';
	const quiz = `<div class="chips">${labs.map(lab => `<button class="chip quick" data-action="quizLab" data-id="${escapeHtml(lab.id)}">Quiz me on ${escapeHtml(lab.name)}</button>`).join('')}<button class="chip quick" data-action="quizNew">Take a quiz</button></div>`;
	const quick = hasArchitecture
		? `<div class="chips">${QUICK_ACTIONS.map(a => `<button class="chip quick" data-action="quick" data-id="${a.id}">${escapeHtml(a.label)}</button>`).join('')}</div><p class="muted small">Or ask "What if I remove …?" to see what depends on a block.</p>`
		: '';
	const suggestions = hasArchitecture ? [] : ['What is a hub and spoke network?', 'When should I use a NAT gateway?'];
	const more = `<p class="muted small">Agents can pin comments on the canvas. <a href="#" data-action="detach">Open AI Studio with the canvas in its own window</a> · <a href="#" data-action="chooseAssistant">Use GitHub Copilot too</a> · <a href="#" data-action="contextTools">Agent Host context</a></p>`;
	return `<div class="empty"><h2>CloudForge AI Studio</h2><p>Agents read your architecture through CloudForge's graph, rule packs and skills, so answers cite real blocks. Changes go to CloudForge proposals for you to review; nothing is deployed from here.</p>${resume}${quick}${quiz}${suggestions.length ? `<div class="chips">${suggestions.map(s => `<button class="chip" data-action="suggest" data-text="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}</div>` : ''}${accountsHtml ? `<p class="muted small">Subscriptions</p>${accountsHtml}` : ''}${more}</div>`;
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:; frame-src http://127.0.0.1:*;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${nonce}">
:root { --violet: #8B5CF6; }
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); display: flex; flex-direction: column; height: 100vh; }
.top { padding: 8px 10px; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; gap: 6px; align-items: center; }
select { flex: 1; min-width: 0; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border: 1px solid var(--vscode-dropdown-border, transparent); padding: 2px 4px; border-radius: 3px; }
.context { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.context strong { color: var(--vscode-foreground); }
.context .warn { color: var(--vscode-editorWarning-foreground); }
#chat { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#thread { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
.msg.user { display: flex; justify-content: flex-end; }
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
.pill.ok { background: var(--vscode-testing-iconPassed, #3fb950); color: #fff; }
.pill.bad { background: var(--vscode-errorForeground); color: #fff; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; align-items: center; }
button { font: inherit; cursor: pointer; border-radius: 3px; border: 1px solid var(--vscode-button-border, transparent); background: var(--vscode-button-background); color: var(--vscode-button-foreground); padding: 3px 10px; }
button:hover:not(:disabled):not(.chip):not([aria-pressed]) { background: var(--vscode-button-hoverBackground); }
button:focus-visible, textarea:focus-visible, select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
button:disabled { opacity: 0.5; cursor: default; }
.notice { font-size: 12px; padding: 6px 8px; border-radius: 4px; background: var(--vscode-inputValidation-infoBackground, transparent); }
.notice.warning { background: var(--vscode-inputValidation-warningBackground, transparent); }
.notice.error { background: var(--vscode-inputValidation-errorBackground, transparent); }
.muted { color: var(--vscode-descriptionForeground); }
.empty { padding: 16px 4px; }
.empty h2 { font-size: 14px; margin: 0 0 6px; }
.empty p { color: var(--vscode-descriptionForeground); margin: 0 0 12px; line-height: 1.5; }
.pages ul { margin: 4px 0 0; padding-left: 18px; }
.chips { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.small { font-size: 11px; margin-top: 10px !important; }
.chip.quick { border-color: var(--violet); }
.chip { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--violet); text-align: left; }
.composer { border-top: 1px solid var(--vscode-sideBarSectionHeader-border, transparent); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
textarea { width: 100%; min-height: 54px; max-height: 200px; resize: vertical; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; padding: 6px; }
.composer .row { justify-content: space-between; }
.hint { font-size: 11px; color: var(--vscode-descriptionForeground); }
a { color: var(--vscode-textLink-foreground); }
.icon-btn { padding: 3px 6px; }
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

.top .row + .row, #header + .row { flex-wrap:wrap; }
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
${AGENTS_CSS}${CODE_CSS}${STUDY_CSS}</style>
</head>
<body>
<div class="tabs" role="tablist" aria-label="AI Studio">
	<button role="tab" id="tab-chat" data-tab="chat" aria-controls="chat">Chat</button>
	<button role="tab" id="tab-study" data-tab="study" aria-controls="study">Quiz</button>
	<button role="tab" id="tab-agents" data-tab="agents" aria-controls="agents">Agents</button>
	<span class="grow"></span><button id="tutorToggle" aria-pressed="false" hidden>Tutor</button>
</div>
<div class="panes">
<section id="agents" role="tabpanel" aria-labelledby="tab-agents" hidden>
	<div id="agentsHead"></div>
	<div id="agentsWide" hidden><p>Agents need more room than this side bar.</p><button class="primary" data-action="agentsWide">Open beside the canvas</button></div>
</section>
${STUDY_HTML}
<div id="chat" role="tabpanel" aria-labelledby="tab-chat">
<div class="top">
	<div class="row">
		<select id="agent" aria-label="Agent"></select>
		<select id="model" aria-label="Model"></select>
		<button id="new" data-action="new" title="New chat">New</button>
		<button id="tab" class="icon-btn" data-action="openInEditor" title="Open AI Studio in an editor tab" aria-label="Open AI Studio in an editor tab">⧉</button>
		<button class="icon-btn" data-action="detach" title="AI Studio and the canvas together in a new window" aria-label="Open AI Studio and the canvas in a new window">⇱</button>
	</div>
	<div id="header"></div><div class="row"><button id="guide" data-action="guide">Design with AI</button><button id="quiz" data-action="quizNew" title="Study, practise or take an exam">Quiz</button><button id="history" data-action="history">History</button><button id="branch" data-action="branch">Fork</button><button id="rewind" data-action="rewind">Rewind</button><button id="stop" data-action="stop" hidden>Stop</button></div>
</div>
<main id="thread" aria-live="polite"></main>
<div class="composer">
	<textarea id="input" placeholder="Ask a question or describe a change" aria-label="Message CloudForge AI Studio"></textarea>
	<div class="row">
		<span class="hint">Enter to send, Shift+Enter for a new line</span>
		<span>
			<button data-action="configureModels" title="Connect AI models">Models…</button>
			<button id="send" class="primary" data-action="send">Send</button>
		</span>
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
	const draw = pane(() => thread);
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

	// Tabs. Each place that shows AI Studio has its own, so the chat can stay in the side bar while the agents have an editor.
	const tabs = [...document.querySelectorAll('[role=tab]')];
	let tab = saved && (saved.tab === 'agents' || saved.tab === 'study') ? saved.tab : 'chat';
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
		frameAgents();
	}
	for (const item of tabs) {
		item.addEventListener('click', () => showTab(item.dataset.tab));
		item.addEventListener('keydown', e => {
			const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
			if (step) { e.preventDefault(); showTab(tabs[(tabs.indexOf(item) + step + tabs.length) % tabs.length].dataset.tab, true); }
		});
	}

${STUDY_SCRIPT}
	// Agent Studio's own page, from this computer. One frame per server; a new server needs a new address.
	const agentsPane = document.getElementById('agents');
	const NARROW = 560;
	let studio = { generation: 0, ready: false }, frame, asked = 0;
	const theme = () => /vscode-(light|high-contrast-light)/.test(document.body.className) ? 'light' : 'dark';
	function frameAgents() {
		if (frame && frame.generation !== (studio.ready ? studio.generation : 0)) { frame.node.remove(); frame = undefined; }
		const narrow = innerWidth < NARROW;
		document.getElementById('agentsWide').hidden = !studio.ready || !narrow;
		if (frame) { frame.node.hidden = narrow; }
		if (tab === 'agents' && studio.ready && !narrow && !frame && asked !== studio.generation) {
			asked = studio.generation;
			vscode.postMessage({ type: 'agentsFrame' });
		}
	}
	function openFrame(m) {
		if (!studio.ready || m.generation !== studio.generation || frame) { return; }
		const node = document.createElement('iframe');
		node.title = 'Agent Studio';
		node.allow = 'clipboard-read; clipboard-write; local-network-access';
		const url = new URL(m.url);
		url.searchParams.set('theme', theme());
		node.src = url.href;
		agentsPane.appendChild(node);
		frame = { node, origin: url.origin, generation: m.generation };
		frameAgents();
	}
	addEventListener('resize', frameAgents);
	new MutationObserver(() => { if (frame) { frame.node.contentWindow.postMessage({ type: 'cloudforge-agents-theme', theme: theme() }, frame.origin); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
	thread.addEventListener('scroll', () => { stick = thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 24; });
	function submit() {
		if (!canSend || (guiding && busy)) { return; }
		const text = input.value.trim();
		if (!text) { return; }
		vscode.postMessage({ ...targetState, type: 'send', text });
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
	input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
	agent.addEventListener('change', () => vscode.postMessage({ ...targetState, type: 'agent', id: agent.value }));
	model.addEventListener('change', () => vscode.postMessage({ ...targetState, type: 'model', key: model.value }));
	document.body.addEventListener('click', e => {
		const target = e.target instanceof Element ? e.target.closest('[data-action]') : null;
		if (!target) { return; }
		const action = target.getAttribute('data-action');
		e.preventDefault();
		if (action === 'stop') { vscode.postMessage({...targetState,type:'stop'}); return; }
		if (action === 'send') { submit(); return; }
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
		if (frame && event.source === frame.node.contentWindow) {
			// The page in the frame can say that it is connected and ask to open a web link. CloudForge checks the link.
			if (event.origin !== frame.origin) { return; }
			if (m.type === 'cloudforge-agents-ready') { vscode.postMessage({ type: 'agentsReady' }); }
			if (m.type === 'cloudforge-agents-open' && typeof m.url === 'string') { vscode.postMessage({ type: 'agentsOpen', text: m.url }); }
			return;
		}
		if (m.type === 'tab') { showTab(m.tab); return; }
		if (m.type === 'agentsFrame') { openFrame(m); return; }
		if (m.type === 'tutor') { openTutor(); return; }
		if (m.type === 'focus') { showTab('chat'); input.focus(); return; }
		if (m.type === 'prefill') { if (!input.value.trim()) { input.value = m.text || ''; remember({ draft: input.value, chat }); } input.focus(); return; }
		if (m.type !== 'render') { return; }
		if (m.agentStudio.html !== studio.html) {
			const head = document.getElementById('agentsHead');
			const open = !!head.querySelector('details[open]');
			const held = head.contains(document.activeElement) ? document.activeElement.getAttribute('data-action') : null;
			head.innerHTML = m.agentStudio.html;
			if (open) { head.querySelector('details')?.setAttribute('open', ''); }
			if (held) { (head.querySelector('[data-action="' + held + '"]') || head.querySelector('button') || head).focus(); }
		}
		studio = m.agentStudio;
		frameAgents();
		if (m.study) { drawStudy(m.study); }
		busy = !!m.busy;
		guiding = m.guiding;
		// A draft belongs to one architecture. Saving that architecture must not clear it.
		if ((chat !== undefined && chat !== m.chat) || (saved && saved.chat !== m.chat && chat === undefined)) { input.value = ''; remember({ draft: '', chat: m.chat }); }
		chat = m.chat;
		targetState = {scope: m.scope, modelKey:m.modelKey, session:m.sessionId};
		canSend = m.canSend;
		input.disabled = guiding && (!canSend || busy);
		input.placeholder = m.chatting ? 'Ask about your architecture' : guiding ? 'Describe your idea or answer here' : 'Ask a question or describe a change';
		send.textContent = busy && !guiding ? 'Queue' : 'Send';
		document.getElementById('stop').hidden = !busy;
		document.getElementById('guide').hidden = guiding || busy;
		document.getElementById('history').hidden = guiding || busy;
		document.getElementById('quiz').hidden = busy;
		document.getElementById('branch').hidden = document.getElementById('rewind').hidden = guiding || busy || !m.session;
		document.getElementById('new').hidden = guiding;
		agent.hidden = guiding;
		model.disabled = busy;
		agent.disabled = busy;
		send.className = busy ? '' : 'primary';
		send.disabled = !canSend || (guiding && busy);
		header.innerHTML = m.headerHtml;
		const previous = document.activeElement;
		const restoreFocus = thread.contains(previous) || (previous === input && input.disabled);
		const follow = stick;
		draw(m.order, m.changed);
		countSeconds();
		if (restoreFocus && guiding && !busy) {
			const next = thread.querySelector('h2');
			if (next) { next.tabIndex = -1; next.focus({preventScroll:true}); }
		}
		document.getElementById('tab').style.display = m.detached ? 'none' : '';
		const comments = thread.querySelector('details.comments');
		if (comments) {
			if (commentsOpen !== undefined && !comments.querySelector('.focused')) { comments.open = commentsOpen; }
			comments.addEventListener('toggle', () => { commentsOpen = comments.open; });
		}
		fill(agent, m.agents, m.agentId, 'No agents');
		fill(model, guiding && !m.modelKey ? [{ value: '', label: 'Choose a provider' }, ...m.models] : m.models, m.modelKey, 'No model connected');
		if (guiding) { thread.scrollTop = m.chatting ? thread.scrollHeight : 0; } else if (follow) { thread.scrollTop = thread.scrollHeight; }
	});
	showTab(tab);
	vscode.postMessage({ ...targetState, type: 'ready' });
}());
</script>
</body>
</html>`;
}
