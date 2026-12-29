/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Questions beside a chat, OpenCode's "/btw". The engine copies the chat, so the answer knows it, and refuses the copy
// every tool that changes something. The chat itself goes on. Free of `vscode`, tested with `node --test`.

import { escapeHtml } from '../agent/agentModel.ts';
import { answerPermission, answerQuestion, applyEvent, emptyTranscript, groupSteps, questionAnswer, type QuestionAnswer, type StudioEvent, type StudioItem, type ThreadPart, type Transcript } from './aiStudioModel.ts';
import { renderStudioItem } from './aiStudioView.ts';
import { asideBar } from './contextView.ts';
import { withoutAttached } from './examQuestion.ts';

export interface SideQuestion { readonly id: string; readonly title: string; readonly updated: number }

export interface SideConnection {
	aside?(sessionID: string, question: string): Promise<{ id: string }>;
	asides?(sessionID: string): Promise<SideQuestion[]>;
	read?(sessionID: string): Promise<{ items: Transcript['items'] }>;
	prompt(sessionID: string, text: string, now?: boolean): Promise<void>;
	interrupt(sessionID: string): Promise<void>;
	reply(sessionID: string, requestID: string, decision: 'once' | 'always' | 'reject'): Promise<void>;
	answer?(sessionID: string, questionID: string, answer: QuestionAnswer): Promise<void>;
	skip?(sessionID: string, questionID: string): Promise<void>;
}

export interface SideHost {
	/** The chat, and an engine that may be asked. Says itself why there is none. */
	ready(): Promise<{ readonly chat: string; readonly connection: SideConnection } | undefined>;
	connection(): SideConnection | undefined;
	changed(): void;
	/** Yes to whatever a person does not have to answer. */
	approves(): boolean;
	/** The question could not be asked, so it goes back to where it can be changed. */
	giveBack(question: string): void;
	/** The person let a side question pass something on to the agent of the chat. */
	passedOn(message: string): void;
}

const LOOKS_ONLY = 'Ask something without disturbing the agent. The answer knows this chat and can look things up, but it cannot change anything.';

/** A question written as a command in the message box: "/btw what does the gateway do?" */
export function sideQuestionIn(text: string): string | undefined {
	return /^\/(?:btw|side)\s+(\S[\s\S]*)$/i.exec(text.trim())?.[1];
}

export class SideQuestions {
	open = false;
	/** The chat everything here belongs to. */
	private chat?: string;
	private side: Transcript = emptyTranscript;
	private earlier: readonly SideQuestion[] = [];
	/** While the engine makes the copy its name is not known yet, so what it says meanwhile is kept. */
	private early?: StudioEvent[];
	private readonly host: SideHost;

	constructor(host: SideHost) { this.host = host; }

	/** Another chat is open now. */
	reset(): void {
		this.open = false; this.chat = undefined; this.earlier = []; this.fresh();
	}

	/** An empty page for the next question. An answer that is on its way still arrives in the list. */
	fresh(): void {
		this.side = emptyTranscript; this.early = undefined;
	}

	async show(chat: string): Promise<void> {
		if (this.chat !== chat) { this.reset(); this.chat = chat; }
		this.open = true;
		this.host.changed();
		await this.list();
	}

	private async list(): Promise<void> {
		const chat = this.chat;
		const found = chat ? await this.host.connection()?.asides?.(chat).catch(() => undefined) : undefined;
		if (found && chat === this.chat) { this.earlier = found; this.host.changed(); }
	}

