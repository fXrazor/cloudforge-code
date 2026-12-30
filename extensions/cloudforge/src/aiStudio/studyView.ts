/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Quiz tab of AI Studio as HTML: start page, import and its review, banks, and the frame around a question. The
// question itself is in studyQuestionView.ts. Pure; unit-tested with `node --test`. Every text comes from a document or
// a model, so it is escaped here or by renderMarkdown.

import { escapeHtml } from '../agent/agentModel.ts';
import { domainLevel, editOf, KIND_NAMES, PROBLEM_TEXT, weakDomains, type Certification, type QuestionEdit, type StudyBank, type StudyMode, type StudyQuestion } from '../learning/study.ts';
import type { ThreadPart } from './aiStudioModel.ts';
import type { Draft, StudyState } from './studyFlow.ts';
import { button, MODE_TEXT, origin, questionBody, renderResults, renderSession, sessionBar, sessionList, short, STATUS_TEXT } from './studyQuestionView.ts';

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const select = (field: string, label: string, options: readonly (readonly [value: string, label: string])[], value = '', hint = '') =>
	`<label class="field"><span>${escapeHtml(label)}</span><select id="study-${field}" data-field="${field}">${options.map(([id, text]) => `<option value="${escapeHtml(id)}"${id === value ? ' selected' : ''}>${escapeHtml(text)}</option>`).join('')}</select>${hint ? `<small>${escapeHtml(hint)}</small>` : ''}</label>`;
const plain = (markdown: string) => markdown.replaceAll('`', '');
const day = (iso: string) => iso.slice(0, 10);
const certificationName = (all: readonly Certification[], id: string | null | undefined) => { const found = all.find(c => c.id === id); return found ? `${found.code}: ${found.name}` : ''; };

function message(state: StudyState): string {
	return (state.busy ? `<div class="notice" role="status"><span class="spin"></span> ${escapeHtml(state.busy.text)}${state.busy.stop ? ' ' + button('studyStop', 'Stop') : ''}</div>` : '')
		+ (state.problem ? `<div class="notice warning" role="alert">${escapeHtml(state.problem)}</div>` : '')
		+ (state.done ? `<div class="notice" role="status">${escapeHtml(state.done)}</div>` : '');
}

// ----- start page

