/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The key a canvas's saved layout is stored under in the workspace state.
 *
 * The service mints `architectureId` and `workspaceId` again on every open, so an id-keyed layout is
 * lost each time the project reopens and every item falls back to its default place. The architecture
 * name is the folder name, which stays the same across reopens, so the layout is keyed by it. Windows
 * folder names are case-insensitive, so the key is lowercased. Without a name, the id is used.
 */
export function architectureViewStateKey(graph: { readonly architectureName?: string; readonly architectureId: string }): string {
	const name = graph.architectureName?.trim();
	return name ? 'name:' + name.toLowerCase() : 'id:' + graph.architectureId;
}
