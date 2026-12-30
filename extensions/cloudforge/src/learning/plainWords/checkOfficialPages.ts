/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Opens every page in officialPages.ts and looks for the sentence we quote. Run it when a page may have changed:
//   node src/learning/plainWords/checkOfficialPages.ts [part of an address]
// It needs the internet and is not part of the tests. A page that moved or a sentence that changed is a line to correct by hand.

import { officialPage, officialPageTypes } from './plainWords.ts';

const only = process.argv[2] ?? ''; const names: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–' };
/** Text as a reader sees it, without the spaces, so that markup between words does not matter. */
const bare = (value: string) => value.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal, hex, name) => decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : names[name] ?? all).replace(/[‘’]/g, '\'').replace(/\s+/g, '');
const wanted = new Map<string, Set<string>>();
for (const page of officialPageTypes().map(type => officialPage(type)!).filter(item => item.url.includes(only))) { wanted.set(page.url, (wanted.get(page.url) ?? new Set()).add(page.quote ?? '')); }

const queue = [...wanted]; let wrong = 0;
async function check(): Promise<void> {
	for (let next = queue.pop(); next; next = queue.pop()) {
		const [url, quotes] = next; let problem: string | undefined;
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(30_000) }); const text = bare((await response.text()).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ''));
			problem = response.ok ? [...quotes].filter(quote => !text.includes(bare(quote.replace(/…$/, '')))).map(quote => `not on the page: ${quote}`).join('\n  ') : `status ${response.status}`;
		} catch (error) { problem = `could not open it: ${error instanceof Error ? error.message : error}`; }
		if (problem) { wrong++; console.log(`${url}\n  ${problem}`); }
	}
}
void Promise.all(Array.from({ length: 8 }, check)).then(() => {
	console.log(`${wanted.size - wrong} of ${wanted.size} pages are right.`);
	process.exitCode = wrong ? 1 : 0;
});
