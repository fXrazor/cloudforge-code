/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Quiz tab of AI Studio as HTML: start page, import and its review, banks, and the frame around a question. The
// question itself is in studyQuestionView.ts. Pure; unit-tested with `node --test`. Every text comes from a document or
// a model, so it is escaped here or by renderMarkdown.

import { escapeHtml } from '../agent/agentModel.ts';
import { domainLevel, editOf, KIND_NAMES, PROBLEM_TEXT, weakDomains, type Certification, type QuestionEdit, type StudyBank, type StudyMode, type StudyQuestion } from '../learning/study.ts';
import { renderScenarioWalkthrough } from '../learningWorkbench/scenarioWalkthroughView.ts';
import type { ThreadPart } from './aiStudioModel.ts';
import type { Draft, LearningSearchFilter, StudyState } from './studyFlow.ts';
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

const PROVIDER_LABELS: Readonly<Record<string, string>> = {
	all: 'All clouds',
	azure: 'Azure',
	aws: 'AWS',
	google: 'Google Cloud',
	kubernetes: 'Kubernetes',
	terraform: 'Terraform'
};

function providerLabel(id: string): string {
	return PROVIDER_LABELS[id] ?? id.toUpperCase();
}

function certificationsSection(state: StudyState): ThreadPart | undefined {
	if (!state.certifications.length) { return undefined; }
	const activeProvider = state.certProvider ?? 'all';
	const presentProviders = ['all', ...['azure', 'aws', 'google', 'kubernetes', 'terraform'].filter(p => state.certifications.some(c => c.provider === p))];
	const filtered = state.certifications.filter(c => !c.retired && (activeProvider === 'all' || c.provider === activeProvider));
	const bankCountByCert = new Map<string, number>();
	for (const bank of state.banks) {
		if (bank.certification) { bankCountByCert.set(bank.certification, (bankCountByCert.get(bank.certification) ?? 0) + 1); }
	}
	const pills = presentProviders.map(p => `<button type="button" class="chip" data-action="learningProvider" data-id="${escapeHtml(p)}" aria-pressed="${activeProvider === p}">${escapeHtml(providerLabel(p))}</button>`).join('');
	const cards = filtered.map(cert => {
		const isActive = state.profile.certification === cert.id;
		const banksHere = bankCountByCert.get(cert.id) ?? 0;
		const meta = [count(cert.domains.length, 'domain'), banksHere ? count(banksHere, 'bank') : 'Official guide'].join(' · ');
		return `<article class="cert-card${isActive ? ' is-active' : ''}">
			<div class="cert-card-top">
				<span class="cert-provider prov-${escapeHtml(cert.provider)}">${escapeHtml(providerLabel(cert.provider))}</span>
				<span class="cert-code">${escapeHtml(cert.code)}</span>
				${isActive ? '<span class="cert-active-pill">Active</span>' : ''}
			</div>
			<button type="button" class="cert-title-btn" data-action="learningCert" data-id="${escapeHtml(cert.id)}">${escapeHtml(cert.name)}</button>
			<span class="muted small">${escapeHtml(meta)}</span>
			<div class="actions">
				${button('learningCert', 'Open track', { id: cert.id, kind: 'primary' })}
				${cert.url ? `<button type="button" class="link small" data-action="learningOpenUrl" data-id="${escapeHtml(cert.url)}" title="Open official study guide in your browser">Official guide ↗</button>` : ''}
			</div>
		</article>`;
	}).join('');
	return {
		key: 'certs',
		html: `<section class="cert-section">
			<div class="section-head-row">
				<div>
					<h3>Cloud certifications &amp; learning tracks</h3>
					<p class="muted small">Browse official Azure, AWS, Google Cloud, Kubernetes, and Terraform exam blueprints, links, and domain topics.</p>
				</div>
				<div class="chips" role="group" aria-label="Filter certifications by cloud">${pills}</div>
			</div>
			<div class="cert-grid">${cards}</div>
		</section>`
	};
}

