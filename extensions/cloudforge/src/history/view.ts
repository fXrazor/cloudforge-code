/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Timeline for the open architecture: small saves are separate steps, a large
// change is one step. Click a step to return to it. The Rust sidecar still
// holds the file copies. Removed files are kept beside the extension so the
// revert can be undone.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
	commands,
	EventEmitter,
	l10n,
	ThemeIcon,
	TimelineItem,
	Uri,
	window,
	workspace,
	type Event,
	type ExtensionContext,
	type Memento,
	type Timeline,
	type TimelineProvider,
	type WorkspaceTimelineProvider
} from 'vscode';
import type { RecoverySnapshot } from '../project/architectureWorkflows';
import { fileBelongsToArchitecture, historyFileName, revertTargetFromTimelineItem } from './timeline';
import {
	buildHistorySteps,
	historyCompareTarget,
	historyStepChanges,
	keepOperations,
	historyPanelRows,
	parseHistoryOperations,
	planJump,
	planUndoOne,
	renameHistoryOperations,
	snapshotsSince,
	stepsForFile,
	type HistoryCompareTarget,
	type HistoryFileChange,
	type HistoryOperation,
	type HistoryPanelRow,
	type HistoryStep,
	type RevertPlan
} from './steps';

const OPERATIONS_KEY = 'cloudforge.historyOperations';

export interface ForgeHistoryScope {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly architectureName: string;
}

export interface ForgeHistory {
	recordOperation(input: { readonly architectureName: string; readonly label: string; readonly createdFiles: readonly string[]; readonly snapshotIds: readonly string[] }): Promise<void>;
	/** Group a multi-file save into one step when the service snapshotted more than one file. */
	recordSave(input: { readonly architectureName: string; readonly startedAt: number; readonly fileNames: readonly string[] }): Promise<void>;
	/** Keep saved steps when the architecture folder is renamed. */
	renameArchitecture(from: string, to: string): Promise<void>;
	/** Timeline steps for one architecture. A file name keeps only the steps that touch that file. */
	rowsFor(workspaceId: string, architectureId: string, snapshots: readonly RecoverySnapshot[], fileName?: string, architectureName?: string): readonly HistoryPanelRow[];
	/** Saved copy for one file on one step. No step means open the current file. */
	compareTarget(architectureName: string, snapshots: readonly RecoverySnapshot[], stepId: string | undefined, fileName: string): HistoryCompareTarget;
	/** Every file one step changed, as before/after snapshot ids. */
	changesFor(architectureName: string, snapshots: readonly RecoverySnapshot[], stepId: string): readonly HistoryFileChange[] | undefined;
	/** The service recorded a step outside this module (an editor save). Re-read and redraw. */
	changed(): void;
	/** Fires whenever a step is recorded, grouped, renamed or reverted. */
	readonly onDidChange: Event<void>;
}