function home(state: StudyState): ThreadPart[] {
	const open = state.sessions.filter(session => !session.finishedAt).slice(0, 3);
	const finished = state.sessions.filter(session => session.finishedAt && session.result?.marked).slice(0, 6);
	const weak = weakDomains(state.progress);
	const certification = certificationName(state.certifications, state.profile.certification);
	const about = [certification, state.profile.goal === 'exam' ? 'for the exam' : state.profile.goal === 'work' ? 'for work' : '', state.profile.hints === true ? 'hints first' : ''].filter(part => part).join(', ');
	const parts: ThreadPart[] = [{
		key: 'intro', html: `<h2>What do you want to study?</h2><p class="muted">${about ? `Studying: ${escapeHtml(about)}. ${button('studyProfile', 'Change', { kind: 'link' })}` : `Tell the tutor once what you study for, and it takes that into account. ${button('studyProfile', 'Set it up', { kind: 'link' })}`}</p>`
			+ `<div class="actions">${button('studyImport', 'Import a PDF or notes…', { title: 'PDF, text, Markdown, CSV or JSON, with or without questions in it. It is read on this computer.' })}${button('studyPaste', 'Paste questions')}<span class="narrowonly">${button('studyWide', 'Open beside the canvas', { title: 'With room for the list, the question and the tutor' })}</span></div>`
	}];
	parts.push(writeForm(state));
	if (open.length) {
		parts.push({ key: 'open', html: `<section><h3>Go on where you were</h3>${open.map(session => `<div class="line"><div><strong>${escapeHtml(session.title)}</strong><span class="muted">${MODE_TEXT[session.mode].name}, ${session.answered} of ${session.questions} answered</span></div>${button('studyResume', 'Continue', { id: session.id })}</div>`).join('')}</section>` });
	}
	parts.push({
		key: 'banks', html: `<section><h3>Your questions</h3>${state.banks.length ? `<div class="cards">${state.banks.map(bank => bankCard(bank, state.certifications)).join('')}</div>`
			: '<p class="muted">Nothing here yet. Have new questions written above, or import a document: with questions, or with notes to write questions from.</p>'}${state.oldBanks ? `<p class="muted small">The questions CloudForge used to bring are not shown any more. ${button('studyRemoveOld', 'Remove them', { kind: 'link' })}</p>` : ''}</section>`
	});
	const tried = state.progress.flatMap(({ id, domains }) => domains.some(domain => domain.tried) ? [{ id, domains }] : []);
	if (tried.length) {
		parts.push({
			key: 'progress', html: `<section><h3>How it goes</h3>${weak.length ? `<p>Worth practising: ${weak.map((domain, i) => button('studyWeak', `${domain.name} (${Math.round(domain.share * 100)}% right)`, { id: i, kind: 'chip' })).join(' ')}</p>` : ''}`
				+ tried.map(({ id, domains }) => `<div class="table"><table><caption>${escapeHtml(certificationName(state.certifications, id) || 'Other questions')}</caption><thead><tr><th>Domain</th><th>Known</th><th>Right</th><th>Right the first time</th><th>With a hint</th></tr></thead><tbody>`
					+ domains.map(domain => `<tr><td>${escapeHtml(domain.name || 'No domain')}${weight(state, id, domain.name)}</td><td><meter min="0" max="${domain.questions}" value="${domain.known}" aria-label="Known"></meter> ${domain.known} of ${domain.questions}, ${domainLevel(domain)}</td><td>${domain.answers ? `${Math.round(domain.right / domain.answers * 100)}% of ${domain.answers}` : '–'}</td><td>${domain.tried ? `${Math.round(domain.first / domain.tried * 100)}%` : '–'}</td><td>${domain.helped}</td></tr>`).join('')
					+ '</tbody></table></div>').join('') + '<p class="muted small">A question counts as known after two right answers in a row without a hint. It comes back later, so it stays known.</p></section>'
		});
	}
	if (finished.length) {
		parts.push({ key: 'finished', html: `<section><h3>Earlier results</h3>${finished.map(session => `<div class="line"><div><strong>${escapeHtml(session.title)}</strong><span class="muted">${MODE_TEXT[session.mode].name}, ${day(session.startedAt)}</span></div><span>${session.result!.right} of ${session.result!.marked}</span>${button('studyResume', 'Review', { id: session.id })}</div>`).join('')}</section>` });
	}
	return parts;
}

const countAndLevel = () => select('count', 'How many', [['5', '5'], ['10', '10'], ['20', '20'], ['40', '40']], '10') + select('level', 'Level', [['exam', 'As hard as the exam'], ['harder', 'Harder than the exam']], 'exam');

/** New questions, about anything. Nothing here comes with CloudForge. */
function writeForm(state: StudyState): ThreadPart {
	const { screen, profile } = state;
	const sources: (readonly [string, string])[] = [
		...state.certifications.filter(c => !c.retired).map(c => [`exam:${c.id}`, `${c.code}: ${c.name}`] as const),
		...(state.architecture ? [['architecture', `This architecture: ${state.architecture}`] as const] : []),
		...state.labs.map(lab => [`lab:${lab.id}`, /^lab\b/i.test(lab.name) ? lab.name : `Lab: ${lab.name}`] as const),
		['topic', 'Only the topic I type'],
	];
	const wanted = (screen.at === 'home' && screen.source) || (profile.certification ? `exam:${profile.certification}` : state.architecture ? 'architecture' : sources[0][0]);
	// A template that is not in this architecture can be asked about from the library.
	if (wanted.startsWith('lab:') && !sources.some(([id]) => id === wanted)) { sources.push([wanted, 'The lab from the library']); }
	return {
		key: 'write', html: `<section class="form" data-form><h3>New questions, written by AI</h3><div class="pair">${select('source', 'About', sources, wanted)}<label class="field"><span>Topic (optional)</span><input id="study-topic" data-field="topic" maxlength="200" placeholder="Such as private endpoints or NAT gateways"></label></div><div class="pair">${countAndLevel()}</div>`
			+ `<div class="actions">${state.model ? button('studyWrite', 'Write questions', { kind: 'primary', off: !!state.busy }) : '<button type="button" class="primary" data-action="configureModels">Connect a model</button>'}</div>`
			+ `<p class="muted small">${state.model ? `${escapeHtml(state.model)} writes different questions each time, from the official documentation. ` : 'A model writes different questions each time, from the official documentation. '}Each one is answered a second time without its key, and dropped when the answers differ.</p></section>`
	};
}

