/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Text from a document or a web page as a model gets it: in a tag that the text itself can neither close nor open again. */
export function asData(tag: 'question' | 'explanation' | 'page', text: string, attributes = ''): string {
	return `<${tag}${attributes}>\n${text.replaceAll(new RegExp(`<(?=\\s*/?\\s*${tag}\\b)`, 'gi'), '‹')}\n</${tag}>`;
}
