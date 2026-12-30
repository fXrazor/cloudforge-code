/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What a template teaches: the manifest's `learning` object (see template-manifest.schema.json in the service
// repository). It is the one source for the library's Learn tab, the notes and guide card on the canvas, and what
// a model writes questions from in AI Studio. Text only: nothing here is ever run. Pure; unit-tested with `node --test`.

export const READINESS = {
	'deployable': { label: 'Ready to deploy', meaning: 'Plans with its defaults once you are signed in.' },
	'needs-configuration': { label: 'Needs your values', meaning: 'Fill in the parameters marked as needed first.' },
	'needs-elevated-permissions': { label: 'Needs extra permissions', meaning: 'Creates roles or directory objects, which Contributor alone cannot do.' },
	'design-only': { label: 'Design only', meaning: 'For study on the canvas; not meant to be deployed as it is.' },
} as const;
export type Readiness = keyof typeof READINESS;

export const COST_EXPOSURE = { minimal: 'Minimal', low: 'Low', moderate: 'Moderate', high: 'High' } as const;
export type CostExposure = keyof typeof COST_EXPOSURE;

/** The exams the built-in templates are mapped to (certifications.json in the service repository). */
export const EXAM_NAMES: Readonly<Record<string, string>> = {
	'az-900': 'AZ-900: Azure Fundamentals',
	'az-104': 'AZ-104: Azure Administrator',
	'az-305': 'AZ-305: Azure Solutions Architect',
	'sc-900': 'SC-900: Security Fundamentals',
	'sc-300': 'SC-300: Identity and Access Administrator',
	'aws-clf-c02': 'AWS Cloud Practitioner',
	'aws-saa-c03': 'AWS Solutions Architect Associate',
	'google-ace': 'Google Associate Cloud Engineer',
};

/** The short form `listTemplates` returns, enough for a card and its filters. */
export interface TemplateLearningSummary {
	readonly readiness: Readiness;
	readonly deployMinutes?: number;
	readonly costExposure?: CostExposure;
	readonly exerciseCount: number;
}

export interface LearningLink { readonly title: string; readonly url: string; readonly checkedAt?: string }
export interface LearningExercise { readonly id: string; readonly title: string; readonly detail: string; readonly expected?: string }
export interface Exam { readonly id: string; readonly name: string; readonly url: string; readonly skillsAsOf?: string; readonly checkedAt?: string }

export interface TemplateLearning {
	readonly scenario?: string;
	/** For somebody who does not know the cloud: a comparison from daily life, and what happens step by step. */
	readonly plain?: { readonly like?: string; readonly steps: readonly string[] };
	readonly objectives: readonly string[];
	readonly readiness: Readiness;
	readonly prerequisites: readonly string[];
	readonly permissions: readonly string[];
	readonly estimate?: { readonly deployMinutes: number; readonly costExposure: CostExposure; readonly estimatedAt: string };
	readonly costNote?: { readonly text: string; readonly estimatedAt: string; readonly pricingUrl?: string };
	readonly decisions: readonly { readonly title: string; readonly detail: string }[];
	readonly security: readonly string[];
	/** What is left to do once it is deployed, and how to see that it works. */
	readonly afterDeploy: readonly string[];
	readonly exercises: readonly LearningExercise[];
	readonly cleanup?: string;
	readonly notes: Readonly<Record<string, string>>;
	readonly certifications: readonly { readonly exam: string; readonly skills: readonly string[] }[];
	readonly links: readonly LearningLink[];
}

/** What a lab is about, as text to write questions from. */
export function learningText(learning: TemplateLearning, summary: string): string {
	return [
		summary, learning.scenario ?? '', ...learning.objectives.map(item => `Goal: ${item}`), ...learning.decisions.map(item => `Decision: ${item.title}. ${item.detail}`),
		...learning.security.map(item => `Security: ${item}`), ...Object.entries(learning.notes).map(([address, note]) => `${address}: ${note}`),
		...learning.exercises.map(item => `Exercise: ${item.title}. ${item.detail}${item.expected ? ` Result: ${item.expected}` : ''}`)
	].filter(line => line).join('\n').slice(0, 12_000);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, limit = 2000): string | undefined => typeof value === 'string' && value.trim() && value.length <= limit ? value.trim() : undefined;
