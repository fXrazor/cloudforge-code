/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Quiz Studio: what the CloudForge service sends and takes (`study` in docs/protocol/cloudforge-service-v1.md of the
// service repository). The service reads documents, marks answers and holds the answer keys back; nothing here does.
// Pure; unit-tested with `node --test`.

import type { QuizQuestion } from './quiz.ts';

export type QuestionKind = 'singleChoice' | 'multipleChoice' | 'yesNo' | 'trueFalse' | 'statements' | 'matching' | 'ordering' | 'fillBlank' | 'hotspot' | 'lab';
export const KIND_NAMES: Readonly<Record<QuestionKind, string>> = {
	singleChoice: 'One answer', multipleChoice: 'Several answers', yesNo: 'Yes or no', trueFalse: 'True or false', statements: 'Statements',
	matching: 'Matching', ordering: 'Put in order', fillBlank: 'Fill in', hotspot: 'Picture', lab: 'Lab task'
};

export interface Choice { readonly id: string; readonly text: string }
export interface Table { readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] }
export type Problem = 'missingPrompt' | 'missingOptions' | 'optionGap' | 'missingKey' | 'keyNotAnOption' | 'needsPicture' | 'duplicate' | 'unevenTable';
export const PROBLEM_TEXT: Readonly<Record<Problem, string>> = {
	missingPrompt: 'The question itself is missing', missingOptions: 'No answer options found', optionGap: 'An option seems to be missing', missingKey: 'No answer key',
	keyNotAnOption: 'The answer key is not one of the options', needsPicture: 'Needs a picture from the document', duplicate: 'Twice in this document', unevenTable: 'A table has rows of different length'
};

export interface StudyQuestion {
	readonly id: string;
	readonly kind: QuestionKind;
	readonly scenario: string;
	readonly tables: readonly Table[];
	readonly prompt: string;
	readonly options: readonly Choice[];
	readonly statements: readonly Choice[];
	readonly pick?: number;
	readonly figures: readonly { readonly page: number; readonly file?: string }[];
	readonly caseStudy?: string;
	readonly domain?: string;
	readonly source: { readonly document: string; readonly page?: number; readonly number?: string; readonly importedAt: string };
	readonly confidence: number;
	readonly problems: readonly Problem[];
}

export type StudyAnswer =
	| { readonly type: 'options' | 'order'; readonly ids: readonly string[] }
	| { readonly type: 'pairs'; readonly pairs: Readonly<Record<string, string>> }
	| { readonly type: 'text'; readonly accepted: readonly string[] };

export type KeyStatus = 'imported' | 'verified' | 'disputed' | 'inferred' | 'unresolved';
export interface Evidence { readonly title: string; readonly url: string; readonly quote: string }
export interface StudyKey {
	/** What the answer was marked against. */
	readonly answer?: StudyAnswer | null;
	readonly imported?: StudyAnswer | null;
	readonly checked?: StudyAnswer | null;
	readonly explanation: string;
	readonly status: KeyStatus;
	readonly note: string;
	readonly evidence: readonly Evidence[];
	readonly checkedAt?: string | null;
}

export type StudyMode = 'guided' | 'practice' | 'exam';
export type StudyPick = 'all' | 'new' | 'incorrect' | 'flagged' | 'bookmarked' | 'due' | 'weak';

export interface StudyItem {
	readonly bankId: string;
	/** Null when the bank was deleted after the session began. */
	readonly question: StudyQuestion | null;
	readonly answer: StudyAnswer | null;
	readonly sure: number | null;
	readonly flagged: boolean;
	readonly hints: number;
	readonly ruledOut: readonly string[];
	readonly shown: boolean;
	readonly mark: number | null;
	readonly key: StudyKey | null;
	readonly hasKey: boolean;
	readonly mine: { readonly note: string; readonly bookmarked: boolean; readonly lab: string | null; readonly seen: number; readonly right: number };
}

export interface StudyResult {
	readonly right: number; readonly marked: number; readonly answered: number; readonly helped: number; readonly certainButWrong: number;
	readonly questions: number; readonly percent: number | null;
	readonly domains: readonly { readonly name: string; readonly right: number; readonly of: number }[];
}

