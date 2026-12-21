/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseProposedChangeSet, type ProposedChangeSet } from '../agent/agentModel.ts';

export interface Scope {
	workspaceId: string;
	architectureId: string;
	sourceRevision: string;
}
export function scopeKey(scope?: Scope): string {
	return scope ? JSON.stringify([scope.workspaceId, scope.architectureId, scope.sourceRevision]) : 'scratch';
}

export function sameModels(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((key) => b.includes(key));
}

export interface Question {
	question: string;
	why: string;
	choices: string[];
}
export interface Rationale {
	address: string;
	why: string;
	tradeoff: string;
	dependsOn: string[];
}
export interface Design extends ProposedChangeSet {
	resources: Rationale[];
	assumptions: string[];
}

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function decode(text: string): unknown {
	if (text.length > 256000) {
		return;
	}
	try {
		const chunks = text.trim().split(/\x60{3}/);
		if (chunks.length !== 1 && chunks.length !== 3) {
			return;
		}
		const payload = chunks.length === 3 ? chunks[1].trim().replace(/^json\s+/i, '') : text;
		try {
			return JSON.parse(payload);
		} catch {
			// Some local models use a triple-quoted HCL field. Decode only that field as inert text.
			const quoted = payload.replace(
				/("contents"\s*:\s*)"""([\s\S]*?)"""(?=\s*[,}])/g,
				(_, key: string, body: string) => key + JSON.stringify(body)
			);
			// Preserve literal line breaks from providers that escape the quotes but not the newlines.
			return JSON.parse(
				quoted.replace(/"contents"\s*:\s*"(?:[^"\\]|\\.)*"/g, (field) => field.replace(/\r/g, '\\r').replace(/\n/g, '\\n'))
			);
		}
	} catch {
		return undefined;
	}
}

function short(value: unknown): value is string {
	return typeof value === 'string' && !!value.trim() && value.length <= 600;
}

function list(value: unknown, limit: number): value is string[] {
	return Array.isArray(value) && value.length <= limit && value.every(short);
}

export function parseQuestion(text: string): Question | undefined {
	const q = decode(text);
	if (
		object(q) &&
		short(q.question) &&
		q.question.length <= 180 &&
		q.question.trim().endsWith('?') &&
		short(q.why) &&
		q.why.length <= 240 &&
		list(q.choices, 5) &&
		q.choices.every((choice) => choice.length <= 80)
	) {
		return { question: q.question, why: q.why, choices: q.choices };
	}
	return undefined;
}

export function parseBlueprint(text: string): string[] | undefined {
	const plan = decode(text);
	if (!object(plan) || !list(plan.addresses, 32) || !plan.addresses.length ||
		!plan.addresses.every(a => /^[a-z][a-z0-9_]{1,127}\.[a-zA-Z_][a-zA-Z0-9_-]{0,127}$/.test(a)) ||
		new Set(plan.addresses).size !== plan.addresses.length) { return; }
	return plan.addresses;
}

export class InvalidAssessment extends Error {}

export function parseAssessment(text: string): string {
	const review = decode(text);
	if (object(review) && review.complete === false) { throw new Error('Incomplete design. ' + (short(review.reason) ? review.reason : 'The reviewer rejected the draft.')); }
	if (!object(review) || !short(review.reason) || typeof review.complete !== 'boolean') {
		throw new InvalidAssessment('The reviewer did not return a clear assessment. Retry the team review.');
	}
	return review.reason;
}

export function parseDesign(text: string, existing: readonly string[]): Design | undefined {
	const data = decode(text);
	const change = parseProposedChangeSet(data);
	if (
		typeof change === 'string' ||
		!object(data) ||
		!list(data.assumptions, 16) ||
		!Array.isArray(data.resources) ||
		!data.resources.length ||
		data.resources.length > 100
	) {
		return;
	}
	const names = new Set<string>();
	for (const file of change.files) {
		const name = file.fileName.toLowerCase();
		if (!/^[a-z0-9_-]+\.tf$/.test(name) || names.has(name) || !file.contents.trim()) {
			return;
		}
		names.add(name);
	}
	const resources: Rationale[] = [];
	const declared = new Set<string>();
	for (const r of data.resources) {
		if (
			!object(r) ||
			!short(r.address) ||
			!/^[a-z][a-z0-9_]*\.[A-Za-z_][\w-]*$/.test(r.address) ||
			declared.has(r.address) ||
			!short(r.why) ||
			!short(r.tradeoff) ||
			/^(?:requirement and reason|\.{3})[.]?$/i.test(r.why.trim()) ||
			/^(?:alternative and trade-off|\.{3})[.]?$/i.test(r.tradeoff.trim()) ||
			!list(r.dependsOn, 100)
		) {
			return;
		}
		declared.add(r.address);
		resources.push({ address: r.address, why: r.why, tradeoff: r.tradeoff, dependsOn: r.dependsOn });
	}
	if (resources.some((r) => r.dependsOn.some((d) => d === r.address || (!declared.has(d) && !existing.includes(d))))) {
		return;
	}
	return { ...change, resources, assumptions: data.assumptions };
}

export const requiredChecks = ['files', 'syntax', 'secrets', 'duplicates', 'references', 'schema'];

export function reviewReady(
	result: {
		passed: boolean;
		stale: boolean;
		errorCount: number;
		liveSourceRevision: string;
		checks: readonly { id: string; status: string; note?: string }[];
	},
	revision: string
): boolean {
	return (
		result.passed &&
		!result.stale &&
		result.liveSourceRevision === revision &&
		result.errorCount === 0 &&
		requiredChecks.every((id) => result.checks.some((check) => check.id === id)) &&
		result.checks.every((check) => check.status === 'pass' && !(check.id === 'schema' && check.note))
	);
}

export function editQueue<T>(queue: readonly T[], index: number, action: string): T[] {
	const next = [...queue];
	if (!Number.isInteger(index) || index < 0 || index >= next.length) {
		return next;
	}
	if (action === 'remove') {
		next.splice(index, 1);
	}
	if (action === 'up' && index > 0) {
		[next[index - 1], next[index]] = [next[index], next[index - 1]];
	}
	return next;
}

export function latestRanges(answers: string[]): string[] {
	for (const answer of [...answers].reverse()) {
		const ranges = answer.match(/\b(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}\b/g);
		if (ranges) {
			return ranges;
		}
	}
	return [];
}

type Target = { scope?: unknown; modelKey?: unknown; session?: unknown };
export function matchesTarget(message: Target, current: Target): boolean {
	return message.scope === current.scope && message.modelKey === current.modelKey && message.session === current.session;
}
