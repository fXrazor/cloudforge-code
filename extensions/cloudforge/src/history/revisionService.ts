/*---------------------------------------------------------------------------------------------
 *  Restore Center client: typed calls to the service (Stage 17) and the change recorder.
 *  The service owns history, integrity and restore execution. This file only asks.
 *--------------------------------------------------------------------------------------------*/

import {
	parseArchitectureHistory,
	parseCleanupOutcome,
	parseCleanupPlan,
	parseHistoryHealth,
	type HistoryHealth,
	parseRestorePlan,
	parseRevisionComparison,
	parseRevisionDetail,
	parseRevisionSummary,
	PLAIN_LAYOUT_LABEL,
	withKnownParents,
	type ArchitectureHistory,
	type CleanupChoice,
	type CleanupOutcome,
	type CleanupPlan,
	type RestorePlan,
	type RestoreScope,
	type RevisionComparison,
	type RevisionDetail,
	type RevisionOrigin,
	type RevisionSummary,
	type Subsystem,
} from './revisionModel.ts';
import { describeLayoutChange, type LayoutWords } from './revisionDetails.ts';

export type ServiceCall = <T>(method: string, params: Record<string, unknown>) => Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string; readonly message?: string } }>;

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string; readonly message: string };

export interface ArchitectureRef {
	readonly workspaceId: string;
	readonly architectureId: string;
}

export interface RecordIntent {
	readonly label?: string;
	readonly description?: string;
	readonly origin: RevisionOrigin;
	readonly operation: string;
	readonly kind?: 'revision' | 'checkpoint' | 'snapshot';
	readonly name?: string;
	readonly txId?: string;
	readonly authoring?: 'generated' | 'manual' | 'unknown';
	readonly agent?: { readonly source: string; readonly task?: string; readonly outcome?: string };
	readonly subsystems?: readonly Subsystem[];
}

const MESSAGES: Record<string, string> = {
	STALE_SOURCE: 'The architecture changed since this was planned. Review the restore again.',
	RECOVERY_REQUIRED: 'A restore was interrupted. Roll it back or finish it first.',
	RESTORE_BLOCKED: 'This restore has conflicts that must be resolved first.',
	RESTORE_ROLLED_BACK: 'The restore could not finish, so every file it changed was put back.',
	HISTORY_BUSY: 'Another CloudForge window is updating this history. Try again in a moment.',
	SCOPE_DENIED: 'Open this architecture before restoring it.',
	INVALID_STATE: 'That revision is no longer available, or the plan expired. Refresh and try again.',
	WORKSPACE_UNAVAILABLE: 'CloudForge could not read or write this architecture’s history.',
	SERVICE_UNAVAILABLE: 'The CloudForge service is not running.',
};

function fail<T>(code: string, message?: string): Result<T> {
	return { ok: false, code, message: message ?? MESSAGES[code] ?? 'The Restore Center request failed.' };
}

export class RevisionService {
	private readonly call: ServiceCall;
	private readonly maxRevisions: () => number;
	/** Words for layout changes that were recorded without any, by revision id; undefined when they cannot be read. */
	private readonly layoutWords = new Map<string, LayoutWords | undefined>();
	private describing: Promise<boolean> | undefined;

	constructor(call: ServiceCall, maxRevisions: () => number) {
		this.call = call;
		this.maxRevisions = maxRevisions;
	}

	get revisionRetentionLimit(): number {
		return this.maxRevisions();
	}

	private async request<T>(method: string, params: Record<string, unknown>, parse: (value: unknown) => T | undefined): Promise<Result<T>> {
		const result = await this.call<unknown>(method, params);
		if (!result.ok) {
			return fail(result.error.code, MESSAGES[result.error.code] ?? result.error.message);
		}
		const parsed = parse(result.value);
		return parsed === undefined ? fail('SERVICE_ERROR', 'CloudForge received an unexpected history reply.') : { ok: true, value: parsed };
	}