function certScreen(state: StudyState, cert: Certification): ThreadPart[] {
	const isActive = state.profile.certification === cert.id;
	const matchingBanks = state.banks.filter(bank => bank.certification === cert.id);
	const certProgress = state.progress.find(p => p.id === cert.id);
	const domainByName = new Map((certProgress?.domains ?? []).map(d => [d.name, d]));
	const domainsHtml = cert.domains.map(domain => {
		const weightText = domain.min ? `${domain.min}${domain.max && domain.max !== domain.min ? `–${domain.max}` : ''}% of exam` : '';
		const stats = domainByName.get(domain.name);
		const statsHtml = stats && stats.tried > 0
			? `<span class="muted small">${stats.known} of ${stats.questions} known · ${Math.round(stats.right / Math.max(1, stats.answers) * 100)}% right</span>`
			: '';
		const topics = (domain.topics ?? []).slice(0, 14).map(topic => `<button type="button" class="chip" data-action="tutorAskTopic" data-id="${escapeHtml(`${cert.code} — ${domain.name}: ${topic}`)}" title="Ask Study Tutor to teach ${escapeHtml(topic)}">${escapeHtml(topic)}</button>`).join('');
		return `<article class="domain-card">
			<div class="domain-card-head">
				<div>
					<strong>${escapeHtml(domain.name)}</strong>
					${weightText ? `<span class="domain-weight">${escapeHtml(weightText)}</span>` : ''}
					${statsHtml}
				</div>
				<button type="button" class="chip" data-action="tutorAskTopic" data-id="${escapeHtml(`${cert.code} domain: ${domain.name}`)}">Teach with Tutor</button>
			</div>
			${topics ? `<div class="chips">${topics}</div>` : ''}
		</article>`;
	}).join('');

	const banksHtml = matchingBanks.length
		? `<div class="cards">${matchingBanks.map(b => bankCard(b, state.certifications)).join('')}</div>`
		: `<p class="muted">No imported question banks linked to ${escapeHtml(cert.code)} yet. Import a PDF, notes, or paste questions — CloudForge automatically detects ${escapeHtml(cert.code)} domains.</p>`;

	return [
		{
			key: 'cert-head',
			html: `<section class="cert-hero">
				<div class="cert-card-top">
					<span class="cert-provider prov-${escapeHtml(cert.provider)}">${escapeHtml(providerLabel(cert.provider))}</span>
					<span class="cert-code">${escapeHtml(cert.code)}</span>
					${cert.objectives ? `<span class="muted small">Exam guide ${escapeHtml(cert.objectives)}</span>` : ''}
				</div>
				<h2>${escapeHtml(cert.name)}</h2>
				<div class="actions">
					${cert.url ? `<button type="button" class="primary" data-action="learningOpenUrl" data-id="${escapeHtml(cert.url)}">Open Official Study Guide ↗</button>` : ''}
					${isActive ? '<span class="cert-active-pill">Active study track</span>' : button('learningSetCert', 'Set as active track', { id: cert.id })}
					${button('studyImport', 'Import PDF / Notes…')}
					${button('studyPaste', 'Paste questions')}
					<button type="button" class="plain" data-action="tutorAskTopic" data-id="${escapeHtml(`${cert.code} (${cert.name}) overview & study plan`)}">Ask Study Tutor</button>
				</div>
			</section>`
		},
		{
			key: 'cert-domains',
			html: `<section><h3>Exam domains &amp; clickable study topics</h3><p class="muted small">Click any domain or topic chip to open the Study Tutor beside you with a focused explanation or scenario.</p><div class="domain-list">${domainsHtml}</div></section>`
		},
		{
			key: 'cert-banks',
			html: `<section><h3>Your ${escapeHtml(cert.code)} question banks</h3>${banksHtml}</section>`
		}
	];
}

