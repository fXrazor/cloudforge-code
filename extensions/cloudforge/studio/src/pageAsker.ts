/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Kept apart from the page editor, which is only fetched once somebody opens a page.

import type { PageAnswer, PageAsk } from '../../src/aiStudio/pageAi.ts';

export type PageQuestion = Omit<PageAsk, 'id' | 'title'>;
/** Whoever can reach a model for this page. */
export interface PageHelp {
	ask(question: PageQuestion, signal: AbortSignal): Promise<Omit<PageAnswer, 'id'>>;
	/** Goes on in the chat, with this part of the page quoted there. */
	chat(text: string, task: string): void;
}
/** Sends questions and hands each answer to the one who asked. */
export function pageAsker(send: (ask: PageAsk) => void, stop: (id: string) => void) {
	const waiting = new Map<string, (answer: PageAnswer) => void>();
	return {
		hear(answer: PageAnswer) { waiting.get(answer.id)?.(answer); waiting.delete(answer.id); },
		ask: (title: string, question: PageQuestion, signal: AbortSignal) => new Promise<PageAnswer>(done => {
			const id = crypto.randomUUID(); waiting.set(id, done); signal.addEventListener('abort', () => { if (waiting.delete(id)) { stop(id); done({ id }); } }, { once: true }); send({ id, title: title.slice(0, 300), ...question });
		})
	};
}