	history(ref: ArchitectureRef, limit = 400, beforeSequence?: number): Promise<Result<ArchitectureHistory>> {
		return this.request('getArchitectureHistory', { ...idsOf(ref), limit, ...(beforeSequence !== undefined ? { beforeSequence } : {}) }, value => {
			const history = parseArchitectureHistory(value);
			return history && { ...history, revisions: withKnownParents(history.revisions, !history.truncated).map(revision => this.withLayoutWords(revision)) };
		});
	}

	private withLayoutWords(revision: RevisionSummary): RevisionSummary {
		const words = revision.layoutOnly && revision.label === PLAIN_LAYOUT_LABEL ? this.layoutWords.get(revision.id) : undefined;
		return words ? { ...revision, label: words.label, ...(words.description && !revision.description ? { description: words.description } : {}) } : revision;
	}

	/**
	 * Works out what the layout changes that only say "Changed the canvas layout" did, from the canvases
	 * stored with them. Up to `limit` a call, newest first; true when there are new words to show, so
	 * the caller reads the history again and asks for the next ones.
	 */
	describeLayouts(ref: ArchitectureRef, revisions: readonly RevisionSummary[], limit = 40): Promise<boolean> {
		return this.describing ??= this.readLayoutWords(ref, revisions, limit).finally(() => { this.describing = undefined; });
	}

	private async readLayoutWords(ref: ArchitectureRef, revisions: readonly RevisionSummary[], limit: number): Promise<boolean> {
		const wanted = revisions.filter(item => item.layoutOnly && item.label === PLAIN_LAYOUT_LABEL && !!item.parentId && !this.layoutWords.has(item.id)).slice(0, limit);
		let found = false;
		// In a run of layout changes the older canvas of one is the newer canvas of the next.
		let last: { readonly id: string; readonly document: string | undefined } | undefined;
		const canvas = async (id: string) => {
			if (last?.id !== id) {
				const read = await this.readCanvas(ref, id);
				last = { id, document: read.ok ? read.value ?? undefined : undefined };
			}
			return last.document;
		};
		for (const revision of wanted) {
			const after = await canvas(revision.id);
			const before = await canvas(revision.parentId!);
			const words = after && before ? describeLayoutChange(before, after) : undefined;
			this.layoutWords.set(revision.id, words);
			found ||= !!words;
		}
		return found;
	}

	revision(ref: ArchitectureRef, revisionId: string): Promise<Result<RevisionDetail>> {
		return this.request('getHistoryRevision', { ...idsOf(ref), revisionId }, parseRevisionDetail);
	}

	readFile(ref: ArchitectureRef, revisionId: string, fileName: string): Promise<Result<string>> {
		return this.request('readHistoryFile', { ...idsOf(ref), revisionId, fileName }, value => {
			const record = value as { contents?: unknown };
			return typeof record?.contents === 'string' ? record.contents : undefined;
		});
	}

	readCanvas(ref: ArchitectureRef, revisionId: string): Promise<Result<string | null>> {
		return this.request('readHistoryCanvas', { ...idsOf(ref), revisionId }, value => {
			const record = value as { document?: unknown };
			return typeof record?.document === 'string' ? record.document : record?.document === null ? null : undefined;
		});
	}

	/** Checks every stored copy; rewrites damaged ones whose bytes are still in the folder. */
	verify(ref: ArchitectureRef): Promise<Result<HistoryHealth>> {
		return this.request('verifyArchitectureHistory', { ...idsOf(ref) }, parseHistoryHealth);
	}

	/** What a clean-up would remove. Removes nothing. */
	planCleanup(ref: ArchitectureRef, choice: { readonly what: readonly CleanupChoice[]; readonly beforeMs?: number } | { readonly revisionIds: readonly string[] }): Promise<Result<CleanupPlan>> {
		// `daily` keeps the last revision of each day as this computer's clock counts days.
		const params = 'what' in choice ? { ...choice, utcOffsetMinutes: -new Date().getTimezoneOffset() } : choice;
		return this.request('planHistoryCleanup', { ...idsOf(ref), ...params }, parseCleanupPlan);
	}

	/** Removes what a plan listed, for good. */
	async applyCleanup(ref: ArchitectureRef, cleanupToken: string): Promise<Result<CleanupOutcome>> {
		const result = await this.request('applyHistoryCleanup', { ...idsOf(ref), cleanupToken }, parseCleanupOutcome);
		return !result.ok && result.code === 'STALE_SOURCE' ? fail(result.code, 'The history changed since this was planned. Check the clean-up again.') : result;
	}

