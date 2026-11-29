/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Architecture names are shown everywhere in a project and match the Rust service rules for a
 * Windows folder name (`valid_windows_name`), so a rename that passes here is not refused there.
 */
const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(\..*)?$/i;

/** Why `draft` cannot be used as an architecture name, or undefined when it can. */
export function architectureNameProblem(draft: string): string | undefined {
	const name = draft.trim();
	if (!name) { return 'Enter a name.'; }
	if (name.length > 255) { return 'Use 255 characters or fewer.'; }
	if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) { return 'Names cannot contain < > : " / \\ | ? *'; }
	if (name.endsWith('.')) { return 'Names cannot end with a full stop.'; }
	if (reserved.test(name)) { return 'That name is reserved by Windows.'; }
	if (name.toLowerCase().startsWith('.cloudforge-staging-')) { return 'That name is reserved by CloudForge.'; }
	return undefined;
}