	async ask(text: string): Promise<void> {
		const question = text.trim().slice(0, 20_000);
		if (!question || this.early) { return; }
		const ready = await this.host.ready();
		if (!ready) { this.host.giveBack(question); return; }
		if (this.early) { return; }
		if (this.chat !== ready.chat) { this.reset(); this.chat = ready.chat; }
		this.open = true;
		const { sessionID, busy } = this.side;
		if (!sessionID && !ready.connection.aside) { this.say('Update the CloudForge agent bundle to ask side questions.'); return; }
		const started = this.side = { ...this.side, busy: true, items: [...this.side.items, { kind: 'user', id: `side-${this.side.items.length}`, text: question }] };
		const early: StudioEvent[] = [];
		if (!sessionID) { this.early = early; }
		this.host.changed();
		try {
			if (sessionID) { await ready.connection.prompt(sessionID, question, busy); return; }
			const { id } = await ready.connection.aside!(ready.chat, question);
			if (this.early !== early) { return; }
			this.early = undefined;
			this.side = { ...this.side, sessionID: id };
			for (const event of early) { this.event(event); }
			this.host.changed();
			void this.list();
		} catch (error) {
			if (sessionID ? this.side.sessionID !== sessionID : this.early !== early) { return; }
			this.early = undefined;
			this.side = { ...this.side, busy: sessionID ? busy : false, items: this.side.items.filter(item => item !== started.items.at(-1)) };
			this.say(`Your question was not sent: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private say(text: string): void {
		this.side = { ...this.side, items: [...this.side.items, { kind: 'notice', id: `side-notice-${this.side.items.length}`, text, tone: 'warning' }] };
		this.host.changed();
	}

	/** True when the event belongs to a side question. */
	event(event: StudioEvent): boolean {
		if (event.type === 'disconnected') { this.early = undefined; if (this.side.busy) { this.side = applyEvent(this.side, event); } return false; }
		if (this.early) { this.early.push(event); if (this.early.length > 5000) { this.early.shift(); } return false; }
		if (!this.side.sessionID || event.sessionID !== this.side.sessionID) { return false; }
		this.side = applyEvent(this.side, event);
		if (event.type === 'permission' && !event.required && this.host.approves()) { void this.permission(event.id, 'once'); }
		return true;
	}

	/** Carries out what was pressed on the page. False when it was not about a side question. */
	async action(action: string, id: string | undefined, answer: unknown, fields: Readonly<Record<string, unknown>>): Promise<boolean> {
		if (action === 'sideAsk') { if (typeof fields.question === 'string') { await this.ask(fields.question); } return true; }
		if (action === 'sideNew') { this.fresh(); this.host.changed(); return true; }
		if (action === 'sideRead') { if (id) { await this.read(id); } return true; }
		if (action === 'sideStop') { if (this.side.sessionID) { await this.host.connection()?.interrupt(this.side.sessionID).catch(() => undefined); } return true; }
		const item = this.side.items.find(item => item.id === id);
		if (!item || !id) { return false; }
		if (action === 'permission' && item.kind === 'permission') {
			if (answer === 'once' || answer === 'always' || answer === 'reject') { await this.permission(id, answer); }
			return true;
		}
		if ((action === 'question' || action === 'questionSkip') && item.kind === 'question') { await this.reply(item, action === 'question' ? questionAnswer(item.questions, typeof answer === 'string' ? { [item.questions[0].key]: answer } : fields) : undefined, action === 'questionSkip'); return true; }
		return false;
	}

	/** The words of an answer, for the clipboard. */
	answerText(id: string | undefined): string | undefined {
		const item = this.side.items.find(item => item.kind === 'assistant' && item.id === id);
		return item?.kind === 'assistant' ? item.text : undefined;
	}

	private async permission(id: string, answer: 'once' | 'always' | 'reject'): Promise<void> {
		const item = this.side.items.find(item => item.id === id); const session = item?.kind === 'permission' && !item.answer ? item.askedBy ?? this.side.sessionID : undefined;
		if (item?.kind !== 'permission' || !session) { return; }
		this.side = answerPermission(this.side, id, answer);
		this.host.changed();
		try {
			await this.host.connection()?.reply(session, id, answer);
			if (item.action === 'handoff' && answer !== 'reject') { this.host.passedOn(item.message ?? ''); }
		} catch (error) { this.say(String(error)); }
	}

	private async reply(item: StudioItem & { kind: 'question' }, answer: QuestionAnswer | undefined, skip: boolean): Promise<void> {
		const connection = this.host.connection(); const session = item.askedBy ?? this.side.sessionID;
		if (item.state !== 'waiting' || !session || !connection?.answer || !connection.skip) { return; }
		if (!answer && !skip) { this.say('Choose an option or write an answer first, or press Skip.'); return; }
		this.side = answerQuestion(this.side, item.id, answer);
		this.host.changed();
		await (answer ? connection.answer(session, item.id, answer) : connection.skip(session, item.id)).catch(error => this.say(String(error)));
	}

	private async read(id: string): Promise<void> {
		const chat = this.chat;
		const found = this.earlier.some(side => side.id === id) ? await this.host.connection()?.read?.(id).catch(() => undefined) : undefined;
		if (!found || chat !== this.chat) { return; }
		this.early = undefined;
		this.side = { sessionID: id, busy: false, items: found.items.map(item => item.kind === 'user' ? { ...item, text: withoutAttached(item.text) } : item) };
		this.host.changed();
	}

	parts(now = Date.now()): ThreadPart[] | undefined {
		if (!this.open) { return undefined; }
		const { items, busy, sessionID } = this.side;
		const others = this.earlier.filter(side => side.id !== sessionID);
		const when = (at: number) => new Date(at).toLocaleString('en-GB', now - at < 86_400_000 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
		return [
			{ key: 'bar', html: asideBar('Side question', items.length ? '<button type="button" class="small-btn" data-action="sideNew">Ask another</button>' : '') },
			...(others.length ? [{ key: 'earlier', html: `<details id="side-earlier"><summary>Earlier side questions (${others.length})</summary>${others.map(side => `<button type="button" class="chat" data-action="sideRead" data-id="${escapeHtml(side.id)}"><span class="what">${escapeHtml(side.title)}</span><span class="muted small">${when(side.updated)}</span></button>`).join('')}</details>` }] : []),
			...(items.length ? [] : [{ key: 'about', html: `<p class="muted">${LOOKS_ONLY}</p>` }]),
			// Its own ids do not meet the ones of the chat, but the keys of the page about the context stand in the same place.
			...groupSteps(items).map(item => ({ key: `side:${item.kind}:${item.id}`, html: renderStudioItem(item.kind === 'notice' ? { ...item, retry: false } : item) })),
			...(busy ? [{ key: 'busy', html: '<p class="muted" role="status"><span class="spin" aria-hidden="true"></span> Answering… <button class="small-btn" data-action="sideStop">Stop</button></p>' }] : []),
			// Never drawn again, so that what is typed stays.
			{ key: 'ask', html: '<div class="side-ask" data-form><textarea id="side-ask" data-field="question" rows="2" placeholder="Ask on the side" aria-label="Side question"></textarea><button class="icon-btn primary" data-action="sideAsk" title="Ask (Enter)" aria-label="Ask"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg></button></div>' }
		];
	}
}
