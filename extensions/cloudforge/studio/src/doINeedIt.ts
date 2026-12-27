/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { PARTS, type PlainWords } from '../../src/learning/plainWords/plainWords.ts';
import type { Architecture, Resource } from './model.ts';
import { incomingLinks } from './resourceLinks.ts';
import { resourceTitle } from './resourceNaming.ts';

const NAMES = 3;

/** "vm-app, vm-api, vm-web and 2 more". */
function list(blocks: readonly Resource[], architecture: Architecture): string {
	const names = blocks.map(block => resourceTitle(block, architecture)); const more = names.length - NAMES;
	if (more > 0) { return `${names.slice(0, NAMES).join(', ')} and ${more} more`; }
	return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
}

/** Whether this design needs the block, from what refers to it and what it refers to: facts about the design, no general advice. */
export function doINeedIt(resource: Resource, architecture: Architecture, words?: Pick<PlainWords, 'part' | 'without'>): string[] {
	const distinct = (blocks: readonly Resource[]) => [...new Map(blocks.map(block => [block.id, block])).values()];
	const uses = new Set(Object.values(resource.resourceRefs ?? {}).flatMap(binding => [...binding.refs, ...(binding.items ?? []).filter(item => item.kind === 'ref')].map(entry => entry.resourceId)));
	const users = distinct(incomingLinks(architecture, resource).filter(link => !link.inherited).map(link => link.from));
	const inside = distinct(architecture.resources.filter(block => block.parentId === resource.id && !users.includes(block)));
	const joined = architecture.resources.filter(block => block.id !== resource.id && uses.has(block.id)); const part = resource.blockKind === 'data' ? 'lookup' : words?.part;
	const lines: string[] = [];
	if (inside.length) { lines.push(`Yes. ${list(inside, architecture)} ${inside.length === 1 ? 'is' : 'are'} inside it.`); }
	if (users.length) { lines.push(`${inside.length ? 'Also used by' : 'Yes. It is used by'} ${list(users, architecture)}.`); }
	if (lines.length) { lines.push('If you delete it, those need another one first, or Terraform reports an error.'); }
	else if (part && part !== 'needed') { lines.push(PARTS[part].need); if (joined.length) { lines.push(`Here it works on ${list(joined, architecture)}.`); } }
	else { lines.push('No other block in this design uses it. You can delete it without breaking the rest, but you lose what it does.'); if (joined.length) { lines.push(`It uses ${list(joined, architecture)} itself.`); } }
	if (words?.without) { lines.push(words.without); }
	return lines;
}
