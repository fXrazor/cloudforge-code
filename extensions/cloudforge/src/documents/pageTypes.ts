/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The kinds of page a project can hold, and the properties each kind starts with. A type is only a word in the
// properties of a page, so any other word works too: it gets its own group and the properties its pages use.

import { pageTemplates } from './pageTemplates.ts';
import type { PropertyValue } from './pageModel.ts';

export type PropertyKind = 'text' | 'number' | 'check' | 'date' | 'choice' | 'list' | 'page' | 'pages' | 'resource';
export interface PropertyDefinition { readonly key: string; readonly label: string; readonly kind: PropertyKind; readonly choices?: readonly string[] }
export interface PageType {
	readonly id: string; readonly label: string; readonly plural: string; /** A codicon, for the side panel. */ readonly icon: string; readonly colour: string;
	/** Where new pages go, below the documents folder. */ readonly folder: string; readonly properties: readonly string[]; readonly body: string;
}

/** The steps of a job. Only Done counts as finished; Cancelled leaves the totals. */
export const workStatuses = ['Backlog', 'To do', 'In progress', 'Done', 'Cancelled'] as const;
export type WorkStatus = typeof workStatuses[number];
export const priorities = ['Urgent', 'High', 'Medium', 'Low'] as const;

const define = (key: string, label: string, kind: PropertyKind, choices?: readonly string[]): PropertyDefinition => ({ key, label, kind, ...(choices ? { choices } : {}) });
export const propertyDefinitions: readonly PropertyDefinition[] = [
	define('status', 'Status', 'choice', workStatuses), define('priority', 'Priority', 'choice', priorities), define('owner', 'Owner', 'text'), define('start', 'Start', 'date'), define('due', 'Due', 'date'), define('finished', 'Finished', 'date'),
	define('cycle', 'Cycle', 'text'), define('estimate', 'Estimate', 'number'), define('part of', 'Part of', 'page'), define('blocked by', 'Blocked by', 'pages'), define('about', 'About', 'resource'), define('architecture', 'Architecture', 'list'), define('tags', 'Tags', 'list'), define('aliases', 'Other names', 'list'),
	define('date', 'Date', 'date'), define('people', 'People', 'list'), define('service', 'Service', 'text'), define('last tested', 'Last tested', 'date'), define('severity', 'Severity', 'choice', ['Critical', 'High', 'Medium', 'Low']), define('started', 'Started', 'date'), define('resolved', 'Resolved', 'date'),
	define('domain', 'Domain', 'text'), define('last reviewed', 'Last reviewed', 'date'), define('next review', 'Next review', 'date'), define('completed', 'Completed', 'check'), define('source', 'Source', 'text'),
	define('id', 'Number', 'text'), define('follows', 'Continues', 'page'), define('from', 'Written from', 'pages'), define('author', 'Author', 'text'),
];
/** Some types use a common word for steps of their own. */
const statusOf: Readonly<Record<string, readonly string[]>> = { decision: ['Proposed', 'Accepted', 'Rejected', 'Superseded'], incident: ['Open', 'Watching', 'Resolved'], runbook: ['Draft', 'Ready', 'Out of date'] };

