/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Comment pins on the design canvas. AI Studio agents (and people) pin comments to Terraform
 * addresses; the host sends the open ones and this turns them into one pin per resource. Pins are
 * presentation only: they are never part of the architecture model or its undo history.
 */
import type { Architecture } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import type { HostCanvasComment, HostCanvasComments } from './webviewBridge.ts';

export interface CommentPinView {
	readonly count: number;
	readonly severity: HostCanvasComment['severity'];
	/** The comment the pin opens: the most severe, then the newest. */
	readonly id: string;
	readonly title: string;
}

const rank: Readonly<Record<HostCanvasComment['severity'], number>> = { info: 0, suggestion: 1, warning: 2, risk: 3 };

function pinView(items: readonly HostCanvasComment[]): CommentPinView {
	const sorted = [...items].sort((a, b) => rank[b.severity] - rank[a.severity] || b.createdAt.localeCompare(a.createdAt));
	const lines = sorted.slice(0, 4).map(item => `${item.author === 'user' ? 'You' : item.author} (${item.severity}): ${item.text}${item.lastReply ? `\n  ↳ ${item.lastReply}` : ''}${item.edits?.length ? '\n  Changes are waiting for you.' : ''}`);
	return { count: items.length, severity: sorted[0].severity, id: sorted[0].id, title: lines.join('\n') + (items.length > 4 ? `\n…and ${items.length - 4} more` : '') + '\nClick to open.' };
}

/** Pins on drawings, whose comments are kept under `canvas:` and the id of the drawing. */
export function drawingPins(comments: HostCanvasComments | null | undefined): ReadonlyMap<string, CommentPinView> {
	const found = new Map<string, HostCanvasComment[]>();
	for (const item of comments?.items ?? []) { if (item.target.startsWith('canvas:')) { const id = item.target.slice(7); found.set(id, [...(found.get(id) ?? []), item]); } }
	return new Map([...found].map(([id, items]) => [id, pinView(items)]));
}

export function commentPinViews(architecture: Architecture, comments: HostCanvasComments | null | undefined): ReadonlyMap<string, CommentPinView> {
	const out = new Map<string, CommentPinView>();
	if (!comments?.items.length) {
		return out;
	}
	const byTarget = new Map<string, HostCanvasComment[]>();
	for (const item of comments.items) {
		byTarget.set(item.target, [...(byTarget.get(item.target) ?? []), item]);
	}
	for (const resource of architecture.resources) {
		const items = byTarget.get(resourceIdentity(resource));
		if (!items?.length) {
			continue;
		}
		out.set(resource.id, pinView(items));
	}
	return out;
}
