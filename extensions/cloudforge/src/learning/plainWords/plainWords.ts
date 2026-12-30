/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What a block is and whether a design needs it, in words for somebody who does not know the cloud. One dictionary for the
// canvas ("What is this?"), the Explained tab of a template and the page about a design. Pure; tested with `node --test`.

import { AWS_WORDS } from './awsWords.ts';
import { AZURE_WORDS } from './azureWords.ts';
import { GOOGLE_WORDS, KUBERNETES_WORDS } from './googleWords.ts';
import { OFFICIAL_PAGES } from './officialPages.ts';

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
	/** What is special about this kind when you take it out, when somebody wrote that down. */
	readonly without?: string;
}

const isPart = (value: string): value is Part => Object.hasOwn(PARTS, value);
let words: ReadonlyMap<string, PlainWords> | undefined;

function read(): ReadonlyMap<string, PlainWords> {
	const all = new Map<string, PlainWords>();
	for (const entry of [AZURE_WORDS, AWS_WORDS, GOOGLE_WORDS, KUBERNETES_WORDS].join('\n').split('\n')) {
		const [type, name, what, part, without] = entry.split('|').map(item => item.trim());
		if (type && name && what && isPart(part)) {
			all.set(type, { name, what, part, need: without ? `${PARTS[part].need} ${without}` : PARTS[part].need, ...(without ? { without } : {}) });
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

/** The provider's own page about a kind of block, with a sentence from it, word for word. */
export interface OfficialPage { readonly url: string; readonly title: string; readonly source: string; readonly quote?: string }

const SOURCES: Readonly<Record<string, string>> = { 'learn.microsoft.com': 'Microsoft Learn', 'docs.aws.amazon.com': 'AWS documentation', 'docs.cloud.google.com': 'Google Cloud documentation', 'kubernetes.io': 'Kubernetes documentation' };
let pages: ReadonlyMap<string, OfficialPage> | undefined;

function readPages(): ReadonlyMap<string, OfficialPage> {
	const all = new Map<string, OfficialPage>(); let page: OfficialPage | undefined;
	for (const line of OFFICIAL_PAGES.split('\n')) {
		const at = line.indexOf(' | '); const first = at < 0 ? line.trim() : line.slice(0, at); const rest = at < 0 ? '' : line.slice(at + 3).trim();
		if (first.startsWith('> ')) { const url = first.slice(2); page = { url, title: rest, source: SOURCES[new URL(url).hostname] }; continue; }
		for (const type of page ? first.split(' ').filter(Boolean) : []) { all.set(type, { ...page!, ...(rest ? { quote: rest } : {}) }); }
	}
	return all;
}

export function officialPage(type: string): OfficialPage | undefined {
	pages ??= readPages();
	return pages.get(type) ?? (type.startsWith('kubernetes_') ? pages.get(type.replace(/(?:_v\d+)?$/, '_v1')) : undefined);
}
export const officialPageTypes = (): readonly string[] => { pages ??= readPages(); return [...pages.keys()]; };

const HASHICORP = new Set(['archive', 'aws', 'azuread', 'azurerm', 'google', 'helm', 'http', 'kubernetes', 'local', 'null', 'random', 'time', 'tls']);

/** The page of the Terraform provider about a kind of block: every setting, with examples. Undefined for a provider we cannot place. */
export function terraformPage(type: string, { data = false, source, version }: { readonly data?: boolean; /** Such as `cloudflare/cloudflare`. */ readonly source?: string; readonly version?: string } = {}): string | undefined {
	const [prefix] = type.split('_', 1); const place = source?.split('/').slice(-2).join('/') ?? (HASHICORP.has(prefix) ? `hashicorp/${prefix}` : undefined);
	if (!place || !/^[\w-]+\/[\w-]+$/.test(place) || !/^[a-z0-9]+_\w+$/.test(type)) { return undefined; }
	return `https://registry.terraform.io/providers/${place}/${version && /^\d+\.\d+\.\d+$/.test(version) ? version : 'latest'}/docs/${data ? 'data-sources' : 'resources'}/${type.slice(prefix.length + 1)}`;
}

/** What a block that is only looked up does, whatever its type. */
export const LOOKED_UP = 'This block only looks something up that is already there. It makes nothing and costs nothing.';