const texts = (value: unknown, limit = 24): string[] => Array.isArray(value) ? value.slice(0, limit).flatMap(item => text(item) ?? []) : [];
const records = (value: unknown, limit = 64): Record<string, unknown>[] => Array.isArray(value) ? value.slice(0, limit).filter(isRecord) : [];
const date = (value: unknown): string | undefined => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;

function httpsUrl(value: unknown): string | undefined {
	const raw = text(value, 512);
	try {
		const url = new URL(raw ?? '');
		return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') ? raw : undefined;
	} catch {
		return undefined;
	}
}

const isReadiness = (value: unknown): value is Readiness => typeof value === 'string' && Object.hasOwn(READINESS, value);
const isExposure = (value: unknown): value is CostExposure => typeof value === 'string' && Object.hasOwn(COST_EXPOSURE, value);
const minutes = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1440;

export function parseLearningSummary(value: unknown): TemplateLearningSummary | undefined {
	if (!isRecord(value) || !isReadiness(value.readiness)) {
		return undefined;
	}
	const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 1000 ? n : 0;
	return {
		readiness: value.readiness,
		...(minutes(value.deployMinutes) ? { deployMinutes: value.deployMinutes } : {}),
		...(isExposure(value.costExposure) ? { costExposure: value.costExposure } : {}),
		exerciseCount: count(value.exerciseCount),
	};
}

/** Reads a manifest's `learning`. A malformed part is left out; the template itself stays usable. */
export function parseTemplateLearning(value: unknown): TemplateLearning | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const estimate = isRecord(value.estimate) ? value.estimate : undefined;
	const costNote = isRecord(value.costNote) ? value.costNote : undefined;
	const estimatedAt = date(estimate?.estimatedAt);
	const pricedAt = date(costNote?.estimatedAt);
	const costText = text(costNote?.text);
	const pricingUrl = httpsUrl(costNote?.pricingUrl);
	const scenario = text(value.scenario);
	const cleanup = text(value.cleanup);
	const plain = isRecord(value.plain) ? { like: text(value.plain.like), steps: texts(value.plain.steps, 12) } : undefined;
	return {
		...(scenario ? { scenario } : {}),
		...(plain && (plain.like || plain.steps.length) ? { plain: { ...(plain.like ? { like: plain.like } : {}), steps: plain.steps } } : {}),
		objectives: texts(value.objectives),
		readiness: isReadiness(value.readiness) ? value.readiness : 'needs-configuration',
		prerequisites: texts(value.prerequisites),
		permissions: texts(value.permissions),
		...(estimate && estimatedAt && minutes(estimate.deployMinutes) && isExposure(estimate.costExposure) ? { estimate: { deployMinutes: estimate.deployMinutes, costExposure: estimate.costExposure, estimatedAt } } : {}),
		...(costText && pricedAt ? { costNote: { text: costText, estimatedAt: pricedAt, ...(pricingUrl ? { pricingUrl } : {}) } } : {}),
		decisions: records(value.decisions, 16).flatMap(item => {
			const title = text(item.title, 200);
			const detail = text(item.detail);
			return title && detail ? [{ title, detail }] : [];
		}),
		security: texts(value.security),
		afterDeploy: texts(value.afterDeploy),
		exercises: records(value.exercises, 32).flatMap(item => {
			const title = text(item.title, 200);
			const expected = text(item.expected);
			return title ? [{ id: text(item.id, 64) ?? title, title, detail: text(item.detail) ?? '', ...(expected ? { expected } : {}) }] : [];
		}),
		...(cleanup ? { cleanup } : {}),
		notes: Object.fromEntries((isRecord(value.notes) ? Object.entries(value.notes) : []).slice(0, 500).flatMap(([address, note]) => {
			const body = text(note);
			return body && /^[A-Za-z0-9_.-]{3,200}$/.test(address) ? [[address, body]] : [];
		})),
		certifications: records(value.certifications, 16).flatMap(item => {
			const exam = text(item.exam, 32);
			return exam ? [{ exam, skills: texts(item.skills) }] : [];
		}),
		links: records(value.links, 24).flatMap(item => {
			const title = text(item.title, 200);
			const url = httpsUrl(item.url);
			const checkedAt = date(item.checkedAt);
			return title && url ? [{ title, url, ...(checkedAt ? { checkedAt } : {}) }] : [];
		}),
	};
}

