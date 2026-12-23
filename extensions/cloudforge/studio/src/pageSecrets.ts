/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Notices passwords and keys written on a page, before somebody shares it as plain text.

import { findSecrets } from '../../src/sharing/shareModel.ts';
import type { DocSection } from './elementDocs.ts';

const NAMED = /\b(password|passphrase|passwd|pwd|client[ _-]?secret|secret|api[ _-]?key|access[ _-]?key|account[ _-]?key|token)\b["'`*]*\s*(?:[:=|]|is\b)\s*["'`*]*([^\s"'`*|<>]{6,})/gi;
/** Words that stand for a value, or say where it is kept, are not the value. */
const NOT_A_VALUE = /^(?:var\.|local\.|module\.|data\.|\$\{|\{\{|\[|x{4,}|\.{3,}|https?:)|key-?vault|secrets?-?manager/i;

/** What a text seems to hold, such as "an AWS access key". The values themselves are never returned. */
export function pageSecrets(text: string): string[] {
	const found = findSecrets('page.md', text).map(item => item.what);
	for (const [, name, value] of text.matchAll(NAMED)) { if (/[\d!@#$%^&*+=/~]/.test(value) && !NOT_A_VALUE.test(value)) { found.push('a ' + name.toLowerCase().replace(/[_-]/g, ' ')); } }
	return [...new Set(found)];
}

export interface PageSecret { readonly title: string; readonly what: string }
export function documentSecrets(sections: readonly DocSection[]): PageSecret[] {
	return sections.flatMap(section => [...pageSecrets(section.title + '\n' + (section.doc?.body ?? '')).map(what => ({ title: section.title, what })), ...documentSecrets(section.children)]);
}
export const secretsText = (found: readonly PageSecret[]) => found.slice(0, 3).map(({ title, what }) => `${what.replace(/^an? (?=api key|access key|account key)/, 'an ')} in “${title}”`).join(', ') + (found.length > 3 ? ` and ${found.length - 3} more` : '');