	compare(ref: ArchitectureRef, from: string, to: string): Promise<Result<RevisionComparison>> {
		return this.request('compareHistoryRevisions', { ...idsOf(ref), from, to }, parseRevisionComparison);
	}

	record(ref: ArchitectureRef, intent: RecordIntent, canvas: string | undefined): Promise<Result<{ readonly recorded: boolean; readonly revision: RevisionSummary }>> {
		const params: Record<string, unknown> = {
			...idsOf(ref),
			origin: intent.origin,
			operation: intent.operation,
			kind: intent.kind ?? 'revision',
			authoring: intent.authoring ?? 'unknown',
			maxRevisions: this.maxRevisions(),
		};
		if (intent.label) { params.label = intent.label.slice(0, 160); }
		if (intent.description) { params.description = intent.description.slice(0, 600); }
		if (intent.name) { params.name = intent.name.slice(0, 80); }
		if (intent.txId) { params.txId = intent.txId.slice(0, 64); }
		if (intent.agent) { params.agent = intent.agent; }
		if (intent.subsystems?.length) { params.subsystems = intent.subsystems; }
		if (canvas) { params.canvas = canvas; }
		return this.request('recordHistoryRevision', params, value => {
			const record = value as { recorded?: unknown; revision?: unknown };
			const revision = parseRevisionSummary(record?.revision);
			return revision ? { recorded: record.recorded === true, revision } : undefined;
		});
	}

	name(ref: ArchitectureRef, revisionId: string, name: string | null): Promise<Result<RevisionSummary>> {
		return this.request('nameHistoryRevision', { ...idsOf(ref), revisionId, name }, value => parseRevisionSummary((value as { revision?: unknown })?.revision));
	}

	plan(ref: ArchitectureRef, revisionId: string, scope: RestoreScope, files: readonly string[], expectedHeadRevisionId: string | undefined): Promise<Result<RestorePlan>> {
		return this.request('planHistoryRestore', {
			...idsOf(ref),
			revisionId,
			scope,
			...(scope === 'files' ? { files } : {}),
			...(expectedHeadRevisionId ? { expectedHeadRevisionId } : {}),
		}, parseRestorePlan);
	}

	apply(ref: ArchitectureRef, planToken: string, currentCanvas: string | undefined): Promise<Result<{ readonly checkpointRevisionId: string; readonly revision: RevisionSummary; readonly canvasDocument?: string }>> {
		return this.request('applyHistoryRestore', {
			...idsOf(ref),
			planToken,
			maxRevisions: this.maxRevisions(),
			...(currentCanvas ? { currentCanvas } : {}),
		}, value => {
			const record = value as { checkpointRevisionId?: unknown; revision?: unknown; canvasDocument?: unknown };
			const revision = parseRevisionSummary(record?.revision);
			if (!revision || typeof record.checkpointRevisionId !== 'string') {
				return undefined;
			}
			return { checkpointRevisionId: record.checkpointRevisionId, revision, ...(typeof record.canvasDocument === 'string' ? { canvasDocument: record.canvasDocument } : {}) };
		});
	}

	recover(ref: ArchitectureRef, mode: 'rollback' | 'complete'): Promise<Result<RevisionSummary>> {
		return this.request('recoverHistoryRestore', { ...idsOf(ref), mode, maxRevisions: this.maxRevisions() }, value => parseRevisionSummary((value as { revision?: unknown })?.revision));
	}
}

/** Higher wins when two intents arrive for the same write (a template label beats "saved"). */
const PRIORITY: Record<RevisionOrigin, number> = { external: 0, system: 1, user: 2, restore: 3, import: 4, ai: 5 };