export function parseExams(value: unknown): Exam[] {
	return records(value, 32).flatMap(item => {
		const id = text(item.id, 32);
		const name = text(item.name, 200);
		const url = httpsUrl(item.url);
		const skillsAsOf = text(item.skillsAsOf, 32);
		const checkedAt = date(item.checkedAt);
		return id && name && url ? [{ id, name, url, ...(skillsAsOf ? { skillsAsOf } : {}), ...(checkedAt ? { checkedAt } : {}) }] : [];
	});
}

/** The page behind the guide card. Expected results stay out of it, so the learner tries first. */
export function labGuide(learning: TemplateLearning): string {
	const list = (title: string, items: readonly string[]) => items.length ? `## ${title}\n${items.map(item => '- ' + item).join('\n')}` : '';
	const { label, meaning } = READINESS[learning.readiness];
	const { estimate, costNote } = learning;
	return [
		learning.scenario ?? '',
		list('What you will learn', learning.objectives),
		`## Before you deploy\n**${label}.** ${meaning}` + (estimate ? ` Deploying takes about ${estimate.deployMinutes} minutes (estimate, ${estimate.estimatedAt}).` : ''),
		list('Permissions', learning.permissions),
		list('Prerequisites', learning.prerequisites),
		learning.exercises.length ? `## Exercises\n${learning.exercises.map(item => `- [ ] **${item.title}**${item.detail ? ': ' + item.detail : ''}`).join('\n')}\n\nTry each one first. The expected results are in the Learn tab of this template, and AI Studio can give hints or quiz you.` : '',
		list('After it is deployed', learning.afterDeploy),
		list('Why it is built this way', learning.decisions.map(item => `**${item.title}:** ${item.detail}`)),
		list('Security', learning.security),
		costNote ? `## Cost\n${costNote.text} (Written ${costNote.estimatedAt}; check the current price.)` : '',
		learning.cleanup ? `## Clean up\n${learning.cleanup}` : '',
		list('Official documentation', learning.links.map(link => `[${link.title}](${link.url})`)),
	].filter(Boolean).join('\n\n');
}

const CARD = { width: 340, height: 420, gap: 48 };

/**
 * A template's layout with its notes on the resources and, when asked for, a guide card to the right of the drawing.
 * Notes and pages already in the layout win. Without learning, the layout is returned untouched.
 */
export function withLearningNotes(layout: unknown, learning: TemplateLearning | undefined, guide: { readonly title: string } | undefined): unknown {
	if (!learning || !isRecord(layout) || !isRecord(layout.resources)) {
		return layout;
	}
	const resources: Record<string, unknown> = {};
	let right = 0;
	for (const [address, entry] of Object.entries(layout.resources)) {
		const note = learning.notes[address];
		resources[address] = note && isRecord(entry) && !entry.doc ? { ...entry, doc: { kind: 'note', body: note } } : entry;
		const position = isRecord(entry) && isRecord(entry.position) ? entry.position : undefined;
		const size = isRecord(entry) && isRecord(entry.containerSize) ? entry.containerSize : undefined;
		if (typeof position?.x === 'number') {
			right = Math.max(right, position.x + (typeof size?.width === 'number' ? size.width : 100));
		}
	}
	const items = Array.isArray(layout.items) ? layout.items : [];
	if (!guide || items.some(item => isRecord(item) && item.id === 'lab-guide')) {
		return { ...layout, resources };
	}
	const card = { id: 'lab-guide', kind: 'shape', shape: 'rectangle', card: true, doc: { kind: 'runbook', body: labGuide(learning) }, text: guide.title, width: CARD.width, height: CARD.height, position: { x: right + CARD.gap, y: 0 } };
	return { ...layout, resources, items: [...items, card] };
}
