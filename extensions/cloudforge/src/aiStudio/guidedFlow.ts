/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'node:crypto';
import { escapeHtml as h, parseVerification, type Verification } from '../agent/agentModel.ts';
import { parseEphemeralSnapshotResponse } from '../canvas/liveProjection.ts';
import { nodeAddress } from './canvasComments.ts';
import { latestRanges, parseQuestion, parseDesign, reviewReady, scopeKey, type Scope, type Design, type Question } from './guidedDesign.ts';
import type { AiStudioHost } from './aiStudio.ts';

export type { GuidedPreview } from '../canvas/protocol.ts';
import type { GuidedPreview } from '../canvas/protocol.ts';

type Step = 'connect' | 'describe' | 'refine' | 'confirm' | 'preview' | 'receipt';
type Draft = {
	id: string;
	changes: string[];
	design: Design;
	scope: Scope;
	checks: Verification;
	preview: GuidedPreview;
	before: Map<string, string>;
};
type Answer = { question: string; answer: string };

function button(action: string, text: string, primary = false, id = ''): string {
	return `<button class="${primary ? 'primary' : 'chip'}" data-action="guide-${action}" data-id="${h(id)}">${h(text)}</button>`;
}

export class GuidedFlow {
	private step: Step = 'connect';
	private brief = '';
	private answers: Answer[] = [];
	private question?: Question;
	private draft?: Draft;
	private previous?: Draft;
	private error = '';
	private receipt = '';
	private active?: AbortController;
	private bound?: string;
	private uncertain = false;

	private reconnectBrief?: string;
	private readonly host: AiStudioHost;
	private readonly model: () => string | undefined;
	private readonly request: (prompt: string, signal: AbortSignal) => Promise<string>;
	private readonly render: () => void;

	constructor(host: AiStudioHost, model: () => string | undefined, request: GuidedFlow['request'], render: () => void, reconnectBrief?: string) {
		this.reconnectBrief = reconnectBrief;
		this.host = host;
		this.model = model;
		this.request = request;
		this.render = render;
	}

	get busy(): boolean {
		return !!this.active;
	}
	get acceptsText(): boolean {
		return this.step === 'describe' || this.step === 'refine' || this.step === 'preview';
	}

	cancel(): void {
		this.active?.abort();
		this.active = undefined;
		this.render();
	}

	clear(): void {
		this.cancel();
		if (this.draft) {
			this.host.setGuidedPreview(this.draft.scope, null);
		}
		this.draft = undefined;
		this.previous = undefined;
	}

	contextChanged(): void {
		if (this.bound && this.bound !== scopeKey(this.host.getGraph())) {
			this.clear();
			this.bound = undefined;
			this.step = 'confirm';
			this.error = 'The architecture changed. Check the target and regenerate before review.';
		}
	}

	saveBrief(): string | undefined {
		if (this.step === 'connect') {
			return this.reconnectBrief;
		}
		if (this.step === 'receipt' || !this.brief || !this.answers.length) {
			return;
		}
		return JSON.stringify({ expires: Date.now() + 30 * 60 * 1000, brief: this.brief, answers: this.answers });
	}

	restoreBrief(raw: string): boolean {
		try {
			const value = JSON.parse(raw);
			if (
				typeof value?.expires !== 'number' ||
				value.expires < Date.now() ||
				typeof value.brief !== 'string' ||
				!value.brief.trim() ||
				!Array.isArray(value.answers) ||
				!value.answers.length ||
				!value.answers.every((a: Answer) => typeof a?.question === 'string' && typeof a.answer === 'string')
			) {
				return false;
			}
			this.brief = value.brief;
			this.answers = value.answers;
			this.step = 'confirm';
			return true;
		} catch {
			return false;
		}
	}