interface Pending {
	readonly ref: ArchitectureRef;
	intent: RecordIntent;
	timer: ReturnType<typeof setTimeout> | undefined;
	/** When the first change of this pending revision was noted; caps how long auto saves wait. */
	readonly since: number;
	/** Files saved from the code editor in this revision, for the label. */
	readonly codeFiles: Set<string>;
	/**
	 * A template import or canvas-made write waits until this time for the canvas layout that goes with it.
	 * A later write (the service save that follows an import) must not cut that wait short, or the revision
	 * stores the canvas from before the import and restoring it loses every new resource's place.
	 */
	layoutDue?: number;
}

export interface RecorderOptions {
	readonly writeDelayMs: number;
	readonly layoutDelayMs: number;
	/** Auto saves (VS Code auto save, Studio Auto mode) wait for this much quiet, so a typing session is one revision. */
	readonly autoDelayMs?: number;
	/** An auto-save session is recorded at the latest this long after its first change. */
	readonly autoMaxWaitMs?: number;
	readonly recordLayout: () => boolean;
	/** Canvas-made writes wait this long after the last layout change, so their revision has the final positions. */
	readonly canvasSettleMs?: number;
	/** A template import waits at most this long for the canvas to place its resources. */
	readonly importWaitMs?: number;
	readonly onError?: (message: string) => void;
}

/**
 * Collects the reasons for changes and records one revision per finished operation.
 * - A write notes an intent; a short pause lets a follow-up (a template label, more files of the
 *   same save) join the same revision instead of making several.
 * - Canvas layout changes wait for the person to stop moving things, so dragging a resource
 *   across the canvas is one revision, not hundreds.
 * The service ignores a record when nothing changed, so a spare call costs nothing.
 */
export class ChangeRecorder {
	private readonly pending = new Map<string, Pending>();
	private readonly inFlight = new Map<string, Promise<RevisionSummary | undefined>>();
	private readonly canvas = new Map<string, string>();
	/** The canvas history already has, to say what a layout change did and to leave out what is no change. */
	private readonly recorded = new Map<string, string>();
	private readonly listeners = new Set<(ref: ArchitectureRef, revision: RevisionSummary) => void>();
	private readonly pendingListeners = new Set<(ref: ArchitectureRef) => void>();
	private readonly autoUntil = new Map<string, number>();
	private enabled = true;

	private readonly service: RevisionService;
	private readonly options: RecorderOptions;

	constructor(service: RevisionService, options: RecorderOptions) {
		this.service = service;
		this.options = options;
	}

	onDidRecord(listener: (ref: ArchitectureRef, revision: RevisionSummary) => void): { dispose(): void } {
		this.listeners.add(listener);
		return { dispose: () => this.listeners.delete(listener) };
	}

	/** Fires when an architecture gains or loses a revision waiting to be recorded. */
	onDidChangePending(listener: (ref: ArchitectureRef) => void): { dispose(): void } {
		this.pendingListeners.add(listener);
		return { dispose: () => this.pendingListeners.delete(listener) };
	}

	/** True while saved changes of this architecture wait to become a revision. */
	isPending(ref: ArchitectureRef): boolean {
		return this.pending.has(key(ref)) || this.inFlight.has(key(ref));
	}

	/**
	 * The next writes of this architecture come from auto save. They join one revision that is
	 * recorded after a quiet period instead of one revision per keystroke pause.
	 */
	markAuto(ref: ArchitectureRef, now = Date.now()): void {
		this.autoUntil.set(key(ref), now + 3000);
	}

	/** Records a pending revision now (canvas tab closed, architecture switched, window closing). */
	async flushArchitecture(ref: ArchitectureRef): Promise<void> {
		await this.flush(key(ref));
	}

	/** Pauses recording (while a restore runs, which records its own revisions). */
	setEnabled(enabled: boolean): void {
		this.enabled = enabled;
	}

	/** The latest canvas document of an architecture, sent along with every record. */
	rememberCanvas(ref: ArchitectureRef, document: string | undefined): void {
		if (document) {
			this.canvas.set(key(ref), document);
			this.recorded.set(key(ref), document);
		}
	}

	currentCanvas(ref: ArchitectureRef): string | undefined {
		return this.canvas.get(key(ref));
	}

