/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The conversation belongs to the architecture, not to one saved revision of it. The canvas and the chat both use this key. */
export function conversationKey(scope: { readonly workspaceId: string; readonly architectureId: string } | undefined): string {
	return scope ? JSON.stringify([scope.workspaceId, scope.architectureId]) : 'scratch';
}

/** Something a message is about: an element of the canvas, a page of the project, a note on a canvas, or an agent. */
export interface CanvasTag {
	/** A resource by its Terraform address, a drawing or a line by its id, a page as `page:` and its path, a note as `canvas:`, its architecture and its id. */
	readonly ref: string;
	readonly name: string;
	readonly kind: string;
}
export const MAX_CANVAS_TAGS = 20;
export const PAGE_TAG = 'page:';
/** An agent that a message gives a part to. */
export const AGENT_TAG = 'agent:';
export const isAgentTag = ({ ref }: Pick<CanvasTag, 'ref'>) => ref.startsWith(AGENT_TAG);
const isDocument = (ref: string) => /^(?:page|canvas):[^\r\n]{1,500}$/.test(ref);
/** Whether a tag is a document. Its text goes along with the message. */
export const isDocumentTag = ({ ref }: Pick<CanvasTag, 'ref'>) => isDocument(ref);

/** What "@" in a message box looks for: the words after the last "@" before the caret. */
export function mentionAt(text: string, caret: number): { readonly from: number; readonly words: string } | undefined {
	const found = /(?:^|[\s(])@([^\n@]{0,60})$/.exec(text.slice(0, caret));
	// Two spaces, or a space right after the sign: the person writes on and is not looking for anything.
	return found && !/^\s|\s\s/.test(found[1]) ? { from: caret - found[1].length - 1, words: found[1] } : undefined;
}
/** The ones a person may mean, best first. */
export function mentionsFor(all: readonly CanvasTag[], words: string, max = 8): CanvasTag[] {
	const wanted = words.toLowerCase().split(/\s+/).filter(Boolean); const first = wanted[0] ?? '';
	const rank = (tag: CanvasTag) => { const name = tag.name.toLowerCase(); return name.startsWith(first) ? 0 : name.split(/[\s_./-]+/).some(part => part.startsWith(first)) ? 1 : name.includes(first) ? 2 : 3; };
	return all.filter(tag => { const text = `${tag.name} ${tag.kind} ${tag.ref}`.toLowerCase(); return wanted.every(word => text.includes(word)); }).map((tag, at) => ({ tag, at, rank: rank(tag) })).sort((a, b) => a.rank - b.rank || a.at - b.at).slice(0, max).map(item => item.tag);
}

/** Whether the words after "@" are an agent's whole name already. It stays in the sentence, because a message can give several of them something to do. */
export function agentNamed(all: readonly CanvasTag[], words: string): boolean {
	return all.some(tag => tag.ref.startsWith('agent:') && (words + ' ').toLowerCase().startsWith(tag.name.toLowerCase() + ' '));
}

/** The tags of a message from the canvas, or nothing when one of them is not a tag. */
export function parseCanvasTags(value: unknown): CanvasTag[] | undefined {
	if (!Array.isArray(value) || value.length > MAX_CANVAS_TAGS) { return undefined; }
	const tags: CanvasTag[] = [];
	for (const item of value) {
		const { ref, name, kind } = (item ?? {}) as { ref?: unknown; name?: unknown; kind?: unknown };
		if (typeof ref !== 'string' || !isDocument(ref) && !/^[\w.:"\[\]/-]{1,300}$/.test(ref) || typeof name !== 'string' || name.length > 200 || typeof kind !== 'string' || kind.length > 700) { return undefined; }
		tags.push({ ref, name, kind });
	}
	return tags;
}

/** Leaves out what is not a tag, where a list may be longer than a message takes. */
export const parseCanvasTagList = (tags: readonly CanvasTag[]): CanvasTag[] => tags.flatMap(tag => parseCanvasTags([tag]) ?? []);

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
	/** The elements a message is about. */
	tags?: readonly CanvasTag[];
}
/** How much of what the model can read at once the conversation takes. */
export interface ChatFill { /** 100 is where the start of the chat is summed up. */ readonly percent: number; /** Nearly there. */ readonly near: boolean; readonly text: string; /** The start is being summed up now. */ readonly working?: boolean }
export interface StudioState {
	type: 'studioState';
	scope: string;
	version: number;
	modelKey?: string;
	models: readonly { value: string; label: string }[];
	html: string;
	/** The conversation, one part per message. Without it `html` is the whole page of a guided design. */
	parts?: readonly { readonly key: string; readonly html: string }[];
	/** The documents "@" can add. Only there when the canvas asked for them. */
	mentions?: readonly CanvasTag[];
	/** How full the conversation is. */
	context?: ChatFill;
	/** The conversation's own state, which stays the same when a file is saved. */
	session?: string;
	busy: boolean;
	canSend: boolean;
	chatting: boolean;
	history: readonly { id: string; title: string }[];
}

/** Changes of agents that wait for the person. The canvas asks about them in a dialogue. */
export interface ChangeAsks {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly changes: readonly {
		readonly id: string;
		readonly title: string;
		readonly summary: string;
		readonly agent?: string;
		readonly colour?: number;
		/** What it takes out, or what else a person has to know first. */
		readonly warning: string;
		/** From the chat, which asks the same while it is open on the canvas. */
		readonly chat?: boolean;
		readonly busy?: boolean;
	}[];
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
