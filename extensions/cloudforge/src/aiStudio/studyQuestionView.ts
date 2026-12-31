/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// One question of Quiz Studio: what it says, where it is answered, and what is said about the answer. Three separate
// parts, so options are never buried in an explanation. Pure; unit-tested with `node --test`.

import { escapeHtml, renderMarkdown } from '../agent/agentModel.ts';
import { findConcept, readResources, solve } from '../learning/conceptRules.ts';
import { answerText, clock, complete, KIND_NAMES, scenarioParts, type KeyStatus, type StudyAnswer, type StudyItem, type StudyMode, type StudyQuestion, type StudySession, type Table } from '../learning/study.ts';
import type { ThreadPart } from './aiStudioModel.ts';
import type { StudyState } from './studyFlow.ts';

export const MODE_TEXT: Readonly<Record<StudyMode, { readonly name: string; readonly what: string }>> = {
	guided: { name: 'Guided study', what: 'Hints first, a tutor beside the question, the answer when you ask for it.' },
	practice: { name: 'Practice', what: 'You see after each answer whether it was right, and why.' },
	exam: { name: 'Exam', what: 'No hints and no answers until you finish. With a time limit if you like.' }
};
export const STATUS_TEXT: Readonly<Record<KeyStatus, { readonly label: string; readonly tone: '' | 'ok' | 'warn' }>> = {
	verified: { label: 'Confirmed by an official page', tone: 'ok' },
	disputed: { label: 'An official page says otherwise', tone: 'warn' },
	imported: { label: 'From the document, not checked', tone: '' },
	inferred: { label: 'A model\'s view, not proven', tone: 'warn' },
	unresolved: { label: 'Needs another look', tone: 'warn' }
};

export const button = (action: string, label: string, options: { readonly id?: string | number; readonly kind?: 'primary' | 'chip' | 'link' | 'plain'; readonly off?: boolean; readonly title?: string; readonly answer?: string } = {}) =>
	`<button${options.kind ? ` class="${options.kind}"` : ' class="plain"'} data-action="${action}"${options.id === undefined ? '' : ` data-id="${escapeHtml(String(options.id))}"`}${options.answer ? ` data-answer="${options.answer}"` : ''}${options.title ? ` title="${escapeHtml(options.title)}"` : ''}${options.off ? ' disabled' : ''}>${escapeHtml(label)}</button>`;
export function origin(question: StudyQuestion): string {
	const { document, page, number } = question.source;
	return [document, page ? `page ${page}` : '', number ? `question ${number}` : '', question.domain ?? ''].filter(part => part).join(' · ');
}

