/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The quiz card in AI Studio. Pure HTML; every piece of text is escaped here, because questions may come from a model.

import { escapeHtml } from '../agent/agentModel.ts';
import { QUIZ_SIZES, scoreQuiz, type QuizSession } from './quiz.ts';

export interface QuizSetup {
	/** Templates on the open architecture that bring questions. */
	readonly labs: readonly { readonly id: string; readonly name: string }[];
	readonly architecture?: string;
	/** The model that would write questions about the architecture. */
	readonly model?: string;
	readonly exams: readonly { readonly id: string; readonly name: string }[];
	readonly weak: readonly string[];
	readonly busy?: boolean;
	readonly problem?: string;
}

const button = (action: string, label: string, id = '', extra = '') => `<button${extra} data-action="${action}"${id ? ` data-id="${escapeHtml(id)}"` : ''}>${escapeHtml(label)}</button>`;

export function renderQuizSetup(setup: QuizSetup): string {
	if (setup.busy) {
		return `<section class="card quiz" aria-label="Quiz"><h2>Writing your quiz…</h2><p><span class="spin"></span> ${escapeHtml(setup.model ?? 'The model')} is writing questions about ${escapeHtml(setup.architecture ?? 'this architecture')}.</p><div class="actions">${button('quizClose', 'Cancel')}</div></section>`;
	}
	const sources = [
		...setup.labs.map(lab => ({ value: 'lab:' + lab.id, label: lab.name })),
		...(setup.architecture ? [{ value: 'architecture', label: `This architecture: ${setup.architecture}` + (setup.model ? ` (written by ${setup.model})` : ' (connect a model first)') }] : []),
		...setup.exams.map(exam => ({ value: 'exam:' + exam.id, label: exam.name })),
	];
	return `<section class="card quiz" aria-label="New quiz"><h2>New quiz</h2>` +
		(setup.problem ? `<div class="notice warning" role="alert">${escapeHtml(setup.problem)}</div>` : '') +
		`<label>What should it cover?<select data-field="source">${sources.map(s => `<option value="${escapeHtml(s.value)}">${escapeHtml(s.label)}</option>`).join('')}</select></label>` +
		`<label>How many questions?<select data-field="count">${QUIZ_SIZES.map(n => `<option value="${n}">${n} questions</option>`).join('')}</select></label>` +
		(setup.weak.length ? `<p class="muted">Worth practising from earlier quizzes: ${setup.weak.map(escapeHtml).join(', ')}.</p>` : '') +
		`<p class="muted small">Exam choices use CloudForge's own practice questions, matched to the published skills. They are not real exam questions.</p>` +
		`<div class="actions">${button('quizStart', 'Start quiz', '', ' class="primary"')}${button('quizClose', 'Close')}</div></section>`;
}

function renderOptions(session: QuizSession, index: number): string {
	const question = session.quiz.questions[index];
	const picked = session.answers[index];
	const open = picked === undefined;
	return `<ol class="options">${question.options.map((option, i) => {
		const state = open ? (session.phase === 'asking' && session.ruledOut.includes(i) ? 'out' : '') : i === question.answer ? 'right' : i === picked ? 'wrong' : 'other';
		const said = state === 'right' ? ' (right answer)' : state === 'wrong' ? ' (your answer)' : state === 'out' ? ' (ruled out)' : '';
		return `<li><button class="option ${state}" data-action="quizAnswer" data-id="${i}"${open && state !== 'out' ? '' : ' disabled'}><span aria-hidden="true">${String.fromCharCode(65 + i)}</span><span>${escapeHtml(option)}</span>${said ? `<span class="said">${said}</span>` : ''}</button></li>`;
	}).join('')}</ol>`;
}