function weight(state: StudyState, certification: string, domain: string): string {
	const found = state.certifications.find(c => c.id === certification)?.domains.find(d => d.name === domain);
	return found?.min ? ` <small class="muted">${found.min}${found.max && found.max !== found.min ? `–${found.max}` : ''}% of the exam</small>` : '';
}

function bankCard(bank: StudyBank, certifications: readonly Certification[]): string {
	if (bank.damaged) {
		return `<article class="bank"><strong>${escapeHtml(bank.name)}</strong><span class="muted">This bank could not be read.</span><div class="actions">${button('studyDeleteBank', 'Delete', { id: bank.id })}</div></article>`;
	}
	const facts = [count(bank.questions, 'question'), `${bank.known} known`, bank.due ? `${bank.due} to repeat today` : '', bank.flagged ? `${bank.flagged} flagged` : '', bank.disputed ? `${bank.disputed} with a disputed answer` : '', bank.noKey ? `${bank.noKey} without an answer key` : ''].filter(part => part);
	return `<article class="bank"><strong>${escapeHtml(bank.name)}</strong><span class="muted">${escapeHtml([certificationName(certifications, bank.certification), ...facts].filter(part => part).join(' · '))}</span><meter min="0" max="${bank.questions}" value="${bank.known}" aria-label="Known questions"></meter>`
		+ `<div class="actions">${button('studyStart', 'Study', { id: bank.id, kind: 'primary' })}${button('studyBank', 'Open', { id: bank.id })}</div></article>`;
}

function profile(state: StudyState): ThreadPart[] {
	const { profile } = state;
	const any = ['', 'No preference'] as const;
	return [{
		key: 'profile', html: `<section class="form" data-form><h2>What you study for</h2><p class="muted">Fill in what helps; everything can stay empty. It is kept on this computer and told to the tutor.</p>`
			+ select('certification', 'Certification', [['', 'None, or something else'], ...state.certifications.map(c => [c.id, `${c.code}: ${c.name}`] as const)], profile.certification)
			+ select('goal', 'I am', [any, ['exam', 'preparing for the exam'], ['work', 'learning this for work']], profile.goal)
			+ select('experience', 'Experience with this cloud', [any, ['new', 'New to it'], ['some', 'Used it a little'], ['daily', 'Work with it every day']], profile.experience)
			+ select('hints', 'Hints before answers', [any, ['yes', 'Yes, let me find it myself'], ['no', 'No, show me the answer']], profile.hints === undefined ? '' : profile.hints ? 'yes' : 'no')
			+ select('labs', 'Practical exercises', [any, ['design', 'On the canvas only, nothing is deployed'], ['deploy', 'Exercises I can deploy, as cheap as possible'], ['none', 'No exercises']], profile.labs)
			+ select('tool', 'Show commands in', [any, ['cli', 'Azure CLI, AWS CLI or gcloud'], ['powershell', 'PowerShell'], ['terraform', 'Terraform']], profile.tool)
			+ `<div class="actions">${button('studySaveProfile', 'Save', { kind: 'primary' })}${button('studyHome', 'Cancel')}</div></section>`
	}];
}