export interface StudySession {
	readonly id: string; readonly mode: StudyMode; readonly title: string; readonly certification: string | null;
	readonly startedAt: string; readonly minutes: number | null; readonly secondsLeft: number | null; readonly finishedAt: string | null;
	readonly items: readonly StudyItem[]; readonly result: StudyResult | null;
}

export interface SessionSummary {
	readonly id: string; readonly mode: StudyMode; readonly title: string; readonly startedAt: string; readonly finishedAt: string | null;
	readonly questions: number; readonly answered: number; readonly result: StudyResult | null;
}

export interface StudyBank {
	readonly id: string; readonly name: string; readonly damaged?: boolean; readonly certification?: string | null; readonly documents?: readonly string[];
	readonly questions: number; readonly seen: number; readonly known: number; readonly due: number; readonly flagged: number; readonly bookmarked: number; readonly labs: number;
	readonly domains: Readonly<Record<string, number>>; readonly noKey: number; readonly verified: number; readonly disputed: number;
}

export interface QuestionRow {
	readonly id: string; readonly kind: QuestionKind; readonly text: string; readonly scenario: string; readonly number: string | null; readonly page: number | null; readonly document: string;
	readonly domain: string | null; readonly caseStudy: string | null; readonly problems: readonly Problem[]; readonly hasKey: boolean; readonly status: KeyStatus;
	readonly seen: number; readonly lastRight: boolean; readonly flagged: boolean; readonly bookmarked: boolean; readonly note: boolean;
}
export interface BankQuestions { readonly bankId: string; readonly name: string; readonly certification: string | null; readonly questions: readonly QuestionRow[] }

export interface Certification {
	readonly id: string; readonly provider: string; readonly code: string; readonly name: string; readonly url: string; readonly objectives: string; readonly retired?: string;
	/** `topics` are words that belong to the domain: they sort questions into it, and new questions are written about them. */
	readonly domains: readonly { readonly name: string; readonly min?: number | null; readonly max?: number | null; readonly topics?: readonly string[] }[];
}

export interface DomainProgress {
	readonly name: string; readonly questions: number; readonly tried: number; readonly answers: number; readonly right: number;
	readonly first: number; readonly helped: number; readonly known: number;
}
export interface CertificationProgress { readonly id: string; readonly domains: readonly DomainProgress[] }

export type ImportState =
	| { readonly state: 'reading'; readonly pages: number; readonly of: number }
	| { readonly state: 'failed'; readonly reason: string }
	| {
		readonly state: 'ready'; readonly document: string; readonly total: number; readonly questions: readonly StudyQuestion[]; readonly withKey: readonly string[];
		/** Parts of the document's own text, for questions a model writes about it. */
		readonly passages?: number;
		readonly alreadySaved?: Readonly<Record<string, string>>; readonly certification?: { readonly id: string; readonly confidence: number } | null;
	};

export const IMPORT_FAILURES: Readonly<Record<string, string>> = {
	NO_QUESTIONS: 'There is too little text in this document to find or write questions.',
	ONLY_PICTURES: 'This PDF holds pictures of pages, not text. Make it searchable first (OCR), or paste the questions.',
	PROTECTED: 'This PDF is protected with a password. Save a copy without it, then import that.',
	NOT_A_PDF: 'This file is not a PDF that can be read.',
	TOO_MANY_PAGES: 'This PDF has more than 2,000 pages. Split it, then import the parts.',
	READER_FAILED: 'This PDF could not be read to the end, so nothing was taken from it. Try to save it again from your PDF program, or paste the questions.',
	CANCELLED: 'Reading was stopped.'
};