	noteWrite(ref: ArchitectureRef, intent: RecordIntent, fileName?: string): void {
		const id = key(ref);
		const auto = (this.autoUntil.get(id) ?? 0) > Date.now();
		const base = auto ? this.options.autoDelayMs ?? this.options.writeDelayMs : this.options.writeDelayMs;
		// A template places its resources on the canvas after the files land, and a canvas save posts its
		// layout a moment later: wait for that layout so the revision stores where things really are.
		const settle = intent.origin === 'import' ? this.options.importWaitMs ?? base : intent.authoring === 'generated' ? this.options.canvasSettleMs ?? base : base;
		this.schedule(ref, intent, Math.max(base, settle), fileName);
	}

	/** A canvas-made write still waiting for its layout: record it once the canvas has been quiet a moment. */
	private settleWithLayout(ref: ArchitectureRef): boolean {
		const entry = this.pending.get(key(ref));
		if (!entry || (entry.intent.origin !== 'import' && entry.intent.authoring !== 'generated')) {
			return false;
		}
		if (entry.timer) {
			clearTimeout(entry.timer);
		}
		const cap = (this.options.importWaitMs ?? this.options.writeDelayMs) - (Date.now() - entry.since);
		const delay = Math.max(0, Math.min(this.options.canvasSettleMs ?? this.options.writeDelayMs, cap));
		entry.layoutDue = undefined;
		entry.timer = setTimeout(() => void this.flush(key(ref)), delay);
		return true;
	}

	noteLayout(ref: ArchitectureRef, document: string | undefined): void {
		if (!document || this.canvas.get(key(ref)) === document) {
			return;
		}
		this.canvas.set(key(ref), document);
		if (this.settleWithLayout(ref)) {
			return;
		}
		if (!this.options.recordLayout()) {
			return;
		}
		this.schedule(ref, { origin: 'user', operation: 'layout', authoring: 'unknown' }, this.options.layoutDelayMs);
	}

	private schedule(ref: ArchitectureRef, intent: RecordIntent, delay: number, codeFile?: string): void {
		const id = key(ref);
		const existing = this.pending.get(id);
		const waitsForLayout = intent.origin === 'import' || intent.authoring === 'generated';
		if (existing) {
			if (waitsForLayout) {
				existing.layoutDue = Math.max(existing.layoutDue ?? 0, Date.now() + delay);
			}
			if (PRIORITY[intent.origin] >= PRIORITY[existing.intent.origin] || existing.intent.operation === 'layout') {
				existing.intent = { ...existing.intent, ...intent, label: intent.label ?? existing.intent.label };
			}
			if (codeFile) {
				existing.codeFiles.add(codeFile);
			}
			if (existing.intent.operation === 'code-edit' && existing.codeFiles.size > 1) {
				existing.intent = { ...existing.intent, label: `Edited ${existing.codeFiles.size} files in the code editor` };
			}
			if (existing.timer) {
				clearTimeout(existing.timer);
			}
			// A long auto-save session still becomes a revision now and then.
			const waited = Date.now() - existing.since;
			const cap = this.options.autoMaxWaitMs ?? Number.POSITIVE_INFINITY;
			const layoutWait = existing.layoutDue === undefined ? 0 : existing.layoutDue - Date.now();
			existing.timer = setTimeout(() => void this.flush(id), Math.max(0, layoutWait, Math.min(delay, cap - waited)));
			return;
		}
		const entry: Pending = { ref, intent, timer: undefined, since: Date.now(), codeFiles: new Set(codeFile ? [codeFile] : []), ...(waitsForLayout ? { layoutDue: Date.now() + delay } : {}) };
		entry.timer = setTimeout(() => void this.flush(id), delay);
		this.pending.set(id, entry);
		this.firePending(ref);
	}

	private firePending(ref: ArchitectureRef): void {
		for (const listener of this.pendingListeners) {
			listener(ref);
		}
	}

	/** Records now (used before a restore and when the window closes). */
	async flushAll(): Promise<void> {
		await Promise.all([...new Set([...this.pending.keys(), ...this.inFlight.keys()])].map(id => this.flush(id)));
	}