/** Markdown, with the names from the question's tables set as code. A PDF does not say which words were. */
function rich(text: string, names: readonly string[]): string {
	const marked = names.length ? text.split(/(`[^`]*`)/).map((part, i) => i % 2 ? part : part.replace(new RegExp(`(?<![\\w-])(${names.map(name => name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'g'), '`$1`')).join('') : text;
	return renderMarkdown(marked);
}
const names = (question: StudyQuestion) => readResources(question).map(resource => resource.name).filter(name => /\d|[a-z][A-Z]|-/.test(name));
/** On one line: an option, a cell or a statement. */
const line = (text: string, known: readonly string[]) => rich(text.replaceAll('\n', ' '), known).replace(/^<p>([\s\S]*)<\/p>$/, '$1');

const table = ({ header, rows }: Table, known: readonly string[]) =>
	`<div class="table"><table>${header.length ? `<thead><tr>${header.map(cell => `<th scope="col">${line(cell, [])}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${line(cell, known)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

/** Everything a question says, without its options in a session. */
export function questionBody(question: StudyQuestion, picture: (file: string) => string | undefined, options = true): string {
	const known = names(question);
	return `${question.caseStudy ? `<p class="muted">Case study: ${escapeHtml(question.caseStudy)}</p>` : ''}<div class="scenario">${scenarioParts(question).map(part => typeof part === 'string' ? rich(part, known) : table(part, known)).join('')}`
		+ question.figures.map(({ page, file }) => {
			const data = file && picture(file);
			return data ? `<figure><img src="${data}" alt="Picture from page ${page}"><figcaption>From page ${page}</figcaption></figure>` : `<p class="muted">A picture on page ${page} belongs here.${file ? '' : ' It could not be taken from the document.'}</p>`;
		}).join('') + `</div><div class="ask">${rich(question.prompt, known)}</div>`
		+ (options && question.statements.length ? `<ol>${question.statements.map(statement => `<li>${line(statement.text, known)}</li>`).join('')}</ol>` : '')
		+ (options && question.options.length ? `<ul class="plainoptions">${question.options.map(option => `<li>${/^[A-Z]$/.test(option.id) ? `<b>${option.id}</b> ` : ''}${line(option.text, known)}</li>`).join('')}</ul>` : '');
}

// ----- where it is answered

type Mark = 'right' | 'wrong' | 'missed' | '';
const MARK_TEXT: Readonly<Record<Mark, string>> = { right: 'Right', wrong: 'Your answer', missed: 'Right answer', '': '' };
const said = (mark: Mark) => mark ? `<span class="said">${MARK_TEXT[mark]}</span>` : '';

function answerArea(item: StudyItem, question: StudyQuestion, answer: StudyAnswer | undefined): string {
	const known = names(question);
	const off = item.shown ? ' disabled' : '';
	const key = item.shown ? item.key?.answer : undefined;
	switch (question.kind) {
		case 'statements': case 'matching': {
			const pairs = answer?.type === 'pairs' ? answer.pairs : {};
			const right = key?.type === 'pairs' ? key.pairs : undefined;
			const mark = (id: string): Mark => !right ? '' : right[id] === pairs[id] ? 'right' : 'wrong';
			const name = (id: string) => question.options.find(option => option.id === id)?.text ?? id;
			if (question.kind === 'statements' && question.options.length <= 3) {
				return `<div class="table answers" data-shape="pairs"><table><thead><tr><th scope="col">Statement</th>${question.options.map(option => `<th scope="col">${line(option.text, [])}</th>`).join('')}${right ? '<th scope="col">Result</th>' : ''}</tr></thead><tbody>`
					+ question.statements.map(statement => `<tr class="${mark(statement.id)}"><td id="s-${escapeHtml(statement.id)}">${line(statement.text, known)}</td>${question.options.map(option => `<td class="pick"><input type="radio" id="a-${escapeHtml(statement.id)}-${escapeHtml(option.id)}" name="s-${escapeHtml(statement.id)}" data-statement="${escapeHtml(statement.id)}" value="${escapeHtml(option.id)}" aria-label="${escapeHtml(option.text.replaceAll('`', ''))}" aria-describedby="s-${escapeHtml(statement.id)}"${pairs[statement.id] === option.id ? ' checked' : ''}${off}></td>`).join('')}${right ? `<td>${mark(statement.id) === 'right' ? 'Right' : `Should be ${escapeHtml(name(right[statement.id] ?? ''))}`}</td>` : ''}</tr>`).join('') + '</tbody></table></div>';
			}
			return `<div class="answers" data-shape="pairs">${item.shown ? '' : `<p class="muted small">Drag an option onto its line, or choose it from the list.</p><div class="chipsrow">${question.options.map(option => `<span class="drag" draggable="true" data-drag="${escapeHtml(option.id)}">${line(option.text, known)}</span>`).join('')}</div>`}<ul class="match">${question.statements.map(statement => `<li class="${mark(statement.id)}" data-drop="${escapeHtml(statement.id)}"><label for="a-${escapeHtml(statement.id)}">${line(statement.text, known)}</label><select id="a-${escapeHtml(statement.id)}" data-statement="${escapeHtml(statement.id)}"${off}><option value="">Choose…</option>${question.options.map(option => `<option value="${escapeHtml(option.id)}"${pairs[statement.id] === option.id ? ' selected' : ''}>${escapeHtml(option.text.replaceAll('`', ''))}</option>`).join('')}</select>${right && mark(statement.id) !== 'right' ? `<span class="said">Should be ${escapeHtml(name(right[statement.id] ?? ''))}</span>` : ''}</li>`).join('')}</ul></div>`;
		}
		case 'ordering': {
			const ids = answer?.type === 'order' ? answer.ids : [];
			const right = key?.type === 'order' ? key.ids : undefined;
			const text = (id: string) => line(question.options.find(option => option.id === id)?.text ?? id, known);
			const rest = question.options.filter(option => !ids.includes(option.id));
			return `<div class="answers order" data-shape="order">${item.shown || !rest.length ? '' : `<div><h4>Actions</h4><ul>${rest.map(option => `<li draggable="true" data-drag="${escapeHtml(option.id)}"><span>${line(option.text, known)}</span>${button('studyOrder', 'Add', { id: option.id, answer: 'add' })}</li>`).join('')}</ul></div>`}`
				+ `<div><h4>In this order${question.pick ? ` (${ids.length} of ${question.pick})` : ''}</h4><ol data-droplist>${ids.map((id, i) => `<li class="${right ? right[i] === id ? 'right' : 'wrong' : ''}" data-drag="${escapeHtml(id)}"${item.shown ? '' : ' draggable="true"'}><span>${text(id)}</span>${item.shown ? '' : `<span class="moves">${button('studyOrder', '↑', { id, answer: 'up', title: 'Earlier', off: i === 0 })}${button('studyOrder', '↓', { id, answer: 'down', title: 'Later', off: i === ids.length - 1 })}${button('studyOrder', '×', { id, answer: 'remove', title: 'Take out' })}</span>`}</li>`).join('') || '<li class="muted">Add or drag the actions here.</li>'}</ol></div></div>`;
		}
		case 'fillBlank': case 'hotspot': case 'lab':
			if (!question.options.length) {
				const text = answer?.type === 'text' ? answer.accepted[0] ?? '' : '';
				return `<div class="answers" data-shape="text"><label class="field"><span>Your answer</span><input id="a-text" value="${escapeHtml(text)}" autocomplete="off" spellcheck="false"${off}></label></div>`;
			}
	}
	const several = question.kind === 'multipleChoice' || question.kind === 'hotspot';
	const picked = answer?.type === 'options' ? answer.ids : [];
	const right = key?.type === 'options' ? key.ids : undefined;
	const why = right ? solve(question)?.why : undefined;
	return `<div class="answers" data-shape="options"><ol class="options">${question.options.map(option => {
		const out = item.ruledOut.includes(option.id) && !item.shown;
		const mark: Mark = !right ? '' : right.includes(option.id) ? picked.includes(option.id) ? 'right' : 'missed' : picked.includes(option.id) ? 'wrong' : '';
		const letter = /^[A-Z]$/.test(option.id) ? option.id : '';
		return `<li><label class="option ${mark}${out ? ' out' : ''}${picked.includes(option.id) ? ' on' : ''}"><input type="${several ? 'checkbox' : 'radio'}" id="a-${escapeHtml(option.id)}" name="answer" value="${escapeHtml(option.id)}"${picked.includes(option.id) ? ' checked' : ''}${out ? ' disabled' : off}>${letter ? `<b>${letter}</b>` : ''}<span>${line(option.text, known)}${why?.[option.id] ? `<small>${escapeHtml(why[option.id])}</small>` : ''}</span>${out ? '<span class="said">Ruled out</span>' : said(mark)}</label></li>`;
	}).join('')}</ol></div>`;
}

const SURE = ['Guessing', 'Fairly sure', 'Certain'];

export function renderSession(state: StudyState, session: StudySession, index: number): ThreadPart[] {
	const item = session.items[index];
	const { question } = item;
	if (!question) { return [{ key: 'gone', html: '<p class="muted">This question is no longer there. Its bank was deleted.</p>' }]; }
	const exam = session.mode === 'exam' && !session.finishedAt;
	const last = index === session.items.length - 1;
	const answer = state.draftAnswer;
	const kind = question.pick ? `Choose ${question.pick}` : KIND_NAMES[question.kind];
	const move = `<div class="actions between"><span>${button('studyPrevious', 'Previous', { off: index === 0 })}</span><span>${last ? session.finishedAt ? button('studyResults', 'Results', { kind: 'primary' }) : button('studyFinish', session.mode === 'exam' ? 'Finish the exam' : 'Finish', item.shown ? { kind: 'primary' } : {}) : button('studyNext', 'Next', item.shown || exam ? { kind: 'primary' } : {})}</span></div>`;
	const sure = item.shown ? item.sure ? `<p class="muted small">You were: ${SURE[item.sure - 1].toLowerCase()}.</p>` : ''
		: `<fieldset class="sure"><legend>How sure are you?</legend>${SURE.map((label, i) => `<label><input type="radio" id="sure-${i + 1}" name="sure" value="${i + 1}"${state.sure === i + 1 ? ' checked' : ''}> ${label}</label>`).join('')}</fieldset>`;
	const parts: ThreadPart[] = [
		{ key: 'q:' + index, html: `<p class="origin muted">${escapeHtml(origin(question))}${item.mine.seen && !item.shown ? ` · asked ${item.mine.seen} time${item.mine.seen === 1 ? '' : 's'} before, ${item.mine.right} right` : ''}</p>${questionBody(question, file => state.pictures.get(`${item.bankId}/${file}`) || undefined, false)}` },
		{
			key: 'a:' + index, html: `<section class="answerbox" aria-label="Your answer"><header><h3>Your answer</h3><span class="muted">${escapeHtml(kind)}</span></header>${answerArea(item, question, answer)}${sure}`
				+ (item.shown || exam ? '' : `<div class="actions">${button('studySubmit', session.mode === 'guided' ? 'Check my answer' : 'Submit', { kind: 'primary', off: !complete(question, answer) })}${state.canHint ? button('studyHint', item.hints ? 'Another hint' : 'Hint') : ''}${button('studyReveal', 'Show answer', { title: 'It counts as not answered' })}</div>`)
				+ (exam ? '<p class="muted small">Saved as you go. You can change it until you finish the exam.</p>' : '') + '</section>'
		},
	];
	if (state.hints.length || (item.ruledOut.length && !item.shown)) {
		parts.push({ key: 'hints', html: `<section class="hints" aria-live="polite"><h3>Hints</h3><ol>${state.hints.map(hint => `<li>${escapeHtml(hint)}</li>`).join('')}${item.ruledOut.length ? `<li>${item.ruledOut.length === 1 ? 'One option is' : `${item.ruledOut.length} options are`} crossed out: ${item.ruledOut.map(escapeHtml).join(', ')}.</li>` : ''}</ol></section>` });
	}
	if (item.shown) { parts.push({ key: 'f:' + index, html: feedback(state, item, question) }); }
	if (!exam) {
		if (state.pages?.length) {
			parts.push({ key: 'pages', html: `<section><h3>Official pages</h3>${state.pages.slice(0, 4).map(page => `<details class="page"><summary>${escapeHtml(page.title)}</summary><div class="extract">${renderMarkdown(page.text.slice(0, 2500))}</div><a href="${escapeHtml(page.url)}">Open the page</a></details>`).join('')}</section>` });
		}
		parts.push({
			key: 'more', html: `<div class="actions">${button('studyDocs', 'Find it in the official docs', { off: !!state.pages?.length })}${state.canBuild ? button('studyBuild', item.shown ? 'Build it on the canvas' : 'See it on the canvas', { title: item.shown ? 'The resources of this question as a practice architecture. Nothing is deployed.' : 'The possible connections, without showing which one is right' }) : ''}</div>`
				+ `<div class="tutorchips">${item.shown ? button('studyAsk', 'Explain the rule', { id: 'explain', kind: 'chip' }) + button('studyAsk', 'Show me a command to check it', { id: 'commands', kind: 'chip' }) : button('studyAsk', 'Ask the tutor for a hint', { id: 'hint', kind: 'chip' }) + button('studyAsk', 'Which concept is this?', { id: 'concept', kind: 'chip' })}</div>`
				+ (item.shown && findConcept(question) ? exercises(item, question) : '')
				+ `<details class="note"${item.mine.note ? ' open' : ''}><summary>My note</summary><div data-form><textarea id="study-note" data-field="note" rows="3" aria-label="My note on this question">${escapeHtml(item.mine.note)}</textarea><div class="actions">${button('studyNote', 'Save the note')}</div></div></details>`
		});
	}
	parts.push({ key: 'move', html: move });
	return parts;
}

function feedback(state: StudyState, item: StudyItem, question: StudyQuestion): string {
	const { key, mark } = item;
	const right = answerText(question, key?.answer);
	const verdict = !item.hasKey ? '<strong>There is no answer key for this question.</strong> Check it against the official documentation, or ask the tutor.'
		: !item.answer ? `<strong>The answer:</strong> ${line(right, names(question))}`
			: mark === 1 ? `<strong>Right${item.hints ? ', with help' : ''}.</strong>` : `<strong>${mark ? 'Partly right' : 'Not right'}.</strong> The answer is ${line(right, names(question))}`;
	const status = key ? STATUS_TEXT[key.status] : undefined;
	const differs = key?.status === 'disputed' && key.imported ? `<p>The document says ${escapeHtml(answerText(question, key.imported))}. The official page supports ${escapeHtml(answerText(question, key.checked))}, so that is what counts here.</p>`
		: key?.status === 'unresolved' && key.checked && key.imported ? `<p>A model came to another answer (${escapeHtml(answerText(question, key.checked))}), without a page that proves it. The document's answer counts.</p>` : '';
	return `<section class="verdict ${!item.hasKey || !item.answer ? '' : mark === 1 ? 'right' : 'wrong'}" role="status"><p>${verdict}</p>`
		+ (key?.explanation ? `<div class="why">${renderMarkdown(key.explanation)}</div>` : '') + (key?.note && key.note !== key.explanation ? `<p>${escapeHtml(key.note)}</p>` : '') + differs
		+ (key?.evidence.length ? key.evidence.map(({ title, url, quote }) => `<blockquote><p>${escapeHtml(quote)}</p><a href="${escapeHtml(url)}">${escapeHtml(title)}</a></blockquote>`).join('') : '')
		+ `<div class="actions">${status && item.hasKey ? `<span class="tag ${status.tone}">${status.label}</span>` : ''}${key?.status === 'verified' || key?.status === 'disputed' ? '' : button('studyCheck', 'Check it against the official docs', { off: !!state.busy })}<button class="plain" data-action="studyBookmark" aria-pressed="${item.mine.bookmarked}">${item.mine.bookmarked ? 'Bookmarked' : 'Bookmark'}</button></div></section>`;
}

/** Small tasks that go with a rule. They need no cloud account; the last ones use the practice architecture. */
function exercises(item: StudyItem, question: StudyQuestion): string {
	const { rule, source, candidates } = findConcept(question)!;
	const fits = candidates.find(candidate => candidate.possible);
	const tasks = [
		`List the resources that share a ${rule.same[0] ?? 'network'}.`, rule.ask, fits ? `On the canvas, connect ${source.name} to a ${rule.place} it can be joined with.` : `Say what would have to change before ${source.name} can be joined with one of the ${rule.place}s.`,
		'Open the Terraform and find the line that refers to each side of the association.', 'Run Validate and read what it says.', 'Ask the tutor for the command that shows the association, and what its output should say.',
	];
	return `<details class="tasks"><summary>Exercises${item.mine.lab ? ' (done)' : ''}</summary><ol>${tasks.map(task => `<li>${escapeHtml(task)}</li>`).join('')}</ol><div class="actions"><button class="plain" data-action="studyLabDone" aria-pressed="${!!item.mine.lab}">${item.mine.lab ? 'Done' : 'Mark as done'}</button></div></details>`;
}

// ----- around it

export function sessionBar(state: StudyState, session: StudySession, index: number): string {
	const item = session.items[index];
	const exam = session.mode === 'exam' && !session.finishedAt;
	return `${button('studyHome', '‹ Learning', { kind: 'link', ...(exam ? { title: session.minutes ? 'The exam stays open, and its time goes on' : 'The exam stays open' } : {}) })}<button class="plain listtoggle" data-toggle="list" aria-label="Show the list of questions">☰</button><strong class="title">${escapeHtml(session.title)}</strong><span class="tag">${MODE_TEXT[session.mode].name}</span><span class="grow"></span>`
		+ (index >= 0 ? `<span class="muted">${index + 1} of ${session.items.length}</span>` : '')
		+ (session.secondsLeft !== null && !session.finishedAt ? `<span class="timer" role="timer" data-timer>${clock(session.secondsLeft)}</span>` : '')
		+ (item ? `<button class="plain" data-action="studyFlag" aria-pressed="${item.flagged}">${item.flagged ? 'Flagged' : 'Flag'}</button>` : '')
		+ (session.finishedAt ? index >= 0 ? button('studyResults', 'Results') : '' : button('studyFinish', 'Finish', { off: !!state.busy }));
}

/** A question in a few words. Many exam questions ask the same thing, and then the situation tells them apart. */
export function short(question: { readonly text: string; readonly scenario: string }): string {
	const prompt = question.text.replaceAll('`', '');
	const same = /^(true or false|what should you|which (\w+ )?(actions?|solutions?|options?) should|does this (solution )?meet)/i.test(prompt);
	return same && question.scenario ? question.scenario.replaceAll('`', '') : prompt;
}

export function sessionList(session: StudySession, index: number): string {
	let study: string | undefined;
	return `<label class="filter"><span class="sr">Show</span><select id="study-filter" data-filter><option value="">All questions</option><option value="open">Not answered</option><option value="flagged">Flagged</option>${session.items.some(item => item.shown) ? '<option value="wrong">Not right</option>' : ''}</select></label><ol>${session.items.map((item, i) => {
		const state = item.shown && item.hasKey ? item.mark === 1 ? 'right' : item.answer ? 'wrong' : 'seen' : item.answer ? 'answered' : 'open';
		const words = { right: 'right', wrong: 'not right', seen: 'answer shown', answered: 'answered', open: 'not answered' }[state];
		const heading = item.question?.caseStudy && item.question.caseStudy !== study ? `<li class="study muted">${escapeHtml(item.question.caseStudy)}</li>` : '';
		study = item.question?.caseStudy;
		const text = item.question ? short({ text: item.question.prompt, scenario: item.question.scenario }) : undefined;
		return `${heading}<li data-state="${state === 'seen' ? 'wrong' : state}"${item.flagged ? ' data-flagged' : ''}><button class="row ${state}" data-action="studyGo" data-id="${i}"${i === index ? ' aria-current="true"' : ''} title="${escapeHtml(text?.slice(0, 300) ?? '')}"><span class="no">${i + 1}</span><span class="text">${escapeHtml(text?.slice(0, 90) ?? 'Deleted')}</span><span class="sr">, ${words}${item.flagged ? ', flagged' : ''}</span>${item.flagged ? '<span class="flag" aria-hidden="true">⚑</span>' : ''}</button></li>`;
	}).join('')}</ol>`;
}

export function renderResults(session: StudySession): ThreadPart[] {
	const { result } = session;
	if (!result) { return []; }
	const wrong = session.items.filter(item => item.question && item.mark !== null && item.mark < 1).length;
	const without = session.items.length - result.marked;
	const minutes = session.finishedAt ? Math.max(1, Math.round((Date.parse(session.finishedAt) - Date.parse(session.startedAt)) / 60_000)) : 0;
	const tile = (value: string, label: string) => `<div class="tile"><strong>${value}</strong><span>${label}</span></div>`;
	return [
		{
			key: 'score', html: `<h2>${result.percent === null ? 'Finished' : `${result.right} of ${result.marked} right`}</h2><p class="muted">${result.percent === null ? 'None of these questions has an answer key, so there is no score.' : result.percent === 100 ? 'Everything right. The questions come back later, so it stays that way.' : 'Go through what went wrong while it is fresh.'}${session.mode === 'exam' ? ' This is your own practice score. Real exams weigh questions differently.' : ''}</p>`
				+ `<div class="tiles">${result.percent === null ? '' : tile(`${Math.round(result.percent)}%`, 'Score')}${tile(String(result.answered), `of ${result.questions} answered`)}${result.helped ? tile(String(result.helped), 'right with a hint') : ''}${result.certainButWrong ? tile(String(result.certainButWrong), 'certain, but not right') : ''}${minutes && minutes < 600 ? tile(String(minutes), minutes === 1 ? 'minute' : 'minutes') : ''}</div>`
				+ (without && result.percent !== null ? `<p class="muted small">${without} did not count: ${session.mode === 'exam' ? 'there is no answer key' : 'not answered, or without an answer key'}.</p>` : '')
				+ `<div class="actions">${wrong ? button('studyRetry', wrong === 1 ? 'Practise the one that went wrong' : `Practise the ${wrong} that went wrong`, { kind: 'primary' }) : ''}${button('studyAsk', 'Go through it with the tutor', { id: 'results' })}${button('studyHome', 'Back to Learning')}</div>`
		},
		...(result.domains.some(domain => domain.name) ? [{ key: 'domains', html: `<section><h3>By domain</h3><div class="table"><table><thead><tr><th>Domain</th><th>Right</th></tr></thead><tbody>${[...result.domains].sort((a, b) => a.right / a.of - b.right / b.of).map(domain => `<tr><td>${escapeHtml(domain.name || 'No domain')}</td><td><meter min="0" max="${domain.of}" value="${domain.right}"></meter> ${domain.right} of ${domain.of}</td></tr>`).join('')}</tbody></table></div></section>` }] : []),
		...(result.certainButWrong ? [{ key: 'surprise', html: `<section><h3>Certain, but not right</h3><p class="muted">Read these first: here you were sure of something that is not so.</p><ul class="links">${session.items.flatMap((item, i) => item.sure === 3 && item.mark !== null && item.mark < 1 && item.question ? [`<li>${button('studyGo', `${i + 1}. ${item.question.prompt.replaceAll('`', '').slice(0, 120)}`, { id: i, kind: 'link' })}</li>`] : []).join('')}</ul></section>` }] : []),
		{ key: 'reviewhint', html: '<p class="muted small">Choose a question in the list to see your answer, the right one and why.</p>' },
	];
}
