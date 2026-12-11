/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// VS Code Timeline over Restore Center revisions (Stage 17), so the Timeline, the History
// Explorer, the Studio History tab and the revision graph all read one history.

import { EventEmitter, l10n, ThemeIcon, TimelineItem, workspace, type Disposable, type Timeline, type Uri } from 'vscode';
import type { RevisionSummary } from './revisionModel.ts';
import type { ArchitectureRef, RevisionService } from './revisionService.ts';
import { revisionsForFile, sessionTimelineRows, timelineRow, TIMELINE_REVISION_CONTEXT } from './revisionTimelineModel.ts';

export { timelineRevisionTarget } from './revisionTimelineModel.ts';

export function registerRevisionTimeline(service: RevisionService, options: {
	/** The architecture a Terraform file belongs to, or undefined to leave it to other providers. */
	readonly architectureOf: (uri: Uri) => ArchitectureRef | undefined;
	/** The open architecture, for the workspace Timeline. */
	readonly openArchitecture: () => ArchitectureRef | undefined;
}): { readonly refresh: () => void } & Disposable {
	const filesChanged = new EventEmitter<Uri | undefined>();
	const workspaceChanged = new EventEmitter<void>();

	function toItem(ref: ArchitectureRef, revision: RevisionSummary, fileName?: string): TimelineItem {
		const row = timelineRow(ref, revision, fileName);
		const item = new TimelineItem(row.label, revision.createdMs);
		item.id = revision.id;
		item.description = row.description;
		item.tooltip = row.tooltip;
		item.iconPath = new ThemeIcon(row.icon);
		item.contextValue = TIMELINE_REVISION_CONTEXT;
		item.command = fileName
			? { command: 'cloudforge.restoreCenter.diffRevisionChange', title: l10n.t('Open Changes'), arguments: [...row.args] }
			: { command: 'cloudforge.restoreCenter.openChangesFor', title: l10n.t('Open Changes'), arguments: [...row.args] };
		return item;
	}

	const disposables: Disposable[] = [
		filesChanged,
		workspaceChanged,
		workspace.registerTimelineProvider('cloudforge.architectureFiles', 'CloudForge', ['file'], {
			onDidChangeTimeline: filesChanged.event,
			async provideTimeline(uri): Promise<Timeline | undefined> {
				const ref = options.architectureOf(uri);
				const fileName = uri.path.split('/').pop();
				if (!ref || !fileName) {
					return undefined;
				}
				const result = await service.history(ref);
				if (!result.ok) {
					return undefined;
				}
				const items = revisionsForFile(result.value.revisions, fileName).map(revision => toItem(ref, revision, fileName));
				return items.length ? { items } : undefined;
			},
		}),
		workspace.registerWorkspaceTimelineProvider('cloudforge.architecture', 'CloudForge', {
			onDidChangeWorkspaceTimeline: workspaceChanged.event,
			async provideWorkspaceTimeline(): Promise<Timeline> {
				const ref = options.openArchitecture();
				if (!ref) {
					return { items: [] };
				}
				const result = await service.history(ref);
				return { items: result.ok ? result.value.revisions.map(revision => toItem(ref, revision)) : [] };
			},
		}),
	];
	return {
		refresh: () => {
			filesChanged.fire(undefined);
			workspaceChanged.fire();
		},
		dispose: () => disposables.forEach(item => item.dispose()),
	};
}

/**
 * A second Timeline source while the canvas is focused: this session's canvas steps and pins, so
 * the step list is one click away even with the Studio History tab closed. Clicking a row moves
 * the canvas there (undo/redo); nothing is saved.
 */
export function registerSessionTimeline(source: () => { readonly steps: readonly { readonly index: number; readonly label: string; readonly at: number; readonly state: 'done' | 'current' | 'undone' }[]; readonly pins: readonly { readonly id: string; readonly label: string; readonly at: number }[] } | undefined): { readonly refresh: () => void } & Disposable {
	const changed = new EventEmitter<void>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const registration = workspace.registerWorkspaceTimelineProvider('cloudforge.canvasSession', l10n.t('Canvas steps (this session)'), {
		onDidChangeWorkspaceTimeline: changed.event,
		async provideWorkspaceTimeline(): Promise<Timeline> {
			const session = source();
			return {
				items: session ? sessionTimelineRows(session).map(row => {
					const item = new TimelineItem(row.label, row.at);
					item.id = row.id;
					item.description = row.description;
					item.tooltip = row.tooltip;
					item.iconPath = new ThemeIcon(row.icon);
					item.command = { command: row.command, title: row.label, arguments: [row.argument] };
					return item;
				}) : [],
			};
		},
	});
	return {
		refresh: () => {
			// Dragging reports many steps; the Timeline refreshes once things settle.
			if (timer) { clearTimeout(timer); }
			timer = setTimeout(() => changed.fire(), 300);
		},
		dispose: () => { if (timer) { clearTimeout(timer); } registration.dispose(); changed.dispose(); },
	};
}