export const pageTypes: readonly PageType[] = [
	{ id: 'work', label: 'Work item', plural: 'Work', icon: 'project', colour: '#6741e8', folder: 'work', properties: ['status', 'priority', 'owner', 'start', 'due', 'part of', 'blocked by', 'about', 'architecture', 'cycle'], body: '## What is needed\n\n## Done when\n- [ ] \n' },
	{ id: 'note', label: 'Note', plural: 'Notes', icon: 'note', colour: '#6d7c90', folder: '', properties: ['tags'], body: '' },
	{ id: 'runbook', label: 'Runbook', plural: 'Runbooks', icon: 'checklist', colour: '#0b7a75', folder: 'runbooks', properties: ['service', 'owner', 'last tested', 'about', 'architecture', 'tags'], body: pageTemplates.runbook },
	{ id: 'decision', label: 'Decision', plural: 'Decisions', icon: 'law', colour: '#c2255c', folder: 'decisions', properties: ['status', 'date', 'people', 'tags'], body: pageTemplates.adr.replace(/^.*\n\n/, '') },
	{ id: 'incident', label: 'Incident', plural: 'Incidents', icon: 'flame', colour: '#c92a2a', folder: 'incidents', properties: ['status', 'severity', 'started', 'resolved', 'owner', 'about', 'architecture'], body: '## What happened\n\n## Timeline\n| Time | What |\n| --- | --- |\n|  |  |\n\n## Cause\n\n## What we change\n- [ ] ' },
	{ id: 'meeting', label: 'Meeting', plural: 'Meetings', icon: 'comment-discussion', colour: '#1769c2', folder: 'meetings', properties: ['date', 'people', 'tags'], body: '## Agenda\n- \n\n## Notes\n\n## Actions\n- [ ] ' },
	{ id: 'daily', label: 'Daily note', plural: 'Daily notes', icon: 'calendar', colour: '#b3541e', folder: 'daily', properties: ['date'], body: '## Today\n- [ ] \n\n## Notes\n' },
	{ id: 'concept', label: 'Concept', plural: 'Concepts', icon: 'mortar-board', colour: '#2b8a3e', folder: 'concepts', properties: ['domain', 'last reviewed', 'next review', 'completed', 'source', 'tags'], body: '## In one sentence\n\n## How it works\n\n## When to use it\n\n## Easy to get wrong\n' },
	{ id: 'explanation', label: 'Explanation', plural: 'Explained simply', icon: 'question', colour: '#1c7ed6', folder: 'explained', properties: ['architecture', 'tags'], body: '' },
	{ id: 'permanent', label: 'Permanent note', plural: 'Permanent notes', icon: 'lightbulb', colour: '#9c36b5', folder: 'notes/permanent', properties: ['id', 'follows', 'from', 'tags'], body: '' },
	{ id: 'fleeting', label: 'Fleeting note', plural: 'Fleeting notes', icon: 'zap', colour: '#d9730d', folder: 'notes/fleeting', properties: ['tags'], body: '' },
	{ id: 'literature', label: 'Literature note', plural: 'Literature notes', icon: 'book', colour: '#5c7c0f', folder: 'notes/literature', properties: ['author', 'source', 'tags'], body: '## What it says\n\n## What I make of it\n' },
	{ id: 'index', label: 'Index note', plural: 'Index notes', icon: 'list-tree', colour: '#a07800', folder: 'notes/index', properties: ['tags'], body: '## Start here\n- ' },
	{ id: 'api', label: 'API', plural: 'APIs', icon: 'symbol-interface', colour: '#1769c2', folder: 'apis', properties: ['service', 'owner', 'tags'], body: pageTemplates.api },
	{ id: 'slo', label: 'SLO', plural: 'SLOs', icon: 'pulse', colour: '#2b8a3e', folder: 'slos', properties: ['service', 'owner', 'about', 'architecture', 'tags'], body: pageTemplates.slo },
	{ id: 'policy', label: 'Policy', plural: 'Policies', icon: 'shield', colour: '#b3541e', folder: 'policies', properties: ['owner', 'about', 'architecture', 'tags'], body: pageTemplates.policy },
];

const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** Any word is a type. One that CloudForge does not know shows under its own name. */
export function typeOf(id: string): PageType {
	const key = id.trim().toLowerCase(); const known = pageTypes.find(type => type.id === key || type.plural.toLowerCase() === key || type.label.toLowerCase() === key); if (known) { return known; }
	const name = sentence(id.trim()) || 'Note'; return { id: key || 'note', label: name, plural: name, icon: 'tag', colour: '#6d7c90', folder: '', properties: ['tags'], body: '' };
}

/** The type of a page by the folder it is in, for who has only its path. */
export function typeAt(path: string): PageType | undefined {
	return pageTypes.filter(type => type.folder && `/${path}`.includes(`/${type.folder}/`)).sort((a, b) => b.folder.length - a.folder.length)[0];
}

/** How a property is shown and edited: by its name when that is known, or else by what it holds. */
export function definitionOf(key: string, value: PropertyValue | undefined, type = ''): PropertyDefinition {
	const name = key.toLowerCase(); const known = propertyDefinitions.find(item => item.key === name);
	if (known) { return name === 'status' && Object.hasOwn(statusOf, type) ? { ...known, choices: statusOf[type] } : known; }
	const kind: PropertyKind = Array.isArray(value) ? 'list' : typeof value === 'boolean' ? 'check' : typeof value === 'number' ? 'number' : typeof value === 'string' && isDay(value) ? 'date' : typeof value === 'string' && /^\[\[[^\]]+\]\]$/.test(value) ? 'page' : 'text';
	return { key, label: sentence(key), kind };
}
export const isDay = (value: string) => /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(value);

/** The properties a new page of a type is written with. Empty ones are offered on the page, not saved. */
export function firstProperties(type: PageType, today: string): Record<string, PropertyValue> {
	return { type: type.id, ...(type.id === 'work' ? { status: 'To do' } : type.id === 'decision' ? { status: 'Proposed', date: today } : type.id === 'incident' ? { status: 'Open', started: today } : type.id === 'meeting' || type.id === 'daily' ? { date: today } : {}) };
}

export const isClosed = (status: PropertyValue | undefined) => typeof status === 'string' && /^(?:done|cancelled|canceled|closed|resolved)$/i.test(status);
/** The step a job is at. Words from other tools, such as "in-progress" or "todo", count too. */
export function workStatus(value: PropertyValue | undefined): WorkStatus {
	const word = String(value ?? '').toLowerCase().replace(/[\s_-]+/g, ''); if (word === 'canceled' || word === 'wontdo') { return 'Cancelled'; } if (/^(?:done|closed|completed?|finished|resolved)$/.test(word)) { return 'Done'; } if (/^(?:inprogress|doing|started|active|inreview|review)$/.test(word)) { return 'In progress'; } if (/^(?:todo|open|planned|ready|next)$/.test(word)) { return 'To do'; }
	return workStatuses.find(status => status.toLowerCase().replace(/\s/g, '') === word) ?? 'Backlog';
}
