/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The short quiz an agent sets with `cloudforge_quiz`, and what a quiz can be about. CloudForge brings no questions of
// its own: questionWriter.ts has the connected model write new ones. Pure; unit-tested with `node --test`.

export interface QuizQuestion {
	readonly id: string;
	readonly question: string;
	readonly options: readonly string[];
	/** Index of the right option. */
	readonly answer: number;
	readonly why: string;
	/** What the question practises; growth areas are counted by it. */
	readonly topic: string;
}

/** `lab:<template id>`, `exam:<certification id>`, the open architecture, or a topic someone types. */
export type QuizSource = `lab:${string}` | `exam:${string}` | 'architecture' | 'topic';

export type Random = () => number;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, limit: number): string | undefined => typeof value === 'string' && value.trim() && value.length <= limit ? value.trim() : undefined;

/** Reads questions defensively: one with a missing part, repeated options or an answer out of range is left out. */
export function parseQuizQuestions(value: unknown, topic: string): QuizQuestion[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const out: QuizQuestion[] = [];
	for (const raw of value.slice(0, 100)) {
		if (!isRecord(raw) || !Array.isArray(raw.options)) {
			continue;
		}
		const question = text(raw.question, 2000);
		const why = text(raw.why, 2000);
		const options = raw.options.flatMap(option => text(option, 600) ?? []);
		const answer = raw.answer;
		if (!question || !why || options.length !== raw.options.length || options.length < 2 || options.length > 6
			|| new Set(options.map(option => option.toLowerCase())).size !== options.length
			|| typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= options.length
			|| out.some(other => other.question === question)) {
			continue;
		}
		out.push({ id: text(raw.id, 64) ?? `q-${out.length + 1}`, question, options, answer, why, topic: text(raw.topic, 80) ?? topic });
	}
	return out;
}

export function shuffled<T>(items: readonly T[], random: Random): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/** The same question with its options in a new order, because a model likes to put the right one second. */
export function shuffleOptions(question: QuizQuestion, random: Random): QuizQuestion {
	const order = shuffled(question.options.map((_, i) => i), random);
	return { ...question, options: order.map(i => question.options[i]), answer: order.indexOf(question.answer) };
}

export function parseQuizSource(value: unknown): QuizSource | undefined {
	return typeof value === 'string' && value.length <= 200 && /^(architecture|topic|exam:[a-z0-9-]+|lab:[a-z0-9.-]+)$/.test(value) ? value as QuizSource : undefined;
}

/** The most questions an agent can set at once. */
const MAX_AGENT_QUESTIONS = 15;

/** A quiz an agent set with `cloudforge_quiz`. The format matches cloudforge-agent packages/cloudforge-context/src/quiz.ts. */
export function parseAgentQuiz(value: unknown, random: Random): { readonly title: string; readonly note: string; readonly questions: readonly QuizQuestion[] } | undefined {
	const raw = isRecord(value) ? value : {};
	const listed = Array.isArray(raw.questions) ? raw.questions.slice(0, MAX_AGENT_QUESTIONS) : [];
	const questions = parseQuizQuestions(listed.map((item, i) => isRecord(item) ? { ...item, id: `q-${i + 1}` } : item), 'This architecture');
	return questions.length ? {
		title: text(raw.title, 120) ?? 'Quiz',
		note: `Written by ${text(raw.author, 60) ?? 'an agent'} from your architecture; it can be wrong.`,
		questions: questions.map(question => shuffleOptions(question, random))
	} : undefined;
}