function home(state: StudyState): ThreadPart[] {
	const open = state.sessions.filter(session => !session.finishedAt).slice(0, 3);
	const finished = state.sessions.filter(session => session.finishedAt && session.result?.marked).slice(0, 6);
	const weak = weakDomains(state.progress);
	const certification = certificationName(state.certifications, state.profile.certification);
	const about = [certification, state.profile.goal === 'exam' ? 'for the exam' : state.profile.goal === 'work' ? 'for work' : '', state.profile.hints === true ? 'hints first' : ''].filter(part => part).join(', ');
	const activeCertCount = state.certifications.filter(c => !c.retired).length;
	const summaryTiles = `<div class="dash-stats">
		<div class="stat-tile"><span class="stat-val">${state.banks.length}</span><span class="stat-lbl">Question banks</span></div>
		<div class="stat-tile"><span class="stat-val">${state.scenarios?.length ?? 0}</span><span class="stat-lbl">Canvas scenarios</span></div>
		<div class="stat-tile"><span class="stat-val">${activeCertCount}</span><span class="stat-lbl">Cloud cert tracks</span></div>
		<button type="button" class="stat-tile is-btn" data-action="configureModels" title="Manage AI models in Agent settings"><span class="stat-val is-model">${escapeHtml(state.model ? state.model : 'Not connected')}</span><span class="stat-lbl">Study Tutor model</span></button>
	</div>`;
	const legacyNotice = state.oldBanks > 0
		? `<div class="notice"><span>Found ${count(state.oldBanks, 'legacy sample bank')} from an earlier CloudForge preview.</span> ${button('studyRemoveOld', 'Remove legacy sample data')}</div>`
		: '';
	const parts: ThreadPart[] = [{
		key: 'intro', html: `<div class="dash-hero"><div><h2>Learning Studio</h2><p class="muted">${about ? `Active track: ${escapeHtml(about)}. ${button('studyProfile', 'Change profile', { kind: 'link' })}` : `Multi-cloud exam prep, official certification guides, isolated canvas labs, and your built-in Study Tutor. ${button('studyProfile', 'Set study profile', { kind: 'link' })}`}</p></div>`
			+ `<div class="actions">${button('studyImport', 'Import PDF or notes…', { kind: 'primary', title: 'Pure-Rust PDF + offline Windows OCR + opt-in Vision exhibit rescue. Also supports Markdown, text, CSV, or JSON.' })}${button('studyPaste', 'Paste questions')}<button type="button" class="plain" data-action="tutorToggle">Study Tutor chat</button></div></div>${summaryTiles}${legacyNotice}`
	}];
	parts.push(searchSection(state));
	const certsPart = certificationsSection(state);
	if (certsPart) { parts.push(certsPart); }
	if (open.length) {
		parts.push({ key: 'open', html: `<section><h3>Go on where you were</h3>${open.map(session => `<div class="line"><div><strong>${escapeHtml(session.title)}</strong><span class="muted">${MODE_TEXT[session.mode].name}, ${session.answered} of ${session.questions} answered</span></div>${button('studyResume', 'Continue', { id: session.id })}</div>`).join('')}</section>` });
	}
	parts.push({
		key: 'banks', html: `<section><h3>Your question banks</h3>${state.banks.length ? `<div class="cards">${state.banks.map(bank => bankCard(bank, state.certifications)).join('')}</div>`
			: '<p class="muted">No question banks yet. Import a PDF, exam bank, or your own notes above — or click any certification track to study with the Tutor.</p>'}</section>`
	});
	if (state.scenarios?.length) {
		parts.push({
			key: 'scenarios',
			html: `<section><h3>Saved interactive scenarios</h3><div class="cards">${state.scenarios.slice(0, 12).map(s => `<article class="bank"><strong>${escapeHtml(s.title)}</strong><span class="muted">${escapeHtml(s.provider)} · Saved in Learning DB</span><div class="actions">${button('scenarioOpenSaved', 'Open on Canvas', { id: s.id, kind: 'primary' })}${button('scenarioDelete', 'Delete', { id: s.id })}</div></article>`).join('')}</div></section>`
		});
	}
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

function searchSection(state: StudyState): ThreadPart {
	const query = state.searchQuery ?? '';
	const filter: LearningSearchFilter = state.searchFilter ?? 'all';
	const filters: readonly (readonly [LearningSearchFilter, string])[] = [
		['all', 'All'],
		['weak', 'Weak'],
		['bookmarked', 'Bookmarked'],
		['scenario', 'Has Scenario']
	];
	const hits = state.searchResults ?? [];
	const resultsHtml = hits.length
		? `<div class="search-hits">${hits.map(hit => `<div class="search-hit">
			<div class="search-hit-body">
				<strong>${escapeHtml(hit.text || hit.scenario.slice(0, 140))}</strong>
				<span class="muted small">${escapeHtml([hit.bankName, hit.domain ?? '', hit.hasScenario ? 'Has Scenario' : ''].filter(Boolean).join(' · '))}</span>
			</div>
			<div class="actions">${button('studySearchStart', 'Study', { id: `${hit.bankId}/${hit.id}`, kind: 'primary' })}${button('studyBank', 'Open Bank', { id: hit.bankId })}</div>
		</div>`).join('')}</div>`
		: query || filter !== 'all'
			? '<p class="muted small">No imported questions matched that search yet.</p>'
			: '';
	return {
		key: 'search',
		html: `<section data-form>
			<div class="search-bar">
				<input id="learning-search-input" data-field="search" type="search" value="${escapeHtml(query)}" placeholder="Search all imported questions by concept or keyword (typo-tolerant)…">
				${button('learningSearch', 'Search')}
			</div>
			<div class="chips" role="group" aria-label="Filter questions">
				${filters.map(([id, label]) => `<button type="button" class="chip" data-action="learningFilter" data-id="${id}" aria-pressed="${filter === id}">${label}</button>`).join('')}
			</div>
			${resultsHtml}
		</section>`
	};
}

const countAndLevel = () => select('count', 'How many', [['5', '5'], ['10', '10'], ['20', '20'], ['40', '40']], '10') + select('level', 'Level', [['exam', 'As hard as the exam'], ['harder', 'Harder than the exam']], 'exam');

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
	const write = draft.passages ? `<h3>Write new questions from it</h3><p class="muted">${state.model ? `${escapeHtml(state.model)} reads parts of the document and writes questions about them. Each answer has the sentence and the page it comes from.` : 'A model can read parts of the document and write questions about them. Connect one first.'}</p><div class="pair">${countAndLevel()}</div><div class="actions">${state.model ? button('studyWriteFrom', 'Write questions', { kind: questions.length ? undefined : 'primary', off: !!state.busy }) : '<button type="button" class="plain" data-action="configureModels">Connect a model</button>'}${questions.length ? '' : button('studyHome', 'Cancel')}</div>` : '';
	const naming = select('certification', 'Certification', [['', 'None, or something else'], ...state.certifications.map(c => [c.id, `${c.code}: ${c.name}`] as const)], bank?.certification ?? guess?.id ?? state.profile.certification ?? '', guess && !bank ? `Suggested from the document (${guess.confidence}% sure). Change it if that is wrong.` : 'It sorts the questions into the domains of the exam.')
		+ (bank ? `<input type="hidden" data-field="bank" value="${escapeHtml(bank.id)}"><p>They are added to <strong>${escapeHtml(bank.name)}</strong>.</p>` : `<label class="field"><span>Name</span><input id="study-name" data-field="name" maxlength="120" value="${escapeHtml(draft.document.replace(/\.(pdf|txt|md|markdown|csv|json)$/i, ''))}"></label>`);
	if (!questions.length) {
		return [{ key: 'review', html: `<h2>${escapeHtml(draft.document)}</h2><p>There are no questions in this document, but there is text to write them from.</p><div class="form" data-form>${naming}${write}</div>` }];
	}
	const head = `<h2>${escapeHtml(draft.document)}</h2><dl class="facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
		+ `<div class="form" data-form>${naming}`
		+ (known === questions.length ? '<p>You have all of these already, so there is nothing to save. Your progress on them is unchanged.</p>' : '')
		+ `<div class="actions">${button('studySaveImport', `Save ${count(wanted, 'question')}`, { kind: 'primary', off: !wanted })}${look.length || figures ? button('studyRescueImport', 'Enhance exhibits & fix flagged with AI', { off: !!state.busy || !state.model, title: 'Opt-in Tier 3 Vision LLM pass: reads portal exhibit screenshots and cleans flagged tables/questions.' }) : ''}${button('studyHome', 'Cancel')}${draft.keys ? '' : button('studyKeys', 'Show the answer keys', { title: 'They stay hidden, so you do not see the answers before you study.' })}</div>${write}</div>`;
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
	const bar = (title: string) => ({ key: 'bar', html: `${button('studyHome', '‹ Learning', { kind: 'link' })}<strong>${escapeHtml(title)}</strong>` });
	switch (screen.at) {
		case 'home': {
			const savedScenarioPart = state.activeScenario
				? [{
					key: 'scenario',
					html: renderScenarioWalkthrough({
						scenario: state.activeScenario,
						activeState: state.scenarioState ?? 'before',
						revealed: !!state.scenarioRevealed
					})
				}]
				: [];
			parts.push({ key: 'message', html: say }, ...home(state), ...savedScenarioPart);
			break;
		}
		case 'cert': {
			const cert = state.certifications.find(c => c.id === screen.certificationId);
			if (cert) {
				parts.push(bar(`${cert.code} · ${cert.name}`), { key: 'message', html: say }, ...certScreen(state, cert));
			} else {
				parts.push({ key: 'message', html: say }, ...home(state));
			}
			break;
		}
		case 'profile': parts.push(bar('Study profile'), { key: 'message', html: say }, ...profile(state)); break;
		case 'paste': parts.push(bar('Paste questions'), { key: 'message', html: say }, ...paste()); break;
		case 'start': parts.push(bar('New session'), { key: 'message', html: say }, ...start(state)); break;
		case 'reading': parts.push(bar('Import'), { key: 'message', html: '' }, { key: 'reading', html: `<h2>Reading the document…</h2><progress max="${screen.of || 1}" ${screen.of ? `value="${screen.pages}"` : ''} aria-label="Pages read"></progress><p class="muted" role="status">${screen.of ? `Page ${screen.pages} of ${screen.of}.` : 'Opening it.'} It is read on this computer; nothing is sent.</p><div class="actions">${button('studyStop', 'Cancel')}</div>` }); break;
		case 'review': parts.push(bar('Check the import'), { key: 'message', html: screen.draft.editing ? '' : say }, ...review(state, screen.draft)); break;
		case 'bank': parts.push(bar('Questions'), { key: 'message', html: screen.editing ? '' : say }, ...bank(state)); break;
		case 'session': {
			const { session, index } = screen;
			const scenarioPart = state.activeScenario
				? [{
					key: 'scenario',
					html: renderScenarioWalkthrough({
						scenario: state.activeScenario,
						activeState: state.scenarioState ?? 'before',
						revealed: !!state.scenarioRevealed
					})
				}]
				: [];
			parts.push({ key: 'bar', html: sessionBar(state, session, index) }, { key: 'list', html: sessionList(session, index) }, { key: 'message', html: say }, ...(index < 0 ? renderResults(session) : renderSession(state, session, index)), ...scenarioPart);
		}
	}
	const session = screen.at === 'session' ? screen.session : undefined;
	const examining = session?.mode === 'exam' && !session.finishedAt;
	return { parts: parts.filter(part => part.html), tutor: !!session && !examining, examining: !!examining, ...(session && !session.finishedAt && session.secondsLeft !== null ? { seconds: session.secondsLeft } : {}) };
}