export function renderQuiz(session: QuizSession): string {
	const { quiz, index } = session;
	const total = quiz.questions.length;
	const head = `<header><h2>${escapeHtml(quiz.title)}</h2><span class="muted small">${escapeHtml(quiz.note)}</span></header>`;
	if (session.phase === 'asking') {
		const question = quiz.questions[index];
		const picked = session.answers[index];
		const last = index + 1 === total;
		const verdict = picked === undefined ? '' : `<div class="verdict ${picked === question.answer ? 'right' : 'wrong'}" role="status"><strong>${picked === question.answer ? 'Correct.' : 'Not quite.'}</strong> ${escapeHtml(question.why)}</div>`;
		const actions = picked === undefined
			? (question.options.length - session.ruledOut.length > 2 ? button('quizHint', 'Hint: rule one out') : '') + button('quizNext', last ? 'Skip and finish' : 'Skip')
			: button('quizNext', last ? 'See results' : 'Next question', '', ' class="primary"');
		return `<section class="card quiz" aria-label="Quiz">${head}<div class="quiz-bar"><span>Question ${index + 1} of ${total}</span><progress max="${total}" value="${index + (picked === undefined ? 0 : 1)}" aria-label="Quiz progress"></progress></div><p class="ask">${escapeHtml(question.question)}</p>${renderOptions(session, index)}${verdict}<div class="actions">${actions}${last ? '' : button('quizFinish', 'End quiz')}</div></section>`;
	}
	const result = scoreQuiz(session);
	if (session.phase === 'review') {
		return `<section class="card quiz" aria-label="Quiz answers">${head}${quiz.questions.map((question, i) => {
			const answer = session.answers[i];
			const mark = answer === question.answer ? 'right' : typeof answer === 'number' ? 'wrong' : 'skipped';
			return `<div class="reviewed"><p class="ask">${i + 1}. ${escapeHtml(question.question)} <span class="pill ${mark === 'right' ? 'ok' : mark === 'wrong' ? 'bad' : ''}">${mark === 'right' ? 'Correct' : mark === 'wrong' ? 'Incorrect' : 'Skipped'}</span></p>${renderOptions(session, i)}<p class="muted">${escapeHtml(question.why)}</p></div>`;
		}).join('')}<div class="actions">${button('quizResults', 'Back to results')}${button('quizNew', 'Create another quiz')}</div></section>`;
	}
	const tile = (kind: string, count: number, label: string) => `<div class="tile ${kind}"><strong>${count}</strong><span>${label}</span></div>`;
	const growth = result.growth.slice(0, 4);
	return `<section class="card quiz" aria-label="Quiz results">${head}<div class="score"><strong>${result.percent}%</strong><span>${result.percent === 100 ? 'All correct.' : result.percent >= 70 ? 'Good. A few points to go over.' : 'Worth another look at the topics below.'}</span></div>` +
		`<div class="tiles">${tile('right', result.correct, 'Correct')}${tile('wrong', result.incorrect, 'Incorrect')}${tile('', result.skipped, 'Skipped')}</div>` +
		(growth.length ? `<h3>Create another quiz based on growth areas</h3><div class="chips row-chips">${growth.map((topic, i) => button('quizGrowth', topic, String(i), ' class="chip"')).join('')}</div>` : '') +
		`<div class="actions">${button('quizReview', 'Review answers', '', ' class="primary"')}${button('quizExplain', 'Explain my results')}${button('quizNew', 'Create another quiz')}${button('quizClose', 'Close')}</div></section>`;
}

export const QUIZ_CSS = `
.quiz .actions button:not(.primary) { background: transparent; color: var(--vscode-foreground); border-color: var(--vscode-widget-border, var(--vscode-panel-border)); }
.quiz .actions button:not(.primary):hover { background: var(--vscode-list-hoverBackground); }
.quiz h2 { font-size: 14px; margin: 0; }
.quiz h3 { font-size: 12px; margin: 12px 0 6px; }
.quiz header { flex-wrap: wrap; gap: 2px 8px; }
.quiz label { display: block; margin: 8px 0; }
.quiz label select { display: block; width: 100%; margin-top: 3px; padding: 4px; }
.quiz-bar { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--vscode-descriptionForeground); margin: 8px 0; }
.quiz-bar progress { flex: 1; height: 5px; accent-color: var(--violet); }
.quiz .ask { font-weight: 600; line-height: 1.45; margin: 8px 0; }
.options { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.option { width: 100%; display: flex; gap: 8px; align-items: baseline; text-align: left; white-space: normal; background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); padding: 6px 8px; border-radius: 6px; }
.option:hover:not(:disabled) { border-color: var(--violet); background: var(--vscode-list-hoverBackground) !important; }
.option:active:not(:disabled) { transform: translateY(1px); }
.option:disabled { opacity: 1; }
.option.out, .option.other { opacity: .6; }
.option.out span:nth-child(2) { text-decoration: line-through; }
.option.right { border-color: var(--vscode-testing-iconPassed, #3fb950); }
.option.wrong { border-color: var(--vscode-errorForeground); }
.option .said { margin-left: auto; font-size: 11px; color: var(--vscode-descriptionForeground); }
.verdict { margin-top: 8px; padding: 6px 8px; border-left: 3px solid var(--vscode-testing-iconPassed, #3fb950); line-height: 1.45; }
.verdict.wrong { border-left-color: var(--vscode-errorForeground); }
.score { display: flex; align-items: baseline; gap: 10px; margin: 10px 0; }
.score strong { font-size: 28px; }
.tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.tile { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; font-size: 11px; }
.tile strong { font-size: 18px; }
.tile.right { border-color: var(--vscode-testing-iconPassed, #3fb950); }
.tile.wrong { border-color: var(--vscode-errorForeground); }
.row-chips { flex-direction: row; flex-wrap: wrap; }
.reviewed + .reviewed { border-top: 1px solid var(--vscode-panel-border); margin-top: 10px; padding-top: 4px; }
`;
