/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What a block is and whether a design needs it, in words for somebody who does not know the cloud. One dictionary for the
// canvas ("What is this?"), the Explained tab of a template and the page about a design. Pure; tested with `node --test`.

import { AWS_WORDS } from './awsWords.ts';
import { AZURE_WORDS } from './azureWords.ts';
import { GOOGLE_WORDS, KUBERNETES_WORDS } from './googleWords.ts';

/** The part a block plays in a design. The order is the order on the page. */
export const PARTS = {
	needed: { title: 'The main parts', about: 'What the design is made of. Take one out and what depends on it stops working.', need: 'Yes, in most designs. What depends on it stops working without it.' },
	joins: { title: 'Links between parts', about: 'Each one connects two other blocks. They look like clutter, but the blocks do not find each other without them.', need: 'Yes. The two blocks it connects do not find each other without it.' },
	access: { title: 'Who may do what', about: 'Permissions. Without one, the block or person that needs it is refused.', need: 'Yes, as long as something uses this permission. Without it that is refused.' },
	protects: { title: 'Protection', about: 'The design would run without most of these, but less safely.', need: 'Not to run, but the design is less safe without it.' },
	watches: { title: 'Logs and warnings', about: 'These watch and warn. Without them everything keeps running, but you cannot see what happened.', need: 'Not to run. Without it you miss a record or a warning.' },
	extra: { title: 'Extras', about: 'Handy, not necessary.', need: 'No, it is a convenience.' },
	lookup: { title: 'Only looked up', about: 'These make nothing and cost nothing. They read something that another block needs to know.', need: 'Yes, if another block uses the answer. It makes nothing in the cloud and costs nothing.' },
} as const;
export type Part = keyof typeof PARTS;

export interface PlainWords {
	/** What people call it, such as "Subnet". */
	readonly name: string;
	readonly what: string;
	readonly part: Part;
	/** Whether a design needs it, or what is lost without it. */
	readonly need: string;
}

const isPart = (value: string): value is Part => Object.hasOwn(PARTS, value);
let words: ReadonlyMap<string, PlainWords> | undefined;

function read(): ReadonlyMap<string, PlainWords> {
	const all = new Map<string, PlainWords>();
	for (const entry of [AZURE_WORDS, AWS_WORDS, GOOGLE_WORDS, KUBERNETES_WORDS].join('\n').split('\n')) {
		const [type, name, what, part, without] = entry.split('|').map(item => item.trim());
		if (type && name && what && isPart(part)) {
			all.set(type, { name, what, part, need: without ? `${PARTS[part].need} ${without}` : PARTS[part].need });
		}
	}
	return all;
}

/** The entry for a Terraform type, or undefined when nobody wrote one yet. Newer and older spellings of one Kubernetes type share theirs. */
export function plainWords(type: string): PlainWords | undefined {
	words ??= read();
	return words.get(type) ?? (type.startsWith('kubernetes_') ? words.get(type.replace(/(?:_v\d+)?$/, '_v1')) : undefined);
}

export const plainWordTypes = (): readonly string[] => { words ??= read(); return [...words.keys()]; };

/** A name for a type without an entry: `azurerm_redis_cache` is "Redis cache". */
export function nameOfType(type: string): string {
	const bare = type.replace(/^[a-z0-9]+_/, '').replace(/_v\d+$/, '').replace(/_/g, ' ');
	return bare.charAt(0).toUpperCase() + bare.slice(1);
}

/** What a block that is only looked up does, whatever its type. */
export const LOOKED_UP = 'This block only looks something up that is already there. It makes nothing and costs nothing.';