/** What someone studies for, asked once and used everywhere. Kept on this computer. */
export interface StudyProfile {
	readonly certification?: string;
	readonly experience?: 'new' | 'some' | 'daily';
	readonly goal?: 'exam' | 'work';
	/** Hints before answers: questions open in guided study. */
	readonly hints?: boolean;
	readonly labs?: 'none' | 'design' | 'deploy';
	readonly tool?: 'cli' | 'powershell' | 'terraform';
}
const PROFILE = { experience: ['new', 'some', 'daily'], goal: ['exam', 'work'], labs: ['none', 'design', 'deploy'], tool: ['cli', 'powershell', 'terraform'] } as const;

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseProfile(value: unknown, certifications?: readonly Certification[]): StudyProfile {
	const raw = isRecord(value) ? value : {};
	const one = <K extends keyof typeof PROFILE>(key: K) => (PROFILE[key] as readonly unknown[]).includes(raw[key]) ? { [key]: raw[key] } : {};
	return {
		...(typeof raw.certification === 'string' && /^[a-z0-9-]{1,40}$/.test(raw.certification) && (!certifications || certifications.some(c => c.id === raw.certification)) ? { certification: raw.certification } : {}),
		...one('experience'), ...one('goal'), ...one('labs'), ...one('tool'),
		...(raw.hints === true || raw.hints === 'yes' ? { hints: true } : raw.hints === false || raw.hints === 'no' ? { hints: false } : {}),
	};
}

/** Told to the tutor, so nobody has to say it again in each chat. Only what the person filled in. */
export function profileText(profile: StudyProfile, certification?: Certification): string | undefined {
	const parts = [
		certification && `I study for ${certification.code} (${certification.name}).`,
		profile.experience && { new: 'I am new to this cloud.', some: 'I have used this cloud a little.', daily: 'I work with this cloud every day.' }[profile.experience],
		profile.goal && { exam: 'I am preparing for the exam.', work: 'I want to use this at work.' }[profile.goal],
		profile.hints !== undefined && (profile.hints ? 'Give me hints before answers.' : 'I do not need hints first.'),
		profile.labs && { none: 'I do not want practical exercises.', design: 'I like exercises I can do on the canvas, without deploying.', deploy: 'I like exercises I can deploy; keep them cheap.' }[profile.labs],
		profile.tool && `Show commands in ${{ cli: 'the cloud CLI', powershell: 'PowerShell', terraform: 'Terraform' }[profile.tool]}.`,
	].filter(part => part);
	return parts.length ? parts.join(' ') : undefined;
}

/** An answer as the page sends it, checked against the question. Undefined when it is empty or does not fit. */
export function parseAnswer(value: unknown, question: StudyQuestion): StudyAnswer | undefined {
	if (!isRecord(value)) { return undefined; }
	const options = new Set(question.options.map(option => option.id));
	if (value.type === 'options' || value.type === 'order') {
		if ((value.type === 'order') !== (question.kind === 'ordering') || !Array.isArray(value.ids)) { return undefined; }
		const ids = value.ids.filter((id): id is string => typeof id === 'string' && options.has(id));
		return ids.length && ids.length === value.ids.length && new Set(ids).size === ids.length ? { type: value.type, ids } : undefined;
	}
	if (value.type === 'pairs' && isRecord(value.pairs)) {
		const statements = new Set(question.statements.map(statement => statement.id));
		const pairs = Object.entries(value.pairs).filter((pair): pair is [string, string] => statements.has(pair[0]) && typeof pair[1] === 'string' && options.has(pair[1]));
		return pairs.length ? { type: 'pairs', pairs: Object.fromEntries(pairs) } : undefined;
	}
	if (value.type === 'text' && Array.isArray(value.accepted)) {
		const words = value.accepted.filter((word): word is string => typeof word === 'string' && word.trim().length > 0 && word.length <= 1000).map(word => word.trim());
		return words.length ? { type: 'text', accepted: words } : undefined;
	}
	return undefined;
}

/** Every part has been filled in, so there is something to hand in. */
export function complete(question: StudyQuestion, answer: StudyAnswer | undefined): boolean {
	switch (answer?.type) {
		case undefined: return false;
		case 'options': return !question.pick || answer.ids.length === question.pick;
		case 'order': return !question.pick || answer.ids.length === question.pick;
		case 'pairs': return Object.keys(answer.pairs).length === question.statements.length;
		case 'text': return true;
	}
}

