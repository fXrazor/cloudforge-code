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