function start(state: StudyState): ThreadPart[] {
	const { screen } = state;
	const bank = screen.at === 'start' ? state.banks.find(bank => bank.id === screen.bankId) : undefined;
	if (screen.at !== 'start' || !bank) { return []; }
	const domains = Object.entries(bank.domains);
	const picks = ([['all', 'All questions', bank.questions], ['due', 'What is due for repeating', bank.due], ['new', 'Not asked yet', bank.questions - bank.seen], ['incorrect', 'Wrong the last time', undefined], ['weak', 'My weakest first', bank.seen || 0], ['flagged', 'Flagged', bank.flagged], ['bookmarked', 'With a bookmarked explanation', bank.bookmarked]] as const)
		.filter(([, , n]) => n !== 0).filter(([id]) => id !== 'incorrect' || bank.seen > 0);
	return [{
		key: 'start', html: `<section class="form" data-form><h2>${escapeHtml(bank.name)}</h2><fieldset class="modes"><legend>How do you want to study?</legend>${(Object.keys(MODE_TEXT) as StudyMode[]).map(mode => `<label class="mode${screen.mode === mode ? ' on' : ''}"><input type="radio" id="study-mode-${mode}" name="mode" data-field="mode" data-change="studyMode" value="${mode}"${screen.mode === mode ? ' checked' : ''}><span><strong>${MODE_TEXT[mode].name}</strong><small>${MODE_TEXT[mode].what}</small></span></label>`).join('')}</fieldset>`
			+ `<div class="pair">${select('pick', 'Questions', picks.map(([id, label, n]) => [id, n === undefined ? label : `${label} (${n})`] as const), screen.pick)}`
			+ select('count', 'How many', [['0', 'All of them'], ...[5, 10, 20, 40, 60].filter(n => n < bank.questions).map(n => [String(n), String(n)] as const)], bank.questions > 20 ? '20' : '0')
			+ (screen.mode === 'exam' ? select('minutes', 'Time limit', [['0', 'No limit'], ...[15, 30, 45, 60, 90, 100, 120, 180].map(n => [String(n), `${n} minutes`] as const)], '0') : '') + '</div>'
			+ (domains.length > 1 ? `<fieldset class="domains"><legend>Domains</legend>${domains.map(([name, n]) => `<label><input type="checkbox" data-field="domains" data-many value="${escapeHtml(name)}" checked> ${escapeHtml(name)} <span class="muted">${n}</span></label>`).join('')}</fieldset>` : '')
			+ `<label class="check"><input type="checkbox" data-field="shuffle"${screen.mode === 'guided' ? '' : ' checked'}> In a random order</label>`
			+ (screen.mode === 'exam' && bank.noKey ? `<p class="muted small">${count(bank.noKey, 'question')} in this bank ha${bank.noKey === 1 ? 's' : 've'} no answer key and will not count in the score.</p>` : '')
			+ `<div class="actions">${button('studyBegin', screen.mode === 'exam' ? 'Start the exam' : 'Start', { kind: 'primary' })}${button('studyHome', 'Back')}</div></section>`
	}];
}

// ----- import

function paste(): ThreadPart[] {
	return [{ key: 'paste', html: `<section class="form" data-form><h2>Paste questions</h2><p class="muted">Paste them as they are: the scenario, the table, the options with their letters and, if you have it, the answer. Copied tables that lost their lines are put back where possible.</p><label class="field"><span>Name</span><input id="study-name" data-field="name" maxlength="120" placeholder="Pasted questions"></label><label class="field"><span>Questions</span><textarea id="study-text" data-field="text" rows="16" spellcheck="false"></textarea></label><div class="actions">${button('studyReadPasted', 'Read them', { kind: 'primary' })}${button('studyHome', 'Cancel')}</div></section>` }];
}