/** An answer in words, for the tutor and the review. */
export function answerText(question: StudyQuestion, answer: StudyAnswer | null | undefined): string {
	const option = (id: string) => {
		const text = question.options.find(option => option.id === id)?.text ?? id;
		return /^[A-Z]$/.test(id) ? `${id}. ${text}` : text;
	};
	switch (answer?.type) {
		case undefined: return '';
		case 'options': return answer.ids.map(option).join('; ');
		case 'order': return answer.ids.map((id, i) => `${i + 1}. ${question.options.find(option => option.id === id)?.text ?? id}`).join('; ');
		case 'pairs': return question.statements.flatMap(statement => answer.pairs[statement.id] ? [`${statement.text}: ${question.options.find(option => option.id === answer.pairs[statement.id])?.text ?? answer.pairs[statement.id]}`] : []).join('; ');
		case 'text': return answer.accepted.join(' or ');
	}
}

/** An answer key as it is typed in the import review: `A, C`, `C, A, B`, `1: yes, 2: no` or the words of a blank. */
export function keyText(answer: StudyAnswer | null | undefined): string {
	switch (answer?.type) {
		case undefined: return '';
		case 'options': case 'order': return answer.ids.join(', ');
		case 'pairs': return Object.entries(answer.pairs).map(([statement, option]) => `${statement}: ${option}`).join(', ');
		case 'text': return answer.accepted.join(' | ');
	}
}

export function readKey(text: string, question: StudyQuestion): StudyAnswer | undefined {
	const option = (word: string) => question.options.find(option => option.id.toLowerCase() === word.trim().toLowerCase())?.id;
	const parts = text.split(/[,;\n]/).map(part => part.trim()).filter(part => part);
	switch (question.kind) {
		case 'fillBlank': case 'hotspot': case 'lab': return parseAnswer({ type: 'text', accepted: text.split('|') }, question);
		case 'statements': case 'matching': return parseAnswer({ type: 'pairs', pairs: Object.fromEntries(parts.map(part => [part.split(/[:=]/)[0].trim(), option(part.split(/[:=]/)[1] ?? '')])) }, question);
		default: return parseAnswer({ type: question.kind === 'ordering' ? 'order' : 'options', ids: (parts.length > 1 ? parts : /^[A-Z]{2,}$/.test(text.trim()) && !option(text) ? [...text.trim()] : parts).map(option) }, question);
	}
}

/** The parts of a question as the import review edits them, one text box each. */
export interface QuestionEdit { readonly kind: string; readonly scenario: string; readonly tables: string; readonly prompt: string; readonly options: string; readonly statements: string; readonly key: string; readonly domain: string }

const markdownTable = ({ header, rows }: Table) => [header, header.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
const choices = (list: readonly Choice[]) => list.map(choice => `${choice.id}. ${choice.text.replaceAll('\n', ' ')}`).join('\n');

export function editOf(question: StudyQuestion, key?: StudyAnswer | null): QuestionEdit {
	return { kind: question.kind, scenario: question.scenario, tables: question.tables.map(markdownTable).join('\n\n'), prompt: question.prompt, options: choices(question.options), statements: choices(question.statements), key: keyText(key), domain: question.domain ?? '' };
}

/** The corrected question, or what is wrong with it. */
export function readEdit(edit: QuestionEdit, original: StudyQuestion): { readonly question: StudyQuestion; readonly key?: StudyAnswer } | { readonly problem: string } {
	const list = (text: string, id: (index: number) => string): Choice[] => text.split('\n').map(line => line.trim()).filter(line => line).map((line, i) => {
		const found = /^\(?([A-Za-z]|\d{1,2}|yes|no|true|false)[.):]\s+(.+)$/i.exec(line);
		return found ? { id: /^[a-z]$/.test(found[1]) ? found[1].toUpperCase() : found[1], text: found[2] } : { id: id(i), text: line };
	});
	const tables = edit.tables.split(/\n\s*\n/).flatMap((block): Table[] => {
		const rows = block.split('\n').filter(line => line.includes('|') && !/^[\s|:-]+$/.test(line)).map(line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()));
		return rows.length > 1 ? [{ header: rows[0], rows: rows.slice(1) }] : [];
	});
	const kind = (Object.keys(KIND_NAMES) as QuestionKind[]).find(kind => kind === edit.kind) ?? original.kind;
	const { pick, domain, ...rest } = original;
	const question: StudyQuestion = {
		...rest, kind, scenario: edit.scenario.trim(), tables, prompt: edit.prompt.trim(), options: list(edit.options, i => String.fromCharCode(65 + i)), statements: list(edit.statements, i => String(i + 1)),
		...(pick && kind === original.kind ? { pick } : {}), ...(edit.domain.trim() ? { domain: edit.domain.trim() } : domain ? { domain } : {})
	};
	if (!question.prompt) { return { problem: 'Write the question itself.' }; }
	if (['singleChoice', 'multipleChoice', 'yesNo', 'trueFalse', 'ordering'].includes(kind) && question.options.length < 2) { return { problem: 'Give at least two answer options, one on each line.' }; }
	if ((kind === 'statements' || kind === 'matching') && !(question.statements.length && question.options.length)) { return { problem: 'Give the statements and the options, one on each line.' }; }
	if ([question.options, question.statements].some(list => new Set(list.map(choice => choice.id)).size !== list.length)) { return { problem: 'Two options have the same letter.' }; }
	if (!edit.key.trim()) { return { question }; }
	const key = readKey(edit.key, question);
	return key ? { question, key } : { problem: 'The answer does not match the options. Use their letters, such as A or A, C.' };
}

