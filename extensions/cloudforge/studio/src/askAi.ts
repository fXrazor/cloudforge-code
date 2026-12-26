/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Ask AI" on the bar of a selection: which questions fit what is selected, and how the chat is told what they are about.

import type { CanvasTag } from '../../src/canvas/studioAi.ts';
import { agentRef } from './agentCanvas.ts';
import { drawingName, elementName } from './canvasEdits.ts';
import { docKinds } from './elementDocs.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { resourceDefinition } from './fixture.ts';
import type { Architecture } from './model.ts';

export type AskIcon = 'explain' | 'links' | 'shield' | 'fix' | 'tune' | 'add' | 'write' | 'real' | 'ideas' | 'steps';
export interface AskOption { readonly id: string; readonly label: string; readonly icon: AskIcon; /** The message, as the person sees it in the chat. */ readonly text: string }
export interface AskGroup { readonly title: string; readonly options: readonly AskOption[] }

/** Elements and lines that still exist, in the order they were chosen. */
export function askable(architecture: Architecture, ids: readonly string[]): string[] {
	const known = new Set([...architecture.resources, ...architecture.items, ...architecture.connections].map(item => item.id));
	return [...new Set(ids)].filter(id => known.has(id));
}

/** How an element is written on its tag in the chat, and what the model is told it is. */
export function canvasTag(architecture: Architecture, id: string): CanvasTag {
	const line = architecture.connections.find(item => item.id === id);
	if (line) {
		const from = endpointElementId(line.source); const to = endpointElementId(line.target);
		const name = (end?: string) => end ? elementName(architecture, end) : 'a loose end'; const ref = (end?: string) => end ? agentRef(architecture, end) : 'nothing';
		return { ref: /^[\w.:-]{1,300}$/.test(id) ? id : 'line', name: `${line.label ? line.label + ': ' : ''}${name(from)} → ${name(to)}`.slice(0, 200), kind: `line from ${ref(from)} to ${ref(to)}`.slice(0, 700) };
	}
	const resource = architecture.resources.find(item => item.id === id); const item = architecture.items.find(entry => entry.id === id);
	return { ref: agentRef(architecture, id), name: elementName(architecture, id).slice(0, 200), kind: resource ? resourceDefinition(resource).label.slice(0, 700) : item ? (item.doc?.file ? `${docKinds[item.doc.kind].label}, a card that shows the project page ${item.doc.file}` : drawingName(item)).slice(0, 700) : 'element' };
}

