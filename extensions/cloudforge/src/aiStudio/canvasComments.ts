/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Canvas comments shared by AI Studio agents and people. One JSON file per architecture under the
 * extension's global storage, written by the agent engine's `cloudforge_comment` tool (and the context
 * MCP server for Claude and Codex) and by this extension. The format matches
 * cloudforge-agent packages/cloudforge-context/src/comments.ts. Comments are notes about the design:
 * they never change Terraform and never enter the canvas undo history.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { CanvasAnswer, CanvasAsk, CanvasComment, CanvasComments, CanvasCommentSeverity } from '../canvas/protocol.ts';

export interface CommentReply {
	readonly author: string;
	readonly text: string;
	readonly createdAt: string;
}

export interface StoredComment {
	readonly id: string;
	readonly target: string;
	readonly file?: string;
	readonly line?: number;
	readonly text: string;
	readonly severity: CanvasCommentSeverity;
	readonly author: string;
	readonly createdAt: string;
	readonly resolved: boolean;
	readonly replies: readonly CommentReply[];
	/** Edits of the canvas that a model proposes, as `cloudforge_canvas` describes them. */
	readonly edits?: readonly unknown[];
}

const SEVERITIES: readonly CanvasCommentSeverity[] = ['info', 'suggestion', 'warning', 'risk'];
const MAX_TEXT = 2000;
const MAX_EDITS = 60;
const MAX_EDITS_TEXT = 80_000;
const MAX_QUIZ_BYTES = 200_000;
export const COMMENT_ID = /^c[a-z0-9]{1,40}$/;

