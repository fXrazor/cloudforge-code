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

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { CanvasComment, CanvasComments, CanvasCommentSeverity } from '../canvas/protocol.ts';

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
}

const SEVERITIES: readonly CanvasCommentSeverity[] = ['info', 'suggestion', 'warning', 'risk'];
const MAX_TEXT = 2000;
export const COMMENT_ID = /^c[a-z0-9]{1,40}$/;

export function commentsFileFor(dataRoot: string, architectureId: string): string {
	return path.join(dataRoot, 'comments', `${architectureId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
}

function valid(value: unknown): value is StoredComment {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const v = value as Record<string, unknown>;
	return typeof v.id === 'string' && COMMENT_ID.test(v.id) && typeof v.target === 'string' && typeof v.text === 'string' && typeof v.author === 'string' && Array.isArray(v.replies);
}

export function readComments(file: string): StoredComment[] {
	if (!existsSync(file)) {
		return [];
	}
	try {
		const parsed = JSON.parse(readFileSync(file, 'utf8')) as { comments?: unknown };
		return Array.isArray(parsed.comments) ? parsed.comments.filter(valid).map(c => ({ ...c, severity: SEVERITIES.includes(c.severity) ? c.severity : 'info' })) : [];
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

export function replyToComment(file: string, id: string, input: { text: string; author: string }): boolean {
	const text = input.text.trim().slice(0, MAX_TEXT);
	const comments = readComments(file);
	if (!text || !comments.some(c => c.id === id)) {
		return false;
	}
	writeComments(file, comments.map(c => c.id === id ? { ...c, replies: [...c.replies, { author: input.author, text, createdAt: new Date().toISOString() }] } : c));
	return true;
}

export function resolveComment(file: string, id: string, resolved = true): boolean {
	const comments = readComments(file);
	if (!comments.some(c => c.id === id)) {
		return false;
	}
	writeComments(file, comments.map(c => c.id === id ? { ...c, resolved } : c));
	return true;
}

/** Open comments in the shape the canvas draws (pins on resources by Terraform address). */
export function canvasComments(comments: readonly StoredComment[]): CanvasComments {
	const items: CanvasComment[] = comments.filter(c => !c.resolved).map(c => ({
		id: c.id,
		target: c.target,
		text: c.text,
		severity: c.severity,
		author: c.author,
		createdAt: c.createdAt,
		replies: c.replies.length,
		...(c.replies.length ? { lastReply: `${c.replies[c.replies.length - 1].author}: ${c.replies[c.replies.length - 1].text}` } : {})
	}));
	return { items };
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
