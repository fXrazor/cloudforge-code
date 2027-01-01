/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Dedicated built-in Study Tutor chat for Learning Studio. Runs strictly in read/sandbox mode
// using the user's connected AI model (never touches production Terraform workspaces) and stays
// spoiler-safe while an exam or practice question's answer is still hidden.

import { escapeHtml, renderMarkdown } from '../agent/agentModel.ts';
import { profileText, type Certification, type StudyItem, type StudyProfile } from '../learning/study.ts';

export interface TutorMessage {
	readonly id: string;
	readonly role: 'user' | 'assistant';
	readonly text: string;
	readonly at: string;
}

export interface TutorPromptChip {
	readonly label: string;
	readonly prompt: string;
}

export interface TutorContext {
	readonly profile: StudyProfile;
	readonly certification?: Certification;
	readonly item?: StudyItem;
	readonly scenarioTitle?: string;
	readonly recallContext?: string;
	readonly bankHits?: readonly string[];
	readonly history: readonly TutorMessage[];
}

export interface TutorViewState {
	readonly open: boolean;
	readonly busy: boolean;
	readonly model?: string;
	readonly error?: string;
	readonly messages: readonly TutorMessage[];
	readonly chips: readonly TutorPromptChip[];
	readonly contextLabel?: string;
	readonly examining?: boolean;
}

/** Context-aware starter prompts for the built-in Learning Studio Tutor chat. */
export function tutorPromptChips(certification?: Certification, item?: StudyItem): TutorPromptChip[] {
	if (item?.question) {
		return item.shown
			? [
				{ label: 'Explain why each option is right or wrong', prompt: 'Walk through each answer option for this question and explain under the hood why the right one works and why the distractors fail.' },
				{ label: 'Key exam takeaway', prompt: 'Give me a concise 3-bullet mental model so I remember this rule on exam day.' },
				{ label: 'Related CLI / Terraform', prompt: 'Show the real cloud CLI or Terraform pattern behind this question.' }
			]
			: [
				{ label: 'Give me a hint (no spoiler)', prompt: 'Give me a spoiler-free hint about the underlying cloud mechanic without telling me which option is correct.' },
				{ label: 'Break down the scenario', prompt: 'Explain what each resource and constraint in this scenario does, without revealing the answer.' },
				{ label: 'Ask a guiding question', prompt: 'Ask me one guiding question that helps me deduce the right answer myself.' }
			];
	}
	if (certification) {
		const topDomain = certification.domains[0]?.name ?? 'the core domains';
		return [
			{ label: `Explain ${certification.code} exam traps`, prompt: `What are the top 5 exam traps and subtle distinctions tested in ${certification.code} (${certification.name})?` },
			{ label: `Teach: ${topDomain}`, prompt: `Teach me "${topDomain}" for ${certification.code} with a concise mental model and one realistic scenario question (hide the answer until I reply).` },
			{ label: 'Give me a practice scenario', prompt: `Write one realistic multi-service scenario question for ${certification.code}. Wait for my answer before revealing the solution.` }
		];
	}
	return [
		{ label: 'Quiz me on a cloud topic', prompt: 'Ask me one realistic cloud architecture scenario question (Azure, AWS, GCP, Kubernetes, or Terraform) and wait for my answer before explaining.' },
		{ label: 'Compare Azure vs AWS networking', prompt: 'Compare Azure VNet peering, UDRs, and NSGs with AWS VPC peering, route tables, and security groups in a crisp table.' },
		{ label: 'Explain Terraform state & locking', prompt: 'Explain how Terraform remote state, state locking, drift, and moved blocks work under the hood.' }
	];
}