/** What can be asked about a selection with one click. `problems` are the errors CloudForge found in it. */
export function askGroups(architecture: Architecture, ids: readonly string[], problems: readonly string[] = []): AskGroup[] {
	const chosen = askable(architecture, ids); const one = chosen.length === 1;
	const lines = architecture.connections.filter(item => chosen.includes(item.id)); const resources = architecture.resources.filter(item => chosen.includes(item.id)); const drawings = architecture.items.filter(item => chosen.includes(item.id));
	if (lines.length && lines.length === chosen.length) {
		return [{ title: 'Understand', options: [
			{ id: 'explain', label: 'Explain this connection', icon: 'explain', text: 'Explain this connection: what goes over it, and why is it needed?' },
			{ id: 'secure', label: 'Check that it is secure', icon: 'shield', text: 'Is this connection secure? Only tell me, change nothing.' }
		] }, { title: 'Change', options: [
			{ id: 'missing', label: 'Add what it needs to work', icon: 'add', text: 'What does this connection still need to work, such as rules, roles or endpoints? Add what is missing.' }
		] }];
	}
	const page = one && !resources.length && !!drawings[0]?.doc?.body.trim(); const written = drawings.filter(item => item.text.trim()); const mind = one && drawings.length === 1 && !!drawings[0].mind;
	const understand: AskOption[] = [one
		? { id: 'explain', label: 'Explain this', icon: 'explain', text: 'Explain this to me in plain words: what is it for here?' }
		: { id: 'explain', label: 'Explain how these work together', icon: 'explain', text: 'Explain to me in plain words how these work together.' }];
	if (resources.length) {
		if (one) { understand.push({ id: 'depends', label: 'What depends on this?', icon: 'links', text: 'What depends on this, and what breaks when it changes or goes away?' }); }
		understand.push({ id: 'secure', label: 'Check security', icon: 'shield', text: `Check the security of ${one ? 'this' : 'these'}. Only tell me what is wrong, change nothing.` });
	}
	const tables = drawings.filter(item => item.table);
	if (tables.length) { understand.push({ id: 'review-tables', label: tables.length === 1 ? 'Check this table' : 'Check these tables', icon: 'shield', text: `Review ${tables.length === 1 ? 'this table' : 'these tables'} as a database designer: keys, relations, types, missing indexes, repeated data. Only tell me what is wrong and why, change nothing.` }); }
	if (page) { understand.push({ id: 'current', label: 'Check it against the design', icon: 'shield', text: 'Does this page still match the design? Tell me what is out of date or missing, change nothing.' }); }
	const change: AskOption[] = [];
	if (problems.length) {
		const shown = problems.slice(0, 5).map(problem => '- ' + problem.replace(/\s+/g, ' ').slice(0, 300)); const more = problems.length - shown.length;
		change.push({ id: 'fix', label: problems.length === 1 ? 'Fix the problem' : `Fix ${problems.length} problems`, icon: 'fix', text: `Fix what CloudForge found wrong here:\n${shown.join('\n')}${more > 0 ? `\n- and ${more} more` : ''}` });
	}
	if (tables.length) {
		change.push({ id: 'complete-tables', label: 'Add missing columns and tables', icon: 'add', text: `What is missing in ${tables.length === 1 ? 'this table' : 'these tables'} and around ${tables.length === 1 ? 'it' : 'them'} for real use? Add the columns, tables and relations to the database diagram.` },
			{ id: 'queries', label: 'Write useful queries', icon: 'write', text: `Write the five SQL queries that an application would need most from ${tables.length === 1 ? 'this table' : 'these tables'}, each with one sentence on what it is for.` },
			{ id: 'real', label: 'Add a cloud database for it', icon: 'real', text: `Add the managed cloud database that fits ${tables.length === 1 ? 'this table' : 'these tables'}, with safe settings. Ask me first when the cloud is not clear.` });
	} else if (resources.length) {
		change.push({ id: 'tune', label: 'Suggest better settings', icon: 'tune', text: `Which settings of ${one ? 'this' : 'these'} should be better, and why? Propose the changes.` },
			{ id: 'missing', label: 'Add what is missing', icon: 'add', text: `What is missing around ${one ? 'this' : 'these'} for real use? Add it.` });
	} else {
		if (drawings.some(item => item.kind !== 'ink' && item.kind !== 'icon' && !item.kanban && !item.card)) { change.push({ id: 'real', label: 'Make it real', icon: 'real', text: `Build what ${one ? 'this drawing shows' : 'these drawings show'} as real cloud resources. Ask me first when the cloud or something important is not clear.` }); }
		if (mind) { change.push({ id: 'ideas', label: 'Add ideas to this branch', icon: 'ideas', text: 'Add four or five good ideas under this topic of the mind map.' }); }
		else if (written.length) { change.push({ id: 'improve', label: 'Improve the text', icon: 'write', text: `Make the text of ${one ? 'this' : 'these'} clearer and shorter, and keep the meaning.` }, { id: 'steps', label: 'Break it into steps', icon: 'steps', text: `Break ${one ? 'this' : 'these'} into steps and draw them beside it.` }); }
	}
	if (one && !mind && !page && (resources.length || written.length)) { change.push({ id: 'document', label: 'Write its page', icon: 'write', text: 'Write a short documentation page about this.' }); }
	return [{ title: 'Understand', options: understand }, ...(change.length ? [{ title: 'Change', options: change }] : [])];
}
