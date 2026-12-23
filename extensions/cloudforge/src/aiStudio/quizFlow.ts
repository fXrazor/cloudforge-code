/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Quizzes in AI Studio: choosing one, taking it, and the results. Questions from templates need no model and no
// engine. The model is asked only for questions about the open architecture, and gets resource addresses, never
// Terraform text. No `vscode` import, so it is unit-tested with `node --test`.

import { EXAM_NAMES } from '../learning/templateLearning.ts';
import { answerQuiz, explainPrompt, finishQuiz, hintQuiz, nextQuiz, parseAgentQuiz, parseModelQuiz, parseQuizSession, parseQuizSource, pickQuestions, QUIZ_SIZES, quizPrompt, scoreQuiz, startQuiz, weakTopics, type Quiz, type QuizQuestion, type QuizRecord, type QuizRequest, type QuizSession, type QuizSource, type Random } from '../learning/quiz.ts';
import { renderQuiz, renderQuizSetup } from '../learning/quizView.ts';

export interface QuizLab { readonly id: string; readonly name: string }

export interface QuizHost {
	/** Templates that brought resources to the open architecture and have questions. */
	labs(): readonly QuizLab[];
	architecture(): { readonly name: string; readonly addresses: readonly string[]; readonly relations: readonly string[] } | undefined;
	/** The model that would write questions, by name. */
	model(): string | undefined;
	/** Asks that model once. Resolves to undefined when the user did not allow it. */
	ask(prompt: string, signal: AbortSignal): Promise<string | undefined>;
	/** Questions of one template, or of every template mapped to an exam. */
	questions(source: { readonly template: string } | { readonly exam: string }): Promise<{ readonly name: string; readonly questions: readonly QuizQuestion[] }>;
	history(): readonly QuizRecord[];
	addHistory(record: QuizRecord): void;
	/** Keeps the open quiz, so it is still there after a restart. */
	save(session: QuizSession | undefined): void;
	/** Hands the results to the Teach agent. */
	explain(prompt: string): Promise<void>;
	changed(): void;
}

const LAB_NOTE = 'Questions written by CloudForge for this template.';
const EXAM_NOTE = 'Practice questions written by CloudForge. Not real exam questions.';

export class QuizFlow {
	private session: QuizSession | undefined;
	private setup: { problem?: string } | undefined;
	private asking: AbortController | undefined;
	/** The results were handed to the chat, so they stand above it. */
	private explained = false;
	private readonly host: QuizHost;
	private readonly random: Random;

	constructor(host: QuizHost, saved?: unknown, random: Random = Math.random) {
		this.host = host;
		this.random = random;
		this.session = parseQuizSession(saved);
	}

	get active(): boolean { return !!this.session || !!this.setup || !!this.asking; }
	get aboveChat(): boolean { return this.explained; }

	html(): string {
		if (this.asking) {
			return renderQuizSetup({ ...this.choices(), busy: true });
		}
		return this.session ? renderQuiz(this.session) : this.setup ? renderQuizSetup({ ...this.choices(), ...this.setup }) : '';
	}

	/** The question on screen, for a chat message sent while it is open: the agent helps without giving it away. */
	context(): string | undefined {
		const session = this.session;
		if (session?.phase !== 'asking') {
			return undefined;
		}
		const question = session.quiz.questions[session.index];
		const open = session.answers[session.index] === undefined;
		return `[I am taking a quiz. The question on screen: ${question.question} Options: ${question.options.join(' | ')}. ${open ? 'I have not answered yet: give me a hint or ask me a leading question, and do not tell me the answer.' : `I have answered; the right answer is "${question.options[question.answer]}".`}]`;
	}

	/** Opens the choices, or goes straight to a template's quiz. */
	async open(template?: string): Promise<void> {
		this.asking?.abort();
		if (template) {
			await this.start({ source: `lab:${template}`, count: Math.max(...QUIZ_SIZES) });
			return;
		}
		this.put(undefined);
		this.setup = {};
		this.host.changed();
	}

	close(): void {
		this.asking?.abort();
		this.asking = undefined;
		this.setup = undefined;
		this.put(undefined);
		this.host.changed();
	}

	/** A quiz the Teach agent wrote. It stands above the chat it was asked for in. */
	fromAgent(value: unknown): void {
		const quiz = parseAgentQuiz(value, this.random);
		if (quiz) {
			this.explained = true;
			this.show(quiz);
		}
	}

	private show(quiz: Quiz): void {
		this.asking?.abort();
		this.asking = undefined;
		this.setup = undefined;
		this.put(startQuiz(quiz));
		this.host.changed();
	}