function review(state: StudyState, draft: Draft): ThreadPart[] {
	const changed = (question: StudyQuestion) => draft.changes.get(question.id)?.question ?? question;
	const skipped = (question: StudyQuestion) => !!draft.changes.get(question.id)?.skip;
	const fixed = (question: StudyQuestion) => !!draft.changes.get(question.id)?.question;
	const hasKey = (question: StudyQuestion) => draft.withKey.has(question.id) || !!draft.changes.get(question.id)?.key;
	// Without a key a question can still be studied, so that alone is not a reason to look at it.
	const unsure = (question: StudyQuestion) => !fixed(question) && (question.confidence < 85 || question.problems.some(problem => problem !== 'missingKey' && problem !== 'duplicate'));
	const { questions } = draft;
	const kinds = new Map<string, number>();
	const domains = new Set(questions.flatMap(question => question.domain ? [question.domain] : []));
	for (const question of questions) { kinds.set(KIND_NAMES[question.kind], (kinds.get(KIND_NAMES[question.kind]) ?? 0) + 1); }
	const having = (problem: (typeof questions)[number]['problems'][number]) => questions.filter(question => question.problems.includes(problem)).length;
	const known = Object.keys(draft.alreadySaved).length;
	const look = questions.filter(question => unsure(question) && !skipped(question));
	const tables = questions.reduce((sum, question) => sum + question.tables.length, 0);
	const figures = questions.reduce((sum, question) => sum + question.figures.length, 0);
	const wanted = questions.filter(question => !skipped(question)).length;
	const facts: (readonly [string, string])[] = [
		['Questions', String(questions.length)], ['Kinds', [...kinds].map(([name, n]) => `${name} ${n}`).join(', ')], ['Read with certainty', `${Math.round(questions.reduce((sum, question) => sum + question.confidence, 0) / questions.length)}% on average`],
		['With an answer key', `${questions.filter(hasKey).length} of ${questions.length}`], ['Tables and pictures', `${count(tables, 'table')}, ${count(figures, 'picture')}`],
		...(domains.size ? [['Domains named', [...domains].slice(0, 6).join(', ')] as const] : []),
		...(having('missingOptions') + having('optionGap') ? [['Missing options', count(having('missingOptions') + having('optionGap'), 'question')] as const] : []),
		...(having('duplicate') ? [['Twice in the document', count(having('duplicate'), 'question')] as const] : []), ...(known ? [['Already in a bank', count(known, 'question')] as const] : []),
	];
	const bank = state.banks.find(bank => bank.id === draft.bankId);
	const guess = draft.certification;
	const write = draft.passages ? `<h3>Write new questions from it</h3><p class="muted">${state.model ? `${escapeHtml(state.model)} reads parts of the document and writes questions about them. Each answer has the sentence and the page it comes from.` : 'A model can read parts of the document and write questions about them. Connect one first.'}</p><div class="pair">${countAndLevel()}</div><div class="actions">${state.model ? button('studyWriteFrom', 'Write questions', { kind: questions.length ? undefined : 'primary', off: !!state.busy }) : '<button type="button" data-action="configureModels">Connect a model</button>'}${questions.length ? '' : button('studyHome', 'Cancel')}</div>` : '';
	const naming = select('certification', 'Certification', [['', 'None, or something else'], ...state.certifications.map(c => [c.id, `${c.code}: ${c.name}`] as const)], bank?.certification ?? guess?.id ?? state.profile.certification ?? '', guess && !bank ? `Suggested from the document (${guess.confidence}% sure). Change it if that is wrong.` : 'It sorts the questions into the domains of the exam.')
		+ (bank ? `<input type="hidden" data-field="bank" value="${escapeHtml(bank.id)}"><p>They are added to <strong>${escapeHtml(bank.name)}</strong>.</p>` : `<label class="field"><span>Name</span><input id="study-name" data-field="name" maxlength="120" value="${escapeHtml(draft.document.replace(/\.(pdf|txt|md|markdown|csv|json)$/i, ''))}"></label>`);
	if (!questions.length) {
		return [{ key: 'review', html: `<h2>${escapeHtml(draft.document)}</h2><p>There are no questions in this document, but there is text to write them from.</p><div class="form" data-form>${naming}${write}</div>` }];
	}
	const head = `<h2>${escapeHtml(draft.document)}</h2><dl class="facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
		+ `<div class="form" data-form>${naming}`
		+ (known === questions.length ? '<p>You have all of these already, so there is nothing to save. Your progress on them is unchanged.</p>' : '')
		+ `<div class="actions">${button('studySaveImport', `Save ${count(wanted, 'question')}`, { kind: 'primary', off: !wanted })}${button('studyHome', 'Cancel')}${draft.keys ? '' : button('studyKeys', 'Show the answer keys', { title: 'They stay hidden, so you do not see the answers before you study.' })}</div>${write}</div>`;
	const others = questions.filter(question => !look.includes(question));
	const shown = draft.all ? others : others.slice(0, 20);
	return [
		{ key: 'review', html: head },
		...(look.length ? [{ key: 'lookhead', html: `<h3>Please look at ${look.length === 1 ? 'this one' : `these ${look.length}`}</h3><p class="muted">CloudForge is not sure it read ${look.length === 1 ? 'it' : 'them'} correctly.</p>` }] : []),
		...look.slice(0, draft.all ? undefined : 50).map(question => reviewed(question)),
		{ key: 'otherhead', html: others.length ? `<h3>${look.length ? 'The others' : 'All questions'}</h3>` : '' },
		...shown.map(question => reviewed(question)),
		...(shown.length < others.length || (look.length > 50 && !draft.all) ? [{ key: 'more', html: button('studyMore', `Show all ${questions.length}`) }] : []),
	].filter(part => part.html);

	function reviewed(question: StudyQuestion): ThreadPart {
		const now = changed(question);
		const change = draft.changes.get(question.id);
		const said = draft.keys?.[question.id];
		const editing = draft.editing === question.id;
		const problems = fixed(question) ? [] : question.problems.filter(problem => problem !== 'missingKey' || !hasKey(question)).map(problem => PROBLEM_TEXT[problem]);
		const saved = draft.alreadySaved[question.id];
		const title = `${question.source.number ? `Question ${question.source.number}` : 'Question'}${question.source.page ? `, page ${question.source.page}` : ''}`;
		const notes = [...problems, ...(saved ? [`Already in ${saved}`] : []), ...(fixed(question) ? ['Corrected by you'] : [])];
		return {
			key: 'q:' + question.id, html: `<article class="reviewed${change?.skip ? ' skipped' : ''}"><header><strong>${escapeHtml(title)}</strong><span class="muted">${escapeHtml(KIND_NAMES[now.kind])}${question.confidence < 100 && !fixed(question) ? `, ${question.confidence}% sure` : ''}</span>${notes.map(note => `<span class="tag warn">${escapeHtml(note)}</span>`).join('')}</header>`
				+ (editing ? editForm(editOf(now, change?.key ?? said?.imported), question.id, state.problem, said?.note) : `<details><summary>${escapeHtml(plain(now.prompt).slice(0, 200) || 'No question text')}</summary>${questionBody(now, () => undefined)}${draft.keys ? `<p>Answer key: ${escapeHtml(editOf(now, change?.key ?? said?.imported).key || said?.note || 'none')}</p>` : ''}</details>`
					+ `<div class="actions">${button('studyEdit', 'Correct', { id: question.id })}${button('studySkip', change?.skip ? 'Include it' : 'Leave out', { id: question.id })}</div>`) + '</article>'
		};
	}
}

function editForm(edit: QuestionEdit, id: string, problem?: string, note?: string): string {
	const area = (field: keyof QuestionEdit, label: string, rows: number, hint = '') => `<label class="field"><span>${label}</span><textarea id="study-${field}" data-field="${field}" rows="${rows}" spellcheck="false">${escapeHtml(edit[field])}</textarea>${hint ? `<small>${hint}</small>` : ''}</label>`;
	const lines = (text: string, least: number) => Math.min(14, Math.max(least, text.split('\n').length + 1));
	return `<div class="form" data-form>${problem ? `<div class="notice warning" role="alert">${escapeHtml(problem)}</div>` : ''}${note ? `<p class="muted">${escapeHtml(note)}</p>` : ''}`
		+ select('kind', 'Kind', Object.entries(KIND_NAMES), edit.kind) + area('scenario', 'Scenario', lines(edit.scenario, 3)) + area('tables', 'Tables', lines(edit.tables, 2), 'One row on each line, with | between the cells. The first row holds the names of the columns. [[table 1]] in the scenario is where the first table stands.')
		+ area('prompt', 'Question', lines(edit.prompt, 2)) + (edit.statements || edit.kind === 'statements' || edit.kind === 'matching' ? area('statements', 'Statements', lines(edit.statements, 2), 'One on each line.') : '')
		+ area('options', 'Options', lines(edit.options, 4), 'One on each line, such as A. Virtual network')
		+ `<label class="field"><span>Right answer</span><input id="study-key" data-field="key" value="${escapeHtml(edit.key)}"><small>Letters such as A, or A, C. For statements 1: yes, 2: no.</small></label><label class="field"><span>Domain</span><input id="study-domain" data-field="domain" value="${escapeHtml(edit.domain)}"></label>`
		+ `<div class="actions">${button('studySaveEdit', 'Keep these corrections', { id, kind: 'primary' })}${button('studyEdit', 'Cancel')}</div></div>`;
}

// ----- a bank

function bank(state: StudyState): ThreadPart[] {
	if (state.screen.at !== 'bank') { return []; }
	const { bank, editing } = state.screen;
	const about = state.banks.find(item => item.id === bank.bankId);
	if (editing) {
		return [{ key: 'edit:' + editing.id, html: `<h2>Question ${escapeHtml(editing.source.number ?? '')}</h2><p class="muted">${escapeHtml(origin(editing))}</p>${editForm(editOf(editing), editing.id, state.problem)}<div class="actions">${button('studyDeleteQuestion', 'Delete this question', { id: editing.id })}</div>` }];
	}
	const rows = bank.questions.map(row => {
		const known = !row.seen ? 'Not asked yet' : row.lastRight ? 'Right the last time' : 'Wrong the last time';
		const status = row.hasKey ? STATUS_TEXT[row.status] : { label: 'No answer key', tone: 'warn' };
		return `<tr data-row data-words="${escapeHtml(plain(`${row.text} ${row.scenario} ${row.domain ?? ''} ${row.number ?? ''}`).toLowerCase())}"><td>${escapeHtml(row.number ?? '')}</td><td><button class="link" data-action="studyEdit" data-id="${escapeHtml(row.id)}">${escapeHtml(short(row).slice(0, 160))}</button><small class="muted">${escapeHtml([KIND_NAMES[row.kind], row.domain ?? ''].filter(part => part).join(' · '))}</small></td><td><span class="tag ${status.tone}">${status.label}</span></td><td>${known}${row.flagged ? ', flagged' : ''}${row.bookmarked ? ', bookmarked' : ''}${row.note ? ', with a note' : ''}</td></tr>`;
	});
	return [
		{ key: 'bankhead', html: `<h2>${escapeHtml(bank.name)}</h2><p class="muted">${escapeHtml([certificationName(state.certifications, bank.certification), count(bank.questions.length, 'question'), about ? `${about.verified} confirmed by official pages` : ''].filter(part => part).join(' · '))}</p>`
			+ `<div class="actions">${button('studyStart', 'Study', { id: bank.bankId, kind: 'primary' })}${button('studyCheckBank', 'Check the answers', { id: bank.bankId, title: 'Looks each answer up in the official documentation' })}${button('studyImport', 'Add from a file…', { id: bank.bankId })}${button('studyPaste', 'Paste more', { id: bank.bankId })}${button('studyDeleteBank', 'Delete', { id: bank.bankId })}</div>` },
		{ key: 'find', html: '<label class="field"><span>Find</span><input id="study-find" data-find type="search" placeholder="Words, domain or number"></label>' },
		{ key: 'rows', html: `<div class="table"><table><thead><tr><th>No.</th><th>Question</th><th>Answer key</th><th>You</th></tr></thead><tbody>${rows.join('')}</tbody></table></div><p class="muted" data-nomatch hidden>No question has all of these words.</p>` },
	];
}

export interface StudyPage {
	/** `bar`, `list` and everything else, which goes in the middle in this order. */
	readonly parts: readonly ThreadPart[];
	/** The chat belongs beside this. */
	readonly tutor: boolean;
	readonly examining: boolean;
	/** Seconds left in a timed exam. */
	readonly seconds?: number;
}

export function renderStudy(state: StudyState): StudyPage {
	const { screen } = state;
	const parts: ThreadPart[] = [];
	const say = message(state);
	const bar = (title: string) => ({ key: 'bar', html: `${button('studyHome', '‹ Quiz', { kind: 'link' })}<strong>${escapeHtml(title)}</strong>` });
	switch (screen.at) {
		case 'home': parts.push({ key: 'message', html: say }, ...home(state)); break;
		case 'profile': parts.push(bar('Study profile'), { key: 'message', html: say }, ...profile(state)); break;
		case 'paste': parts.push(bar('Paste questions'), { key: 'message', html: say }, ...paste()); break;
		case 'start': parts.push(bar('New session'), { key: 'message', html: say }, ...start(state)); break;
		case 'reading': parts.push(bar('Import'), { key: 'message', html: '' }, { key: 'reading', html: `<h2>Reading the document…</h2><progress max="${screen.of || 1}" ${screen.of ? `value="${screen.pages}"` : ''} aria-label="Pages read"></progress><p class="muted" role="status">${screen.of ? `Page ${screen.pages} of ${screen.of}.` : 'Opening it.'} It is read on this computer; nothing is sent.</p><div class="actions">${button('studyStop', 'Cancel')}</div>` }); break;
		case 'review': parts.push(bar('Check the import'), { key: 'message', html: screen.draft.editing ? '' : say }, ...review(state, screen.draft)); break;
		case 'bank': parts.push(bar('Questions'), { key: 'message', html: screen.editing ? '' : say }, ...bank(state)); break;
		case 'session': {
			const { session, index } = screen;
			parts.push({ key: 'bar', html: sessionBar(state, session, index) }, { key: 'list', html: sessionList(session, index) }, { key: 'message', html: say }, ...(index < 0 ? renderResults(session) : renderSession(state, session, index)));
		}
	}
	const session = screen.at === 'session' ? screen.session : undefined;
	const examining = session?.mode === 'exam' && !session.finishedAt;
	return { parts: parts.filter(part => part.html), tutor: !!session && !examining, examining: !!examining, ...(session && !session.finishedAt && session.secondsLeft !== null ? { seconds: session.secondsLeft } : {}) };
}
