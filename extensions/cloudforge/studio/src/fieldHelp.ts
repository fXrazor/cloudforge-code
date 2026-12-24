/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure helpers for the SchemaField help popover (Q11): expose the catalog's risk guidance and
// validated documentation/tutorial links. Zero React/DOM imports; tested directly in Node.

export interface FieldHelpLinks {
	readonly docs?: string;
	readonly tutorial?: string;
}

/**
 * Accept a documentation/tutorial link only when it is an absolute https URL. Anything else
 * (http, relative, `javascript:`, data:, malformed) is dropped so the popover never renders an
 * unsafe or broken link. Mirrors the `startsWith('https://')` guard used in fieldImpact.ts.
 */
export function safeHttpsUrl(value: string | undefined): string | undefined {
	if (!value || !value.startsWith('https://')) {
		return undefined;
	}
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && url.hostname ? value : undefined;
	} catch {
		return undefined;
	}
}

/** The validated help/tutorial links for a field definition. */
export function fieldHelpLinks(definition: { helpUrl?: string; tutorialUrl?: string } | undefined): FieldHelpLinks {
	const docs = safeHttpsUrl(definition?.helpUrl);
	const tutorial = safeHttpsUrl(definition?.tutorialUrl);
	return { ...(docs ? { docs } : {}), ...(tutorial ? { tutorial } : {}) };
}

/** A provider description as text and code pieces, so `backticks` never show as typed. */
export function descriptionParts(text: string): readonly { readonly text: string; readonly code: boolean }[] {
	return text.split(/(`[^`]+`)/).filter(Boolean).map(piece => /^`[^`]+`$/.test(piece) ? { text: piece.slice(1, -1), code: true } : { text: piece, code: false });
}

/** The first sentence of a description without its examples, short enough for a tooltip. */
export function helpTip(text: string | undefined): string | undefined {
	const plain = (text ?? '').replace(/[,;(]?\s*\b(?:such as|for example|e\.g\.),?\s+`[\s\S]*$/i, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
	const sentence = /^.*?[.!?](?=\s+[A-Z]|$)/.exec(plain)?.[0] ?? plain;
	if (!sentence) { return undefined; }
	return sentence.length <= 140 ? sentence : sentence.slice(0, 140).replace(/\s+\S*$/, '') + '…';
}
