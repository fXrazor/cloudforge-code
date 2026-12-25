/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The conversation belongs to the architecture, not to one saved revision of it. The canvas and the chat both use this key. */
export function conversationKey(scope: { readonly workspaceId: string; readonly architectureId: string } | undefined): string {
	return scope ? JSON.stringify([scope.workspaceId, scope.architectureId]) : 'scratch';
}

export interface StudioRequest {
	type: 'studioRequest';
	scope: string;
	action: string;
	value: string;
	version: number;
	/** The option of a question or a permission, or the file of a change. */
	answer?: string;
	/** What the person filled in on a question card. */
	fields?: Readonly<Record<string, string | readonly string[]>>;
}
export interface StudioState {
	type: 'studioState';
	scope: string;
	version: number;
	modelKey?: string;
	models: readonly { value: string; label: string }[];
	html: string;
	/** The conversation, one part per message. Without it `html` is the whole page of a guided design. */
	parts?: readonly { readonly key: string; readonly html: string }[];
	/** The conversation's own state, which stays the same when a file is saved. */
	session?: string;
	busy: boolean;
	canSend: boolean;
	chatting: boolean;
	history: readonly { id: string; title: string }[];
}

/** A design an agent is writing. It is drawn over the canvas and never enters the canvas, its history or a save. */
export interface BuildDraft {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly title: string;
	/** `by` is the helper that writes the block, when several build together. */
	readonly nodes: readonly { readonly address: string; readonly dependsOn: readonly string[]; readonly by?: string }[];
	/** The helpers that build together now. */
	readonly team?: readonly string[];
	/** `ready` once it is checked and stored: then it can be applied. */
	readonly state: 'writing' | 'checking' | 'ready' | 'applying';
	readonly proposalId?: string;
}