/** The scenario in reading order. The service writes `[[table 2]]` where a table stood; one without a mark comes last. */
export function scenarioParts(question: Pick<StudyQuestion, 'scenario' | 'tables'>): (string | Table)[] {
	const left = new Set(question.tables);
	const parts = question.scenario.split(/\[\[table (\d+)\]\]/).map((part, i) => {
		const table = i % 2 ? question.tables[Number(part) - 1] : undefined;
		if (table) { left.delete(table); }
		return i % 2 ? table ?? '' : part.trim();
	});
	return [...parts, ...left].filter(part => part !== '');
}

/** The question as plain text: for the tutor, for looking it up and for a check. Never holds the key. */
export function questionText(question: StudyQuestion): string {
	return [
		...scenarioParts(question).map(part => typeof part === 'string' ? part : markdownTable(part)), question.prompt,
		question.statements.map(statement => `${statement.id}. ${statement.text}`).join('\n'),
		question.options.map(option => /^[A-Z]$/.test(option.id) ? `${option.id}. ${option.text}` : `- ${option.text}`).join('\n'),
	].filter(part => part).join('\n\n');
}

/** The questions an agent set, as a bank document. Options keep their order, so a letter always means the same. */
export function quizDocument(questions: readonly QuizQuestion[]): string {
	return JSON.stringify({ questions: questions.map(q => ({ question: q.question, options: q.options, answer: String.fromCharCode(65 + q.answer), explanation: q.why, topic: q.topic })) });
}

export interface Weak { readonly certification: string; readonly name: string; readonly share: number; readonly answers: number }

/** Domains that went badly, weakest first. One wrong answer says little, so it needs three. */
export function weakDomains(progress: readonly CertificationProgress[], limit = 4): Weak[] {
	return progress.flatMap(({ id, domains }) => domains.flatMap(domain => domain.name && domain.answers >= 3 && domain.right / domain.answers < 0.75
		? [{ certification: id, name: domain.name, share: domain.right / domain.answers, answers: domain.answers }] : []))
		.sort((a, b) => a.share - b.share).slice(0, limit);
}

/** Known means right without help at least twice, on different days or in a row. Below ten known questions nothing is said. */
export function domainLevel(domain: DomainProgress): 'untried' | 'learning' | 'getting there' | 'solid' {
	if (!domain.tried) { return 'untried'; }
	const known = domain.known / domain.questions;
	return known >= 0.8 && domain.known >= 10 ? 'solid' : known >= 0.4 && domain.known >= 5 ? 'getting there' : 'learning';
}

export function clock(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	const two = (n: number) => String(n).padStart(2, '0');
	return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
