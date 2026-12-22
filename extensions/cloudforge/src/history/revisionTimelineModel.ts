/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Timeline rows for Restore Center revisions. No VS Code imports, so tests can load it.

import { describeOrigin, revisionTitle, type RevisionSummary } from './revisionModel.ts';
import type { ArchitectureRef } from './revisionService.ts';

export const TIMELINE_REVISION_CONTEXT = 'cloudforge:revision';

/** Revisions that touched one file (added, changed, renamed to or from, or removed), newest first. */
export function revisionsForFile(revisions: readonly RevisionSummary[], fileName: string): readonly RevisionSummary[] {
	const wanted = fileName.toLowerCase();
	return revisions.filter(revision => revision.changes.some(change => change.path.toLowerCase() === wanted || change.from?.toLowerCase() === wanted));
}

/** One Timeline row: what the person sees, and the arguments its click and menu commands receive. */
export function timelineRow(ref: ArchitectureRef, revision: RevisionSummary, fileName?: string): {
	readonly label: string;
	readonly description: string;
	readonly tooltip: string;
	readonly icon: string;
	readonly args: readonly [string, string, string, string | undefined];
} {
	const change = fileName ? revision.changes.find(item => item.path.toLowerCase() === fileName.toLowerCase()) : undefined;
	const lines = change ? `+${change.addedLines} −${change.removedLines}` : '';
	const tags = [revision.name ? 'Snapshot' : '', revision.kind === 'restore' ? 'Restore' : '', revision.kind === 'checkpoint' ? 'Checkpoint' : ''].filter(Boolean);
	return {
		label: revision.name && revision.name !== revision.label ? `${revision.name} — ${revision.label}` : revisionTitle(revision),
		description: [`#${revision.sequence}`, describeOrigin(revision), lines, ...tags].filter(Boolean).join(' · '),
		tooltip: 'Click to see what this revision changed. Restore… plans a restore first; nothing changes until you confirm, and Terraform never runs.',
		icon: revision.kind === 'restore' ? 'history' : revision.kind === 'checkpoint' ? 'shield' : revision.name || revision.kind === 'snapshot' ? 'bookmark' : revision.origin === 'ai' ? 'sparkle' : revision.layoutOnly ? 'layout' : 'git-commit',
		args: [ref.workspaceId, ref.architectureId, revision.id, fileName],
	};
}

/** The revision a Timeline row menu was opened on. The row's click command carries the architecture. */
export function timelineRevisionTarget(item: unknown): { readonly ref: ArchitectureRef; readonly revisionId: string; readonly fileName?: string } | undefined {
	const args = (item as { command?: { arguments?: unknown[] } } | undefined)?.command?.arguments;
	if (!Array.isArray(args)) {
		return undefined;
	}
	const [workspaceId, architectureId, revisionId, fileName] = args;
	if (typeof workspaceId !== 'string' || typeof architectureId !== 'string' || typeof revisionId !== 'string' || !/^[0-9a-f]{32}$/.test(revisionId)) {
		return undefined;
	}
	return { ref: { workspaceId, architectureId }, revisionId, ...(typeof fileName === 'string' ? { fileName } : {}) };
}

/** A row of the canvas session in the Timeline: every step and pin of the open canvas, unsaved. */
export interface SessionTimelineRow {
	readonly id: string;
	readonly label: string;
	readonly at: number;
	readonly description: string;
	readonly tooltip: string;
	readonly icon: string;
	readonly command: 'cloudforge.canvas.jumpToStep' | 'cloudforge.canvas.openSessionPin';
	readonly argument: number | string;
}

export function sessionTimelineRows(session: {
	readonly steps: readonly { readonly index: number; readonly label: string; readonly at: number; readonly state: 'done' | 'current' | 'undone' }[];
	readonly pins: readonly { readonly id: string; readonly label: string; readonly at: number }[];
}): SessionTimelineRow[] {
	const real = session.steps.filter(step => step.index > 0);
	if (!real.length && !session.pins.length) {
		return [];
	}
	const first = Math.min(...real.map(step => step.at).filter(at => at > 0), ...session.pins.map(pin => pin.at), Date.now());
	const rows: SessionTimelineRow[] = [];
	for (const step of session.steps) {
		const start = step.index === 0;
		rows.push({
			id: `session-step-${step.index}`,
			label: step.label,
			at: start ? first - 1 : step.at,
			description: step.state === 'current' ? 'Now · not saved' : step.state === 'undone' ? 'Undone · click to redo' : 'Not saved',
			tooltip: step.state === 'current'
				? 'The canvas now. Steps are kept until the canvas closes; saved history is in the Restore Center.'
				: step.state === 'undone' ? 'Undone. Click to redo up to here.' : 'Click to take the canvas back to right after this step. Ctrl+Z / Ctrl+Y also move one step.',
			icon: step.state === 'current' ? 'circle-filled' : step.state === 'undone' ? 'circle-outline' : start ? 'debug-start' : 'circle-small-filled',
			command: 'cloudforge.canvas.jumpToStep',
			argument: step.index,
		});
	}
	session.pins.forEach((pin, number) => rows.push({
		id: `session-${pin.id}`,
		label: `Pin ${session.pins.length - number}: ${pin.label}`,
		at: pin.at,
		description: 'Pinned · not saved',
		tooltip: 'Click to bring the canvas back to this pin as one new step (Ctrl+Z undoes it).',
		icon: 'pinned',
		command: 'cloudforge.canvas.openSessionPin',
		argument: pin.id,
	}));
	return rows;
}