	private input(): string {
		const revisions = this.answers.filter((a) => a.question === 'Requested change');
		const ranges = latestRanges(revisions.map((a) => a.answer));
		const prior = new Set([this.brief, ...this.answers.slice(0, -1).map((a) => a.answer)].flatMap((t) => latestRanges([t])));
		const latest = (text: string) =>
			ranges.length === 1 && prior.size === 1 && /\b(change|replace|instead|update)\b/i.test(revisions.at(-1)?.answer ?? '')
				? text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}\b/g, ranges[0])
				: text;
		return JSON.stringify({ idea: latest(this.brief), decisions: this.answers.map((a) => ({ ...a, answer: latest(a.answer) })) });
	}

	private async run(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
		if (this.busy) {
			return;
		}
		const controller = new AbortController();
		this.active = controller;
		this.error = '';
		this.render();
		try {
			await work(controller.signal);
		} catch (e) {
			if (!controller.signal.aborted) {
				this.error = e instanceof Error ? e.message : 'Request failed. Retry or change the model.';
			}
		} finally {
			if (this.active === controller) {
				this.active = undefined;
				this.render();
			}
		}
	}

	async send(text: string): Promise<void> {
		if (!this.acceptsText || this.busy || !text.trim()) {
			return;
		}
		if (text.length > 8000) {
			this.error = 'Shorten this answer to 8,000 characters.';
			this.render();
			return;
		}
		if (this.step === 'describe') {
			this.brief = text;
			this.answers = [];
		} else {
			this.answers.push({ question: this.question?.question ?? 'Requested change', answer: text });
		}
		const previous = this.draft;
		this.clear();
		this.previous = previous;
		this.question = undefined;
		this.step = 'refine';
		if (previous || this.answers.length >= 3) {
			this.step = 'confirm';
			this.render();
			return;
		}
		await this.ask();
	}

	private async ask(): Promise<void> {
		await this.run(async (signal) => {
			// Terraform labels such as "site" are identifiers, not evidence of a website.
			const requirements = this.input().replace(/\b((?:azurerm|aws|google)_[a-z0-9_]+)\.[A-Za-z_][\w-]*\b/g, '$1');
			const response = await this.request(
				'Ask exactly one unanswered question that changes this cloud design. Respect all stated decisions. Never ask to switch a specified provider. Ask about the most important missing requirement within the stated scope. Each choice must directly answer the question without adding services or contradicting prior answers. If the scope is complete, ask whether any constraints remain and offer “No other constraints”. Use plain English for a first-time user. Ask about their needs, never ask them to choose implementation details. Do not assume anything they have not said. Limit each sentence to 18 words and each choice to 5 words. No jargon or Markdown. No architecture yet. Return only JSON {"question":"...?","why":"why this matters","choices":["option","option"]}. User brief and decisions ' +
					requirements,
				signal
			);
			signal.throwIfAborted();
			this.question = parseQuestion(response);
			if (!this.question || this.answers.some((a) => a.question === this.question?.question)) {
				this.question = {
					question: this.answers.length ? 'What else should the design take into account?' : 'What matters most for this project?',
					why: 'The model did not return a clear new question. Add your own constraint or ask it to try again.',
					choices: this.answers.length ? [] : ['Keep costs low', 'Keep data private', 'Stay available during outages']
				};
			}
		});
	}

	async action(action: string, id?: string): Promise<void> {
		if (this.busy) {
			return;
		}
		if (action !== 'submit') {
			this.error = '';
		}
		if (action === 'restore' && this.previous && this.step === 'confirm') {
			this.draft = this.previous;
			this.previous = undefined;
			this.answers.pop();
			this.step = 'preview';
			this.show();
		} else if (action === 'test' && this.step === 'connect') {
			await this.run(async (signal) => {
				const answer = await this.request('Reply with OK.', signal);
				signal.throwIfAborted();
				if (!/^ok[.!]?$/i.test(answer.trim())) {
					throw new Error('Expected OK. Check the selected provider and retry.');
				}
				if (!this.reconnectBrief || !this.restoreBrief(this.reconnectBrief)) {
					if (this.reconnectBrief) { this.error = 'The previous brief has expired.'; }
					this.step = 'describe';
				}
				this.reconnectBrief = undefined;
			});
		} else if (action === 'choice' && this.question) {
			const choice = this.question.choices[Number(id)];
			if (choice) {
				await this.send(choice);
			}
		} else if (action === 'retry' && this.step === 'refine') {
			await this.ask();
		} else if (action === 'confirm' && this.brief && this.answers.length) {
			this.step = 'confirm';
		} else if (action === 'more') {
			this.step = 'refine';
			await this.ask();
		} else if (action === 'back') {
			this.clear();
			this.question = undefined;
			if (this.answers.length) {
				this.answers.pop();
				this.step = 'refine';
				await this.ask();
			} else {
				this.step = 'describe';
			}
		} else if (action === 'discard') {
			this.clear();
			this.step = 'confirm';
		} else if (action === 'preview' && this.step === 'confirm' && this.answers.length) {
			await this.run((signal) => this.generate(signal));
		} else if (action === 'submit' && this.step === 'preview' && this.draft && id === this.draft.id && !this.uncertain) {
			const draft = this.draft;
			await this.run((signal) => this.submit(draft, signal));
		}
		this.render();
	}

	private async generate(signal: AbortSignal): Promise<void> {
		const graph = this.host.getGraph();
		if (!graph) {
			throw new Error('Open an architecture first.');
		}
		const { workspaceId, architectureId, sourceRevision } = graph;
		const scope = { workspaceId, architectureId, sourceRevision };
		this.bound = scopeKey(scope);
		const existing = graph.nodes.map(nodeAddress).filter((a): a is string => !!a);
		const named = [...new Set(this.input().match(/\b[a-z][a-z0-9]*_[a-z0-9_]+\.[a-zA-Z_][a-zA-Z0-9_-]*/g) ?? [])].slice(0, 20);
		const schema: Record<string, string[]> = {};
		for (const address of named) {
			const typeName = address.split('.')[0];
			const result = await this.host.callService<{ block?: { requiredArguments: { name: string }[] } }>('agentDescribeSchema', {
				typeName
			});
			signal.throwIfAborted();
			if (result.ok && result.value.block) {
				schema[address] = result.value.block.requiredArguments.map((arg) => arg.name);
			}
		}
		const prompt =
			'You are a CloudForge architect. Return only one compact JSON object. Use plain text and a single short sentence for each explanation, trade-off and assumption. No Markdown, commentary or invented facts. Use actual supported Terraform resources with valid multiline HCL, no credentials, provisioners or external programs. Only write resource blocks, no terraform or provider blocks. Locations and regions must be literal strings or references to an existing resource attribute. Use a new file guided.tf. Never replace existing files unless explicitly requested. Include every new resource and its actual references. Format {"title":"...","summary":"...","files":[{"fileName":"guided.tf","contents":"..."}],"resources":[{"address":"' +
			(named[0] ?? 'resourceType.resourceName') +
			'","why":"","tradeoff":"","dependsOn":[]}],"assumptions":["..."]}. Requirements ' +
			this.input() +
			' Existing addresses ' +
			JSON.stringify(existing.slice(0, 400)) +
			' Exact requested addresses and their required arguments from the provider schema ' +
			JSON.stringify(schema) +
			'. Include precisely the requested resources and use matching addresses in the explanations. Do not invent location resources. Escape quotes and newlines in JSON strings. Fill in why and tradeoff for every resource. Explain how it meets this specific need and what the user gives up compared with a concrete alternative. Use under 25 words per field.';
		if (scopeKey(this.host.getGraph()) !== this.bound) {
			throw new Error('The target changed. Review the brief again.');
		}
		const design = parseDesign(await this.request(prompt, signal), existing);
		signal.throwIfAborted();
		if (!design) {
			throw new Error('The model returned an incomplete design. Check your brief or retry with a different model.');
		}
		const ranges = latestRanges(this.answers.filter((a) => a.question === 'Requested change').map((a) => a.answer));
		if (ranges.length && !ranges.every((range) => design.files.some((f) => f.contents.includes(range)))) {
			throw new Error('The corrected network range was missing from the draft. Regenerate before review.');
		}
		const params = { workspaceId, architectureId };
		const before = new Map<string, string>();
		for (const file of design.files) {
			const result = await this.host.callService<{ found: boolean; contents?: string; hiddenLines?: number; tooLarge?: boolean }>(
				'agentReadFile',
				{ ...params, fileName: file.fileName }
			);
			signal.throwIfAborted();
			if (!result.ok || typeof result.value.found !== 'boolean') {
				throw new Error('Could not compare ' + file.fileName);
			}
			if (result.value.found) {
				if (result.value.hiddenLines || result.value.tooLarge || typeof result.value.contents !== 'string') {
					throw new Error('Cannot safely compare this file. Ask for a new filename.');
				}
				before.set(file.fileName, result.value.contents);
			}
		}
		const checks = await this.verify(scope, design);
		signal.throwIfAborted();
		const projected = await this.host.callService('projectEphemeralSnapshot', {
			...params,
			expectedDiskSourceRevision: sourceRevision,
			generation: 1,
			clientSnapshotKey: randomBytes(32).toString('hex'),
			incomplete: false,
			omittedFiles: [],
			buffers: design.files.map((f) => ({
				relativePath: f.fileName,
				kind: 'hcl',
				documentVersion: 1,
				dirty: true,
				redacted: false,
				text: f.contents
			}))
		});
		signal.throwIfAborted();
		const snapshot = projected.ok && parseEphemeralSnapshotResponse(projected.value, this.host.architectureName() ?? '');
		if (
			!snapshot ||
			snapshot.status !== 'live' ||
			!snapshot.graph ||
			snapshot.incomplete ||
			scopeKey(snapshot.graph) !== this.bound ||
			this.bound !== scopeKey(this.host.getGraph())
		) {
			throw new Error('The service could not project this draft completely. Check for source changes and retry.');
		}
		const nodes = snapshot.graph.nodes;
		const edges = snapshot.graph.edges;
		const addresses = new Map(nodes.map((n) => [n.id, nodeAddress(n)]));
		const changed = nodes.filter((n) => n.sourceFile && design.files.some((f) => f.fileName === n.sourceFile));
		const reasons = new Map(design.resources.map((r) => [r.address, r]));
		if (
			changed.some((n) => n.kind === 'resource' && !reasons.has(nodeAddress(n) ?? '')) ||
			design.resources.some((r) => !changed.some((n) => nodeAddress(n) === r.address))
		) {
			throw new Error('The explanation does not match the projected resources. Regenerate the draft.');
		}
		const preview: GuidedPreview = { ...scope, title: design.title, nodes: [] };
		for (const node of nodes) {
			const address = nodeAddress(node);
			if (!address) {
				continue;
			}
			const reason = reasons.get(address);
			const dependsOn = edges
				.filter((e) => e.toId === node.id)
				.map((e) => addresses.get(e.fromId))
				.filter((v): v is string => !!v);
			if (reason && reason.dependsOn.some((d) => !dependsOn.includes(d))) {
				throw new Error('The proposed dependency does not exist in the service graph. Regenerate this design.');
			}
			if (reason || edges.some((e) => e.fromId === node.id && reasons.has(addresses.get(e.toId) ?? ''))) {
				preview.nodes.push({
					address,
					change: !existing.includes(address) ? 'Added' : reason ? 'Updated file' : 'Existing',
					why: reason?.why ?? 'Existing dependency',
					tradeoff: reason?.tradeoff ?? '',
					dependsOn
				});
			}
		}
		for (const address of existing) {
			if (!nodes.some((n) => nodeAddress(n) === address)) {
				preview.nodes.push({
					address,
					change: 'Removed',
					why: 'Missing from the replacement file. Check the diff before accepting.',
					tradeoff: '',
					dependsOn: []
				});
			}
		}
		const changes: string[] = [];
		if (this.previous) {
			const oldFiles = new Map(this.previous.design.files.map((file) => [file.fileName, file.contents]));
			for (const file of design.files) {
				if (file.contents !== oldFiles.get(file.fileName)) {
					changes.push(file.fileName + '\n' + fileDiff(oldFiles.get(file.fileName), file.contents));
				}
				oldFiles.delete(file.fileName);
			}
			for (const name of oldFiles.keys()) {
				changes.push(name + ' removed from proposal');
			}
			if (!changes.length) {
				throw new Error('The model returned the previous draft unchanged. Revise your instructions or retry.');
			}
		}
		this.previous = undefined;
		this.draft = { id: randomBytes(16).toString('hex'), changes, design, scope, checks, preview, before };
		this.uncertain = false;
		this.step = 'preview';
		this.host.setGuidedPreview(scope, preview);
	}

	private async verify(scope: Scope, design: Design): Promise<Verification> {
		const result = await this.host.callService('agentVerifyChangeSet', {
			workspaceId: scope.workspaceId,
			architectureId: scope.architectureId,
			baseSourceRevision: scope.sourceRevision,
			files: design.files
		});
		const checks = result.ok && parseVerification(result.value);
		if (!checks || checks.stale || checks.liveSourceRevision !== scope.sourceRevision) {
			throw new Error('Verification unavailable or the source changed. Regenerate the draft.');
		}
		if (checks.errorCount || checks.checks.some((c) => c.status === 'fail')) {
			throw new Error(
				'Verification failed. ' +
					checks.checks
						.flatMap((c) => c.findings.map((f) => f.message))
						.slice(0, 4)
						.join(' ')
			);
		}
		return checks;
	}

	private async submit(draft: Draft, signal: AbortSignal): Promise<void> {
		const { scope, design } = draft;
		const checks = await this.verify(scope, design);
		signal.throwIfAborted();
		if (!reviewReady(checks, scope.sourceRevision) || scopeKey(scope) !== scopeKey(this.host.getGraph())) {
			throw new Error('Required checks are incomplete. Regenerate after resolving the warnings.');
		}
		this.uncertain = true;
		const result = await this.host.callService<{ proposalId: string; status: string }>('submitProposal', {
			workspaceId: scope.workspaceId,
			architectureId: scope.architectureId,
			baseSourceRevision: scope.sourceRevision,
			origin: 'agent:cloudforge',
			title: design.title,
			summary: design.summary,
			files: design.files
		});
		signal.throwIfAborted();
		if (!result.ok || !result.value.proposalId) {
			throw new Error('No receipt. Check Proposals before retrying.');
		}
		this.receipt = result.value.proposalId + ' · ' + result.value.status;
		this.step = 'receipt';
		this.host.setGuidedPreview(scope, null);
	}

	html(): string {
		const model = this.model();
		const target = this.host.architectureName();
		const draft = this.draft;
		const step = ['connect', 'describe', 'refine', 'confirm', 'preview', 'receipt'].indexOf(this.step);
		const summary = `<p>${h(this.brief)}</p>${this.answers.map((a) => `<p><strong>${h(a.question)}</strong><br>${h(a.answer)}</p>`).join('')}`;
		let content = '';
		switch (this.step) {
			case 'connect':
				content =
					'<h2>Connect your AI</h2><p>Choose an installed CLI or use the model list above. Each CLI uses its existing sign-in and configured provider. Keep credentials out of chat.</p><button data-action="guide-provider" data-id="native:claude">Claude Code</button><button data-action="guide-provider" data-id="native:codex">Codex</button>' +
					(model
						? `<p>Test ${h(model)} with “Reply with OK.” No project data is sent.</p>${button('test', 'Test connection', true)}`
						: '<button class="primary" data-action="configureModels">More models…</button>');
				break;
			case 'describe':
				content = `<h2>What do you want to build?</h2><p>Describe who will use it and what they need to do. Only your answers go to ${h(model ?? '')}.</p><button class="chip" data-action="suggest" data-text="${h(this.brief || 'I need a booking site where customers can reserve appointments and upload documents.')}">${this.brief ? 'Edit previous idea' : 'Try a booking website'}</button>`;
				break;
			case 'refine':
				content = this.question
					? `<h2>${h(this.question.question)}</h2><p>${h(this.question.why)}</p><div class="chips">${this.question.choices.map((c, i) => button('choice', c, false, String(i))).join('') + button('retry', 'Ask a different question')}</div><p>Or write your own answer.</p>`
					: '<h2>Refine your idea</h2>' + button('retry', 'Ask again');
				content += button('back', 'Back') + (this.answers.length ? button('confirm', 'Check brief', true) : '');
				break;
			case 'confirm':
				content =
					'<h2>Check your brief</h2>' +
					(this.previous ? button('restore', 'Restore previous draft') : '') +
					summary +
					button('back', 'Edit last answer') +
					button('more', 'Ask another question') +
					(this.host.getGraph()
						? `<p>Share this brief and up to 400 resource addresses from <strong>${h(target ?? 'the open architecture')}</strong> with ${h(model ?? '')}. No file contents or comments are sent.</p>${button('preview', 'Share and preview', true)}`
						: '<p>Choose a destination. Creating a project is a separate step. Your brief can be resumed for 30 minutes from AI Studio.</p>' +
							button('create', 'Create project') +
							button('open', 'Open architecture') +
							button('architecture', 'Create architecture'));
				break;
			case 'preview':
				if (!draft) {
					break;
				}
				content =
					`<h2>${h(draft.design.title)}</h2><p>${h(draft.design.summary)}</p><p>Proposed only · Cost unknown</p><p class="muted">CloudForge checks the Terraform. Review the model’s explanations and assumptions separately.</p>` +
					draft.changes
						.map((diff) => '<details open><summary>Changed since last draft</summary><pre>' + h(diff) + '</pre></details>')
						.join('') +
					draft.preview.nodes
						.map(
							(n) =>
								`<details><summary>${h(n.change)} · ${h(n.address)}</summary><p>${h(n.why)}</p><p>${h(n.tradeoff)}</p>${n.dependsOn.length ? 'Depends on ' + h(n.dependsOn.join(', ')) : ''}</details>`
						)
						.join('') +
					draft.design.files
						.map(
							(f) =>
								`<details><summary>${draft.before.has(f.fileName) ? 'Replace' : 'Add'} ${h(f.fileName)}</summary><pre>${h(fileDiff(draft.before.get(f.fileName), f.contents))}</pre></details>`
						)
						.join('') +
					'<h3>Checks</h3>' +
					draft.checks.checks
						.map(
							(c) =>
								`<div>${h(c.label)} · ${h(c.status)} ${h(c.note ?? '')}${c.findings.map((f) => '<p>' + h(f.message) + '</p>').join('')}</div>`
						)
						.join('') +
					'<h3>Assumptions</h3>' +
					(draft.design.assumptions.map((a) => '<p>' + h(a) + '</p>').join('') || '<p>None reported.</p>') +
					'<p>Describe a change below or confirm the assumptions and warnings. Review creates a pending proposal only.</p>' +
					(this.uncertain
						? button('proposals', 'Check Proposals')
						: reviewReady(draft.checks, draft.scope.sourceRevision)
							? button('submit', 'Confirm and send to review', true, draft.id)
							: '<p>Complete all checks before submission. Import missing provider schemas and regenerate.</p>') +
					button('show', 'Show on canvas') +
					button('discard', 'Discard draft');
				break;
			case 'receipt':
				content =
					'<h2>Proposal received</h2><p>' +
					h(this.receipt) +
					'</p><p>No files were applied.</p>' +
					button('proposals', 'Open Proposals', true);
		}
		return `<section class="guide"><small>GUIDED DESIGN · ${step + 1} / 6</small><progress max="6" value="${step + 1}"></progress>${this.busy ? '<p role="status">Working…</p>' : content}${this.error ? '<p role="alert">' + h(this.error) + '</p>' : ''}<hr>${button('exit', 'Return to chat')}</section>`;
	}

	show(): void {
		if (this.step === 'preview' && this.draft) {
			this.host.setGuidedPreview(this.draft.scope, this.draft.preview);
		}
	}
}

function fileDiff(before: string | undefined, after: string): string {
	const old = before?.split('\n') ?? [];
	const next = after.split('\n');
	let start = 0;
	while (start < old.length && old[start] === next[start]) {
		start++;
	}
	let end = 0;
	while (end < Math.min(old.length, next.length) - start && old[old.length - 1 - end] === next[next.length - 1 - end]) {
		end++;
	}
	return [
		'@@ line ' + (start + 1),
		...old.slice(start, old.length - end).map((s) => '- ' + s),
		...next.slice(start, next.length - end).map((s) => '+ ' + s)
	].join('\n');
}