	async action(action: string, id?: string, fields?: Readonly<Record<string, unknown>>): Promise<void> {
		const session = this.session;
		switch (action) {
			case 'quizStart': {
				const source = parseQuizSource(fields?.source);
				const count = Number(fields?.count);
				if (source) {
					await this.start({ source, count: QUIZ_SIZES.find(size => size === count) ?? QUIZ_SIZES[0] });
				}
				return;
			}
			case 'quizNew': return this.open();
			case 'quizClose': this.close(); return;
		}
		if (!session) {
			return;
		}
		switch (action) {
			case 'quizAnswer': this.put(answerQuiz(session, Number(id))); break;
			case 'quizHint': this.put(hintQuiz(session, this.random)); break;
			case 'quizNext': this.put(nextQuiz(session)); break;
			case 'quizFinish': this.put(finishQuiz(session)); break;
			case 'quizReview': this.put(session.phase === 'results' ? { ...session, phase: 'review' } : session); break;
			case 'quizResults': this.put(session.phase === 'review' ? { ...session, phase: 'results' } : session); break;
			case 'quizGrowth': {
				const topic = scoreQuiz(session).growth[Number(id)];
				if (topic) { await this.start({ ...session.quiz.request, count: QUIZ_SIZES[0], topics: [topic] }); }
				return;
			}
			case 'quizExplain':
				if (session.phase !== 'asking') {
					this.explained = true;
					await this.host.explain(explainPrompt(session));
				}
				return;
			default: return;
		}
		if (session.phase === 'asking' && this.session?.phase === 'results') {
			const { percent, topics } = scoreQuiz(this.session);
			this.host.addHistory({ at: new Date().toISOString(), title: session.quiz.title, percent, topics });
		}
		this.host.changed();
	}

	private choices() {
		const architecture = this.host.architecture();
		return {
			labs: this.host.labs(),
			architecture: architecture?.addresses.length ? architecture.name : undefined,
			model: this.host.model(),
			exams: Object.entries(EXAM_NAMES).map(([id, name]) => ({ id, name })),
			weak: weakTopics(this.host.history()),
		};
	}

	private put(session: QuizSession | undefined): void {
		this.session = session;
		if (!session) { this.explained = false; }
		this.host.save(session);
	}

	private fail(problem: string): void {
		this.put(undefined);
		this.setup = { problem };
		this.host.changed();
	}

	private async start(request: QuizRequest): Promise<void> {
		try {
			const quiz = request.source === 'architecture' ? await this.fromModel(request) : await this.fromTemplates(request);
			if (quiz) { this.explained = false; this.show(quiz); }
		} catch (error) {
			this.fail(error instanceof Error && error.message ? error.message : 'The quiz could not be made. Try again.');
		}
	}

	private async fromTemplates(request: QuizRequest): Promise<Quiz> {
		const lab = request.source.startsWith('lab:');
		const id = request.source.slice(request.source.indexOf(':') + 1);
		const { name, questions } = await this.host.questions(lab ? { template: id } : { exam: id });
		const wanted = request.topics?.length && !lab ? questions.filter(question => request.topics!.includes(question.topic)) : questions;
		if (!wanted.length) {
			throw new Error('There are no questions for this yet. Choose something else.');
		}
		return { title: name + (request.topics?.length && !lab ? ': ' + request.topics.join(', ') : ''), origin: lab ? 'lab' : 'exam', note: lab ? LAB_NOTE : EXAM_NOTE, questions: pickQuestions(wanted, request.count, this.random), request };
	}

	private async fromModel(request: QuizRequest): Promise<Quiz | undefined> {
		const architecture = this.host.architecture();
		const model = this.host.model();
		if (!architecture?.addresses.length) { throw new Error('Open an architecture with resources first.'); }
		if (!model) { throw new Error('Connect a model first, or choose a lab or an exam. Those questions need no model.'); }
		const asking = this.asking = new AbortController();
		this.setup = undefined;
		this.put(undefined);
		this.host.changed();
		try {
			const answer = await this.host.ask(quizPrompt({ count: request.count, name: architecture.name, addresses: architecture.addresses, relations: architecture.relations, topics: request.topics }), asking.signal);
			if (this.asking !== asking) { return undefined; }
			this.asking = undefined;
			if (answer === undefined) { this.setup = {}; this.host.changed(); return undefined; }
			const { questions, dropped } = parseModelQuiz(answer, new Set(architecture.addresses));
			if (questions.length < Math.min(3, request.count)) {
				throw new Error(`${model} did not return usable questions. Try again, or choose another model.`);
			}
			return {
				title: architecture.name + (request.topics?.length ? ': ' + request.topics.join(', ') : ''), origin: 'model',
				note: `Written by ${model}; it can be wrong.` + (dropped > 0 ? ` ${dropped} unusable question${dropped === 1 ? ' was' : 's were'} left out.` : ''),
				questions: questions.slice(0, request.count), request,
			};
		} catch (error) {
			if (this.asking === asking) { this.asking = undefined; }
			if (asking.signal.aborted) { return undefined; }
			throw error;
		}
	}
}

export type { QuizSource };