/** Builds a spoiler-safe, grounded prompt for the isolated Learning Studio Tutor. */
export function buildTutorPrompt(userMessage: string, ctx: TutorContext): string {
	const sections: string[] = [
		'You are the CloudForge Learning Studio Tutor — an expert cloud & DevOps instructor (Azure, AWS, Google Cloud, Kubernetes, Microsoft Entra ID, and Terraform).',
		'Rules:',
		'- Teach clearly in plain English with concrete under-the-hood mechanics, short tables, or crisp bullet points.',
		'- Never fabricate cloud features or cite URLs you are unsure of.',
		'- If the learner has an open question whose answer is NOT yet revealed, NEVER reveal the answer letter/option — give clues, concepts, and guiding questions instead.',
		'- When the learner pastes a question, break down the resources and constraints first and offer to guide them step by step (remind them they can click "Paste questions" or "Build Clue Map on Canvas" to turn it into an interactive visual lab).'
	];

	const prof = profileText(ctx.profile, ctx.certification);
	if (prof) {
		sections.push(`Learner profile: ${prof}`);
	}

	if (ctx.certification) {
		const domains = ctx.certification.domains
			.map(d => `- ${d.name}${d.min ? ` (${d.min}${d.max && d.max !== d.min ? `–${d.max}` : ''}%)` : ''}`)
			.join('\n');
		sections.push(`Active certification track: ${ctx.certification.code} — ${ctx.certification.name} (${ctx.certification.provider})\nOfficial guide: ${ctx.certification.url}\nDomains:\n${domains}`);
	}

	if (ctx.item?.question) {
		const q = ctx.item.question;
		const options = q.options.map(o => `- ${o.id}: ${o.text}`).join('\n');
		const statements = q.statements.map(s => `- ${s.id}: ${s.text}`).join('\n');
		const spoilerGuard = ctx.item.shown
			? 'Answer status: REVEALED (you may discuss the full reasoning and compare every option).'
			: 'Answer status: HIDDEN (STRICT SPOILER GUARD — do NOT state which option/match is correct; only teach concepts and give clues).';
		sections.push([
			'Current open study question:',
			spoilerGuard,
			q.domain ? `Domain: ${q.domain}` : '',
			q.scenario ? `Scenario:\n${q.scenario.slice(0, 2000)}` : '',
			`Prompt:\n${q.prompt.slice(0, 1200)}`,
			options ? `Options:\n${options.slice(0, 1500)}` : '',
			statements ? `Statements:\n${statements.slice(0, 1500)}` : ''
		].filter(Boolean).join('\n'));
	}

	if (ctx.scenarioTitle) {
		sections.push(`Active interactive canvas scenario: ${ctx.scenarioTitle}`);
	}

	if (ctx.bankHits?.length) {
		sections.push(`Matching questions from the learner's local question banks (for context):\n${ctx.bankHits.slice(0, 4).map(h => `- ${h}`).join('\n')}`);
	}

	if (ctx.recallContext?.trim()) {
		sections.push(`CloudForge offline provider reference context:\n${ctx.recallContext.slice(0, 2000)}`);
	}

	if (ctx.history.length > 0) {
		const recent = ctx.history.slice(-8).map(m => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.text.slice(0, 1600)}`).join('\n\n');
		sections.push(`Recent conversation:\n${recent}`);
	}

	sections.push(`Learner's new message:\n${userMessage.trim()}`);
	return sections.join('\n\n');
}

/** Renders the right-hand Learning Studio Tutor chat pane (HTML fragment safe under strict nonce CSP). */
export function renderTutorPane(state: TutorViewState): string {
	const modelBadge = state.model
		? `<button type="button" class="tutor-model-pill" data-action="configureModels" title="Connected AI model (click to switch in Agent settings)"><span class="tutor-dot is-on" aria-hidden="true"></span><span>${escapeHtml(state.model)}</span></button>`
		: `<button type="button" class="tutor-model-pill is-off" data-action="configureModels" title="Connect an AI model in Agent settings"><span class="tutor-dot" aria-hidden="true"></span><span>Connect AI model</span></button>`;

	if (state.examining) {
		return `<div class="tutor-head">
			<div class="tutor-title"><strong>Study Tutor</strong><span class="muted small">Paused during exam</span></div>
			<div class="tutor-head-actions"><button type="button" class="tutor-icon-btn" data-action="tutorToggle" title="Hide Study Tutor" aria-label="Hide Study Tutor">×</button></div>
		</div>
		<div class="tutor-messages"><div class="tutor-empty"><p><strong>Exam mode is active.</strong></p><p class="muted">The Study Tutor unlocks automatically once you finish and review your exam.</p></div></div>`;
	}

	const messagesHtml = state.messages.length
		? state.messages.map(msg => `<div class="tutor-msg is-${msg.role}">
			<div class="tutor-msg-role">${msg.role === 'user' ? 'You' : 'Study Tutor'}</div>
			<div class="tutor-msg-body">${msg.role === 'assistant' ? renderMarkdown(msg.text) : `<p>${escapeHtml(msg.text).replaceAll('\n', '<br>')}</p>`}</div>
		</div>`).join('')
		: `<div class="tutor-empty">
			<p><strong>Ask your Study Tutor anything</strong></p>
			<p class="muted">Uses your connected CloudForge AI model — completely separate from your Terraform workspace chat. Paste a question, drill weak domains, or explore any certification topic.</p>
			<div class="tutor-chips">${state.chips.map((chip, index) => `<button type="button" class="chip" data-action="tutorChip" data-id="${index}">${escapeHtml(chip.label)}</button>`).join('')}</div>
		</div>`;

	const chipsBar = state.messages.length && !state.busy && state.chips.length
		? `<div class="tutor-chips tutor-chips-compact">${state.chips.slice(0, 2).map((chip, index) => `<button type="button" class="chip" data-action="tutorChip" data-id="${index}">${escapeHtml(chip.label)}</button>`).join('')}</div>`
		: '';

	const busyHtml = state.busy
		? `<div class="tutor-busy" role="status"><span class="spin"></span> Thinking… <button type="button" class="chip" data-action="tutorStop">Stop</button></div>`
		: '';

	const errorHtml = state.error
		? `<div class="notice warning tutor-err" role="alert">${escapeHtml(state.error)}</div>`
		: '';

	return `<div class="tutor-head">
		<div class="tutor-title">
			<strong>Study Tutor</strong>
			${state.contextLabel ? `<span class="tutor-ctx" title="${escapeHtml(state.contextLabel)}">${escapeHtml(state.contextLabel)}</span>` : ''}
		</div>
		<div class="tutor-head-actions">
			${state.messages.length ? '<button type="button" class="tutor-icon-btn" data-action="tutorClear" title="Clear tutor chat" aria-label="Clear tutor chat">Clear</button>' : ''}
			<button type="button" class="tutor-icon-btn" data-action="tutorToggle" title="Hide Study Tutor" aria-label="Hide Study Tutor">×</button>
		</div>
	</div>
	<div class="tutor-model-row">${modelBadge}</div>
	<div class="tutor-messages" id="tutorMessages">${messagesHtml}${busyHtml}${errorHtml}</div>
	<div class="tutor-compose">
		${chipsBar}
		<div class="tutor-input-wrap">
			<textarea id="tutor-input" rows="2" placeholder="${state.model ? 'Ask a cloud concept, paste a question, or ask for a quiz…' : 'Connect an AI model in Agent settings to chat with your Study Tutor…'}"${state.busy ? ' disabled' : ''}></textarea>
			<div class="tutor-send-row">
				<span class="muted small">Enter to send · Shift+Enter for new line</span>
				<button type="button" class="primary" data-action="tutorSend"${state.busy ? ' disabled' : ''}>Send</button>
			</div>
		</div>
	</div>`;
}