	async flush(id: string): Promise<RevisionSummary | undefined> {
		const recording = this.inFlight.get(id);
		if (recording) {
			const revision = await recording;
			return this.pending.has(id) ? this.flush(id) : revision;
		}
		const entry = this.pending.get(id);
		if (!entry) {
			return undefined;
		}
		this.pending.delete(id);
		if (entry.timer) {
			clearTimeout(entry.timer);
		}
		if (!this.enabled) {
			this.firePending(entry.ref);
			return undefined;
		}
		try {
			const recording = this.recordNow(entry.ref, entry.intent);
			this.inFlight.set(id, recording);
			return await recording;
		} finally {
			this.inFlight.delete(id);
			this.firePending(entry.ref);
		}
	}

	async recordNow(ref: ArchitectureRef, intent: RecordIntent): Promise<RevisionSummary | undefined> {
		let canvas = this.canvas.get(key(ref));
		const recorded = this.recorded.get(key(ref));
		if (canvas && recorded && (intent.operation === 'layout' || intent.operation === 'external')) {
			const words = describeLayoutChange(recorded, canvas);
			if (!words.design) {
				// Another graph lens or a folded group is not a change to the design. The next real change stores it.
				canvas = recorded;
			} else if (intent.operation === 'layout' && !intent.label) {
				intent = { ...intent, label: words.label, ...(words.description ? { description: words.description } : {}) };
			}
		}
		let result = await this.service.record(ref, intent, canvas);
		// Another window holds the history for a moment: wait and try again rather than drop the save.
		for (let attempt = 1; !result.ok && result.code === 'HISTORY_BUSY' && attempt <= 3; attempt++) {
			await new Promise(resolve => setTimeout(resolve, 500 * attempt));
			result = await this.service.record(ref, intent, canvas);
		}
		if (!result.ok) {
			// History must never block a save; say once that this change was not recorded.
			if (result.code !== 'SCOPE_DENIED' && result.code !== 'INVALID_STATE') {
				this.options.onError?.(result.message);
			}
			return undefined;
		}
		if (canvas) {
			this.recorded.set(key(ref), canvas);
		}
		if (result.value.recorded) {
			for (const listener of this.listeners) {
				listener(ref, result.value.revision);
			}
		}
		return result.value.revision;
	}
}

/** Only the two IDs go to the service; callers may pass richer objects. */
function idsOf(ref: ArchitectureRef): ArchitectureRef {
	return { workspaceId: ref.workspaceId, architectureId: ref.architectureId };
}

function key(ref: ArchitectureRef): string {
	return `${ref.workspaceId}\n${ref.architectureId}`;
}

/** Labels for writes that go through the service, from the method and its reply. */
export function intentForServiceWrite(method: string, value: unknown): RecordIntent | undefined {
	const record = (value ?? {}) as { fileName?: unknown; files?: unknown };
	const fileName = typeof record.fileName === 'string' ? record.fileName : undefined;
	const files = Array.isArray(record.files) ? record.files.length : 0;
	switch (method) {
		case 'applyFocusedSave':
			return { origin: 'user', operation: 'save', authoring: 'generated', label: fileName ? `Saved ${fileName} from the canvas` : 'Saved from the canvas' };
		case 'applyDraftSave':
			return { origin: 'user', operation: 'save', authoring: 'generated', label: fileName ? `Saved ${fileName}` : 'Saved a Terraform draft' };
		case 'applyFocusedSaveBatch':
			return { origin: 'user', operation: 'save', authoring: 'generated', label: files > 1 ? `Saved ${files} files from the canvas` : 'Saved from the canvas' };
		case 'applyBlockMoves':
			return { origin: 'user', operation: 'restructure', authoring: 'generated', label: 'Organised blocks into files', subsystems: ['files'] };
		case 'applyRestoreSnapshot':
			return { origin: 'restore', operation: 'file-backup-restore', authoring: 'unknown', label: fileName ? `Restored a backup of ${fileName}` : 'Restored a file backup' };
		case 'applyProviderUpgrade':
			return { origin: 'system', operation: 'provider-migration', authoring: 'generated', label: 'Upgraded provider versions' };
		case 'runEngineFmt':
			return { origin: 'system', operation: 'format', authoring: 'generated', label: 'Formatted Terraform files' };
		default:
			return undefined;
	}
}