export function commentsFileFor(dataRoot: string, architectureId: string): string {
	return path.join(dataRoot, 'comments', `${architectureId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
}

/** The quiz an agent left for an architecture, taken away as it is read so that it opens once. */
export function takeQuiz(commentsFile: string): unknown {
	const file = commentsFile.replace(/\.json$/, '.quiz.json');
	try {
		if (!existsSync(file)) { return undefined; }
		const text = statSync(file).size <= MAX_QUIZ_BYTES ? readFileSync(file, 'utf8') : '';
		rmSync(file, { force: true });
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function valid(value: unknown): value is StoredComment {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const v = value as Record<string, unknown>;
	return typeof v.id === 'string' && COMMENT_ID.test(v.id) && typeof v.target === 'string' && typeof v.text === 'string' && typeof v.author === 'string' && Array.isArray(v.replies);
}

/** Edits that are at least a list of objects of a sensible size; the Studio checks what they say. */
export function parseEdits(value: unknown): readonly unknown[] | undefined {
	return Array.isArray(value) && value.length > 0 && value.length <= MAX_EDITS && value.every(edit => typeof edit === 'object' && edit !== null && !Array.isArray(edit)) && JSON.stringify(value).length <= MAX_EDITS_TEXT ? value : undefined;
}

/** What a model answered: words for the person, and edits. An answer that is not JSON is only words. */
export function parseAnswer(answer: string): { readonly say: string; readonly edits?: readonly unknown[] } {
	const text = answer.trim();
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start >= 0 && end > start) {
		try {
			const value = JSON.parse(text.slice(start, end + 1)) as { say?: unknown; edits?: unknown };
			const edits = parseEdits(value.edits);
			if (typeof value.say === 'string' || edits) { return { say: typeof value.say === 'string' && value.say.trim() ? value.say.trim() : 'Here are the changes.', ...(edits ? { edits } : {}) }; }
		} catch {
			// Not JSON after all.
		}
	}
	return { say: text || 'The model gave no answer.' };
}

export function readComments(file: string): StoredComment[] {
	if (!existsSync(file)) {
		return [];
	}
	try {
		const parsed = JSON.parse(readFileSync(file, 'utf8')) as { comments?: unknown };
		return Array.isArray(parsed.comments) ? parsed.comments.filter(valid).map(c => ({ ...c, severity: SEVERITIES.includes(c.severity) ? c.severity : 'info', edits: parseEdits(c.edits) })) : [];
	} catch {
		// A file broken by hand reads as empty rather than breaking the canvas.
		return [];
	}
}

function writeComments(file: string, comments: readonly StoredComment[]): void {
	mkdirSync(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
	writeFileSync(temp, `${JSON.stringify({ version: 1, comments }, null, 2)}\n`);
	renameSync(temp, file);
}

export function addComment(file: string, input: { target: string; text: string; severity?: CanvasCommentSeverity; author: string; sourceFile?: string; line?: number }): StoredComment | undefined {
	const text = input.text.trim().slice(0, MAX_TEXT);
	if (!text || !input.target) {
		return undefined;
	}
	const comment: StoredComment = {
		id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
		target: input.target,
		...(input.sourceFile ? { file: input.sourceFile } : {}),
		...(input.line ? { line: input.line } : {}),
		text,
		severity: input.severity ?? 'info',
		author: input.author,
		createdAt: new Date().toISOString(),
		resolved: false,
		replies: []
	};
	writeComments(file, [...readComments(file), comment]);
	return comment;
}

/** `edits` replaces what was proposed before; null takes it away. */
export function replyToComment(file: string, id: string, input: { text: string; author: string; edits?: readonly unknown[] | null }): boolean {
	const text = input.text.trim().slice(0, MAX_TEXT);
	const comments = readComments(file);
	if (!text || !comments.some(c => c.id === id)) {
		return false;
	}
	writeComments(file, comments.map(c => c.id === id ? { ...c, replies: [...c.replies, { author: input.author, text, createdAt: new Date().toISOString() }], ...(input.edits !== undefined ? { edits: input.edits ?? undefined } : {}) } : c));
	return true;
}

/** Takes back the last reply of a model, which is about to answer again. */
function dropReply(file: string, id: string, author: string): void {
	writeComments(file, readComments(file).map(c => c.id === id && c.replies.at(-1)?.author === author ? { ...c, replies: c.replies.slice(0, -1) } : c));
}

/** Edits that only add to the drawing: they change no resource and nothing that is there already. */
const ADDS_DRAWING = /^(?:add_(?:diagram|board|shape|note|text|card|lanes|branch|pattern)|draw_design|connect)$/;

/** A new comment of an agent that only draws. */
export function onlyDraws(comment: StoredComment): boolean {
	// An edit may do anything with what an earlier edit of the same comment added.
	const added = new Set<unknown>();
	return !!comment.edits?.length && !comment.resolved && !comment.replies.length && comment.author !== 'user'
		&& comment.edits.every(edit => {
			const { do: name, as, on, change } = (edit ?? {}) as { do?: unknown; as?: unknown; on?: unknown; change?: unknown };
			if (typeof name === 'string' && ADDS_DRAWING.test(name)) { added.add(as); return true; }
			return on !== undefined && [on].flat().every(target => added.has(target)) || name === 'edit_board' && typeof change === 'string' && change.startsWith('add ');
		});
}

export function dropEdits(file: string, id: string): void {
	const comments = readComments(file);
	if (comments.some(c => c.id === id && c.edits)) { writeComments(file, comments.map(c => c.id === id ? { ...c, edits: undefined } : c)); }
}

export function resolveComment(file: string, id: string, resolved = true): boolean {
	const comments = readComments(file);
	if (!comments.some(c => c.id === id)) {
		return false;
	}
	writeComments(file, comments.map(c => c.id === id ? { ...c, resolved } : c));
	return true;
}

/** Keeps what a person wrote on the canvas and, when there is a question, the answer of the model under it. */
export async function askAboutCanvas(file: string, ask: CanvasAsk, place: { readonly sourceFile?: string; readonly line?: number }, model: { readonly label: string; readonly request: (prompt: string) => Promise<string> } | undefined, changed: () => void): Promise<CanvasAnswer> {
	const { requestId, text, prompt } = ask;
	let id = ask.id;
	if (id) {
		if (!readComments(file).some(c => c.id === id)) { return { requestId, problem: 'That comment is no longer there.' }; }
		if (text) { replyToComment(file, id, { text, author: 'user' }); }
	} else {
		id = addComment(file, { target: ask.target, text, author: 'user', ...place })?.id;
		if (!id) { return { requestId, problem: 'The comment could not be saved.' }; }
	}
	changed();
	if (!prompt) { return { requestId, id }; }
	if (!model) { return { requestId, id, problem: 'Choose a model first. The comment is saved.' }; }
	try {
		const { say, edits } = parseAnswer(await model.request(prompt));
		// An attempt to put the edits right that brings none leaves the first answer standing.
		if (!text && !edits) { return { requestId, id }; }
		if (!text) { dropReply(file, id, model.label); }
		replyToComment(file, id, { text: say, author: model.label, edits: edits ?? null });
		changed();
		return { requestId, id };
	} catch (error) {
		return { requestId, id, problem: error instanceof Error && error.name !== 'AbortError' && error.message ? error.message : 'Stopped.' };
	}
}

/** Open comments in the shape the canvas draws (pins on resources by Terraform address). */
export function canvasComments(comments: readonly StoredComment[], model?: string): CanvasComments {
	const items: CanvasComment[] = comments.filter(c => !c.resolved).map(c => ({
		id: c.id,
		target: c.target,
		text: c.text,
		severity: c.severity,
		author: c.author,
		createdAt: c.createdAt,
		replies: c.replies.length,
		...(c.replies.length ? { lastReply: `${c.replies[c.replies.length - 1].author}: ${c.replies[c.replies.length - 1].text}`, thread: c.replies.slice(-12).map(({ author, text }) => ({ author, text })) } : {}),
		...(c.edits ? { edits: c.edits } : {})
	}));
	return { items, ...(model ? { model } : {}) };
}

/** The Terraform address a graph node is known by, as the agent tools name it. */
export function nodeAddress(node: { readonly kind?: string; readonly resourceType?: string | null; readonly name?: string }): string | undefined {
	if (!node.name) {
		return undefined;
	}
	if (node.kind === 'module') {
		return `module.${node.name}`;
	}
	if (!node.resourceType) {
		return undefined;
	}
	return node.kind === 'data' ? `data.${node.resourceType}.${node.name}` : `${node.resourceType}.${node.name}`;
}