export function activateForgeHistory(context: ExtensionContext, options: {
	readonly getScope: () => ForgeHistoryScope | undefined;
	readonly onDidChangeScope: (listener: () => void) => { dispose(): void };
	readonly listSnapshots: (workspaceId: string, architectureId: string) => Promise<readonly RecoverySnapshot[] | undefined>;
	readonly restoreSnapshot: (snapshotId: string) => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
	readonly deleteCreatedFile: (fileName: string) => Promise<{ readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly message: string }>;
	readonly writeFileBack: (fileName: string, bytes: Uint8Array) => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
	readonly blockReason: () => string | undefined;
	readonly onChanged: () => Promise<void>;
	/** Architecture that owns a Terraform file, including one that is not the open canvas. */
	readonly findArchitecture?: (filePath: string) => ForgeHistoryScope | undefined;
}): ForgeHistory {
	const filesChanged = new EventEmitter<Uri | undefined>();
	const workspaceChanged = new EventEmitter<void>();
	const historyChanged = new EventEmitter<void>();
	context.subscriptions.push(filesChanged, workspaceChanged, historyChanged);
	const state: Memento = context.workspaceState;
	let cache: { readonly key: string; readonly at: number; readonly snapshots: readonly RecoverySnapshot[] } | undefined;
	let sequence = 0;

	function operations(): readonly HistoryOperation[] {
		return parseHistoryOperations(state.get(OPERATIONS_KEY));
	}

	function publish(): void {
		cache = undefined;
		filesChanged.fire(undefined);
		workspaceChanged.fire();
		historyChanged.fire();
	}

	async function snapshotsFor(scope: ForgeHistoryScope): Promise<readonly RecoverySnapshot[]> {
		const key = `${scope.workspaceId}\n${scope.architectureId}`;
		const now = Date.now();
		if (cache && cache.key === key && now - cache.at < 2_000) {
			return cache.snapshots;
		}
		const listed = await options.listSnapshots(scope.workspaceId, scope.architectureId);
		const snapshots = listed ?? [];
		cache = { key, at: now, snapshots };
		return snapshots;
	}

	async function remember(operation: HistoryOperation): Promise<void> {
		const next = keepOperations([operation, ...operations()]);
		await state.update(OPERATIONS_KEY, next);
		publish();
	}

	const history: ForgeHistory = {
		onDidChange: historyChanged.event,
		changed: () => publish(),
		async recordOperation(input) {
			sequence += 1;
			await remember({
				id: `op-${Date.now().toString(16)}-${sequence}`,
				architectureName: input.architectureName,
				at: Date.now(),
				label: input.label,
				createdFiles: input.createdFiles,
				snapshotIds: input.snapshotIds,
			});
		},
		async recordSave(input) {
			if (input.fileNames.length < 2) {
				publish();
				return;
			}
			const scope = options.getScope();
			if (!scope || scope.architectureName !== input.architectureName) {
				return;
			}
			const snapshots = await snapshotsFor(scope);
			const snapshotIds = snapshotsSince(snapshots, input.startedAt, input.fileNames);
			if (snapshotIds.length === 0) {
				publish();
				return;
			}
			await history.recordOperation({
				architectureName: input.architectureName,
				label: `Saved ${input.fileNames.length} files`,
				createdFiles: [],
				snapshotIds,
			});
		},
		async renameArchitecture(from, to) {
			const current = operations();
			const next = renameHistoryOperations(current, from, to);
			if (next === current) {
				return;
			}
			await state.update(OPERATIONS_KEY, next);
			publish();
		},
		rowsFor(workspaceId, architectureId, snapshots, fileName, architectureName) {
			const scope = options.getScope();
			const name = architectureName
				?? (scope && scope.workspaceId === workspaceId && scope.architectureId === architectureId ? scope.architectureName : '');
			const steps = buildHistorySteps(snapshots, name ? operations() : [], name);
			const visible = fileName ? stepsForFile(steps, snapshots, fileName) : steps;
			return historyPanelRows(visible, snapshots);
		},
		compareTarget(architectureName, snapshots, stepId, fileName) {
			const steps = buildHistorySteps(snapshots, operations(), architectureName);
			return historyCompareTarget(steps, snapshots, stepId, fileName);
		},
		changesFor(architectureName, snapshots, stepId) {
			return historyStepChanges(buildHistorySteps(snapshots, operations(), architectureName), snapshots, stepId);
		},
	};

	function toItem(step: HistoryStep, architectureId?: string, architectureName?: string): TimelineItem {
		const item = new TimelineItem(step.label, step.at);
		item.id = step.id;
		item.description = step.detail;
		item.tooltip = l10n.t('Undo only this step. Other steps stay. This writes the saved files back and does not run Terraform.');
		item.iconPath = new ThemeIcon(step.kind === 'operation' ? 'layers' : 'edit');
		item.contextValue = step.kind === 'operation' ? 'cloudforge:historyOperation' : 'cloudforge:history';
		item.command = {
			command: 'cloudforge.history.jumpToStep',
			title: l10n.t('Undo this step'),
			arguments: [step.id, architectureId, architectureName],
		};
		return item;
	}

	async function stepsFor(scope: ForgeHistoryScope, fileName: string | undefined): Promise<readonly HistoryStep[]> {
		const snapshots = await snapshotsFor(scope);
		const steps = buildHistorySteps(snapshots, operations(), scope.architectureName);
		return fileName ? stepsForFile(steps, snapshots, fileName) : steps;
	}

	const fileProvider: TimelineProvider = {
		onDidChangeTimeline: filesChanged.event,
		async provideTimeline(uri): Promise<Timeline | undefined> {
			const fileName = historyFileName(uri.fsPath);
			const open = options.getScope();
			const located = options.findArchitecture?.(uri.fsPath)
				?? (open && fileName && fileBelongsToArchitecture(uri.fsPath, open.architectureName) ? open : undefined);
			if (!fileName || !located) {
				return undefined;
			}
			const items = (await stepsFor(located, fileName)).map(step => toItem(step, located.architectureId, located.architectureName));
			return items.length ? { items } : undefined;
		},
	};

	const workspaceProvider: WorkspaceTimelineProvider = {
		onDidChangeWorkspaceTimeline: workspaceChanged.event,
		async provideWorkspaceTimeline(): Promise<Timeline> {
			const scope = options.getScope();
			if (!scope) {
				return { items: [] };
			}
			const now = Date.now();
			const current = new TimelineItem(l10n.t('Current'), now);
			current.id = 'current';
			current.description = scope.architectureName;
			current.tooltip = l10n.t('You are here. These are the current saved files. There is nothing to undo.');
			current.iconPath = new ThemeIcon('check');
			current.contextValue = 'cloudforge:historyCurrent';
			const items = [current, ...(await stepsFor(scope, undefined)).map(step => toItem(step, scope.architectureId, scope.architectureName))];
			return { items };
		},
	};

	async function runPlan(plan: RevertPlan, label: string): Promise<void> {
		if (plan.restores.length === 0 && plan.deletes.length === 0) {
			void window.showInformationMessage(l10n.t('{0} is already the latest step.', label));
			return;
		}
		const blocked = options.blockReason();
		if (blocked) {
			void window.showWarningMessage(blocked);
			return;
		}
		const removes = plan.deletes.length ? l10n.t('Removes {0}.', plan.deletes.join(', ')) : '';
		const restores = plan.restores.length ? l10n.t('Restores {0} saved file {1}.', plan.restores.length, plan.restores.length === 1 ? 'copy' : 'copies') : '';
		const proceed = l10n.t('Revert');
		const choice = await window.showWarningMessage(
			l10n.t('Put this architecture back to "{0}"?', label),
			{ modal: true, detail: [restores, removes, l10n.t('Files the service restores are kept in history. Files this removes are kept so you can undo the revert from this row.')].filter(Boolean).join(' ') },
			proceed
		);
		if (choice !== proceed) {
			return;
		}
		const blockedAgain = options.blockReason();
		if (blockedAgain) {
			void window.showWarningMessage(blockedAgain);
			return;
		}
		const kept: { fileName: string; bytes: Uint8Array }[] = [];
		for (const fileName of plan.deletes) {
			const removed = await options.deleteCreatedFile(fileName);
			if (!removed.ok) {
				void window.showErrorMessage(removed.message);
				return;
			}
			if (removed.bytes.byteLength > 0) {
				kept.push({ fileName, bytes: removed.bytes });
			}
		}
		for (const snapshotId of plan.restores) {
			const restored = await options.restoreSnapshot(snapshotId);
			if (!restored.ok) {
				void window.showErrorMessage(restored.message);
				return;
			}
		}
		if (kept.length) {
			const id = `trash-${Date.now().toString(16)}`;
			const folder = join(context.globalStorageUri.fsPath, 'history-trash', id);
			await mkdir(folder, { recursive: true });
			for (const file of kept) {
				await writeFile(join(folder, file.fileName), file.bytes);
			}
			await remember({
				id,
				architectureName: options.getScope()?.architectureName ?? '',
				at: Date.now(),
				label: l10n.t('Reverted to {0}', label),
				createdFiles: [],
				snapshotIds: [],
			});
			await state.update(`cloudforge.historyTrash.${id}`, kept.map(file => file.fileName));
		}
		await options.onChanged();
		publish();
		void window.showInformationMessage(l10n.t('Reverted to {0}.', label));
	}

	async function jump(targetId: string | undefined, mode: 'jump' | 'one', architectureId?: string, architectureName?: string): Promise<void> {
		const scope = options.getScope();
		if (!scope || !targetId || targetId === 'current') {
			return;
		}
		if (architectureId && architectureId !== scope.architectureId) {
			void window.showInformationMessage(l10n.t('Open {0} to restore this step. This graph stays on that architecture.', architectureName || l10n.t('that architecture')));
			return;
		}
		const snapshots = await snapshotsFor(scope);
		const steps = buildHistorySteps(snapshots, operations(), scope.architectureName);
		const target = steps.find(step => step.id === targetId);
		const plan = mode === 'one' ? planUndoOne(steps, snapshots, targetId) : planJump(steps, snapshots, targetId);
		if (!target || !plan) {
			void window.showInformationMessage(l10n.t('That history step is no longer available.'));
			return;
		}
		if (mode === 'one' && target.id.startsWith('trash-')) {
			await undoTrash(target);
			return;
		}
		await runPlan(plan, target.label);
	}

	async function undoTrash(step: HistoryStep): Promise<void> {
		const names = state.get<readonly string[]>(`cloudforge.historyTrash.${step.id}`) ?? [];
		const folder = join(context.globalStorageUri.fsPath, 'history-trash', step.id);
		const proceed = l10n.t('Restore files');
		const choice = await window.showWarningMessage(
			l10n.t('Put back the files removed by "{0}"?', step.label),
			{ modal: true, detail: names.join(', ') },
			proceed
		);
		if (choice !== proceed) {
			return;
		}
		for (const name of names) {
			const bytes = await readFile(join(folder, name));
			const written = await options.writeFileBack(name, bytes);
			if (!written.ok) {
				void window.showErrorMessage(written.message);
				return;
			}
		}
		await options.onChanged();
		publish();
	}

	context.subscriptions.push(
		options.onDidChangeScope(() => publish()),
		workspace.registerTimelineProvider('cloudforge.architectureFiles', 'CloudForge', ['file'], fileProvider),
		workspace.registerWorkspaceTimelineProvider('cloudforge.architecture', 'CloudForge', workspaceProvider),
		commands.registerCommand('cloudforge.history.jumpToStep', (targetId?: unknown, architectureId?: unknown, architectureName?: unknown) => jump(
			typeof targetId === 'string' ? targetId : undefined,
			'one',
			typeof architectureId === 'string' ? architectureId : undefined,
			typeof architectureName === 'string' ? architectureName : undefined,
		)),
		commands.registerCommand('cloudforge.history.revertStep', (item?: unknown) => {
			const target = revertTargetFromTimelineItem(item);
			return jump(target.id, 'one', target.architectureId, target.architectureName);
		}),
	);

	return history;
}
